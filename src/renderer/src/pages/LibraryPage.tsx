import { useState } from 'react'
import { openPathPreview, useApp } from '../store'
import Modal from '../components/Modal'
import { FileIcon, PlusIcon, TrashIcon } from '../components/Icons'

function humanSize(bytes: number): string {
  if (!bytes) return '0B'
  if (bytes < 1024) return bytes + 'B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + 'KB'
  return (bytes / 1024 / 1024).toFixed(1) + 'MB'
}

export default function LibraryPage() {
  const data = useApp((s) => s.data)!
  const openKnowledge = (item: (typeof data.knowledge)[number]): void => {
    if (item.path) {
      void openPathPreview(item.path, item.name)
      return
    }
    useApp.getState().openPreview({
      name: item.name,
      kind: /\.(md|markdown)$/i.test(item.name) ? 'markdown' : 'text',
      content: item.content
    })
  }
  const showToast = useApp((s) => s.showToast)
  const askConfirm = useApp((s) => s.askConfirm)
  const [pasting, setPasting] = useState<{ name: string; content: string } | null>(null)

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <h1>资料库</h1>
          <div className="page-actions">
            <button className="btn" onClick={() => setPasting({ name: '', content: '' })}>
              粘贴文本
            </button>
            <button
              className="btn primary"
              onClick={async () => {
                const added = await window.aime.importKnowledge()
                if (added.length > 0) showToast(`已导入 ${added.length} 份资料`)
              }}
            >
              <PlusIcon size={14} />
              导入文件
            </button>
          </div>
        </div>
        <p className="page-desc">
          放到这里的资料会参与检索。助理回答前会先查库，命中的原文片段会作为依据，查不到就说查不到。
        </p>

        <div className="list">
          {data.knowledge.length === 0 && (
            <div className="row">
              <span className="card-emoji">
                <FileIcon size={14} />
              </span>
              <div className="main-col">
                <div className="title">资料库还是空的</div>
                <div className="sub">支持 txt、md、json、csv、log、yml、html，单个文件不超过 4MB</div>
              </div>
            </div>
          )}
          {data.knowledge.map((item) => (
            <div className="row" key={item.id}>
              <span className="card-emoji">
                <FileIcon size={14} />
              </span>
              <div
                className="main-col"
                style={{ cursor: 'pointer' }}
                onClick={() => openKnowledge(item)}
              >
                <div className="title">{item.name}</div>
                <div className="sub">
                  {humanSize(item.size)} · {item.kind === 'file' ? '本地文件' : '文本'} ·{' '}
                  {new Date(item.createdAt).toLocaleDateString('zh-CN')}
                </div>
              </div>
              <div className="actions">
                {item.path && (
                  <button className="btn sm ghost" onClick={() => window.aime.showItem(item.path!)}>
                    定位
                  </button>
                )}
                <button
                  className="icon-btn"
                  onClick={async () => {
                    const ok = await askConfirm({
                      title: '移除资料',
                      desc: `「${item.name}」会从资料库移除，已绑定该资料的助理将不再引用它。`,
                      okText: '移除'
                    })
                    if (ok) void window.aime.deleteKnowledge(item.id)
                  }}
                >
                  <TrashIcon size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {pasting && (
        <Modal
          title="粘贴文本到资料库"
          onClose={() => setPasting(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setPasting(null)}>
                取消
              </button>
              <button
                className="btn primary"
                onClick={async () => {
                  if (!pasting.name.trim() || !pasting.content.trim()) {
                    showToast('名称和内容都要填')
                    return
                  }
                  await window.aime.addKnowledge({ ...pasting, kind: 'text' })
                  setPasting(null)
                }}
              >
                保存
              </button>
            </>
          }
        >
          <div className="field">
            <label>名称</label>
            <input
              className="input"
              value={pasting.name}
              placeholder="例如：数据安全规划要点"
              onChange={(e) => setPasting({ ...pasting, name: e.target.value })}
            />
          </div>
          <div className="field">
            <label>内容</label>
            <textarea
              className="textarea"
              style={{ minHeight: 200 }}
              value={pasting.content}
              placeholder="把要长期引用的内容贴在这里"
              onChange={(e) => setPasting({ ...pasting, content: e.target.value })}
            />
          </div>
        </Modal>
      )}
    </div>
  )
}
