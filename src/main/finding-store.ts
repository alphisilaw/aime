import path from 'node:path'
import type { Finding, FindingSeverity, PentestRun, PentestStage } from '../shared/types'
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
