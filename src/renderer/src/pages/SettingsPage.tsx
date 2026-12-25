import { useEffect, useState } from 'react'
import type { DatasetInfo, Settings } from '../../../shared/types'
import { DEFAULT_PENTEST_POLICY, STRICT_PENTEST_POLICY, type PentestPolicy } from '../../../shared/pentest-policy'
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

  const pol: PentestPolicy = { ...DEFAULT_PENTEST_POLICY, ...(draft.pentestPolicy ?? {}) }
  const setPol = (patch: Partial<PentestPolicy>): void => {
    setDirty(true)
    setDraft({ ...draft, pentestPolicy: { ...pol, ...patch } })
  }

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
          </div>
        </div>

        <div className="field">
          <label>测试边界与限制（可配置）</label>
          <div className="hint" style={{ marginBottom: 10 }}>
            默认只拦下方 7 类破坏性红线，其余全部放开：自动跟随跳转、主动发现子域名与关联域名、自由探测目标。
            如需限定目标范围，按需开启对应约束。
          </div>
          <div className="chip-list" style={{ marginBottom: 10 }}>
            <button className={'chip-option' + (!pol.enforceScope ? ' on' : '')} onClick={() => setPol(DEFAULT_PENTEST_POLICY)}>
              {!pol.enforceScope && <CheckIcon size={12} />}
              宽松（默认）
            </button>
            <button className={'chip-option' + (pol.enforceScope ? ' on' : '')} onClick={() => setPol(STRICT_PENTEST_POLICY)}>
              {pol.enforceScope && <CheckIcon size={12} />}
              严格（恢复旧边界）
            </button>
          </div>

          {([
            ['enforceScope', '启用目标边界约束', '开启后仅允许起始目标及其子域，并做 DNS 解析后私有 IP 复检；默认关闭'],
            ['followRedirects', '自动跟随 3xx 跳转', '跟随重定向到最终落地页继续探测'],
            ['autoFollowRelated', '主动探测子域名与关联域名', '在 recon 阶段引导 Agent 调用 subdomain_probe / link_discover 扩张资产'],
            ['allowMutationMethods', '允许 POST / PUT / PATCH 验证请求', '用于表单注入、接口未授权、API 漏洞等非破坏性 PoC'],
            ['allowDeleteMethod', '允许 DELETE 请求', '可能改变目标数据，默认关闭'],
            ['allowPrivateCallback', '允许私网 / 回环回显地址', '适用于本地靶标与自建 DNSLog 回显']
          ] as Array<[keyof PentestPolicy, string, string]>).map(([key, label, desc]) => (
            <label className="check-row" key={key} style={{ marginBottom: 4 }}>
              <input type="checkbox" checked={!!pol[key]} onChange={(e) => setPol({ [key]: e.target.checked })} />
              <span><strong>{label}</strong><span className="sub"> · {desc}</span></span>
            </label>
          ))}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
            <label className="check-row" style={{ flex: 1, minWidth: 140 }}>
              <span>最大跳转跳数</span>
              <input className="input" type="number" min={0} max={15} style={{ width: 68 }}
                value={pol.maxRedirects} onChange={(e) => setPol({ maxRedirects: Number(e.target.value) })} />
            </label>
            <label className="check-row" style={{ flex: 1, minWidth: 140 }}>
              <span>子域字典上限</span>
              <input className="input" type="number" min={10} max={5000} style={{ width: 78 }}
                value={pol.subdomainLimit} onChange={(e) => setPol({ subdomainLimit: Number(e.target.value) })} />
            </label>
            <label className="check-row" style={{ flex: 1, minWidth: 140 }}>
              <span>单轮最大步数</span>
              <input className="input" type="number" min={10} max={120} style={{ width: 68 }}
                value={pol.maxSteps} onChange={(e) => setPol({ maxSteps: Number(e.target.value) })} />
            </label>
            <label className="check-row" style={{ flex: 1, minWidth: 140 }}>
              <span>最大续轮数</span>
              <input className="input" type="number" min={1} max={40} style={{ width: 68 }}
                value={pol.maxTurns} onChange={(e) => setPol({ maxTurns: Number(e.target.value) })} />
            </label>
          </div>

          {policy && (
            <div className="hint" style={{ marginTop: 10 }}>
              <strong>基础红线（唯一始终生效的限制，不可关闭）：</strong>{policy.redLines.join('、')}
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
