#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ContentSchemaError,
  loadContentSchema,
  validateMetadata,
} from '../../src/content/schema/content-schema.mjs';
import {
  FrontmatterParseError,
  deriveFrontmatterFromLegacy,
  loadArticleSchema,
  parseArticle,
  serializeFrontmatter,
} from '../../src/content/parser/frontmatter-parser.mjs';
import { ROOT, loadConfig, loadManifest, sha256 } from '../layout-core.mjs';

export class FrontmatterMigrationError extends ContentSchemaError {
  constructor(code, message, details = {}) {
    super(code, message, details);
    this.name = 'FrontmatterMigrationError';
  }
}

export function detectLineEnding(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

export function extractPublishDate(body) {
  for (const line of body.split(/\r?\n/)) {
    const match = /^\d{2}-\d{2}(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}\s*$/.exec(line.trim());
    if (match) return match[1];
  }
  return null;
}

export function countLines(text) {
  const normalized = text.replace(/\r\n/g, '\n');
  return normalized.split('\n').length - (normalized.endsWith('\n') ? 1 : 0);
}

export async function addFrontmatter(root = ROOT, { dryRun = false, check = false, schemaPath } = {}) {
  const config = await loadConfig(root);
  const manifest = await loadManifest(root, config);
  const schema = await loadContentSchema(schemaPath ?? join(root, 'config', 'content-schema.json'));
  await loadArticleSchema(schemaPath ?? join(root, 'config', 'content-schema.json'));
  const delimiter = schema.frontmatterDelimiter;
  const report = [];

  for (const entry of manifest.entries) {
    const filePath = join(root, entry.destinationPath);
    let raw;
    try {
      raw = await readFile(filePath, 'utf8');
    } catch (err) {
      throw new FrontmatterMigrationError('IO_READ_FAILED', `Cannot read ${entry.destinationPath}: ${err.message}`, {
        path: entry.destinationPath,
      });
    }
    const firstLine = raw.split(/\r?\n/)[0];
    const hasFrontmatter = firstLine.trim() === delimiter;
    let updated;
    let metadata;
    let status;
    if (hasFrontmatter) {
      try {
        const parsed = parseArticle(raw, { schema, sourceFilename: entry.originalPath.split('/').pop() });
        metadata = parsed.metadata;
      } catch (err) {
        throw new FrontmatterMigrationError(
          err.code || 'INVALID_FRONTMATTER',
          `Malformed frontmatter in ${entry.destinationPath}: ${err.message}`,
          { path: entry.destinationPath, issues: err.details?.issues },
        );
      }
      updated = raw;
      status = 'valid';
    } else {
      const publishDate = extractPublishDate(raw);
      if (!publishDate) {
        throw new FrontmatterMigrationError(
          'MISSING_PUBLISH_DATE',
          `Cannot derive publish_date from ${entry.destinationPath}`,
          { path: entry.destinationPath },
        );
      }
      const sourceFilename = entry.originalPath.split('/').pop();
      const derived = deriveFrontmatterFromLegacy(sourceFilename, firstLine, publishDate);
      const validation = validateMetadata(derived, schema);
      if (!validation.ok) {
        const first = validation.issues[0];
        throw new FrontmatterMigrationError(
          first.code,
          `Derived metadata for ${entry.destinationPath} is invalid (${first.field}: ${first.code})`,
          { path: entry.destinationPath, issues: validation.issues },
        );
      }
      metadata = derived;
      const block = serializeFrontmatter(metadata, delimiter).replace(/\n/g, detectLineEnding(raw));
      updated = `${block}${detectLineEnding(raw)}${raw}`;
      status = dryRun || check ? 'would-add' : 'added';
    }
    const buffer = Buffer.from(updated, 'utf8');
    report.push({
      path: entry.destinationPath,
      status,
      metadata,
      sha256: sha256(buffer),
      bytes: buffer.length,
      lineCount: countLines(updated),
      content: updated,
    });
  }

  if (!dryRun && !check) {
    for (const item of report) {
      if (item.status === 'added') {
        await writeFile(join(root, item.path), item.content, 'utf8');
      }
    }
    const updatedManifest = {
      ...manifest,
      description: 'Migration of legacy root markdown articles into content/articles/ with validated YAML frontmatter.',
      frontmatterSchemaVersion: schema.schemaVersion,
      updatedOn: new Date().toISOString().slice(0, 10),
      entries: manifest.entries.map((entry, index) => ({
        ...entry,
        sha256: report[index].sha256,
        bytes: report[index].bytes,
        lineCount: report[index].lineCount,
      })),
    };
    await writeFile(join(root, config.manifestPath), `${JSON.stringify(updatedManifest, null, 2)}\n`, 'utf8');
  }
  return { ok: true, check, dryRun, count: report.length, articles: report };
}

export async function checkFrontmatter(root = ROOT, { schemaPath } = {}) {
  return addFrontmatter(root, { check: true, schemaPath });
}

export function parseCliArgs(argv) {
  const args = new Set(argv);
  return {
    dryRun: args.has('--dry-run'),
    check: args.has('--check'),
    root: ROOT,
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  try {
    const options = parseCliArgs(process.argv.slice(2));
    const result = await addFrontmatter(options.root, options);
    const verb = options.check ? 'Checked' : options.dryRun ? 'Would migrate' : 'Migrated';
    console.log(`${verb} ${result.count} article(s) against config/content-schema.json.`);
    for (const item of result.articles) {
      console.log(`  ${item.status.padEnd(10)} ${item.path} (${item.metadata.publish_date}, ${item.metadata.slug})`);
    }
  } catch (err) {
    if (err instanceof ContentSchemaError || err instanceof FrontmatterParseError) {
      console.error(`${err.code}: ${err.message}`);
      if (err.details?.issues) {
        for (const issue of err.details.issues) console.error(`  - ${issue.code}: ${issue.field}`);
      }
    } else {
      console.error(err);
    }
    process.exitCode = 1;
  }
}
