# Aime 轻量安全数据集说明（0.7.2 万条级）

Aime 采用「**主仓轻量 + 本地按需扩充 + 重资产外置**」三层策略。0.7.2 起，主仓内置 **46,024 条**结构化安全数据（约 9.05 MB），全部来自可核验的公开权威源，可一键复现构建，不含可执行利用代码、WebShell、恶意样本与真实凭据。

## 为什么 88GB 级重数据集不进主仓

- GitHub 限制单文件 >100 MiB 拦截（>50 MiB 警告），官方建议仓库 <1 GB、强烈建议 <5 GB；Git LFS 免费版单文件上限 2 GB，配额远小于 88 GB，且 clone 会拖垮贡献者。
- `Vyber07/cyber-security` 一类超大数据集存在许可证冲突、疑似恶意样本与版权争议，与 Aime 的 MIT 许可不兼容，也不适合进入开源仓库。
- 万条级结构化索引已足以支撑离线指纹识别、CVE 优先级排序、检测规则定位与目录/参数枚举；重语料按需外置检索即可。

## 内置数据包（`src/main/datasets/`，共 46,024 条 / 9.05 MB）

| 文件 | 条目 | 内容 | 许可 / 来源 |
|---|---:|---|---|
| `cve-index.json` | 11,590 | Aime 精选 11 条（含版本区间与非破坏性检测提示）+ CISA KEV/EPSS 1,590 条 + NVD 近 10,000 条近期 CVE（含 CVSS、EPSS、厂商产品、摘要） | MIT（Aime 整合）+ Apache-2.0（`jgamblin/KEV_EPSS`）+ NIST NVD 公共领域数据 |
| `poc-catalog.json` | 14,956 | Aime 自研 10 类非破坏性 PoC 模板 + `nuclei-templates` 14,946 条检测模板元数据索引（仅 ID/协议/分类/CVE 编号/路径，不含任何利用载荷） | MIT（Aime 自建 + `projectdiscovery/nuclei-templates`） |
| `wordlists.json` | 18,221 | 目录 7,264 / 参数 5,993 / 子域 4,964，来自 SecLists 裁剪去重 + Aime 精选 | MIT（Aime 精选 + `danielmiessler/SecLists` 裁剪） |
| `fingerprints.json` | 1,250 | 29 条 Aime 自建 HTTP 特征正则（参与实际指纹判定）+ 1,221 条常见技术栈目录索引 | MIT（Aime 自建 + `nuclei-templates` 技术目录） |
| `methodology.json` | 7 | L0–L4 专业渗透方法论语料 | MIT，PTES/OWASP/NIST 公开要点归纳 + 多智能体机制思路 |

> 说明：只有 29 条正则规则参与真实指纹判定；CVE 适用性仍遵循「版本未知标存疑、不臆断命中」原则。扩充的 KEV/EPSS 与 NVD 条目主要用于优先级排序与情报检索，不把未核实的版本区间当作命中证据。

### 来源归属与合规

- **NVD CVE 2.0 API**（`services.nvd.nist.gov`，NIST 公共领域）：最近 10,000 条 CVE，抽取 ID、CVSS、厂商产品、英文摘要、发布日期。
- **`jgamblin/KEV_EPSS`**（Apache-2.0，`epss_kev_nvd.csv`）：CISA KEV 目录与 EPSS 评分，保留作者与许可声明。
- **`projectdiscovery/nuclei-templates`**（MIT）：仅取 Git 树中的模板路径元数据，生成检测能力索引与技术栈目录，不复制模板正文。
- **`danielmiessler/SecLists`**（MIT）：按行裁剪 `common.txt`、`raft-medium-directories.txt`、`burp-parameter-names.txt`、`subdomains-top1million-5000.txt`，去重并过滤非文本行。

以上许可均为 MIT / Apache-2.0 / 公共领域，与 Aime MIT 许可兼容。不复制 AGPL/GPL 源码或上游受版权保护的全量数据，不引入任何外部二进制工具。文件级 SHA-256 校验和见 `src/main/datasets/MANIFEST.json`。

## 可复现构建

```bash
node scripts/build-datasets.mjs          # 在线从公开源重建并生成 MANIFEST.json
node scripts/build-datasets.mjs --offline # 复用本地缓存重建
```

构建脚本内置与 `intel.ts` 一致的安全审查，拒绝私钥、API Key 与可执行利用代码特征。

## 本地按需扩充

用户可在「安全数据集」中心或「设置 → 轻量安全数据集」导入本地 `.json / .jsonl / .md / .txt / .csv`（单文件 ≤4 MB）。导入前自动审查：拒绝私钥、API Key、可执行利用代码特征；已导入数据仅保存在本机 `%APPDATA%\aime\datasets\`，可启停与移除，参与 `dataset_search` 与 `intel_lookup` 检索。

## 自建数据集收编规矩（供后续贡献）

1. 只收 MIT / Apache-2.0 / CC-BY / 公共领域或明确允许再分发的源；每条附来源、许可与校验和。
2. 只收纯文本与结构化数据（指纹规则、CVE 元数据、检测特征、裁剪字典、脱敏案例与方法论），不收恶意二进制、WebShell、真实凭据与可利用武器化载荷。
3. 单文件 <50 MiB，主仓数据集总体保持轻量；大体积原始语料放独立数据仓或对象存储/自有服务器，Aime 通过远程情报源按需查询，不进 Git。
4. 导入与提交前运行敏感串与恶意内容扫描；`DATASETS.md` 与 `MANIFEST.json` 同步更新许可、出处与校验和。
