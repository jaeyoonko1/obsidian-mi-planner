import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { readZip, writeZip } from './archive.mjs';
import { assemble, pluginDir, sha256, verifyContents } from './package.mjs';

const run = promisify(execFile);
const tmp = fileURLToPath(new URL('../../qa/.tmp/', import.meta.url));
await mkdir(tmp, { recursive: true });
const temp = await mkdtemp(join(tmp, 'fix-launch-'));
const verifyCli = fileURLToPath(new URL('../verify-release.mjs', import.meta.url));
const buildCli = fileURLToPath(new URL('../build-release.mjs', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJf0AAAAASUVORK5CYII=', 'base64');

async function put(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
}

async function fixture(version) {
  const root = join(temp, `합성 원본 ${version}`);
  const paths = {
    'plugin/package.json': JSON.stringify({ version }),
    'plugin/dist/manifest.json': JSON.stringify({ id: 'mi-planner', version, name: 'MI-Planner fixture', minAppVersion: '1.0.0', isDesktopOnly: true }),
    'plugin/dist/main.js': `module.exports = class extends require('obsidian').Plugin {}; // ${version}\n`,
    'plugin/dist/styles.css': `/* ${version} */\n`,
    'theme/MI Graphite/manifest.json': '{"name":"MI Graphite","version":"1.0.0","minAppVersion":"1.0.0"}',
    'theme/MI Graphite/theme.css': '/* synthetic */\n',
    'sample-vault/MI/노트/합성 노트.md': '# 합성 데이터\n',
    'qa/screens/WP-19/합성 테스트.png': png,
  };
  for (const [path, data] of Object.entries(paths)) await put(join(root, path), data);
  const { zip } = await assemble(root, true);
  assert.deepEqual((await assemble(root, true)).zip, zip);
  const filename = `MI-Planner-${version}.zip`;
  const output = join(root, '출력 폴더');
  const archive = join(output, filename);
  await mkdir(join(root, 'tools'));
  await cp(buildCli, join(root, 'tools/build-release.mjs'));
  await cp(join(dirname(buildCli), 'release'), join(root, 'tools/release'), { recursive: true });
  await run(process.execPath, [join(root, 'tools/build-release.mjs'), '--out', output, '--with-sample']);
  assert.deepEqual(await readFile(archive), zip);
  assert.equal(await readFile(`${archive}.sha256`, 'utf8'), `${sha256(zip)}  ${filename}\n`);
  await run(process.execPath, [verifyCli, archive]);
  return { root, zip, archive };
}

const win = process.env.SystemRoot;
const powershell = win && join(win, 'System32/WindowsPowerShell/v1.0/powershell.exe');
const cmd = win && join(win, 'System32/cmd.exe');
const ps = (script, env) => run(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { env, timeout: 30_000 });

async function extract(archive, destination) {
  await ps('Expand-Archive -LiteralPath $env:FIXTURE_ZIP -DestinationPath $env:FIXTURE_OUT', {
    ...process.env, FIXTURE_ZIP: archive, FIXTURE_OUT: destination,
  });
}

async function windowsTests(old, next) {
  const installed = join(temp, '설치 폴더 [한글]!');
  const incoming = join(temp, '새 버전 [한글]!');
  await extract(old.archive, installed);
  await extract(next.archive, incoming);
  const oldPlugin = join(installed, pluginDir);
  const incomingPlugin = join(incoming, pluginDir);
  const note = join(installed, 'MI-Vault/MI/노트/합성 노트.md');
  const user = join(oldPlugin, '추가 폴더/사용자 설정.txt');
  const settings = join(oldPlugin, 'data.json');
  const noteBytes = await readFile(note);
  const oldMain = await readFile(join(oldPlugin, 'main.js'));
  const oldStyles = await readFile(join(oldPlugin, 'styles.css'));
  const profileApp = join(temp, 'Do not write profiles');
  await put(join(profileApp, 'obsidian/obsidian.json'), 'guard');
  await put(user, '보존');
  await put(settings, '{"이름":"합성"}');

  const launcher = join(temp, '실행 검사.exe');
  await ps(`$ErrorActionPreference = 'Stop'
    Add-Type -Language CSharp -OutputType ConsoleApplication -OutputAssembly $env:FIXTURE_EXE -TypeDefinition '
    using System;
    using System.IO;
    public class PilotFixture {
      public static void Main(string[] args) {
        if (args.Length == 1 && args[0] == "--hold") { Console.ReadLine(); return; }
        var log = Environment.GetEnvironmentVariable("FIXTURE_LOG");
        File.WriteAllLines(log + ".pending", new [] { Environment.GetEnvironmentVariable("APPDATA"), Environment.GetEnvironmentVariable("LOCALAPPDATA") });
        File.AppendAllLines(log + ".pending", args);
        File.Move(log + ".pending", log);
      }
    }'`, { ...process.env, FIXTURE_EXE: launcher });
  const log = join(temp, 'child.txt');
  const env = { ...process.env, APPDATA: profileApp, LOCALAPPDATA: profileApp, MI_OBSIDIAN_EXE: launcher, FIXTURE_LOG: log, MI_PILOT_TARGET: installed, MI_PILOT_QA: '0' };
  const fixtureHash = sha256(await readFile(launcher));
  const batch = async (name, cwd, options = {}) => {
    const childEnv = { ...env, ...options };
    assert.equal(childEnv.APPDATA, profileApp);
    assert.equal(childEnv.LOCALAPPDATA, profileApp);
    assert.equal(childEnv.MI_OBSIDIAN_EXE, launcher);
    assert.equal(sha256(await readFile(launcher)), fixtureHash);
    await rm(log, { force: true });
    await run(cmd, ['/d', '/c', `.\\${name}`], { cwd, env: childEnv, timeout: 30_000 });
    // The normal launcher returns before the child has necessarily written its arguments.
    if (name === 'Start.cmd') {
      const deadline = Date.now() + 3000;
      while (true) {
        try { await readFile(log); break; }
        catch (error) {
          if (error.code !== 'ENOENT' || Date.now() >= deadline) throw error;
          await delay(25);
        }
      }
    }
  };
  const profile = join(installed, '.mi-pilot/Profile');
  await batch('Start-Isolated.cmd', installed);
  const child = (await readFile(log, 'utf8')).trimEnd().split(/\r?\n/);
  assert.deepEqual(child.slice(0, 2), [join(installed, '.mi-pilot/Roaming'), join(installed, '.mi-pilot/Local')]);
  assert.ok(child.includes(`--user-data-dir=${profile}`));
  assert.ok(child.includes('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'));
  assert.ok(!child.some((arg) => arg.includes('remote-debugging')));
  for (const directory of [profile, join(child[0], 'obsidian')]) {
    const registration = JSON.parse(await readFile(join(directory, 'obsidian.json'), 'utf8'));
    assert.equal(registration.updateDisabled, true);
    assert.equal(registration.checkForUpdates, false);
    assert.deepEqual(Object.values(registration.vaults).map(({ path }) => path), [join(installed, 'MI-Vault')]);
  }
  await batch('Start-Isolated.cmd', installed, { MI_PILOT_QA: '1' });
  const qaChild = await readFile(log, 'utf8');
  assert.ok(qaChild.includes('--remote-debugging-address=127.0.0.1'));
  assert.ok(qaChild.includes('--remote-debugging-port=0'));
  const registry = join(profileApp, 'obsidian/obsidian.json');
  await assert.rejects(batch('Start.cmd', installed, { MI_PILOT_QA: '1' }), /Start-Isolated/);
  await assert.rejects(batch('Start.cmd', installed), /obsidian.json/);
  assert.equal(await readFile(registry, 'utf8'), 'guard');
  const existing = { vaults: { other: { path: join(temp, '별도 볼트'), open: true, ts: 123 } }, nested: { values: [1, false, '합성'] } };
  await put(registry, JSON.stringify(existing));
  const vault = join(installed, 'MI-Vault');
  await batch('Start.cmd', installed);
  assert.equal(await readFile(registry + '.mi-backup', 'utf8'), JSON.stringify(existing));
  const registered = JSON.parse(await readFile(registry, 'utf8'));
  const [key] = Object.keys(registered.vaults).filter(id => id !== 'other');
  assert.match(key, /^[0-9a-f]{16}$/);
  assert.equal(registered.vaults[key].path, vault);
  assert.equal(registered.vaults[key].open, true);
  assert.ok(registered.vaults[key].ts > 0);
  delete registered.vaults[key];
  assert.deepEqual(registered, existing);
  await batch('Start.cmd', installed);
  const stable = await readFile(registry, 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(stable).vaults).sort(), [key, 'other'].sort());
  assert.deepEqual((await readFile(log, 'utf8')).trimEnd().split(/\r?\n/), [profileApp, profileApp]);
  const local = join(profileApp, 'Programs/Obsidian/Obsidian.exe');
  const system = join(temp, 'Program Files/Obsidian/Obsidian.exe');
  const protocol = join(temp, 'Protocol path/Obsidian.exe');
  for (const file of [local, system, protocol]) await cp(launcher, file);
  const probe = spawn(local, ['--hold'], { env, windowsHide: true });
  const closed = new Promise((resolve, reject) => { probe.once('close', resolve); probe.once('error', reject); });
  try {
    await assert.rejects(batch('Start-Isolated.cmd', installed), /종료/);
    await batch('Start.cmd', installed);
    assert.equal(await readFile(registry, 'utf8'), stable);
    const args = (await readFile(log, 'utf8')).trimEnd().split(/\r?\n/);
    assert.deepEqual(args.slice(0, 2), [profileApp, profileApp]);
    assert.equal(args.length, 3);
    assert.match(args[2], /^obsidian:\/\/open\?path=[%a-zA-Z0-9.!_-]+$/);
    assert.equal(decodeURIComponent(args[2].split('=')[1]), vault);
  } finally {
    probe.stdin.end();
    await closed;
  }
  await ps(`
    . $env:FIXTURE_COMMON
    # Windows can restore ProgramFiles while creating the child process.
    $env:ProgramFiles = $env:FIXTURE_PROGRAMFILES
    function Get-ObsidianProtocolCommand { '"' + $env:FIXTURE_PROTOCOL + '" "--ignored" "%1"' }
    if ((Get-ObsidianExecutable) -ne $env:MI_OBSIDIAN_EXE) { throw 'override' }
    $env:MI_OBSIDIAN_EXE = 'missing.exe'
    if ((Get-ObsidianExecutable) -ne $env:FIXTURE_LOCAL) { throw 'local' }
    $env:LOCALAPPDATA = $null
    if ((Get-ObsidianExecutable) -ne $env:FIXTURE_SYSTEM) { throw 'system' }
    $env:ProgramFiles = $null
    if ((Get-ObsidianExecutable) -ne $env:FIXTURE_PROTOCOL) { throw 'protocol' }
    function Get-ObsidianProtocolCommand { '"unrelated.exe" "%1"' }
    $rejected = $false
    try { Get-ObsidianExecutable } catch {
        if ($_.Exception.Message -notmatch 'obsidian.md/download') { throw }
        $rejected = $true
    }
    if (!$rejected) { throw 'accepted wrong handler' }
    Write-Output 'handler rejection verified'
  `, { ...env, FIXTURE_PROGRAMFILES: dirname(dirname(system)), FIXTURE_COMMON: join(installed, 'Pilot.Common.ps1'),
    FIXTURE_LOCAL: local, FIXTURE_SYSTEM: system, FIXTURE_PROTOCOL: protocol });
  console.log('Windows Start: existing registry, backup, idempotence, running URI, isolated flags, QA guard and executable order passed');

  const newMain = await readFile(join(incomingPlugin, 'main.js'));
  await put(join(incomingPlugin, 'main.js'), 'corrupt');
  await assert.rejects(batch('Update.cmd', incoming), /해시/);
  assert.deepEqual(await readFile(join(oldPlugin, 'main.js')), oldMain);
  await put(join(incomingPlugin, 'main.js'), newMain);
  await batch('Update.cmd', incoming);
  assert.deepEqual(await readFile(join(oldPlugin, 'main.js')), newMain);
  assert.deepEqual(await readFile(note), noteBytes);
  assert.equal(await readFile(user, 'utf8'), '보존');
  assert.equal(await readFile(settings, 'utf8'), '{"이름":"합성"}');
  const backupRoot = join(installed, '_rollback');
  const [id, ...other] = await readdir(backupRoot);
  assert.equal(other.length, 0);
  const backup = join(backupRoot, id, 'mi-planner-0.1.0');
  assert.deepEqual(await readFile(join(backup, 'main.js')), oldMain);
  assert.deepEqual(await readFile(join(backup, 'styles.css')), oldStyles);
  assert.equal(await readFile(join(backup, 'data.json'), 'utf8'), '{"이름":"합성"}');
  await assert.rejects(batch('Update.cmd', incoming), /새 버전/);

  const restoreRoot = join(temp, '복구 시험');
  await put(join(restoreRoot, 'active/data.json'), '복원 데이터');
  await ps(`. $env:FIXTURE_COMMON; try { Install-PilotStage (Join-Path $env:FIXTURE_DIR 'active') (Join-Path $env:FIXTURE_DIR 'missing-stage') (Join-Path $env:FIXTURE_DIR 'backup'); exit 8 } catch { if (!(Test-Path -LiteralPath (Join-Path $env:FIXTURE_DIR 'active/data.json'))) { exit 9 } }`, {
    ...env, FIXTURE_COMMON: join(installed, 'Pilot.Common.ps1'), FIXTURE_DIR: restoreRoot,
  });
  assert.equal(await readFile(join(restoreRoot, 'active/data.json'), 'utf8'), '복원 데이터');
  console.log('Windows fixture: ZIP extraction, Start isolation, optional loopback CDP flags, update, preserved user data and rollback passed');
}

async function realStart(archive) {
  const installed = join(temp, '실제 앱 격리 시험');
  await extract(archive, installed);
  const child = spawn(cmd, ['/d', '/c', '.\\Start-Isolated.cmd'], {
    cwd: installed, env: { ...process.env, MI_PILOT_QA: '1', MI_OBSIDIAN_EXE: process.env.MI_PILOT_SELFTEST_OBSIDIAN }, windowsHide: true,
  });
  let output = '';
  let exited = false;
  const completion = new Promise((resolve) => child.once('close', resolve));
  child.stdout.on('data', (data) => { output += data.toString('utf8'); });
  child.stderr.on('data', (data) => { output += data.toString('utf8'); });
  child.once('exit', () => { exited = true; });
  try {
    const deadline = Date.now() + 25_000;
    while (!exited && Date.now() < deadline) {
      const portFile = await readFile(join(installed, '.mi-pilot/Profile/DevToolsActivePort'), 'utf8').catch(() => '');
      const port = /^([1-9]\d*)\r?\n/.exec(portFile)?.[1];
      if (port) {
        const targets = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) })
          .then((response) => response.json()).catch(() => []);
        for (const target of targets.filter((page) => page.type === 'page')) {
          const socket = new WebSocket(target.webSocketDebuggerUrl);
          const vault = await new Promise((resolve) => {
            const timeout = setTimeout(() => resolve(null), 1500);
            socket.addEventListener('open', () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'globalThis.app?.vault?.adapter?.getBasePath?.()', returnByValue: true } })));
            socket.addEventListener('message', (event) => {
              clearTimeout(timeout);
              resolve(JSON.parse(event.data).result?.result?.value);
            });
            socket.addEventListener('error', () => { clearTimeout(timeout); resolve(null); });
          });
          socket.close();
          if (typeof vault === 'string' && vault.replaceAll('/', '\\') === join(installed, 'MI-Vault')) {
            console.log('Actual Obsidian: selected MI-Vault from the extracted fixture');
            return;
          }
        }
      }
      await delay(200);
    }
    throw new Error(`Actual Obsidian did not report the fixture vault through loopback CDP. ${output.trim()}`);
  } finally {
    const pid = /MI_PILOT_PID=(\d+)/.exec(output)?.[1];
    if (pid && !exited) await run(join(win, 'System32/taskkill.exe'), ['/PID', pid, '/T', '/F']).catch(() => {});
    if (!exited) child.kill();
    await completion;
  }
}

