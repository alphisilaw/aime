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

async function setDraft(text) {
  await evaluate(`(() => {
    const el = document.querySelector('.composer textarea')
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
    setter.call(el, ${JSON.stringify(text)})
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.focus()
  })()`)
  await sleep(150)
}
async function enter() {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
}
async function waitIdle(timeout = 120000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const running = await evaluate(`!!document.querySelector('.running-hint')`)
    const hasApproval = await evaluate(`!!document.querySelector('.approval-head')`)
    if (hasApproval) {
      await evaluate(`[...document.querySelectorAll('.modal-foot .btn')].find(b => b.innerText.includes('允许这一次'))?.click()`)
      await sleep(500)
      continue
    }
    if (!running) return true
    await sleep(700)
  }
  return false
}

// 回到任务页并新建一个干净任务
await evaluate(`document.querySelector('.new-task')?.click()`)
await sleep(800)
await evaluate(`window.aime.saveSettings({ permission: 'auto' })`)
await sleep(300)

// ---------- 1. 拖拽附件 ----------
const tmp = path.join(os.tmpdir(), 'aime-drop-test.txt')
fs.writeFileSync(tmp, '附件正文：本季度安全运营收入同比增长 23%。', 'utf8')
const chips = await evaluate(`(async () => {
  const dt = new DataTransfer()
  const file = new File(['附件正文：本季度安全运营收入同比增长 23%。'], 'aime-drop-test.txt', { type: 'text/plain' })
  Object.defineProperty(file, 'path', { value: ${JSON.stringify(tmp)} })
  dt.items.add(file)
  const box = document.querySelector('.composer')
  box.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  await new Promise(r => setTimeout(r, 800))
  return [...document.querySelectorAll('.attach-row .attach-chip')].map(e => e.innerText.split('\\n')[0])
})()`)
check(Array.isArray(chips) && chips.length === 1, '拖入文件后出现附件标签', JSON.stringify(chips))

await setDraft('附件里写了什么？只回答附件里的关键数字。')
await enter()
const attachDone = await waitIdle()
const attachAnswer = await evaluate(`(() => {
  const msgs = [...document.querySelectorAll('.msg-assistant .msg-body')]
  return msgs.length ? msgs[msgs.length - 1].innerText.slice(0, 160) : ''
})()`)
check(attachDone && String(attachAnswer).includes('23'), '模型读到附件内容', String(attachAnswer).replace(/\n/g, ' '))

// ---------- 2. 中止任务 ----------
await setDraft('请从 1 数到 300，每个数字单独一行，不要省略。')
await enter()
await sleep(2500)
const stopClicked = await evaluate(`(() => {
  const btn = document.querySelector('.send-btn.stop')
  if (!btn) return false
  btn.click()
  return true
})()`)
check(stopClicked, '任务运行时出现停止按钮并可点击')
const stopped = await waitIdle(30000)
const stoppedText = await evaluate(`(() => {
  const msgs = [...document.querySelectorAll('.msg-assistant .msg-body')]
  return msgs.length ? msgs[msgs.length - 1].innerText.slice(-60) : ''
})()`)
check(stopped && String(stoppedText).includes('中止'), '中止后任务状态正确', String(stoppedText).replace(/\n/g, ' '))

// ---------- 3. 删除任务（应用内确认框） ----------
const beforeDelete = await evaluate(`window.aime.getState().then(s => s.tasks.length)`)
const openedDialog = await evaluate(`(() => {
  const btn = document.querySelector('.task-item .task-more')
  if (!btn) return false
  btn.click()
  return true
})()`)
await sleep(500)
const dialogShown = await evaluate(`(() => {
  const modal = document.querySelector('.modal-head')
  return modal ? modal.innerText.trim() : null
})()`)
check(openedDialog && dialogShown === '删除任务', '删除前弹出应用内确认框', String(dialogShown))
await evaluate(`[...document.querySelectorAll('.modal-foot .btn')].find(b => b.innerText.includes('删除'))?.click()`)
await sleep(800)
const afterDelete = await evaluate(`window.aime.getState().then(s => s.tasks.length)`)
check(afterDelete === beforeDelete - 1, '确认后任务被删除', `${beforeDelete} → ${afterDelete}`)

// ---------- 4. 双击重命名 ----------
await evaluate(`document.querySelector('.new-task')?.click()`)
await sleep(700)
const renamed = await evaluate(`(async () => {
  const row = document.querySelector('.task-item')
  const dbl = new MouseEvent('dblclick', { bubbles: true })
  row.dispatchEvent(dbl)
  await new Promise(r => setTimeout(r, 400))
  const input = document.querySelector('.task-rename')
  if (!input) return null
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(input, '重命名验证')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await new Promise(r => setTimeout(r, 700))
  return document.querySelector('.task-item .title')?.innerText ?? ''
})()`)
check(renamed === '重命名验证', '双击可内联重命名', String(renamed))

// ---------- 5. 重命名后标题与对话一致 ----------
const headerTitle = await evaluate(`document.querySelector('.topbar .task-title')?.innerText ?? ''`)
check(headerTitle === '重命名验证', '顶部标题同步更新', String(headerTitle))

console.log(`\n合计 ${results.length} 项，失败 ${results.filter(r => r.startsWith('FAIL')).length} 项`)
ws.close()
process.exit(0)
