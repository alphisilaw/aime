/**
 * 0.6.0 新增能力的纯逻辑验证（不依赖 GUI）。
 * 用 esbuild 把 TS 模块打包到临时文件后直接调用。
 */
import { buildSync, build } from '../node_modules/.pnpm/esbuild@0.21.5/node_modules/esbuild/lib/main.js'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aime060-'))
function load(entry) {
  const out = path.join(tmp, path.basename(entry, '.ts') + '.cjs')
  buildSync({ entryPoints: [entry], outfile: out, platform: 'node', format: 'cjs', bundle: true, logLevel: 'silent' })
  delete require.cache[out]
  return require(out)
}

let pass = 0, fail = 0
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  PASS  ${name}`) }
  else { fail++; console.log(`  FAIL  ${name} ${extra}`) }
}

const root = path.resolve('src/main')
console.log('=== 1. Scope DNS rebinding 防护（scope-guard） ===')
const sg = load(path.join(root, 'scope-guard.ts'))
const scope = (targets, exclusions = []) => ({
  targets, exclusions, authorizedBy: 'probe', authorizedAt: '', confirmed: true
})

check('isIpLiteral IPv4', sg.isIpLiteral('192.168.1.1'))
check('isIpLiteral CIDR 不是 IP 字面量', !sg.isIpLiteral('192.168.1.0/24'))
check('isIpLiteral 域名不是 IP', !sg.isIpLiteral('example.com'))
check('私网 10.x 判定', sg.isPrivateIp('10.1.2.3'))
check('私网 172.16 判定', sg.isPrivateIp('172.16.0.1'))
check('私网 192.168 判定', sg.isPrivateIp('192.168.1.1'))
check('回环 127 判定', sg.isPrivateIp('127.0.0.1'))
check('链路本地 169.254 判定', sg.isPrivateIp('169.254.1.1'))
check('IPv6 回环判定', sg.isPrivateIp('::1'))
check('IPv4-mapped 回环判定', sg.isPrivateIp('::ffff:127.0.0.1'))
check('公网 IP 不判私网', !sg.isPrivateIp('123.57.135.198'))
check('公网 IP 8.8.8.8 不判私网', !sg.isPrivateIp('8.8.8.8'))

// 字面校验仍然工作（兼容性）
const sc1 = sg.checkScope(scope(['example.com']), 'http://example.com/path')
check('字面授权放行', sc1.allowed)
const sc2 = sg.checkScope(scope(['example.com']), 'http://evil.com')
check('字面越界拒绝', !sc2.allowed)
const sc3 = sg.checkScope(scope(['192.168.1.0/24']), '192.168.1.50:8080')
check('CIDR 字面放行', sc3.allowed)
const sc4 = sg.checkScope(scope(['example.com'], ['admin.example.com']), 'admin.example.com')
check('排除项优先', !sc4.allowed)

// 私有 IP 字面量：未显式授权应被异步校验拒绝
const priv = await sg.checkScopeResolved(scope(['example.com']), 'http://127.0.0.1')
check('私网 IP 未授权被拒（DNS深度校验）', !priv.allowed, JSON.stringify(priv))
const privOk = await sg.checkScopeResolved(scope(['127.0.0.1']), 'http://127.0.0.1')
check('私网 IP 显式授权放行（本地靶标场景）', privOk.allowed, JSON.stringify(privOk))

// localhost 域名解析到 127.0.0.1，未授权应拒绝
const local = await sg.checkScopeResolved(scope(['example.com']), 'http://localhost')
check('localhost 解析回环未授权被拒', !local.allowed, JSON.stringify(local))

console.log('=== 2. finding-store 去重 / 溯源 / 复测（注入 stub store） ===')
// 用 esbuild 的 alias 把 ./store 和 ./defaults 替换为 stub
const stubDir = path.join(tmp, 'stubs')
fs.mkdirSync(stubDir, { recursive: true })
fs.writeFileSync(path.join(stubDir, 'store.cjs'), `
  const data = { pentestRuns: [] };
  module.exports = { store: { data, save() {} } };
`)
fs.writeFileSync(path.join(stubDir, 'defaults.cjs'), `
  let n = 0; module.exports = { uid: (p) => p + (++n) };
`)
const fsEntry = path.join(root, 'finding-store.ts')
const fsOut = path.join(tmp, 'finding-store.cjs')
const stubPlugin = {
  name: 'stub',
  setup(b) {
    b.onResolve({ filter: /^\.\/store$/ }, () => ({ path: path.join(stubDir, 'store.cjs') }))
    b.onResolve({ filter: /^\.\/defaults$/ }, () => ({ path: path.join(stubDir, 'defaults.cjs') }))
  }
}
await build({
  entryPoints: [fsEntry], outfile: fsOut, platform: 'node', format: 'cjs', bundle: true, logLevel: 'silent',
  plugins: [stubPlugin]
})
const fmod = require(fsOut)
const { store } = require(path.join(stubDir, 'store.cjs'))
const run = fmod.createRun({ taskId: 't1', title: 'probe', scope: scope(['example.com']) })
check('createRun 初始化 toolCalls', Array.isArray(run.toolCalls))
check('createRun 初始化 todos', Array.isArray(run.todos))

// 去重：两条相同 rootCauseKey
fmod.upsertFinding(run.id, { title: 'SSE 未授权 A', severity: 'high', status: 'candidate', target: 'example.com/a', type: 'SSE', detail: 'd', rootCauseKey: 'sse-unauth', stage: 'discovery' })
fmod.upsertFinding(run.id, { title: 'SSE 未授权 B', severity: 'high', status: 'confirmed', evidence: 'e', target: 'example.com/b', type: 'SSE', detail: 'd2', rootCauseKey: 'sse-unauth', stage: 'verify' })
const before = fmod.getRun(run.id).findings.length
const rr = fmod.dedupeFindings(run.id)
const after = fmod.getRun(run.id).findings.length
check('去重前 2 条', before === 2, `before=${before}`)
check('去重后 1 条', after === 1, `after=${after}`)
check('去重合并计数', rr.merged === 1 && rr.groups === 1, JSON.stringify(rr))
check('主记录保留 mergedFrom', (fmod.getRun(run.id).findings[0].mergedFrom || []).length === 1)

// 溯源
fmod.recordToolCall(run.id, { id: 'call_1', name: 'http_probe', args: '{}', result: 'HTTP 200', ok: true, at: Date.now() })
check('verifyToolCall 命中真实调用', !!fmod.verifyToolCall(run.id, 'call_1'))
check('verifyToolCall 拒绝未知 id', !fmod.verifyToolCall(run.id, 'call_x'))

// 复测
const fid = fmod.getRun(run.id).findings[0].id
const rf = fmod.setRetest(run.id, fid, { verdict: 'fixed', note: '已修复', testedAt: Date.now() })
check('复测 fixed 标记', rf && rf.status === 'false_positive', JSON.stringify(rf?.status))

// todo
const t1 = fmod.addTodo(run.id, { text: '取证' })
const t2 = fmod.addTodo(run.id, { text: '提权', dependsOn: [t1.id] })
check('todo 依赖记录', t2.dependsOn[0] === t1.id)
check('todo digest 输出', fmod.todoDigest(run.id).includes('取证') && fmod.todoDigest(run.id).includes('提权'))

console.log(`\n结果：${pass} PASS / ${fail} FAIL`)
fs.rmSync(tmp, { recursive: true, force: true })
process.exit(fail > 0 ? 1 : 0)
