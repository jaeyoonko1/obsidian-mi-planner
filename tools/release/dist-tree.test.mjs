import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

async function fixture(t) {
  const tmp = fileURLToPath(new URL('../../qa/.tmp/', import.meta.url));
  await mkdir(tmp, { recursive: true });
  const root = await mkdtemp(join(tmp, 'dist-tree-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = join(root, 'tools/release/dist-tree.mjs');
  await mkdir(join(root, 'tools/release'), { recursive: true });
  await copyFile(new URL('./dist-tree.mjs', import.meta.url), script);
  await writeFile(join(root, 'tools/release/update.cmd'), '@echo off');
  await mkdir(join(root, 'plugin/dist'), { recursive: true });
  const manifest = '{"id":"mi-planner","version":"1.0.0"}';
  await writeFile(join(root, 'plugin/manifest.json'), manifest);
  await writeFile(join(root, 'plugin/dist/manifest.json'), manifest);
  for (const file of ['main.js', 'styles.css']) await writeFile(join(root, 'plugin/dist', file), '/* fixture */');
  const build = () => execFileSync(process.execPath, [script, '--out', 'out'], { cwd: root, stdio: 'pipe' });
  return { root, build, script };
}

test('dist without themes replaces stale output and preserves the worktree pointer', async t => {
  const { root, build } = await fixture(t);
  const out = join(root, 'out');
  await mkdir(out);
  await writeFile(join(out, '.git'), 'pointer');
  await writeFile(join(out, 'stale'), 'old');
  build();
  assert.deepEqual((await readdir(out)).sort(), ['.git', 'README.md', 'main.js', 'manifest.json', 'styles.css', 'update.cmd']);
  assert.equal(await readFile(join(out, '.git'), 'utf8'), 'pointer');
  await writeFile(join(root, 'plugin/dist/manifest.json'), '{"id":"mi-planner","version":"0.9.0"}');
  await writeFile(join(out, 'keep'), 'unchanged');
  assert.throws(build, /npm run build/);
  assert.equal(await readFile(join(out, 'keep'), 'utf8'), 'unchanged');
});

test('reject source and QA directories before replacing files', async t => {
  const { root, script } = await fixture(t);
  await mkdir(join(root, 'theme'));
  await mkdir(join(root, 'qa'));
  for (const dir of ['qa', 'qa/fixtures', 'plugin', 'theme', '.git', '.']) {
    assert.throws(() => execFileSync(process.execPath, [script, '--out', dir], { cwd: root, stdio: 'pipe' }), /Unsafe output/);
  }
});
