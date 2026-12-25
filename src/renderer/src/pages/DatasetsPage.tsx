import { useEffect, useMemo, useState } from 'react'
import type { DatasetInfo } from '../../../shared/types'
import { useApp } from '../store'
import { SearchIcon } from '../components/Icons'

const KIND_LABEL: Record<DatasetInfo['kind'], string> = {
  fingerprints: '指纹规则',
  cve: 'CVE 情报',
  poc: 'PoC 目录',
  wordlists: '裁剪字典',
  methodology: '方法论',
  custom: '自定义导入'
}

const QUICK_TERMS = ['Spring', 'log4j', 'CVE-2026', 'SQLi', 'XSS', 'actuator', '0day', 'SSRF', 'wordpress']

const VERSION_DIFF = [
  ['执行策略', '逐条审批弹窗，仅只读探针', '默认自动执行；非破坏性 PoC 直接放行；7 类红线硬阻断'],
  ['漏洞验证', '只读探测，不做 PoC', '10 类非破坏性 PoC 引擎 + 独立复核 + 证据溯源'],
  ['专业链路', '端口/目录/指纹/发现', '指纹 → 官方漏洞适用性矩阵 → PoC 验证 → 无公开洞则源码审计挖 0day'],
  ['安全数据集', '无', '0.7.2 内置 46,024 条（NVD/KEV/EPSS/nuclei 索引/SecLists 裁剪），可检索、导入、启停'],
  ['限制与跟随', 'Scope 硬拦截、不跟跳转、只测起始域', '仅 7 类破坏性红线；默认跟随跳转/子域/关联域，边界约束可在设置中按需开启']
]

