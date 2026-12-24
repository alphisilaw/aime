import { create } from 'zustand'
import type { AppData, ApprovalRequest, EngineEvent, Message, PreviewKind, Task } from '../../shared/types'

export type View = 'task' | 'pentest' | 'datasets' | 'assistants' | 'employees' | 'skills' | 'schedules' | 'library' | 'more' | 'settings'

export interface ConfirmState {
  title: string
  desc: string
  okText?: string
  danger?: boolean
}

export interface PreviewFile {
  id: string
  name: string
  path?: string
  kind: PreviewKind
  content: string
  dataUrl?: string
  url?: string
  data?: string
  legacy?: boolean
  size?: number
}

let previewSeq = 0

/** 把「路径」变成可预览的标签：读盘识别类型，失败给 toast */
export async function openPathPreview(path: string, nameHint?: string): Promise<void> {
  const clean = path.trim().replace(/^file:\/\/\//, '').replace(/^"|"$/g, '')
  if (!clean) return
  const result = await window.aime.readFile(clean)
  if (!result.ok || !result.file) {
    useApp.getState().showToast(result.message || '无法预览该文件')
    return
  }
  useApp.getState().openPreview({ ...result.file, name: nameHint || result.file.name })
}

interface State {
  data: AppData | null
  view: View
  activeTaskId: string | null
  previewOpen: boolean
  previewTabs: PreviewFile[]
  activePreviewId: string | null
  toast: string | null
  approval: ApprovalRequest | null
  confirmState: ConfirmState | null
  draft: string
  focusSeq: number

  init: () => Promise<void>
  handleEvent: (event: EngineEvent) => void
  setView: (view: View) => void
  openTask: (taskId: string) => void
  newTask: (input?: { assistantId?: string; employeeId?: string; spaceId?: string; title?: string; prompt?: string }) => Promise<string>
  deleteTask: (taskId: string) => Promise<void>
  renameTask: (taskId: string, title: string) => Promise<void>
  deleteAssistant: (id: string) => Promise<void>
  deleteEmployee: (id: string) => Promise<void>
  openPreview: (file: Omit<PreviewFile, 'id'>) => void
  closePreview: (id: string) => void
  activatePreview: (id: string) => void
  togglePreview: () => void
  showToast: (text: string) => void
  setDraft: (text: string, focus?: boolean) => void
  focusComposer: () => void
  resolveApproval: (approved: boolean, remember?: boolean) => Promise<void>
  askConfirm: (input: ConfirmState) => Promise<boolean>
  settleConfirm: (ok: boolean) => void
}

function patchTask(data: AppData, taskId: string, patch: (task: Task) => Task): AppData {
  const index = data.tasks.findIndex((t) => t.id === taskId)
  if (index < 0) return data
  const tasks = data.tasks.slice()
  tasks[index] = patch(tasks[index])
  return { ...data, tasks }
}

function patchMessage(task: Task, messageId: string, patch: (message: Message) => Message): Task {
  const index = task.messages.findIndex((m) => m.id === messageId)
  if (index < 0) return task
  const messages = task.messages.slice()
  messages[index] = patch(messages[index])
  return { ...task, messages }
}

/** 广播数据与本地状态合并时按 id 去重，避免同一任务出现两次 */
function normalize(data: AppData): AppData {
  const seen = new Set<string>()
  const tasks = data.tasks.filter((task) => {
    if (seen.has(task.id)) return false
    seen.add(task.id)
    return true
  })
  return tasks.length === data.tasks.length ? data : { ...data, tasks }
}

let toastTimer: ReturnType<typeof setTimeout> | null = null
let initialized = false
let confirmResolver: ((ok: boolean) => void) | null = null

export const useApp = create<State>((set, get) => ({
  data: null,
  view: 'task',
  activeTaskId: null,
  previewOpen: false,
  previewTabs: [],
  activePreviewId: null,
  toast: null,
  approval: null,
  confirmState: null,
  draft: '',
  focusSeq: 0,

  init: async () => {
    if (initialized) return
    initialized = true
    let data = await window.aime.getState()
    if (data.tasks.length === 0) {
      await window.aime.createTask({ title: '新任务' })
      data = await window.aime.getState()
    }
    set({ data: normalize(data), activeTaskId: data.tasks[0]?.id ?? null, focusSeq: 1 })
    window.aime.onState((next) => {
      set((state) => {
        const merged = normalize(next)
        const stillThere = merged.tasks.some((task) => task.id === state.activeTaskId)
        return {
          data: merged,
          activeTaskId: stillThere ? state.activeTaskId : merged.tasks[0]?.id ?? null
        }
      })
    })
    window.aime.onEvent((event) => get().handleEvent(event))
  },

  handleEvent: (event) => {
    set((state) => {
      if (!state.data) return state
      switch (event.type) {
        case 'user.message':
          return {
            data: patchTask(state.data, event.taskId, (task) => ({
              ...task,
              messages: task.messages.some((m) => m.id === event.message.id)
                ? task.messages
                : [...task.messages, event.message]
            }))
          }
        case 'task.status':
          return {
            data: patchTask(state.data, event.taskId, (task) => ({ ...task, status: event.status }))
          }
        case 'task.updated':
          return {
            data: patchTask(state.data, event.taskId, (task) => ({
              ...task,
              title: event.title ?? task.title
            }))
          }
        case 'assistant.start':
          return {
            data: patchTask(state.data, event.taskId, (task) => {
              if (task.messages.some((m) => m.id === event.messageId)) return task
              return {
                ...task,
                messages: [
                  ...task.messages,
                  {
                    id: event.messageId,
                    role: 'assistant' as const,
                    content: '',
                    createdAt: Date.now(),
                    toolCalls: []
                  }
                ]
              }
            })
          }
        case 'assistant.delta':
          return {
            data: patchTask(state.data, event.taskId, (task) =>
              patchMessage(task, event.messageId, (message) => ({
                ...message,
                content: message.content + event.text
              }))
            )
          }
        case 'assistant.thinking':
          return {
            data: patchTask(state.data, event.taskId, (task) =>
              patchMessage(task, event.messageId, (message) => ({
                ...message,
                reasoning: (message.reasoning ?? '') + event.text
              }))
            )
          }
        case 'tool.start':
          return {
            data: patchTask(state.data, event.taskId, (task) => {
              const last = task.messages[task.messages.length - 1]
              if (!last) return task
              if (last.toolCalls?.some((c) => c.id === event.call.id)) return task
              return patchMessage(task, last.id, (message) => ({
                ...message,
                toolCalls: [...(message.toolCalls ?? []), event.call]
              }))
            })
          }
        case 'tool.end': {
          // 写文件成功后自动在右侧打开预览（对齐 WorkBuddy 的文档体验）
          const written = state.data.tasks
            .find((t) => t.id === event.taskId)
            ?.messages.flatMap((m) => m.toolCalls ?? [])
            .find((c) => c.id === event.callId)
          if (written && event.ok && written.name === 'write_file') {
            try {
              const parsed = JSON.parse(written.args || '{}')
              if (parsed.path) void openPathPreview(parsed.path)
            } catch {
              /* 参数解析失败就不自动打开 */
            }
          }
          return {
            data: patchTask(state.data, event.taskId, (task) => {
              const messages = task.messages.map((message) => {
                if (!message.toolCalls?.some((c) => c.id === event.callId)) return message
                return {
                  ...message,
                  toolCalls: message.toolCalls.map((call) =>
                    call.id === event.callId
                      ? { ...call, ok: event.ok, result: event.result, endedAt: Date.now() }
                      : call
                  )
                }
              })
              return { ...task, messages }
            })
          }
        }
        case 'assistant.end':
          return {
            data: patchTask(state.data, event.taskId, (task) =>
              patchMessage(task, event.messageId, (message) => ({
                ...message,
                usage: event.usage ?? message.usage,
                durationMs: event.durationMs ?? message.durationMs,
                error: event.error ?? message.error
              }))
            )
          }
        case 'approval.request':
          return {
            approval: {
              taskId: event.taskId,
              callId: event.callId,
              tool: event.tool,
              args: event.args
            }
          }
        case 'pentest.stage':
        case 'pentest.update':
        case 'pentest.report': {
          // 发现库/阶段/报告在主进程落盘，异步重新拉取以保证 UI 与磁盘一致
          void window.aime.getState().then((next) => set({ data: normalize(next) }))
          if (event.type === 'pentest.report') {
            useApp.getState().showToast('渗透测试报告已生成')
          }
          return state
        }
        default:
          return state
      }
    })
  },

  setView: (view) => set({ view }),

  openTask: (taskId) =>
    set((state) => ({ activeTaskId: taskId, view: 'task', draft: '', focusSeq: state.focusSeq + 1 })),

  newTask: async (input) => {
    // 当前任务还是空白页时直接复用，避免连点产生一堆空任务
    const state = get()
    const current = state.data?.tasks.find((task) => task.id === state.activeTaskId)
    if (!input?.prompt && current && current.messages.length === 0 && state.view === 'task') {
      const switchedIdentity =
        (input?.assistantId && input.assistantId !== current.assistantId) ||
        (input?.employeeId && input.employeeId !== current.employeeId)
      if (switchedIdentity) {
        const task = await window.aime.createTask({
          spaceId: input?.spaceId ?? current.spaceId,
          assistantId: input?.assistantId,
          employeeId: input?.employeeId,
          title: input?.title || '新任务'
        })
        set({ activeTaskId: task.id, view: 'task', draft: '', focusSeq: state.focusSeq + 1 })
        return task.id
      }
      set({ draft: '', focusSeq: state.focusSeq + 1 })
      return current.id
    }

    const task = await window.aime.createTask({
      spaceId: input?.spaceId,
      assistantId: input?.assistantId,
      employeeId: input?.employeeId,
      title: input?.title || '新任务'
    })
    // 主进程已广播完整状态，这里只切活动任务，不重复插入
    set({ activeTaskId: task.id, view: 'task', draft: '', focusSeq: state.focusSeq + 1 })
    if (input?.prompt) await window.aime.sendTask({ taskId: task.id, text: input.prompt })
    return task.id
  },

  deleteTask: async (taskId) => {
    await window.aime.deleteTask(taskId)
    const state = get()
    if (state.activeTaskId === taskId) {
      const next = state.data?.tasks.find((task) => task.id !== taskId)
      set({ activeTaskId: next?.id ?? null })
    }
  },

  renameTask: async (taskId, title) => {
    const clean = title.trim()
    if (!clean) return
    await window.aime.renameTask({ taskId, title: clean })
  },

  deleteAssistant: async (id) => {
    await window.aime.deleteAssistant(id)
  },

  deleteEmployee: async (id) => {
    await window.aime.deleteEmployee(id)
  },

  openPreview: (file) =>
    set((state) => {
      // 同一文件复用已有标签并刷新内容，避免标签越开越多
      const key = file.path || file.name
      const existing = state.previewTabs.find((tab) => (tab.path || tab.name) === key)
      previewSeq += 1
      if (existing) {
        const tabs = state.previewTabs.map((tab) =>
          tab.id === existing.id ? { ...file, id: existing.id } : tab
        )
        return { previewTabs: tabs, activePreviewId: existing.id, previewOpen: true }
      }
      const id = `pv_${previewSeq}`
      return {
        previewTabs: [...state.previewTabs, { ...file, id }],
        activePreviewId: id,
        previewOpen: true
      }
    }),

  closePreview: (id) =>
    set((state) => {
      const tabs = state.previewTabs.filter((tab) => tab.id !== id)
      let active = state.activePreviewId
      if (active === id) active = tabs[tabs.length - 1]?.id ?? null
      return { previewTabs: tabs, activePreviewId: active, previewOpen: tabs.length > 0 }
    }),

  activatePreview: (id) => set({ activePreviewId: id, previewOpen: true }),

  togglePreview: () =>
    set((state) => {
      const next = !state.previewOpen
      // 关闭后重开时，若没有激活标签则默认取最后一个
      const active = state.activePreviewId ?? state.previewTabs[state.previewTabs.length - 1]?.id ?? null
      return { previewOpen: next, activePreviewId: active }
    }),

  showToast: (text) => {
    if (toastTimer) clearTimeout(toastTimer)
    set({ toast: text })
    toastTimer = setTimeout(() => set({ toast: null }), 2200)
  },

  setDraft: (text, focus) =>
    set((state) => ({ draft: text, focusSeq: focus ? state.focusSeq + 1 : state.focusSeq })),

  focusComposer: () => set((state) => ({ focusSeq: state.focusSeq + 1 })),

  askConfirm: (input) =>
    new Promise<boolean>((resolve) => {
      confirmResolver = resolve
      set({ confirmState: input })
    }),

  settleConfirm: (ok) => {
    set({ confirmState: null })
    const resolve = confirmResolver
    confirmResolver = null
    resolve?.(ok)
  },

  resolveApproval: async (approved, remember) => {
    const approval = get().approval
    if (!approval) return
    set({ approval: null })
    await window.aime.approve({ callId: approval.callId, approved })
    if (remember && approved) await window.aime.saveSettings({ permission: 'auto' })
  }
}))

export function activeTask(state: State): Task | null {
  if (!state.data || !state.activeTaskId) return null
  return state.data.tasks.find((t) => t.id === state.activeTaskId) ?? null
}
