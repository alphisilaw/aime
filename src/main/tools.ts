import fs from 'node:fs'
import path from 'node:path'
import { exec } from 'node:child_process'
import type { ToolSchema } from './llm'
import { store } from './store'
import { checkScope } from './scope-guard'
import { classifyAction } from '../shared/action-policy'
import { artifactDir } from './action-log'
import { searchIntel } from './intel'
import { killChild, registerChild } from './child-registry'

const MAX_OUTPUT = 12000

export const toolSchemas: ToolSchema[] = [
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: '列出目录内容。返回文件名、类型与大小，最多两层深度。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '目录绝对路径，默认当前工作空间' },
          depth: { type: 'number', description: '递归深度，1 或 2，默认 1' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: '读取文本文件内容，可指定起始行与行数。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '文件绝对路径' },
          offset: { type: 'number', description: '起始行号，从 1 开始' },
          limit: { type: 'number', description: '最多读取行数，默认 400' }
        },
        required: ['path']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: '写入或覆盖文本文件。目录不存在会自动创建。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '文件绝对路径' },
          content: { type: 'string', description: '完整文件内容' }
        },
        required: ['path', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_files',
      description: '按文件名或文件内容关键词搜索工作空间内的文件。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '关键词' },
          path: { type: 'string', description: '搜索起始目录，默认当前工作空间' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: '在系统 shell 中执行命令并返回输出。用于构建、测试、git、查看环境等。',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: '要执行的命令' },
          cwd: { type: 'string', description: '工作目录，默认当前工作空间' }
        },
        required: ['command']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'load_skill',
      description: '加载一个技能的完整工作方法。系统设定中只列了技能目录；命中某技能场景时，先调用本工具取全文并严格按其执行。',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '技能名称，需与目录中列出的名称一致' }
        },
        required: ['name']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'knowledge_search',
      description: '在用户的资料库中检索资料，返回命中的文件名与原文片段。回答用户问题前应先查资料库。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索关键词' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'memory_write',
      description: '记住一条关于用户的长期事实（偏好、背景、约定）。key 用简短中文短语，value 用一句话。',
      parameters: {
        type: 'object',
        properties: {
          key: { type: 'string', description: '记忆主题' },
          value: { type: 'string', description: '记忆内容' }
        },
        required: ['key', 'value']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'memory_recall',
      description: '检索之前记住的关于用户的事实。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '检索关键词，留空则返回全部' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'dataset_search',
      description: '检索 Aime 内置轻量安全数据集（指纹规则、高价值 CVE 初筛、非破坏性 PoC 目录、专业方法论与用户导入的合规数据集）。',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: '检索关键词' } },
        required: ['query']
      }
    }
  }
]

function clip(text: string): string {
  if (text.length <= MAX_OUTPUT) return text
  return text.slice(0, MAX_OUTPUT) + `\n…（已截断，原文 ${text.length} 字符）`
}

function humanSize(bytes: number): string {
  if (bytes < 1024) return bytes + 'B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + 'KB'
  return (bytes / 1024 / 1024).toFixed(1) + 'MB'
}

function walk(dir: string, depth: number, prefix = ''): string[] {
  const lines: string[] = []
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    return [prefix + '（无法读取：' + (error as Error).message + '）']
  }
  const visible = entries
    .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules')
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .slice(0, 120)

  visible.forEach((entry, index) => {
    const last = index === visible.length - 1
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      lines.push(`${prefix}${last ? '└ ' : '├ '}${entry.name}/`)
      if (depth > 1) lines.push(...walk(full, depth - 1, prefix + (last ? '  ' : '│ ')))
    } else {
      let size = 0
      try {
        size = fs.statSync(full).size
      } catch {
        size = 0
      }
      lines.push(`${prefix}${last ? '└ ' : '├ '}${entry.name}  ${humanSize(size)}`)
    }
  })
  return lines
}

