import dns from 'node:dns'
import { promisify } from 'node:util'
import type { PentestScope } from '../shared/types'
import { DEFAULT_PENTEST_POLICY, type PentestPolicy } from '../shared/pentest-policy'

const resolve4 = promisify(dns.resolve4)
const resolve6 = promisify(dns.resolve6)

/**
 * Scope 边界校验（0.8.0 起可配置，默认关闭）：
 * - 默认宽松模式：不做目标拦截，把限制交给破坏性动作红线（action-policy.ts）。
 * - 用户开启「目标边界约束」后：仅允许 targets 及其子域名，排除项优先，并做 DNS 解析后 IP 复检。
 */

export interface ScopeCheck {
  allowed: boolean
  reason: string
  /** 匹配到的目标（用于记录） */
  matched?: string
}

function normalizeHost(input: string): string {
  let s = input.trim().toLowerCase()
  // 去掉协议
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
  // 去掉端口
  s = s.replace(/:\d+$/, '')
  // 去掉路径与 query
  s = s.split('/')[0].split('?')[0]
  // 去掉 userinfo
  const at = s.lastIndexOf('@')
  if (at >= 0) s = s.slice(at + 1)
  return s.replace(/^\[|\]$/g, '')
}

/** 从各类输入（URL / host:port / host）中取出主机 */
export function extractHost(target: string): string {
  return normalizeHost(target)
}

