import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { applyUpdate, checkUpdate, gitRunner, isNewer, type Run } from '../src/setup/update';

const fetchDist = ['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/dist:refs/remotes/origin/dist'];

test('Update compares numeric version components', () => {
  assert.equal(isNewer('0.5.2', '0.5.1'), true);
  assert.equal(isNewer('0.10.0', '0.9.0'), true);
  assert.equal(isNewer('0.5.1', '0.5.1'), false);
  assert.equal(isNewer('0.5.0', '0.5.1'), false);
});

test('Update suppresses interactive Git prompts and reports only a sanitized first line', async t => {
  const exec = t.mock.method(childProcess, 'execFile', (_file: string, _args: string[], _options: childProcess.ExecFileOptions,
    callback: (error: Error, stdout: string, stderr: string) => void) => {
    callback(new Error('failed'), '', 'fatal: https://test@example.invalid/dist\nsecond line');
  });
  await assert.rejects(gitRunner('plugin')(fetchDist),
    { message: 'fatal: https://***@example.invalid/dist' });
  const { env, timeout, windowsHide } = exec.mock.calls[0].arguments[2] ?? {};
  assert.ok(env);
  assert.equal(timeout, 30_000);
  assert.equal(windowsHide, true);
  assert.equal(env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(env.GCM_INTERACTIVE, 'never');
  assert.equal(env.GIT_ASKPASS, '');
  assert.equal(env.SSH_ASKPASS_REQUIRE, 'never');
});

test('Update skips ZIP installs and distinguishes current, available and failed checks', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mi-check-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const calls: string[][] = [];
  const run: Run = async args => {
    calls.push(args);
    return args[0] === 'fetch' ? '' : '{"version":"0.5.2"}';
  };
  assert.deepEqual(await checkUpdate(dir, '0.5.1', run), { kind: 'nogit' });
  assert.deepEqual(calls, []);
  await mkdir(join(dir, '.git'));
  assert.deepEqual(await checkUpdate(dir, '0.5.1', run), { kind: 'available', latest: '0.5.2' });
  assert.deepEqual(calls, [fetchDist, ['show', 'origin/dist:manifest.json']]);
  assert.deepEqual(await checkUpdate(dir, '0.5.2', run), { kind: 'current' });
  assert.deepEqual(await checkUpdate(dir, '0.6.0', run), { kind: 'current' });
  assert.deepEqual(await checkUpdate(dir, '0.5.1', async () => { throw new Error('offline'); }),
    { kind: 'error', message: 'offline' });
  assert.equal((await checkUpdate(dir, '0.5.1', async () => '{}')).kind, 'error');
  await applyUpdate(run);
  assert.deepEqual(calls.slice(-2), [fetchDist, ['merge', '--ff-only', 'refs/remotes/origin/dist']]);
});

test('Update fast-forwards dist and preserves local settings and conflicting edits', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mi-update-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = gitRunner(root);
  const source = gitRunner(join(root, 'source'));
  const dir = join(root, 'plugin');
  const publish = async (version: string) => {
    await writeFile(join(root, 'source', 'manifest.json'), JSON.stringify({ version }));
    await source(['add', 'manifest.json']);
    await source(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', version]);
    await source(['push', 'origin', 'dist']);
  };
  await git(['init', '--bare', 'remote.git']);
  await git(['init', '-b', 'dist', 'source']);
  await source(['remote', 'add', 'origin', join(root, 'remote.git')]);
  await publish('0.5.1');
  await git(['clone', '-b', 'dist', 'remote.git', 'plugin']);
  const data = join(dir, 'data.json');
  const manifest = join(dir, 'manifest.json');
  await writeFile(data, '{"updateCheck":false}');
  await publish('0.5.2');
  assert.deepEqual(await checkUpdate(dir, '0.5.1'), { kind: 'available', latest: '0.5.2' });
  assert.equal(JSON.parse(await readFile(manifest, 'utf8')).version, '0.5.1');
  await applyUpdate(gitRunner(dir));
  assert.equal(JSON.parse(await readFile(manifest, 'utf8')).version, '0.5.2');
  assert.equal(await readFile(data, 'utf8'), '{"updateCheck":false}');

  await gitRunner(dir)(['config', '--add', 'branch.dist.merge', 'refs/heads/main']);
  await publish('0.5.3');
  await applyUpdate(gitRunner(dir));
  assert.equal(JSON.parse(await readFile(manifest, 'utf8')).version, '0.5.3');

  await writeFile(manifest, 'local edit');
  await publish('0.5.4');
  await assert.rejects(applyUpdate(gitRunner(dir)), (error: Error) => !/[\r\n]/.test(error.message));
  assert.equal(await readFile(manifest, 'utf8'), 'local edit');
  assert.equal(await readFile(data, 'utf8'), '{"updateCheck":false}');
});
