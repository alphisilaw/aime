import { useState } from 'react'
import type { Skill } from '../../../shared/types'
import { useApp } from '../store'
import Modal from '../components/Modal'
import { BoltIcon, PlusIcon, TrashIcon, ShieldIcon } from '../components/Icons'

interface ImportCandidate {
  name: string
  description: string
  prompt: string
  source: string
  duplicate: boolean
  review: { level: 'ok' | 'warn' | 'block'; hits: string[] }
}

export default function SkillsPage() {
  const data = useApp((s) => s.data)!
  const showToast = useApp((s) => s.showToast)
  const askConfirm = useApp((s) => s.askConfirm)
  const [editing, setEditing] = useState<Skill | null>(null)
  const [candidates, setCandidates] = useState<ImportCandidate[] | null>(null)
  const [importing, setImporting] = useState(false)

  const save = async (): Promise<void> => {
    if (!editing) return
    if (!editing.name.trim()) {
      showToast('给技能起个名字')
      return
    }
    await window.aime.saveSkill(editing)
    setEditing(null)
  }

  const pickImport = async (): Promise<void> => {
    const list = await window.aime.pickSkillImport()
    if (list.length > 0) setCandidates(list)
  }

  const applyImport = async (): Promise<void> => {
    if (!candidates) return
    setImporting(true)
    const acceptable = candidates.filter((c) => c.review.level !== 'block' && c.prompt)
    const result = await window.aime.importSkills(acceptable)
    setImporting(false)
    setCandidates(null)
    const blocked = candidates.length - acceptable.length
    showToast(`已导入 ${result.imported.length} 个${blocked > 0 ? `，拦截 ${blocked} 个（安全审查未通过）` : ''}`)
  }

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <h1>专家技能连接器</h1>
          <div className="page-actions">
            <button className="btn" onClick={() => void pickImport()}>
              导入技能
            </button>
            <button
              className="btn primary"
              onClick={() =>
                setEditing({ id: '', name: '', description: '', icon: 'bolt', prompt: '', enabled: true })
              }
            >
              <PlusIcon size={14} />
              新建技能
            </button>
          </div>
        </div>
        <p className="page-desc">
          技能是给所有任务加的一层工作方法。启用后，每次对话都会按它的要求办事，比如固定的周报结构、固定的调研维度。安全类技能只在已授权目标上使用。
        </p>

        <div className="list">
          {data.skills.map((skill) => (
            <div className="row" key={skill.id}>
              <span className="card-emoji">
                {skill.icon === 'shield' ? <ShieldIcon size={14} /> : <BoltIcon size={14} />}
              </span>
              <div className="main-col">
                <div className="title">
                  {skill.name}
                  {skill.builtin && <span className="tag" style={{ marginLeft: 8 }}>内置</span>}
                  {!skill.builtin && skill.source && <span className="tag" style={{ marginLeft: 8 }}>{skill.source}</span>}
                </div>
                <div className="sub">{skill.description}</div>
              </div>
              <div className="actions">
                <button className="btn sm ghost" onClick={() => setEditing({ ...skill })}>
                  编辑
                </button>
                {!skill.builtin && (
                  <button
                    className="icon-btn"
                    onClick={async () => {
                      const ok = await askConfirm({
                        title: '删除技能',
                        desc: `技能「${skill.name}」会从可用列表移除。`,
                        okText: '删除'
                      })
                      if (ok) void window.aime.deleteSkill(skill.id)
                    }}
                  >
                    <TrashIcon size={14} />
                  </button>
                )}
              </div>
              <button
                className={'switch' + (skill.enabled ? ' on' : '')}
                onClick={() => void window.aime.saveSkill({ ...skill, enabled: !skill.enabled })}
              />
            </div>
          ))}
        </div>
      </div>

      {candidates && (
        <Modal
          title="导入技能 · 安全审查"
          onClose={() => setCandidates(null)}
          width={560}
          footer={
            <>
              <button className="btn ghost" onClick={() => setCandidates(null)}>
                取消
              </button>
              <button
                className="btn primary"
                disabled={importing || candidates.every((c) => c.review.level === 'block')}
                onClick={() => void applyImport()}
              >
                {importing ? '导入中…' : `导入 ${candidates.filter((c) => c.review.level !== 'block').length} 个`}
              </button>
            </>
          }
        >
          <p className="hint" style={{ marginBottom: 12 }}>
            导入内容会经过注入审查：要求无视既有指令、隐蔽执行、数据外传的技能会被直接拦截；黄色警告项请自行确认后导入。
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {candidates.map((c) => (
              <div
                key={c.name + c.source}
                className="row"
                style={{
                  opacity: c.review.level === 'block' ? 0.55 : 1,
                  alignItems: 'flex-start'
                }}
              >
                <div className="main-col">
                  <div className="title">
                    {c.name}
                    <span
                      className="tag"
                      style={{
                        marginLeft: 8,
                        color:
                          c.review.level === 'block'
                            ? 'var(--red)'
                            : c.review.level === 'warn'
                              ? '#b8860b'
                              : 'var(--green)'
                      }}
                    >
                      {c.review.level === 'block' ? '拦截' : c.review.level === 'warn' ? '警告' : '通过'}
                    </span>
                    {c.duplicate && <span className="tag" style={{ marginLeft: 6 }}>同名覆盖</span>}
                  </div>
                  <div className="sub">{c.description || '（无描述）'}</div>
                  {c.review.hits.length > 0 && (
                    <div className="sub" style={{ color: 'var(--red)', marginTop: 4 }}>
                      审查发现：{c.review.hits.join('；')}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {editing && (
        <Modal
          title={editing.id ? '编辑技能' : '新建技能'}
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
              placeholder="例如：政策文件解读"
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </div>
          <div className="field">
            <label>一句话描述</label>
            <input
              className="input"
              value={editing.description}
              placeholder="这个技能解决什么问题"
              onChange={(e) => setEditing({ ...editing, description: e.target.value })}
            />
          </div>
          <div className="field">
            <label>执行要求</label>
            <textarea
              className="textarea"
              style={{ minHeight: 130 }}
              value={editing.prompt}
              placeholder="命中这个场景时，要求助教怎么做：步骤、格式、必须避免的事"
              onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
            />
            <div className="hint">启用后，这段要求会进入每次对话的系统设定，篇幅控制在 300 字内效果最好。</div>
          </div>
        </Modal>
      )}
    </div>
  )
}
