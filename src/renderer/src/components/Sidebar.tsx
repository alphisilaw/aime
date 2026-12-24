import { useEffect, useState } from 'react'
import { useApp, type View } from '../store'
import {
  AimeMark,
  AssistantIcon,
  BoltIcon,
  ChevronDown,
  ChevronRight,
  ClockIcon,
  EmployeeIcon,
  FolderIcon,
  LibraryIcon,
  MoreIcon,
  PlusIcon,
  SettingsIcon,
  ShieldIcon,
  SkillIcon,
  TrashIcon
} from './Icons'

const NAV: { key: View; label: string; icon: typeof AssistantIcon; badge?: string }[] = [
  { key: 'pentest', label: '渗透测试', icon: ShieldIcon, badge: '0.7' },
  { key: 'datasets', label: '安全数据集', icon: BoltIcon, badge: 'NEW' },
  { key: 'employees', label: '虚拟员工', icon: EmployeeIcon, badge: 'NEW' },
  { key: 'assistants', label: '助理', icon: AssistantIcon, badge: 'BETA' },
  { key: 'skills', label: '专家技能连接器', icon: SkillIcon },
  { key: 'schedules', label: '定时任务', icon: ClockIcon },
  { key: 'library', label: '资料库', icon: LibraryIcon },
  { key: 'more', label: '更多', icon: MoreIcon }
]

export default function Sidebar() {
  const data = useApp((s) => s.data)
  const view = useApp((s) => s.view)
  const activeTaskId = useApp((s) => s.activeTaskId)
  const setView = useApp((s) => s.setView)
  const openTask = useApp((s) => s.openTask)
  const newTask = useApp((s) => s.newTask)
  const deleteTask = useApp((s) => s.deleteTask)
  const renameTask = useApp((s) => s.renameTask)
  const askConfirm = useApp((s) => s.askConfirm)

  const [tasksOpen, setTasksOpen] = useState(true)
  const [spacesOpen, setSpacesOpen] = useState(true)
  const [activeSpace, setActiveSpace] = useState<string | undefined>(undefined)
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null)
  const [version, setVersion] = useState('')

  useEffect(() => {
    void window.aime.appInfo().then((info) => setVersion(info.version)).catch(() => {})
  }, [])

  if (!data) return <aside className="sidebar" />

  const tasks = data.tasks ?? []
  const spaces = data.spaces ?? []

  return (
    <aside className="sidebar">
      <div className="sb-head drag">
        <div className="brand">
          <AimeMark size={18} />
          <span>Aime</span>
          {version && <span className="sb-ver">v{version}</span>}
        </div>
        <div className="sb-head-actions no-drag">
          <button className="icon-btn" title="设置" onClick={() => setView('settings')}>
            <SettingsIcon size={15} />
          </button>
          <div className="avatar">{data.settings.userName.slice(0, 1)}</div>
        </div>
      </div>

      <div className="sb-scroll">
        <button className="new-task" title="新建任务 (Ctrl+N)" onClick={() => void newTask({ spaceId: activeSpace })}>
          <PlusIcon size={15} />
          <span>新建任务</span>
        </button>

        <nav className="nav">
          {NAV.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.key}
                className={'nav-item' + (view === item.key ? ' active' : '')}
                onClick={() => setView(item.key)}
              >
                <Icon size={15} />
                <span className="label">{item.label}</span>
                {item.badge && <span className="badge">{item.badge}</span>}
              </button>
            )
          })}
        </nav>

        <div className="section">
          <div className="section-head" onClick={() => setTasksOpen((v) => !v)}>
            {tasksOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            <span>任务</span>
            <span className="count">({tasks.length})</span>
            <span className="grow" />
            <button
              className="icon-btn"
              style={{ width: 18, height: 18 }}
              title="新建任务"
              onClick={(e) => {
                e.stopPropagation()
                void newTask({ spaceId: activeSpace })
              }}
            >
              <PlusIcon size={12} />
            </button>
          </div>

          {tasksOpen && (
            <div className="task-list">
              {tasks.length === 0 && <div className="empty-hint">还没有任务，点上方新建。</div>}
              {tasks.map((task) => {
                const owner = task.employeeId
                  ? (data.employees ?? []).find((employee) => employee.id === task.employeeId)
                  : undefined
                return (
                <div
                  key={task.id}
                  className={'task-item' + (view === 'task' && activeTaskId === task.id ? ' active' : '')}
                  title={`${task.title || '新任务'}${owner ? ` · ${owner.name}` : ''}\n双击重命名`}
                  onClick={() => {
                    if (editing?.id === task.id) return
                    openTask(task.id)
                  }}
                  onDoubleClick={() => setEditing({ id: task.id, title: task.title })}
                >
                  {task.status === 'running' && <span className="dot" />}
                  {task.status === 'error' && <span className="dot err" />}
                  {owner && <span className="task-emp">{owner.emoji}</span>}
                  {editing?.id === task.id ? (
                    <input
                      className="task-rename"
                      autoFocus
                      value={editing.title}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setEditing({ id: task.id, title: e.target.value })}
                      onBlur={() => {
                        void renameTask(task.id, editing.title)
                        setEditing(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void renameTask(task.id, editing.title)
                          setEditing(null)
                        }
                        if (e.key === 'Escape') setEditing(null)
                      }}
                    />
                  ) : (
                    <span className="title">{task.title || '新任务'}</span>
                  )}
                  <button
                    className="task-more"
                    title="删除任务"
                    onClick={async (e) => {
                      e.stopPropagation()
                      const ok = await askConfirm({
                        title: '删除任务',
                        desc: `任务「${task.title}」及其对话记录会被删除，无法恢复。`,
                        okText: '删除'
                      })
                      if (ok) void deleteTask(task.id)
                    }}
                  >
                    <TrashIcon size={12} />
                  </button>
                </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="section">
          <div className="section-head" onClick={() => setSpacesOpen((v) => !v)}>
            {spacesOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            <span>空间</span>
            <span className="count">({spaces.length})</span>
            <span className="grow" />
            <button
              className="icon-btn"
              style={{ width: 18, height: 18 }}
              title="添加空间目录"
              onClick={async (e) => {
                e.stopPropagation()
                const space = await window.aime.addSpace()
                if (space) setActiveSpace(space.id)
              }}
            >
              <PlusIcon size={12} />
            </button>
          </div>

          {spacesOpen && (
            <div className="task-list">
              {spaces.length === 0 && <div className="empty-hint">添加一个目录，任务就能读写它。</div>}
              {spaces.map((space) => (
                <div
                  key={space.id}
                  className={'task-item' + (activeSpace === space.id ? ' active' : '')}
                  title={space.path}
                  onClick={() => setActiveSpace(space.id)}
                  onDoubleClick={() => window.aime.openPath(space.path)}
                >
                  <FolderIcon size={14} />
                  <span className="title">{space.name}</span>
                  <button
                    className="task-more"
                    title="移除空间（不删除文件）"
                    onClick={async (e) => {
                      e.stopPropagation()
                      const ok = await askConfirm({
                        title: '移除空间',
                        desc: `「${space.name}」会从列表移除，磁盘上的文件不会被删除。`,
                        okText: '移除'
                      })
                      if (ok) void window.aime.deleteSpace(space.id)
                    }}
                  >
                    <TrashIcon size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="sb-foot">
        <div className="avatar">{data.settings.userName.slice(0, 1)}</div>
        <span className="name">{data.settings.userName}</span>
        <button className="icon-btn" title="设置" onClick={() => setView('settings')}>
          <SettingsIcon size={15} />
        </button>
      </div>
    </aside>
  )
}
