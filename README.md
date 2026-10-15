# 曼波专栏归档库（Manbo Column Archive）

本仓库保存 10 篇遗留根目录 Markdown 文章，并将其迁移到可校验、可回滚的结构化目录布局中。迁移过程不改动文章正文内容，仅变更存放路径与文件名，并使用 SHA-256 校验和确保字节级一致。

## 目录结构

```text
.
├── README.md                       # 本使用文档
├── CHANGELOG.md                    # 变更记录
├── package.json                    # 仓库脚本与元信息
├── config/
│   ├── layout.json                 # 目录与 slug 规则配置
│   └── migration-manifest.json     # 原始路径 -> 目标路径的映射与校验信息
├── scripts/
│   ├── layout-core.mjs             # 布局校验与回滚核心逻辑
│   ├── verify-layout.mjs           # 校验 CLI
│   └── rollback.mjs                # 回滚 CLI
├── test/
│   └── layout-core.test.mjs        # 核心逻辑单元测试
└── content/
    └── articles/                   # 10 篇稳定 slug 的文章
```

