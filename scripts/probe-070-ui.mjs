/**
 * 0.7.0 打包版 UI / IPC 冒烟探针（CDP，需先用独立数据目录启动应用并开调试端口）
 * 示例：Aime.exe --remote-debugging-port=9230 --user-data-dir=<临时目录>
 *      PROBE_PORT=9230 node scripts/probe-070-ui.mjs
 */
const PORT = process.env.PROBE_PORT || 9230
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0, fail = 0
function record(ok, label, detail = '') {
  if (ok) { pass++; console.log(`  PASS  ${label}`) }
  else { fail++; console.log(`  FAIL  ${label}${detail ? '  → ' + detail : ''}`) }
}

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

const target = await getTarget()
const cdp = await Cdp.connect(target.webSocketDebuggerUrl)
await cdp.send('Runtime.enable')
await cdp.send('Page.enable')

console.log('=== 0.7.0 UI / IPC 冒烟 ===')
await wait(1200)
const compText = await cdp.eval(`document.querySelector('.composer-bar')?.innerText ?? ''`)
record(String(compText).includes('自动执行'), '底部默认权限为自动执行', compText)

const policy = await cdp.eval(`window.aime.policyInfo()`)
record(policy?.defaultMode === 'auto', '策略默认 auto')
record(Array.isArray(policy?.redLines) && policy.redLines.length === 7, '策略返回 7 类红线', JSON.stringify(policy?.redLines))

const ds = await cdp.eval(`window.aime.datasetList()`)
record(Array.isArray(ds) && ds.length === 5, '内置轻量数据集 5 类', JSON.stringify((ds || []).map((d) => d.id)))
const intelHit = await cdp.eval(`window.aime.datasetSearch('Log4Shell')`)
record(String(intelHit).includes('CVE-2021-44228'), 'dataset_search IPC 命中 CVE 索引')

// 设置页
await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('更多'))?.click()`)
await wait(400)
await cdp.eval(`(() => {
  const link = [...document.querySelectorAll('.row, .card, .nav-item')].find(e => e.innerText.includes('设置'))
  link?.click()
})()`)
await wait(600)
const settingsText = await cdp.eval(`document.body.innerText`)
record(String(settingsText).includes('执行策略'), '设置页含执行策略')
record(String(settingsText).includes('自动执行（默认）'), '设置页显示自动执行为默认')
record(String(settingsText).includes('红线（始终拒绝）'), '设置页展示红线清单')
record(String(settingsText).includes('轻量安全数据集'), '设置页含轻量数据集管理')
record(String(settingsText).includes('清理测试产物'), '设置页含一键清理测试产物')

// 渗透页
await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('渗透测试'))?.click()`)
await wait(600)
const ptText = await cdp.eval(`document.body.innerText`)
record(String(ptText).includes('非破坏性 PoC'), '渗透页展示非破坏性 PoC 能力')
record(String(ptText).includes('官方漏洞适用性矩阵'), '渗透页展示适用性矩阵链路')
record(String(ptText).includes('一键硬阻断') || String(ptText).includes('一律硬阻断'), '渗透页展示红线边界')
record(!String(ptText).includes('深度利用（爆破、Getshell、提权）不在能力内'), '旧只读措辞已更新')

record(cdp.exceptions === 0, '无渲染进程未捕获异常', `exceptions=${cdp.exceptions}`)
cdp.close()
console.log(`\n结果：${pass} PASS / ${fail} FAIL`)
process.exit(fail > 0 ? 1 : 0)
