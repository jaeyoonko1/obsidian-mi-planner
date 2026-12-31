import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../', import.meta.url));
const loopback = '127.0.0.1';

function findExecutable() {
  const candidates = [
    process.env.OBSIDIAN_EXE,
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'Obsidian', 'Obsidian.exe'),
    resolve(repo, '..', 'MI-Studio', 'Runtime-1.13.7', 'Obsidian.exe'),
  ];
  const executable = candidates.find(path => path && existsSync(path));
  if (!executable) throw new Error('Obsidian.exe를 찾지 못했습니다. OBSIDIAN_EXE에 실행 파일을 지정하세요.');
  return resolve(executable);
}

async function freeLoopbackPort() {
  // Windows can allocate a port that Fetch rejects before reaching the CDP endpoint.
  const restricted = new Set([1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000,
    6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);
  for (let attempt = 0; attempt < 16; attempt++) {
    const listener = createTcpServer();
    listener.listen(0, loopback);
    await once(listener, 'listening');
    const { port } = listener.address();
    listener.close();
    await once(listener, 'close');
    if (port > 1024 && !restricted.has(port)) return port;
  }
  throw new Error('격리 시험용 로컬 포트를 할당하지 못했습니다. 동적 포트 범위를 확인하세요.');
}

/** A kept profile survives close(), so a test can start the app again after killing it. */
export async function launchObsidian(vaultPath, keptProfile) {
  const executable = findExecutable();
  const profileRoot = join(repo, 'qa', '.profiles');
  await mkdir(profileRoot, { recursive: true });
  const profile = keptProfile ?? await mkdtemp(join(profileRoot, 'obsidian-'));
  const externalRequests = [];
  const proxy = createServer((request, response) => {
    externalRequests.push(`${request.method} ${request.url}`);
    response.writeHead(403).end();
  });
  proxy.on('connect', (request, socket) => {
    externalRequests.push(`CONNECT ${request.url}`);
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  });
  let child;
  let exited;
  let processError;
  let output = '';
  async function close() {
    if (child?.pid && child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
    if (proxy.listening) await new Promise(resolveClose => proxy.close(resolveClose));
    if (!keptProfile) await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }

  try {
    proxy.listen(0, loopback);
    await once(proxy, 'listening');
    const proxyAddress = `http://${loopback}:${proxy.address().port}`;
    const roaming = join(profile, 'roaming');
    const local = join(profile, 'local');
    await Promise.all([mkdir(join(roaming, 'obsidian'), { recursive: true }), mkdir(local, { recursive: true })]);
    const vaultId = 'a01b51d1a7a10000';
    const registration = JSON.stringify({
      updateDisabled: true,
      vaults: { [vaultId]: { path: resolve(vaultPath), ts: Date.now(), open: true } },
    });
    await Promise.all([
      writeFile(join(profile, 'obsidian.json'), registration),
      writeFile(join(roaming, 'obsidian', 'obsidian.json'), registration),
      writeFile(join(profile, `${vaultId}.json`), '{}'),
    ]);

    await rm(join(profile, 'DevToolsActivePort'), { force: true });
    const debugPort = await freeLoopbackPort();
    child = spawn(executable, [
      `--user-data-dir=${profile}`,
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${debugPort}`,
      `--proxy-server=${proxyAddress}`,
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
      '--disable-background-networking',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--disable-component-update',
      '--disable-quic',
      '--disable-sync',
      '--no-first-run',
    ], {
      cwd: profileRoot,
      env: { ...process.env, APPDATA: roaming, LOCALAPPDATA: local, HTTP_PROXY: proxyAddress, HTTPS_PROXY: proxyAddress, NO_PROXY: loopback },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    exited = new Promise(resolveExit => child.once('close', resolveExit));
    child.on('error', error => { processError = error; });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', chunk => { output = (output + chunk).slice(-8192); });
    }

    let endpoint;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (processError) throw processError;
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`Obsidian이 CDP 준비 전에 종료됐습니다 (${child.exitCode ?? child.signalCode}).`);
      }
      const activePort = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(error => {
        if (!['ENOENT','EBUSY'].includes(error.code)) throw error;
        return '';
      });
      const port = /^([1-9]\d*)\r?\n/m.exec(activePort)?.[1]
        ?? /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(output)?.[1];
      if (port) {
        const candidate = `http://${loopback}:${port}`;
        const response = await fetch(`${candidate}/json/version`, { signal: AbortSignal.timeout(500) }).catch(() => null);
        if (response?.ok) {
          endpoint = candidate;
          break;
        }
      }
      await delay(150);
    }
    if (!endpoint) throw new Error('30초 안에 격리 Obsidian CDP가 열리지 않았습니다.');
    return { endpoint, externalRequests, output: () => output, close };
  } catch (error) {
    await close();
    throw new Error(`${error.message}\n${output.trim()}`, { cause: error });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const vault = resolve(process.argv[2] ?? join(repo, 'sample-vault'));
  if (!existsSync(vault)) throw new Error(`볼트 폴더가 없습니다: ${basename(vault)}`);
  const run = await launchObsidian(vault);
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, async () => {
      if (stopping) return;
      stopping = true;
      await run.close();
      process.exitCode = run.externalRequests.length ? 1 : 0;
    });
  }
  console.log(run.endpoint);
}
