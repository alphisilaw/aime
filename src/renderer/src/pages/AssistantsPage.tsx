import { useState } from 'react'
import type { Assistant } from '../../../shared/types'
import { useApp } from '../store'
import Modal from '../components/Modal'
import { PlusIcon, SparkIcon, TrashIcon } from '../components/Icons'

const EMOJIS = ['✦', '✎', '◧', '◆', '❖', '✱', '▣', '◉', '⌘']

function emptyAssistant(): Assistant {
  return {
    id: '',
    name: '',
    emoji: '✦',
    role: '',
    instructions: '',
    knowledgeIds: [],
    createdAt: Date.now()
  }
}

export default function AssistantsPage() {
  const data = useApp((s) => s.data)!
  const newTask = useApp((s) => s.newTask)
  const deleteAssistant = useApp((s) => s.deleteAssistant)
  const askConfirm = useApp((s) => s.askConfirm)
  const showToast = useApp((s) => s.showToast)

  const [editing, setEditing] = useState<Assistant | null>(null)

  const save = async (): Promise<void> => {
    if (!editing) return
    if (!editing.name.trim()) {
      showToast('先给助理起个名字')
      return
    }
    await window.aime.saveAssistant(editing)
    setEditing(null)
  }

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <h1>助理</h1>
          <div className="page-actions">
            <button className="btn primary" onClick={() => setEditing(emptyAssistant())}>
              <PlusIcon size={14} />
              新建助理
            </button>
          </div>
        </div>
        <p className="page-desc">
          每个助理是一个独立的个体：有自己的职责、指令、绑定的资料和记忆。让它替你长期负责一类事情，而不是每次重新交代。
        </p>

        <div className="grid">
          {data.assistants.map((assistant) => (
            <div
              key={assistant.id}
              className="card"
              onClick={() => setEditing({ ...assistant })}
            >
              <div className="card-title">
                <span className="card-emoji">{assistant.emoji}</span>
                {assistant.name}
              </div>
              <div className="card-desc">{assistant.role || '还没填写职责'}</div>
              <div className="card-foot">
                <span className="tag">{assistant.knowledgeIds.length} 份资料</span>
                <span className="tag">{assistant.instructions ? '已配置指令' : '默认指令'}</span>
                <span className="grow" />
                <button
                  className="icon-btn"
                  title="用这个助理开新任务"
                  onClick={(e) => {
                    e.stopPropagation()
                    void newTask({ assistantId: assistant.id })
                  }}
                >
                  <SparkIcon size={14} />
                </button>
                <button
                  className="icon-btn"
                  title="删除"
                  onClick={async (e) => {
                    e.stopPropagation()
                    const ok = await askConfirm({
                      title: '删除助理',
                      desc: `助理「${assistant.name}」会被删除，已开的任务不受影响。`,
                      okText: '删除'
                    })
                    if (ok) void deleteAssistant(assistant.id)
                  }}
                >
                  <TrashIcon size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id ? '编辑助理' : '新建助理'}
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
            <label>名字</label>
            <input
              className="input"
              value={editing.name}
              placeholder="例如：投标小组张工"
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </div>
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
            <label>职责（一句话）</label>
            <input
              className="input"
              value={editing.role}
              placeholder="例如：负责标书撰写与技术方案应答"
              onChange={(e) => setEditing({ ...editing, role: e.target.value })}
            />
          </div>
          <div className="field">
            <label>指令（它做事的方式）</label>
            <textarea
              className="textarea"
              value={editing.instructions}
              placeholder="写清它的口吻、流程、必须遵守的规则"
              onChange={(e) => setEditing({ ...editing, instructions: e.target.value })}
            />
          </div>
          <div className="field">
            <label>绑定资料</label>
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
          <div className="field">
            <label>模型（留空用全局设置）</label>
            <input
              className="input"
              value={editing.model ?? ''}
              placeholder={data.settings.model}
              onChange={(e) => setEditing({ ...editing, model: e.target.value })}
            />
          </div>
        </Modal>
      )}
    </div>
  )
}
