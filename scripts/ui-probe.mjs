// UI 自动化探针：连接 Electron 远程调试端口，模拟真实操作并回报结果
import fs from 'node:fs'

const PORT = process.env.PROBE_PORT || 9222
const steps = []

async function getTarget() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const list = await res.json()
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) return page
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error('没有找到调试目标')
}

class Cdp {
  #ws
  #id = 0
  #waiters = new Map()

  static async connect(url) {
    const cdp = new Cdp()
    cdp.#ws = new WebSocket(url)
    await new Promise((resolve, reject) => {
      cdp.#ws.addEventListener('open', resolve, { once: true })
      cdp.#ws.addEventListener('error', reject, { once: true })
    })
    cdp.#ws.addEventListener('message', (event) => {
      const data = JSON.parse(event.data)
      const waiter = cdp.#waiters.get(data.id)
      if (waiter) {
        cdp.#waiters.delete(data.id)
        if (data.error) waiter.reject(new Error(JSON.stringify(data.error)))
        else waiter.resolve(data.result)
      }
    })
    return cdp
  }

  send(method, params = {}) {
    const id = ++this.#id
    return new Promise((resolve, reject) => {
      this.#waiters.set(id, { resolve, reject })
      this.#ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    })
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? '脚本执行失败')
    }
    return result.result.value
  }

  close() {
    this.#ws.close()
  }
}

const target = await getTarget()
const cdp = await Cdp.connect(target.webSocketDebuggerUrl)
await cdp.send('Runtime.enable')

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function click(selector, label) {
  const ok = await cdp.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) return false
    el.click()
    return true
  })()`)
  steps.push(`${ok ? 'OK ' : 'FAIL'} 点击 ${label}`)
  return ok
}

// 1. 初始状态
const initial = await cdp.eval(`(() => ({
  textarea: !!document.querySelector('.composer textarea'),
  focused: document.activeElement?.tagName || 'none',
  tasks: [...document.querySelectorAll('.task-item')].length,
  body: document.body.innerText.slice(0, 200)
}))()`)
steps.push(`初始：textarea=${initial.textarea} 焦点=${initial.focused} 任务项=${initial.tasks}`)

// 2. 点新建任务
await click('.new-task', '新建任务')
await wait(700)
const afterNew = await cdp.eval(`(() => ({
  focused: document.activeElement?.tagName || 'none',
  focusedClass: document.activeElement?.className || '',
  tasks: [...document.querySelectorAll('.task-item')].map(e => e.innerText.trim().slice(0, 12)),
  dupe: (() => {
    const ids = [...document.querySelectorAll('.task-item')].map(e => e.innerText.trim())
    return ids.length !== new Set(ids).size
  })()
}))()`)
steps.push(`点新建后：焦点=${afterNew.focused}(${afterNew.focusedClass}) 任务项=${JSON.stringify(afterNew.tasks)} 重名=${afterNew.dupe}`)

// 3. 直接打字（不点输入框）
await cdp.send('Input.insertText', { text: '第一句测试' })
await wait(300)
const typed = await cdp.eval(`document.querySelector('.composer textarea')?.value ?? '<无输入框>'`)
steps.push(`未聚焦时打字 → 输入框内容=「${typed}」`)

// 4. 点输入框再打字
await cdp.eval(`document.querySelector('.composer textarea')?.focus()`)
await cdp.send('Input.insertText', { text: '第二句测试' })
await wait(300)
const typed2 = await cdp.eval(`document.querySelector('.composer textarea')?.value ?? '<无输入框>'`)
steps.push(`聚焦后打字 → 输入框内容=「${typed2}」`)

// 5. 逐个汉字输入（模拟输入法逐字上屏）
for (const ch of '中文输入') {
  await cdp.send('Input.insertText', { text: ch })
  await wait(60)
}
const typed3 = await cdp.eval(`document.querySelector('.composer textarea')?.value ?? '<无输入框>'`)
steps.push(`逐字输入后 → 「${typed3}」`)

// 6. 回车发送
await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
await wait(1500)
const afterSend = await cdp.eval(`(() => ({
  value: document.querySelector('.composer textarea')?.value ?? '',
  userMsgs: [...document.querySelectorAll('.msg-user .bubble')].map(e => e.innerText.slice(0, 20)),
  status: document.querySelector('.running-hint') ? 'running' : 'idle'
}))()`)
steps.push(`回车后：输入框=「${afterSend.value}」 用户消息=${JSON.stringify(afterSend.userMsgs)} 状态=${afterSend.status}`)

// 7. 各页面可达性
for (const [label, navIndex] of [['助理', 0], ['技能', 1], ['定时任务', 2], ['资料库', 3], ['更多', 4]]) {
  const r = await cdp.eval(`(() => {
    const items = [...document.querySelectorAll('.nav-item')]
    const el = items[${navIndex}]
    if (!el) return { ok: false }
    el.click()
    return { ok: true }
  })()`)
  await wait(350)
  const text = await cdp.eval(`document.querySelector('.page h1')?.innerText ?? '<无页面标题>'`)
  steps.push(`${r.ok ? 'OK ' : 'FAIL'} 打开「${label}」→ 标题=${text}`)
}

// 8. 回到任务页
await cdp.eval(`document.querySelector('.task-item')?.click()`)
await wait(400)

// 9. 控制台错误
const errors = await cdp.eval(`window.__probeErrors || []`)
steps.push(`页面错误：${JSON.stringify(errors)}`)

// 10. 截图
const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
if (process.env.PROBE_SHOT) {
  fs.writeFileSync(process.env.PROBE_SHOT, Buffer.from(shot.data, 'base64'))
}

cdp.close()
console.log(steps.join('\n'))
