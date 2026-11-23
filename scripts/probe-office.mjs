import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
const page = list.find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0
const waiters = new Map()
ws.addEventListener('message', (e) => {
  const d = JSON.parse(e.data)
  const w = waiters.get(d.id)
  if (w) { waiters.delete(d.id); w(d.result) }
})
const send = (method, params = {}) => new Promise((resolve) => { const myId = ++id; waiters.set(myId, resolve); ws.send(JSON.stringify({ id: myId, method, params })) })
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval 失败')
  return r.result.value
}
const results = []
const check = (ok, label, detail = '') => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '  → ' + detail : ''}`)
  console.log(results[results.length - 1])
}
const waitFor = async (expr, timeout = 8000) => {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await evaluate(expr)) return true
    await sleep(250)
  }
  return false
}

const dir = process.argv[2] || path.join(os.tmpdir(), 'aime-fixtures')
const docxPath = path.join(dir, '汇报材料.docx')
const xlsxPath = path.join(dir, '统计表.xlsx')
const pdfPath = path.join(dir, '预览测试.pdf')
for (const file of [docxPath, xlsxPath, pdfPath]) {
  if (!fs.existsSync(file)) throw new Error('缺少测试文件：' + file)
}

// 清场：关掉所有标签、清掉同名资料
await evaluate(`(async () => {
  for (;;) {
    const t = document.querySelector('.preview-tab .tab-close')
    if (!t) break
    t.click()
    await new Promise(r => setTimeout(r, 100))
  }
  const s = await window.aime.getState()
  for (const k of s.knowledge) {
    if (['汇报材料.docx', '统计表.xlsx', '预览测试.pdf'].includes(k.name)) await window.aime.deleteKnowledge(k.id)
  }
})()`)
await sleep(400)

// ---------- 1. 类型识别 ----------
const docx = await evaluate(`window.aime.readFile(${JSON.stringify(docxPath)})`)
check(docx.ok && docx.file?.kind === 'docx' && docx.file.data.length > 100, 'readFile 识别 Word', docx.file?.kind)
const xlsx = await evaluate(`window.aime.readFile(${JSON.stringify(xlsxPath)})`)
check(xlsx.ok && xlsx.file?.kind === 'xlsx' && xlsx.file.data.length > 100, 'readFile 识别 Excel', xlsx.file?.kind)
const pdf = await evaluate(`window.aime.readFile(${JSON.stringify(pdfPath)})`)
check(pdf.ok && pdf.file?.kind === 'pdf' && String(pdf.file?.url).startsWith('aime-file://'), 'readFile 识别 PDF 并给出协议地址', pdf.file?.url?.slice(0, 40))

// ---------- 2. PDF 协议通道 ----------
const fetched = await evaluate(`(async () => {
  const r = await fetch(${JSON.stringify(pdf.file?.url)})
  const buf = await r.arrayBuffer()
  return { status: r.status, size: buf.byteLength, type: r.headers.get('content-type') }
})()`)
check(fetched.status === 200 && fetched.size > 300, 'PDF 通过 aime-file 协议可流式读取', JSON.stringify(fetched))

// ---------- 3. Excel 面板渲染 ----------
await evaluate(`window.aime.addKnowledge({ name: '统计表.xlsx', kind: 'file', content: '', path: ${JSON.stringify(xlsxPath)} })`)
await evaluate(`window.aime.addKnowledge({ name: '汇报材料.docx', kind: 'file', content: '', path: ${JSON.stringify(docxPath)} })`)
await evaluate(`window.aime.addKnowledge({ name: '预览测试.pdf', kind: 'file', content: '', path: ${JSON.stringify(pdfPath)} })`)
await sleep(600)
await evaluate(`[...document.querySelectorAll('.nav-item')].find(i => i.innerText.includes('资料库'))?.click()`)
await sleep(600)
const clickRow = async (name) => {
  await evaluate(`(() => {
    const rows = [...document.querySelectorAll('.row .main-col')]
    rows.find(r => r.innerText.includes(${JSON.stringify(name)}))?.click()
  })()`)
  await sleep(1200)
}

await clickRow('统计表.xlsx')
const sheet = await evaluate(`(() => ({
  tabs: [...document.querySelectorAll('.sheet-tab')].map(t => t.innerText),
  head: [...document.querySelectorAll('.sheet-cell')].slice(0, 6).map(c => c.innerText),
  hasAlerts: document.querySelector('.sheet-preview')?.innerText.includes('告警数') ?? false
}))()`)
check(sheet.tabs.length === 2 && sheet.hasAlerts, 'Excel 渲染网格与多工作表标签', JSON.stringify(sheet.tabs))
await evaluate(`[...document.querySelectorAll('.sheet-tab')].find(t => t.innerText.includes('市场预测'))?.click()`)
await sleep(500)
const sheet2 = await evaluate(`document.querySelector('.sheet-preview')?.innerText.includes('2030 市场') ?? false`)
check(sheet2, '切换工作表内容随之更新')

// ---------- 4. Word 面板渲染 ----------
await clickRow('汇报材料.docx')
const doc = await evaluate(`(() => {
  const host = document.querySelector('.docx-host')
  return {
    text: host?.innerText.slice(0, 120) ?? '',
    layout: !!document.querySelector('.docx-host .docx-wrapper'),
    fallback: !!document.querySelector('.docx-fallback'),
    table: !!document.querySelector('.docx-host table')
  }
})()`)
check(doc.text.includes('数据安全能力建设汇报') && doc.text.includes('91.4%'), 'Word 正文渲染出标题与数据', doc.text.replace(/\n/g, ' ').slice(0, 60))
check(doc.layout && doc.table, 'Word 按版面渲染（分页容器 + 表格）', `layout=${doc.layout} table=${doc.table} fallback=${doc.fallback}`)

// ---------- 5. PDF 面板 ----------
await clickRow('预览测试.pdf')
const pdfFrame = await evaluate(`(() => {
  const f = document.querySelector('iframe.preview-pdf')
  return f ? { src: f.getAttribute('src')?.slice(0, 40), w: f.clientWidth, h: f.clientHeight } : null
})()`)
check(!!pdfFrame && pdfFrame.w > 200 && pdfFrame.h > 200, 'PDF 在面板内以阅读器加载', JSON.stringify(pdfFrame))

// 清理资料
await evaluate(`(async () => {
  const s = await window.aime.getState()
  for (const k of s.knowledge) {
    if (['汇报材料.docx', '统计表.xlsx', '预览测试.pdf'].includes(k.name)) await window.aime.deleteKnowledge(k.id)
  }
  for (;;) {
    const t = document.querySelector('.preview-tab .tab-close')
    if (!t) break
    t.click()
    await new Promise(r => setTimeout(r, 80))
  }
})()`)

console.log(`\n合计 ${results.length} 项，失败 ${results.filter(r => r.startsWith('FAIL')).length} 项`)
ws.close()
process.exit(0)
