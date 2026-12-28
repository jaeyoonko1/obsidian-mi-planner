import { ignoreRendererError } from './rendererErrors';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as playwright from '../plugin/node_modules/@playwright/test/index.mjs';
import type { Browser, Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import type { App, MetadataCache, TFile } from '../plugin/node_modules/obsidian/obsidian';
import { launchObsidian } from '../tools/launch-obsidian.mjs';
import { repo } from '../tools/vault-fixtures.mjs';

const { chromium, expect, test } = playwright as typeof import('../plugin/node_modules/@playwright/test/index.js');
export { expect, test };

const monitors = new WeakMap<Page, Set<(error: Error) => void>>();

export function onRendererError(page: Page, report: (error: Error) => void, source: 'obsidian' | 'reference' = 'obsidian') {
  let listeners = monitors.get(page);
  if (!listeners) {
    const info = test.info();
    listeners = new Set();
    monitors.set(page, listeners);
    page.on('pageerror', error => {
      if (source === 'obsidian' && ignoreRendererError(error, info.annotations)) return;
      for (const listener of listeners!) listener(error);
    });
  }
  listeners.add(report);
}

// Selection-only tests exercise the optional dock a user has explicitly opened.
export async function openInspectorDock(page: Page) {
  await page.evaluate(async () => { await window.app!.workspace.ensureSideLeaf('mi-inspector', 'right', { reveal: true }); });
  await expect(page.locator('.mod-right-split .mi-native-inspector:visible')).toBeVisible();
}

// Trust opens a separate plugin settings window in Obsidian 1.13.7.
export async function closeTrustSettings(
  page: Page,
  diagnostics?: StartupDiagnostics,
  action: 'page-close' | 'keep-open' | 'window-close' = process.env.MI_QA_KEEP_SETTINGS === '1' ? 'keep-open' : 'window-close',
  bringMainToFront = true,
) {
  diagnostics?.mark('settings:lookup', page);
  const settings = page.context().pages().find(p=>p!==page && p.url()==='about:blank')
    ?? await page.context().waitForEvent('page',{timeout:10000}).catch(()=>null);
  if (settings && !settings.isClosed()) {
    diagnostics?.mark('settings:found', settings);
    await settings.locator('.vertical-tab-content-container,.community-plugin-item,.installed-plugins-container').first().waitFor({state:'attached',timeout:4000});
    // Wait for layout and pending font loads before closing the trust window.
    await settings.evaluate(async () => { await document.fonts.ready; });
    await settings.evaluate(() => new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    diagnostics?.mark('settings:ready', settings);
    if (action === 'keep-open') {
      diagnostics?.mark('settings:kept-open', settings);
    } else {
      diagnostics?.mark('settings:close-start', settings, { action });
      if (action === 'window-close') {
        await Promise.all([
          settings.waitForEvent('close', { timeout: 4000 }),
          settings.evaluate(() => { setTimeout(() => window.close(), 0); }),
        ]);
      } else {
        await settings.close();
      }
      diagnostics?.mark('settings:close-resolved', settings);
    }
  } else {
    diagnostics?.mark('settings:missing', page);
  }
  if (bringMainToFront) {
    diagnostics?.mark('main:foreground-start', page);
    await page.bringToFront();
    diagnostics?.mark('main:foreground', page);
  } else {
    diagnostics?.mark('main:foreground-skipped', page);
  }
  return settings;
}

const startupProbePrefix = 'MI-QA startup ';

function installStartupProbe(prefix: string) {
  const probeWindow = window as Window & { miQaStartupProbe?: boolean };
  if (probeWindow.miQaStartupProbe) return;
  probeWindow.miQaStartupProbe = true;

  // Keep the native clock before Playwright fixes the calendar date.
  const origin = performance.timeOrigin;
  const now = performance.now.bind(performance);
  const emit = (kind: string, data: object) =>
    console.debug(prefix + JSON.stringify({ kind, at: origin + now(), ...data }));

  window.addEventListener('error', event => emit('window:error', {
    message: event.message,
    stack: event.error?.stack,
    source: event.filename,
    line: event.lineno,
    column: event.colno,
    pluginLoaded: Boolean(window.app?.plugins?.plugins?.['mi-planner']),
    view: document.querySelector('.mod-root .workspace-leaf-content:has(.mi-root)')?.getAttribute('data-type'),
  }));
  window.addEventListener('unhandledrejection', event => emit('window:unhandledrejection', {
    message: event.reason?.message ?? String(event.reason),
    stack: event.reason?.stack,
  }));
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      emit('document:paint', { name: entry.name, paintAt: origin + entry.startTime });
    }
  }).observe({ type: 'paint', buffered: true });
  for (const kind of ['pointerdown', 'keydown']) {
    window.addEventListener(kind, event => {
      if (!event.isTrusted) return;
      const target = event.target instanceof Element ? event.target : undefined;
      emit('trusted-input', { kindOfInput: kind, target: target?.tagName, nav: target?.closest('[data-nav]')?.getAttribute('data-nav') });
    }, { capture: true });
  }
  emit('probe:ready', { document: document.readyState });
}

