import type { PentestScope } from '../shared/types'

/**
 * Scope 硬护栏：判断目标是否在授权范围内。
 * 原则：宁可拒绝合法目标，绝不放行越界目标。
 * 这是一切网络类工具执行前的强制校验，不依赖模型自觉。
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

/** 单条规则是否匹配 host */
function ruleMatches(host: string, rule: string): boolean {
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
  // 目标写成域名、规则写成其 IP 的情况不做 DNS 解析（避免 SSRF），只做字面比较
  return false
}

/** 检查目标是否允许。exclusions 优先级最高 */
export function checkScope(scope: PentestScope, target: string): ScopeCheck {
  if (!scope.confirmed) {
    return { allowed: false, reason: '授权范围未确认：用户尚未在渗透页面勾选「仅测试自有/已授权目标」' }
  }
  const host = extractHost(target)
  if (!host) return { allowed: false, reason: `无法从目标解析出主机：${target}` }

  for (const ex of scope.exclusions || []) {
    if (ruleMatches(host, ex)) {
      return { allowed: false, reason: `目标 ${host} 命中排除列表（${ex}）` }
    }
  }
  for (const t of scope.targets || []) {
    if (ruleMatches(host, t)) {
      return { allowed: true, reason: '目标在授权范围内', matched: t }
    }
  }
  return {
    allowed: false,
    reason: `目标 ${host} 不在授权范围内。授权目标：${(scope.targets || []).join('、') || '（空）'}`
  }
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
