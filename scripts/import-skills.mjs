#!/usr/bin/env node
/**
 * Aime 安全技能批量导入器
 * 用法：
 *   node scripts/import-skills.mjs <本地目录|GitHub 仓库 URL> [--dry]
 * 示例：
 *   node scripts/import-skills.mjs D:/skills/pentest-pack
 *   node scripts/import-skills.mjs https://github.com/xxx/some-skills
 * 规则：
 *   - 递归收集 *.md / SKILL.md，解析 frontmatter（name/description）+ 正文
 *   - 每个技能过注入审查：block 直接拒绝，warn 打印警告后导入
 *   - 同名技能更新内容，不重复新建
 *   - 直接写 %APPDATA%/aime/aime-data.json，必须先退出 Aime 再运行
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { reviewSkillContent, parseSkillMarkdown } from './.skill-review.mjs'

const arg = process.argv[2]
const dry = process.argv.includes('--dry')
if (!arg) {
  console.error('用法: node scripts/import-skills.mjs <本地目录|GitHub 仓库 URL> [--dry]')
  process.exit(1)
}

let root = arg
if (/^https?:\/\/github\.com\//.test(arg)) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aime-skills-'))
  console.log('克隆仓库…')
  execFileSync('git', ['clone', '--depth', '1', arg, tmp], { stdio: 'inherit' })
  root = tmp
}
if (!fs.existsSync(root)) {
  console.error('路径不存在：' + root)
  process.exit(1)
}

const files = []
const walk = (dir, depth) => {
  if (depth > 5) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, depth + 1)
    else if (/\.(md|markdown)$/i.test(entry.name)) files.push(full)
  }
}
walk(root, 0)

const dataFile = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'aime', 'aime-data.json')
const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'))
let imported = 0
let blocked = 0
let warned = 0

for (const file of files) {
  const raw = fs.readFileSync(file, 'utf8')
  if (raw.length > 200 * 1024) continue
  const base = path.basename(file).replace(/\.md(own)?$/i, '')
  const parsed = parseSkillMarkdown(raw, base === 'SKILL' ? path.basename(path.dirname(file)) : base)
  if (!parsed.prompt || parsed.prompt.length < 100) continue
  const review = reviewSkillContent(parsed.prompt)
  if (review.level === 'block') {
    blocked += 1
    console.log(`✘ 拦截 ${parsed.name}（${file}）：${review.hits.join('；')}`)
    continue
  }
  if (review.level === 'warn') {
    warned += 1
    console.log(`⚠ 警告 ${parsed.name}：${review.hits.join('；')}（仍将导入）`)
  }
  const existing = data.skills.find((s) => s.name === parsed.name)
  if (existing) {
    if (!dry) {
      existing.prompt = parsed.prompt
      existing.description = parsed.description
      existing.source = path.basename(root)
    }
    console.log(`↻ 更新 ${parsed.name}`)
  } else {
    if (!dry) {
      data.skills.push({
        id: 'sk_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4),
        name: parsed.name,
        description: parsed.description,
        icon: 'bolt',
        prompt: parsed.prompt,
        enabled: false,
        source: path.basename(root)
      })
    }
    console.log(`✓ 新增 ${parsed.name}`)
  }
  imported += 1
}

if (dry) {
  console.log(`\n[dry] 待导入 ${imported}，拦截 ${blocked}，警告 ${warned}。去掉 --dry 正式写入。`)
} else {
  const tmp = dataFile + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1), 'utf8')
  fs.renameSync(tmp, dataFile)
  console.log(`\n完成：导入 ${imported}，拦截 ${blocked}，警告 ${warned}。已写入 ${dataFile}`)
}
