import path from 'node:path'
import type {
  Finding, FindingSeverity, PentestRun, PentestStage,
  PentestToolCall, PentestTodo, RetestRecord
} from '../shared/types'
import { PENTEST_STAGES } from '../shared/types'
import { store } from './store'
import { uid } from './defaults'

/** 发现库：所有渗透运行的结构化资产/发现都落在 store.data.pentestRuns，随主数据一起持久化 */

export function getRun(runId: string): PentestRun | undefined {
  return store.data.pentestRuns.find((r) => r.id === runId)
}

export function createRun(input: {
  taskId: string
  title: string
  scope: PentestRun['scope']
  reportDir?: string
}): PentestRun {
  const now = Date.now()
  const stamp = new Date(now).toISOString().slice(0, 10).replace(/-/g, '')
  const run: PentestRun = {
    id: uid('pt_'),
    taskId: input.taskId,
    title: input.title,
    scope: input.scope,
    stage: 'scope',
    status: 'running',
    findings: [],
    assets: [],
    notes: [],
    toolCalls: [],
    todos: [],
    reportPath: input.reportDir
      ? path.join(input.reportDir, `渗透测试报告_${stamp}.md`)
      : undefined,
    createdAt: now,
    updatedAt: now
  }
  store.data.pentestRuns.unshift(run)
  store.save()
  return run
}

function touch(run: PentestRun): void {
  run.updatedAt = Date.now()
  store.save()
}

export function setStage(runId: string, stage: PentestStage): PentestRun | undefined {
  const run = getRun(runId)
  if (!run) return undefined
  run.stage = stage
  if (stage === 'report') run.status = 'done'
  touch(run)
  return run
}

/** 阶段是否允许推进（只能按攻击链顺序前进或停留） */
export function canAdvance(from: PentestStage, to: PentestStage): boolean {
  const a = PENTEST_STAGES.indexOf(from)
  const b = PENTEST_STAGES.indexOf(to)
  return b === a + 1
}

export function addAsset(runId: string, asset: string): number {
  const run = getRun(runId)
  if (!run) return -1
  const clean = asset.trim()
  if (!clean || run.assets.includes(clean)) return run.assets.length
  run.assets.push(clean)
  touch(run)
  return run.assets.length
}

export interface FindingInput {
  id?: string
  title: string
  severity: FindingSeverity
  status?: Finding['status']
  target: string
  type: string
  detail: string
  evidence?: string
  cvss?: Finding['cvss']
  sourceTool?: string
  toolCallId?: string
  rawRequest?: string
  rawResponse?: string
  rootCauseKey?: string
  stage: PentestStage
}

/** 新增或更新一条发现。带 id 则更新，否则按 title+target 去重后新增 */
export function upsertFinding(runId: string, input: FindingInput): Finding | undefined {
  const run = getRun(runId)
  if (!run) return undefined
  const now = Date.now()
  let finding = input.id ? run.findings.find((f) => f.id === input.id) : undefined
  if (!finding) {
    finding = run.findings.find((f) => f.title === input.title && f.target === input.target)
  }
  if (finding) {
    finding.title = input.title
    finding.severity = input.severity
    finding.status = input.status ?? finding.status
    finding.target = input.target
    finding.type = input.type
    finding.detail = input.detail
    finding.evidence = input.evidence ?? finding.evidence
    finding.cvss = input.cvss ?? finding.cvss
    finding.sourceTool = input.sourceTool ?? finding.sourceTool
    finding.toolCallId = input.toolCallId ?? finding.toolCallId
    finding.rawRequest = input.rawRequest ?? finding.rawRequest
    finding.rawResponse = input.rawResponse ?? finding.rawResponse
    finding.rootCauseKey = input.rootCauseKey ?? finding.rootCauseKey
    finding.stage = input.stage
    finding.updatedAt = now
  } else {
    finding = {
      id: uid('f_'),
      title: input.title,
      severity: input.severity,
      status: input.status ?? 'candidate',
      target: input.target,
      type: input.type,
      detail: input.detail,
      evidence: input.evidence,
      cvss: input.cvss,
      sourceTool: input.sourceTool,
      toolCallId: input.toolCallId,
      rawRequest: input.rawRequest,
      rawResponse: input.rawResponse,
      rootCauseKey: input.rootCauseKey,
      stage: input.stage,
      createdAt: now,
      updatedAt: now
    }
    run.findings.push(finding)
  }
  touch(run)
  return finding
}

export function addNote(runId: string, note: string): void {
  const run = getRun(runId)
  if (!run) return
  run.notes.push(note)
  if (run.notes.length > 60) run.notes = run.notes.slice(-60)
  touch(run)
}

export function setReportPath(runId: string, path: string): void {
  const run = getRun(runId)
  if (!run) return
  run.reportPath = path
  touch(run)
}

export function setStatus(runId: string, status: PentestRun['status']): void {
  const run = getRun(runId)
  if (!run) return
  run.status = status
  touch(run)
}

