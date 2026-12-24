/**
 * 0.7.2 可见性与万条数据集探针：验证版本标识、侧栏数据集入口、条目规模与检索
 * Aime.exe --remote-debugging-port=9231 --user-data-dir=<临时目录>
 * PROBE_PORT=9231 node scripts/probe-072-ui.mjs
 */
const PORT = process.env.PROBE_PORT || 9231
const SHOT = process.env.PROBE_SHOT || ''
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

console.log('=== 0.7.2 UI 可见性与数据集冒烟 ===')
await wait(1200)
const brand = await cdp.eval(`document.querySelector('.brand')?.innerText ?? ''`)
record(String(brand).includes('v0.7.2'), '侧栏品牌显示 v0.7.2', brand)
const navText = await cdp.eval(`document.querySelector('.nav')?.innerText ?? ''`)
record(String(navText).includes('安全数据集'), '侧栏含「安全数据集」入口', navText)
record(String(navText).includes('0.7'), '侧栏渗透测试标注 0.7 版本徽章', navText)

await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('安全数据集'))?.click()`)
await wait(600)
const pageText = await cdp.eval(`document.body.innerText`)
record(String(pageText).includes('0.6.1 → 0.7.1 版本变化对照'), '数据集页展示版本变化对照')
record(String(pageText).includes('内置数据包'), '数据集页展示统计卡')
record(String(pageText).includes('指纹规则') && String(pageText).includes('CVE 情报'), '数据集页列出内置数据包')
record(String(pageText).includes('知识检索'), '数据集页含知识检索区')
const dsList = await cdp.eval(`window.aime.datasetList()`)
const totalEntries = (dsList || []).reduce((n, d) => n + d.count, 0)
record(totalEntries >= 10000, '内置数据集不少于 10000 条', `${totalEntries} 条`)

await cdp.eval(`[...document.querySelectorAll('.ds-chip')].find(b=>b.innerText==='log4j')?.click()`)
await wait(500)
const searchText = await cdp.eval(`document.querySelector('.ds-result')?.innerText ?? ''`)
record(String(searchText).includes('CVE-2021-44228'), '数据集页检索命中 CVE-2021-44228', searchText.slice(0, 120))
await cdp.eval(`[...document.querySelectorAll('.ds-chip')].find(b=>b.innerText==='CVE-2026')?.click()`)
await wait(500)
const nvdText = await cdp.eval(`document.querySelector('.ds-result')?.innerText ?? ''`)
record(String(nvdText).includes('CVE-2026-'), '数据集页检索命中 NVD 近年 CVE', nvdText.slice(0, 120))

await cdp.eval(`[...document.querySelectorAll('.ds-diff-link')][0]?.click()`)
await wait(400)
const ptText = await cdp.eval(`document.body.innerText`)
record(String(ptText).includes('非破坏性 PoC'), '版本对照跳转至渗透测试页')

if (SHOT) {
  await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('安全数据集'))?.click()`)
  await wait(400)
  await cdp.eval(`[...document.querySelectorAll('.ds-chip')].find(b=>b.innerText==='log4j')?.click()`)
  await wait(400)
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
  const fs = await import('node:fs')
  fs.writeFileSync(SHOT, Buffer.from(shot.data, 'base64'))
  console.log(`  截图已保存：${SHOT}`)
}

record(cdp.exceptions === 0, '无渲染进程未捕获异常', `exceptions=${cdp.exceptions}`)
cdp.close()
console.log(`\n结果：${pass} PASS / ${fail} FAIL`)
process.exit(fail > 0 ? 1 : 0)
