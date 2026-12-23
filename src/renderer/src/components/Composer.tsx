import { useEffect, useRef, useState } from 'react'
import type { Attachment, Task } from '../../../shared/types'
import { useApp } from '../store'
import { BoltIcon, CheckIcon, ChevronDown, CloseIcon, FileIcon, PlusIcon, SendIcon, StopIcon } from './Icons'

const PERMISSION_LABEL: Record<string, string> = {
  auto: '自动执行',
  default: '谨慎模式',
  readonly: '只读'
}

const PERMISSION_HINT: Record<string, string> = {
  auto: '默认放行；恶意与破坏性动作仍硬拦',
  default: '写文件、跑命令逐条确认',
  readonly: '只能看，不能改'
}

function humanSize(bytes: number): string {
  if (bytes < 1024) return bytes + 'B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + 'KB'
  return (bytes / 1024 / 1024).toFixed(1) + 'MB'
}

export default function Composer({ task }: { task: Task }) {
  const text = useApp((s) => s.draft)
  const setDraft = useApp((s) => s.setDraft)
  const focusSeq = useApp((s) => s.focusSeq)
  const data = useApp((s) => s.data)
  const showToast = useApp((s) => s.showToast)

  const [menu, setMenu] = useState<'model' | 'perm' | null>(null)
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [dragging, setDragging] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const composingRef = useRef(false)

  const running = task.status === 'running'
  const settings = data?.settings
  const models = settings?.models ?? []
  const model = settings?.model ?? ''
  const permission = settings?.permission ?? 'default'

  const resize = (): void => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 200) + 'px'
  }

  // 进入任务、点新建、点建议卡片后，光标直接落在输入框里
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.focus()
    resize()
  }, [task.id, focusSeq])

  useEffect(() => {
    setMenu(null)
    setAttachments([])
  }, [task.id])

  useEffect(() => {
    resize()
  }, [text])

  const send = (): void => {
    const value = text.trim()
    const files = attachments
    if ((!value && files.length === 0) || running) return
    setDraft('')
    setAttachments([])
    requestAnimationFrame(() => {
      resize()
      textareaRef.current?.focus()
    })
    void window.aime.sendTask({ taskId: task.id, text: value, attachments: files })
  }

  const addAttachments = async (list: Attachment[]): Promise<void> => {
    const merged = [...attachments]
    for (const item of list) {
      if (!merged.some((existing) => existing.path === item.path)) merged.push(item)
    }
    setAttachments(merged.slice(0, 12))
    textareaRef.current?.focus()
  }

  const pickFiles = async (): Promise<void> => {
    const list = (await window.aime.attachFiles()) as Attachment[]
    if (list.length > 0) await addAttachments(list)
  }

  const onDrop = async (event: React.DragEvent): Promise<void> => {
    event.preventDefault()
    setDragging(false)
    const paths: string[] = []
    for (const file of Array.from(event.dataTransfer.files)) {
      const withPath = file as File & { path?: string }
      if (withPath.path) paths.push(withPath.path)
    }
    if (paths.length === 0) return
    const list = (await window.aime.attachPaths(paths)) as Attachment[]
    if (list.length > 0) await addAttachments(list)
    else showToast('没有读到文件内容')
  }

  return (
    <div className="composer-wrap">
      {running && (
        <div className="running-hint">
          <span className="spinner" />
          <span>正在执行任务</span>
        </div>
      )}

      <div
        className={'composer' + (dragging ? ' dragging' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => void onDrop(e)}
      >
        {attachments.length > 0 && (
          <div className="attach-row">
            {attachments.map((file) => (
              <span className="attach-chip" key={file.id} title={file.path}>
                <FileIcon size={12} />
                <span className="n">{file.name}</span>
                <span className="s">{humanSize(file.size)}</span>
                <button
                  className="x"
                  title="移除"
                  onClick={() => setAttachments(attachments.filter((item) => item.id !== file.id))}
                >
                  <CloseIcon size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          value={text}
          rows={1}
          placeholder={
            running ? '任务执行中，可以先输入下一句…' : '输入指令，Enter 发送，Shift+Enter 换行，可直接拖入文件'
          }
          onChange={(e) => setDraft(e.target.value)}
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={() => {
            composingRef.current = false
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey) return
            // 中文输入法正在选词时按回车只是上屏，不能当发送
            const native = e.nativeEvent as KeyboardEvent & { keyCode?: number }
            if (composingRef.current || native.isComposing || native.keyCode === 229) return
            e.preventDefault()
            send()
          }}
        />

        <div className="composer-bar">
          <button className="icon-btn" title="添加附件" onClick={() => void pickFiles()}>
            <PlusIcon size={15} />
          </button>

          <div style={{ position: 'relative' }}>
            <button className="chip" onClick={() => setMenu(menu === 'perm' ? null : 'perm')}>
              {PERMISSION_LABEL[permission]}
              <ChevronDown size={11} />
            </button>
            {menu === 'perm' && (
              <div className="menu" style={{ left: 0 }}>
                {(['auto', 'default', 'readonly'] as const).map((key) => (
                  <button
                    key={key}
                    className="menu-item"
                    onClick={async () => {
                      setMenu(null)
                      await window.aime.saveSettings({ permission: key })
                    }}
                  >
                    <span style={{ width: 14 }}>{permission === key && <CheckIcon size={13} />}</span>
                    {PERMISSION_LABEL[key]}
                    <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-3)' }}>
                      {PERMISSION_HINT[key]}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ flex: 1 }} />

          <div style={{ position: 'relative' }}>
            <button className="chip" onClick={() => setMenu(menu === 'model' ? null : 'model')}>
              {model || '选择模型'}
              <ChevronDown size={11} />
            </button>
            {menu === 'model' && (
              <div className="menu" style={{ right: 0 }}>
                {models.map((item) => (
                  <button
                    key={item}
                    className="menu-item"
                    onClick={async () => {
                      setMenu(null)
                      await window.aime.saveSettings({ model: item })
                    }}
                  >
                    <span style={{ width: 14 }}>{model === item && <CheckIcon size={13} />}</span>
                    {item}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button className="icon-btn" title="技能" onClick={() => useApp.getState().setView('skills')}>
            <BoltIcon size={15} />
          </button>

          {running ? (
            <button className="send-btn stop" title="停止" onClick={() => window.aime.abortTask(task.id)}>
              <StopIcon size={13} />
            </button>
          ) : (
            <button
              className="send-btn"
              title="发送"
              disabled={!text.trim() && attachments.length === 0}
              onClick={send}
            >
              <SendIcon size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
