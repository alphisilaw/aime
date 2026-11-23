export type Role = 'user' | 'assistant' | 'system' | 'tool'

export interface ToolCallRecord {
  id: string
  name: string
  args: string
  result?: string
  ok?: boolean
  startedAt?: number
  endedAt?: number
}

export interface Attachment {
  id: string
  name: string
  path: string
  size: number
  text?: string
  kind: 'text' | 'binary'
}

export interface Message {
  id: string
  role: Role
  content: string
  reasoning?: string
  createdAt: number
  toolCalls?: ToolCallRecord[]
  attachments?: Attachment[]
  usage?: { input: number; output: number; total: number }
  durationMs?: number
  error?: string
}

export type TaskStatus = 'idle' | 'running' | 'done' | 'error' | 'aborted'

export interface Task {
  id: string
  title: string
  assistantId?: string
  employeeId?: string
  spaceId?: string
  createdAt: number
  updatedAt: number
  status: TaskStatus
  messages: Message[]
}

export interface Assistant {
  id: string
  name: string
  emoji: string
  role: string
  instructions: string
  model?: string
  knowledgeIds: string[]
  createdAt: number
  archived?: boolean
}

export interface Space {
  id: string
  name: string
  path: string
  createdAt: number
}

/** 虚拟员工：一个可独立配置、长期在岗的 Agent 个体 */
export interface Employee {
  id: string
  name: string
  emoji: string
  title: string
  department?: string
  instructions: string
  model?: string
  spaceId?: string
  knowledgeIds: string[]
  skillIds: string[]
  enabled: boolean
  createdAt: number
  lastActiveAt?: number
}

export interface KnowledgeItem {
  id: string
  name: string
  kind: 'file' | 'text' | 'link'
  content: string
  path?: string
  size: number
  createdAt: number
}

export interface Skill {
  id: string
  name: string
  description: string
  icon: string
  prompt: string
  enabled: boolean
  builtin?: boolean
  /** 导入来源（文件名或仓库名），内置技能为「内置」 */
  source?: string
}

export interface Schedule {
  id: string
  name: string
  prompt: string
  assistantId?: string
  repeat: 'daily' | 'weekly' | 'once'
  time: string
  weekdays: number[]
  date?: string
  enabled: boolean
  lastRunAt?: number
}

export interface MemoryEntry {
  key: string
  value: string
  updatedAt: number
  hits: number
}

export interface Settings {
  provider: 'bailian' | 'deepseek' | 'openai' | 'custom'
  baseURL: string
  apiKey: string
  model: string
  models: string[]
  permission: 'default' | 'auto' | 'readonly'
  /** 执行前确认模式下，自动放行只读信息收集类命令（风险分级见 shared/risk.ts） */
  autoApproveRecon?: boolean
  theme: 'light' | 'dark'
  userName: string
}

export interface AppData {
  tasks: Task[]
  assistants: Assistant[]
  employees: Employee[]
  spaces: Space[]
  knowledge: KnowledgeItem[]
  skills: Skill[]
  schedules: Schedule[]
  memories: MemoryEntry[]
  settings: Settings
}

export type EngineEvent =
  | { type: 'task.status'; taskId: string; status: TaskStatus }
  | { type: 'user.message'; taskId: string; message: Message }
  | { type: 'assistant.start'; taskId: string; messageId: string }
  | { type: 'assistant.delta'; taskId: string; messageId: string; text: string }
  | { type: 'assistant.thinking'; taskId: string; messageId: string; text: string }
  | { type: 'tool.start'; taskId: string; call: ToolCallRecord }
  | { type: 'tool.end'; taskId: string; callId: string; ok: boolean; result: string }
  | { type: 'assistant.end'; taskId: string; messageId: string; usage?: Message['usage']; durationMs?: number; error?: string }
  | { type: 'task.updated'; taskId: string; title?: string }
  | { type: 'approval.request'; taskId: string; callId: string; tool: string; args: string }

export interface ApprovalRequest {
  taskId: string
  callId: string
  tool: string
  args: string
}

export type PreviewKind = 'text' | 'markdown' | 'image' | 'html' | 'pdf' | 'docx' | 'xlsx'

/** 主进程读文件给预览面板的返回值 */
export interface PreviewPayload {
  ok: boolean
  message?: string
  file?: {
    name: string
    path: string
    kind: PreviewKind
    content: string
    /** 图片的 dataURL */
    dataUrl?: string
    /** PDF 的 aime-file:// 地址 */
    url?: string
    /** Office 文件的 base64 原始字节 */
    data?: string
    /** 老版二进制 .doc，前端提示用系统程序打开 */
    legacy?: boolean
    size?: number
  }
}