export default function DatasetsPage() {
  const showToast = useApp((s) => s.showToast)
  const setView = useApp((s) => s.setView)
  const [datasets, setDatasets] = useState<DatasetInfo[]>([])
  const [artifactCount, setArtifactCount] = useState(0)
  const [query, setQuery] = useState('')
  const [result, setResult] = useState('')
  const [searching, setSearching] = useState(false)

  const refresh = async (): Promise<void> => {
    const [list, artifacts] = await Promise.all([
      window.aime.datasetList(),
      window.aime.toolArtifacts()
    ])
    setDatasets(list)
    setArtifactCount(artifacts.length)
  }

  useEffect(() => {
    void refresh()
  }, [])

  const stats = useMemo(() => {
    const builtin = datasets.filter((d) => d.builtin)
    const custom = datasets.filter((d) => !d.builtin)
    return {
      builtin: builtin.length,
      custom: custom.length,
      entries: datasets.filter((d) => d.enabled).reduce((n, d) => n + d.count, 0),
      enabled: datasets.filter((d) => d.enabled).length
    }
  }, [datasets])

  const runSearch = async (q: string): Promise<void> => {
    const text = q.trim()
    setQuery(text)
    if (!text) {
      setResult('')
      return
    }
    setSearching(true)
    try {
      setResult(await window.aime.datasetSearch(text))
    } finally {
      setSearching(false)
    }
  }

  return (
    <div className="page-scroll">
      <div className="page-inner">
        <div className="page-head">
          <div>
            <h1>安全数据集</h1>
            <p className="page-desc">
              0.7.2 万条级轻量安全数据：NVD、CISA KEV/EPSS、nuclei 检测规则索引与 SecLists 裁剪字典，
              共 46,024 条（约 9MB），直接支撑指纹识别、CVE 优先级排序与非破坏性 PoC 验证。
            </p>
          </div>
          <button className="btn sm ghost" onClick={() => setView('settings')}>执行策略与红线 →</button>
        </div>

        <div className="ds-diff-card">
          <div className="ds-card-title">0.6.1 → 0.8.0 版本变化对照</div>
          <table className="ds-diff-table">
            <thead>
              <tr><th>维度</th><th>0.6.1</th><th>0.8.0（当前）</th></tr>
            </thead>
            <tbody>
              {VERSION_DIFF.map(([dim, before, after]) => (
                <tr key={dim}>
                  <td className="ds-dim">{dim}</td>
                  <td className="ds-old">{before}</td>
                  <td className="ds-new">{after}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="ds-diff-link" onClick={() => setView('pentest')}>
            前往渗透测试页查看 PoC 验证与适用性矩阵 →
          </button>
        </div>

        <div className="ds-stats">
          <div className="ds-stat"><b>{stats.builtin}</b><span>内置数据包</span></div>
          <div className="ds-stat"><b>{stats.entries}</b><span>已启用条目</span></div>
          <div className="ds-stat"><b>{stats.custom}</b><span>自定义导入</span></div>
          <div className="ds-stat"><b>{stats.enabled}/{datasets.length}</b><span>启用 / 总数</span></div>
        </div>

        <div className="ds-block">
          <div className="ds-card-title">知识检索</div>
          <div className="ds-search-row">
            <SearchIcon size={15} />
            <input
              className="ds-search-input"
              placeholder="检索 CVE、组件指纹、PoC 模板、方法论或自定义数据集…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void runSearch(query) }}
            />
            <button className="btn sm" disabled={searching} onClick={() => void runSearch(query)}>
              {searching ? '检索中…' : '检索'}
            </button>
          </div>
          <div className="ds-quick">
            {QUICK_TERMS.map((t) => (
              <button key={t} className="ds-chip" onClick={() => void runSearch(t)}>{t}</button>
            ))}
          </div>
          {result && <pre className="ds-result">{result}</pre>}
        </div>

        <div className="ds-block">
          <div className="ds-card-title">数据包清单</div>
          <div className="ds-list">
            {datasets.map((ds) => (
              <div className="ds-item" key={ds.id}>
                <div className="ds-item-main">
                  <div className="ds-item-name">
                    {ds.name}
                    <span className="ds-kind">{KIND_LABEL[ds.kind]}</span>
                    <span className="ds-count">{ds.count} 条</span>
                    {!ds.enabled && <span className="ds-off">已停用</span>}
                  </div>
                  <div className="ds-item-sub">{ds.source} · {ds.license}</div>
                </div>
                {!ds.builtin && (
                  <div className="ds-item-actions">
                    <button className="btn sm ghost" onClick={async () => {
                      const next = await window.aime.datasetToggle({ id: ds.id, enabled: !ds.enabled })
                      setDatasets(next)
                    }}>{ds.enabled ? '停用' : '启用'}</button>
                    <button className="btn sm ghost" onClick={async () => {
                      const next = await window.aime.datasetRemove(ds.id)
                      setDatasets(next)
                      showToast('已移除自定义数据集')
                    }}>移除</button>
                  </div>
                )}
                {ds.builtin && <span className="ds-builtin-tag">内置</span>}
              </div>
            ))}
          </div>
          <div className="ds-actions">
            <button className="btn sm" onClick={async () => {
              const results = await window.aime.datasetImport()
              const ok = results.filter((r) => r.ok).length
              showToast(results.length
                ? `导入 ${ok}/${results.length} 个；${results.filter((r) => !r.ok).map((r) => r.message).join('；')}`
                : '未选择文件')
              void refresh()
            }}>导入本地数据集（≤4MB）</button>
            <button className="btn sm ghost" onClick={async () => {
              const res = await window.aime.cleanupArtifacts()
              setArtifactCount(0)
              showToast(`已清理 ${res.removed} 个测试探针文件`)
            }}>清理测试产物（{artifactCount}）</button>
          </div>
        </div>

        <div className="ds-note">
          <strong>数据策略</strong>：主仓仅放代码与 46,024 条结构化轻量索引（约 9MB，由 <code>scripts/build-datasets.mjs</code> 从公开权威源可复现构建，逐文件 SHA-256 见 MANIFEST.json）；
          只收 MIT / Apache-2.0 / 公共领域源，不含利用载荷与恶意样本；88GB 级重资产外置，不进入 Git。导入前自动扫描私钥、API Key 与可执行代码。
        </div>
      </div>
    </div>
  )
}
