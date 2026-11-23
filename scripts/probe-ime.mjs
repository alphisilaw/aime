import fs from 'node:fs'
import os from 'node:os'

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
const shot = async (file) => {
  const r = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
}

// 回任务页
await evaluate(`document.querySelector('.task-item')?.click()`)
await sleep(600)
await evaluate(`document.querySelector('.composer textarea')?.focus()`)

// 模拟中文输入法未上屏状态按回车
const before = await evaluate(`window.aime.getState().then(s => s.tasks.reduce((n,t)=>n+t.messages.length,0))`)
await send('Input.imeSetComposition', { text: 'zhongwen', selectionStart: 8, selectionEnd: 8 })
await sleep(200)
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
await sleep(600)
const after = await evaluate(`window.aime.getState().then(s => s.tasks.reduce((n,t)=>n+t.messages.length,0))`)
console.log('输入法组词时按回车是否误发送：', before === after ? '没有误发送（正确）' : '误发送了（错误）')
const draft = await evaluate(`document.querySelector('.composer textarea')?.value`)
console.log('输入框内容：', JSON.stringify(draft))
await send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
await sleep(200)

// 截图：任务页
await shot(os.tmpdir() + '/aime-main.png')
// 助理页
await evaluate(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('助理'))?.click()`)
await sleep(500)
await shot(os.tmpdir() + '/aime-assist.png')
// 资料库
await evaluate(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('资料库'))?.click()`)
await sleep(500)
await shot(os.tmpdir() + '/aime-library.png')
// 设置
await evaluate(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('更多'))?.click()`)
await sleep(300)
await evaluate(`[...document.querySelectorAll('.card')].find(c => c.innerText.includes('设置'))?.click()`)
await sleep(500)
await shot(os.tmpdir() + '/aime-settings.png')
// 回到任务页
await evaluate(`document.querySelector('.task-item')?.click()`)
await sleep(400)
ws.close()
console.log('截图完成')

process.exit(0)