function searchFiles(root: string, query: string): string {
  const hits: string[] = []
  const lower = query.toLowerCase()
  const skip = new Set(['node_modules', '.git', 'dist', 'out', 'release', '.next', '__pycache__'])

  const visit = (dir: string, depth: number): void => {
    if (hits.length >= 40 || depth > 5) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (hits.length >= 40) return
      if (skip.has(entry.name)) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        visit(full, depth + 1)
        continue
      }
      if (entry.name.toLowerCase().includes(lower)) {
        hits.push(full)
        continue
      }
      const stat = fs.statSync(full, { throwIfNoEntry: false })
      if (stat && stat.size < 512 * 1024 && /\.(ts|tsx|js|jsx|md|txt|json|yml|yaml|py|css|html)$/i.test(entry.name)) {
        try {
          const content = fs.readFileSync(full, 'utf8')
          if (content.toLowerCase().includes(lower)) {
            const at = content.toLowerCase().indexOf(lower)
            const snippet = content.slice(Math.max(0, at - 60), at + 120).replace(/\s+/g, ' ')
            hits.push(`${full}\n    …${snippet}…`)
          }
        } catch {
          /* 忽略二进制文件 */
        }
      }
    }
  }

  visit(root, 0)
  if (hits.length === 0) return `未找到包含「${query}」的文件。`
  return `找到 ${hits.length} 个结果：\n` + hits.join('\n')
}

