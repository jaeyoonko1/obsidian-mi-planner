import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import type { Browser, Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { closeTrustSettings, copyBuiltPlugin } from './harness';
// @ts-expect-error The shared fixture module has no declarations with allowJs disabled.
import { frontmatter, issueMarkdown, repo } from '../tools/vault-fixtures.mjs';

const { chromium, expect, test } = createRequire(import.meta.url)('../plugin/node_modules/@playwright/test/index.js') as typeof import('../plugin/node_modules/@playwright/test/index.js');
const runs = 30;
const loopback = '127.0.0.1';
const trust = /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/;
const path = '.obsidian/plugins/mi-planner';
const themePath = '.obsidian/themes/MI Aurora';

// Same fixture as B8 cold, installed once for the entire series.
async function populate(vault: string) {
  const config = join(vault, '.obsidian');
  await copyBuiltPlugin(vault);
  await cp(join(repo, 'theme/MI Aurora'), join(vault, themePath), { recursive: true });
  await writeFile(join(config, 'appearance.json'), JSON.stringify({ cssTheme:'MI Aurora', theme:'obsidian' }));
  await writeFile(join(config, 'community-plugins.json'), JSON.stringify(['mi-planner']));
  await writeFile(join(vault, path, 'data.json'), JSON.stringify({ name:'나', firstRunDone:true, density:'compact' }));
  for (const folder of ['MI/노트/합성','MI/이슈']) await mkdir(join(vault, folder), {recursive:true});
  // Bound the number of outstanding writes on Windows.
  for (let i = 0; i < 6000; i += 32) {
    await Promise.all(Array.from({ length: Math.min(32, 6000 - i) }, async (_, j) => {
      const n = i + j;
      const suffix = String(n % 5000 + 1).padStart(4,'0');
      if (n < 5000) {
        const id = 'N-' + suffix;
        await writeFile(join(vault, 'MI/노트/합성/' + id + '.md'),
          frontmatter({ mi_type:'note', mi_id:id, mi_order:n + 1, tags:['mi'] }, '- 합성 노트 ' + id));
      } else {
        const id = 'T-' + suffix;
        await writeFile(join(vault, 'MI/이슈/' + id + '.md'), issueMarkdown({ id, title:'합성 이슈 ' + id },
          { level:'issue', order:n - 4999, status:'todo', priority:'normal' }));
      }
    }));
  }
}

function record(info: TestInfo, name: string, samples: number[], limit?: number) {
  expect(samples).toHaveLength(runs);
  expect(samples.every(Number.isFinite)).toBe(true);
  const sorted = [...samples].sort((a, b) => a - b);
  const p50 = sorted[Math.ceil(0.50 * runs) - 1];
  const p95 = sorted[Math.ceil(0.95 * runs) - 1];
  const summary = JSON.stringify({ name, p50, p95, limit, samples });
  console.log(summary);
  info.attachments.push({ name, contentType: 'application/json', body: Buffer.from(summary) });
  if (limit !== undefined) expect.soft(p95, name).toBeLessThanOrEqual(limit);
}

// Follow perf-warm's relaunch flow to preserve vault registration and trust.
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

async function launch(vault: string, profile: string, proxyAddress: string, exercise: (page: Page, start: number) => Promise<void>) {
  const executable = findExecutable();
  const roaming = join(profile, 'roaming');
  const local = join(profile, 'local');
  const portFile = join(profile, 'DevToolsActivePort');
  await rm(portFile, { force: true });
  const start = Date.now();
  const child = spawn(executable, [
    `--user-data-dir=${profile}`,
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
    `--proxy-server=${proxyAddress}`,
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
    '--disable-background-networking', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--disable-component-update',
    '--in-process-gpu',
    '--disable-quic', '--disable-sync', '--no-first-run',
  ], {
    cwd: profile,
    env: { ...process.env, APPDATA: roaming, LOCALAPPDATA: local, HTTP_PROXY: proxyAddress, HTTPS_PROXY: proxyAddress, NO_PROXY: loopback },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const exited = new Promise<void>(done => child.once('close', () => done()));
  let output = '';
  let endpoint: string | undefined;
  let failure: Error | undefined;
  child.on('error', error => { failure = error; });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', chunk => {
      output = (output + chunk).slice(-8192);
      endpoint ??= /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\w-]+)\s/.exec(output)?.[1];
    });
  }
  let browser: Browser | undefined;
  try {
    while (!endpoint) {
      if (failure) throw failure;
      if (child.exitCode !== null || child.signalCode || Date.now() - start > 30_000) {
        throw Error('Obsidian CDP unavailable: ' + output);
      }
      const active = await readFile(portFile, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT' || error.code === 'EBUSY') return '';
        throw error;
      });
      const [port, socket] = active.split(/\r?\n/);
      if (/^\d+$/.test(port) && socket?.startsWith('/devtools/browser/')) {
        endpoint = `ws://${loopback}:${port}${socket}`;
      }
      if (!endpoint) await delay(20);
    }
    browser = await chromium.connectOverCDP(endpoint);
    const context = browser.contexts()[0];
    const page = context.pages().find(p => p.url().startsWith('app://obsidian.md/'))
      ?? context.pages().find(p => p.url() === 'about:blank')
      ?? await context.waitForEvent('page', { timeout: 20_000 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await exercise(page, start);
    expect(await page.evaluate(() => window.app?.vault.getName())).toBe(basename(vault));
    await page.evaluate(() => { setTimeout(() => window.close(), 0); });
    await Promise.race([exited, delay(10_000, undefined, { ref: false })]);
    if (child.exitCode !== 0) throw Error('Obsidian did not exit cleanly: ' + child.exitCode);
  } finally {
    if (child.pid && child.exitCode === null && !child.signalCode) child.kill();
    await exited;
    await browser?.close();
  }
}

