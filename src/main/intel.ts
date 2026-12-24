import fs from 'node:fs'
import path from 'node:path'
import type { CveApplicability, DatasetInfo } from '../shared/types'
import fingerprintsJson from './datasets/fingerprints.json'
import cveIndexJson from './datasets/cve-index.json'
import wordlistsJson from './datasets/wordlists.json'
import methodologyJson from './datasets/methodology.json'
import pocCatalogJson from './datasets/poc-catalog.json'

/**
 * 0.7.2 万条级轻量情报与数据集层：
 * - 安装包内置约 4MB / 4 万条结构化索引（NVD、KEV/EPSS、nuclei 元数据、SecLists 裁剪字典、方法论）。
 * - 仅保留结构化文本与元数据，不含可执行利用代码、恶意样本与真实凭据。
 * - 88GB 级重资产不进 Git、不进安装包；用户可按需导入合规轻量数据集到本地目录。
 * - 离线仅做优先级与版本初筛，正式 CVSS / KEV / EPSS 以在线权威源为准。
 */

export interface FingerprintMatch {
  name: string
  component: string
  version?: string
}

interface FingerprintRule {
  name: string
  component: string
  header?: string
  body?: string
  banner?: string
  versionGroup?: number
}

interface CveEntry {
  cve: string
  component: string
  affected: string
  fixedVersion: string
  cvss?: number
  epss?: number
  epssPercentile?: number
  kev?: boolean
  published?: string
  summary: string
  probePath?: string
  probeFeature?: string
  nonDestructiveCheck?: string
  officialRef?: string
}

const FP_RULES = fingerprintsJson.rules as FingerprintRule[]
export const FP_TECH_INDEX = ((fingerprintsJson as any).techIndex || []) as string[]
const CVE_ENTRIES = cveIndexJson.entries as CveEntry[]
const CVE_MAP = new Map<string, CveEntry>()
for (const e of CVE_ENTRIES) CVE_MAP.set(e.cve.toUpperCase(), e)
export const WORDLISTS = wordlistsJson
export const POC_CATALOG = pocCatalogJson.templates as Array<Record<string, any>>
export const DETECTION_INDEX = ((pocCatalogJson as any).detectionIndex || []) as Array<{
  id: string
  protocol: string
  category: string
  cve?: string
  path: string
}>
export const METHODOLOGY = methodologyJson.items as Array<{ level: string; title: string; content: string }>

/** 从响应头 / 正文 / 服务 banner 匹配技术栈与版本 */
export function matchFingerprints(input: {
  header?: string
  body?: string
  banner?: string
}): FingerprintMatch[] {
  const header = input.header || ''
  const body = input.body || ''
  const banner = input.banner || ''
  const out: FingerprintMatch[] = []
  const seen = new Set<string>()
  for (const rule of FP_RULES) {
    const candidates = ([
      [rule.header, header],
      [rule.body, body],
      [rule.banner, banner]
    ] as Array<[string | undefined, string]>)
      .filter(([p, t]) => !!p && !!t)
      .map(([p, t]) => ({ pattern: p as string, text: t }))
    let found: RegExpExecArray | null = null
    for (const c of candidates) {
      try {
        const m = new RegExp(c.pattern, 'i').exec(c.text)
        if (m) { found = m; break }
      } catch {
        /* 忽略非法正则 */
      }
    }
    if (!found) continue
    const version = rule.versionGroup ? found[rule.versionGroup] : undefined
    const key = rule.component
    if (seen.has(key)) {
      const prev = out.find((x) => x.component === key)
      if (prev && version && !prev.version) prev.version = version
      continue
    }
    seen.add(key)
    out.push({ name: rule.name, component: rule.component, version })
  }
  return out
}

function versionTuple(v: string): number[] {
  return (String(v || '').match(/\d+/g) || []).slice(0, 4).map(Number)
}

function compareVersion(a: string, b: string): number {
  const x = versionTuple(a)
  const y = versionTuple(b)
  const len = Math.max(x.length, y.length)
  for (let i = 0; i < len; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d !== 0) return d > 0 ? 1 : -1
  }
  return 0
}

