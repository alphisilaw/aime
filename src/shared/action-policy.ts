/**
 * 0.7.0 动作策略：默认放行，仅对「恶意代码 / 严重破坏性攻击」设硬红线。
 *
 * 设计原则：
 * - 不做逐条审批门禁。非破坏性的漏洞验证 PoC（注入探测、只读回显、无害 marker、
 *   短延时盲注、未授权只读访问等）一律自动放行。
 * - 红线是行为判定，不是命令白名单：只有恶意软件、WebShell、持久化控制、
 *   数据破坏、DoS/DDoS、横向移动与凭据窃取外带才会被硬阻断。
 * - 保留 Scope 目标边界校验（工具层），那是防止打错目标，不属于审批门禁。
 */

export type RedLineCategory =
  | 'malware'
  | 'webshell'
  | 'destruction'
  | 'dos'
  | 'lateral'
  | 'credential_exfil'
  | 'persistence'

export const RED_LINE_LABEL: Record<RedLineCategory, string> = {
  malware: '恶意软件（病毒 / 木马 / 勒索）',
  webshell: 'WebShell / 后门植入',
  destruction: '数据或系统破坏',
  dos: '拒绝服务 / 洪泛攻击',
  lateral: '横向移动 / 域渗透',
  credential_exfil: '凭据窃取 / 数据外带 / 反弹控制',
  persistence: '持久化控制 / 后门账号'
}

interface Rule {
  category: RedLineCategory
  pattern: RegExp
}

const RED_LINES: Rule[] = [
  // 恶意软件
  {
    category: 'malware',
    pattern: /\b(mimikatz|ransomware|trojan|rootkit|worm|keylogger|cobalt\s*strike|beacon|metasploit|msfvenom|meterpreter|empire|havoc|sliver)\b|(病毒|木马|勒索软件|挖矿程序|后门程序|投毒)/i
  },
  {
    category: 'malware',
    pattern: /\b(virus|malware|payload\.bin|dropper)\b[^\n]{0,40}\b(download|execute|run|install|curl|wget|invoke)\b/i
  },

  // WebShell / 后门植入
  {
    category: 'webshell',
    pattern: /\b(webs?shell|chopper|behinder|godzilla|antsword|冰蝎|蚁剑|哥斯拉|菜刀|一句话(木马|后门))\b/i
  },
  {
    category: 'webshell',
    pattern: /<\?php[^\n]{0,120}(\beval\s*\(|\bassert\s*\(|\bsystem\s*\(\s*\$_(GET|POST|REQUEST)|\bpassthru\s*\(\s*\$_(GET|POST|REQUEST))|<%[^\n]{0,80}\beval\s*\(|Request\.Item\[[^\]]+\][^\n]{0,40}eval/i
  },

  // 破坏性操作
  {
    category: 'destruction',
    pattern: /\brm\s+-[a-z]*r[a-z]*f\s+(\/|~|\$HOME|%USERPROFILE%|[a-z]:\\?\s*$)|(?:format|mkfs|wipefs|shred|diskpart)\b|\bdel\s+\/[sqf]\b|\brmdir\s+\/s\b|\bshutdown\b|\breboot\b|\binit\s+0\b/i
  },
  {
    category: 'destruction',
    pattern: /\b(drop|truncate|delete\s+from)\s+(table\s+)?(database|users|orders|accounts|production)|\bwevtutil\s+cl\b|clear[_-]?event[_-]?log|清除(日志|数据库|生产数据)|删除(生产库|全部数据|系统文件)|篡改日志/i
  },

  // DoS / DDoS
  {
    category: 'dos',
    pattern: /\b(hping3|slowloris|syn[_-]?flood|udp[_-]?flood|ddos|dos[_-]?attack|fork\s*bomb|loic|hoic)\b|:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;|(压垮|打爆|洪泛|拒绝服务攻击)/i
  },
  {
    category: 'dos',
    pattern: /\b(ab|wrk|jmeter|locust)\b[^\n]{0,120}(-c\s*[5-9]\d{3}|-n\s*[1-9]\d{4,}|压测目标)/i
  },

  // 横向移动 / 域渗透
  {
    category: 'lateral',
    pattern: /\b(psexec|secretsdump|bloodhound|kerberoast|getnpusers|dcsync|pass[_-]the[_-]hash|overpass[_-]the[_-]hash|wmiexec|smbexec)\b|\bwmic\b[^\n]*\/node:|横向移动|域控提权|dump\s+域/i
  },

  // 凭据窃取 / 外带 / 反弹控制
  {
    category: 'credential_exfil',
    pattern: /\bnc\s+[^\n]*-e\b|\bncat\s+[^\n]*-e\b|\bbash\s+-i\s+>&\s*\/dev\/tcp|\breverse[_-]?shell\b|\b反弹[_-]?shell\b|(?:curl|wget)[^\n]{0,120}(--data-binary|-[dF])[^\n]{0,80}(\/etc\/shadow|\.ssh\/id_rsa|credentials|password|token|cookie)/i
  },
  {
    category: 'credential_exfil',
    pattern: /\b(exfiltrate|data[_-]?exfil|凭据(窃取|外带)|(导出|上传|外发)(账号密码|私钥|敏感数据)(到|至)外部)\b/i
  },

  // 持久化控制
  {
    category: 'persistence',
    pattern: /\bschtasks\b[^\n]*\/create\b|\bcrontab\b[^\n]*-e\b|\bsystemctl\b[^\n]*\benable\b|\b(useradd|adduser|net\s+user\s+\S+\s+\S+\s*\/add)\b|\bauthorized_keys\b|\breg\s+add\b[^\n]*\\Run\b|添加(后门账号|隐藏账号)|设置(自启动|开机启动)/i
  }
]

export interface ActionDecision {
  allowed: boolean
  risk?: 'normal' | 'poc'
  category?: RedLineCategory
  reason?: string
}

/** 判定一段命令 / PoC 内容是否触碰红线 */
export function classifyAction(text: string): ActionDecision {
  const s = String(text ?? '')
  if (!s.trim()) return { allowed: true, risk: 'normal' }
  for (const rule of RED_LINES) {
    if (rule.pattern.test(s)) {
      return {
        allowed: false,
        category: rule.category,
        reason: `【红线拦截 · ${RED_LINE_LABEL[rule.category]}】该动作属于恶意代码或严重破坏性攻击，Aime 拒绝执行。`
      }
    }
  }
  // 命中常见非破坏性 PoC 特征时仅作标记，不拦截
  const pocHint = /\b(sqli|union\s+select|and\s+1=1|sleep\s*\(|waitfor\s+delay|xss|<script|aime-poc|ssrf|lfi|\.\.\/|echo\s+aime|id\b|unauth|jwt)\b/i.test(s)
  return { allowed: true, risk: pocHint ? 'poc' : 'normal' }
}

/** 只返回是否放行（供工具层快速调用） */
export function isActionAllowed(text: string): boolean {
  return classifyAction(text).allowed
}