async function navigatorReady(page: Page) {
  const result = await page.waitForFunction(() => {
    const item = document.querySelector<HTMLElement>('[data-type=mi-nav] [data-nav=structure]');
    if (!item?.offsetHeight) return false;
    const mark = performance.getEntriesByName('mi-planner:onload', 'mark').at(-1);
    if (!mark) throw Error('Missing current MI onload mark');
    const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as {
      host: { context: { data: { notes: Map<string, unknown>; issues: Map<string, unknown> } } };
    };
    const data = plugin.host.context.data;
    if (data.notes.size !== 5000 || data.issues.size !== 1000) throw Error('Incomplete index at sidebar render');
    const navAt = performance.now();
    const end = Date.now();
    const scan = performance.getEntriesByName('mi-planner:index:scan', 'measure').at(-1) as PerformanceMeasure | undefined;
    if (!scan) throw Error('Missing MI index scan measure');
    return {
      end, navAt, onloadToNavMs: navAt - mark.startTime,
      scan: scan.detail as { scanned: number; missing: number },
    };
  }, undefined, { polling: 'raf', timeout: 45_000 });
  const timing = await result.jsonValue();
  if (!timing) throw Error('Navigator is not ready');
  return timing;
}

test.describe('B8 restart: plugin cache, cold Obsidian cache', () => {
  test.describe.configure({ mode: 'serial' });
  const startup: number[] = [], sidebar: number[] = [];
  const externalRequests: string[] = [];
  const proxy = createServer((request, response) => {
    externalRequests.push(`${request.method} ${request.url}`);
    response.writeHead(403).end();
  });
  proxy.on('connect', (request, socket) => {
    externalRequests.push(`CONNECT ${request.url}`);
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  });
  let root: string, vault: string, profile: string, proxyAddress: string;
  let snapshot: string, indexedDB: string;

  test.beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'mi-b8-restart-'));
    vault = join(root, 'MI-B8-restart');
    profile = join(root, 'profile');
    snapshot = join(vault, 'MI', '.mi', 'cache', 'index.json');
    indexedDB = join(profile, 'IndexedDB');
    await populate(vault);
    const roaming = join(profile, 'roaming', 'obsidian');
    await mkdir(roaming, { recursive: true });
    await mkdir(join(profile, 'local'));
    const vaultId = 'a01b51d1a7a10000';
    const registration = JSON.stringify({
      updateDisabled: true, vaults: { [vaultId]: { path: vault, ts: Date.now(), open: true } },
    });
    await writeFile(join(profile, 'obsidian.json'), registration);
    await writeFile(join(roaming, 'obsidian.json'), registration);
    await writeFile(join(profile, `${vaultId}.json`), '{}');
    proxy.listen(0, loopback);
    await once(proxy, 'listening');
    const address = proxy.address();
    if (!address || typeof address === 'string') throw Error('Missing loopback proxy port');
    proxyAddress = `http://${loopback}:${address.port}`;
    await launch(vault, profile, proxyAddress, async page => {
      await page.getByRole('button', { name: trust }).click({ timeout: 45_000 });
      // Closing the detached settings window during cold indexing can stall startup.
      await navigatorReady(page);
      await closeTrustSettings(page);
      await page.waitForFunction(() => {
        const cache = window.app!.metadataCache;
        return cache.initialized && cache.isCacheClean();
      }, undefined, { timeout: 45_000 });
      await expect.poll(() => existsSync(snapshot), {
        message: 'Warmup did not write the MI index snapshot', timeout: 45_000,
      }).toBe(true);
    });
    expect(externalRequests).toEqual([]);
  });

  test.afterAll(async () => {
    if (proxy.listening) await new Promise<void>(done => proxy.close(() => done()));
    if (root) await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  });

  for (let trial = 1; trial <= runs; trial++) {
    test('startup ' + trial, async ({}, info) => {
      // This profile contains a single vault. Clear the origin's LevelDB and any IndexedDB blobs.
      expect(existsSync(join(indexedDB, 'app_obsidian.md_0.indexeddb.leveldb')), 'Obsidian IndexedDB location').toBe(true);
      await rm(indexedDB, { recursive: true, maxRetries: 8, retryDelay: 150 });
      expect(existsSync(indexedDB), 'Obsidian IndexedDB cleared before launch').toBe(false);
      expect(existsSync(snapshot), 'MI index snapshot preserved before launch').toBe(true);
      await launch(vault, profile, proxyAddress, async (page, start) => {
        try {
          const timing = await navigatorReady(page);
          expect(timing.scan.scanned).toBeGreaterThanOrEqual(6000);
          expect(timing.scan.missing, 'Obsidian frontmatter misses at startup scan').toBeGreaterThan(5000);
          const launchToNavMs = timing.end - start;
          startup.push(launchToNavMs);
          sidebar.push(timing.onloadToNavMs);
          console.log(JSON.stringify({ trial, launchToNavMs, ...timing }));
        } finally {
          const timeline = await page.evaluate(() => ({
            timeOrigin: performance.timeOrigin,
            entries: [...performance.getEntriesByType('mark'), ...performance.getEntriesByType('measure')]
              .filter(entry => entry.name.startsWith('mi-planner:'))
              .sort((a, b) => a.startTime - b.startTime)
              .map(entry => ({ ...entry.toJSON(), detail: (entry as PerformanceMeasure).detail })),
          }));
          await info.attach('startup-timeline', { contentType: 'application/json', body: JSON.stringify({ trial, timeline }) });
        }
      });
      expect(externalRequests).toEqual([]);
      if (trial === runs) {
        record(info, 'launchToNavMs', startup);
        record(info, 'onloadToNavMs', sidebar, 1000);
      }
    });
  }
});
