/**
 * 命令风险分级：用于「执行前确认」模式下自动放行只读信息收集命令。
 * 原则：宁可错判为 active（多弹一次确认），绝不把危险命令判成 recon。
 */

export type CommandRisk = 'recon' | 'active'

/** 只读信息收集类命令（单段） */
const RECON_SEGMENT = [
  /^(ping|ping6|nslookup|dig|host|whois|tracert|traceroute|pathping|arp|ipconfig|ifconfig|netstat|systeminfo|hostname|whoami|uname|id)\b/i,
  /^(ls|dir|type|cat|head|tail|wc|stat|file|du|df|tree|where|which|findstr|grep|ripgrep|rg)\b/i,
  /^(route)\s+print\b/i,
  /^(getent|last|w|uptime|ver|echo|pwd|date|time)\b/i,
  /^nmap\b(?!.*--script)/i, // nmap 端口/服务扫描；带 --script 脚本判为 active
  /^nuclei\b(?!.*-exploit)/i,
  /^(subfinder|amass\s+enum|httpx|whatweb|wappalyzer|dnsenum|dnsrecon|theharvester|shodan\s+search)\b/i,
  /^(curl|wget)\b(?![^\n]*(-X\s*(POST|PUT|DELETE|PATCH)|--data|-d\s|-T\s|-F\s|--upload|-o\b))/i
]

/** 一票否决：无论怎么组合都判 active */
const ALWAYS_ACTIVE = [
  /\b(hydra|medusa|sqlmap|msf|metasploit|mimikatz|bloodhound|secretsdump|getst|getnpusers)\b/i,
  /\b(nc|ncat|netcat|socat)\b/i,
  /powershell[^\n]*(-enc|-w\s*hidden|iex|invoke-expression|downloadstring|downloadfile)/i,
  /\bcertutil\b[^\n]*(-urlcache|-addstore)/i,
  /\b(exploit|payload|reverse[_-]?shell|backdoor)\b/i
]

function isReconSegment(segment: string): boolean {
  const s = segment.trim()
  if (!s) return true
  if (ALWAYS_ACTIVE.some((re) => re.test(s))) return false
  // 重定向写文件不算只读
  if (/(>>?|tee)\s*\S/.test(s) && !/^(ls|dir|cat|type|grep|findstr)\b/i.test(s)) return false
  return RECON_SEGMENT.some((re) => re.test(s)) || /^(sudo\s+)?(ping|nmap|nuclei)\b/i.test(s)
}

/** 分级：命令全部片段都属只读信息收集 → recon，否则 active */
export function classifyCommand(command: string): CommandRisk {
  const segments = command.split(/&&|\|\||;|\|/)
  return segments.every(isReconSegment) ? 'recon' : 'active'
}
