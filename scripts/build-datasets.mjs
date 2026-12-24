/**
 * Aime 万条级轻量安全数据集构建脚本（可复现）
 * 数据源与许可：
 * - NVD CVE 2.0 API（NIST 公共领域）：近 10000 条近期 CVE
 * - jgamblin/KEV_EPSS（Apache-2.0）：1591 条 CISA KEV + EPSS 优先级数据
 * - projectdiscovery/nuclei-templates（MIT）：模板元数据索引与技术栈识别规则
 * - danielmiessler/SecLists（MIT）：裁剪目录/参数/子域/通用字典
 * 仅抽取结构化文本与元数据，不含可执行利用代码、WebShell、恶意样本与真实凭据。
 * 用法：node scripts/build-datasets.mjs [--offline]
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'src', 'main', 'datasets')
const CACHE = 'C:/Users/admin/AppData/Local/Temp/aime-ds'
const OFFLINE = process.argv.includes('--offline')
fs.mkdirSync(CACHE, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const writeJson = (p, obj) => fs.writeFileSync(p, JSON.stringify(obj) + '\n', 'utf8')

async function fetchTo(url, dest, tries = 3) {
  if (OFFLINE && fs.existsSync(dest)) return fs.readFileSync(dest, 'utf8')
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Aime-DatasetBuilder/0.7',
          Accept: '*/*'
        }
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const text = await res.text()
      if (!text || text.length < 20) throw new Error('空响应')
      fs.writeFileSync(dest, text, 'utf8')
      return text
    } catch (e) {
      if (i === tries - 1) throw new Error(`拉取失败 ${url}：${(e).message}`)
      await sleep(7000)
    }
  }
  throw new Error('unreachable')
}

/** 安全审查：与 intel.ts reviewDatasetText 对齐，禁止私钥、密钥与可执行利用代码 */
function safeText(s) {
  return !/-----BEGIN (RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----|\b(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{30,}|AKIA[0-9A-Z]{16})\b|<\?php\s|\breverse[_-]?shell\b/i.test(String(s || ''))
}

function csvRows(text) {
  const out = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); out.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); out.push(row) }
  return out
}

function cvssFromNvd(item) {
  const m = item.metrics || {}
  for (const key of ['cvssMetricV31', 'cvssMetricV30', 'cvssMetricV40', 'cvssMetricV2']) {
    const arr = m[key]
    if (Array.isArray(arr) && arr.length) {
      const d = arr.find((x) => x.type === 'Primary') || arr[0]
      if (d?.cvssData?.baseScore != null) return Number(d.cvssData.baseScore)
    }
  }
  return undefined
}

function componentFromNvd(item) {
  const affected = item.affected || []
  for (const a of affected) {
    for (const d of (a.affectedData || [])) {
      if (d.vendor && d.vendor !== 'n/a' && d.product && d.product !== 'n/a') {
        return `${d.vendor} ${d.product}`.slice(0, 80)
      }
    }
  }
  const refs = item.references || []
  const first = refs.find((r) => r.url)?.url || ''
  try { return new URL(first).hostname.replace(/^www\./, '') } catch { return '未标注组件' }
}

function uniq(list) {
  const seen = new Set()
  return list.filter((x) => {
    const k = String(x).trim().toLowerCase()
    if (!k || k.length < 2 || k.length > 120 || !safeText(k) || seen.has(k)) return false
    seen.add(k)
    return true
  })
}

console.log('=== Aime 轻量安全数据集构建 ===')

// 1. KEV / EPSS（Apache-2.0）
const kevText = await fetchTo('https://raw.githubusercontent.com/jgamblin/KEV_EPSS/main/epss_kev_nvd.csv', `${CACHE}/epss_kev_nvd.csv`)
const kevRows = csvRows(kevText).slice(1)
const kevEntries = kevRows.map((r) => {
  const [cve, cvss3, epss, percentile, desc, vendor, product] = r
  if (!/^CVE-\d{4}-\d{4,}$/i.test(cve || '')) return null
  const summary = String(desc || '').slice(0, 320)
  if (!safeText(summary)) return null
  return {
    cve: cve.toUpperCase(),
    component: String(product || vendor || '未标注组件').slice(0, 80),
    affected: '详见 CISA KEV / NVD 公告',
    fixedVersion: '',
    cvss: cvss3 ? Number(cvss3) : undefined,
    epss: epss ? Number(epss) : undefined,
    epssPercentile: percentile ? Number(percentile) : undefined,
    kev: true,
    summary,
    nonDestructiveCheck: '优先核对 KEV 目录、组件版本与厂商公告；仅做非破坏性版本/配置核查',
    officialRef: 'CISA KEV / EPSS (jgamblin/KEV_EPSS, Apache-2.0)'
  }
}).filter(Boolean)
console.log(`KEV/EPSS 条目：${kevEntries.length}`)

