# Architecture

This repository is a zero-dependency Node.js ESM project (>=20, developed on 22) that turns a flat set of legacy Markdown articles into a verifiable, schedulable content pipeline. Modules are pure where possible; CLIs are thin wrappers that parse arguments, render diagnostics, and set exit codes.

## Layered Overview

```text
                      CLI entry points (scripts/, src/pipeline/*/cli.mjs)
                                         |
        +--------------------+-----------+------------+------------------+
        |                    |                        |                  |
  scripts/layout-core   src/core/validator      src/content/*      src/indexer/*
  verify/rollback       encoding & bounds      schema/parser/      options/catalog/
                                               sanitizer/links/    normalize/state
                                               compliance/audit    build-catalog
        |                    |                        |                  |
        +--------------------+-----------+------------+------------------+
                                         |
                   src/core/errors (PipelineError, diagnostics, exit codes)
                   src/utils/path-safety (relative path & filename guards)
                                         |
                  config/*.json ( declarative rules & manifest )
```

