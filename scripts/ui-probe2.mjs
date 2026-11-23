// Aime 全量 UI 回归探针（CDP）
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const PORT = process.env.PROBE_PORT || 9222
const log = []
const failures = []

function record(ok, label, detail = '') {
  const line = `${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '  → ' + detail : ''}`
  log.push(line)
  console.log(line)
  if (!ok) failures.push(label)
}

async function getTarget() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const list = await res.json()
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) return page
    } catch {
      /* 等待启动 */
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error('没有找到调试目标')
}

class Cdp {
  #ws
  #id = 0
  #waiters = new Map()
  events = []

  static async connect(url) {
    const cdp = new Cdp()
    cdp.#ws = new WebSocket(url)
    await new Promise((resolve, reject) => {
      cdp.#ws.addEventListener('open', resolve, { once: true })
      cdp.#ws.addEventListener('error', reject, { once: true })
    })
    cdp.#ws.addEventListener('message', (event) => {
      const data = JSON.parse(event.data)
      if (data.method) {
        cdp.events.push(data)
        return
      }
      const waiter = cdp.#waiters.get(data.id)
      if (!waiter) return
      cdp.#waiters.delete(data.id)
      if (data.error) waiter.reject(new Error(JSON.stringify(data.error)))
      else waiter.resolve(data.result)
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
      throw new Error(result.exceptionDetails.exception?.description ?? '脚本错误')
    }
    return result.result.value
  }

  close() {
    this.#ws.close()
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const target = await getTarget()
const cdp = await Cdp.connect(target.webSocketDebuggerUrl)
await cdp.send('Runtime.enable')
await cdp.send('Page.enable')

async function waitFor(expression, timeout = 15000, interval = 300) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const value = await cdp.eval(expression)
    if (value) return value
    await wait(interval)
  }
  return null
}

async function type(text) {
  await cdp.send('Input.insertText', { text })
  await wait(120)
}

async function press(key, opts = {}) {
  const vk = { Enter: 13, Escape: 27, Tab: 9, a: 65, f: 70, k: 75, n: 78 }[key] ?? 0
  const modifiers = (opts.ctrl ? 2 : 0) | (opts.shift ? 8 : 0)
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code: key,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
    modifiers,
    text: opts.text
  })
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code: key,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
    modifiers
  })
  await wait(150)
}

const value = () => cdp.eval(`document.querySelector('.composer textarea')?.value ?? null`)
const taskCount = () => cdp.eval(`document.querySelectorAll('.task-item').length`)
const activeIsTextarea = () => cdp.eval(`document.activeElement?.tagName === 'TEXTAREA'`)

// ---------- 1. 启动与焦点 ----------
// 若窗口停在别的页面（如资料库），先回到任务视图
await cdp.eval(`(() => {
  if (!document.querySelector('.composer textarea')) {
    document.querySelector('.task-item')?.click()
  }
})()`)
await wait(500)
const bootOk = await waitFor(`document.querySelector('.composer textarea') !== null`, 20000)
record(!!bootOk, '启动后出现输入框')
record(await activeIsTextarea(), '启动后焦点已在输入框')
record((await taskCount()) >= 1, '启动后至少有一个任务', `任务项 ${await taskCount()}`)

// ---------- 2. 新建任务：焦点与去重 ----------
const before = await taskCount()
await cdp.eval(`document.querySelector('.new-task').click()`)
await wait(700)
record(await activeIsTextarea(), '点新建任务后焦点在输入框')
const afterFirst = await taskCount()
record(
  afterFirst === before || afterFirst === before + 1,
  '点新建任务后处于空白任务',
  `${before} → ${afterFirst}`
)
// 当前任务还是空白，再点一次应复用而不是继续堆积
await cdp.eval(`document.querySelector('.new-task').click()`)
await wait(600)
record((await taskCount()) === afterFirst, '空白任务下再点新建不重复创建', `${afterFirst} → ${await taskCount()}`)

// ---------- 3. 打字 ----------
await type('帮我记住：本周重点是')
await type('数据安全规划。')
const typed = await value()
record(typed === '帮我记住：本周重点是数据安全规划。', '中文输入逐段上屏完整', `「${typed}」`)

// Shift+Enter 不发送
const userCountBefore = await cdp.eval(`document.querySelectorAll('.msg-user').length`)
await press('Enter', { shift: true })
await wait(400)
const afterShift = await value()
record(
  afterShift === typed && (await cdp.eval(`document.querySelectorAll('.msg-user').length`)) === userCountBefore,
  'Shift+Enter 不触发发送',
  `「${String(afterShift).slice(0, 20)}」`
)