/** 解析简化版本区间；无法解析时返回 null（=> 适用性存疑，不臆断命中） */
function parseAffected(affected: string): ((v: string) => boolean) | null {
  const s = String(affected || '').trim()
  const range = s.match(/([0-9][\d.]*(?:-[a-z0-9]+)?)\s*<=\s*v\s*<=\s*([0-9][\d.]*(?:-[a-z0-9]+)?)/i)
  if (range) return (v) => compareVersion(v, range[1]) >= 0 && compareVersion(v, range[2]) <= 0
  const upper = s.match(/(?:v\s*<\s*|<=\s*|<s?\s*)([0-9][\d.]*)/i)
  if (upper && !/[合|/]/.test(s)) return (v) => compareVersion(v, upper[1]) < 0
  const eq = s.match(/^([0-9][\d.]*)$/)
  if (eq) return (v) => compareVersion(v, eq[1]) === 0
  return null
}

/** 基于指纹生成 CVE 适用性矩阵：命中 / 存疑 / 不适用 */
export function buildCveMatrix(fps: FingerprintMatch[]): CveApplicability[] {
  const out: CveApplicability[] = []
  for (const entry of CVE_ENTRIES) {
    const fp = fps.find((f) => f.component === entry.component)
    if (!fp) continue
    const test = parseAffected(entry.affected)
    const applicability: CveApplicability['applicability'] = !fp.version || !test
      ? 'uncertain'
      : test(fp.version)
        ? 'hit'
        : 'miss'
    out.push({
      cve: entry.cve,
      component: fp.name,
      version: fp.version || '未知',
      applicability,
      cvss: entry.cvss,
      patchVersion: entry.fixedVersion,
      probePath: entry.probePath || undefined,
      note: `${entry.summary}｜影响范围：${entry.affected}｜非破坏性验证：${entry.nonDestructiveCheck || '版本与配置核查'}${
        applicability === 'uncertain' ? '｜版本未精确识别，需人工确认适用性' : ''
      }`,
      sourceId: entry.officialRef || `NVD:${entry.cve}`
    })
  }
  const rank = { hit: 0, uncertain: 1, miss: 2 }
  return out.sort((a, b) =>
    rank[a.applicability] - rank[b.applicability] || (b.cvss ?? 0) - (a.cvss ?? 0)
  )
}

export function getCveEntry(cve: string): CveEntry | undefined {
  return CVE_MAP.get(String(cve || '').trim().toUpperCase())
}

interface IndexedDoc {
  title: string
  text: string
  hay: string
  titleLower: string
}

let staticDocs: IndexedDoc[] | null = null
const searchCache = new Map<string, string>()

/** 一次性构建静态检索索引，避免每次检索重复拼接数万条文本 */
function buildStaticDocs(): IndexedDoc[] {
  if (staticDocs) return staticDocs
  const raw: Array<{ title: string; text: string }> = [
    ...METHODOLOGY.map((m) => ({ title: `[${m.level}] ${m.title}`, text: m.content })),
    ...CVE_ENTRIES.map((e) => ({
      title: `${e.cve} · ${e.component}`,
      text: `${e.summary} 影响 ${e.affected} 修复 ${e.fixedVersion} CVSS ${e.cvss ?? '未内置'}${
        e.kev ? ' KEV 在野利用' : ''}${e.epss != null ? ` EPSS ${e.epss}` : ''} ${e.nonDestructiveCheck || ''} ${e.officialRef || ''}`
    })),
    ...POC_CATALOG.map((p) => ({
      title: `PoC · ${p.id} ${p.name}`,
      text: `${p.category} ${p.desc} 参数 ${(p.args || []).join(', ')}`
    })),
    ...DETECTION_INDEX.map((d) => ({
      title: `检测规则 · ${d.id}`,
      text: `${d.protocol} ${d.category} ${d.cve || ''} ${d.path}`
    })),
    ...FP_TECH_INDEX.map((t) => ({
      title: `技术目录 · ${t}`,
      text: `常见 Web 技术栈指纹目录：${t}`
    }))
  ]
  staticDocs = raw.map((d) => ({
    ...d,
    hay: (d.title + '\n' + d.text).toLowerCase(),
    titleLower: d.title.toLowerCase()
  }))
  return staticDocs
}