type StartupEvent = {
  ms: number;
  kind: string;
  window?: number;
  url?: string;
  data?: unknown;
};

export function createStartupDiagnostics() {
  const origin = performance.timeOrigin + performance.now();
  const events: StartupEvent[] = [];
  const errors: string[] = [];
  const windows = new Map<Page, number>();
  const mark = (kind: string, page?: Page, data?: unknown) => {
    events.push({
      ms: performance.timeOrigin + performance.now() - origin,
      kind,
      window: page && windows.get(page),
      url: page?.url(),
      data,
    });
  };
  const observe = (page: Page) => {
    if (windows.has(page)) return;
    windows.set(page, windows.size + 1);
    mark('window:observed', page);
    onRendererError(page, error => {
      errors.push(error.message);
      mark('pageerror', page, { message: error.message, stack: error.stack });
    });
    page.on('console', message => {
      if (message.text().startsWith(startupProbePrefix)) {
        const { at, paintAt, ...data } = JSON.parse(message.text().slice(startupProbePrefix.length));
        mark('renderer:probe', page, {
          ...data, rendererMs: at - origin, paintMs: paintAt === undefined ? undefined : paintAt - origin,
        });
      } else if (message.type() === 'error' || message.type() === 'warning') {
        mark(`console:${message.type()}`, page, { text: message.text(), location: message.location() });
      }
    });
    page.on('close', () => mark('window:closed', page));
    page.on('crash', () => {
      errors.push('Renderer crashed');
      mark('window:crashed', page);
    });
    // Primitive throws can produce a pageerror with an empty stack. Keep the CDP details too.
    void page.context().newCDPSession(page).then(async session => {
      session.on('Runtime.exceptionThrown', event => {
        const detail = event.exceptionDetails;
        mark('cdp:exception', page, {
          rendererMs: event.timestamp - origin,
          text: detail.text,
          exception: detail.exception?.description ?? detail.exception?.value,
          url: detail.url,
          script: detail.scriptId,
          context: detail.executionContextId,
          line: detail.lineNumber,
          column: detail.columnNumber,
          stack: detail.stackTrace,
        });
      });
      await session.send('Runtime.enable');
      mark('cdp:ready', page);
    }).catch(error => mark('cdp:unavailable', page, { message: String(error) }));
  };
  return { origin, events, errors, mark, observe };
}

export type StartupDiagnostics = ReturnType<typeof createStartupDiagnostics>;

export type DesktopApp = App & {
  commands: { commands: Record<string, { name: string }>; executeCommandById(id: string): boolean };
  plugins: { plugins: Record<string, { manifest: { id: string; version: string } }> };
  metadataCache: MetadataCache & { initialized: boolean; isCacheClean(): boolean };
};