// ---------- 4. 发送并等待回复 ----------
await cdp.eval(`(() => {
  const el = document.querySelector('.composer textarea')
  el.value = '记住：本周重点是数据安全规划。只回复"收到"两个字，不要调用工具。'
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return true
})()`)
await wait(200)
// React 受控组件需要走 native setter，重试一次更可靠
await cdp.eval(`(() => {
  const el = document.querySelector('.composer textarea')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  setter.call(el, '记住：本周重点是数据安全规划。只回复"收到"两个字，不要调用工具。')
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return el.value
})()`)
await wait(300)
await press('Enter')
record((await value()) === '', '回车后输入框清空')

const answered = await waitFor(
  `(() => {
    const msgs = [...document.querySelectorAll('.msg-assistant')]
    if (msgs.length === 0) return false
    const last = msgs[msgs.length - 1]
    const running = document.querySelector('.running-hint')
    return !running && last.innerText.trim().length > 0 ? last.innerText.slice(0, 120) : false
  })()`,
  120000,
  800
)
record(!!answered, '模型正常回复', answered ? String(answered).replace(/\n/g, ' ') : '超时')
record(
  (await cdp.eval(`document.querySelectorAll('.msg-user').length`)) >= 1,
  '用户消息已上屏'
)

// ---------- 5. 建议卡片填草稿而不是新建任务 ----------
const beforeSuggest = await taskCount()
await cdp.eval(`document.querySelector('.new-task').click()`)
await wait(600)
const hasCards = await cdp.eval(`document.querySelectorAll('.empty .card').length`)
if (hasCards > 0) {
  await cdp.eval(`document.querySelectorAll('.empty .card')[0].click()`)
  await wait(400)
  const draft = await value()
  record(!!draft && draft.length > 6, '点建议卡片填入草稿', `「${String(draft).slice(0, 30)}」`)
  record((await taskCount()) === beforeSuggest + 1, '点建议卡片不会额外新建任务', `任务项 ${await taskCount()}`)
  await cdp.eval(`document.querySelector('.composer textarea').value = ''`)
  await cdp.eval(`(() => {
    const el = document.querySelector('.composer textarea')
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
    setter.call(el, '')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
} else {
  record(false, '空任务应显示建议卡片')
}

// ---------- 6. 附件 IPC ----------
const tmpFile = path.join(os.tmpdir(), 'aime-attach-probe.txt')
fs.writeFileSync(tmpFile, '这是一份测试附件内容。', 'utf8')
const attachResult = await cdp.eval(
  `window.aime.attachPaths([${JSON.stringify(tmpFile)}]).then(list => list.map(x => ({ name: x.name, kind: x.kind, hasText: !!x.text })))`
)
record(
  Array.isArray(attachResult) && attachResult.length === 1 && attachResult[0].kind === 'text' && attachResult[0].hasText,
  '附件读取（文本）',
  JSON.stringify(attachResult)
)

// ---------- 7. 审批流程 ----------
await cdp.eval(`window.aime.saveSettings({ permission: 'default' })`)
await wait(400)
const approveTarget = path.join(os.tmpdir(), `aime-approve-${Date.now()}.txt`)
await cdp.eval(`(() => {
  const el = document.querySelector('.composer textarea')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  setter.call(el, ${JSON.stringify(`用 write_file 把内容 ok 写入 ${approveTarget}，不要做别的。`)})
  el.dispatchEvent(new Event('input', { bubbles: true }))
})()`)
await wait(200)
await press('Enter')

const dialogAppeared = await waitFor(`!!document.querySelector('.approval-head')`, 90000, 700)
record(!!dialogAppeared, '写文件前弹出审批')
if (dialogAppeared) {
  const dialogTitle = await cdp.eval(`document.querySelector('.approval-head .title')?.innerText ?? ''`)
  record(String(dialogTitle).includes('写入文件'), '审批弹窗标明操作类型', String(dialogTitle))
  const clicked = await cdp.eval(`(() => {
    const buttons = [...document.querySelectorAll('.modal-foot .btn')]
    const allow = buttons.find(b => b.innerText.includes('允许这一次'))
    if (!allow) return false
    allow.click()
    return true
  })()`)
  record(clicked, '点击允许这一次')
  const done = await waitFor(
    `(() => { const h = document.querySelector('.running-hint'); return !h ? true : false })()`,
    120000,
    800
  )
  record(!!done, '审批后任务继续并结束')
  record(fs.existsSync(approveTarget), '文件确实被写入', approveTarget)
} else {
  record(false, '审批弹窗超时未出现')
}

// ---------- 8. 预览面板 ----------
// 写文件成功后面板会自动打开，先归零再验证开关
await cdp.eval(`(() => { if (document.querySelector('.preview')) document.querySelector('.preview-head > .icon-btn')?.click() })()`)
await wait(300)
await cdp.eval(`document.querySelector('.topbar-actions .icon-btn[title="预览面板"]')?.click()`)
await wait(400)
const previewOpen = await cdp.eval(`!!document.querySelector('.preview')`)
record(previewOpen, '预览面板可打开')
await cdp.eval(`(() => {
  const cards = [...document.querySelectorAll('.tool-call')]
  const fileCard = cards.find(c => c.innerText.includes('写文件') || c.innerText.includes('读文件')) || cards[0]
  fileCard?.querySelector('.tool-call-head')?.click()
  return !!fileCard
})()`)
await wait(400)
const opened = await cdp.eval(`(() => {
  const cards = [...document.querySelectorAll('.tool-call')]
  for (const card of cards) {
    const btn = card.querySelector('.tool-call-body .btn')
    if (btn) { btn.click(); return true }
  }
  return false
})()`)
await wait(400)
const previewText = await cdp.eval(`document.querySelector('.preview-body')?.innerText.slice(0, 80) ?? ''`)
record(opened && String(previewText).length > 0, '工具结果可在预览面板查看', String(previewText).replace(/\n/g, ' '))
await cdp.eval(`document.querySelector('.topbar-actions .icon-btn[title="预览面板"]')?.click()`)

// ---------- 9. 任务删除与回退 ----------
await cdp.eval(`window.confirm = () => true`)
const beforeDelete = await taskCount()
await cdp.eval(`(() => {
  const items = document.querySelectorAll('.task-item')
  const target = items[0]
  const btn = target?.querySelector('.task-more')
  if (!btn) return false
  btn.click()
  return true
})()`)
await wait(500)
// 应用内确认框
await cdp.eval(`(() => {
  const btn = [...document.querySelectorAll('.modal-foot .btn')].find(b => b.innerText.includes('删除'))
  if (btn) btn.click()
})()`)
await wait(700)
const afterDelete = await taskCount()
record(afterDelete === beforeDelete - 1, '删除任务生效', `${beforeDelete} → ${afterDelete}`)
const hasActive = await cdp.eval(`!!document.querySelector('.task-item.active') || document.body.innerText.includes('还没有打开的任务')`)
record(hasActive, '删除后仍有一致的选择状态')

// ---------- 10. 搜索 ----------
await press('f', { ctrl: true })
await wait(500)
const searchOpen = await cdp.eval(`!!document.querySelector('.search-list')`)
record(searchOpen, 'Ctrl+F 打开搜索')
if (searchOpen) {
  await type('数据安全')
  await wait(400)
  const hits = await cdp.eval(`document.querySelectorAll('.search-row').length`)
  record(hits > 0, '搜索能命中历史任务', `${hits} 条`)
  await cdp.eval(`document.querySelector('.search-row')?.click()`)
  await wait(500)
  record(!(await cdp.eval(`!!document.querySelector('.search-list')`)), '点击结果后搜索关闭并打开任务')
}

// ---------- 11. 助理页 ----------
await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('助理'))?.click()`)
await wait(500)
const assistantBefore = await cdp.eval(`document.querySelectorAll('.page .card').length`)
await cdp.eval(`[...document.querySelectorAll('.page-actions .btn')][0].click()`)
await wait(400)
await cdp.eval(`(() => {
  const input = document.querySelector('.modal .input')
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(input, '探针助理')
  input.dispatchEvent(new Event('input', { bubbles: true }))
})()`)
await wait(200)
await cdp.eval(`[...document.querySelectorAll('.modal-foot .btn')].find(b => b.innerText.includes('保存'))?.click()`)
await wait(700)
const assistantAfter = await cdp.eval(`document.querySelectorAll('.page .card').length`)
record(assistantAfter === assistantBefore + 1, '新建助理成功', `${assistantBefore} → ${assistantAfter}`)
await cdp.eval(`(() => {
  const card = [...document.querySelectorAll('.page .card')].find(c => c.innerText.includes('探针助理'))
  const btn = card?.querySelector('.icon-btn[title="删除"]')
  if (!btn) return false
  btn.click()
  return true
})()`)
await wait(500)
await cdp.eval(`(() => {
  const btn = [...document.querySelectorAll('.modal-foot .btn')].find(b => b.innerText.includes('删除'))
  if (btn) btn.click()
})()`)
await wait(700)
record(
  (await cdp.eval(`document.querySelectorAll('.page .card').length`)) === assistantBefore,
  '删除助理成功'
)

// ---------- 12. 资料库 ----------
await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('资料库'))?.click()`)
await wait(500)
const libBefore = await cdp.eval(`window.aime.getState().then(s => s.knowledge.length)`)
await cdp.eval(`[...document.querySelectorAll('.page-actions .btn')].find(b => b.innerText.includes('粘贴文本'))?.click()`)
await wait(400)
await cdp.eval(`(() => {
  const inputs = document.querySelectorAll('.modal .input, .modal .textarea')
  const [name, content] = inputs
  const s1 = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  const s2 = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  s1.call(name, '探针资料')
  name.dispatchEvent(new Event('input', { bubbles: true }))
  s2.call(content, '这是一段测试资料，用于验证检索。')
  content.dispatchEvent(new Event('input', { bubbles: true }))
})()`)
await wait(200)
await cdp.eval(`[...document.querySelectorAll('.modal-foot .btn')].find(b => b.innerText.includes('保存'))?.click()`)
await wait(700)
const libAfter = await cdp.eval(`window.aime.getState().then(s => s.knowledge.length)`)
record(libAfter === libBefore + 1, '资料库新增成功', `${libBefore} → ${libAfter}`)

// 检索是否可命中
const searched = await cdp.eval(
  `window.aime.addKnowledge({ name: '探针检索', content: '数据安全中试验证平台的能力要求', kind: 'text' }).then(() => true)`
)
record(!!searched, '资料写入接口可用')

// ---------- 13. 定时任务 ----------
await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('定时任务'))?.click()`)
await wait(500)
const schBefore = await cdp.eval(`window.aime.getState().then(s => s.schedules.length)`)
await cdp.eval(`[...document.querySelectorAll('.page-actions .btn')][0].click()`)
await wait(400)
await cdp.eval(`(() => {
  const inputs = document.querySelectorAll('.modal .input, .modal .textarea')
  const s1 = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  const s2 = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  s1.call(inputs[0], '探针定时')
  inputs[0].dispatchEvent(new Event('input', { bubbles: true }))
  s2.call(inputs[1], '整理今天的要点')
  inputs[1].dispatchEvent(new Event('input', { bubbles: true }))
})()`)
await wait(200)
await cdp.eval(`[...document.querySelectorAll('.modal-foot .btn')].find(b => b.innerText.includes('保存'))?.click()`)
await wait(700)
const schAfter = await cdp.eval(`window.aime.getState().then(s => s.schedules.length)`)
record(schAfter === schBefore + 1, '定时任务创建成功', `${schBefore} → ${schAfter}`)

