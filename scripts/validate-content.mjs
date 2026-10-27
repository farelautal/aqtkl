#!/usr/bin/env node
/**
 * CLI for the core article validation pipeline.
 *
 * Usage:
 *   node scripts/validate-content.mjs [--check] [--json] [--root <dir>] [--rules <file>] [--encoding <name>]
 *
 * --check  validates existing frontmatter (default: allow legacy articles without frontmatter)
 * --json   emits machine-readable diagnostics
 */

import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  EXIT_CODES,
  formatDiagnostics,
  toPipelineError,
} from '../src/core/errors/index.mjs';
import {
  loadContentRules,
  validateArticleBatch,
  validateArticlePath,
} from '../src/core/validator/index.mjs';
import { ROOT, loadConfig, loadManifest } from './layout-core.mjs';

export function parseArgs(argv) {
  const options = {
    check: false,
    json: false,
    root: ROOT,
    rulesPath: undefined,
    encoding: undefined,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') options.check = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--root' || arg === '--rules' || arg === '--encoding') {
      const value = argv[++i];
      if (!value) {
        throw toPipelineError(new Error(`Missing value for ${arg}`));
      }
      if (arg === '--root') options.root = resolve(value);
      else if (arg === '--rules') options.rulesPath = resolve(value);
      else options.encoding = value;
    } else {
      throw toPipelineError(new Error(`Unknown option: ${arg}`));
    }
  }
  return options;
}

export async function runValidation(options = {}) {
  const root = options.root ?? ROOT;
  const rules = await loadContentRules(options.rulesPath);
  const config = await loadConfig(root);
  const manifest = await loadManifest(root, config);
  const articlesDir = join(root, config.articlesDir);
  const files = [];
  for (const entry of manifest.entries) {
    validateArticlePath(entry.destinationPath, rules);
    files.push(join(root, entry.destinationPath));
  }
  const onDisk = (await readdir(articlesDir)).filter((name) => name.endsWith(config.articleExtension));
  const manifestNames = new Set(manifest.entries.map((e) => `${e.slug}${config.articleExtension}`));
  for (const name of onDisk) {
    if (manifestNames.has(name)) continue;
    validateArticlePath(`${config.articlesDir}/${name}`, rules);
  }
  const result = await validateArticleBatch(files, {
    rules,
    baseDir: articlesDir,
    encoding: options.encoding,
    requireFrontmatter: options.check ?? false,
  });
  return {
    ...result,
    rules,
    check: options.check ?? false,
    unmanaged: onDisk.filter((name) => !manifestNames.has(name)),
  };
}
