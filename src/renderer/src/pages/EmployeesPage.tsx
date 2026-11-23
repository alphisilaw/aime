import { useMemo, useState } from 'react'
import type { Employee } from '../../../shared/types'
import { useApp } from '../store'
import Modal from '../components/Modal'
import { BoltIcon, EmployeeIcon, PlusIcon, TrashIcon } from '../components/Icons'

const EMOJIS = ['◈', '◉', '▣', '◆', '❖', '✱', '✦', '▤', '◐', '⌘']
const DEPARTMENTS = ['战略规划组', '市场情报组', '技术研发组', '安全运营组', '综合管理组']

function emptyEmployee(): Employee {
  return {
    id: '',
    name: '',
    emoji: '◈',
    title: '',
    department: '综合管理组',
    instructions: '',
    model: '',
    spaceId: undefined,
    knowledgeIds: [],
    skillIds: [],
    enabled: true,
    createdAt: Date.now()
  }
}

function timeAgo(ts?: number): string {
  if (!ts) return '还没派过活'
  const diff = Date.now() - ts
  if (diff < 60_000) return '刚刚在岗'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前在岗`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前在岗`
  return `${Math.floor(diff / 86_400_000)} 天前在岗`
}

export default function EmployeesPage() {
  const data = useApp((s) => s.data)!
  const newTask = useApp((s) => s.newTask)
  const deleteEmployee = useApp((s) => s.deleteEmployee)
  const openTask = useApp((s) => s.openTask)
  const askConfirm = useApp((s) => s.askConfirm)
  const showToast = useApp((s) => s.showToast)

  const [editing, setEditing] = useState<Employee | null>(null)
  const [filter, setFilter] = useState<'all' | 'on' | 'off'>('all')

  const employees = data.employees ?? []
  const tasksByEmployee = useMemo(() => {
    const map = new Map<string, number>()
    for (const task of data.tasks) {
      if (!task.employeeId) continue
      map.set(task.employeeId, (map.get(task.employeeId) ?? 0) + 1)
    }
    return map
  }, [data.tasks])

  const visible = employees.filter((e) => (filter === 'all' ? true : filter === 'on' ? e.enabled : !e.enabled))
  const onDuty = employees.filter((e) => e.enabled).length
  const totalTasks = data.tasks.filter((t) => t.employeeId).length

  const save = async (): Promise<void> => {
    if (!editing) return
    if (!editing.name.trim()) return showToast('先给员工起个名字')
    if (!editing.title.trim()) return showToast('写上岗位，它才知道自己该干什么')
    await window.aime.saveEmployee({ ...editing, name: editing.name.trim(), title: editing.title.trim() })
    setEditing(null)
    showToast('已保存')
  }

  const toggleDuty = async (employee: Employee): Promise<void> => {
    await window.aime.saveEmployee({ ...employee, enabled: !employee.enabled })
  }

  const recentOf = (id: string) =>
    data.tasks.filter((task) => task.employeeId === id).slice(0, 6)

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <h1>虚拟员工</h1>
          <div className="page-actions">
            <button className="btn primary" onClick={() => setEditing(emptyEmployee())}>
              <PlusIcon size={14} />
              创建员工
            </button>
          </div>
        </div>
        <p className="page-desc">
          每个虚拟员工是一个独立 Agent：有自己的岗位、工作说明书、技能和资料，可以单独派活，也可以随时停用。
          停用后不再接新活，历史任务保留。
        </p>

        <div className="emp-toolbar">
          <div className="seg">
            {(
              [
                ['all', `全部 ${employees.length}`],
                ['on', `在岗 ${onDuty}`],
                ['off', `停用 ${employees.length - onDuty}`]
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={'seg-btn' + (filter === key ? ' on' : '')}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="grow" />
          <span className="emp-stat">累计派活 {totalTasks} 个任务</span>
        </div>

        {visible.length === 0 && (
          <div className="list">
            <div className="row">
              <span className="card-emoji">
                <EmployeeIcon size={14} />
              </span>
              <div className="main-col">
                <div className="title">这里还没有员工</div>
                <div className="sub">创建一个员工，把长期要做的一类工作交给它。</div>
              </div>
            </div>
          </div>
        )}

        <div className="grid">
          {visible.map((employee) => {
            const taskCount = tasksByEmployee.get(employee.id) ?? 0
            return (
              <div key={employee.id} className={'card emp-card' + (employee.enabled ? '' : ' off')}>
                <div className="emp-head" onClick={() => setEditing({ ...employee })}>
                  <span className="emp-avatar">{employee.emoji}</span>
                  <div className="emp-id">
                    <div className="emp-name">
                      {employee.name}
                      <span className={'emp-status' + (employee.enabled ? ' on' : '')}>
                        {employee.enabled ? '在岗' : '停用'}
                      </span>
                    </div>
                    <div className="emp-title">
                      {employee.title}
                      {employee.department ? ` · ${employee.department}` : ''}
                    </div>
                  </div>
                </div>

                <div className="card-desc emp-desc">
                  {employee.instructions ? employee.instructions.slice(0, 90) : '还没写工作说明书'}
                </div>

                <div className="card-foot">
                  <span className="tag">{employee.skillIds.length} 技能</span>
                  <span className="tag">{employee.knowledgeIds.length} 资料</span>
                  <span className="tag">{taskCount} 任务</span>
                  <span className="grow" />
                  <span className="emp-time">{timeAgo(employee.lastActiveAt)}</span>
                </div>

                <div className="emp-actions">
                  <button
                    className="btn sm"
                    disabled={!employee.enabled}
                    title={employee.enabled ? '给这名员工派一个新任务' : '已停用，先在编辑里恢复'}
                    onClick={() => void newTask({ employeeId: employee.id, title: `${employee.name}的任务` })}
                  >
                    <BoltIcon size={12} />
                    派活
                  </button>
                  <button className="btn sm ghost" onClick={() => setEditing({ ...employee })}>
                    管理
                  </button>
                  <button className="btn sm ghost" onClick={() => void toggleDuty(employee)}>
                    {employee.enabled ? '停用' : '恢复'}
                  </button>
                  <span className="grow" />
                  <button
                    className="icon-btn"
                    title="删除员工"
                    onClick={async () => {
                      const ok = await askConfirm({
                        title: '删除虚拟员工',
                        desc: `「${employee.name}」会被删除，它名下的 ${taskCount} 个任务保留但不再归属任何员工。`,
                        okText: '删除'
                      })
                      if (ok) void deleteEmployee(employee.id)
                    }}
                  >
                    <TrashIcon size={13} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id ? `管理员工 · ${editing.name || '未命名'}` : '创建虚拟员工'}
          width={760}
          onClose={() => setEditing(null)}
          footer={
            <>
              {editing.id && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    void toggleDuty(editing)
                    setEditing({ ...editing, enabled: !editing.enabled })
                  }}
                >
                  {editing.enabled ? '停用此员工' : '恢复在岗'}
                </button>
              )}
              <span className="grow" />
              <button className="btn ghost" onClick={() => setEditing(null)}>
                取消
              </button>
              <button className="btn primary" onClick={() => void save()}>
                保存
              </button>
            </>
          }
        >
          <div className="form-row">
            <div className="field">
              <label>姓名</label>
              <input
                className="input"
                value={editing.name}
                placeholder="例如：规划编制师"
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </div>
            <div className="field">
              <label>岗位</label>
              <input
                className="input"
                value={editing.title}
                placeholder="例如：安全规划与可研材料编制"
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="field">
              <label>头像</label>
              <div className="emoji-picker">
                {EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    className={'emoji-option' + (editing.emoji === emoji ? ' on' : '')}
                    onClick={() => setEditing({ ...editing, emoji })}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label>所属组</label>
              <select
                className="input"
                value={editing.department ?? ''}
                onChange={(e) => setEditing({ ...editing, department: e.target.value })}
              >
                {DEPARTMENTS.map((dep) => (
                  <option key={dep} value={dep}>
                    {dep}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label>工作说明书（它做事的方式与边界）</label>
            <textarea
              className="textarea"
              style={{ minHeight: 96 }}
              value={editing.instructions}
              placeholder="写清职责范围、交付标准、必须遵守的规则，以及不该碰的事"
              onChange={(e) => setEditing({ ...editing, instructions: e.target.value })}
            />
          </div>

          <div className="field">
            <label>技能（只启用这些工作方法，不选则用全部已启用技能）</label>
            <div className="chip-list">
              {data.skills.length === 0 && <span className="hint">还没有技能</span>}
              {data.skills.map((skill) => {
                const on = editing.skillIds.includes(skill.id)
                return (
                  <button
                    key={skill.id}
                    className={'chip-option' + (on ? ' on' : '')}
                    onClick={() =>
                      setEditing({
                        ...editing,
                        skillIds: on
                          ? editing.skillIds.filter((id) => id !== skill.id)
                          : [...editing.skillIds, skill.id]
                      })
                    }
                  >
                    {skill.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="field">
            <label>负责的资料</label>
            <div className="chip-list">
              {data.knowledge.length === 0 && <span className="hint">资料库还没有内容</span>}
              {data.knowledge.map((item) => {
                const on = editing.knowledgeIds.includes(item.id)
                return (
                  <button
                    key={item.id}
                    className={'chip-option' + (on ? ' on' : '')}
                    onClick={() =>
                      setEditing({
                        ...editing,
                        knowledgeIds: on
                          ? editing.knowledgeIds.filter((id) => id !== item.id)
                          : [...editing.knowledgeIds, item.id]
                      })
                    }
                  >
                    {item.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="form-row">
            <div className="field">
              <label>工作空间</label>
              <select
                className="input"
                value={editing.spaceId ?? ''}
                onChange={(e) => setEditing({ ...editing, spaceId: e.target.value || undefined })}
              >
                <option value="">跟随默认空间</option>
                {data.spaces.map((space) => (
                  <option key={space.id} value={space.id}>
                    {space.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>模型（留空用全局设置）</label>
              <input
                className="input"
                value={editing.model ?? ''}
                placeholder={data.settings.model}
                onChange={(e) => setEditing({ ...editing, model: e.target.value })}
              />
            </div>
          </div>

          {editing.id && (
            <div className="field">
              <label>最近任务</label>
              <div className="emp-recent">
                {recentOf(editing.id).length === 0 && <span className="hint">这个员工还没有任务</span>}
                {recentOf(editing.id).map((task) => (
                  <button
                    key={task.id}
                    className="emp-recent-item"
                    onClick={() => {
                      setEditing(null)
                      openTask(task.id)
                    }}
                  >
                    <span className="t">{task.title}</span>
                    <span className="s">
                      {task.status === 'running' ? '运行中' : task.status === 'error' ? '出错' : '已完成'} ·{' '}
                      {new Date(task.updatedAt).toLocaleDateString('zh-CN')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