/** 从 URL 或 host:port 中取端口，没有则返回默认 */
export function extractPort(target: string, defaultPort = 80): number {
  const s = target.trim()
  const m = s.match(/:(\d{1,5})(?:\/|$)/)
  if (m) return Number(m[1])
  if (/^https:\/\//i.test(s)) return 443
  if (/^http:\/\//i.test(s)) return 80
  return defaultPort
}

function ipToInt(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  const nums = parts.map((p) => Number(p))
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
  return ((nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]) >>> 0
}

/** 简单 CIDR 匹配（IPv4） */
function inCidr(ip: string, cidr: string): boolean {
  const [net, bitsRaw] = cidr.split('/')
  const bits = Number(bitsRaw)
  const ipInt = ipToInt(ip)
  const netInt = ipToInt(net)
  if (ipInt === null || netInt === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return ((ipInt & mask) >>> 0) === ((netInt & mask) >>> 0)
}

/** 单条规则是否匹配 host。includeSubdomains 为真时，裸域名自动覆盖其子域 */
function ruleMatches(host: string, rule: string, includeSubdomains = false): boolean {
  const h = normalizeHost(host)
  // CIDR 规则必须先判断：normalizeHost 会把 /24 截掉，不能对它调用
  if (rule.includes('/')) return inCidr(h, rule.trim().toLowerCase())
  const r = normalizeHost(rule)
  if (!h || !r) return false
  if (h === r) return true
  if (r.startsWith('*.')) {
    const suffix = r.slice(2)
    return h === suffix || h.endsWith('.' + suffix)
  }
  if (includeSubdomains && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(r) && h.endsWith('.' + r)) return true
  // 目标写成域名、规则写成其 IP 的情况不做 DNS 解析，只做字面比较
  return false
}

/** 检查目标是否允许。exclusions 优先级最高；边界约束关闭时一律放行 */
export function checkScope(
  scope: PentestScope,
  target: string,
  policy: PentestPolicy = DEFAULT_PENTEST_POLICY
): ScopeCheck {
  if (!policy.enforceScope) {
    return { allowed: true, reason: '目标边界约束未开启（当前为宽松模式，仅破坏性红线生效）' }
  }
  if (!scope.confirmed) {
    return { allowed: false, reason: '目标边界约束已开启，但授权范围未确认' }
  }
  const host = extractHost(target)
  if (!host) return { allowed: false, reason: `无法从目标解析出主机：${target}` }

  for (const ex of scope.exclusions || []) {
    if (ruleMatches(host, ex, true)) {
      return { allowed: false, reason: `目标 ${host} 命中排除列表（${ex}）` }
    }
  }
  for (const t of scope.targets || []) {
    if (ruleMatches(host, t, true)) {
      return { allowed: true, reason: '目标在授权范围内', matched: t }
    }
  }
  return {
    allowed: false,
    reason: `目标 ${host} 不在授权范围内。授权目标：${(scope.targets || []).join('、') || '（空）'}`
  }
}

/** 是否为 IP 字面量（IPv4 / IPv6） */
export function isIpLiteral(host: string): boolean {
  const h = host.trim()
  return ipToInt(h) !== null || /^\[?[0-9a-f:]+:?\]?$/i.test(h) && h.includes(':')
}

/** 是否为私网 / 回环 / 链路本地 / 保留地址（含 IPv4-mapped IPv6） */
export function isPrivateIp(ip: string): boolean {
  const raw = ip.trim().replace(/^\[|\]$/g, '')
  // IPv4-mapped IPv6，如 ::ffff:127.0.0.1
  const mapped = raw.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
  const v4 = mapped ? mapped[1] : /^(\d+\.\d+\.\d+\.\d+)$/.exec(raw)?.[1]
  if (v4) {
    const n = ipToInt(v4)
    if (n === null) return true
    const a = (n >>> 24) & 255
    const b = (n >>> 16) & 255
    if (a === 10) return true                       // 10.0.0.0/8
    if (a === 127) return true                      // 127.0.0.0/8 回环
    if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12
    if (a === 192 && b === 168) return true         // 192.168.0.0/16
    if (a === 169 && b === 254) return true         // 169.254.0.0/16 链路本地
    if (a === 0) return true                        // 0.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true // CGNAT 100.64/10
    if (a === 192 && b === 0) return true           // 192.0.0.0/24
    if (a === 198 && (b === 18 || b === 19)) return true // 基准测试
    if (a >= 224) return true                       // 组播 / 保留
    return false
  }
  // IPv6：回环 ::1、链路本地 fe80::、唯一本地 fc00::/7、未指定 ::、IPv4-mapped 已处理
  const low = raw.toLowerCase()
  if (low === '::' || low === '::1') return true
  if (/^f[cd]/.test(low)) return true
  if (/^fe[89ab]/.test(low)) return true
  // 其他 IPv6 全局单播，保守视为公网但需解析核对
  return false
}

/**
 * 带 DNS 解析的深度范围校验（异步）。
 * 在字面 checkScope 通过后，解析域名得到的每个 IP 也必须落在授权范围内。
 * 目的：防止「授权域名被解析到内网/回环 IP」的 DNS rebinding 与 SSRF 绕过。
 *
 * 判定策略：
 *  - 目标是 IP 字面量：私有/保留 IP 只有在被显式授权时才放行（本地靶标场景）。
 *  - 目标是域名：字面通过后解析其 A/AAAA，每个解析结果都必须通过 checkScope；
 *    解析失败（DNS 不可用）时降级为字面结果，不阻断正常测试。
 */
export async function checkScopeResolved(
  scope: PentestScope,
  target: string,
  policy: PentestPolicy = DEFAULT_PENTEST_POLICY
): Promise<ScopeCheck> {
  const basic = checkScope(scope, target, policy)
  if (!basic.allowed || !policy.enforceScope) return basic

  const host = extractHost(target)
  if (!host) return basic

  // IP 字面量：私有/保留地址需显式授权
  if (isIpLiteral(host) && isPrivateIp(host)) {
    const ipCheck = checkScope(scope, host, policy)
    if (!ipCheck.allowed) {
      return {
        allowed: false,
        reason: `目标 ${host} 是私有/保留地址，需显式列入授权目标才可探测（当前授权：${(scope.targets || []).join('、') || '空'}）`
      }
    }
  }

  // 域名：解析出的每个 IP 都必须在授权范围内（防 DNS rebinding）
  if (!isIpLiteral(host)) {
    let addresses: string[] = []
    try {
      const v4 = await resolve4(host)
      addresses = addresses.concat(v4)
    } catch { /* DNS 不可用时降级 */ }
    try {
      const v6 = await resolve6(host)
      addresses = addresses.concat(v6)
    } catch { /* DNS 不可用时降级 */ }

    for (const ip of addresses) {
      if (isPrivateIp(ip)) {
        const ipCheck = checkScope(scope, ip, policy)
        if (!ipCheck.allowed) {
          return {
            allowed: false,
            reason: `目标 ${host} 解析到私有/保留地址 ${ip}，但该 IP 未在授权范围内，已拒绝（疑似 DNS rebinding / SSRF）`
          }
        }
      }
    }
  }

  return basic
}

/** 校验 scope 本身是否合法（保存时调用） */
export function validateScope(scope: PentestScope): { ok: boolean; message: string } {
  if (!scope.confirmed) return { ok: false, message: '请勾选授权确认' }
  if (!scope.authorizedBy.trim()) return { ok: false, message: '请填写授权人/授权凭证编号' }
  if (!scope.targets || scope.targets.length === 0) return { ok: false, message: '请至少填写一个授权目标' }
  const invalid = scope.targets.filter((t) => {
    const h = extractHost(t)
    return !h || h.length < 2 || /\s/.test(h)
  })
  if (invalid.length > 0) return { ok: false, message: `目标格式有误：${invalid.join('、')}` }
  // 拒绝过于宽泛的目标
  if (scope.targets.some((t) => normalizeHost(t) === '0.0.0.0' || normalizeHost(t) === '::' || normalizeHost(t) === '*')) {
    return { ok: false, message: '不允许授权全网段（0.0.0.0 / :: / *）' }
  }
  return { ok: true, message: '授权范围有效' }
}
