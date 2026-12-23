import fs from 'node:fs'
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
  cve?: string
  pocId?: string
  reviewStatus?: Finding['reviewStatus']
  reviewNote?: string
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
    finding.cve = input.cve ?? finding.cve
    finding.pocId = input.pocId ?? finding.pocId
    finding.reviewStatus = input.reviewStatus ?? finding.reviewStatus
    finding.reviewNote = input.reviewNote ?? finding.reviewNote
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
      cve: input.cve,
      pocId: input.pocId,
      reviewStatus: input.reviewStatus,
      reviewNote: input.reviewNote,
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

/* ============ 0.7.0 CVE 适用性 / PoC 记录 / 独立复核 / 专业报告 ============ */

export function appendCveMatrix(runId: string, rows: import('../shared/types').CveApplicability[]): void {
  const run = getRun(runId)
  if (!run || rows.length === 0) return
  const map = new Map<string, import('../shared/types').CveApplicability>()
  for (const row of [...(run.cveMatrix || []), ...rows]) {
    map.set(`${row.cve}@${row.component}`, row)
  }
  run.cveMatrix = [...map.values()]
  touch(run)
}

export function appendPocRun(runId: string, record: import('../shared/types').PocRunRecord): void {
  const run = getRun(runId)
  if (!run) return
  run.pocRuns = [...(run.pocRuns || []), record].slice(-100)
  touch(run)
}

/** 独立复核：证据不足的发现标记 needs_review，报告输出时自动排除 */
export function reviewFinding(
  runId: string,
  findingId: string,
  verdict: 'reviewed' | 'needs_review',
  note: string
): Finding | undefined {
  const run = getRun(runId)
  if (!run) return undefined
  const f = run.findings.find((x) => x.id === findingId)
  if (!f) return undefined
  f.reviewStatus = verdict
  f.reviewNote = note
  f.updatedAt = Date.now()
  touch(run)
  return f
}

/** 生成结构化专业报告（只输出已确认且复核通过的发现） */
export function generateReport(runId: string): { ok: boolean; path?: string; message?: string } {
  const run = getRun(runId)
  if (!run) return { ok: false, message: '找不到渗透运行记录' }
  if (!run.reportPath) return { ok: false, message: '未配置报告输出路径' }
  const sevRank: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 }
  const confirmed = run.findings
    .filter((f) => f.status === 'confirmed' && f.reviewStatus !== 'needs_review')
    .sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9))
  const excluded = run.findings.filter((f) => f.status === 'confirmed' && f.reviewStatus === 'needs_review')
  const matrix = run.cveMatrix || []
  const hits = matrix.filter((m) => m.applicability === 'hit')
  const uncertain = matrix.filter((m) => m.applicability === 'uncertain')
  const pocRuns = run.pocRuns || []

  const lines: string[] = [
    `# 渗透测试报告 · ${run.title}`,
    '',
    `报告生成：${new Date().toLocaleString('zh-CN')}｜阶段：${run.stage}｜状态：${run.status}`,
    '',
    '## 1. 授权与测试范围',
    `- 授权目标：${run.scope.targets.join('、') || '（无）'}`,
    `- 排除目标：${run.scope.exclusions.join('、') || '（无）'}`,
    `- 授权人/凭证：${run.scope.authorizedBy}｜窗口：${run.scope.window || '未限定'}`,
    `- 测试方式：指纹识别 → 官方漏洞适用性判定 → 非破坏性 PoC 验证 → 无公开洞则源码审计；恶意代码与严重破坏性攻击不在范围内。`,
    '',
    '## 2. 资产清单',
    ...(run.assets.length ? run.assets.map((a, i) => `${i + 1}. ${a}`) : ['（未记录资产）']),
    '',
    '## 3. 官方漏洞适用性矩阵',
    ...(matrix.length
      ? ['| CVE | 组件 | 版本 | 判定 | CVSS | 修复版本 | 来源 |', '|---|---|---|---|---|---|---|',
        ...matrix.map((m) => `| ${m.cve} | ${m.component} | ${m.version} | ${m.applicability === 'hit' ? '命中' : m.applicability === 'uncertain' ? '存疑' : '不适用'} | ${m.cvss ?? '—'} | ${m.patchVersion || '—'} | ${m.sourceId} |`),
        '',
        `命中 ${hits.length} 条、存疑 ${uncertain.length} 条。存疑项须人工核对版本与前置配置，不得直接认定为漏洞。`]
      : ['（未执行适用性判定）']),
    '',
    '## 4. 已确认发现',
    ...(confirmed.length
      ? confirmed.flatMap((f, i) => [
        `### ${i + 1}. [${f.severity.toUpperCase()}] ${f.title}`,
        `- 类型：${f.type}｜目标：${f.target}${f.cve ? `｜CVE：${f.cve}` : ''}${f.pocId ? `｜PoC：${f.pocId}` : ''}`,
        `- 详情：${f.detail}`,
        f.evidence ? `- 证据摘要：\n\n\`\`\`\n${f.evidence.slice(0, 2000)}\n\`\`\`` : '',
        `- 溯源：${f.sourceTool || '—'} / toolCallId=${f.toolCallId || '—'}｜复核：${f.reviewStatus || '待复核'}${f.reviewNote ? `（${f.reviewNote}）` : ''}`,
        f.retest ? `- 复测：${{ still_reproducible: '仍可复现', fixed: '已修复', inconclusive: '不确定' }[f.retest.verdict]}（${f.retest.note || '无备注'}）` : '- 复测：未登记',
        ''
      ])
      : ['（无经复核通过的确认发现）']),
    ...(excluded.length ? ['> 另有 ' + excluded.length + ' 条确认发现因证据复核未通过（needs_review）未纳入正文。', ''] : []),
    '## 5. 非破坏性 PoC 验证记录',
    ...(pocRuns.length
      ? pocRuns.slice(-30).map((p) => `- ${p.pocId} @ ${p.target} → ${p.verdict}：${p.summary}`)
      : ['（无 PoC 执行记录）']),
    '',
    '## 6. 修复建议',
    ...(hits.length
      ? hits.slice(0, 12).map((m) => `- ${m.cve}：升级至 ${m.patchVersion || '官方修复版本'}，并复核官方公告 ${m.sourceId}`)
      : ['- 依据已确认发现逐项修复；对存疑项先核实版本与配置，再决定处置。']),
    '',
    '## 7. 阶段记录',
    ...(run.notes.slice(-15).map((n) => `- ${n}`)),
    '',
    '---',
    '本报告仅基于授权范围内的非破坏性验证生成；无论是自动或人工复核，结论均应以实际业务上下文为准。'
  ].filter((l) => l !== '' || true)

  try {
    fs.mkdirSync(path.dirname(run.reportPath), { recursive: true })
    fs.writeFileSync(run.reportPath, lines.join('\n'), 'utf8')
    touch(run)
    return { ok: true, path: run.reportPath }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}