// ---------- 14. 设置页 ----------
await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('更多'))?.click()`)
await wait(400)
await cdp.eval(`(() => {
  const link = [...document.querySelectorAll('.row, .card, .nav-item')].find(e => e.innerText.includes('设置'))
  if (link) link.click()
  return true
})()`)
await wait(500)
const settingsText = await cdp.eval(`document.querySelector('.page')?.innerText.slice(0, 100) ?? ''`)
record(String(settingsText).includes('设置'), '设置页可进入', String(settingsText).split('\n')[0] || '')

// ---------- 15. 控制台异常 ----------
const consoleErrors = cdp.events
  .filter((e) => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
  .map((e) => e.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
const exceptions = cdp.events
  .filter((e) => e.method === 'Runtime.exceptionThrown')
  .map((e) => e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text)
record(consoleErrors.length === 0 && exceptions.length === 0, '运行期无 JS 报错', JSON.stringify([...consoleErrors, ...exceptions]).slice(0, 300))

if (process.env.PROBE_SHOT) {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(process.env.PROBE_SHOT, Buffer.from(shot.data, 'base64'))
}

cdp.close()
console.log(log.join('\n'))
console.log(`\n合计 ${log.length} 项，失败 ${failures.length} 项`)
if (failures.length > 0) console.log('失败项：' + failures.join(' | '))
