import { useEffect, useState } from 'react'
import { useApp } from '../store'
import { ClockIcon, FolderIcon, SearchIcon, SettingsIcon } from '../components/Icons'

export default function MorePage() {
  const data = useApp((s) => s.data)!
  const setView = useApp((s) => s.setView)
  const openTask = useApp((s) => s.openTask)
  const [query, setQuery] = useState('')
  const [info, setInfo] = useState<{ version: string; dataDir: string } | null>(null)

  useEffect(() => {
    void window.aime.appInfo().then(setInfo)
  }, [])

  const tasks = data.tasks.filter((task) => task.title.toLowerCase().includes(query.toLowerCase()))
  const running = data.tasks.filter((t) => t.status === 'running').length

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <h1>更多</h1>
        </div>
        <p className="page-desc">任务检索、运行状态、数据目录与版本信息。</p>

        <div className="field" style={{ maxWidth: 420 }}>
          <div style={{ position: 'relative' }}>
            <span style={{ position: 'absolute', left: 10, top: 9, color: 'var(--text-3)' }}>
              <SearchIcon size={14} />
            </span>
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              value={query}
              placeholder="搜索任务标题"
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        <div className="list" style={{ marginBottom: 22 }}>
          {tasks.length === 0 && (
            <div className="row">
              <div className="main-col">
                <div className="title">没有匹配的任务</div>
              </div>
            </div>
          )}
          {tasks.slice(0, 20).map((task) => (
            <div className="row" key={task.id} style={{ cursor: 'pointer' }} onClick={() => openTask(task.id)}>
              <div className="main-col">
                <div className="title">{task.title}</div>
                <div className="sub">
                  {task.messages.length} 条消息 · {new Date(task.updatedAt).toLocaleString('zh-CN')}
                </div>
              </div>
              {task.status === 'running' && <span className="tag green">运行中</span>}
            </div>
          ))}
        </div>

        <div className="grid">
          <div className="card" onClick={() => setView('settings')}>
            <div className="card-title">
              <span className="card-emoji">
                <SettingsIcon size={14} />
              </span>
              设置
            </div>
            <div className="card-desc">模型接入、权限模式、用户名</div>
          </div>

          <div className="card" onClick={() => setView('schedules')}>
            <div className="card-title">
              <span className="card-emoji">
                <ClockIcon size={14} />
              </span>
              定时任务
            </div>
            <div className="card-desc">{data.schedules.length} 个任务，{running} 个正在运行</div>
          </div>

          <div className="card" onClick={() => info && window.aime.openPath(info.dataDir)}>
            <div className="card-title">
              <span className="card-emoji">
                <FolderIcon size={14} />
              </span>
              数据目录
            </div>
            <div className="card-desc">{info?.dataDir ?? '加载中…'}</div>
          </div>

          <div className="card static">
            <div className="card-title">
              <span className="card-emoji">v</span>
              关于 Aime
            </div>
            <div className="card-desc">版本 {info?.version ?? '0.1.0'} · 本地数据，全部存在你自己电脑上</div>
          </div>
        </div>
      </div>
    </div>
  )
}
