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
            : []
        })),
        settings: { ...base.settings, ...(parsed.settings ?? {}) }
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
