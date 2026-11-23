import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store'
import Modal from './Modal'

export default function SearchPalette({ onClose }: { onClose: () => void }) {
  const data = useApp((s) => s.data)
  const openTask = useApp((s) => s.openTask)
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const results = useMemo(() => {
    const tasks = data?.tasks ?? []
    const keyword = query.trim().toLowerCase()
    const list = keyword
      ? tasks.filter((task) => {
          if (task.title.toLowerCase().includes(keyword)) return true
          return task.messages.some((message) => message.content.toLowerCase().includes(keyword))
        })
      : tasks
    return list.slice(0, 30)
  }, [data, query])

  return (
    <Modal title="搜索任务" onClose={onClose} width={560}>
      <input
        ref={inputRef}
        className="input"
        value={query}
        placeholder="输入任务标题或对话内容"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results[0]) {
            openTask(results[0].id)
            onClose()
          }
        }}
      />
      <div className="search-list">
        {results.length === 0 && <div className="empty-hint">没有匹配的任务</div>}
        {results.map((task) => {
          const hit = task.messages.find((message) =>
            message.content.toLowerCase().includes(query.trim().toLowerCase())
          )
          return (
            <button
              key={task.id}
              className="search-row"
              onClick={() => {
                openTask(task.id)
                onClose()
              }}
            >
              <div className="t">{task.title || '新任务'}</div>
              <div className="sub">
                {hit ? hit.content.slice(0, 90) : `${task.messages.length} 条消息`} ·{' '}
                {new Date(task.updatedAt || task.createdAt).toLocaleString('zh-CN')}
              </div>
            </button>
          )
        })}
      </div>
    </Modal>
  )
}