// 2. NVD 近 10000 条（公共领域，5 批 × 2000，遵守无 key 5 req/30s 限流）
const nvdEntries = []
const totalNvd = 453551
const batches = 5
const batchSize = 2000
const startBase = totalNvd - batches * batchSize
for (let b = 0; b < batches; b++) {
  const startIndex = startBase + b * batchSize
  const file = `${CACHE}/nvd-${startIndex}.json`
  const text = await fetchTo(
    `https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=${batchSize}&startIndex=${startIndex}`,
    file
  )
  const parsed = JSON.parse(text)
  for (const v of (parsed.vulnerabilities || [])) {
    const c = v.cve
    if (!c?.id || !/^CVE-\d{4}-\d{4,}$/i.test(c.id)) continue
    const en = (c.descriptions || []).find((d) => d.lang === 'en')?.value || ''
    const summary = String(en).slice(0, 320)
    if (!safeText(summary)) continue
    nvdEntries.push({
      cve: c.id.toUpperCase(),
      component: componentFromNvd(c),
      affected: '详见 NVD 影响范围（版本区间需按官方公告核对）',
      fixedVersion: '',
      cvss: cvssFromNvd(c),
      summary,
      published: (c.published || '').slice(0, 10),
      nonDestructiveCheck: '核对组件版本与官方补丁公告，仅做非破坏性检测',
      officialRef: `NVD:${c.id}`
    })
  }
  console.log(`NVD 批次 ${b + 1}/${batches}：累计 ${nvdEntries.length}`)
  if (b < batches - 1) await sleep(6500)
}

// 合并 CVE：精选条目优先级最高，其次 KEV，再次 NVD
const cveBase = readJson(path.join(OUT, 'cve-index.json'))
const cveSeen = new Set()
const cveMerged = []
for (const e of [...cveBase.entries, ...kevEntries, ...nvdEntries]) {
  const id = String(e.cve || '').toUpperCase()
  if (!id || cveSeen.has(id)) continue
  cveSeen.add(id)
  cveMerged.push(e)
}
cveBase.name = 'CVE / KEV / EPSS 轻量情报索引（万条级）'
cveBase.license = 'MIT（Aime 整合） + Apache-2.0（kev_epss_nvd.csv） + NIST NVD 公共领域数据'
cveBase.source = 'NVD CVE 2.0 API 近 10000 条 + jgamblin/KEV_EPSS（Apache-2.0）1591 条 + Aime 精选 11 条；离线仅做优先级与版本初筛，正式判定以在线权威源为准'
cveBase.entries = cveMerged
writeJson(path.join(OUT, 'cve-index.json'), cveBase)
console.log(`CVE 索引合并：${cveMerged.length} 条`)

// 3. nuclei 模板元数据索引（MIT）
const nucleiTree = readJson(`${CACHE}/nuclei-tree.json`)
const yamlFiles = (nucleiTree.tree || []).filter((x) => /\.ya?ml$/i.test(x.path) && !x.path.startsWith('.github'))
const detectionIndex = yamlFiles.map((x) => {
  const parts = x.path.split('/')
  const name = parts.at(-1).replace(/\.ya?ml$/i, '')
  const cve = /^CVE-\d{4}-\d{4,}$/i.test(name) ? name.toUpperCase() : undefined
  return {
    id: name,
    protocol: parts[0],
    category: parts.slice(0, -1).join('/'),
    cve,
    path: x.path
  }
}).filter((d) => safeText(d.id + d.path))
console.log(`nuclei 检测模板元数据索引：${detectionIndex.length} 条`)

