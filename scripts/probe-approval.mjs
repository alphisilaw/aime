import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const PORT = 9222
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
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

const target = path.join(os.tmpdir(), `aime-approve-test-${Date.now()}.txt`)
await evaluate(`window.aime.saveSettings({ permission: 'default' })`)
await sleep(300)
await evaluate(`(() => {
  const el = document.querySelector('.composer textarea')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  setter.call(el, ${JSON.stringify(`用 write_file 工具把内容 ok 写入这个文件：${target}。只调用一次工具，写完就结束。`)})
  el.dispatchEvent(new Event('input', { bubbles: true }))
})()`)
await sleep(200)
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })

// 等审批弹窗
let modal = null
for (let i = 0; i < 120; i += 1) {
  modal = await evaluate(`(() => {
    const box = document.querySelector('.approval')
    if (!box) return null
    return {
      title: box.querySelector('.title')?.innerText ?? '',
      path: box.querySelectorAll('.approval-block .v')[0]?.innerText ?? '',
      buttons: [...document.querySelectorAll('.modal-foot .btn')].map(b => b.innerText)
    }
  })()`)
  if (modal) break
  await sleep(600)
}
console.log('审批弹窗：', JSON.stringify(modal))
if (!modal) process.exit(1)

const clicked = await evaluate(`(() => {
  const btn = [...document.querySelectorAll('.modal-foot .btn')].find(b => b.innerText.includes('允许这一次'))
  if (!btn) return false
  btn.click()
  return true
})()`)
console.log('点击允许：', clicked)

// 观察任务状态与工具结果
for (let i = 0; i < 60; i += 1) {
  const info = await evaluate(`window.aime.getState().then(s => {
    const t = s.tasks[0]
    const last = t.messages[t.messages.length - 1]
    return {
      status: t.status,
      running: !!document.querySelector('.running-hint'),
      modal: !!document.querySelector('.approval'),
      tools: (last?.toolCalls ?? []).map(c => ({ name: c.name, ok: c.ok, result: String(c.result ?? '').slice(0, 80) })),
      content: String(last?.content ?? '').slice(0, 100)
    }
  })`)
  if (i % 5 === 0) console.log(i, JSON.stringify(info))
  if (!info.running && info.status !== 'running') {
    console.log('最终：', JSON.stringify(info))
    break
  }
  await sleep(2000)
}
console.log('文件存在：', fs.existsSync(target), target)
ws.close()
