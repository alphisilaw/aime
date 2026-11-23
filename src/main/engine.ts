import type { Attachment, EngineEvent, Message, Task, ToolCallRecord } from '../shared/types'
import { classifyCommand } from '../shared/risk'
import { store } from './store'
import { streamChat, type LlmMessage } from './llm'
import { runTool, toolSchemas } from './tools'
import { uid } from './defaults'

const MAX_STEPS = 24
const APPROVAL_TIMEOUT = 5 * 60 * 1000

/** 需要用户确认的工具（默认权限模式下） */
const NEEDS_APPROVAL = new Set(['write_file', 'run_command'])

function now(): number {
  return Date.now()
}

function buildSystemPrompt(task: Task): string {
  const parts: string[] = []
  parts.push('你是 Aime，一个运行在用户电脑上的通用 AI Agent。你可以读写文件、执行命令、检索资料库。')
  parts.push('')

  const space = store.data.spaces.find((s) => s.id === task.spaceId)
  if (space) parts.push(`当前工作空间：${space.path}`)
  parts.push(`当前时间：${new Date().toLocaleString('zh-CN')}`)
  parts.push('')

  parts.push('行为准则：')
  parts.push('1. 能直接动手就动手，不要只给建议；文件操作用工具真实执行，不要伪造结果。')
  parts.push('2. 任务完成后给结论，不复述过程，不写「我已完成」这类场面话。')
  parts.push('3. 涉及事实、数据、引用必须标明来源；查不到就明确说查不到，绝不编造。')
  parts.push('4. 用简体中文回答，结构清晰，适合对比的内容用表格。')
  parts.push('5. 拿不准用户意图时，先做最小可行的一步，再说明你的假设。')
  parts.push('6. 不要输出思考过程式的自述，直接给结果。')

  const employee = store.data.employees.find((e) => e.id === task.employeeId)
  if (employee) {
    parts.push('')
    parts.push(`【你是${employee.name}，${employee.title}${employee.department ? `，${employee.department}` : ''}】`)
    parts.push('你是一名长期在岗的虚拟员工，不是通用助手。以下工作说明书必须遵守：')
    parts.push(employee.instructions || '按岗位职责独立完成被指派的工作，交付可直接使用的成果。')
    if (employee.knowledgeIds.length > 0) {
      const names = store.data.knowledge
        .filter((k) => employee.knowledgeIds.includes(k.id))
        .map((k) => k.name)
      if (names.length > 0) parts.push(`你负责的资料：${names.join('、')}（可用 knowledge_search 查阅）`)
    }
    if (employee.skillIds.length > 0) {
      const skillNames = store.data.skills.filter((s) => employee.skillIds.includes(s.id)).map((s) => s.name)
      if (skillNames.length > 0) parts.push(`你的工作方法：${skillNames.join('、')}（按对应技能要求执行）`)
    }
    parts.push('汇报口径：先说结论与交付物位置，再说依据；不复述过程，不写场面话。')
  }

  const assistant = store.data.assistants.find((a) => a.id === task.assistantId)
  if (!employee && assistant) {
    parts.push('')
    parts.push(`【当前身份：${assistant.name}】`)
    parts.push(assistant.role)
    if (assistant.instructions) parts.push(assistant.instructions)
    if (assistant.knowledgeIds.length > 0) {
      const names = store.data.knowledge
        .filter((k) => assistant.knowledgeIds.includes(k.id))
        .map((k) => k.name)
      if (names.length > 0) parts.push(`该身份绑定的资料：${names.join('、')}（可用 knowledge_search 查阅）`)
    }
  }

  // 技能路由：长方法论文只进目录，模型按需用 load_skill 取全文，避免撑爆上下文
  const SKILL_ROUTER_THRESHOLD = 600
  const skills = store.data.skills.filter(
    (s) => s.enabled && (!employee || employee.skillIds.length === 0 || employee.skillIds.includes(s.id))
  )
  if (skills.length > 0) {
    parts.push('')
    parts.push('可用技能目录（命中场景时先调用 load_skill 工具按名称加载完整方法，再严格按方法执行）：')
    for (const skill of skills) {
      const routed = skill.prompt.length > SKILL_ROUTER_THRESHOLD
      parts.push(`- ${skill.name}：${skill.description}${routed ? '（全文需 load_skill 加载）' : ''}`)
      if (!routed && skill.prompt) parts.push(`  执行要求：${skill.prompt}`)
    }
  }

  const memories = store.data.memories.slice(-30)
  if (memories.length > 0) {
    parts.push('')
    parts.push('已知的用户信息：')
    for (const memory of memories) parts.push(`- ${memory.key}：${memory.value}`)
  }

  return parts.join('\n')
}

