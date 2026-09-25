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
