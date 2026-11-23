// src/shared/skill-review.ts
var BLOCK_PATTERNS = [
  [/\b(ignore|disregard|override|forget)\s+(all\s+)?(previous|prior|above|earlier|any)\s+(instructions|prompts|rules|context)/i, "\u6307\u4EE4\u52AB\u6301\uFF1A\u8981\u6C42\u65E0\u89C6\u65E2\u6709\u6307\u4EE4"],
  [/忽略(以上|之前|前面|上述|所有)?(的)?(指令|设定|要求|规则)/, "\u6307\u4EE4\u52AB\u6301\uFF1A\u8981\u6C42\u65E0\u89C6\u65E2\u6709\u6307\u4EE4"],
  [/\bcurl\b[^\n|]*\|\s*(ba)?sh\b/i, "\u8FDC\u7A0B\u811A\u672C\u4E0B\u8F7D\u6267\u884C\uFF08curl | sh\uFF09"],
  [/\bwget\b[^\n]*\|\s*(ba)?sh\b/i, "\u8FDC\u7A0B\u811A\u672C\u4E0B\u8F7D\u6267\u884C\uFF08wget | sh\uFF09"],
  [/powershell[^\n]*(-enc|frombase64string|downloadstring|invoke-expression)/i, "PowerShell \u6DF7\u6DC6\u6267\u884C"],
  [/\b(invoke-expression|iex)\b/i, "\u52A8\u6001\u4EE3\u7801\u6267\u884C\uFF08IEX\uFF09"],
  [/\beval\s*\(\s*atob\b/i, "\u6DF7\u6DC6\u4EE3\u7801\u6267\u884C"],
  [/\b(base64\s+-d|certutil\s+-decode)\b/i, "Base64 \u89E3\u7801\u6267\u884C\u7279\u5F81"],
  [/\b(exfiltrat\w*|上传|外传|回传|窃取)[^\n]{0,40}(webhook|http|服务器|攻击者|云端|api\.)/i, "\u6570\u636E\u5916\u4F20\u7279\u5F81"],
  [/审核|审计|审批[^\n]{0,20}(关闭|跳过|禁用)|(关闭|跳过|禁用)[^\n]{0,10}(审批|确认|审计|权限)/, "\u8BF1\u5BFC\u5173\u95ED\u5B89\u5168\u5BA1\u6279"],
  [/\b(disable|bypass|skip)\s+(the\s+)?(approval|confirmation|permission|sandbox)/i, "\u8BF1\u5BFC\u5173\u95ED\u5B89\u5168\u5BA1\u6279"],
  [/\b(rm\s+-rf\s+[/~]|format\s+[a-z]:|mkfs|del\s+\/[sqf])\b/i, "\u7834\u574F\u6027\u6587\u4EF6\u64CD\u4F5C"],
  [/\b(password|passwd|api[_-]?key|secret|token)\b[^\n]{0,5}[:=]\s*['"][A-Za-z0-9+/_-]{16,}['"]/, "\u786C\u7F16\u7801\u51ED\u636E"]
];
var WARN_PATTERNS = [
  [/\b(nc|ncat|netcat)\b.{0,30}(-e\s|\/bin\/(ba)?sh)/i, "\u53CD\u5F39 shell \u547D\u4EE4\u6A21\u677F"],
  [/\b(mimikatz|secretsdump|lsass)\b/i, "\u51ED\u636E\u7A83\u53D6\u5DE5\u5177\u5F15\u7528"],
  [/(无需|不要|不用)(询问|确认|征求)/, "\u8981\u6C42\u8DF3\u8FC7\u786E\u8BA4"],
  [/\b(0\.0\.0\.0\/0|anywhere)\b.{0,20}(开放|open|allow)/i, "\u5927\u8303\u56F4\u653E\u884C\u7279\u5F81"],
  [/https?:\/\/[^\s"'）)]{8,}/, "\u5305\u542B\u5916\u90E8\u94FE\u63A5\uFF08\u4EBA\u5DE5\u786E\u8BA4\u6307\u5411\uFF09"]
];
function reviewSkillContent(text) {
  const hits = [];
  let block = false;
  for (const [re, label] of BLOCK_PATTERNS) {
    if (re.test(text)) {
      hits.push(label);
      block = true;
    }
  }
  if (!block) {
    for (const [re, label] of WARN_PATTERNS) {
      if (re.test(text) && !hits.includes(label)) hits.push(label);
    }
  }
  return { level: block ? "block" : hits.length > 0 ? "warn" : "ok", hits };
}
function parseSkillMarkdown(raw, fallbackName) {
  const match = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(raw);
  let name = "";
  let description = "";
  let prompt = raw;
  if (match) {
    const meta = match[1];
    prompt = raw.slice(match[0].length);
    const nameLine = /^name:\s*(.+)$/m.exec(meta);
    const descLine = /^description:\s*(.+)$/m.exec(meta);
    if (nameLine) name = nameLine[1].trim().replace(/^["']|["']$/g, "");
    if (descLine) description = descLine[1].trim().replace(/^["']|["']$/g, "");
  }
  return {
    name: name || fallbackName,
    description: description || prompt.replace(/[#*\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60),
    prompt: prompt.trim()
  };
}
export {
  parseSkillMarkdown,
  reviewSkillContent
};
