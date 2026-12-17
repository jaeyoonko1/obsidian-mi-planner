import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const pack = join(root, 'tools/release/github-assets.mjs');
const read = path => readFileSync(path, 'utf8');
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const ps = ['-NoProfile', '-ExecutionPolicy', 'Bypass'];

function run(program, args, options) {
  const result = spawnSync(program, args, { timeout: 30000, ...options });
  if (result.error) throw result.error;
  const bytes = Buffer.concat([result.stdout, result.stderr]);
  const output = bytes.toString('utf8');
  return { status: result.status, output: output.includes('�') ? new TextDecoder('euc-kr').decode(bytes) : output };
}

function success({ status, output }) {
  assert.equal(status, 0, output);
  return output;
}

function fixture(t, { hasConfig = true, hasList = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mi-install-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, '릴리스 [1]');
  const vault = join(dir, '시험 볼트 [1]');
  const config = join(vault, '.obsidian');
  const list = join(config, 'community-plugins.json');
  const appData = join(dir, 'profile');
  const script = join(source, 'install.ps1');
  mkdirSync(hasConfig ? config : vault, { recursive: true });
  mkdirSync(join(appData, 'obsidian'), { recursive: true });
  if (hasConfig) {
    if (hasList) writeFileSync(list, '[\r\n  "another-plugin"\r\n]\r\n');
    writeFileSync(join(config, 'appearance.json'), '{"cssTheme":"Existing"}');
  }
  success(run(process.execPath, [pack, '--out', source], { cwd: dir }));
  const env = { ...process.env, APPDATA: appData, MI_SOURCE: '', MI_VAULT: '' };
  const install = () => run('powershell.exe', [...ps, '-NonInteractive', '-File', join(root, 'install.ps1'),
    '-Source', source, '-Vault', vault], { cwd: dir, env });
  return { dir, source, vault, config, list, appData, script, env, install };
}

function snapshot(path) {
  return Object.fromEntries(readdirSync(path, { withFileTypes: true }).map(entry => {
    const child = join(path, entry.name);
    return [entry.name, entry.isDirectory() ? snapshot(child) : digest(child)];
  }));
}

test('package covers all seven assets and installation preserves other plugins and appearance', t => {
  const { source, config, list, install } = fixture(t);
  const files = {
    'main.js': 'plugins/mi-planner/main.js',
    'manifest.json': 'plugins/mi-planner/manifest.json',
    'styles.css': 'plugins/mi-planner/styles.css',
    'theme.css': 'themes/MI Aurora/theme.css',
    'theme-manifest.json': 'themes/MI Aurora/manifest.json',
  };
  const names = [...Object.keys(files), 'install.ps1', 'install.cmd'];
  assert.deepEqual(readdirSync(source).sort(), [...names, 'checksums.txt'].sort());
  assert.deepEqual(read(join(source, 'checksums.txt')).trim().split(/\r?\n/).sort(),
    names.map(name => `${digest(join(source, name))}  ${name}`).sort());
  const output = success(install());
  assert.ok(output.includes(JSON.parse(read(join(root, 'plugin/manifest.json'))).version));
  for (const [name, path] of Object.entries(files)) {
    const original = name.startsWith('theme') ? join(root, 'theme/MI Aurora', name.replace('theme-', ''))
      : join(root, 'plugin/dist', name);
    assert.equal(digest(join(config, path)), digest(original));
  }
  assert.equal(read(list), '[\r\n  "another-plugin",\r\n  "mi-planner"\r\n]\r\n');
  assert.equal(read(join(config, 'appearance.json')), '{"cssTheme":"Existing"}');
});

