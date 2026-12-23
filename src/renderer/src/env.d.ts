import type {
  AppData,
  Assistant,
  Attachment,
  DatasetInfo,
  Employee,
  EngineEvent,
  KnowledgeItem,
  Message,
  PentestScope,
  PreviewPayload,
  Schedule,
  Settings,
  Skill,
  Space,
  Task
} from '../../shared/types'

declare global {
  interface Window {
    aime: {
      getState: () => Promise<AppData>
      createTask: (input: { spaceId?: string; assistantId?: string; employeeId?: string; title?: string }) => Promise<Task>
      sendTask: (input: { taskId: string; text: string; attachments?: Attachment[] }) => Promise<boolean>
      abortTask: (taskId: string) => Promise<void>
      approve: (input: { callId: string; approved: boolean }) => Promise<boolean>
      attachFiles: () => Promise<Attachment[]>
      attachPaths: (paths: string[]) => Promise<Attachment[]>
      readFile: (path: string) => Promise<PreviewPayload>
      deleteTask: (taskId: string) => Promise<void>
      renameTask: (input: { taskId: string; title: string }) => Promise<void>
      saveAssistant: (assistant: Assistant) => Promise<Assistant>
      deleteAssistant: (id: string) => Promise<void>
      saveEmployee: (employee: Employee) => Promise<Employee>
      deleteEmployee: (id: string) => Promise<void>
      addKnowledge: (item: Partial<KnowledgeItem>) => Promise<KnowledgeItem>
      importKnowledge: () => Promise<KnowledgeItem[]>
      deleteKnowledge: (id: string) => Promise<void>
      saveSkill: (skill: Skill) => Promise<void>
      deleteSkill: (id: string) => Promise<void>
      pickSkillImport: () => Promise<
        Array<{
          name: string
          description: string
          prompt: string
          source: string
          duplicate: boolean
          review: { level: 'ok' | 'warn' | 'block'; hits: string[] }
        }>
      >
      importSkills: (candidates: unknown[]) => Promise<{ imported: string[]; skipped: Array<{ name: string; reason: string }> }>
      saveSchedule: (schedule: Schedule) => Promise<void>
      runSchedule: (id: string) => Promise<Task | null>
      deleteSchedule: (id: string) => Promise<void>
      addSpace: () => Promise<Space | null>
      deleteSpace: (id: string) => Promise<void>
      saveSettings: (settings: Partial<Settings>) => Promise<Settings>
      testSettings: (settings: Partial<Settings>) => Promise<{ ok: boolean; message: string }>
      pentestCheckScope: (input: { scope: PentestScope; target: string }) =>
        Promise<{ allowed: boolean; reason: string; matched?: string }>
      pentestValidateScope: (scope: PentestScope) => Promise<{ ok: boolean; message: string }>
      pentestCreate: (input: { scope: PentestScope; title?: string }) =>
        Promise<{ ok: boolean; message?: string; taskId?: string; runId?: string }>
      pentestResume: (runId: string) => Promise<boolean>
      pentestDeleteRun: (runId: string) => Promise<void>
      pentestOpenReport: (runId: string) => Promise<boolean>
      pentestSetRetest: (input: {
        runId: string
        findingId: string
        verdict: 'still_reproducible' | 'fixed' | 'inconclusive'
        note?: string
        evidence?: string
      }) => Promise<{ ok: boolean; message?: string; status?: string }>
      policyInfo: () => Promise<{ defaultMode: string; redLines: string[]; note: string }>
      datasetList: () => Promise<DatasetInfo[]>
      datasetSearch: (query: string) => Promise<string>
      datasetImport: () => Promise<Array<{ ok: boolean; message: string; info?: DatasetInfo }>>
      datasetToggle: (input: { id: string; enabled: boolean }) => Promise<DatasetInfo[]>
      datasetRemove: (id: string) => Promise<DatasetInfo[]>
      toolArtifacts: () => Promise<string[]>
      cleanupArtifacts: () => Promise<{ removed: number; failed: string[] }>
      openPath: (target: string) => Promise<void>
      showItem: (target: string) => Promise<void>
      openExternal: (url: string) => Promise<void>
      appInfo: () => Promise<{ version: string; dataDir: string; cwd: string }>
      onEvent: (cb: (event: EngineEvent) => void) => () => void
      onState: (cb: (state: AppData) => void) => () => void
    }
  }
}

export {}
