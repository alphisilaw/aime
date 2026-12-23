# Aime 轻量安全数据集说明

Aime 采用「**主仓轻量 + 本地按需扩充 + 重资产外置**」三层策略。

## 为什么 88GB 级重数据集不进主仓

- GitHub 限制单文件 >100 MiB 拦截（>50 MiB 警告），官方建议仓库 <1 GB、强烈建议 <5 GB；Git LFS 免费版单文件上限 2 GB，配额远小于 88 GB，且 clone 会拖垮贡献者。
- `Vyber07/cyber-security` 一类超大数据集存在许可证冲突、疑似恶意样本与版权争议，与 Aime 的 MIT 许可不兼容，也不适合进入开源仓库。

## 内置轻量包（`src/main/datasets/`，总计约 60 KB）

| 文件 | 内容 | 许可 / 来源 |
|---|---|---|
| `fingerprints.json` | 30 条技术栈指纹与版本提取规则 | MIT，Aime 自建，公开 HTTP 特征整理 |
| `cve-index.json` | 11 条高价值 CVE 版本初筛与非破坏性检测提示 | MIT 自建索引；CVE 事实来自 NVD/OSV/厂商公告，正式 CVSS/KEV/EPSS 以在线权威源为准 |
| `poc-catalog.json` | 10 类非破坏性 PoC 模板目录 | MIT，参考 PayloadsAllTheThings / nuclei-templates 分类思路自研实现 |
| `wordlists.json` | 裁剪目录 / 参数 / 子域字典 | MIT，参考 SecLists 分类思路自建精选，未复制上游全量数据 |
| `methodology.json` | L0–L4 专业渗透方法论语料 | MIT，PTES/OWASP/NIST 公开要点归纳 + 多智能体机制思路 |

只借鉴机制与分类思路，**不复制 AGPL/GPL 源码或上游受版权保护的全量数据**，不引入任何外部二进制工具。

## 本地按需扩充

用户可在「设置 → 轻量安全数据集」导入本地 `.json / .jsonl / .md / .txt / .csv`（单文件 ≤4 MB）。导入前自动审查：拒绝私钥、API Key、可执行利用代码特征；已导入数据仅保存在本机 `%APPDATA%\aime\datasets\`，可启停与移除，参与 `dataset_search` 与 `intel_lookup` 检索。

## 自建数据集收编规矩（供后续贡献）

1. 只收 MIT / Apache-2.0 / CC-BY / 公共领域或明确允许再分发的源；每条附来源、许可与校验和。
2. 只收纯文本与结构化数据（指纹规则、CVE 元数据、检测特征、裁剪字典、脱敏案例与方法论），不收恶意二进制、WebShell、真实凭据与可利用武器化载荷。
3. 单文件 <50 MiB，主仓数据集总体保持轻量；大体积原始语料放独立数据仓或对象存储/自有服务器，Aime 通过远程情报源按需查询，不进 Git。
4. 导入与提交前运行敏感串与恶意内容扫描；`DATASETS.md` 与文件头同步更新许可与出处。