function searchKnowledge(query: string): string {
  const items = store.data.knowledge
  if (items.length === 0) return '资料库是空的，用户还没有上传任何资料。'
  const terms = query
    .toLowerCase()
    .split(/[\s,，。；;、]+/)
    .filter((t) => t.length > 0)

  const scored = items
    .map((item) => {
      const haystack = (item.name + '\n' + item.content).toLowerCase()
      let score = 0
      for (const term of terms) {
        if (!term) continue
        let from = 0
        while (true) {
          const at = haystack.indexOf(term, from)
          if (at < 0) break
          score += 1
          from = at + term.length
        }
        if (item.name.toLowerCase().includes(term)) score += 6
      }
      return { item, score }
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)

  if (scored.length === 0) return `资料库中没有与「${query}」相关的内容。`

  return scored
    .map(({ item }) => {
      const lower = item.content.toLowerCase()
      const firstTerm = terms.find((t) => lower.includes(t)) ?? ''
      const at = firstTerm ? lower.indexOf(firstTerm) : 0
      const snippet = item.content.slice(Math.max(0, at - 150), at + 500).replace(/\s+/g, ' ')
      return `《${item.name}》\n${snippet}`
    })
    .join('\n\n---\n\n')
}

export interface ToolContext {
  cwd: string
  readonly: boolean
  /** 渗透模式下的授权范围；存在时对网络类命令做硬护栏 */
  scope?: import('../shared/types').PentestScope
  /** 用户数据目录（用于测试产物隔离） */
  dataDir?: string
  /** 任务中止信号：中止时立即杀掉已启动的子进程 */
  signal?: AbortSignal
  /** 所属任务 ID，用于按任务清理子进程 */
  taskId?: string
  /** 0.8.0 可配置测试边界，仅 enforceScope=true 时启用命令目标校验 */
  policy?: import('../shared/pentest-policy').PentestPolicy
}

export async function runTool(name: string, args: Record<string, any>, ctx: ToolContext): Promise<string> {
  const cwd = args.path && typeof args.path === 'string' ? args.path : ctx.cwd

  switch (name) {
    case 'list_dir': {
      const target = args.path || cwd
      if (!fs.existsSync(target)) return `目录不存在：${target}`
      const depth = Math.min(Math.max(Number(args.depth) || 1, 1), 2)
      return `目录：${target}\n` + walk(target, depth).join('\n')
    }
    case 'read_file': {
      const target = args.path
      if (!target) return '缺少 path 参数'
      if (!fs.existsSync(target)) return `文件不存在：${target}`
      const stat = fs.statSync(target)
      if (stat.size > 2 * 1024 * 1024) return `文件过大（${humanSize(stat.size)}），请改用 run_command 分段读取。`
      const content = fs.readFileSync(target, 'utf8')
      const offset = Math.max(Number(args.offset) || 1, 1)
      const limit = Math.min(Number(args.limit) || 400, 2000)
      const lines = content.split('\n')
      const slice = lines.slice(offset - 1, offset - 1 + limit)
      return (
        `文件：${target}（共 ${lines.length} 行${lines.length > offset - 1 + limit ? `，显示 ${offset}-${offset + slice.length - 1}` : ''}）\n` +
        slice.map((line, i) => `${offset + i}\t${line}`).join('\n')
      )
    }
    case 'write_file': {
      if (ctx.readonly) return '当前是只读模式，禁止写文件。'
      const target = args.path
      if (!target) return '缺少 path 参数'
      const decision = classifyAction(`${target}\n${String(args.content ?? '')}`)
      if (!decision.allowed) return decision.reason
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, String(args.content ?? ''), 'utf8')
      const inArtifacts = ctx.dataDir && path.resolve(target).startsWith(path.resolve(artifactDir(ctx.dataDir)) + path.sep)
      return `已写入 ${target}（${humanSize(Buffer.byteLength(String(args.content ?? '')))}）${inArtifacts ? ' · 已登记为测试产物，可在设置中一键清理' : ''}`
    }
    case 'search_files': {
      const query = String(args.query ?? '').trim()
      if (!query) return '缺少 query 参数'
      return searchFiles(args.path || ctx.cwd, query)
    }
    case 'run_command': {
      const command = String(args.command ?? '').trim()
      if (!command) return '缺少 command 参数'
      if (ctx.readonly) return '当前是只读模式，禁止执行命令。'
      const decision = classifyAction(command)
      if (!decision.allowed) return decision.reason
      // 仅当用户主动开启「目标边界约束」时，才校验命令中出现的目标
      if (ctx.scope && ctx.policy?.enforceScope) {
        const targets = command.match(/https?:\/\/[^\s"'>]+|\b(?:\d{1,3}\.){3}\d{1,3}\b|(?:[a-z0-9-]+\.)+[a-z]{2,}/gi) || []
        for (const target of targets) {
          const check = checkScope(ctx.scope, target, ctx.policy)
          if (!check.allowed) return `【目标边界拦截】命令中的目标 ${target} 越界：${check.reason}。该命令未执行。`
        }
      }
      const workdir = args.cwd && fs.existsSync(args.cwd) ? args.cwd : ctx.cwd
      const wrapped = process.platform === 'win32' ? `chcp 65001 >nul & ${command}` : command
      return await new Promise<string>((resolve) => {
        let settled = false
        let onAbort: () => void = () => {}
        const finish = (text: string) => {
          if (settled) return
          settled = true
          ctx.signal?.removeEventListener('abort', onAbort)
          resolve(text)
        }
        const child = exec(
          wrapped,
          { cwd: workdir, timeout: 120000, maxBuffer: 4 * 1024 * 1024, windowsHide: true, encoding: 'utf8' },
          (error, stdout, stderr) => {
            const parts: string[] = []
            if (stdout) parts.push(stdout.trimEnd())
            if (stderr) parts.push('[stderr]\n' + stderr.trimEnd())
            if (error) {
              if (ctx.signal?.aborted) return finish('命令已中止')
              parts.push(`[退出码 ${error.code ?? 1}]`)
            }
            finish(clip(parts.join('\n') || '（命令执行完成，无输出）'))
          }
        )
        const unregister = registerChild(child, ctx.taskId)
        onAbort = () => {
          killChild(child)
          unregister()
          finish('命令已中止')
        }
        if (ctx.signal?.aborted) {
          onAbort()
          return
        }
        ctx.signal?.addEventListener('abort', onAbort, { once: true })
        child.once('exit', () => {
          ctx.signal?.removeEventListener('abort', onAbort)
          unregister()
        })
      })
    }
    case 'load_skill': {
      const query = String(args.name ?? '').trim()
      if (!query) return '缺少 name 参数'
      const pool = store.data.skills.filter((s) => s.enabled)
      const hit =
        pool.find((s) => s.name === query) ??
        pool.find((s) => s.name.includes(query) || query.includes(s.name))
      if (!hit) {
        const names = pool.map((s) => s.name).join('、') || '（无已启用技能）'
        return `未找到技能「${query}」。当前可用：${names}`
      }
      return `【技能：${hit.name}】\n${hit.prompt}`
    }
    case 'knowledge_search':
      return searchKnowledge(String(args.query ?? ''))
    case 'dataset_search':
      return searchIntel(String(args.query ?? ''), ctx.dataDir)
    case 'memory_write': {
      const key = String(args.key ?? '').trim()
      const value = String(args.value ?? '').trim()
      if (!key || !value) return '缺少 key 或 value'
      const existing = store.data.memories.find((m) => m.key === key)
      if (existing) {
        existing.value = value
        existing.updatedAt = Date.now()
      } else {
        store.data.memories.push({ key, value, updatedAt: Date.now(), hits: 0 })
      }
      store.save()
      return `已记住：${key} — ${value}`
    }
    case 'memory_recall': {
      const query = String(args.query ?? '').trim()
      const all = store.data.memories
      const list = query ? all.filter((m) => (m.key + m.value).includes(query)) : all
      if (list.length === 0) return '没有相关记忆。'
      return list.map((m) => `- ${m.key}：${m.value}`).join('\n')
    }
    default:
      return `未知工具：${name}`
  }
}
