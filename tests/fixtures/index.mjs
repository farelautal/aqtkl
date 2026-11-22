/**
 * Small, deterministic fixtures mirroring the legacy `2026<栏目>-<标题>-曼波专栏.md`
 * naming pattern without reproducing volatile external article content.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256 } from '../../scripts/layout-core.mjs';

export const FIXTURES_DIR = import.meta.dirname;
export const ARTICLES_DIR = join(FIXTURES_DIR, 'articles');
export const LEGACY_DIR = join(FIXTURES_DIR, 'legacy');

export const FIXTURE_FILES = Object.freeze([
  '2026发展规划-基础示例-曼波专栏.md',
  '2026观察精选-重复标识-曼波专栏.md',
  '2026科普看点-校验样本-曼波专栏.md',
]);
