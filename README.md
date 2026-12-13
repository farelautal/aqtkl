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

## 稳定 Slug 规则

每篇文章以 `content/articles/<slug>.md` 存放。slug 由原文件名（不含 `.md`）生成：将中文冒号 `：` 替换为 `-`，移除其他标点与空白，其余字母、数字、汉字与连字符保留并转小写。slug 需匹配 `config/layout.json` 中的 `slugPattern`，且在清单中唯一。

## 清单字段（`config/migration-manifest.json`）

| 字段 | 说明 |
| --- | --- |
| `schemaVersion` | 清单格式版本，当前为 `1` |
| `generatedOn` | 清单生成日期（`2026-10-20`） |
| `entryCount` | 条目数量，须与 `entries.length` 一致 |
| `entries[].originalPath` | 迁移前仓库根目录下的原始文件名 |
| `entries[].destinationPath` | 迁移后的相对路径，形如 `content/articles/<slug>.md` |
| `entries[].slug` | 稳定文章标识 |
| `entries[].sha256` | 文章正文 SHA-256 摘要 |
| `entries[].bytes` | 文件字节数 |
| `entries[].lineCount` | 文件行数 |
| `entries[].status` | 迁移状态，基线为 `moved` |

## 使用方法

需要 Node.js 20 及以上版本（当前使用 Node.js 22 原生 ESM，无需安装第三方依赖）。

```bash
npm test                 # 运行全部单元测试
npm run verify           # 校验目录布局、清单一致性与正文校验和
npm run rollback:dry-run # 预览回滚，不写文件
npm run rollback         # 按清单把文章还原到仓库根目录
```

`verify` 会检查：配置与清单 schema、路径安全性（禁止绝对路径与 `..` 穿越）、slug 格式与唯一性、目标文件存在性、SHA-256/字节数/行数一致性、是否存在未登记的文章文件，以及根文档是否齐备。

## 回滚步骤

回滚会依据 `config/migration-manifest.json` 将 `content/articles/` 下的文章复制回根目录的原始文件名，并先验证每篇文章的 SHA-256，内容与清单不符时会拒绝执行，避免误覆盖修改后的文件。

1. 先运行 `npm run rollback:dry-run` 确认待还原清单。
2. 若根目录已存在同名文件且希望覆盖，显式使用 `node scripts/rollback.mjs --force`；默认会拒绝覆盖并报 `DESTINATION_EXISTS`。
3. 运行 `npm run rollback` 完成还原，并检查根目录 10 个原始 `.md` 文件已恢复。
4. 如需回到新布局，将还原后的原始文件重新按清单中的 `destinationPath` 放回 `content/articles/`，然后执行 `npm run verify`。

回滚脚本不会删除 `content/articles/` 中的文件或修改配置与清单；它是非破坏性的复制还原操作。
