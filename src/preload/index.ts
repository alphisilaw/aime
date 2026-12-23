import { contextBridge, ipcRenderer } from 'electron'

const api = {
  getState: () => ipcRenderer.invoke('state:get'),

  createTask: (input: { spaceId?: string; assistantId?: string; employeeId?: string; title?: string }) =>
    ipcRenderer.invoke('task:create', input),
  sendTask: (input: { taskId: string; text: string; attachments?: unknown[] }) =>
    ipcRenderer.invoke('task:send', input),
  abortTask: (taskId: string) => ipcRenderer.invoke('task:abort', taskId),
  approve: (input: { callId: string; approved: boolean }) => ipcRenderer.invoke('task:approve', input),
  attachFiles: () => ipcRenderer.invoke('file:attach'),
  attachPaths: (paths: string[]) => ipcRenderer.invoke('file:attach-path', paths),
  readFile: (path: string) => ipcRenderer.invoke('file:read', path),
  deleteTask: (taskId: string) => ipcRenderer.invoke('task:delete', taskId),
  renameTask: (input: { taskId: string; title: string }) => ipcRenderer.invoke('task:rename', input),

  saveAssistant: (assistant: unknown) => ipcRenderer.invoke('assistant:save', assistant),
  deleteAssistant: (id: string) => ipcRenderer.invoke('assistant:delete', id),

  saveEmployee: (employee: unknown) => ipcRenderer.invoke('employee:save', employee),
  deleteEmployee: (id: string) => ipcRenderer.invoke('employee:delete', id),

  addKnowledge: (item: unknown) => ipcRenderer.invoke('knowledge:add', item),
  importKnowledge: () => ipcRenderer.invoke('knowledge:import'),
  deleteKnowledge: (id: string) => ipcRenderer.invoke('knowledge:delete', id),

  saveSkill: (skill: unknown) => ipcRenderer.invoke('skill:save', skill),
  deleteSkill: (id: string) => ipcRenderer.invoke('skill:delete', id),
  pickSkillImport: () => ipcRenderer.invoke('skill:pickImport'),
  importSkills: (candidates: unknown[]) => ipcRenderer.invoke('skill:import', candidates),

  saveSchedule: (schedule: unknown) => ipcRenderer.invoke('schedule:save', schedule),
  runSchedule: (id: string) => ipcRenderer.invoke('schedule:run', id),
  deleteSchedule: (id: string) => ipcRenderer.invoke('schedule:delete', id),

  addSpace: () => ipcRenderer.invoke('space:add'),
  deleteSpace: (id: string) => ipcRenderer.invoke('space:delete', id),

  saveSettings: (settings: unknown) => ipcRenderer.invoke('settings:save', settings),
  testSettings: (settings: unknown) => ipcRenderer.invoke('settings:test', settings),

  pentestCheckScope: (input: { scope: unknown; target: string }) =>
    ipcRenderer.invoke('pentest:checkScope', input),
  pentestValidateScope: (scope: unknown) => ipcRenderer.invoke('pentest:validateScope', scope),
  pentestCreate: (input: { scope: unknown; title?: string }) =>
    ipcRenderer.invoke('pentest:create', input),
  pentestResume: (runId: string) => ipcRenderer.invoke('pentest:resume', runId),
  pentestDeleteRun: (runId: string) => ipcRenderer.invoke('pentest:deleteRun', runId),
  pentestOpenReport: (runId: string) => ipcRenderer.invoke('pentest:openReport', runId),
  pentestSetRetest: (input: {
    runId: string
    findingId: string
    verdict: 'still_reproducible' | 'fixed' | 'inconclusive'
    note?: string
    evidence?: string
  }) => ipcRenderer.invoke('pentest:setRetest', input),

  policyInfo: () => ipcRenderer.invoke('policy:info'),
  datasetList: () => ipcRenderer.invoke('dataset:list'),
  datasetSearch: (query: string) => ipcRenderer.invoke('dataset:search', query),
  datasetImport: () => ipcRenderer.invoke('dataset:import'),
  datasetToggle: (input: { id: string; enabled: boolean }) => ipcRenderer.invoke('dataset:toggle', input),
  datasetRemove: (id: string) => ipcRenderer.invoke('dataset:remove', id),
  toolArtifacts: () => ipcRenderer.invoke('tools:artifacts'),
  cleanupArtifacts: () => ipcRenderer.invoke('tools:cleanupArtifacts'),

  openPath: (target: string) => ipcRenderer.invoke('shell:openPath', target),
  showItem: (target: string) => ipcRenderer.invoke('shell:showItem', target),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  appInfo: () => ipcRenderer.invoke('app:info'),

  onEvent: (callback: (event: unknown) => void) => {
    const handler = (_e: unknown, payload: unknown): void => callback(payload)
    ipcRenderer.on('aime:event', handler)
    return () => ipcRenderer.removeListener('aime:event', handler)
  },
  onState: (callback: (state: unknown) => void) => {
    const handler = (_e: unknown, payload: unknown): void => callback(payload)
    ipcRenderer.on('aime:state', handler)
    return () => ipcRenderer.removeListener('aime:state', handler)
  }
}

contextBridge.exposeInMainWorld('aime', api)

export type AimeApi = typeof api
