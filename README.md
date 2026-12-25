# Aime

装在电脑上的通用 AI Agent。自研桌面应用，界面与交互对齐 WorkBuddy，能力底座参考 DeepSeek Harness 的架构思想（工具注册、插件化装配），代码为本项目独立实现。

## 形态

- Windows 桌面应用（Electron + React + TypeScript）
- 全部数据存本机：`%APPDATA%\aime\aime-data.json`
- 安装包：`release/Aime-Setup-0.8.0.exe`（v0.8.0）

## 功能

| 模块 | 说明 |
|---|---|
| 任务 | 多任务并行，每任务独立上下文，侧栏实时状态；双击改名，空白任务不重复新建 |
| 虚拟员工 | 独立 Agent 个体：岗位、工作说明书、技能、资料、专属空间与模型；可派活、停用/恢复、查看名下任务、删除 |
| 助理 | 具名身份：职责、指令、绑定资料、专属模型 |
| 专家技能连接器 | 可开关的工作方法，启用后进入每次对话的系统设定；支持从 SKILL.md 文件导入（含注入审查），长方法论走「技能目录 + load_skill 按需加载」路由，不撑爆上下文 |
| 安全技能包 | 内置 5 个安全测试技能：渗透测试工作流 / Web 安全核查 / 代码安全审计 / 应急响应 / 基线核查（默认关闭，启用即生效，仅限授权目标使用） |
| 渗透测试子系统 | 独立模式：主动跟随链路「子域名/关联域名发现 → 跳转跟随 → 资产指纹 → 官方漏洞适用性矩阵 → 非破坏性 PoC 验证 → 无公开洞则源码审计 → 独立复核 → 报告」；结构化工具 + 可配置边界（默认仅 7 类破坏性红线）+ 证据门禁（`toolCallId` 溯源）+ 发现库断点续跑 + 结构化报告 |
| 定时任务 | 按日/周/定点自动开任务并执行 |
| 资料库 | 导入本地文件或粘贴文本，参与检索 |
| 轻量安全数据集 | 内置 46,024 条结构化安全数据（约 9MB）：NVD/KEV/EPSS 情报、nuclei 检测规则元数据索引、SecLists 裁剪字典、指纹规则与 PoC 目录、方法论；支持导入合规轻量数据集（≤4MB），参与对话与渗透检索；详见 [DATASETS.md](./DATASETS.md) |
| 空间 | 绑定本地目录，Agent 的文件与命令以此为工作目录 |
| 附件 | 选择或拖入文件，文本类直接进上下文，随消息一起发送 |
| 执行策略 | 默认「自动执行」：文件/命令与非破坏性 PoC 自动放行，不留审批弹窗；仅病毒木马、WebShell、数据破坏、DoS、横向移动、凭据外带、持久化等红线硬阻断。可选「谨慎模式」逐条确认、「只读」模式 |
| 右侧预览 | 多标签预览：对话附件、路径链接、工具结果、资料库条目均可点开，写文件成功自动打开 |
| 检索与分享 | Ctrl+F 搜任务与对话内容；一键复制当前对话 |

### 0.7.0 / 0.7.1 / 0.7.2 / 0.7.3 / 0.8.0 专业实战版（新增）

0.8.0 自由跟随与可配置限制：默认只保留 7 类破坏性红线（病毒木马、WebShell、破坏数据、DoS/DDoS、横向移动、凭据外带、持久化），取消目标边界硬拦截；`http_probe` 自动跟随 3xx 并放开 POST/PUT/PATCH，新增 `subdomain_probe`（子域名发现）与 `link_discover`（页面链接、子域与关联域名抽取），启动即从 recon 开始；所有边界约束改为「设置 → 测试边界与限制」中的可配置开关（含一键宽松/严格预设、最大步数与续轮数）。`scope_check` 变为可选工具，不再作为探测前置门禁。

0.7.3 任务中止可靠性修复：启动时把上次异常退出残留的 `running` 状态自动校正为 `aborted`；「停止」改为幂等兜底并立即落盘；`run_command` 子进程绑定中止信号，停止或退出时连进程树一起终止；渗透页新增运行中「停止」按钮，已中止运行可直接「续跑」。

0.7.1 可见性补齐：侧栏显示版本标识，新增独立「安全数据集」入口与数据集中心页面（版本变化对照、统计、知识检索、数据包清单与导入、测试产物清理），设置页可一键跳转。

0.7.2 数据集扩容：由 224 条扩至 **46,024 条**（约 9MB），全部从 NVD、CISA KEV/EPSS（`jgamblin/KEV_EPSS`，Apache-2.0）、`nuclei-templates`（MIT，仅元数据索引）、`SecLists`（MIT，裁剪）合规抽取；提供可复现构建脚本 `scripts/build-datasets.mjs` 与逐文件 SHA-256 清单 `MANIFEST.json`；检索层改为惰性索引 + 查询缓存，万条级检索保持毫秒响应。