test('update backs up both directories, keeps settings and enables the plugin once', t => {
  const { config, list, install } = fixture(t);
  success(install());
  const plugins = join(config, 'plugins');
  writeFileSync(join(plugins, 'mi-planner/main.js'), 'previous plugin');
  writeFileSync(join(plugins, 'mi-planner/data.json'), '{"example":true}');
  writeFileSync(join(config, 'themes/MI Aurora/theme.css'), 'previous theme');
  success(install());
  assert.deepEqual(JSON.parse(read(list)), ['another-plugin', 'mi-planner']);
  const backups = readdirSync(plugins).filter(name => name.startsWith('.mi-planner-backup-'));
  assert.equal(backups.length, 1);
  const backup = join(plugins, backups[0]);
  assert.equal(read(join(backup, 'mi-planner/main.js')), 'previous plugin');
  assert.equal(read(join(backup, 'MI Aurora/theme.css')), 'previous theme');
  assert.equal(read(join(plugins, 'mi-planner/data.json')), '{"example":true}');
  assert.equal(digest(join(plugins, 'mi-planner/main.js')), digest(join(root, 'plugin/dist/main.js')));
});

test('a corrupt theme fails verification before any vault change', t => {
  const { source, vault, install } = fixture(t);
  const before = snapshot(vault);
  writeFileSync(join(source, 'theme.css'), 'corrupt');
  const result = install();
  assert.notEqual(result.status, 0);
  assert.match(result.output, /SHA-256/);
  assert.deepEqual(snapshot(vault), before);
});

test('a missing checksum cannot silently exclude a plugin asset from verification', t => {
  const { source, vault, install } = fixture(t);
  const checksums = join(source, 'checksums.txt');
  writeFileSync(checksums, read(checksums).replace(/^.*  main\.js\r?\n/m, ''));
  const before = snapshot(vault);
  const result = install();
  assert.notEqual(result.status, 0);
  assert.match(result.output, /main\.js SHA-256/);
  assert.deepEqual(snapshot(vault), before);
});

test('an unexpected plugin list shape is never overwritten', t => {
  const { vault, list, install } = fixture(t);
  writeFileSync(list, '{"plugins":["another-plugin"]}');
  const before = snapshot(vault);
  const result = install();
  assert.notEqual(result.status, 0);
  assert.match(result.output, /community-plugins\.json/);
  assert.deepEqual(snapshot(vault), before);
});

test('no vault and no registry produces guidance and a failing exit code', t => {
  const { vault, install } = fixture(t, { hasConfig: false });
  const result = install();
  assert.notEqual(result.status, 0);
  assert.match(result.output, /볼트/);
  assert.match(result.output, /Obsidian/);
  assert.deepEqual(readdirSync(vault), []);
});

test('a locked plugin list rolls back both directories after staging', t => {
  const { env, source, vault, config, script, list } = fixture(t);
  for (const path of ['plugins/mi-planner', 'themes/MI Aurora']) {
    mkdirSync(join(config, path), { recursive: true });
    writeFileSync(join(config, path, 'original'), path);
  }
  const before = snapshot(vault);
  const result = run('powershell.exe', [...ps, '-NonInteractive', '-Command',
    "Set-Location -LiteralPath $env:MI_CWD; $lock = [IO.File]::Open($env:MI_LIST, 'Open', 'Read', 'Read'); " +
    'try { & $env:MI_SCRIPT } finally { $lock.Dispose() }'],
  { cwd: vault, env: { ...env, MI_SOURCE: source, MI_SCRIPT: script, MI_LIST: list, MI_CWD: vault } });
  assert.notEqual(result.status, 0);
  assert.match(result.output, /되돌렸습니다/);
  assert.match(result.output, /Replace/);
  assert.deepEqual(snapshot(vault), before);
});

test('PowerShell 5.1 can pipe a charset-less release asset and create a new list', t => {
  const { dir, env, source, vault, list, script } = fixture(t, { hasList: false });
  // Windows PowerShell decodes application/octet-stream as Latin-1 in Invoke-RestMethod.
  const output = success(run('powershell.exe', [...ps, '-NonInteractive', '-Command',
    '[Text.Encoding]::GetEncoding(28591).GetString([IO.File]::ReadAllBytes($env:MI_SCRIPT)) | Invoke-Expression'],
  { cwd: dir, env: { ...env, MI_SOURCE: source, MI_VAULT: vault, MI_SCRIPT: script } }));
  assert.match(output, /설치 완료/);
  assert.deepEqual(JSON.parse(read(list)), ['mi-planner']);
});

