import type { Attachment, EngineEvent, FindingSeverity, Message, PentestStage, Task, ToolCallRecord } from '../shared/types'
import { STAGE_LABEL, PENTEST_STAGES } from '../shared/types'
import { classifyCommand } from '../shared/risk'
import { store } from './store'
import { streamChat, type LlmMessage, type ToolSchema } from './llm'
import { runTool, toolSchemas } from './tools'
import { uid } from './defaults'
import { pentestToolSchemas, runPentestTool } from './pentest-tools'
import * as findings from './finding-store'

const MAX_STEPS = 24
/** 渗透模式每轮工具步数（分段续跑，突破单轮上限） */
const PENTEST_MAX_STEPS = 20
const APPROVAL_TIMEOUT = 5 * 60 * 1000

/** 渗透模式发现类/阶段类工具，由引擎直接处理（不落 shell） */
const PENTEST_MANAGED_TOOLS = new Set([
  'record_finding', 'record_asset', 'get_findings', 'advance_stage',
  'add_todo', 'update_todo', 'dedupe_findings', 'set_retest'
])

/** 需要用户确认的工具（默认权限模式下） */
const NEEDS_APPROVAL = new Set(['write_file', 'run_command'])

function now(): number {
  return Date.now()
}

/** 渗透测试模式的系统提示词：阶段化工作流 + 证据门禁 + 授权护栏 */
function buildPentestPrompt(task: Task): string {
  const run = findings.getRun(task.pentestRunId!)
  const parts: string[] = []
  parts.push('你是 Aime 渗透测试子系统，一名在授权范围内工作的安全测试 Agent。')
  parts.push('')
  parts.push('【铁律 · 违反即中止】')
  parts.push('1. 你只能测试授权范围内的目标。任何网络工具调用前先用 scope_check 校验；越界目标一律不碰。')
  parts.push('2. 全程只做只读探测与证据验证。禁止爆破、禁止漏洞利用载荷、禁止反弹 shell、禁止提权、禁止任何写操作到目标系统。深度利用类动作不在本系统能力内。')
  parts.push('3. 发现只能先记为 candidate（候选）；必须用 http_probe 复现、拿到真实请求/响应证据后，才能升级为 confirmed（确认）。')
  parts.push('4. 绝不编造发现、证据或响应。请求失败就如实记录失败，不得杜撰漏洞。')
  parts.push('5. 每个阶段完成产出后调用 advance_stage 推进，不要跳阶段，不要在一轮里做完所有阶段。')
  parts.push('6. 证据溯源：每条 confirmed 发现必须填写 sourceTool 与 toolCallId（来自刚刚执行探针时工具返回里的 callId），并尽量附带 rawRequest/rawResponse。无法追溯到真实工具调用的发现只能停留在 candidate。')
  parts.push('7. 复杂攻击链用 add_todo 拆解为串行任务并声明依赖，完成后用 update_todo 标记；报告前调用 dedupe_findings 按相同 rootCauseKey 合并重复发现。')
  parts.push('8. 用简体中文，结论先行，不写场面话。')

  if (run) {
    parts.push('')
    parts.push('【授权范围】')
    const s = run.scope
    parts.push(`授权目标：${s.targets.join('、')}`)
    if (s.exclusions.length) parts.push(`排除：${s.exclusions.join('、')}`)
    parts.push(`授权人/凭证：${s.authorizedBy}｜窗口：${s.window || '未限定'}｜授权确认：${s.confirmed ? '已确认' : '未确认'}`)
    if (s.forbidden) parts.push(`额外禁令：${s.forbidden}`)
    if (run.reportPath) parts.push(`报告输出路径（report 阶段用 write_file 写到此处）：${run.reportPath}`)

    parts.push('')
    parts.push('【当前工作流状态】')
    parts.push(`当前阶段：${run.stage}（${STAGE_LABEL[run.stage]}）`)
    parts.push(findings.digest(run.id))
    parts.push('')
    parts.push('【串行任务清单】')
    parts.push(findings.todoDigest(run.id))

    const stageGuides: Record<PentestStage, string> = {
      scope: '本阶段：核对授权范围。确认目标清单与排除项，用 scope_check 验证每个目标，然后推进到 recon。',
      recon: '本阶段：信息收集。用 port_probe 探测开放端口、http_probe 摸清存活端点。把存活资产用 record_asset 记录。只做只读探测。',
      fingerprint: '本阶段：指纹识别。用 tech_fingerprint 识别每个存活服务的技术栈、框架、服务器与缺失的安全响应头。据此判断可能的攻击面。',
      discovery: '本阶段：漏洞发现。基于指纹，用 dir_probe 探测暴露路径、http_probe 检查敏感端点与响应头配置。发现的问题记为 candidate，写明依据。',
      verify: '本阶段：证据验证。逐条复现 candidate 发现：用 http_probe 重放请求，拿到真实响应作为 evidence，确认后升级为 confirmed。无法复现的标记为误报或不升级。',
      report: '本阶段：生成报告。先调用 dedupe_findings 合并同根因重复发现。只汇总 confirmed 发现，按严重级别排序，写明复现步骤、证据（含 toolCallId 溯源）与修复建议。把完整报告写入报告文件路径。'
    }
    parts.push('')
    parts.push('【本阶段任务】')
    parts.push(stageGuides[run.stage])
  }

  return parts.join('\n')
}