try {
  const old = await fixture('0.1.0');
  const next = await fixture('0.1.1');
  const entries = readZip(old.zip);
  const config = (name) => JSON.parse(entries.get(`MI-Vault/.obsidian/${name}.json`));
  assert.deepEqual(config('appearance'), { cssTheme: 'MI Graphite', theme: 'obsidian' });
  const workspace = config('workspace');
  for (const [position, type, width] of [['left', 'mi-nav', 264], ['main', 'mi-today'], ['right', 'mi-inspector', 336]]) {
    const pane = workspace[position];
    const tabs = pane.children[0];
    const leaf = tabs.children[tabs.currentTab];
    assert.equal(leaf.state.type, type);
    assert.equal(pane.width, width);
    if (width) assert.equal(pane.collapsed, false);
    else assert.equal(leaf.id, workspace.active);
  }
  for (const name of ['workspace', 'appearance']) {
    const invalid = new Map(entries).set(`MI-Vault/.obsidian/${name}.json`, Buffer.from('{}'));
    await assert.rejects(verifyContents(invalid, '0.1.0'), /Unexpected vault config/);
  }
  const guide = readZip(next.zip).get('README.html').toString();
  for (const phrase of ['MI-Planner 0.1.1', 'Start.cmd', '신뢰', '시작하기', '더 보기', 'Start-Isolated.cmd', 'Update.cmd', '_rollback']) {
    assert.ok(guide.includes(phrase), phrase);
  }
  assert.equal(guide.match(/<li>/g).length, 3);
  console.log('Vault fixture: dark MI Graphite, visible dock widths, active today, configuration guards and README passed');
  for (const name of ['../outside.md', 'C:/outside.md', 'con.txt', 'a/../../b', 'A:B']) {
    assert.throws(() => writeZip(new Map([[name, png]])), /Unsafe archive path/);
  }
  assert.throws(() => writeZip(new Map([['screens/A.png', png], ['Screens/a.png', png]])), /Conflicting/);
  const wrongDirectory = Buffer.from(old.zip);
  wrongDirectory[wrongDirectory.length - 6] ^= 1;
  assert.throws(() => readZip(wrongDirectory), /canonical archive/);
  await assert.rejects(verifyContents(entries, '0.2.0'), /version/);
  await assert.rejects(verifyContents(new Map([...entries, ['node_modules/file', png]]), '0.1.0'), /Unexpected release entry/);
  entries.set(`${pluginDir}/main.js`, Buffer.from('tampered'));
  await assert.rejects(verifyContents(entries, '0.1.0'), /payload hashes/);
  await put(`${old.archive}.sha256`, `${'0'.repeat(64)}  MI-Planner-0.1.0.zip\n`);
  await assert.rejects(run(process.execPath, [verifyCli, old.archive]), /sidecar disagree/);
  console.log('Archive fixture: deterministic bytes, ZIP structure, path guards, versions and hashes passed');
  if (process.platform === 'win32') {
    await windowsTests(old, next);
    if (process.env.MI_PILOT_SELFTEST_OBSIDIAN) await realStart(old.archive);
    else console.log('Actual Obsidian: skipped (MI_PILOT_SELFTEST_OBSIDIAN unset)');
  } else console.log('Windows CMD and PowerShell fixture: skipped (Windows required)');
} finally {
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
