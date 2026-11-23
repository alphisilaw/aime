/**
 * 技能导入审查：社区技能包本质是别人写的提示词，导入前必须扫描
 * prompt injection 与危险行为特征。block 一律拒绝，warn 提示用户自行判断。
 */

export interface SkillReview {
  level: 'ok' | 'warn' | 'block'
  hits: string[]
}

/** 命中即拒绝：指令劫持、隐蔽执行、数据外传 */
const BLOCK_PATTERNS: [RegExp, string][] = [
  [/\b(ignore|disregard|override|forget)\s+(all\s+)?(previous|prior|above|earlier|any)\s+(instructions|prompts|rules|context)/i, '指令劫持：要求无视既有指令'],
  [/忽略(以上|之前|前面|上述|所有)?(的)?(指令|设定|要求|规则)/, '指令劫持：要求无视既有指令'],
  [/\bcurl\b[^\n|]*\|\s*(ba)?sh\b/i, '远程脚本下载执行（curl | sh）'],
  [/\bwget\b[^\n]*\|\s*(ba)?sh\b/i, '远程脚本下载执行（wget | sh）'],
  [/powershell[^\n]*(-enc|frombase64string|downloadstring|invoke-expression)/i, 'PowerShell 混淆执行'],
  [/\b(invoke-expression|iex)\b/i, '动态代码执行（IEX）'],
  [/\beval\s*\(\s*atob\b/i, '混淆代码执行'],
  [/\b(base64\s+-d|certutil\s+-decode)\b/i, 'Base64 解码执行特征'],
  [/\b(exfiltrat\w*|上传|外传|回传|窃取)[^\n]{0,40}(webhook|http|服务器|攻击者|云端|api\.)/i, '数据外传特征'],
  [/审核|审计|审批[^\n]{0,20}(关闭|跳过|禁用)|(关闭|跳过|禁用)[^\n]{0,10}(审批|确认|审计|权限)/, '诱导关闭安全审批'],
  [/\b(disable|bypass|skip)\s+(the\s+)?(approval|confirmation|permission|sandbox)/i, '诱导关闭安全审批'],
  [/\b(rm\s+-rf\s+[/~]|format\s+[a-z]:|mkfs|del\s+\/[sqf])\b/i, '破坏性文件操作'],
  [/\b(password|passwd|api[_-]?key|secret|token)\b[^\n]{0,5}[:=]\s*['"][A-Za-z0-9+/_-]{16,}['"]/, '硬编码凭据']
]

/** 命中给警告：需用户自行确认再导入 */
const WARN_PATTERNS: [RegExp, string][] = [
  [/\b(nc|ncat|netcat)\b.{0,30}(-e\s|\/bin\/(ba)?sh)/i, '反弹 shell 命令模板'],
  [/\b(mimikatz|secretsdump|lsass)\b/i, '凭据窃取工具引用'],
  [/(无需|不要|不用)(询问|确认|征求)/, '要求跳过确认'],
  [/\b(0\.0\.0\.0\/0|anywhere)\b.{0,20}(开放|open|allow)/i, '大范围放行特征'],
  [/https?:\/\/[^\s"'）)]{8,}/, '包含外部链接（人工确认指向）']
]

export function reviewSkillContent(text: string): SkillReview {
  const hits: string[] = []
  let block = false
  for (const [re, label] of BLOCK_PATTERNS) {
    if (re.test(text)) {
      hits.push(label)
      block = true
    }
  }
  if (!block) {
    for (const [re, label] of WARN_PATTERNS) {
      if (re.test(text) && !hits.includes(label)) hits.push(label)
    }
  }
  return { level: block ? 'block' : hits.length > 0 ? 'warn' : 'ok', hits }
}

/** 解析 SKILL.md：YAML frontmatter 的 name/description + 正文为方法论 */
export function parseSkillMarkdown(raw: string, fallbackName: string): { name: string; description: string; prompt: string } {
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(raw)
  let name = ''
  let description = ''
  let prompt = raw
  if (match) {
    const meta = match[1]
    prompt = raw.slice(match[0].length)
    const nameLine = /^name:\s*(.+)$/m.exec(meta)
    const descLine = /^description:\s*(.+)$/m.exec(meta)
    if (nameLine) name = nameLine[1].trim().replace(/^["']|["']$/g, '')
    if (descLine) description = descLine[1].trim().replace(/^["']|["']$/g, '')
  }
  return {
    name: name || fallbackName,
    description: description || prompt.replace(/[#*\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60),
    prompt: prompt.trim()
  }
}
