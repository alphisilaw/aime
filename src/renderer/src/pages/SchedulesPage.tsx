import { useState } from 'react'
import type { Schedule } from '../../../shared/types'
import { useApp } from '../store'
import Modal from '../components/Modal'
import { ClockIcon, PlusIcon, TrashIcon } from '../components/Icons'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

const REPEAT_LABEL: Record<string, string> = {
  daily: '每天',
  weekly: '每周',
  once: '一次'
}

export default function SchedulesPage() {
  const data = useApp((s) => s.data)!
  const showToast = useApp((s) => s.showToast)
  const askConfirm = useApp((s) => s.askConfirm)
  const [editing, setEditing] = useState<Schedule | null>(null)

  const save = async (): Promise<void> => {
    if (!editing) return
    if (!editing.name.trim() || !editing.prompt.trim()) {
      showToast('名称和任务内容都要填')
      return
    }
    await window.aime.saveSchedule(editing)
    setEditing(null)
  }

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <h1>定时任务</h1>
          <div className="page-actions">
            <button
              className="btn primary"
              onClick={() =>
                setEditing({
                  id: '',
                  name: '',
                  prompt: '',
                  repeat: 'daily',
                  time: '09:00',
                  weekdays: [1, 2, 3, 4, 5],
                  enabled: true
                })
              }
            >
              <PlusIcon size={14} />
              新建定时任务
            </button>
          </div>
        </div>
        <p className="page-desc">
          到点自动开一个任务并跑完，结果留在任务列表里。适合每天固定的信息汇总、报表生成、巡检。
        </p>

        <div className="list">
          {data.schedules.length === 0 && (
            <div className="row">
              <span className="card-emoji">
                <ClockIcon size={14} />
              </span>
              <div className="main-col">
                <div className="title">还没有定时任务</div>
                <div className="sub">比如每天 09:00 把昨天的行业新闻整理成三条要点</div>
              </div>
            </div>
          )}
          {data.schedules.map((schedule) => (
            <div className="row" key={schedule.id}>
              <span className="card-emoji">
                <ClockIcon size={14} />
              </span>
              <div className="main-col">
                <div className="title">{schedule.name}</div>
                <div className="sub">
                  {REPEAT_LABEL[schedule.repeat]}{' '}
                  {schedule.repeat === 'weekly' &&
                    schedule.weekdays.map((d) => '周' + WEEKDAYS[d]).join(' ')}{' '}
                  {schedule.time} · {schedule.prompt.slice(0, 40)}
                </div>
              </div>
              <div className="actions">
                <button
                  className="btn sm ghost"
                  title="立刻按这条指令跑一次"
                  onClick={async () => {
                    const task = await window.aime.runSchedule(schedule.id)
                    if (task) {
                      useApp.getState().openTask(task.id)
                    }
                  }}
                >
                  立即运行
                </button>
                <button className="btn sm ghost" onClick={() => setEditing({ ...schedule })}>
                  编辑
                </button>
                <button
                  className="icon-btn"
                  onClick={async () => {
                    const ok = await askConfirm({
                      title: '删除定时任务',
                      desc: `「${schedule.name}」将不再按计划执行，已生成的任务保留。`,
                      okText: '删除'
                    })
                    if (ok) void window.aime.deleteSchedule(schedule.id)
                  }}
                >
                  <TrashIcon size={14} />
                </button>
              </div>
              <button
                className={'switch' + (schedule.enabled ? ' on' : '')}
                onClick={() => void window.aime.saveSchedule({ ...schedule, enabled: !schedule.enabled })}
              />
            </div>
          ))}
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id ? '编辑定时任务' : '新建定时任务'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setEditing(null)}>
                取消
              </button>
              <button className="btn primary" onClick={save}>
                保存
              </button>
            </>
          }
        >
          <div className="field">
            <label>名称</label>
            <input
              className="input"
              value={editing.name}
              placeholder="例如：每日行业简报"
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </div>
          <div className="field">
            <label>到点要它做什么</label>
            <textarea
              className="textarea"
              value={editing.prompt}
              placeholder="写清楚指令，它会以这条指令开一个新任务"
              onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
            />
          </div>
          <div className="field">
            <label>执行助理</label>
            <select
              className="input"
              value={editing.assistantId ?? ''}
              onChange={(e) => setEditing({ ...editing, assistantId: e.target.value || undefined })}
            >
              <option value="">默认（Aime）</option>
              {data.assistants.map((assistant) => (
                <option key={assistant.id} value={assistant.id}>
                  {assistant.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>重复</label>
            <div className="chip-list">
              {(['daily', 'weekly', 'once'] as const).map((key) => (
                <button
                  key={key}
                  className={'chip-option' + (editing.repeat === key ? ' on' : '')}
                  onClick={() => setEditing({ ...editing, repeat: key })}
                >
                  {REPEAT_LABEL[key]}
                </button>
              ))}
            </div>
          </div>
          {editing.repeat === 'weekly' && (
            <div className="field">
              <label>星期</label>
              <div className="chip-list">
                {WEEKDAYS.map((label, index) => {
                  const on = editing.weekdays.includes(index)
                  return (
                    <button
                      key={label}
                      className={'chip-option' + (on ? ' on' : '')}
                      onClick={() =>
                        setEditing({
                          ...editing,
                          weekdays: on
                            ? editing.weekdays.filter((d) => d !== index)
                            : [...editing.weekdays, index]
                        })
                      }
                    >
                      周{label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div className="field">
            <label>时间</label>
            <input
              className="input"
              type="time"
              value={editing.time}
              onChange={(e) => setEditing({ ...editing, time: e.target.value })}
            />
          </div>
        </Modal>
      )}
    </div>
  )
}
