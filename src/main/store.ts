import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { defaultData } from './defaults'
import type { AppData } from '../shared/types'

class Store {
  private file = ''
  private timer: NodeJS.Timeout | null = null
  data!: AppData

  init(): void {
    const dir = app.getPath('userData')
    fs.mkdirSync(dir, { recursive: true })
    this.file = path.join(dir, 'aime-data.json')
    this.data = this.load()
    this.flush()
  }

  private load(): AppData {
    const base = defaultData(app.getPath('documents'))
    try {
      if (!fs.existsSync(this.file)) return base
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<AppData>
      const skills = parsed.skills ?? base.skills
      // 新版本新增的内置技能补进来（老用户升级也能拿到安全技能包）
      for (const builtin of base.skills) {
        if (!skills.some((s) => s.id === builtin.id)) skills.push(builtin)
      }
      const data: AppData = {
        tasks: parsed.tasks ?? base.tasks,
        assistants: parsed.assistants ?? base.assistants,
        employees: parsed.employees ?? base.employees,
        spaces: parsed.spaces ?? base.spaces,
        knowledge: parsed.knowledge ?? base.knowledge,
        skills,
        schedules: parsed.schedules ?? base.schedules,
        memories: parsed.memories ?? base.memories,
        // 0.6.0 迁移：为旧的渗透运行补齐 toolCalls/todos 字段，避免历史数据缺字段导致崩溃
        pentestRuns: (parsed.pentestRuns ?? base.pentestRuns).map((r: any) => ({
          ...r,
          toolCalls: Array.isArray(r.toolCalls) ? r.toolCalls : [],
          todos: Array.isArray(r.todos) ? r.todos : [],
          findings: Array.isArray(r.findings)
            ? r.findings.map((f: any) => ({ ...f, mergedFrom: Array.isArray(f.mergedFrom) ? f.mergedFrom : [] }))
            : [],
          cveMatrix: Array.isArray(r.cveMatrix) ? r.cveMatrix : [],
          pocRuns: Array.isArray(r.pocRuns) ? r.pocRuns : []
        })),
        // 0.7.0 迁移：审批默认弱化，旧「执行前确认」自动升级为自动放行；
        // 红线拦截与目标边界护栏始终生效，用户仍可在设置中切回谨慎模式。
        settings: {
          ...base.settings,
          ...(parsed.settings ?? {}),
          permission: parsed.settings?.permission === 'readonly' ? 'readonly' : 'auto',
          autoApproveRecon: true
        }
      }
      // 0.7.3 启动恢复：上次异常退出（强杀进程 / 崩溃）时，落盘状态会停在 running，
      // 但内存中的 AbortController 已随进程消失，点「停止」会变成空操作，界面永久卡住。
      // 启动时统一纠正为 aborted；渗透运行可从页面点「续跑」继续。
      for (const t of data.tasks) {
        if (t.status === 'running') {
          t.status = 'aborted'
          t.updatedAt = Date.now()
        }
      }
      for (const r of data.pentestRuns) {
        if (r.status === 'running') r.status = 'aborted'
      }
      return data
    } catch (error) {
      console.error('[store] 读取失败，使用默认数据', error)
      return base
    }
  }

  save(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), 200)
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    try {
      const tmp = this.file + '.tmp'
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), 'utf8')
      fs.renameSync(tmp, this.file)
    } catch (error) {
      console.error('[store] 写入失败', error)
    }
  }

  get dataDir(): string {
    return path.dirname(this.file)
  }
}

export const store = new Store()