相对 0.6.x 的关键变化：

- **审批弱化、红线兜底**：默认自动执行，取消逐条审批弹窗与启动二次确认；非破坏性漏洞验证 PoC 自动放行。执行层硬红线只拦恶意代码与严重破坏性动作（病毒/木马/勒索、WebShell、删改数据与日志、DoS/DDoS、横向移动、凭据外带、反弹控制、持久化账号），见 `src/shared/action-policy.ts`。测试探针文件落在独立 `poc-artifacts/` 目录，可在设置页一键清理。
- **非破坏性 PoC 引擎**（`src/main/poc-engine.ts`）：10 类模板——SQLi 布尔/短延时/UNION 元信息、XSS 无害 marker、SSRF 自建回显、命令注入 echo/id、只读路径穿越、未授权只读访问、CVE 非破坏性特征检测、无害文本上传探针。目标边界仅当用户在设置中开启「目标边界约束」时生效；私网回显默认允许（本地靶标/自建 DNSLog），可按需关闭；PoC 记录写入发现库供报告溯源。
- **专业思维链与情报矩阵**：`tech_fingerprint` 从轻量指纹库识别组件与版本 → `cve_lookup` 生成官方漏洞适用性矩阵（命中/存疑/不适用，版本未知不臆断）→ 命中项 `poc_run` 验证 → 无公开洞时 `source_audit` 只读审计本地源码 sink、推断 patch-gap / 0day 假设并构造无害 PoC 验证。
- **万条级轻量数据集**（`src/main/datasets/`、`src/main/intel.ts`、`scripts/build-datasets.mjs`）：0.7.2 内置 46,024 条真实结构化索引（11,590 CVE/KEV/EPSS + 14,946 nuclei 检测规则元数据 + 18,221 裁剪字典 + 1,250 指纹与技术目录 + 10 类 PoC + 方法论），离线支撑 CVE 优先级排序、技术栈识别与检测能力定位；通用 `dataset_search` 与渗透 `intel_lookup` 走惰性索引与缓存；可导入/启停合规轻量数据集，导入前扫描私钥、API Key 与可执行利用代码。超大数据集与许可冲突源不进主仓，策略见 [DATASETS.md](./DATASETS.md)。
- **独立复核与专业报告**：`review_finding` 将证据不足的发现标 `needs_review` 并排除出报告；进入报告阶段自动生成结构化 Markdown（授权范围、资产、CVE 适用性矩阵、已确认发现与 `toolCallId` 溯源、PoC 记录、修复建议、复测三态）。

### 渗透测试子系统（0.6.0 基线）

侧栏「渗透测试」进入。这是一个独立于普通对话的模式，把安全测试从"技能文字"升级为"系统化工作流"：

**0.6.0 增强（借鉴 ARTEX / T3MP3ST 的设计思路，均为自研实现，未引入其 AGPL 代码）：**

- **Scope 围栏强化**：在字面匹配之外增加 DNS 解析后的 IP 复检 —— 域名解析出的私有/回环/链路本地地址必须同样在授权范围内，防止 DNS rebinding / SSRF 绕过；私网 IP 需显式授权才可探测（本地靶标场景可用）；探针遇到 3xx 重定向会提示先对新目标重新校验，不自动跟随。
- **证据工具溯源**：每次探针调用都留痕（`toolCalls`），`confirmed` 发现必须绑定真实 `toolCallId` 并附带原始响应；报告中的每条确认发现都可追溯到一次真实工具调用，杜绝模型编造。
- **漏洞智能去重**：`dedupe_findings` 按 `rootCauseKey` 合并同根因发现，保留主记录全部证据并登记 `mergedFrom` 溯源，报告只呈现每类根因一条。
- **串行任务清单**：`add_todo` / `update_todo` 支持依赖链，表达"先取证再提权"这类顺序关系，注入每轮系统提示。
- **人工复测闭环**：发现详情可登记复测结论（仍可复现 / 已修复 / 不确定）；判定修复后自动更新状态，形成闭环。