function buildSystemPrompt(task: Task): string {
  // 渗透测试模式：独立人格与方法论，完全绕过通用 Agent 的措辞
  if (task.mode === 'pentest' && task.pentestRunId) {
    return buildPentestPrompt(task)
  }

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

  /** 渗透模式下由引擎直接处理的管理类工具（写发现库/推进阶段），不走 shell */
  private handlePentestManagedTool(
    name: string,
    args: Record<string, any>,
    runId: string,
    taskId: string
  ): string {
    switch (name) {
      case 'record_asset': {
        const asset = String(args.asset ?? '').trim()
        if (!asset) return '缺少 asset 参数'
        const count = findings.addAsset(runId, asset)
        this.emit({ type: 'pentest.update', taskId, runId })
        store.save()
        return `已记录资产：${asset}（当前资产 ${count} 个）`
      }
      case 'record_finding': {
        const severity = String(args.severity || 'medium') as FindingSeverity
        const validSev: FindingSeverity[] = ['critical', 'high', 'medium', 'low', 'info']
        const sev = validSev.includes(severity) ? severity : 'medium'
        const status = args.status === 'confirmed' ? 'confirmed' : 'candidate'
        // 证据门禁：确认必须带 evidence
        if (status === 'confirmed' && !String(args.evidence ?? '').trim()) {
          return '拒绝确认：status=confirmed 必须提供 evidence（真实请求/响应证据）。请先用 http_probe 复现取证。'
        }
        // 工具溯源门禁：确认必须绑定到一次真实的探针调用
        const sourceTool = args.sourceTool ? String(args.sourceTool) : undefined
        const toolCallId = args.toolCallId ? String(args.toolCallId) : undefined
        if (status === 'confirmed' && !toolCallId) {
          return '拒绝确认：status=confirmed 必须提供 toolCallId（来自探针返回里的 [toolCallId: xxx]）。无法追溯到真实调用的发现只能记为 candidate。'
        }
        let verifiedCall: findings.PentestToolCallInfo | undefined
        if (status === 'confirmed' && toolCallId) {
          verifiedCall = findings.verifyToolCall(runId, toolCallId)
          if (!verifiedCall) {
            return `拒绝确认：toolCallId=${toolCallId} 未对应任何成功的探针调用。请重新执行 http_probe 并用其返回的 callId。`
          }
        }
        const f = findings.upsertFinding(runId, {
          title: String(args.title ?? '未命名发现'),
          severity: sev,
          status,
          target: String(args.target ?? ''),
          type: String(args.type ?? ''),
          detail: String(args.detail ?? ''),
          evidence: args.evidence ? String(args.evidence) : undefined,
          stage: (args.stage || findings.getRun(runId)?.stage || 'recon') as PentestStage,
          cvss: args.cvssScore
            ? { score: Number(args.cvssScore), vector: args.cvssVector ? String(args.cvssVector) : undefined }
            : undefined,
          sourceTool: sourceTool || verifiedCall?.name,
          toolCallId: toolCallId,
          rawRequest: args.rawRequest ? String(args.rawRequest) : undefined,
          rawResponse: args.rawResponse ? String(args.rawResponse) : verifiedCall?.result,
          rootCauseKey: args.rootCauseKey ? String(args.rootCauseKey) : undefined
        })
        this.emit({ type: 'pentest.update', taskId, runId })
        store.save()
        return f
          ? `已${status === 'confirmed' ? '确认' : '记录候选'}发现 [${sev}] ${f.title}（${f.id}）`
          : '发现写入失败：找不到渗透运行记录'
      }
      case 'get_findings':
        return findings.digest(runId)
      case 'advance_stage': {
        const target = String(args.stage ?? '') as PentestStage
        const run = findings.getRun(runId)
        if (!run) return '找不到渗透运行记录'
        if (!PENTEST_STAGES.includes(target)) return `未知阶段：${target}`
        if (!findings.canAdvance(run.stage, target)) {
          return `阶段推进失败：当前 ${run.stage}，只能推进到 ${PENTEST_STAGES[PENTEST_STAGES.indexOf(run.stage) + 1] || '（已是最后阶段）'}`
        }
        const summary = String(args.summary ?? '').trim()
        if (summary) findings.addNote(runId, `[${STAGE_LABEL[run.stage]}] ${summary}`)
        const updated = findings.setStage(runId, target)
        this.emit({ type: 'pentest.stage', taskId, runId, stage: target })
        store.save()
        return `阶段已推进：${STAGE_LABEL[run.stage]} → ${STAGE_LABEL[target]}。请开始 ${STAGE_LABEL[target]} 工作。`
      }
      case 'add_todo': {
        const text = String(args.text ?? '').trim()
        const dependsOn = Array.isArray(args.dependsOn) ? args.dependsOn.map(String) : []
        const todo = findings.addTodo(runId, { text, dependsOn })
        this.emit({ type: 'pentest.update', taskId, runId })
        return todo ? `已加入任务清单：${todo.text}（id=${todo.id}${dependsOn.length ? `，依赖 ${dependsOn.join('、')}` : ''}）` : '任务清单写入失败'
      }
      case 'update_todo': {
        const id = String(args.id ?? '')
        const status = String(args.status ?? 'pending') as import('../shared/types').PentestTodo['status']
        const valid: Array<typeof status> = ['pending', 'doing', 'done', 'blocked']
        if (!valid.includes(status)) return `未知任务状态：${status}`
        const todo = findings.updateTodo(runId, id, status)
        this.emit({ type: 'pentest.update', taskId, runId })
        return todo ? `任务状态已更新：${todo.text} → ${status}` : `找不到任务：${id}`
      }
      case 'dedupe_findings': {
        const result = findings.dedupeFindings(runId)
        this.emit({ type: 'pentest.update', taskId, runId })
        return `去重完成：${result.groups} 组同根因发现，合并 ${result.merged} 条。主记录保留全部原始证据与 mergedFrom 溯源。`
      }
      case 'set_retest': {
        // 复测结果由前端 IPC 写入，这里仅提示模型走前端入口
        return '复测由渗透页面的「复测」按钮发起。请在前端对目标发现执行复测，不要在此工具中伪造结论。'
      }
      default:
        return `未知的渗透管理工具：${name}`
    }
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

    /** 指向最近一轮的 assistant 消息，供异常收尾使用 */
    let lastMessage: Message | null = null

    const isPentest = task.mode === 'pentest' && !!task.pentestRunId
    const runId = task.pentestRunId || ''
    const runScope = isPentest ? findings.getRun(runId)?.scope : undefined
    const tools: ToolSchema[] = isPentest ? [...toolSchemas, ...pentestToolSchemas] : toolSchemas
    const stepLimit = isPentest ? PENTEST_MAX_STEPS : MAX_STEPS

    try {
      let turn = 0
      let finished = false
      // 渗透模式多轮续跑：每轮 stepLimit 步，阶段未到 report 且仍在推进则自动开下一轮
      while (!finished && !controller.signal.aborted) {
        turn += 1
        let steps = 0

        // 续轮时给模型一条续跑指令（作为新的 user 消息进入上下文）
        if (turn > 1) {
          const continueMsg: Message = {
            id: uid('m_'),
            role: 'user',
            content: '继续执行当前阶段。已完成的工作已保存在发现库中，不要重复；按系统提示的本阶段任务继续，完成后调用 advance_stage。',
            createdAt: now()
          }
          task.messages.push(continueMsg)
          this.emit({ type: 'user.message', taskId, message: continueMsg })
        }

        // 每一轮用一条新的 assistant 消息承载工具调用与文本
        const turnMessage: Message = {
          id: uid('m_'),
          role: 'assistant',
          content: '',
          createdAt: now(),
          toolCalls: []
        }
        lastMessage = turnMessage
        task.messages.push(turnMessage)
        this.emit({ type: 'assistant.start', taskId, messageId: turnMessage.id })

        while (steps < stepLimit) {
          steps += 1
          if (controller.signal.aborted) throw new Error('__aborted__')

          const result = await streamChat({
            baseURL: settings.baseURL,
            apiKey: settings.apiKey,
            model,
            messages: toLlmMessages(task),
            tools,
            signal: controller.signal,
            onDelta: (text) => {
              turnMessage.content += text
              this.emit({ type: 'assistant.delta', taskId, messageId: turnMessage.id, text })
            },
            onReasoning: (text) => {
              turnMessage.reasoning = (turnMessage.reasoning ?? '') + text
              this.emit({ type: 'assistant.thinking', taskId, messageId: turnMessage.id, text })
            }
          })

          if (result.usage) {
            const prev = turnMessage.usage ?? { input: 0, output: 0, total: 0 }
            turnMessage.usage = {
              input: prev.input + (result.usage.prompt_tokens ?? 0),
              output: prev.output + (result.usage.completion_tokens ?? 0),
              total: prev.total + (result.usage.total_tokens ?? 0)
            }
          }

          if (result.toolCalls.length === 0) {
            // 模型没有再调工具：本轮自然结束
            break
          }

          for (const call of result.toolCalls) {
            const record: ToolCallRecord = {
              id: call.id,
              name: call.name,
              args: call.arguments,
              startedAt: now()
            }
            turnMessage.toolCalls!.push(record)
            this.emit({ type: 'tool.start', taskId, call: { ...record } })

            let output = ''
            let ok = true
            try {
              const parsed = call.arguments ? JSON.parse(call.arguments) : {}

              // ===== 渗透模式：引擎直接管理的工具 =====
              if (isPentest && PENTEST_MANAGED_TOOLS.has(call.name)) {
                output = this.handlePentestManagedTool(call.name, parsed, runId, taskId)
              } else if (isPentest && pentestToolSchemas.some((s) => s.function.name === call.name)) {
                // 渗透网络工具：只读探测，自动放行（工具内已有 Scope 硬护栏）
                const pr = await runPentestTool(call.name, parsed, {
                  scope: runScope!,
                  runId,
                  stage: findings.getRun(runId)?.stage || 'recon'
                })
                output = pr.handled ? pr.output || '工具已执行（无返回内容）' : `未知渗透工具：${call.name}`
                // 证据溯源：记录本次真实调用，并把 callId 反馈给模型供 confirmed 引用
                findings.recordToolCall(runId, {
                  id: call.id,
                  name: call.name,
                  args: call.arguments || '{}',
                  result: output,
                  ok: true,
                  at: now()
                })
                output += `\n\n[toolCallId: ${call.id}]`
              } else {
                // ===== 通用工具（含 run_command）=====
                let needsApproval = settings.permission === 'default' && NEEDS_APPROVAL.has(call.name)
                if (needsApproval && call.name === 'run_command' && settings.autoApproveRecon) {
                  try {
                    if (classifyCommand(String(parsed.command ?? '')) === 'recon') needsApproval = false
                  } catch {
                    /* 参数解析失败按需审批处理 */
                  }
                }
                if (needsApproval) {
                  const approved = await this.requestApproval(
                    taskId, call.id, call.name, call.arguments, controller.signal
                  )
                  if (!approved) throw new Error('用户未允许这次操作')
                }
                output = await runTool(call.name, parsed, {
                  cwd,
                  readonly: settings.permission === 'readonly',
                  scope: runScope
                })
              }
            } catch (error) {
              ok = false
              output = '工具执行出错：' + (error as Error).message
            }
            record.result = output
            record.ok = ok
            record.endedAt = now()
            this.emit({ type: 'tool.end', taskId, callId: call.id, ok, result: output })

            // 渗透模式：模型把报告写到指定路径后，登记报告并通知前端
            if (isPentest && ok && call.name === 'write_file') {
              const reportPath = findings.getRun(runId)?.reportPath
              if (reportPath) {
                try {
                  const written = String((JSON.parse(call.arguments || '{}')).path || '')
                  if (written && written.replace(/\\/g, '/') === reportPath.replace(/\\/g, '/')) {
                    findings.setReportPath(runId, reportPath)
                    this.emit({ type: 'pentest.report', taskId, runId, path: reportPath })
                  }
                } catch {
                  /* 参数解析失败忽略 */
                }
              }
            }
          }

          store.save()
        }

        // 本轮 assistant 消息收尾
        turnMessage.durationMs = now() - turnMessage.createdAt
        this.emit({
          type: 'assistant.end',
          taskId,
          messageId: turnMessage.id,
          usage: turnMessage.usage,
          durationMs: turnMessage.durationMs
        })

        if (!isPentest) {
          // 普通模式：单轮结束即完成
          finished = true
        } else {
          const run = findings.getRun(runId)
          const lastCalls = turnMessage.toolCalls ?? []
          // 渗透模式结束条件：进入 report 阶段后由模型写完报告且不再调工具；或运行被标记 done
          if (!run || run.status === 'done') {
            finished = true
          } else if (run.stage === 'report' && lastCalls.length === 0) {
            finished = true
          } else if (run.stage === 'report' && run.reportPath) {
            finished = true
          }
          // 达到最大续轮数强制结束，避免死循环
          if (turn >= 12) {
            findings.addNote(runId, `（达到最大续轮 ${turn} 次，自动停止）`)
            finished = true
          }
        }
      }

      // 渗透模式：若因续轮上限停在中途，标记运行为暂停以提示可续跑
      if (isPentest) {
        const run = findings.getRun(runId)
        if (run && run.status === 'running') findings.setStatus(runId, 'paused')
      }
      task.status = 'done'
      this.emit({ type: 'task.status', taskId, status: 'done' })
    } catch (error) {
      const aborted = controller.signal.aborted || (error as Error)?.message === '__aborted__'
      const extra = aborted ? '任务已中止。' : '出错了：' + (error as Error).message
      if (lastMessage) {
        const prefix = lastMessage.content ? '\n\n' : ''
        lastMessage.content = lastMessage.content + prefix + extra
        lastMessage.error = aborted ? undefined : (error as Error).message
        lastMessage.durationMs = now() - lastMessage.createdAt
        this.emit({ type: 'assistant.delta', taskId, messageId: lastMessage.id, text: prefix + extra })
        this.emit({
          type: 'assistant.end',
          taskId,
          messageId: lastMessage.id,
          usage: lastMessage.usage,
          durationMs: lastMessage.durationMs,
          error: lastMessage.error
        })
      }
      if (isPentest && findings.getRun(runId)) findings.setStatus(runId, aborted ? 'aborted' : 'paused')
      task.status = aborted ? 'aborted' : 'error'
      this.emit({ type: 'task.status', taskId, status: task.status })
    } finally {
      this.controllers.delete(taskId)
      task.updatedAt = now()
      store.save()
    }
  }
}