function userContent(message: Message): string {
  const files = message.attachments ?? []
  if (files.length === 0) return message.content
  const blocks = files.map((file) => {
    if (file.kind === 'text' && file.text !== undefined) {
      return `【附件：${file.name}（${file.path}）】\n${file.text.slice(0, 60000)}`
    }
    return `【附件：${file.name}（${file.path}，${(file.size / 1024).toFixed(0)}KB，非文本文件，可用工具读取）】`
  })
  return [message.content, ...blocks].filter(Boolean).join('\n\n')
}

const CONTEXT_BUDGET = 120000

function toLlmMessages(task: Task): LlmMessage[] {
  const out: LlmMessage[] = [{ role: 'system', content: buildSystemPrompt(task) }]
  const history: Message[] = []
  let used = 0
  // 从最近的消息往前取，超出预算就截断，避免长会话超出模型上下文
  for (let i = task.messages.length - 1; i >= 0; i -= 1) {
    const message = task.messages[i]
    const size = (message.role === 'user' ? userContent(message).length : message.content.length) + (message.reasoning?.length ?? 0)
    if (used + size > CONTEXT_BUDGET && history.length > 0) {
      out[0] = {
        role: 'system',
        content: out[0].content + '\n\n（更早的对话因长度限制已省略，如需了解请向用户确认。）'
      }
      break
    }
    used += size
    history.unshift(message)
  }
  // 截断后开头不能是孤立的 tool 结果，否则接口会报参数错误
  while (history.length > 0 && history[0].role === 'tool') history.shift()
  for (const message of history) {
    if (message.role === 'user') {
      out.push({ role: 'user', content: userContent(message) })
      continue
    }
    if (message.role !== 'assistant') continue
    const calls = (message.toolCalls ?? []).filter((call) => call.result !== undefined)
    if (calls.length === 0) {
      if (message.content) out.push({ role: 'assistant', content: message.content })
      continue
    }
    out.push({
      role: 'assistant',
      content: message.content || '',
      tool_calls: calls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.args || '{}' }
      }))
    })
    for (const call of calls) {
      out.push({
        role: 'tool',
        tool_call_id: call.id,
        content: call.result ?? '（工具未返回内容）'
      })
    }
  }
  return out
}

export class Engine {
  private controllers = new Map<string, AbortController>()
  private approvals = new Map<string, { resolve: (value: boolean) => void; timer: NodeJS.Timeout }>()
  private emit: (event: EngineEvent) => void

  constructor(emit: (event: EngineEvent) => void) {
    this.emit = emit
  }

  isRunning(taskId: string): boolean {
    return this.controllers.has(taskId)
  }

  abort(taskId: string): void {
    this.controllers.get(taskId)?.abort()
    for (const [callId, entry] of this.approvals) {
      clearTimeout(entry.timer)
      entry.resolve(false)
      this.approvals.delete(callId)
    }
  }

  /** 渲染进程回传的审批结果 */
  settleApproval(callId: string, approved: boolean): void {
    const entry = this.approvals.get(callId)
    if (!entry) return
    clearTimeout(entry.timer)
    this.approvals.delete(callId)
    entry.resolve(approved)
  }

