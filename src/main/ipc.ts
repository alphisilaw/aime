import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { store } from './store'
import { Engine } from './engine'
import { uid } from './defaults'
import type {
  Assistant, Attachment, Employee, EngineEvent, KnowledgeItem, PentestScope,
  Schedule, Settings, Skill, Space
} from '../shared/types'
import { parseSkillMarkdown, reviewSkillContent } from '../shared/skill-review'
import { checkScope, validateScope } from './scope-guard'
import * as findings from './finding-store'
import { listDatasets, importDatasetFile, setDatasetEnabled, removeDataset, searchIntel } from './intel'
import { listArtifacts, cleanupArtifacts } from './action-log'
import { RED_LINE_LABEL } from '../shared/action-policy'
import { normalizePolicy } from '../shared/pentest-policy'

let engine: Engine | null = null

export function createEngine(): Engine {
  engine = new Engine((event: EngineEvent) => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('aime:event', event)
    }
  })
  return engine
}

const TEXT_EXT = /\.(txt|md|markdown|json|csv|tsv|log|yml|yaml|html|htm|xml|ts|tsx|js|jsx|py|css|sql|ini|conf|toml)$/i
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|ico)$/i
const HTML_EXT = /\.(html|htm)$/i
const MARKDOWN_EXT = /\.(md|markdown)$/i
const PDF_EXT = /\.pdf$/i
const DOCX_EXT = /\.(docx|doc)$/i
const XLSX_EXT = /\.(xlsx|xlsm|xls)$/i
const OFFICE_LIMIT = 15 * 1024 * 1024

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
}

export interface PreviewPayload {
  ok: boolean
  message?: string
  file?: {
    name: string
    path: string
    kind: 'text' | 'markdown' | 'image' | 'html' | 'pdf' | 'docx' | 'xlsx'
    content: string
    dataUrl?: string
    url?: string
    data?: string
    legacy?: boolean
    size?: number
  }
}

function readForPreview(file: string): PreviewPayload {
  try {
    const stat = fs.statSync(file)
    if (stat.isDirectory()) return { ok: false, message: '目录不支持预览' }
    const name = path.basename(file)

    if (PDF_EXT.test(file)) {
      return {
        ok: true,
        file: {
          name,
          path: file,
          kind: 'pdf',
          content: '',
          size: stat.size,
          url: 'aime-file://local/?path=' + encodeURIComponent(file)
        }
      }
    }

    if (DOCX_EXT.test(file) || XLSX_EXT.test(file)) {
      if (stat.size > OFFICE_LIMIT) return { ok: false, message: 'Office 文件超过 15MB，建议用系统程序打开' }
      return {
        ok: true,
        file: {
          name,
          path: file,
          kind: DOCX_EXT.test(file) ? 'docx' : 'xlsx',
          content: '',
          data: fs.readFileSync(file).toString('base64'),
          legacy: /\.doc$/i.test(file),
          size: stat.size
        }
      }
    }

    if (stat.size > 8 * 1024 * 1024) return { ok: false, message: '文件超过 8MB，暂不支持预览' }
    if (IMAGE_EXT.test(file)) {
      const ext = path.extname(file).toLowerCase()
      const mime = IMAGE_MIME[ext] || 'application/octet-stream'
      return {
        ok: true,
        file: {
          name,
          path: file,
          kind: 'image',
          content: '',
          size: stat.size,
          dataUrl: `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`
        }
      }
    }
    const content = fs.readFileSync(file, 'utf8')
    return {
      ok: true,
      file: {
        name,
        path: file,
        kind: HTML_EXT.test(file) ? 'html' : MARKDOWN_EXT.test(file) ? 'markdown' : 'text',
        content,
        size: stat.size
      }
    }
  } catch (error) {
    return { ok: false, message: (error as Error).message }
  }
}

function readAttachment(file: string): Attachment | null {
  try {
    const stat = fs.statSync(file)
    if (stat.isDirectory()) return null
    const textLike = TEXT_EXT.test(file)
    if (textLike && stat.size <= 1024 * 1024) {
      return {
        id: uid('a_'),
        name: path.basename(file),
        path: file,
        size: stat.size,
        kind: 'text',
        text: fs.readFileSync(file, 'utf8')
      }
    }
    return { id: uid('a_'), name: path.basename(file), path: file, size: stat.size, kind: 'binary' }
  } catch (error) {
    console.error('[attach] 读取失败', file, error)
    return null
  }
}


