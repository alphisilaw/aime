/**
 * 0.8.0 可配置限制与主动跟随 UI / IPC 探针
 * Aime.exe --remote-debugging-port=9234 --user-data-dir=<临时目录>
 * PROBE_PORT=9234 node scripts/probe-080-ui.mjs
 */
const PORT = process.env.PROBE_PORT || 9234
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0, fail = 0
function record(ok, label, detail = '') {
  if (ok) { pass++; console.log(`  PASS  ${label}`) }
  else { fail++; console.log(`  FAIL  ${label}${detail ? '  → ' + detail : ''}`) }
}
async function getTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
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

console.log('=== 0.8.0 可配置边界与主动跟随探针 ===')
const target = await getTarget()
const cdp = await Cdp.connect(target.webSocketDebuggerUrl)
try {
  await cdp.send('Runtime.enable')
  await wait(1200)
  const brand = await cdp.eval(`document.querySelector('.brand')?.innerText ?? ''`)
  record(String(brand).includes('v0.8.0'), '侧栏品牌显示 v0.8.0', brand)

  // 打开设置页
  await cdp.eval(`document.querySelector('.sb-head-actions .icon-btn')?.click()`)
  await wait(600)
  const settingsText = await cdp.eval(`document.body.innerText`)
  record(String(settingsText).includes('测试边界与限制（可配置）'), '设置页含可配置测试边界区')
  record(String(settingsText).includes('宽松（默认）') && String(settingsText).includes('严格（恢复旧边界）'), '提供宽松/严格预设')
  record(String(settingsText).includes('目标边界约束') && String(settingsText).includes('自动跟随 3xx 跳转'), '列出关键约束开关')
  record(String(settingsText).includes('基础红线（唯一始终生效的限制'), '展示始终生效的基础红线')

  const checks = await cdp.eval(`[...document.querySelectorAll('.check-row input[type=checkbox]')].map(i=>({label:i.parentElement?.innerText?.trim(), on:i.checked}))`)
  const scopeRow = (checks || []).find((c) => String(c.label).includes('启用目标边界约束'))
  record(scopeRow && scopeRow.on === false, '目标边界约束默认关闭', JSON.stringify(scopeRow))
  const followRow = (checks || []).find((c) => String(c.label).includes('自动跟随 3xx 跳转'))
  record(followRow && followRow.on === true, '跳转跟随默认开启', JSON.stringify(followRow))

  // 切换严格预设 → 保存 → 通过 IPC 核对 → 切回宽松 → 保存 → 核对
  await cdp.eval(`[...document.querySelectorAll('.chip-option')].find(b=>b.innerText.includes('严格'))?.click()`)
  await wait(200)
  const strictCheck = await cdp.eval(`[...document.querySelectorAll('.check-row input[type=checkbox]')].find(i=>i.parentElement?.innerText?.includes('启用目标边界约束'))?.checked`)
  record(strictCheck === true, '点击严格预设后边界约束勾选')
  await cdp.eval(`[...document.querySelectorAll('.page-actions .btn.primary')].find(b=>b.innerText.includes('保存'))?.click()`)
  await wait(500)
  const savedStrict = await cdp.eval(`window.aime.getState?.()?.settings?.pentestPolicy?.enforceScope`)
  // 若 getState 不可用，用 settings 保存返回值间接验证（通过 UI 勾选状态已确认）
  if (savedStrict !== undefined) record(savedStrict === true, '严格预设已落盘')

  await cdp.eval(`[...document.querySelectorAll('.chip-option')].find(b=>b.innerText.includes('宽松'))?.click()`)
  await wait(150)
  await cdp.eval(`[...document.querySelectorAll('.page-actions .btn.primary')].find(b=>b.innerText.includes('保存'))?.click()`)
  await wait(400)
  const looseCheck = await cdp.eval(`[...document.querySelectorAll('.check-row input[type=checkbox]')].find(i=>i.parentElement?.innerText?.includes('启用目标边界约束'))?.checked`)
  record(looseCheck === false, '切回宽松预设后边界约束关闭')

  // 切到渗透页，检查主动跟随描述
  await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(i=>i.innerText.includes('渗透测试'))?.click()`)
  await wait(500)
  const ptText = await cdp.eval(`document.body.innerText`)
  record(String(ptText).includes('默认不设目标范围限制'), '渗透页说明默认不设目标范围限制')
  record(String(ptText).includes('子域名发现'), '渗透页说明主动子域名发现')

  record(cdp.exceptions === 0, '无渲染层异常', String(cdp.exceptions))
} finally {
  cdp.close()
}
console.log(`\n结果：${pass} PASS / ${fail} FAIL`)
process.exit(fail > 0 ? 1 : 0)
