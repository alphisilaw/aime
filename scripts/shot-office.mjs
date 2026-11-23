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
const shot = async (file) => {
  const data = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(file, Buffer.from(data.data, 'base64'))
  console.log('saved', path.basename(file))
}

const dir = path.join(os.tmpdir(), 'aime-fixtures')
const xlsxPath = path.join(dir, '统计表.xlsx')
const docxPath = path.join(dir, '汇报材料.docx')

await evaluate(`(async () => {
  for (;;) {
    const t = document.querySelector('.preview-tab .tab-close')
    if (!t) break
    t.click()
    await new Promise(r => setTimeout(r, 80))
  }
  const s = await window.aime.getState()
  for (const k of s.knowledge) {
    if (['统计表.xlsx', '汇报材料.docx'].includes(k.name)) await window.aime.deleteKnowledge(k.id)
  }
})()`)
await evaluate(`window.aime.addKnowledge({ name: '统计表.xlsx', kind: 'file', content: '', path: ${JSON.stringify(xlsxPath)} })`)
await evaluate(`window.aime.addKnowledge({ name: '汇报材料.docx', kind: 'file', content: '', path: ${JSON.stringify(docxPath)} })`)
await sleep(600)
await evaluate(`[...document.querySelectorAll('.nav-item')].find(i => i.innerText.includes('资料库'))?.click()`)
await sleep(500)
await evaluate(`(() => { const rows = [...document.querySelectorAll('.row .main-col')]; rows.find(r => r.innerText.includes('统计表.xlsx'))?.click() })()`)
await sleep(1500)
await shot('shot-xlsx.png')

await evaluate(`(() => { const rows = [...document.querySelectorAll('.row .main-col')]; rows.find(r => r.innerText.includes('汇报材料.docx'))?.click() })()`)
await sleep(2200)
await shot('shot-docx.png')

await evaluate(`[...document.querySelectorAll('.nav-item')].find(i => i.innerText.includes('虚拟员工'))?.click()`)
await sleep(600)
await shot('shot-employees.png')

// 清理
await evaluate(`(async () => {
  const s = await window.aime.getState()
  for (const k of s.knowledge) {
    if (['统计表.xlsx', '汇报材料.docx'].includes(k.name)) await window.aime.deleteKnowledge(k.id)
  }
  for (;;) {
    const t = document.querySelector('.preview-tab .tab-close')
    if (!t) break
    t.click()
    await new Promise(r => setTimeout(r, 80))
  }
})()`)
ws.close()
process.exit(0)
