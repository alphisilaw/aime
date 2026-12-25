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

/** 任务模式：普通对话或渗透测试编排 */
export type TaskMode = 'general' | 'pentest'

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
  /** 渗透测试模式标记，缺省视为 general */
  mode?: TaskMode
  /** 关联的渗透测试运行 ID */
  pentestRunId?: string
}

/* ============ 渗透测试子系统 ============ */

/** 起始目标与授权记录：仅在用户开启「目标边界约束」时作为执行层硬护栏 */
export interface PentestScope {
  /** 允许的目标：域名、IP、CIDR、URL，支持通配符（*.example.com） */
  targets: string[]
  /** 排除的目标（优先级高于 targets） */
  exclusions: string[]
  /** 授权人/授权凭证编号 */
  authorizedBy: string
  /** 授权时间 ISO 字符串 */
  authorizedAt: string
  /** 测试时间窗口说明 */
  window?: string
  /** 禁止动作补充说明 */
  forbidden?: string
  /** 用户已确认仅测试自有/已授权目标 */
  confirmed: boolean
}

/** 渗透阶段 */
export type PentestStage = 'scope' | 'recon' | 'fingerprint' | 'discovery' | 'verify' | 'report'
export const PENTEST_STAGES: PentestStage[] = ['scope', 'recon', 'fingerprint', 'discovery', 'verify', 'report']

export const STAGE_LABEL: Record<PentestStage, string> = {
  scope: '范围确认',
  recon: '信息收集',
  fingerprint: '指纹识别',
  discovery: '漏洞发现',
  verify: '证据验证',
  report: '生成报告'
}

/** 发现严重级别 */
export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info'
/** 发现状态：候选需验证后才升级为确认 */
export type FindingStatus = 'candidate' | 'confirmed' | 'false_positive'

export interface Finding {
  id: string
  title: string
  severity: FindingSeverity
  status: FindingStatus
  /** 目标 URL / 主机 / 端点 */
  target: string
  /** 漏洞类型（如 SSE 未授权、目录遍历） */
  type: string
  /** 发现依据与复现步骤 */
  detail: string
  /** 证据：请求/响应片段、截图路径等 */
  evidence?: string
  /** CVSS 3.1 向量与评分（可选） */
  cvss?: { vector?: string; score?: number }
  /** 工具溯源：这条发现来自哪次真实工具调用 */
  sourceTool?: string
  /** 该工具调用的 ID（对应 PentestRun.toolCalls） */
  toolCallId?: string
  /** 原始请求证据 */
  rawRequest?: string
  /** 原始响应证据 */
  rawResponse?: string
  /** 根因指纹：用于去重，相同根因的发现合并到一条主记录 */
  rootCauseKey?: string
  /** 被合并进本条主记录的原始发现 ID（去重后保留溯源） */
  mergedFrom?: string[]
  /** 复测记录 */
  retest?: RetestRecord
  /** 关联 CVE（官方漏洞适用性命中时填写） */
  cve?: string
  /** 使用的非破坏性 PoC 模板 ID */
  pocId?: string
  /** 独立复核状态：needs_review 表示证据不足、不应直接进报告 */
  reviewStatus?: 'pending' | 'reviewed' | 'needs_review'
  reviewNote?: string
  /** 所属阶段 */
  stage: PentestStage
  createdAt: number
  updatedAt: number
}

/** 复测记录：验证已确认发现是否仍可复现 */
export interface RetestRecord {
  verdict: 'still_reproducible' | 'fixed' | 'inconclusive'
  note: string
  evidence?: string
  testedAt: number
}

/** 工具调用留痕：confirmed 发现必须能追溯到一次真实调用 */
export interface PentestToolCall {
  id: string
  name: string
  args: string
  result: string
  ok: boolean
  at: number
}

/** CVE 适用性判定结果 */
export interface CveApplicability {
  cve: string
  component: string
  version: string
  /** hit=版本命中；uncertain=版本未知或需人工确认；miss=不在影响范围 */
  applicability: 'hit' | 'uncertain' | 'miss'
  cvss?: number
  kev?: boolean
  epss?: number
  patchVersion?: string
  probePath?: string
  note: string
  sourceId: string
}

/** 一次非破坏性 PoC 执行记录 */
export interface PocRunRecord {
  id: string
  pocId: string
  target: string
  verdict: 'indicated' | 'not_indicated' | 'inconclusive'
  summary: string
  request?: string
  response?: string
  toolCallId?: string
  at: number
}

/** 轻量数据集元信息 */
export interface DatasetInfo {
  id: string
  name: string
  kind: 'fingerprints' | 'cve' | 'poc' | 'wordlists' | 'methodology' | 'custom'
  count: number
  license: string
  source: string
  builtin: boolean
  enabled: boolean
}

/** 一次渗透运行：发现库 + 阶段状态，落盘支持断点续跑 */
export interface PentestRun {
  id: string
  taskId: string
  title: string
  scope: PentestScope
  stage: PentestStage
  status: 'running' | 'paused' | 'done' | 'aborted'
  findings: Finding[]
  /** 收集到的资产（主机、服务、端点） */
  assets: string[]
  /** 阶段备注 / 每轮摘要 */
  notes: string[]
  /** 工具调用留痕（供证据溯源；只保留最近 200 条） */
  toolCalls: PentestToolCall[]
  /** 串行任务清单：记录攻击链的依赖关系与完成状态 */
  todos: PentestTodo[]
  /** 官方漏洞适用性矩阵 */
  cveMatrix?: CveApplicability[]
  /** 非破坏性 PoC 执行记录 */
  pocRuns?: PocRunRecord[]
  /** 生成的报告路径 */
  reportPath?: string
  createdAt: number
  updatedAt: number
}

/** 任务清单项：支持依赖，用于表达攻击链顺序 */
export interface PentestTodo {
  id: string
  text: string
  /** 依赖的 todo id，全部 done 后本项才可执行 */
  dependsOn: string[]
  status: 'pending' | 'doing' | 'done' | 'blocked'
  stage: PentestStage
  createdAt: number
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
  /** 0.8.0 可配置测试边界（默认宽松，仅保留破坏性红线） */
  pentestPolicy?: import('./pentest-policy').PentestPolicy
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
  pentestRuns: PentestRun[]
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
  /** 渗透阶段推进 */
  | { type: 'pentest.stage'; taskId: string; runId: string; stage: PentestStage }
  /** 发现库变更（新增/更新发现、资产） */
  | { type: 'pentest.update'; taskId: string; runId: string }
  /** 报告生成完成 */
  | { type: 'pentest.report'; taskId: string; runId: string; path: string }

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
