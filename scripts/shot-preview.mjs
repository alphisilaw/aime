import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aime-shot-'))
const md = path.join(dir, '数据安全周报.md')
fs.writeFileSync(md, `# 数据安全周报（第 45 周）

## 一、本周进展
- 完成 **重要敏感数据识别智能体** 第二轮样本标注，识别准确率提升至 91.4%
- 数据安全风险监测平台接入 3 个业务系统，累计告警 128 条

## 二、存在问题
1. 连接器产品与 SAC/TC609 标准的字段对齐尚未闭环
2. 机密计算场景缺乏可复用的性能基线

## 三、下阶段计划
| 事项 | 责任 | 时间 |
| --- | --- | --- |
| 连接器客户调研 | 产品组 | 11/18 |
| 实验室筹建请示 | 综合组 | 11/22 |

> 结论：按既定节奏推进，重点保障连接器方向不掉队。
`, 'utf8')

await evaluate(`(async () => {
  const s = await window.aime.getState()
  for (const k of s.knowledge) if (k.name === '数据安全周报.md') await window.aime.deleteKnowledge(k.id)
})()`)
await evaluate(`window.aime.addKnowledge({ name: '数据安全周报.md', kind: 'file', content: '周报正文', path: ${JSON.stringify(md)} })`)
await sleep(500)
await evaluate(`(() => { const items = [...document.querySelectorAll('.nav-item')]; items.find(i => i.innerText.includes('资料库'))?.click() })()`)
await sleep(600)
await evaluate(`(() => { const rows = [...document.querySelectorAll('.row .main-col')]; rows.find(r => r.innerText.includes('数据安全周报.md'))?.click() })()`)
await sleep(900)
const data = await send('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync('shot-preview.png', Buffer.from(data.data, 'base64'))
console.log('saved')
ws.close()
process.exit(0)
