import fs from 'node:fs'
import path from 'node:path'

/**
 * 本地源码静态审计（只读）：当目标无公开 CVE 命中时，为「假设 → 无害 PoC → 验证」提供起点。
 * 输出危险 sink 与配置缺口候选，不直接断言漏洞存在，需模型结合上下文形成假设并验证。
 */

interface SinkRule {
  name: string
  category: string
  pattern: RegExp
  note: string
}

const SINK_RULES: SinkRule[] = [
  { name: 'SQL 字符串拼接', category: 'sqli', pattern: /\b(SELECT|INSERT|UPDATE|DELETE)\b[^\n]{0,160}(\+\s*\w+|\$\{|\$\{|format\s*\()/i, note: '检查参数是否未参数化' },
  { name: '动态命令执行', category: 'cmdi', pattern: /\b(exec|system|popen|child_process\.exec|Runtime\.getRuntime\(\)\.exec|shell_exec|passthru)\s*\(/, note: '检查是否拼接外部输入' },
  { name: '动态代码执行', category: 'rce', pattern: /\b(eval|new\s+Function|Object\.constructor|assert)\s*\(|\bunserialize\s*\(|\bObjectInputStream\b|\bpickle\.loads\b|\byaml\.load\b\(/, note: '检查反序列化或表达式入口' },
  { name: '模板注入面', category: 'ssti', pattern: /\b(render_template_string|template\.render|freemarker|thymeleaf|velocity)\b/i, note: '检查模板是否由用户输入构造' },
  { name: '路径拼接读取', category: 'lfi', pattern: /\b(readFileSync|fs\.readFile|open\s*\(|FileInputStream|Path\.resolves?)\s*\([^)\n]{0,80}(\+|\$\{)/, note: '检查路径穿越与白名单校验' },
  { name: 'HTTP 请求转发', category: 'ssrf', pattern: /\b(fetch|axios|requests\.(get|post)|HttpClient|URL\(|urllib)\s*\(\s*[^)\n]{0,80}(req\.|request\.|params\.|body\.)/i, note: '检查目标 URL 白名单与内网隔离' },
  { name: '鉴权缺口特征', category: 'authz', pattern: /\b(skip|excludePathPatterns|permitAll|anonymous|whitelist|noAuth)\b[^\n]{0,80}(\/admin|\/api|\/internal|\*\*)/i, note: '检查是否误放行敏感路由' },
  { name: '弱加密 / 硬编码凭据', category: 'crypto', pattern: /\b(md5|sha1|DES|RC4|ECB)\b|(password|secret|api[_-]?key)\s*[:=]\s*['"][^'"]{6,}[ '"]/, note: '检查凭据管理与算法强度' }
]

const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'out', 'release', 'build', '__pycache__', '.venv', 'vendor', 'target'])
const EXT = /\.(ts|tsx|js|jsx|mjs|cjs|py|java|php|go|rb|cs|asp|aspx|jsp|conf|yml|yaml|properties|env|sql)$/i
const MAX_FILES = 300
const MAX_SIZE = 512 * 1024

export interface AuditHit {
  file: string
  line: number
  category: string
  rule: string
  snippet: string
  note: string
}

export function auditSource(rootDir: string): { filesScanned: number; hits: AuditHit[]; truncated: boolean } {
  const abs = path.resolve(String(rootDir || ''))
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    return { filesScanned: 0, hits: [], truncated: false }
  }
  const hits: AuditHit[] = []
  let filesScanned = 0
  let truncated = false

  const visit = (dir: string, depth: number): void => {
    if (truncated || depth > 8 || filesScanned >= MAX_FILES) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (truncated) return
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (!SKIP_DIR.has(e.name) && !e.name.startsWith('.')) visit(full, depth + 1)
        continue
      }
      if (!EXT.test(e.name)) continue
      try {
        const stat = fs.statSync(full)
        if (stat.size > MAX_SIZE) continue
        const lines = fs.readFileSync(full, 'utf8').split('\n')
        filesScanned++
        if (filesScanned >= MAX_FILES) truncated = true
        for (let i = 0; i < lines.length && hits.length < 120; i++) {
          const line = lines[i]
          if (line.trim().startsWith('//') || line.trim().startsWith('*')) continue
          for (const rule of SINK_RULES) {
            if (rule.pattern.test(line)) {
              hits.push({
                file: full, line: i + 1, category: rule.category, rule: rule.name,
                snippet: line.trim().slice(0, 220), note: rule.note
              })
              break
            }
          }
        }
      } catch {
        /* 跳过不可读文件 */
      }
    }
  }
  visit(abs, 0)
  return { filesScanned, hits: hits.slice(0, 80), truncated }
}

export function auditDigest(result: { filesScanned: number; hits: AuditHit[]; truncated: boolean }): string {
  const byCat = new Map<string, number>()
  for (const h of result.hits) byCat.set(h.category, (byCat.get(h.category) || 0) + 1)
  const lines = [
    `源码静态审计：扫描 ${result.filesScanned} 个文件${result.truncated ? '（达到文件上限，已截断）' : ''}，定位 ${result.hits.length} 处 sink 候选。`,
    '分类：' + (byCat.size ? [...byCat].map(([k, v]) => `${k} ${v}`).join('、') : '无'),
    '',
    '候选清单（需结合调用链判断是否为真实漏洞，再构造无害 PoC 验证）：'
  ]
  for (const h of result.hits.slice(0, 40)) {
    lines.push(`- [${h.category}] ${h.file}:${h.line} ${h.rule}｜${h.note}\n    ${h.snippet}`)
  }
  return lines.join('\n')
}