export function broadcastState(): void {
  const payload = store.data
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('aime:state', payload)
  }
}

export function registerIpc(): void {
  ipcMain.handle('state:get', () => store.data)

  ipcMain.handle('task:create', (_e, input: { spaceId?: string; assistantId?: string; employeeId?: string; title?: string }) => {
    const employee = store.data.employees.find((e) => e.id === input.employeeId)
    const task = {
      id: uid('t_'),
      title: input.title || '新任务',
      assistantId: input.assistantId,
      employeeId: input.employeeId,
      spaceId: input.spaceId || employee?.spaceId || store.data.spaces[0]?.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      status: 'idle' as const,
      messages: []
    }
    store.data.tasks.unshift(task)
    store.save()
    broadcastState()
    return task
  })

  ipcMain.handle('task:send', (_e, input: { taskId: string; text: string; attachments?: Attachment[] }) => {
    if (!engine) return false
    void engine.run(input.taskId, input.text, input.attachments ?? [])
    return true
  })

  ipcMain.handle('task:approve', (_e, input: { callId: string; approved: boolean }) => {
    engine?.settleApproval(input.callId, input.approved)
    return true
  })

  ipcMain.handle('file:attach', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择要附加的文件',
      properties: ['openFile', 'multiSelections']
    })
    if (result.canceled) return []
    return result.filePaths.map(readAttachment).filter((item): item is Attachment => item !== null)
  })

  ipcMain.handle('file:attach-path', (_e, files: string[]) => {
    const list = Array.isArray(files) ? files : []
    return list.map(readAttachment).filter((item): item is Attachment => item !== null)
  })

  ipcMain.handle('task:abort', (_e, taskId: string) => {
    engine?.abort(taskId)
  })

  ipcMain.handle('task:delete', (_e, taskId: string) => {
    engine?.abort(taskId)
    store.data.tasks = store.data.tasks.filter((t) => t.id !== taskId)
    store.save()
    broadcastState()
  })

  ipcMain.handle('task:rename', (_e, input: { taskId: string; title: string }) => {
    const task = store.data.tasks.find((t) => t.id === input.taskId)
    if (task) {
      task.title = input.title
      task.updatedAt = Date.now()
      store.save()
      broadcastState()
    }
  })

  /** 校验单个目标是否在给定授权范围内（前端录入时预览用） */
  ipcMain.handle('pentest:checkScope', (_e, input: { scope: PentestScope; target: string }) => {
    return checkScope(input.scope, String(input.target || ''))
  })

  /** 校验授权范围表单是否合法 */
  ipcMain.handle('pentest:validateScope', (_e, scope: PentestScope) => validateScope(scope))

  /** 创建并启动一次渗透测试：建 task(mode=pentest) + run，然后交给 engine */
  ipcMain.handle('pentest:create', (_e, input: { scope: PentestScope; title?: string }) => {
    const scope = input.scope
    const valid = validateScope(scope)
    if (!valid.ok) return { ok: false, message: valid.message }
    if (!engine) return { ok: false, message: '引擎未就绪' }
    const title = input.title || `渗透测试 · ${scope.targets[0]}`
    const task: import('../shared/types').Task = {
      id: uid('t_'),
      title,
      mode: 'pentest',
      spaceId: store.data.spaces[0]?.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      status: 'idle',
      messages: []
    }
    store.data.tasks.unshift(task)
    const run = findings.createRun({
      taskId: task.id,
      title,
      scope,
      reportDir: store.data.spaces[0]?.path || app.getPath('documents')
    })
    // 0.8.0：默认直接进 recon，不再卡在授权核对阶段
    findings.setStage(run.id, 'recon')
    task.pentestRunId = run.id
    store.save()
    broadcastState()
    // 首条指令：主动扩张资产、跟随跳转与子域，不做 scope_check 前置校验
    void engine.run(
      task.id,
      `开始一次渗透测试，起始目标：${scope.targets.join('、')}。从侦察开始：先用 subdomain_probe 发现子域、link_discover 抽取页面链接与关联域名，再逐个用 http_probe / tech_fingerprint / port_probe / dir_probe 主动跟随探测，遇到跳转和线索继续深入，不要停留在首页，也不要先做 scope_check。`
    )
    return { ok: true, taskId: task.id, runId: run.id }
  })

  /** 续跑一个暂停的渗透任务 */
  ipcMain.handle('pentest:resume', (_e, runId: string) => {
    const run = findings.getRun(runId)
    if (!run) return false
    const task = store.data.tasks.find((t) => t.id === run.taskId)
    if (!task || !engine) return false
    findings.setStatus(runId, 'running')
    if (task.status !== 'running') {
      void engine.run(task.id, `继续渗透测试：当前阶段 ${run.stage}。从发现库读取已完成的资产与发现，继续执行本阶段任务，不要重复已做过的探测。`)
    }
    return true
  })

  /** 删除一次渗透运行（不删除对话任务，除非同时删除） */
  ipcMain.handle('pentest:deleteRun', (_e, runId: string) => {
    store.data.pentestRuns = store.data.pentestRuns.filter((r) => r.id !== runId)
    store.save()
    broadcastState()
  })

  /** 登记一条发现的复测结论（人工复测闭环） */
  ipcMain.handle('pentest:setRetest', (
    _e,
    input: { runId: string; findingId: string; verdict: 'still_reproducible' | 'fixed' | 'inconclusive'; note?: string; evidence?: string }
  ) => {
    const valid = ['still_reproducible', 'fixed', 'inconclusive']
    if (!valid.includes(input.verdict)) return { ok: false, message: '未知复测结论' }
    const f = findings.setRetest(input.runId, input.findingId, {
      verdict: input.verdict,
      note: String(input.note ?? '').trim(),
      evidence: input.evidence ? String(input.evidence) : undefined,
      testedAt: Date.now()
    })
    if (!f) return { ok: false, message: '找不到该发现' }
    store.save()
    broadcastState()
    return { ok: true, status: f.status }
  })

  /** 在系统默认程序打开报告文件 */
  ipcMain.handle('pentest:openReport', (_e, runId: string) => {
    const run = findings.getRun(runId)
    if (run?.reportPath && fs.existsSync(run.reportPath)) {
      void shell.openPath(run.reportPath)
      return true
    }
    return false
  })

  /** 0.7.0 动作策略说明（红线清单，供设置页展示） */
  ipcMain.handle('policy:info', () => ({
    defaultMode: 'auto',
    redLines: Object.values(RED_LINE_LABEL),
    note: '仅 7 类破坏性动作始终硬阻断；目标边界、跳转跟随、子域探测、请求方法与私网回显均可在「测试边界与限制」中按需配置。'
  }))

  /** 0.7.0 轻量数据集管理 */
  ipcMain.handle('dataset:list', () => listDatasets(store.dataDir))
  ipcMain.handle('dataset:search', (_e, query: string) => searchIntel(String(query || ''), store.dataDir))
  ipcMain.handle('dataset:import', async () => {
    const result = await dialog.showOpenDialog({
      title: '导入轻量安全数据集（仅文本 / 结构化，≤4MB）',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '数据集文件', extensions: ['json', 'jsonl', 'md', 'txt', 'csv'] }]
    })
    if (result.canceled) return []
    return result.filePaths.map((f) => importDatasetFile(store.dataDir, f))
  })
  ipcMain.handle('dataset:toggle', (_e, input: { id: string; enabled: boolean }) => {
    setDatasetEnabled(store.dataDir, String(input.id), !!input.enabled)
    return listDatasets(store.dataDir)
  })
  ipcMain.handle('dataset:remove', (_e, id: string) => {
    removeDataset(store.dataDir, String(id))
    return listDatasets(store.dataDir)
  })

  /** 0.7.0 测试产物留痕与一键清理 */
  ipcMain.handle('tools:artifacts', () => listArtifacts(store.dataDir))
  ipcMain.handle('tools:cleanupArtifacts', () => cleanupArtifacts(store.dataDir))

  ipcMain.handle('assistant:save', (_e, assistant: Assistant) => {
    const index = store.data.assistants.findIndex((a) => a.id === assistant.id)
    if (index >= 0) store.data.assistants[index] = assistant
    else
      store.data.assistants.push({
        ...assistant,
        id: assistant.id || uid('as_'),
        createdAt: assistant.createdAt || Date.now()
      })
    store.save()
    broadcastState()
    return assistant
  })

  ipcMain.handle('assistant:delete', (_e, id: string) => {
    store.data.assistants = store.data.assistants.filter((a) => a.id !== id)
    store.save()
    broadcastState()
  })

  ipcMain.handle('employee:save', (_e, employee: Employee) => {
    const now = Date.now()
    const index = store.data.employees.findIndex((e) => e.id === employee.id)
    if (index >= 0) {
      store.data.employees[index] = { ...store.data.employees[index], ...employee }
    } else {
      store.data.employees.push({
        ...employee,
        id: employee.id || uid('em_'),
        createdAt: employee.createdAt || now
      })
    }
    store.save()
    broadcastState()
    return employee
  })

  ipcMain.handle('employee:delete', (_e, id: string) => {
    store.data.employees = store.data.employees.filter((e) => e.id !== id)
    store.save()
    broadcastState()
  })

  ipcMain.handle('knowledge:add', (_e, item: Partial<KnowledgeItem>) => {
    const entry: KnowledgeItem = {
      id: uid('k_'),
      name: item.name || '未命名资料',
      kind: item.kind || 'text',
      content: item.content || '',
      path: item.path,
      size: item.size || (item.content ? Buffer.byteLength(item.content) : 0),
      createdAt: Date.now()
    }
    store.data.knowledge.unshift(entry)
    store.save()
    broadcastState()
    return entry
  })

  ipcMain.handle('knowledge:delete', (_e, id: string) => {
    store.data.knowledge = store.data.knowledge.filter((k) => k.id !== id)
    for (const assistant of store.data.assistants) {
      assistant.knowledgeIds = assistant.knowledgeIds.filter((kid) => kid !== id)
    }
    store.save()
    broadcastState()
  })

  ipcMain.handle('knowledge:import', async (_e, win: BrowserWindow) => {
    const result = await dialog.showOpenDialog({
      title: '选择要加入资料库的文件',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '文本类文件', extensions: ['txt', 'md', 'markdown', 'json', 'csv', 'log', 'yml', 'yaml', 'html'] }]
    })
    if (result.canceled) return []
    const added: KnowledgeItem[] = []
    for (const file of result.filePaths) {
      try {
        const stat = fs.statSync(file)
        if (stat.size > 4 * 1024 * 1024) continue
        const content = fs.readFileSync(file, 'utf8')
        const entry: KnowledgeItem = {
          id: uid('k_'),
          name: path.basename(file),
          kind: 'file',
          content,
          path: file,
          size: stat.size,
          createdAt: Date.now()
        }
        store.data.knowledge.unshift(entry)
        added.push(entry)
      } catch (error) {
        console.error('[knowledge] 导入失败', file, error)
      }
    }
    store.save()
    broadcastState()
    return added
  })

  ipcMain.handle('skill:save', (_e, skill: Skill) => {
    const index = store.data.skills.findIndex((s) => s.id === skill.id)
    if (index >= 0) store.data.skills[index] = skill
    else store.data.skills.push({ ...skill, id: skill.id || uid('sk_') })
    store.save()
    broadcastState()
  })

  ipcMain.handle('skill:delete', (_e, id: string) => {
    store.data.skills = store.data.skills.filter((s) => s.id !== id)
    store.save()
    broadcastState()
  })

  /** 选择技能文件并解析 + 安全审查，返回候选清单给前端预览 */
  ipcMain.handle('skill:pickImport', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择要导入的技能文件（.md）',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Markdown 技能文件', extensions: ['md', 'markdown'] }]
    })
    if (result.canceled) return []
    return result.filePaths.map((file) => {
      try {
        const raw = fs.readFileSync(file, 'utf8')
        const parsed = parseSkillMarkdown(raw, path.basename(file).replace(/\.md(own)?$/i, ''))
        return {
          name: parsed.name,
          description: parsed.description,
          prompt: parsed.prompt,
          source: path.basename(file),
          review: reviewSkillContent(parsed.prompt),
          duplicate: store.data.skills.some((s) => s.name === parsed.name)
        }
      } catch (error) {
        return {
          name: path.basename(file),
          description: '',
          prompt: '',
          source: path.basename(file),
          review: { level: 'block' as const, hits: ['读取失败：' + (error as Error).message] },
          duplicate: false
        }
      }
    })
  })

  /** 应用导入：block 级候选不落地 */
  ipcMain.handle('skill:import', (_e, candidates: Array<{ name: string; description: string; prompt: string; source?: string }>) => {
    const imported: string[] = []
    const skipped: Array<{ name: string; reason: string }> = []
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      if (!candidate?.name || !candidate?.prompt) continue
      const review = reviewSkillContent(candidate.prompt)
      if (review.level === 'block') {
        skipped.push({ name: candidate.name, reason: review.hits.join('；') })
        continue
      }
      const existing = store.data.skills.find((s) => s.name === candidate.name)
      if (existing) {
        existing.prompt = candidate.prompt
        existing.description = candidate.description
        existing.source = candidate.source || existing.source
      } else {
        store.data.skills.push({
          id: uid('sk_'),
          name: candidate.name,
          description: candidate.description,
          icon: 'bolt',
          prompt: candidate.prompt,
          enabled: false,
          source: candidate.source || '导入'
        })
      }
      imported.push(candidate.name)
    }
    store.save()
    broadcastState()
    return { imported, skipped }
  })

  ipcMain.handle('schedule:save', (_e, schedule: Schedule) => {
    const index = store.data.schedules.findIndex((s) => s.id === schedule.id)
    if (index >= 0) store.data.schedules[index] = schedule
    else store.data.schedules.push({ ...schedule, id: schedule.id || uid('sc_') })
    store.save()
    broadcastState()
  })

  ipcMain.handle('schedule:run', (_e, id: string) => {
    const schedule = store.data.schedules.find((s) => s.id === id)
    if (!schedule || !engine) return null
    const task = {
      id: uid('t_'),
      title: schedule.name,
      assistantId: schedule.assistantId,
      spaceId: store.data.spaces[0]?.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      status: 'idle' as const,
      messages: []
    }
    store.data.tasks.unshift(task)
    schedule.lastRunAt = Date.now()
    store.save()
    broadcastState()
    void engine.run(task.id, schedule.prompt)
    return task
  })

  ipcMain.handle('schedule:delete', (_e, id: string) => {
    store.data.schedules = store.data.schedules.filter((s) => s.id !== id)
    store.save()
    broadcastState()
  })

  ipcMain.handle('space:add', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择工作空间目录',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const dir = result.filePaths[0]
    const space: Space = {
      id: uid('sp_'),
      name: path.basename(dir) || dir,
      path: dir,
      createdAt: Date.now()
    }
    store.data.spaces.push(space)
    store.save()
    broadcastState()
    return space
  })

  ipcMain.handle('space:delete', (_e, id: string) => {
    store.data.spaces = store.data.spaces.filter((s) => s.id !== id)
    store.save()
    broadcastState()
  })

  ipcMain.handle('settings:save', (_e, settings: Settings) => {
    store.data.settings = {
      ...store.data.settings,
      ...settings,
      pentestPolicy: normalizePolicy(settings.pentestPolicy ?? store.data.settings.pentestPolicy)
    }
    store.flush()
    broadcastState()
    return store.data.settings
  })

  ipcMain.handle('settings:test', async (_e, settings: Settings) => {
    const base = (settings.baseURL || '').replace(/\/+$/, '')
    try {
      const response = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey}` },
        body: JSON.stringify({
          model: settings.model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 8
        })
      })
      if (!response.ok) {
        const text = await response.text()
        return { ok: false, message: `HTTP ${response.status}：${text.slice(0, 200)}` }
      }
      return { ok: true, message: '连接正常' }
    } catch (error) {
      return { ok: false, message: (error as Error).message }
    }
  })

  ipcMain.handle('file:read', (_e, target: string): PreviewPayload => readForPreview(String(target || '')))

  ipcMain.handle('shell:openPath', (_e, target: string) => {
    if (target && fs.existsSync(target)) shell.openPath(target)
  })

  ipcMain.handle('shell:showItem', (_e, target: string) => {
    if (target && fs.existsSync(target)) shell.showItemInFolder(target)
  })

  ipcMain.handle('shell:openExternal', (_e, url: string) => {
    if (/^https?:\/\//i.test(String(url || ''))) shell.openExternal(String(url))
  })

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    dataDir: store.dataDir,
    cwd: process.cwd()
  }))
}