- **授权范围（Scope）**：录入起始目标（域名/IP/CIDR/通配符）、排除项、授权人、时间窗口与禁令。**0.8.0 起 Scope 校验默认关闭，仅当用户开启「目标边界约束」时才在工具执行层拦截越界目标；关闭时作为报告记录与起始目标使用。**
- **六阶段状态机**：范围确认 → 信息收集 → 指纹识别 → 漏洞发现 → 证据验证 → 报告，按序推进，每阶段有明确产出；单阶段工具步数到上限后自动续轮，把已完成的资产/发现落盘，避免"24 步就停"。
- **结构化工具**：`subdomain_probe`（子域发现）/ `link_discover`（链接与关联域名抽取）/ `http_probe`（0.8.0 起自动跟随跳转、允许 POST/PUT/PATCH）/ `port_probe`（纯 TCP 连接）/ `dir_probe` / `tech_fingerprint` / `cve_lookup` / `poc_catalog` / `poc_run` / `source_audit` / `review_finding` / `scope_check`（可选）/ `record_asset` / `record_finding` / `get_findings` / `advance_stage`，全部纯 Node 实现，不依赖外部 CLI，不内置恶意载荷。
- **证据门禁**：发现先记为 `candidate`，必须用 `http_probe` 复现、拿到真实请求/响应证据后才能升级 `confirmed`；无 evidence 的确认会被拒绝。报告只汇总已确认发现。
- **发现库**：资产、发现、阶段记录随应用数据落盘，支持断点续跑（暂停后点「续跑」）、复测；报告按严重级别与 CVSS 结构化输出到空间目录。
- **能力边界（0.8.0 现状）**：0.6.0 仅做只读探测；0.7.0 放开非破坏性 PoC 并弱化审批；0.8.0 起取消默认目标边界与不跟随限制，仅保留 7 类破坏性红线，其余约束全部可在「设置 → 测试边界与限制」中配置。

> 仅可用于你自有或已获书面授权的目标。未授权测试违法，责任由使用者自负。

### 预览能力

| 类型 | 支持情况 |
|---|---|
| Markdown、纯文本、代码、日志、JSON、CSV | 完整渲染（Markdown 支持表格、引用、代码块） |
| 图片（png/jpg/gif/webp/bmp/svg） | 内嵌显示，单文件 8MB 内 |
| HTML | 沙箱 iframe 渲染，不执行外部脚本 |
| PDF | Chromium 内置阅读器，翻页、缩放、搜索、打印可用，`aime-file://` 自定义协议直读，不落临时文件 |
| Word（.docx） | docx-preview 按版面渲染（分页、表格、字体），面板窄时自动等比缩放；渲染失败降级 mammoth 取正文 |
| Excel（.xlsx/.xlsm） | SheetJS 只读网格 + 虚拟滚动，多工作表切换，最多 2 万行 × 80 列 |
| 老版 .doc、超大 Office、加密文件 | 面板内提示，改用「打开所在位置」交给系统程序 |

## Agent 引擎

主进程内自研，不依赖外部 agent 框架：

- `src/main/llm.ts` — OpenAI 兼容 `/chat/completions` 流式解析（文本、推理内容、工具调用增量）
- `src/main/tools.ts` — 工具注册表：`list_dir` / `read_file` / `write_file` / `search_files` / `run_command` / `load_skill` / `knowledge_search` / `memory_write` / `memory_recall`
- `src/main/engine.ts` — 多轮工具调用循环、审批中断、上下文预算截断、系统提示词组装（助理人设 + 技能 + 记忆 + 空间）、事件流推送；渗透模式多轮续跑与工具分流
- `src/main/scope-guard.ts` — 授权范围硬护栏（域名/IP/CIDR/通配符匹配、排除优先、越界拒绝）
- `src/main/pentest-tools.ts` — 渗透结构化工具（纯 Node HTTP/TCP 探测，无外部依赖）
- `src/main/finding-store.ts` — 渗透发现库（资产/发现/阶段记录的落盘与摘要）
- `src/main/store.ts` — 原子写入的本地持久化

## 开发

```bash
pnpm install
pnpm dev          # 开发模式
pnpm build        # 构建产物
pnpm dist         # 打包 Windows 安装包
```

环境要求：Node ≥ 18，Windows。首次安装依赖后如 electron 二进制缺失，执行：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

## 打包说明

当前 Windows 环境无法创建符号链接，electron-builder 解压 `winCodeSign` 会失败，故采用：

1. `electron-builder --win nsis --config.win.signAndEditExecutable=false` 生成 `release/win-unpacked`
2. 用 rcedit 写入图标与版本信息
3. `electron-builder --prepackaged release/win-unpacked --win nsis` 生成安装包

静默安装到 `C:\Program Files\Aime` 时注意：NSIS 的 `/D=` 不支持含空格的路径，需用短路径写法，并以管理员权限执行：

```bash
Aime-Setup-0.4.0.exe /S /D=C:\PROGRA~1\Aime
```

## 自测

仓库内带 CDP 自动化探针（覆盖输入、发送、附件、审批、中止、增删改、各页面）：