// 4. 指纹规则与技术栈目录（Aime 正则 29 条 + nuclei 技术栈目录）
const fpBase = readJson(path.join(OUT, 'fingerprints.json'))
const techNames = uniq(
  yamlFiles
    .filter((x) => x.path.startsWith('http/technologies/'))
    .map((x) => x.path.split('/').at(-1).replace(/\.ya?ml$/i, '').replace(/[-_]/g, ' '))
)
fpBase.name = '技术栈指纹规则与技术目录'
fpBase.license = 'MIT（Aime 自建规则 + nuclei-templates 技术栈目录索引）'
fpBase.source = 'Aime 自建 29 条 HTTP 特征正则 + projectdiscovery/nuclei-templates（MIT）技术栈目录'
fpBase.techIndex = techNames
writeJson(path.join(OUT, 'fingerprints.json'), fpBase)
console.log(`指纹正则 ${fpBase.rules.length} 条 + 技术目录 ${techNames.length} 条`)

// 5. SecLists 裁剪字典（MIT）
const secFiles = [
  ['Discovery/Web-Content/common.txt', 3000],
  ['Discovery/Web-Content/raft-medium-directories.txt', 6000],
  ['Discovery/Web-Content/burp-parameter-names.txt', 6000],
  ['Discovery/DNS/subdomains-top1million-5000.txt', 5000]
]
const secLists = {}
for (const [rel, limit] of secFiles) {
  const local = `${CACHE}/seclists-${path.basename(rel)}`
  const text = await fetchTo(`https://raw.githubusercontent.com/danielmiessler/SecLists/master/${rel}`, local)
  secLists[rel] = uniq(text.split(/\r?\n/)).slice(0, limit)
  console.log(`SecLists ${path.basename(rel)}：${secLists[rel].length} 条`)
}
const wlBase = readJson(path.join(OUT, 'wordlists.json'))
wlBase.dirs = uniq([...wlBase.dirs, ...secLists['Discovery/Web-Content/common.txt'], ...secLists['Discovery/Web-Content/raft-medium-directories.txt']]).slice(0, 9000)
wlBase.params = uniq([...wlBase.params, ...secLists['Discovery/Web-Content/burp-parameter-names.txt']]).slice(0, 6000)
wlBase.subdomains = uniq([...wlBase.subdomains, ...secLists['Discovery/DNS/subdomains-top1million-5000.txt']]).slice(0, 5000)
wlBase.name = '裁剪探测字典（目录 / 参数 / 子域，万条级）'
wlBase.license = 'MIT（Aime 精选 + danielmiessler/SecLists 裁剪）'
wlBase.source = 'Aime 自建精选 + SecLists（MIT）裁剪去重：common、raft-medium-directories、burp-parameter-names、subdomains-top1million-5000'
writeJson(path.join(OUT, 'wordlists.json'), wlBase)
console.log(`字典合并：dirs=${wlBase.dirs.length} params=${wlBase.params.length} subdomains=${wlBase.subdomains.length}`)

// 6. PoC 目录 + nuclei 检测模板元数据索引（MIT）
const pocBase = readJson(path.join(OUT, 'poc-catalog.json'))
pocBase.name = '非破坏性 PoC 模板目录 + 检测规则索引'
pocBase.license = 'MIT（Aime 自建模板 + nuclei-templates 元数据索引）'
pocBase.source = 'Aime 自研 10 类非破坏性 PoC；projectdiscovery/nuclei-templates（MIT）检测模板目录元数据索引（仅文件名/分类/CVE 编号，不含利用载荷）'
pocBase.detectionIndex = detectionIndex
writeJson(path.join(OUT, 'poc-catalog.json'), pocBase)

// 7. 生成清单与校验和
const manifest = { generatedAt: new Date().toISOString(), files: [] }
for (const f of fs.readdirSync(OUT).filter((x) => x.endsWith('.json'))) {
  const full = path.join(OUT, f)
  const buf = fs.readFileSync(full)
  manifest.files.push({
    name: f,
    bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex')
  })
}
writeJson(path.join(OUT, 'MANIFEST.json'), manifest)
const totalBytes = manifest.files.reduce((n, x) => n + x.bytes, 0)
const totalEntries =
  (fpBase.rules?.length || 0) + (fpBase.techIndex?.length || 0) +
  cveMerged.length +
  (wlBase.dirs?.length || 0) + (wlBase.params?.length || 0) + (wlBase.subdomains?.length || 0) +
  (pocBase.templates?.length || 0) + (pocBase.detectionIndex?.length || 0) +
  (readJson(path.join(OUT, 'methodology.json')).items?.length || 0)
console.log(`\n=== 完成：总条目 ${totalEntries} 条，磁盘 ${(totalBytes / 1024 / 1024).toFixed(2)} MB ===`)
