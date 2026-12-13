# 曼波专栏归档库（Manbo Column Archive）

本仓库保存 10 篇遗留根目录 Markdown 文章，并将其迁移到可校验、可回滚的结构化目录布局中。迁移过程不改动文章正文内容，仅变更存放路径与文件名，并使用 SHA-256 校验和确保字节级一致。

在此基线上，项目逐步补充了内容边界校验、YAML frontmatter schema、Markdown 清洗与链接检查、合规审查队列、确定性目录索引与增量构建，以及完整的文档与错误码参考。

> **合规提示**：归档文章包含博彩/彩票相关术语、下载与邀请码类导流文案及高风险收益承诺。本仓库仅将其作为历史样本保存并自动标记入审查队列，不代表任何推广或发布许可；详见[合规审查流程](#合规审查流程)。

## 目录结构

```text
.
├── README.md                       # 本使用文档
├── CHANGELOG.md                    # 变更记录
├── package.json                    # 仓库脚本与元信息
├── config/
│   ├── layout.json                 # 目录、slug 规则与根文档路径
│   ├── migration-manifest.json     # 原始路径 -> 目标路径的映射与校验信息
│   ├── content-rules.json          # 编码/体积/日期/slug/文件名边界规则
│   ├── content-schema.json         # YAML frontmatter 必需字段与约束
│   ├── compliance-rules.json       # 高风险主题与 CTA 匹配规则
│   ├── sanitizer-rules.json        # HTML/链接清洗白名单与黑名单
│   └── build-options.json          # 确定性目录生成与增量构建选项
├── content/
│   └── articles/                   # 10 篇稳定 slug 的文章
├── scripts/                        # CLI 入口与 layout-core 共享库
│   ├── layout-core.mjs             # 布局校验与回滚核心逻辑
│   ├── verify-layout.mjs           # 布局校验 CLI
│   ├── rollback.mjs                # 回滚 CLI
│   ├── validate-content.mjs        # 内容边界校验 CLI
│   ├── audit-content.mjs           # 清洗/链接/合规审计 CLI
│   ├── add-frontmatter/index.mjs   # frontmatter 迁移与校验 CLI
│   └── build-index/index.mjs       # 目录索引构建与校验 CLI
├── src/
│   ├── core/errors/                # 统一错误模型、诊断与退出码
│   ├── core/validator/             # 文章逐层边界校验
│   ├── utils/path-safety/          # 路径与文件名安全守卫
│   ├── content/                    # schema、parser、sanitizer、link-checker、compliance-flags、audit
│   ├── indexer/                    # options、normalize、catalog、build-state、errors
│   └── pipeline/build-catalog/     # 元数据提取、目录构建、CLI
├── data/                           # 生成的审计报告与构建产物
│   ├── link-report.json            # 链接完整性报告
│   └── review-queue.json           # 合规审查队列
├── docs/
│   ├── architecture.md             # 架构与数据流
│   ├── content-schema.md           # frontmatter 与校验层级
│   ├── error-codes.md              # 错误码与退出码参考
│   └── migration-guide.md          # 从扁平布局迁移与升级指南
├── test/ & tests/fixtures/         # 单元测试与样例文章
```

## 安装与运行环境

- **Node.js >= 20**（开发验证使用 Node.js 22 原生 ESM），无需安装任何第三方依赖。
- 克隆仓库后直接可用，无需 `npm install`；如需以包方式引用，可在本地执行 `npm link`。

```bash
git clone <repository-url> manbo-column-archive
cd manbo-column-archive
npm test
npm run verify
```

## 快速开始与命令参考

所有命令在仓库根目录执行；`npm run` 脚本封装了 CLI，也可以直接调用 `node <script> [options]`。

| 命令 | 说明 |
| --- | --- |
| `npm test` | 运行 `test/*.test.mjs` 单元测试 |
| `npm run verify` | 校验目录布局、清单一致性与正文 SHA-256/字节数/行数 |
| `npm run validate` | 校验编码、体积、路径、slug、文件名边界（遗留无 frontmatter 文章默认放行） |
| `npm run validate:check` | 同 `validate`，但强制要求合法 frontmatter |
| `npm run frontmatter:dry-run` | 预览从遗留文件名与正文推导的 frontmatter，不写文件 |
| `npm run frontmatter` | 写入 frontmatter 并同步刷新 `config/migration-manifest.json` 的校验和 |
| `npm run frontmatter:check` | 校验现有 frontmatter（不写文件） |
| `npm run audit` | 清洗、链接检查与合规扫描，生成 `data/link-report.json`、`data/review-queue.json` |
| `npm run audit:dry-run` | 执行审计但不写报告 |
| `npm run build-index` | 增量构建 `data/catalog.json`、`data/build-index.json`、`data/build-state.json` |
| `npm run build-index:full` | 完整重建并强制刷新增量状态（`--full --force`） |
| `npm run build-index:verify` | 校验已生成目录产物与校验和 |
| `npm run rollback:dry-run` | 预览回滚，不写文件 |
| `npm run rollback` | 按清单把文章还原到仓库根目录 |

### 常用 CLI 选项

```bash
node scripts/validate-content.mjs [--check] [--json] [--root <dir>] [--rules <file>] [--encoding <name>]
node scripts/add-frontmatter/index.mjs [--dry-run] [--check]
node scripts/audit-content.mjs [--dry-run] [--no-write] [--json]
node scripts/build-index/index.mjs [--full] [--force] [--dry-run] [--verify] [--json] [--root <dir>] [--generated-on <YYYY-MM-DD>]
node scripts/rollback.mjs [--dry-run] [--force]
```

- `--json`：输出结构化诊断，适合 CI 消费。
- `--root <dir>`：在临时副本或测试根目录中执行校验/构建。
- `--rules <file>`：覆盖 `config/content-rules.json`。
- `--encoding <name>`：`utf-8`（默认）、`utf-8-sig`（允许 BOM）或 `utf8bom`。

### 退出码

| 退出码 | 含义 |
| --- | --- |
| `0` | 成功（审计中无断链和不安全链接即视为通过） |
| `1` | 校验、完整性、schema 或审计失败 |
| `2` | 配置缺失或无效（`ConfigError`） |
| `3` | 文件系统 I/O 错误 |

完整的错误码、触发原因与修复建议见 [`docs/error-codes.md`](docs/error-codes.md)。

## 稳定 Slug 规则

每篇文章以 `content/articles/<slug>.md` 存放。slug 由原文件名（不含 `.md`）生成：将中文冒号 `：` 替换为 `-`，移除其他标点与空白，其余字母、数字、汉字与连字符保留并转小写。slug 需匹配 `config/layout.json` 中的 `slugPattern`（同时见 `config/content-rules.json`），且在清单中唯一。

## 清单字段（`config/migration-manifest.json`）

| 字段 | 说明 |
| --- | --- |
| `schemaVersion` | 清单格式版本，当前为 `1` |
| `generatedOn` | 清单生成日期（`2026-10-20`） |
| `configPath` | 关联的布局配置路径（`config/layout.json`） |
| `entryCount` | 条目数量，须与 `entries.length` 一致 |
| `entries[].originalPath` | 迁移前仓库根目录下的原始文件名 |
| `entries[].destinationPath` | 迁移后的相对路径，形如 `content/articles/<slug>.md` |
| `entries[].slug` | 稳定文章标识 |
| `entries[].sha256` | 文章内容 SHA-256 摘要 |
| `entries[].bytes` | 文件字节数 |
| `entries[].lineCount` | 文件行数 |
| `entries[].status` | 迁移状态，基线为 `moved` |

`verify` 会检查：配置与清单 schema、路径安全性（禁止绝对路径与 `..` 穿越）、slug 格式与唯一性、目标文件存在性、SHA-256/字节数/行数一致性、是否存在未登记的文章文件，以及根文档是否齐备。

## 内容校验与 Schema

内容约束按层次拆分，全部由 `config/*.json` 声明（`schemaVersion: 1`）：

1. **核心边界**（`config/content-rules.json`）：严格 UTF-8、拒绝 NUL 字节、控制字符比例 <= 0.01；正文 1..2,000,000 字节 / <= 1,000,000 字符 / <= 20,000 行 / 单行 <= 10,000 字符；frontmatter <= 16,384 字节且 <= 200 行；日期范围 `2000-01-01`..`2100-12-31`；slug 最长 200 且唯一；文件名最长 255、仅 `.md`、拒绝路径分隔符与保留设备名。
2. **Frontmatter schema**（`config/content-schema.json`）：必填 `title`、`category`、`publish_date`、`slug`、`tags`、`source_filename`；`additionalFields: reject`。详见 [`docs/content-schema.md`](docs/content-schema.md)。
3. **路径安全**（`src/utils/path-safety/`）：所有相对路径与文件名在读写前经过守卫，拒绝绝对路径、`..` 穿越与 Windows 保留名。
4. **构建选项**（`config/build-options.json`）：标题/标签 NFKC 归一化、空白折叠、控制字符清理、标签去重排序、目录排序（`slug` 升序）与增量校验。

## 合规审查流程

`npm run audit` 在**内存中**清洗文章并检查链接与合规风险，不修改文章正文，只生成两份结构化报告：

- `data/link-report.json`：内部链接/锚点完整性、外链数量与主机分布（如 `i.postimg.cc`）、不安全协议统计。审计通过条件为 `brokenInternalLinks === 0 && unsafeLinks === 0`。
- `data/review-queue.json`：按 `config/compliance-rules.json` 匹配高风险内容，策略为 `flag_for_review` / `hold_for_review`。

四组规则类别：

| 类别 | 严重级别 | 示例模式 |
| --- | --- | --- |
| `regulated_gambling` | `high` | 快3、彩票、购彩、投注、赔率、倍投、彩神、大发、娱乐中心 |
| `download_cta` | `high` | app下载、下载安装、客户端下载、官网入口、立即下载 |
| `invitation_code_cta` | `high` | 邀请码、直属邀请、导师计划、带单、加群、代理、首存 |
| `high_risk_claims` | `critical` | 必中、稳赚、包赔、回血、上岸、必死、内部计划 |

审查步骤：

1. 运行 `npm run audit:dry-run` 预览计数，或 `npm run audit -- --json` 获取完整诊断。
2. 检查 `data/review-queue.json` 中每条记录的 `path`、`slug`、`status`（`pending_review`）、`severity`、`categories`、`matchCount`、`checksum` 与最多 10 条 `findings`（含行号与上下文片段）。
3. 按 `action: hold_for_review` 暂停自动发布；人工复核确认处置（保留归档/脱敏/移除）后再更新状态。
4. 处理完成后重跑 `npm run audit` 刷新报告。审查队列非空仅是警告，不会导致构建失败；清洗器本身也不会改写源文件。

## 目录索引与增量构建

```bash
npm run build-index                # 基于 build-state.json 的 SHA-256 仅重处理变更文章
npm run build-index:verify         # 校验产物存在与目录校验和
npm run build-index:full           # 完整重建并刷新状态
node scripts/build-index/index.mjs --dry-run --json
```

`config/build-options.json` 控制 `data/catalog.json`（目录数据）、`data/build-index.json`（标签/分类/source/slug 索引与文件校验和）及 `data/build-state.json`（增量状态）的生成。当状态文件损坏或文章绕过流程被外部修改时，会出现 `STATE_DRIFT` / `ARTICLE_DRIFT`，使用 `npm run build-index:full` 恢复。

## 回滚步骤

回滚会依据 `config/migration-manifest.json` 将 `content/articles/` 下的文章复制回根目录的原始文件名，并先验证每篇文章的 SHA-256，内容与清单不符时会拒绝执行，避免误覆盖修改后的文件。

1. 先运行 `npm run rollback:dry-run` 确认待还原清单。
2. 若根目录已存在同名文件且希望覆盖，显式使用 `node scripts/rollback.mjs --force`；默认会拒绝覆盖并报 `DESTINATION_EXISTS`。
3. 运行 `npm run rollback` 完成还原，并检查根目录 10 个原始 `.md` 文件已恢复。
4. 如需回到新布局，将还原后的原始文件重新按清单中的 `destinationPath` 放回 `content/articles/`，然后执行 `npm run verify`。

回滚脚本不会删除 `content/articles/` 中的文件或修改配置与清单；它是非破坏性的复制还原操作。

## 故障排查

| 症状 / 错误码 | 原因 | 处理方式 |
| --- | --- | --- |
| `CHECKSUM_MISMATCH` / `SIZE_MISMATCH` / `LINE_MISMATCH` | 文章被修改而清单仍是基线校验和 | 若为有意修改，更新清单中 `sha256`/`bytes`/`lineCount`（例如运行 `npm run frontmatter`）；否则用 `npm run rollback` 恢复原文 |
| `UNMANAGED_ARTICLE` | `content/articles/` 中存在未登记 `.md` | 在清单中登记或从目录移除 |
| `DESTINATION_EXISTS` | 根目录已有同名文件，回滚拒绝覆盖 | 备份/删除冲突文件，或明确使用 `node scripts/rollback.mjs --force` |
| `INVALID_UTF8` / `NULL_BYTE` / `CONTROL_CHARACTERS` | 编码非 UTF-8 或含二进制字符 | 重新以 UTF-8 保存并清理控制字符 |
| `BODY_TOO_LARGE` / `LINE_TOO_LONG` / `FRONTMATTER_TOO_LARGE` | 超过 `config/content-rules.json` 限额 | 拆分或裁剪文章/frontmatter |
| `MISSING_FIELD` / `UNKNOWN_FIELD` / `DUPLICATE_ITEM` | frontmatter 不满足 schema | 对照 `docs/content-schema.md` 补齐必填字段、删除未知键或去重标签 |
| `MISSING_PUBLISH_DATE` | 无法从遗留正文推导日期 | 手动添加 frontmatter 或正文中的 `MM-DD(yyyy-mm-dd) HH:MM` 日期行 |
| `BROKEN_INTERNAL_LINK` / `UNSAFE_LINK_SCHEME` | 内部锚点/目标不存在或链接协议被禁止 | 修复链接目标；外链仅允许 `http`、`https`、`mailto`、`tel` |
| `STATE_DRIFT` / `ARTICLE_DRIFT` | 增量状态与当前文章校验和不一致 | 运行 `npm run build-index:full` |
| `RULES_READ_FAILED` / `INVALID_CONFIG` / `INVALID_BUILD_OPTIONS` | 配置文件缺失、JSON 错误或 `schemaVersion` 不匹配 | 检查对应 `config/*.json` 的语法与版本（当前均为 `1`） |

排查建议：优先使用 `--json` 获取 `field`、`line`、`expected`、`actual` 与 `hint` 诊断；对临时副本可使用 `--root <dir>` 隔离验证。完整错误码见 [`docs/error-codes.md`](docs/error-codes.md)。

## 延伸文档

- [`docs/architecture.md`](docs/architecture.md) — 模块分层、数据流与设计原则
- [`docs/content-schema.md`](docs/content-schema.md) — frontmatter 语法、字段约束与校验层级
- [`docs/error-codes.md`](docs/error-codes.md) — 退出码、错误码与修复建议
- [`docs/migration-guide.md`](docs/migration-guide.md) — 从原始扁平布局迁移、升级与回滚步骤
- [`CHANGELOG.md`](CHANGELOG.md) — 版本历史、破坏性变更与升级说明