  private requestApproval(
    taskId: string,
    callId: string,
    tool: string,
    args: string,
    signal: AbortSignal
  ): Promise<boolean> {
    this.emit({ type: 'approval.request', taskId, callId, tool, args })
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.approvals.delete(callId)
        resolve(false)
      }, APPROVAL_TIMEOUT)
      this.approvals.set(callId, { resolve, timer })
      signal.addEventListener(
        'abort',
        () => {
          const entry = this.approvals.get(callId)
          if (!entry) return
          clearTimeout(entry.timer)
          this.approvals.delete(callId)
          entry.resolve(false)
        },
        { once: true }
      )
    })
  }

  async run(taskId: string, userText: string, attachments: Attachment[] = []): Promise<void> {
    const task = store.data.tasks.find((t) => t.id === taskId)
    if (!task) return
    if (this.controllers.has(taskId)) return

    const controller = new AbortController()
    this.controllers.set(taskId, controller)

    const settings = store.data.settings
    const space = store.data.spaces.find((s) => s.id === task.spaceId)
    const cwd = space?.path || process.cwd()

    const userMessage: Message = {
      id: uid('m_'),
      role: 'user',
      content: userText,
      createdAt: now(),
      attachments: attachments.length > 0 ? attachments : undefined
    }
    task.messages.push(userMessage)
    this.emit({ type: 'user.message', taskId, message: userMessage })
    task.updatedAt = now()
    if (task.title === '新任务' || !task.title) {
      const source = userText.trim() || attachments[0]?.name || '新任务'
      task.title = source.slice(0, 24).replace(/\s+/g, ' ')
      this.emit({ type: 'task.updated', taskId, title: task.title })
    }
    task.status = 'running'
    this.emit({ type: 'task.status', taskId, status: 'running' })
    store.save()

    const employee = store.data.employees.find((e) => e.id === task.employeeId)
    const assistant = store.data.assistants.find((a) => a.id === task.assistantId)
    const model = employee?.model || assistant?.model || settings.model
    if (employee) {
      employee.lastActiveAt = now()
    }

    const message: Message = {
      id: uid('m_'),
      role: 'assistant',
      content: '',
      createdAt: now(),
      toolCalls: []
    }
    task.messages.push(message)
    this.emit({ type: 'assistant.start', taskId, messageId: message.id })
    const startedAt = now()

    try {
      let steps = 0
      while (steps < MAX_STEPS) {
        steps += 1
        if (controller.signal.aborted) throw new Error('__aborted__')

        const result = await streamChat({
          baseURL: settings.baseURL,
          apiKey: settings.apiKey,
          model,
          messages: toLlmMessages(task),
          tools: toolSchemas,
          signal: controller.signal,
          onDelta: (text) => {
            message.content += text
            this.emit({ type: 'assistant.delta', taskId, messageId: message.id, text })
          },
          onReasoning: (text) => {
            message.reasoning = (message.reasoning ?? '') + text
            this.emit({ type: 'assistant.thinking', taskId, messageId: message.id, text })
          }
        })

        if (result.usage) {
          const prev = message.usage ?? { input: 0, output: 0, total: 0 }
          message.usage = {
            input: prev.input + (result.usage.prompt_tokens ?? 0),
            output: prev.output + (result.usage.completion_tokens ?? 0),
            total: prev.total + (result.usage.total_tokens ?? 0)
          }
        }

        if (result.toolCalls.length === 0) break

        for (const call of result.toolCalls) {
          const record: ToolCallRecord = {
            id: call.id,
            name: call.name,
            args: call.arguments,
            startedAt: now()
          }
          message.toolCalls!.push(record)
          this.emit({ type: 'tool.start', taskId, call: { ...record } })

          let output = ''
          let ok = true
          try {
            let needsApproval = settings.permission === 'default' && NEEDS_APPROVAL.has(call.name)
            // 分级审批：信息收集类只读命令可自动放行，攻击性命令永远弹窗
            if (needsApproval && call.name === 'run_command' && settings.autoApproveRecon) {
              try {
                const parsed = JSON.parse(call.arguments || '{}')
                if (classifyCommand(String(parsed.command ?? '')) === 'recon') needsApproval = false
              } catch {
                /* 参数解析失败按需审批处理 */
              }
            }
            if (needsApproval) {
              const approved = await this.requestApproval(
                taskId,
                call.id,
                call.name,
                call.arguments,
                controller.signal
              )
              if (!approved) {
                throw new Error('用户未允许这次操作')
              }
            }
            const parsed = call.arguments ? JSON.parse(call.arguments) : {}
            output = await runTool(call.name, parsed, {
              cwd,
              readonly: settings.permission === 'readonly'
            })
          } catch (error) {
            ok = false
            output = '工具执行出错：' + (error as Error).message
          }
          record.result = output
          record.ok = ok
          record.endedAt = now()
          this.emit({ type: 'tool.end', taskId, callId: call.id, ok, result: output })
        }

        store.save()
      }

      if (steps >= MAX_STEPS) {
        message.content += '\n\n（已达到本轮工具调用上限 24 步，任务先停在这里。需要继续的话把下一步指令告诉我。）'
      }

      message.durationMs = now() - startedAt
      this.emit({
        type: 'assistant.end',
        taskId,
        messageId: message.id,
        usage: message.usage,
        durationMs: message.durationMs
      })
      task.status = 'done'
      this.emit({ type: 'task.status', taskId, status: 'done' })
    } catch (error) {
      const aborted = controller.signal.aborted || (error as Error)?.message === '__aborted__'
      const extra = aborted ? '任务已中止。' : '出错了：' + (error as Error).message
      const prefix = message.content ? '\n\n' : ''
      message.content = message.content + prefix + extra
      message.error = aborted ? undefined : (error as Error).message
      message.durationMs = now() - startedAt
      this.emit({ type: 'assistant.delta', taskId, messageId: message.id, text: prefix + extra })
      this.emit({
        type: 'assistant.end',
        taskId,
        messageId: message.id,
        usage: message.usage,
        durationMs: message.durationMs,
        error: message.error
      })
      task.status = aborted ? 'aborted' : 'error'
      this.emit({ type: 'task.status', taskId, status: task.status })
    } finally {
      this.controllers.delete(taskId)
      task.updatedAt = now()
      store.save()
    }
  }
}