/** 万条级轻量数据集检索：方法论 + CVE/KEV/EPSS + PoC + 检测规则索引 + 技术目录 + 自定义语料 */
export function searchIntel(query: string, dataDir?: string): string {
  const q = String(query || '').trim()
  const terms = q.toLowerCase().split(/[\s,，。；;、]+/).filter((t) => t.length > 1)
  if (terms.length === 0) return '请提供检索关键词。'
  const cacheKey = q.toLowerCase() + '|' + (dataDir || '')
  if (!dataDir && searchCache.has(cacheKey)) return searchCache.get(cacheKey)!

  const cveExact = q.toUpperCase().match(/CVE-\d{4}-\d{4,}/)?.[0]
  const scored: Array<{ title: string; text: string; score: number }> = []
  let hits = 0
  for (const d of buildStaticDocs()) {
    let score = 0
    for (const t of terms) {
      if (d.hay.includes(t)) score += 1
      if (d.titleLower.includes(t)) score += 3
    }
    if (cveExact && d.titleLower.includes(cveExact.toLowerCase())) score += 20
    if (score > 0) {
      hits++
      scored.push({ title: d.title, text: d.text, score })
    }
  }
  if (dataDir) {
    for (const item of loadCustomDatasets(dataDir)) {
      if (!item.enabled) continue
      const text = item.content.slice(0, 20000)
      const hay = (item.name + '\n' + text).toLowerCase()
      const score = terms.reduce((n, t) => n + (hay.includes(t) ? 2 : 0), 0)
      if (score > 0) {
        hits++
        scored.push({ title: `数据集 · ${item.name}`, text, score })
      }
    }
  }
  scored.sort((a, b) => b.score - a.score)
  const top = scored.slice(0, 12)
  if (top.length === 0) return `轻量数据集中未找到与「${query}」相关的内容。`
  const out = `命中 ${hits} 条，显示前 ${top.length} 条：\n\n` +
    top.map((d) => `【${d.title}】\n${d.text.slice(0, 700)}`).join('\n\n---\n\n')
  if (!dataDir) {
    if (searchCache.size > 40) searchCache.clear()
    searchCache.set(cacheKey, out)
  }
  return out
}

/* ============ 自定义轻量数据集管理 ============ */

interface CustomDatasetMeta {
  id: string
  fileName: string
  name: string
  kind: DatasetInfo['kind']
  count: number
  license: string
  source: string
  enabled: boolean
  content: string
}

function customDir(dataDir: string): string {
  return path.join(dataDir, 'datasets')
}

function metaFile(dataDir: string): string {
  return path.join(customDir(dataDir), 'index.json')
}

