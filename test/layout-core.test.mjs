import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, copyFile, mkdir, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  LayoutError,
  assertSafeRelativePath,
  assertSlug,
  loadConfig,
  loadManifest,
  rollback,
  sha256,
  verifyLayout,
} from '../scripts/layout-core.mjs';

