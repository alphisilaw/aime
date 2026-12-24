import { useEffect, useState } from 'react'
import { activeTask, useApp } from './store'
import Sidebar from './components/Sidebar'
import ChatView from './components/ChatView'
import Composer from './components/Composer'
import RightPanel from './components/RightPanel'
import ApprovalDialog from './components/ApprovalDialog'
import ConfirmDialog from './components/ConfirmDialog'
import SearchPalette from './components/SearchPalette'
import AssistantsPage from './pages/AssistantsPage'
import EmployeesPage from './pages/EmployeesPage'
import SkillsPage from './pages/SkillsPage'
import SchedulesPage from './pages/SchedulesPage'
import LibraryPage from './pages/LibraryPage'
import MorePage from './pages/MorePage'
import SettingsPage from './pages/SettingsPage'
import PentestPage from './pages/PentestPage'
import DatasetsPage from './pages/DatasetsPage'
import { AimeMark, PanelRightIcon, SearchIcon, ShareIcon } from './components/Icons'

export default function App() {
  const data = useApp((s) => s.data)
  const view = useApp((s) => s.view)
  const init = useApp((s) => s.init)
  const previewOpen = useApp((s) => s.previewOpen)
  const togglePreview = useApp((s) => s.togglePreview)
  const newTask = useApp((s) => s.newTask)
  const task = useApp(activeTask)
  const toast = useApp((s) => s.toast)
  const showToast = useApp((s) => s.showToast)
  const [searching, setSearching] = useState(false)

  useEffect(() => {
    void init()
  }, [init])

  // 全局快捷键
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        void newTask()
      }
      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        useApp.getState().focusComposer()
      }
      if (mod && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setSearching(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [newTask])

  if (!data) {
    return (
      <div className="boot">
        <span className="spinner" />
        正在启动 Aime…
      </div>
    )
  }

  const copyTranscript = async (): Promise<void> => {
    if (!task) {
      showToast('当前没有可复制的对话')
      return
    }
    const lines = task.messages.map((message) => {
      const who = message.role === 'user' ? '我' : 'Aime'
      return `${who}：${message.content}`
    })
    try {
      await navigator.clipboard.writeText(`# ${task.title}\n\n${lines.join('\n\n')}`)
      showToast('对话已复制到剪贴板')
    } catch {
      showToast('复制失败，请稍后再试')
    }
  }

  return (
    <div className="app">
      <Sidebar />

      <div className="main">
        <div className="topbar drag">
          {view === 'task' && task && <span className="task-title">{task.title}</span>}
          <div className="spacer" />
          <div className="topbar-actions no-drag">
            <button className="icon-btn" title="搜索任务（Ctrl+F）" onClick={() => setSearching(true)}>
              <SearchIcon size={15} />
            </button>
            <button className="icon-btn" title="复制对话" onClick={() => void copyTranscript()}>
              <ShareIcon size={15} />
            </button>
            <button
              className={'icon-btn' + (previewOpen ? ' active' : '')}
              title="预览面板"
              onClick={togglePreview}
            >
              <PanelRightIcon size={15} />
            </button>
          </div>
        </div>

        {view === 'task' && (
          <div className="view">
            {task ? (
              <>
                <ChatView task={task} />
                <Composer task={task} />
              </>
            ) : (
              <div className="empty">
                <div className="glyph">
                  <AimeMark size={26} />
                </div>
                <h2>还没有打开的任务</h2>
                <p>新建一个任务，我会在你的工作空间里直接把事情做完。</p>
                <button className="btn primary" onClick={() => void newTask()}>
                  新建任务
                </button>
              </div>
            )}
          </div>
        )}

        {view === 'pentest' && <PentestPage />}
        {view === 'datasets' && <DatasetsPage />}
        {view === 'assistants' && <AssistantsPage />}
        {view === 'employees' && <EmployeesPage />}
        {view === 'skills' && <SkillsPage />}
        {view === 'schedules' && <SchedulesPage />}
        {view === 'library' && <LibraryPage />}
        {view === 'more' && <MorePage />}
        {view === 'settings' && <SettingsPage />}
      </div>

      {previewOpen && <RightPanel />}
      {searching && <SearchPalette onClose={() => setSearching(false)} />}
      <ApprovalDialog />
      <ConfirmDialog />
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