export function loadCustomDatasets(dataDir: string): CustomDatasetMeta[] {
  const file = metaFile(dataDir)
  if (!fs.existsSync(file)) return []
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveCustomDatasets(dataDir: string, items: CustomDatasetMeta[]): void {
  fs.mkdirSync(customDir(dataDir), { recursive: true })
  fs.writeFileSync(metaFile(dataDir), JSON.stringify(items, null, 2), 'utf8')
}

/** 导入前安全审查：拒绝可执行脚本特征与真实凭据 */
export function reviewDatasetText(text: string): { ok: boolean; reason?: string } {
  const s = String(text || '')
  if (/-----BEGIN (RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----|\b(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{30,}|AKIA[0-9A-Z]{16})\b/.test(s)) {
    return { ok: false, reason: '数据集中含疑似私钥或 API Key，拒绝导入' }
  }
  if (/<\?php\s|\b(eval|exec|system)\s*\(\s*\$_(GET|POST|REQUEST)|powershell[^\n]*-enc|reverse[_-]?shell/i.test(s)) {
    return { ok: false, reason: '数据集中含可执行利用代码特征，拒绝导入（仅收纯文本 / 结构化数据）' }
  }
  return { ok: true }
}

export function importDatasetFile(dataDir: string, filePath: string): { ok: boolean; message: string; info?: DatasetInfo } {
  try {
    const stat = fs.statSync(filePath)
    if (stat.size > 4 * 1024 * 1024) return { ok: false, message: '单个数据集文件请控制在 4MB 以内（本地轻量原则）' }
    const text = fs.readFileSync(filePath, 'utf8')
    const review = reviewDatasetText(text)
    if (!review.ok) return { ok: false, message: review.reason || '内容审查未通过' }
    let count = 1
    try {
      const parsed = JSON.parse(text)
      if (Array.isArray(parsed)) count = parsed.length
      else if (parsed && typeof parsed === 'object') {
        count = Object.values(parsed as Record<string, unknown>).reduce<number>((n, v) => n + (Array.isArray(v) ? v.length : 1), 0)
      }
    } catch {
      count = text.split(/\r?\n/).filter((l) => l.trim()).length
    }
    const name = path.basename(filePath)
    const id = 'ds_' + Math.random().toString(36).slice(2, 10)
    const items = loadCustomDatasets(dataDir)
    const entry: CustomDatasetMeta = {
      id, fileName: name, name,
      kind: 'custom', count, license: '用户自导入（请自行确认许可）',
      source: filePath, enabled: true, content: text
    }
    const idx = items.findIndex((x) => x.fileName === name)
    if (idx >= 0) items[idx] = { ...entry, id: items[idx].id }
    else items.push(entry)
    saveCustomDatasets(dataDir, items)
    return {
      ok: true,
      message: `已导入「${name}」（约 ${count} 条）`,
      info: {
        id: idx >= 0 ? items[idx].id : id, name, kind: 'custom', count,
        license: entry.license, source: filePath, builtin: false, enabled: true
      }
    }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

export function setDatasetEnabled(dataDir: string, id: string, enabled: boolean): void {
  const items = loadCustomDatasets(dataDir)
  const item = items.find((x) => x.id === id)
  if (item) {
    item.enabled = enabled
    saveCustomDatasets(dataDir, items)
  }
}

export function removeDataset(dataDir: string, id: string): void {
  saveCustomDatasets(dataDir, loadCustomDatasets(dataDir).filter((x) => x.id !== id))
}

export function listDatasets(dataDir?: string): DatasetInfo[] {
  const builtin: DatasetInfo[] = [
    {
      id: fingerprintsJson.id, name: fingerprintsJson.name, kind: 'fingerprints',
      count: FP_RULES.length + FP_TECH_INDEX.length,
      license: fingerprintsJson.license, source: fingerprintsJson.source,
      builtin: true, enabled: true
    },
    {
      id: cveIndexJson.id, name: cveIndexJson.name, kind: 'cve',
      count: CVE_ENTRIES.length, license: cveIndexJson.license, source: cveIndexJson.source,
      builtin: true, enabled: true
    },
    {
      id: wordlistsJson.id, name: wordlistsJson.name, kind: 'wordlists',
      count: WORDLISTS.dirs.length + WORDLISTS.params.length + WORDLISTS.subdomains.length,
      license: wordlistsJson.license, source: wordlistsJson.source, builtin: true, enabled: true
    },
    {
      id: pocCatalogJson.id, name: pocCatalogJson.name, kind: 'poc',
      count: POC_CATALOG.length + DETECTION_INDEX.length,
      license: pocCatalogJson.license, source: pocCatalogJson.source,
      builtin: true, enabled: true
    },
    {
      id: methodologyJson.id, name: methodologyJson.name, kind: 'methodology',
      count: METHODOLOGY.length, license: methodologyJson.license, source: methodologyJson.source,
      builtin: true, enabled: true
    }
  ]
  if (!dataDir) return builtin
  for (const x of loadCustomDatasets(dataDir)) {
    builtin.push({
      id: x.id, name: x.name, kind: 'custom', count: x.count,
      license: x.license, source: x.source, builtin: false, enabled: x.enabled
    })
  }
  return builtin
}
