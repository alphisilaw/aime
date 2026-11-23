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
  if (w) {
    waiters.delete(d.id)
    w(d.result)
  }
})
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const myId = ++id
    waiters.set(myId, resolve)
    ws.send(JSON.stringify({ id: myId, method, params }))
  })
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

// 准备测试文件
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aime-preview-'))

// 清理上一轮可能残留的预览标签与知识库数据
await evaluate(`(async () => {
  for (;;) {
    const t = document.querySelector('.preview-tab .tab-close')
    if (!t) break
    t.click()
    await new Promise(r => setTimeout(r, 100))
  }
  const s = await window.aime.getState()
  for (const k of s.knowledge) {
    if (k.name === '报告.md' || k.name === '图片.png') await window.aime.deleteKnowledge(k.id)
  }
})()`)
await sleep(400)

const mdFile = path.join(dir, '报告.md')
fs.writeFileSync(mdFile, '# 预览标题\n\n这是 **Markdown** 预览正文。\n\n- 甲\n- 乙\n', 'utf8')
const htmlFile = path.join(dir, '页面.html')
fs.writeFileSync(htmlFile, '<h1>HTML 预览</h1><p>内嵌页面内容</p>', 'utf8')
const pngFile = path.join(dir, '图片.png')
fs.writeFileSync(
  pngFile,
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
)

// ---------- 1. readFile 识别类型 ----------
const md = await evaluate(`window.aime.readFile(${JSON.stringify(mdFile)})`)
check(md.ok && md.file?.kind === 'markdown' && md.file.content.includes('预览标题'), 'readFile 识别 Markdown', md.file?.kind)
const html = await evaluate(`window.aime.readFile(${JSON.stringify(htmlFile)})`)
check(html.ok && html.file?.kind === 'html', 'readFile 识别 HTML', html.file?.kind)
const img = await evaluate(`window.aime.readFile(${JSON.stringify(pngFile)})`)
check(img.ok && img.file?.kind === 'image' && String(img.file?.dataUrl).startsWith('data:image/png;base64,'), 'readFile 识别图片并转 dataURL', img.file?.kind)
const bad = await evaluate(`window.aime.readFile(${JSON.stringify(path.join(dir, '不存在.md'))})`)
check(bad.ok === false && typeof bad.message === 'string', '读不存在的文件返回友好错误', bad.message)

// ---------- 2. 资料库点开文档 → 右侧面板 ----------
await evaluate(`window.aime.addKnowledge({ name: '报告.md', kind: 'text', content: '# 预览标题\\n\\n这是 **Markdown** 预览正文。', path: ${JSON.stringify(mdFile)} })`)
await sleep(500)
// 回到任务页先确认面板初始不显示
await evaluate(`document.querySelector('.task-item')?.click()`)
await sleep(400)
const initClosed = await evaluate(`!document.querySelector('.preview')`)
// 切到资料库
const navOk = await evaluate(`(() => {
  const items = [...document.querySelectorAll('.nav-item')]
  const lib = items.find(i => i.innerText.includes('资料库'))
  if (!lib) return false
  lib.click()
  return true
})()`)
await sleep(600)
const rowClicked = await evaluate(`(() => {
  const rows = [...document.querySelectorAll('.row .main-col')]
  const target = rows.find(r => r.innerText.includes('报告.md'))
  if (!target) return false
  target.click()
  return true
})()`)
await sleep(800)
const panel = await evaluate(`(() => {
  const p = document.querySelector('.preview')
  if (!p) return null
  return {
    tab: p.querySelector('.preview-tab .t')?.innerText ?? '',
    h1: p.querySelector('.md h1')?.innerText ?? '',
    strong: p.querySelector('.md strong')?.innerText ?? ''
  }
})()`)
check(navOk && rowClicked && panel && panel.tab === '报告.md' && panel.h1 === '预览标题', '资料库点开文档，右侧面板渲染 Markdown', JSON.stringify(panel))

// ---------- 3. 图片进面板 ----------
const imgRow = await evaluate(`window.aime.addKnowledge({ name: '图片.png', kind: 'text', content: '', path: ${JSON.stringify(pngFile)} })`)
await sleep(600)
await evaluate(`(() => {
  const rows = [...document.querySelectorAll('.row .main-col')]
  const target = rows.find(r => r.innerText.includes('图片.png'))
  target?.click()
})()`)
await sleep(800)
const imgShown = await evaluate(`(() => {
  const img = document.querySelector('.preview .preview-image img')
  return img ? img.src.startsWith('data:image/png;base64,') : false
})()`)
check(imgShown === true, '图片文件在面板中渲染为 <img>', String(imgShown))

// ---------- 4. 多标签与关闭 ----------
const tabCount = await evaluate(`document.querySelectorAll('.preview-tab').length`)
check(tabCount === 2, '两个文件形成两个标签', String(tabCount))
await evaluate(`(() => {
  const tabs = [...document.querySelectorAll('.preview-tab')]
  tabs.find(t => t.innerText.includes('报告.md'))?.click()
})()`)
await sleep(300)
const switched = await evaluate(`document.querySelector('.preview .md h1')?.innerText ?? ''`)
check(switched === '预览标题', '点击标签切换预览内容', String(switched))
await evaluate(`(() => {
  const tabs = [...document.querySelectorAll('.preview-tab')]
  const t = tabs.find(t => t.innerText.includes('报告.md'))
  t.querySelector('.tab-close')?.click()
})()`)
await sleep(400)
const afterClose = await evaluate(`(() => ({
  tabs: document.querySelectorAll('.preview-tab').length,
  img: !!document.querySelector('.preview .preview-image img')
}))()`)
check(afterClose.tabs === 1 && afterClose.img, '关闭标签后自动切到剩余标签', JSON.stringify(afterClose))

// ---------- 5. 面板整体开关 ----------
await evaluate(`document.querySelector('.preview-head > .icon-btn')?.click()`)
await sleep(300)
const closedPanel = await evaluate(`!document.querySelector('.preview')`)
check(closedPanel, '右上按钮可整体关闭面板')

// 清理资料库探针数据
await evaluate(`(async () => {
  const s = await window.aime.getState()
  for (const k of s.knowledge) {
    if (k.name === '报告.md' || k.name === '图片.png') await window.aime.deleteKnowledge(k.id)
  }
})()`)
await sleep(400)

console.log(`\n合计 ${results.length} 项，失败 ${results.filter(r => r.startsWith('FAIL')).length} 项`)
ws.close()
process.exit(0)
