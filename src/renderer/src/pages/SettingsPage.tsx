import { useEffect, useState } from 'react'
import type { DatasetInfo, Settings } from '../../../shared/types'
import { useApp } from '../store'
import { CheckIcon, FolderIcon } from '../components/Icons'

const PRESETS: Record<string, { label: string; baseURL: string; models: string[] }> = {
  bailian: {
    label: '阿里云百炼',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen3.8-max', 'qwen3.8-flash', 'deepseek-v4-pro']
  },
  deepseek: {
    label: 'DeepSeek',
    baseURL: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner']
  },
  openai: {
    label: 'OpenAI',
    baseURL: 'https://api.openai.com/v1',
    models: ['gpt-4.1', 'gpt-4.1-mini']
  }
}

export default function SettingsPage() {
  const data = useApp((s) => s.data)!
  const showToast = useApp((s) => s.showToast)
  const [draft, setDraft] = useState<Settings>({ ...data.settings })
  const [dirty, setDirty] = useState(false)

  // 别处改了模型/权限时同步过来，但不要打断正在编辑的内容
  useEffect(() => {
    if (!dirty) setDraft({ ...data.settings })
  }, [data.settings, dirty])
  const [testing, setTesting] = useState(false)
  const [info, setInfo] = useState<{ version: string; dataDir: string } | null>(null)
  const [policy, setPolicy] = useState<{ redLines: string[]; note: string } | null>(null)
  const [datasets, setDatasets] = useState<DatasetInfo[]>([])
  const [artifactCount, setArtifactCount] = useState(0)

  const refreshExtras = (): void => {
    void window.aime.policyInfo().then(setPolicy)
    void window.aime.datasetList().then(setDatasets)
    void window.aime.toolArtifacts().then((files) => setArtifactCount(files.length))
  }

  useEffect(() => {
    void window.aime.appInfo().then(setInfo)
    refreshExtras()
  }, [])

  const applyPreset = (key: keyof typeof PRESETS): void => {
    const preset = PRESETS[key]
    setDraft({ ...draft, provider: key as Settings['provider'], baseURL: preset.baseURL, models: preset.models, model: preset.models[0] })
  }

  return (
    <div className="page">
      <div className="page-inner" style={{ maxWidth: 640 }}>
        <div className="page-head">
          <h1>设置</h1>
          <div className="page-actions">
            <button
              className="btn primary"
              onClick={async () => {
                await window.aime.saveSettings(draft)
                setDirty(false)
                showToast('已保存')
              }}
            >
              保存
            </button>
          </div>
        </div>

        <div className="field">
          <label>你的称呼</label>
          <input
            className="input"
            value={draft.userName}
            onChange={(e) => { setDirty(true); setDraft({ ...draft, userName: e.target.value }) }}
          />
        </div>

        <div className="field">
          <label>模型服务</label>
          <div className="chip-list" style={{ marginBottom: 10 }}>
            {Object.entries(PRESETS).map(([key, preset]) => (
              <button
                key={key}
                className={'chip-option' + (draft.baseURL === preset.baseURL ? ' on' : '')}
                onClick={() => applyPreset(key)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <input
            className="input"
            style={{ marginBottom: 8 }}
            value={draft.baseURL}
            placeholder="https://…/v1"
            onChange={(e) => setDraft({ ...draft, baseURL: e.target.value })}
          />
          <input
            className="input"
            type="password"
            value={draft.apiKey}
            placeholder="API Key"
            onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
          />
          <div className="hint">Key 只保存在本机数据目录，不会外传。</div>
        </div>

        <div className="field">
          <label>模型</label>
          <input
            className="input"
            value={draft.model}
            onChange={(e) => setDraft({ ...draft, model: e.target.value })}
          />
          <input
            className="input"
            style={{ marginTop: 8 }}
            value={draft.models.join(', ')}
            placeholder="可选模型列表，用逗号分隔"
            onChange={(e) =>
              setDraft({ ...draft, models: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })
            }
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
            <button
              className="btn"
              disabled={testing}
              onClick={async () => {
                setTesting(true)
                const result = await window.aime.testSettings(draft)
                setTesting(false)
                showToast(result.message)
              }}
            >
              {testing ? '测试中…' : '测试连接'}
            </button>
            {testing && <span className="spin-row"><span className="spinner" />正在请求模型</span>}
          </div>
        </div>

        <div className="field">
          <label>执行策略</label>
          <div className="chip-list">
            {(
              [
                ['auto', '自动执行（默认）'],
                ['default', '谨慎模式'],
                ['readonly', '只读']
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={'chip-option' + (draft.permission === key ? ' on' : '')}
                onClick={() => setDraft({ ...draft, permission: key })}
              >
                {draft.permission === key && <CheckIcon size={12} />}
                {label}
              </button>
            ))}
          </div>
          <div className="hint">
            默认自动放行文件与命令操作，以及用于验证漏洞真实性的非破坏性 PoC；仅「谨慎模式」会逐条确认，只读模式拒绝改动。
            目标范围校验与下列红线在任何模式下都硬阻断。
          </div>
          {policy && (
            <div className="hint" style={{ marginTop: 8 }}>
              <strong>红线（始终拒绝）：</strong>{policy.redLines.join('、')}
            </div>
          )}
        </div>

        <div className="field">
          <label>轻量安全数据集</label>
          <div className="hint" style={{ marginBottom: 10 }}>
            安装包内置指纹规则、高价值 CVE 初筛、PoC 模板目录、裁剪字典与方法论语料（约 60KB）。
            完整清单、知识检索与 0.7 版本变化对照见左侧「安全数据集」。
          </div>
          <button className="btn sm" style={{ marginBottom: 10 }} onClick={() => useApp.getState().setView('datasets')}>
            打开数据集中心 →
          </button>
          {datasets.map((ds) => (
            <div className="row" key={ds.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '8px 10px', marginBottom: 6 }}>
              <div className="main-col">
                <div style={{ fontSize: 13 }}>{ds.name} <span className="sub" style={{ fontSize: 11 }}>· {ds.count} 条</span></div>
                <div className="sub" style={{ fontSize: 11 }}>{ds.license}</div>
              </div>
              {!ds.builtin && (
                <>
                  <button className="btn sm ghost" onClick={async () => {
                    const next = await window.aime.datasetToggle({ id: ds.id, enabled: !ds.enabled })
                    setDatasets(next)
                  }}>{ds.enabled ? '停用' : '启用'}</button>
                  <button className="btn sm ghost" onClick={async () => {
                    const next = await window.aime.datasetRemove(ds.id)
                    setDatasets(next)
                  }}>移除</button>
                </>
              )}
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
            <button className="btn sm" onClick={async () => {
              const results = await window.aime.datasetImport()
              const ok = results.filter((r) => r.ok).length
              showToast(results.length ? `导入 ${ok}/${results.length} 个；${results.filter((r) => !r.ok).map((r) => r.message).join('；')}` : '未选择文件')
              refreshExtras()
            }}>导入本地数据集</button>
            <button className="btn sm ghost" onClick={async () => {
              const res = await window.aime.cleanupArtifacts()
              setArtifactCount(0)
              showToast(`已清理 ${res.removed} 个测试探针文件`)
            }}>清理测试产物（{artifactCount}）</button>
          </div>
        </div>

        <div className="field">
          <label>数据目录</label>
          <div className="row" style={{ border: '1px solid var(--border)', borderRadius: 10 }}>
            <FolderIcon size={15} />
            <div className="main-col">
              <div className="sub" style={{ fontSize: 12 }}>{info?.dataDir}</div>
            </div>
            <button className="btn sm" onClick={() => info && window.aime.openPath(info.dataDir)}>
              打开
            </button>
          </div>
        </div>

        <div className="hint" style={{ marginTop: 20 }}>
          Aime {info?.version ?? '0.1.0'} · 所有会话与资料都保存在本机
        </div>
      </div>
    </div>
  )
}