test('a numbered registry choice installs only in the selected vault and removes existing duplicates', t => {
  const { dir, env, source, vault, list, appData, script } = fixture(t);
  const other = join(dir, 'other');
  mkdirSync(join(other, '.obsidian'), { recursive: true });
  writeFileSync(join(appData, 'obsidian/obsidian.json'), JSON.stringify({
    vaults: { a: { path: other }, b: { path: vault } },
  }));
  writeFileSync(list, '\uFEFF["mi-planner","another-plugin","mi-planner"]');
  const output = success(run('powershell.exe', [...ps, '-File', script, '-Source', source],
    { cwd: dir, env, input: '2\r\n' }));
  assert.ok(output.includes('  2) 시험 볼트 [1]  (' + vault + ')'), output);
  assert.equal(read(list), '["mi-planner","another-plugin"]');
  assert.deepEqual(snapshot(other), { '.obsidian': {} });
});

test('CMD in Downloads lists vaults by name and installs only in the chosen vault', t => {
  const { dir, source, env, appData, vault, config, list } = fixture(t);
  const downloads = join(dir, 'Downloads');
  const other = join(dir, 'My Notes');
  mkdirSync(downloads);
  mkdirSync(join(other, '.obsidian'), { recursive: true });
  writeFileSync(join(appData, 'obsidian/obsidian.json'), JSON.stringify({
    vaults: { a: { path: other }, b: { path: vault } },
  }));
  // Keep the test offline while exercising the packaged batch launcher.
  for (const name of ['install.cmd', 'install.ps1']) copyFileSync(join(source, name), join(downloads, name));
  const before = snapshot(downloads);
  const output = success(run('cmd.exe', ['/d', '/c', '.\\install.cmd'], {
    cwd: downloads, input: '2\r\n\r\n', env: { ...env, MI_SOURCE: source },
  }));
  assert.deepEqual(snapshot(downloads), before);
  assert.deepEqual(snapshot(other), { '.obsidian': {} });
  assert.deepEqual(JSON.parse(read(list)), ['another-plugin', 'mi-planner']);
  assert.equal(digest(join(config, 'plugins/mi-planner/main.js')), digest(join(source, 'main.js')));
  assert.ok(output.includes('  1) My Notes  (' + other + ')'), output);
  assert.ok(output.includes('  2) 시험 볼트 [1]  (' + vault + ')'), output);
  assert.match(output, /볼트 번호.*\r?\nEnter the vault number/);
  assert.match(output, /설치 완료.*\r?\n.*Installation complete/);
  assert.match(output, /아무 키나 누르면 창이 닫힙니다.*\r?\nPress any key to close/);
});

test('CMD uses its own vault and local script even when started elsewhere', t => {
  const { dir, source, vault, env, list } = fixture(t);
  for (const name of ['install.ps1', 'install.cmd']) copyFileSync(join(source, name), join(vault, name));
  success(run('cmd.exe', ['/d', '/c', 'call "%MI_TEST_CMD%"'], {
    cwd: dir, windowsVerbatimArguments: true, input: '\r\n',
    env: { ...env, MI_SOURCE: source, MI_TEST_CMD: join(vault, 'install.cmd') },
  }));
  assert.deepEqual(JSON.parse(read(list)), ['another-plugin', 'mi-planner']);
});

test('packaging stops before writing assets when dist has a stale version', t => {
  const { dir, source } = fixture(t);
  const isolatedPack = join(dir, 'tools/release/github-assets.mjs');
  mkdirSync(join(dir, 'tools/release'), { recursive: true });
  mkdirSync(join(dir, 'plugin/dist'), { recursive: true });
  copyFileSync(pack, isolatedPack);
  writeFileSync(join(dir, 'plugin/manifest.json'), '{"id":"mi-planner","version":"1.2.3"}');
  writeFileSync(join(dir, 'plugin/dist/manifest.json'), '{"id":"mi-planner","version":"1.2.2"}');
  const before = snapshot(source);
  const result = run(process.execPath, [isolatedPack, '--out', source], { cwd: dir });
  assert.notEqual(result.status, 0);
  assert.match(result.output, /npm run build/);
  assert.deepEqual(snapshot(source), before);
});
