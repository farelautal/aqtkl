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

async function fixtureRoot() {
  const root = await mkdtemp(join(tmpdir(), 'layout-fixture-'));
  await mkdir(join(root, 'config'), { recursive: true });
  await mkdir(join(root, 'content', 'articles'), { recursive: true });
  await copyFile(join(import.meta.dirname, '..', 'config', 'layout.json'), join(root, 'config', 'layout.json'));
  await writeFile(join(root, 'README.md'), '# Fixture\n');
  await writeFile(join(root, 'CHANGELOG.md'), '# Changelog\n');
  const slug = '2026测试-文章-sample';
  const body = Buffer.from('line1\nline2\n', 'utf8');
  await writeFile(join(root, 'content', 'articles', `${slug}.md`), body);
  const manifest = {
    schemaVersion: 1,
    generatedOn: '2026-10-20',
    configPath: 'config/layout.json',
    entryCount: 1,
    entries: [
      {
        originalPath: '2026测试：文章-sample.md',
        destinationPath: `content/articles/${slug}.md`,
        slug,
        sha256: sha256(body),
        bytes: body.length,
        lineCount: 2,
        status: 'moved',
      },
    ],
  };
  await writeFile(join(root, 'config', 'migration-manifest.json'), JSON.stringify(manifest, null, 2));
  return { root, slug, body, manifest };
}

test('baseline repository layout verifies cleanly', async () => {
  const result = await verifyLayout();
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  assert.equal(result.entryCount, 10);
  assert.equal(result.verified.length, 10);
});

test('assertSafeRelativePath rejects absolute, traversal, empty and null-byte paths', () => {
  assert.equal(assertSafeRelativePath('content/articles/a.md', 'p'), 'content/articles/a.md');
  for (const bad of ['', '../a.md', 'a/../b.md', '/etc/passwd', 'C:/temp/a.md', 'a//b.md', 'a\0b.md', 42]) {
    assert.throws(() => assertSafeRelativePath(bad, 'p'), LayoutError);
  }
});

test('assertSlug enforces configured slug pattern', () => {
  const pattern = /^[a-z0-9\u4e00-\u9fff]+(?:-[a-z0-9\u4e00-\u9fff]+)*$/;
  assert.equal(assertSlug('2026专家指南-娱乐中心-大厅welcome-曼波专栏', pattern), '2026专家指南-娱乐中心-大厅welcome-曼波专栏');
  for (const bad of ['Bad Slug', 'a--b', 'a/b', '', null]) {
    assert.throws(() => assertSlug(bad, pattern), LayoutError);
  }
});

test('loadConfig and loadManifest reject invalid schema, JSON and duplicates', async () => {
  const { root, manifest } = await fixtureRoot();
  try {
    assert.equal((await loadConfig(root)).schemaVersion, 1);
    assert.equal((await loadManifest(root)).entryCount, 1);
    await writeFile(join(root, 'config', 'layout.json'), '{not json');
    await assert.rejects(() => loadConfig(root), (err) => err.code === 'INVALID_JSON');
    await copyFile(join(import.meta.dirname, '..', 'config', 'layout.json'), join(root, 'config', 'layout.json'));

    await writeFile(join(root, 'config', 'migration-manifest.json'), JSON.stringify({ ...manifest, schemaVersion: 99 }));
    await assert.rejects(() => loadManifest(root), (err) => err.code === 'UNSUPPORTED_SCHEMA');

    const duplicate = { ...manifest, entryCount: 2, entries: [manifest.entries[0], manifest.entries[0]] };
    await writeFile(join(root, 'config', 'migration-manifest.json'), JSON.stringify(duplicate));
    await assert.rejects(() => loadManifest(root), (err) => err.code === 'DUPLICATE_SLUG');

    const badDest = { ...manifest, entries: [{ ...manifest.entries[0], destinationPath: '../escape.md' }] };
    await writeFile(join(root, 'config', 'migration-manifest.json'), JSON.stringify(badDest));
    await assert.rejects(() => loadManifest(root), (err) => err.code === 'UNSAFE_PATH');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('verifyLayout detects missing, modified, and unmanaged files', async () => {
  const { root, slug, body } = await fixtureRoot();
  try {
    assert.equal((await verifyLayout(root)).ok, true);

    await writeFile(join(root, 'content', 'articles', `${slug}.md`), `${body}mismatch`);
    let result = await verifyLayout(root);
    assert.equal(result.ok, false);
    assert.ok(result.issues.some((i) => i.code === 'CHECKSUM_MISMATCH'));
    assert.ok(result.issues.some((i) => i.code === 'SIZE_MISMATCH'));

    await writeFile(join(root, 'content', 'articles', `${slug}.md`), body);
    await writeFile(join(root, 'content', 'articles', 'extra.md'), 'extra');
    result = await verifyLayout(root);
    assert.ok(result.issues.some((i) => i.code === 'UNMANAGED_ARTICLE'));
    await rm(join(root, 'content', 'articles', 'extra.md'));

    await rm(join(root, 'content', 'articles', `${slug}.md`));
    result = await verifyLayout(root);
    assert.ok(result.issues.some((i) => i.code === 'MISSING_ARTICLE'));

    await writeFile(join(root, 'content', 'articles', `${slug}.md`), body);
    await rm(join(root, 'README.md'));
    result = await verifyLayout(root);
    assert.ok(result.issues.some((i) => i.code === 'MISSING_ROOT_DOC'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rollback supports dry-run, restores original paths and guards conflicts', async () => {
  const { root, manifest } = await fixtureRoot();
  try {
    const dry = await rollback(root, { dryRun: true });
    assert.equal(dry.count, 1);
    assert.equal((await readdir(root)).includes(manifest.entries[0].originalPath), false);

    const done = await rollback(root);
    assert.equal(done.count, 1);
    assert.deepEqual(await readFile(join(root, manifest.entries[0].originalPath)), Buffer.from('line1\nline2\n'));

    await assert.rejects(() => rollback(root), (err) => err.code === 'DESTINATION_EXISTS');
    const forced = await rollback(root, { force: true });
    assert.equal(forced.count, 1);

    await writeFile(join(root, manifest.entries[0].destinationPath), 'tampered');
    await assert.rejects(() => rollback(root, { force: true }), (err) => err.code === 'CHECKSUM_MISMATCH');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