declare global {
  interface Window {
    app?: DesktopApp;
    require: (module: 'electron') => { ipcRenderer: { sendSync(channel: 'version'): string } };
  }
}

export const journal = (page: Page) => page.locator('.mod-root .view.mi-jr:not(.mi-ghost):visible');

// A departing sheet can still be visible and contain a second copy of every row.
export async function settleJournal(page: Page) {
  await expect(journal(page).locator('.mi-ghost, .jr-leaving')).toHaveCount(0);
  await expect.poll(() => journal(page).evaluate(root =>
    [root, ...root.querySelectorAll('.jr-sheet:not([hidden]), .jr-head h1, .jr-day:not([hidden])')]
      .flatMap(el => el.getAnimations()).filter(a => a.playState === 'running').length
  )).toBe(0);
}

export async function openJournal(page: Page, view: 'day' | 'week' | 'month') {
  const command = view === 'day' ? 'today' : view;
  expect(await page.evaluate(id => window.app!.commands.executeCommandById('mi-planner:' + id), command)).toBe(true);
  await expect(journal(page)).toHaveAttribute('data-view', view);
  await settleJournal(page);
}

export async function copyBuiltPlugin(vault: string): Promise<void> {
  const target = join(vault, '.obsidian', 'plugins', 'mi-planner');
  await mkdir(target, { recursive: true });
  for (const file of ['main.js', 'manifest.json', 'styles.css']) {
    await cp(join(repo, 'plugin', 'dist', file), join(target, file));
  }
}

export async function withIsolatedVault(
  name: string,
  testInfo: TestInfo,
  populate: (vault: string) => Promise<void>,
  exercise: (page: Page) => Promise<void>,
  diagnostics?: StartupDiagnostics,
): Promise<void> {
  const tmp = diagnostics ? testInfo.outputPath('vault-work') : join(repo, 'qa', '.tmp');
  await mkdir(tmp, { recursive: true });
  const root = await mkdtemp(join(tmp, `${name}-`));
  const vault = join(root, name);
  const rendererRequests: string[] = [];
  const rendererDiagnostics: string[] = [];
  const pageErrors: string[] = [];
  let run: Awaited<ReturnType<typeof launchObsidian>> | undefined;
  let browser: Browser | undefined;
  try {
    diagnostics?.mark('vault:populate');
    await populate(vault);
    // Older specs provide their own completed setup. Keep first-install fixtures untouched.
    const settings = join(vault, '.obsidian/plugins/mi-planner/data.json');
    const raw = await readFile(settings, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return '';
    });
    if (raw) {
      const prefs = JSON.parse(raw);
      if ((prefs.firstRunDone || prefs.setupComplete) && !('advancedMotion' in prefs)) {
        await writeFile(settings, JSON.stringify({ ...prefs, advancedMotion: true }));
      }
    }
    diagnostics?.mark('host:launch');
    run = await launchObsidian(vault);
    browser = await chromium.connectOverCDP(run.endpoint);
    const context = browser.contexts()[0];
    const observe = (page: Page) => {
      diagnostics?.observe(page);
      onRendererError(page, error => {
        rendererDiagnostics.push(error.message);
        pageErrors.push(error.stack || error.message);
      });
    };
    context.on('page', observe);
    for (const openPage of context.pages()) observe(openPage);
    context.on('request', request => {
      const url = new URL(request.url());
      if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && url.hostname !== '127.0.0.1') {
        rendererRequests.push(`${request.method()} ${url.href}`);
      }
    });
    if (diagnostics) await context.addInitScript(installStartupProbe, startupProbePrefix);
    const page = context.pages().find(page => page.url().startsWith('app://obsidian.md/'))
      ?? await context.waitForEvent('page', { timeout: 20_000 });
    page.on('console', message => {
      if (['error', 'warning'].includes(message.type()) || /Indexing|Metadata failed to parse/.test(message.text())) {
        rendererDiagnostics.push(message.text());
      }
    });
    await page.waitForFunction(vaultName => {
      const app = window.app;
      return app !== undefined && app.vault?.getName() === vaultName && app.workspace?.layoutReady;
    }, name, { timeout: 45_000 });
    if (diagnostics) {
      diagnostics.mark('main:layout-ready', page);
      await page.evaluate(installStartupProbe, startupProbePrefix);
    }
    await exercise(page);
  } finally {
    diagnostics?.mark('host:teardown');
    try {
      // Close the isolated workspace gracefully before releasing its temporary profile.
      const page = browser?.contexts()[0]?.pages().find(p => p.url().startsWith('app://obsidian.md/'));
      if (page && !page.isClosed()) {
        const closed = page.waitForEvent('close', {timeout: 2000}).catch(()=>undefined);
        await page.evaluate(() => window.close()).catch(()=>undefined);
        await closed;
      }
      await browser?.close();
    } finally {
      try {
        await run?.close();
      } finally {
        const proxyRequests = run?.externalRequests ?? [];
        if (diagnostics) {
          const { origin, events, errors } = diagnostics;
          const body = JSON.stringify({ origin, events, errors, proxyRequests, rendererRequests }, null, 2);
          await writeFile(testInfo.outputPath('startup-timeline.json'), body);
          await testInfo.attach('startup-timeline', { body, contentType: 'application/json' });
        }
        if (run) {
          const evidence = { proxyRequests, rendererRequests };
          await testInfo.attach('offline-network', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
          if (rendererDiagnostics.length) {
            await testInfo.attach('obsidian-renderer', { body: rendererDiagnostics.join('\n'), contentType: 'text/plain' });
          }
          console.log(`${name}: external request attempts proxy=${proxyRequests.length}, renderer=${rendererRequests.length}`);
        }
        await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
      }
    }
  }
  expect(run?.externalRequests).toEqual([]);
  expect(rendererRequests).toEqual([]);
  expect(pageErrors, 'Unexpected renderer errors').toEqual([]);
  if (diagnostics) expect(diagnostics.errors, 'Startup page errors across all windows').toEqual([]);
}

