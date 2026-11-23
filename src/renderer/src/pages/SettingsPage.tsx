import { useEffect, useState } from 'react'
import type { Settings } from '../../../shared/types'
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

  useEffect(() => {
    void window.aime.appInfo().then(setInfo)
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
          <label>权限模式</label>
          <div className="chip-list">
            {(
              [
                ['default', '执行前确认'],
                ['auto', '全自动'],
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
          <div className="hint">执行前确认：写文件、跑命令会先问你；全自动不拦截；只读模式一律拒绝改动。</div>
          {draft.permission === 'default' && (
            <label className="check-row" style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                checked={!!draft.autoApproveRecon}
                onChange={(e) => setDraft({ ...draft, autoApproveRecon: e.target.checked })}
              />
              <span>自动放行信息收集类命令（ping、端口扫描、目录列举等只读操作）</span>
            </label>
          )}
          {draft.permission === 'default' && draft.autoApproveRecon && (
            <div className="hint" style={{ marginTop: 6 }}>
              已开启分级：只读信息收集自动执行，口令爆破、漏洞利用等攻击性命令仍会弹窗确认。
            </div>
          )}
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
