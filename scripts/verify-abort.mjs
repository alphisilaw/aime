/**
 * 0.7.3 中止与启动残留态修复验证
 * 用法：
 *   node scripts/verify-abort.mjs --prepare <userDataDir>   # 预置强杀残留的 running 状态
 *   PROBE_PORT=9233 node scripts/verify-abort.mjs           # 启动 Aime 后做状态与 UI 校验
 */
import fs from 'node:fs'
import path from 'node:path'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0, fail = 0
function record(ok, label, detail = '') {
  if (ok) { pass++; console.log(`  PASS  ${label}`) }
  else { fail++; console.log(`  FAIL  ${label}${detail ? '  → ' + detail : ''}`) }
}

const prepIdx = process.argv.indexOf('--prepare')
if (prepIdx !== -1) {
  const dir = process.argv[prepIdx + 1]
  fs.mkdirSync(dir, { recursive: true })
  const stuck = {
    tasks: [{
      id: 't_stuck', title: '残留运行中任务', mode: 'pentest',
      createdAt: Date.now() - 60000, updatedAt: Date.now() - 60000,
      status: 'running', pentestRunId: 'pr_stuck',
      messages: [{ id: 'm_stuck', role: 'user', content: '开始一次授权渗透测试', createdAt: Date.now() - 60000 }]
    }],
    pentestRuns: [{
      id: 'pr_stuck', taskId: 't_stuck', title: '渗透测试 · 残留运行中',
      scope: { targets: ['http://127.0.0.1:8080'], exclusions: [], authorizedBy: 'self', window: '', confirmed: true, forbidden: '' },
      status: 'running', stage: 'recon',
      assets: [], findings: [], toolCalls: [], todos: [], cveMatrix: [], pocRuns: [],
      createdAt: Date.now() - 60000, updatedAt: Date.now() - 60000, reportPath: ''
    }]
  }
  fs.writeFileSync(path.join(dir, 'aime-data.json'), JSON.stringify(stuck, null, 1), 'utf8')
  console.log('PREPARED', path.join(dir, 'aime-data.json'))
  process.exit(0)
}

const PORT = process.env.PROBE_PORT || 9233
const DATA_DIR = process.env.PROBE_DATA_DIR || ''

async function getTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const list = await res.json()
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) return page
    } catch { /* 等待启动 */ }
    await wait(400)
  }
  throw new Error('没有找到调试目标')
}

class Cdp {
  #ws
  #id = 0
  #waiters = new Map()
  exceptions = 0
  static async connect(url) {
    const c = new Cdp()
    c.#ws = new WebSocket(url)
    await new Promise((resolve, reject) => {
      c.#ws.addEventListener('open', resolve, { once: true })
      c.#ws.addEventListener('error', reject, { once: true })
    })
    c.#ws.addEventListener('message', (e) => {
      const data = JSON.parse(e.data)
      if (data.method === 'Runtime.exceptionThrown') c.exceptions++
      if (data.method && !data.id) return
      const w = c.#waiters.get(data.id)
      if (!w) return
      c.#waiters.delete(data.id)
      if (data.error) w.reject(new Error(JSON.stringify(data.error)))
      else w.resolve(data.result)
    })
    return c
  }
  send(method, params = {}) {
    const id = ++this.#id
    return new Promise((resolve, reject) => {
      this.#waiters.set(id, { resolve, reject })
      this.#ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || '脚本错误')
    return r.result.value
  }
  close() { this.#ws.close() }
}

console.log('=== 0.7.3 中止与残留态修复验证 ===')
await wait(1800)

if (DATA_DIR) {
  const dataFile = path.join(DATA_DIR, 'aime-data.json')
  const disk = JSON.parse(fs.readFileSync(dataFile, 'utf8'))
  record(disk.tasks.find((t) => t.id === 't_stuck')?.status === 'aborted', '启动后落盘任务状态由 running 校正为 aborted')
  record(disk.pentestRuns.find((r) => r.id === 'pr_stuck')?.status === 'aborted', '启动后落盘渗透运行由 running 校正为 aborted')
}

const target = await getTarget()
const cdp = await Cdp.connect(target.webSocketDebuggerUrl)
try {
  await cdp.send('Runtime.enable')
  await wait(1200)
  const brand = await cdp.eval(`document.querySelector('.brand')?.innerText ?? ''`)
  record(String(brand).includes('v0.7.3'), '侧栏品牌显示 v0.7.3', brand)

  const dots = await cdp.eval(`document.querySelectorAll('.sb-task .dot, .nav .dot, .dot').length`)
  record(Number(dots) === 0, '侧栏无运行中绿点残留', String(dots))

  // 切到渗透测试页，检查「已中止」状态与「续跑」按钮
  await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(i => i.innerText.includes('渗透测试'))?.click()`)
  await wait(700)
  const ptText = await cdp.eval(`document.body.innerText`)
  record(String(ptText).includes('已中止'), '渗透页显示已中止状态')
  const actions = await cdp.eval(`[...document.querySelectorAll('.pt-run-actions button')].map(b=>b.innerText.trim())`)
  record(Array.isArray(actions) && actions.includes('续跑'), '已中止运行提供续跑入口', JSON.stringify(actions))
  record(Array.isArray(actions) && !actions.includes('停止'), '已中止运行不再显示停止按钮')

  // 幂等 abort：无 controller 时调用也不报错，且状态保持 aborted
  const abortRes = await cdp.eval(`(async () => {
    try {
      await window.aime.abortTask('t_stuck')
      await window.aime.abortTask('t_stuck')
      return 'OK'
    } catch (e) { return String(e) }
  })()`)
  record(abortRes === 'OK', '重复调用停止接口幂等无异常', String(abortRes))

  if (DATA_DIR) {
    const disk2 = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'aime-data.json'), 'utf8'))
    record(disk2.tasks.find((t) => t.id === 't_stuck')?.status === 'aborted', '幂等停止后状态仍为 aborted')
  }
  record(cdp.exceptions === 0, '无渲染层异常', String(cdp.exceptions))
} finally {
  cdp.close()
}

console.log(`\n结果：${pass} PASS / ${fail} FAIL`)
process.exit(fail ? 1 : 0)