export async function measurePlan(page: Page, path: string, rowCount: number, runs: number) {
  return page.evaluate(async ({ path, rowCount, runs }) => {
    const { vault, metadataCache } = window.app!;
    const plan = vault.getAbstractFileByPath(path) as TFile | null;
    if (!plan) throw new Error(`Missing Plan: ${path}`);
    let source = await vault.read(plan);
    const tableLines = source.split('\n').filter(line => line.startsWith('| '));
    if (tableLines.length - 2 !== rowCount) throw new Error(`Wrong row count for ${path}: ${tableLines.length - 2}`);
    const marker = / \| O22-\d{3} \|/g;
    if ([...source.matchAll(marker)].length !== 1) throw new Error(`Expected one editable O-22 cell in ${path}`);

    const samples: number[] = [];
    for (let run = 0; run <= runs; run++) {
      const cell = ` | O22-${String(run + 1).padStart(3, '0')} |`;
      const next = source.replace(marker, cell);
      let start = 0;
      let eventRef: ReturnType<typeof metadataCache.on> | undefined;
      let timer: number | undefined;
      try {
        const indexed = new Promise<number>((resolve, reject) => {
          eventRef = metadataCache.on('changed', (file, data) => {
            if (file.path === path && data === next) resolve(performance.now() - start);
          });
          timer = window.setTimeout(() => reject(new Error(`No matching changed event: ${path}, edit ${run + 1}`)), 10_000);
        });
        start = performance.now();
        const [elapsed] = await Promise.all([indexed, vault.modify(plan, next)]);
        if (run > 0) samples.push(elapsed);
        source = next;
      } finally {
        window.clearTimeout(timer);
        if (eventRef) metadataCache.offref(eventRef);
      }
    }
    return { rows: rowCount, bytes: new TextEncoder().encode(source).length, samples };
  }, { path, rowCount, runs });
}
