import type { ReactElement } from 'react'
import { useApp } from '../store'
import Markdown from './Markdown'
import DocxPreview from './DocxPreview'
import SheetPreview from './SheetPreview'
import { CloseIcon, FileIcon, FolderIcon } from './Icons'

function TabBody(): ReactElement | null {
  const tabs = useApp((s) => s.previewTabs)
  const activeId = useApp((s) => s.activePreviewId)
  const tab = tabs.find((t) => t.id === activeId) ?? null
  if (!tab) return <div className="preview-empty">在对话里点开文件，会显示在这里。</div>

  if (tab.kind === 'markdown') {
    return (
      <div className="md">
        <Markdown text={tab.content} />
      </div>
    )
  }
  if (tab.kind === 'image') {
    return (
      <div className="preview-image">
        <img src={tab.dataUrl} alt={tab.name} />
      </div>
    )
  }
  if (tab.kind === 'html') {
    return <iframe className="preview-html" sandbox="allow-same-origin" srcDoc={tab.content} title={tab.name} />
  }
  if (tab.kind === 'pdf') {
    return <iframe className="preview-pdf" src={tab.url} title={tab.name} />
  }
  if (tab.kind === 'docx') {
    return <DocxPreview data={tab.data} legacy={tab.legacy} name={tab.name} />
  }
  if (tab.kind === 'xlsx') {
    return <SheetPreview data={tab.data} />
  }
  return <pre className="preview-code">{tab.content}</pre>
}

export default function RightPanel() {
  const open = useApp((s) => s.previewOpen)
  const tabs = useApp((s) => s.previewTabs)
  const activeId = useApp((s) => s.activePreviewId)
  const activatePreview = useApp((s) => s.activatePreview)
  const closePreview = useApp((s) => s.closePreview)
  const togglePreview = useApp((s) => s.togglePreview)

  if (!open) return null

  const active = tabs.find((t) => t.id === activeId) ?? null

  return (
    <section className="preview">
      <div className="preview-head drag">
        <div className="preview-tabs">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              className={'preview-tab' + (tab.id === activeId ? ' active' : '')}
              title={tab.path || tab.name}
              onClick={() => activatePreview(tab.id)}
            >
              <FileIcon size={13} />
              <span className="t">{tab.name}</span>
              <button
                className="tab-close"
                title="关闭此标签"
                onClick={(e) => {
                  e.stopPropagation()
                  closePreview(tab.id)
                }}
              >
                <CloseIcon size={10} />
              </button>
            </div>
          ))}
        </div>
        <button className="icon-btn no-drag" title="关闭预览面板" onClick={togglePreview}>
          <CloseIcon size={14} />
        </button>
      </div>
      <div className={'preview-body' + (active && ['pdf', 'docx', 'xlsx'].includes(active.kind) ? ' flush' : '')}>
        <TabBody />
      </div>
      {active?.path && (
        <div className="preview-foot">
          <span className="preview-path" title={active.path}>
            {active.path}
          </span>
          <button className="btn sm ghost" onClick={() => window.aime.showItem(active.path as string)}>
            <FolderIcon size={12} />
            打开所在位置
          </button>
        </div>
      )}
    </section>
  )
}
