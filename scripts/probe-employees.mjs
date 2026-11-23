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
const waitFor = async (expr, timeout = 10000) => {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await evaluate(expr)) return true
    await sleep(250)
  }
  return false
}
const setName = async (selector, value, index = 0) => {
  await evaluate(`(() => {
    const el = document.querySelectorAll(${JSON.stringify(selector)})[${index}]
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)})
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await sleep(150)
}

const TEST_NAME = '测试员工甲'
const TEST_TITLE = '验证岗位'

// 清掉上次可能残留的测试员工
await evaluate(`(async () => {
  const s = await window.aime.getState()
  for (const e of s.employees ?? []) {
    if (e.name === ${JSON.stringify(TEST_NAME)}) await window.aime.deleteEmployee(e.id)
  }
})()`)
await sleep(300)

// ---------- 1. 默认员工与页面 ----------
await evaluate(`[...document.querySelectorAll('.nav-item')].find(i => i.innerText.includes('虚拟员工'))?.click()`)
await sleep(600)
const boot = await evaluate(`(async () => {
  const s = await window.aime.getState()
  return {
    seeded: (s.employees ?? []).length,
    cards: document.querySelectorAll('.emp-card').length,
    pageTitle: document.querySelector('.page-head h1')?.innerText ?? ''
  }
})()`)
check(boot.pageTitle === '虚拟员工', '虚拟员工页面可进入', boot.pageTitle)
check(boot.seeded >= 2 && boot.cards >= 2, '默认有在岗员工卡片', `员工 ${boot.seeded} · 卡片 ${boot.cards}`)

// ---------- 2. 创建员工 ----------
await evaluate(`[...document.querySelectorAll('.page-actions .btn')].find(b => b.innerText.includes('创建员工'))?.click()`)
await sleep(500)
const modalTitle = await evaluate(`document.querySelector('.modal-head')?.innerText.trim() ?? ''`)
check(modalTitle.includes('创建虚拟员工'), '创建员工弹窗打开', modalTitle)
await setName('.modal .input', TEST_NAME, 0)
await setName('.modal .input', TEST_TITLE, 1)
await setName('.modal .textarea', '你是测试员工甲，负责验证虚拟员工链路。回答时先说我是在岗员工，再给结论。', 0)
await evaluate(`[...document.querySelectorAll('.modal-foot .btn')].find(b => b.innerText.includes('保存'))?.click()`)
await sleep(800)
const created = await evaluate(`(async () => {
  const s = await window.aime.getState()
  const emp = (s.employees ?? []).find(e => e.name === ${JSON.stringify(TEST_NAME)})
  return { exists: !!emp, enabled: emp?.enabled, title: emp?.title, cards: document.querySelectorAll('.emp-card').length }
})()`)
check(created.exists && created.enabled === true && created.title === TEST_TITLE, '员工创建成功且在岗', JSON.stringify(created))

// ---------- 3. 派活并校验身份 ----------
const cardReady = await waitFor(`[...document.querySelectorAll('.emp-card')].some(c => c.innerText.includes(${JSON.stringify(TEST_NAME)}))`)
await evaluate(`(() => {
  const card = [...document.querySelectorAll('.emp-card')].find(c => c.innerText.includes(${JSON.stringify(TEST_NAME)}))
  card?.querySelector('.emp-actions .btn')?.click()
})()`)
await sleep(900)
const taskInfo = await evaluate(`(async () => {
  const s = await window.aime.getState()
  const emp = (s.employees ?? []).find(e => e.name === ${JSON.stringify(TEST_NAME)})
  const task = s.tasks[0]
  return {
    employeeId: task?.employeeId,
    match: task?.employeeId === emp?.id,
    composer: !!document.querySelector('.composer textarea'),
    emptyText: document.querySelector('.empty p')?.innerText ?? ''
  }
})()`)
check(cardReady && taskInfo.match && taskInfo.composer, '派活新建了归属该员工的任务', `employeeId=${taskInfo.employeeId}`)
check(taskInfo.emptyText.includes(TEST_NAME), '对话页显示当前员工身份', taskInfo.emptyText.slice(0, 40))

// 真实模型调用，确认员工人设注入生效
await evaluate(`(() => {
  const el = document.querySelector('.composer textarea')
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(el, '一句话说明你是谁、负责什么。')
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.focus()
})()`)
await sleep(200)
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
const done = await (async () => {
  const deadline = Date.now() + 120000
  while (Date.now() < deadline) {
    const running = await evaluate(`!!document.querySelector('.running-hint')`)
    if (!running) return true
    await sleep(800)
  }
  return false
})()
const reply = await evaluate(`(() => {
  const bodies = [...document.querySelectorAll('.msg-assistant .msg-body')]
  return bodies.length ? bodies[bodies.length - 1].innerText.slice(0, 200) : ''
})()`)
check(done && (String(reply).includes('测试员工甲') || String(reply).includes(TEST_TITLE)), '员工人设注入模型对话', String(reply).replace(/\n/g, ' ').slice(0, 80))

// ---------- 4. 管理：停用 / 恢复 ----------
await evaluate(`[...document.querySelectorAll('.nav-item')].find(i => i.innerText.includes('虚拟员工'))?.click()`)
await sleep(600)
await evaluate(`(() => {
  const card = [...document.querySelectorAll('.emp-card')].find(c => c.innerText.includes(${JSON.stringify(TEST_NAME)}))
  const btn = [...card.querySelectorAll('.emp-actions .btn')].find(b => b.innerText.trim() === '停用')
  btn?.click()
})()`)
await sleep(700)
const off = await evaluate(`(async () => {
  const s = await window.aime.getState()
  const emp = (s.employees ?? []).find(e => e.name === ${JSON.stringify(TEST_NAME)})
  const card = [...document.querySelectorAll('.emp-card')].find(c => c.innerText.includes(${JSON.stringify(TEST_NAME)}))
  return { enabled: emp?.enabled, cardOff: card?.className.includes('off'), badge: card?.querySelector('.emp-status')?.innerText }
})()`)
check(off.enabled === false && off.cardOff === true && off.badge === '停用', '停用员工生效', JSON.stringify(off))
await evaluate(`[...document.querySelectorAll('.seg-btn')].find(b => b.innerText.includes('停用'))?.click()`)
await sleep(400)
const offFilter = await evaluate(`[...document.querySelectorAll('.emp-card')].some(c => c.innerText.includes(${JSON.stringify(TEST_NAME)}))`)
check(offFilter, '按状态筛选能筛出停用员工')
await evaluate(`[...document.querySelectorAll('.seg-btn')].find(b => b.innerText.includes('全部'))?.click()`)
await sleep(300)
await evaluate(`(() => {
  const card = [...document.querySelectorAll('.emp-card')].find(c => c.innerText.includes(${JSON.stringify(TEST_NAME)}))
  const btn = [...card.querySelectorAll('.emp-actions .btn')].find(b => b.innerText.trim() === '恢复')
  btn?.click()
})()`)
await sleep(700)
const back = await evaluate(`(async () => {
  const s = await window.aime.getState()
  return (s.employees ?? []).find(e => e.name === ${JSON.stringify(TEST_NAME)})?.enabled
})()`)
check(back === true, '恢复在岗生效')

// ---------- 5. 管理弹窗显示最近任务 ----------
await evaluate(`(() => {
  const card = [...document.querySelectorAll('.emp-card')].find(c => c.innerText.includes(${JSON.stringify(TEST_NAME)}))
  ;[...card.querySelectorAll('.emp-actions .btn')].find(b => b.innerText.trim() === '管理')?.click()
})()`)
await sleep(600)
const manage = await evaluate(`(() => ({
  title: document.querySelector('.modal-head')?.innerText.trim() ?? '',
  recent: [...document.querySelectorAll('.emp-recent-item .t')].map(e => e.innerText),
  hasSkills: document.querySelector('.modal .chip-list') !== null
}))()`)
check(manage.title.includes('管理员工') && manage.recent.length >= 1, '管理弹窗展示该员工的任务', JSON.stringify(manage.recent))
check(manage.hasSkills, '管理弹窗可配置技能与资料')
await evaluate(`document.querySelector('.modal-head .icon-btn')?.click()`)
await sleep(400)

// ---------- 6. 删除员工 ----------
await evaluate(`(() => {
  const card = [...document.querySelectorAll('.emp-card')].find(c => c.innerText.includes(${JSON.stringify(TEST_NAME)}))
  card?.querySelector('.icon-btn')?.click()
})()`)
await sleep(500)
const confirmShown = await evaluate(`document.querySelector('.modal-head')?.innerText.trim() ?? ''`)
check(confirmShown === '删除虚拟员工', '删除前弹出确认框', confirmShown)
await evaluate(`[...document.querySelectorAll('.modal-foot .btn')].find(b => b.innerText.includes('删除'))?.click()`)
await sleep(800)
const removed = await evaluate(`(async () => {
  const s = await window.aime.getState()
  return {
    exists: (s.employees ?? []).some(e => e.name === ${JSON.stringify(TEST_NAME)}),
    cards: [...document.querySelectorAll('.emp-card')].filter(c => c.innerText.includes(${JSON.stringify(TEST_NAME)})).length
  }
})()`)
check(removed.exists === false && removed.cards === 0, '删除员工生效')

// 清掉测试任务
await evaluate(`(async () => {
  const s = await window.aime.getState()
  for (const t of s.tasks) {
    if (t.title.includes('测试员工甲') || (t.messages?.[0]?.content ?? '').includes('一句话说明你是谁')) {
      await window.aime.deleteTask(t.id)
    }
  }
})()`)

console.log(`\n合计 ${results.length} 项，失败 ${results.filter(r => r.startsWith('FAIL')).length} 项`)
ws.close()
process.exit(0)