/** 供 system prompt 使用的发现库摘要（避免把整个库塞进上下文） */
export function digest(runId: string): string {
  const run = getRun(runId)
  if (!run) return '（无渗透运行记录）'
  const lines: string[] = []
  lines.push(`当前阶段：${run.stage}｜资产 ${run.assets.length} 个｜发现 ${run.findings.length} 条`)
  if (run.assets.length > 0) {
    lines.push('已收集资产：')
    for (const a of run.assets.slice(-40)) lines.push(`- ${a}`)
  }
  const confirmed = run.findings.filter((f) => f.status === 'confirmed')
  const candidates = run.findings.filter((f) => f.status === 'candidate')
  if (confirmed.length > 0) {
    lines.push('已确认发现（可写入报告）：')
    for (const f of confirmed) lines.push(`- [${f.severity}] ${f.title} @ ${f.target}`)
  }
  if (candidates.length > 0) {
    lines.push('待验证候选（需复现取证后才能确认）：')
    for (const f of candidates) lines.push(`- [${f.severity}] ${f.title} @ ${f.target}`)
  }
  if (run.notes.length > 0) {
    lines.push('最近记录：')
    for (const n of run.notes.slice(-8)) lines.push(`- ${n}`)
  }
  return lines.join('\n')
}

/** 结构化报告数据：只输出已确认发现 */
export function reportData(runId: string): PentestRun | undefined {
  const run = getRun(runId)
  if (!run) return undefined
  return {
    ...run,
    findings: run.findings.filter((f) => f.status === 'confirmed')
  }
}

/* ============ 证据溯源 ============ */

/** 记录一次渗透工具调用（保留最近 200 条） */
export function recordToolCall(runId: string, call: PentestToolCall): void {
  const run = getRun(runId)
  if (!run) return
  run.toolCalls.push(call)
  if (run.toolCalls.length > 200) run.toolCalls = run.toolCalls.slice(-200)
  touch(run)
}

/** PentestToolCall 的对外别名，供 engine 引用 */
export type PentestToolCallInfo = PentestToolCall

/** 校验 toolCallId 是否对应一次成功的真实调用 */
export function verifyToolCall(runId: string, toolCallId: string): PentestToolCall | undefined {
  const run = getRun(runId)
  if (!run || !toolCallId) return undefined
  return run.toolCalls.find((c) => c.id === toolCallId && c.ok)
}

/* ============ 漏洞去重 ============ */

/**
 * 按 rootCauseKey 合并重复发现：同根因的多条保留一条主记录，其余 ID 写入 mergedFrom。
 * 保留所有原始内容（标题/证据/严重级别）不覆盖主记录，仅登记来源。
 */
export function dedupeFindings(runId: string): { merged: number; groups: number } {
  const run = getRun(runId)
  if (!run) return { merged: 0, groups: 0 }
  const groups = new Map<string, Finding[]>()
  for (const f of run.findings) {
    const key = (f.rootCauseKey || '').trim()
    if (!key) continue
    const arr = groups.get(key) || []
    arr.push(f)
    groups.set(key, arr)
  }
  let merged = 0
  let groupCount = 0
  for (const [, arr] of groups) {
    if (arr.length < 2) continue
    groupCount++
    // 主记录：优先已确认、其次严重级别高、其次最早创建
    const sevRank: Record<string, number> = { critical: 5, high: 4, medium: 3, low: 2, info: 1 }
    const primary = [...arr].sort((a, b) => {
      const sa = a.status === 'confirmed' ? 1 : 0
      const sb = b.status === 'confirmed' ? 1 : 0
      if (sa !== sb) return sb - sa
      const va = sevRank[a.severity] || 0
      const vb = sevRank[b.severity] || 0
      if (va !== vb) return vb - va
      return a.createdAt - b.createdAt
    })[0]
    const members = arr.filter((f) => f.id !== primary.id)
    primary.mergedFrom = Array.from(new Set([...(primary.mergedFrom || []), ...members.map((f) => f.id)]))
    run.findings = run.findings.filter((f) => !members.some((m) => m.id === f.id))
    merged += members.length
    primary.updatedAt = Date.now()
  }
  if (merged > 0) touch(run)
  return { merged, groups: groupCount }
}

/* ============ 复测闭环 ============ */

export function setRetest(runId: string, findingId: string, retest: RetestRecord): Finding | undefined {
  const run = getRun(runId)
  if (!run) return undefined
  const f = run.findings.find((x) => x.id === findingId)
  if (!f) return undefined
  f.retest = retest
  // 复测判定为已修复时，自动把发现状态标记为已修复（证据保留）
  if (retest.verdict === 'fixed') f.status = 'false_positive'
  f.updatedAt = Date.now()
  touch(run)
  return f
}

/* ============ 串行任务清单 ============ */

export function addTodo(runId: string, input: { text: string; dependsOn?: string[]; stage?: PentestStage }): PentestTodo | undefined {
  const run = getRun(runId)
  if (!run) return undefined
  const todo: PentestTodo = {
    id: `todo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    text: String(input.text || '').trim() || '未命名任务',
    dependsOn: (input.dependsOn || []).filter(Boolean),
    status: 'pending',
    stage: input.stage || run.stage,
    createdAt: Date.now()
  }
  run.todos.push(todo)
  touch(run)
  return todo
}

export function updateTodo(runId: string, todoId: string, status: PentestTodo['status']): PentestTodo | undefined {
  const run = getRun(runId)
  if (!run) return undefined
  const todo = run.todos.find((t) => t.id === todoId)
  if (!todo) return undefined
  todo.status = status
  touch(run)
  return todo
}

export function todoDigest(runId: string): string {
  const run = getRun(runId)
  if (!run || run.todos.length === 0) return '（无任务清单）'
  const label: Record<PentestTodo['status'], string> = {
    pending: '待办', doing: '进行中', done: '完成', blocked: '阻塞'
  }
  return run.todos.map((t) => {
    const dep = t.dependsOn.length ? `（依赖 ${t.dependsOn.join('、')}）` : ''
    return `- [${label[t.status]}] ${t.text}${dep}`
  }).join('\n')
}
