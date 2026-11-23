import { useEffect, useRef, useState } from 'react'
import type { Message, Task, ToolCallRecord } from '../../../shared/types'
import { openPathPreview, useApp } from '../store'
import Markdown from './Markdown'
import { AimeMark, BoltIcon, ChevronDown, ChevronRight, CheckIcon, FileIcon, FolderIcon, SearchIcon } from './Icons'

const TOOL_LABEL: Record<string, string> = {
  load_skill: '加载技能',
  list_dir: '列目录',
  read_file: '读文件',
  write_file: '写文件',
  search_files: '搜索文件',
  run_command: '运行命令',
  knowledge_search: '查资料',
  memory_write: '记一笔',
  memory_recall: '回忆'
}

function ToolCard({ call }: { call: ToolCallRecord }) {
  const [open, setOpen] = useState(false)
  const running = call.result === undefined

  let brief = call.args
  let target = ''
  try {
    const parsed = JSON.parse(call.args || '{}')
    brief = parsed.path || parsed.command || parsed.query || parsed.key || call.args
    target = parsed.path || ''
  } catch {
    /* 保留原始参数 */
  }

  const canPreview = Boolean(target) && call.result !== undefined && call.name !== 'run_command'
  const isDoc = /\.(md|markdown|txt|json|csv|html?|xml|ts|tsx|js|py|css|sql|log|ya?ml|png|jpe?g|gif|webp|bmp|svg|ico)$/i.test(target)

  return (
    <div className="tool-call">
      <div className="tool-call-head" onClick={() => setOpen((v) => !v)}>
        {running ? (
          <span className="spinner" />
        ) : call.ok === false ? (
          <span className="bad-dot" />
        ) : (
          <CheckIcon size={12} />
        )}
        <span className="tool-name">{TOOL_LABEL[call.name] ?? call.name}</span>
        <span className="tool-args">{String(brief ?? '').slice(0, 160)}</span>
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
      </div>
      {open && (
        <div className="tool-call-body">
          {call.result ?? '执行中…'}
          {canPreview && (
            <button
              className="btn sm ghost"
              style={{ marginTop: 8 }}
              onClick={(e) => {
                e.stopPropagation()
                void openPathPreview(target)
              }}
            >
              {isDoc ? '在右侧打开' : '在右侧预览'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function AssistantMessage({ message, name }: { message: Message; name: string }) {
  const thinking = !message.content && !message.toolCalls?.length && !message.error && message.durationMs === undefined
  return (
    <div className="msg-wrap">
      <div className="msg-assistant">
        <div className="msg-head">
          <AimeMark size={16} />
          <span className="name">{name}</span>
          <span className="meta">
            {thinking ? '正在思考…' : message.durationMs ? `已消耗 ${(message.durationMs / 1000).toFixed(1)}s` : ''}
          </span>
        </div>

        {message.reasoning && (
          <details className="thinking-wrap">
            <summary>思考过程</summary>
            <div className="thinking">{message.reasoning}</div>
          </details>
        )}

        {message.toolCalls?.map((call) => <ToolCard key={call.id} call={call} />)}

        {message.content && (
          <div className="msg-body">
            <Markdown text={message.content} />
          </div>
        )}
      </div>
    </div>
  )
}

export default function ChatView({ task }: { task: Task }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const data = useApp((s) => s.data)
  const setDraft = useApp((s) => s.setDraft)
  const employee = task.employeeId ? (data?.employees ?? []).find((e) => e.id === task.employeeId) : undefined
  const assistant = data?.assistants.find((a) => a.id === task.assistantId)
  const name = employee?.name ?? assistant?.name ?? 'Aime'
  const roleLine = employee ? `${employee.title}${employee.department ? ` · ${employee.department}` : ''}` : assistant?.role

  const lastMessage = task.messages[task.messages.length - 1]
  const tail = lastMessage ? lastMessage.content.length + (lastMessage.toolCalls?.length ?? 0) : 0

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [task.id, task.messages.length, tail])

  if (task.messages.length === 0) {
    const suggestions = [
      { title: '整理这份资料', prompt: '把资料库里的文档提炼成一页要点，标明出处。', Icon: FileIcon },
      { title: '看看这个项目', prompt: '读一下当前工作空间，讲清整体结构、技术栈和入口文件。', Icon: FolderIcon },
      { title: '写一份周报', prompt: '帮我写一份周报，按成果、问题、下阶段计划三段组织。', Icon: BoltIcon },
      { title: '做个对比分析', prompt: '帮我做一个对比分析，用表格给结论。', Icon: SearchIcon }
    ]
    return (
      <div className="chat">
        <div className="empty">
          <div className="glyph">
            <AimeMark size={26} />
          </div>
          <h2>今天想让我做点什么？</h2>
          <p>
            {employee
              ? `当前员工：${employee.name} · ${roleLine}`
              : assistant
                ? `当前助理：${assistant.name} · ${assistant.role}`
                : '我可以读写你电脑上的文件、执行命令、查资料库，然后直接把结果交给你。'}
          </p>
          <div className="grid" style={{ maxWidth: 620, width: '100%', marginTop: 8 }}>
            {suggestions.map((item) => (
              <div
                key={item.title}
                className="card"
                onClick={() => setDraft(item.prompt, true)}
              >
                <div className="card-title">
                  <span className="card-emoji">
                    <item.Icon size={14} />
                  </span>
                  {item.title}
                </div>
                <div className="card-desc">{item.prompt}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="chat">
      <div className="messages" ref={scrollRef}>
        {task.messages.map((message) =>
          message.role === 'user' ? (
            <div className="msg-wrap" key={message.id}>
              <div className="msg-user">
                <div>
                  {message.attachments && message.attachments.length > 0 && (
                    <div className="bubble-attach">
                      {message.attachments.map((file) => (
                        <button
                          className="attach-chip clickable"
                          key={file.id}
                          title={`点击在右侧打开 ${file.path}`}
                          onClick={() => void openPathPreview(file.path, file.name)}
                        >
                          <FileIcon size={12} />
                          <span className="n">{file.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {message.content && <div className="bubble">{message.content}</div>}
                </div>
              </div>
            </div>
          ) : (
            <AssistantMessage key={message.id} message={message} name={name} />
          )
        )}
        <div style={{ height: 12 }} />
      </div>
    </div>
  )
}