```bash
# 先以调试端口启动应用
Aime.exe --remote-debugging-port=9222
node scripts/ui-probe2.mjs      # 全量功能回归（33 项）
node scripts/probe-final.mjs    # 附件 / 中止 / 删除确认 / 重命名
node scripts/probe-ime.mjs      # 输入法回车行为
node scripts/probe-preview.mjs  # 右侧预览：类型识别 / 多标签 / 切换与关闭（10 项）
node scripts/probe-office.mjs   # PDF / Word / Excel 预览（9 项）
node scripts/probe-employees.mjs # 虚拟员工：创建 / 派活 / 停用 / 删除（14 项，含一次真实模型调用）
node scripts/probe-secskills.mjs # 安全技能：内置包 / 注入审查 / 分级审批 / load_skill（10 项，含真实模型调用）
node scripts/probe-pentest.mjs   # 渗透子系统：导航 / Scope 硬护栏（11 项）
node scripts/probe-pentest-flow.mjs   # 渗透端到端：创建 run / 阶段推进 / 工具调用 / 落盘（8 项，需本地靶标 127.0.0.1:9999 + 已配模型）
node scripts/probe-pentest-guard.mjs  # 运行期护栏：网络调用目标审计（3 项）
node scripts/verify-060.mjs           # 0.6.0 新能力纯逻辑验证：Scope DNS 复检/去重/溯源/复测/任务清单（30 项，无需 GUI）
node scripts/verify-070.mjs           # 0.7.x 全量验证：红线/万条数据集/适用性/源码审计/本地靶标 PoC/复核报告（64 项，无需 GUI）
node scripts/verify-abort.mjs --prepare <临时目录>   # 预置强杀残留的 running 状态
PROBE_PORT=9233 PROBE_DATA_DIR=<临时目录> node scripts/verify-abort.mjs  # 校验启动恢复与幂等停止
node scripts/build-datasets.mjs       # 从 NVD / KEV_EPSS / nuclei-templates / SecLists 可复现构建 46,024 条轻量数据集
```

## 安全技能批量导入

社区技能包本质是别人写的提示词，导入前会自动做注入审查（指令劫持、隐蔽执行、数据外传一律拦截）。两种方式：

```bash
# 方式一：界面导入 —— 技能页「导入技能」按钮，选择 .md 文件，审查结果预览后确认

# 方式二：CLI 批量导入（先退出 Aime）
node scripts/import-skills.mjs <本地目录|GitHub 仓库 URL> [--dry]
#   支持 SKILL.md frontmatter（name/description），同名技能更新内容
#   --dry 只预览不写盘；审查不通过的文件会被拒绝
```

技能文件格式（YAML frontmatter + 正文为方法论）：

```markdown
---
name: 技能名称
description: 一句话描述（用于技能目录路由）
---
命中场景时的工作方法全文……
```

审查规则见 `src/shared/skill-review.ts`；命令风险分级见 `src/shared/risk.ts`；动作红线策略见 `src/shared/action-policy.ts`。

## 使用安全技能的合规提示

内置安全技能全部为本项目原创方法论，仅面向**自有或已获授权**的测试目标；Agent 在执行层始终保留破坏性红线硬阻断，目标范围边界校验可按配置开启（默认关闭）。请勿用于未授权目标。

Office 预览自测需要样例文件，先执行：

```bash
python scripts/make-fixtures.py "$TEMP/aime-fixtures"
node -e "const X=require('xlsx');const wb=X.utils.book_new();X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet([['业务系统','告警数'],['风险监测',128]]),'告警统计');X.writeFile(wb, process.env.TEMP + '/aime-fixtures/统计表.xlsx')"
node scripts/probe-office.mjs "$TEMP/aime-fixtures"
```

## 已知边界

- 安装包未做代码签名，首次运行 Windows SmartScreen 需点「仍要信任」
- 非文本附件只传路径与大小，由模型按需用工具读取
- 定时任务依赖应用常驻运行，退出后不会触发
- 预览：单文件 8MB（Office 15MB）；PDF 扫描件无文字层，搜索与复制取不到字
- Word 预览为近似版面：文本框、图表、公式、页眉页脚可能缺失，正式定稿请用 Word 打开核对
- Excel 预览只读：公式显示文件缓存值，不重算；条件格式、图表、数据透视表不渲染

## 目录

```
src/main       主进程：窗口、IPC、存储、Agent 引擎、定时调度
src/preload    contextBridge 暴露的接口
src/renderer   React 界面
src/shared     主进程与界面共享的类型
build          图标资源
```

## 免责声明

本项目按「现状」提供，不含任何担保。渗透与安全测试功能仅面向自有或已获授权的目标，且仅允许非破坏性验证；使用者需自行确保遵守当地法律法规，因使用不当造成的后果由使用者承担。

## 许可证

[MIT](./LICENSE)
