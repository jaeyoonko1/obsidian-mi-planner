import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser, type Page, type TestInfo } from '../plugin/node_modules/@playwright/test/index.mjs';
import { launchObsidian } from '../tools/launch-obsidian.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { issued, monitorPageErrors, nav, note, setup, tick } from './auroraHarness';
import { closeTrustSettings, expect, withIsolatedVault } from './harness';

export const shared = 'T-0509';
export const personalParent = 'T-0503';
export const departmentParent = 'T-0504';
export const child = 'T-0510';
export const other = 'T-0511';
export const journal = 'MI/일지/2026/2026-12-15.md';
export const linkedMarker = 'WP-24 합성 연결 노트 본문';
export const statePath = 'MI/.mi/state.json';
export const boardPath = (id: string) => `MI/.mi/boards/${id}.json`;
export const read = (vault: string, path: string) => readFile(join(vault, path), 'utf8');
export type Scope = 'personal' | 'department';
export type Theme = 'dark' | 'light';
export type SavedBoard = {
  name: string;
  scope?: Scope;
  issueIds?: string[];
  placements: Record<string, { parent: string; order: number }>;
};

const viewport = { width: 1440, height: 900 };
const trustName = /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/;
export const readBoard = async (vault: string, id: string): Promise<SavedBoard> => JSON.parse(await read(vault, boardPath(id)));

export async function issueHashes(vault: string) {
  const dir = join(vault, 'MI/이슈');
  const files = (await readdir(dir)).filter(name => name.endsWith('.md')).sort();
  return Object.fromEntries(await Promise.all(files.map(async name => [
    name,
    createHash('sha256').update(await readFile(join(dir, name))).digest('hex'),
  ])));
}

export async function isolatedBoards(
  info: TestInfo,
  exercise: (page: Page, vault: string) => Promise<void>,
  options: { theme?: Theme; seed?: (vault: string) => Promise<void> } = {},
) {
  let vault = '';
  await withIsolatedVault('MI-WP24-Boards', info, async root => {
    vault = root;
    await setup(root, options.theme ?? 'dark', 'normal');
    await mkdir(join(root, 'MI/.mi/boards'), { recursive: true });
    const noteText = await read(root, note);
    expect(noteText).toMatch(/^mi_issue: "T-0509"$/m);
    await writeFile(join(root, note), noteText.replace(/^mi_step:[^\r\n]*\r?\n/m, '') + '\n\n' + linkedMarker + '\n');
    const issuePath = `MI/이슈/${shared}.md`;
    await writeFile(join(root, issuePath), (await read(root, issuePath)).replace(/^step:[^\r\n]*\r?\n/m, ''));
    await options.seed?.(root);
  }, async page => {
    const errors: string[] = [];
    await monitorPageErrors(page, errors);
    await preparePage(page);
    await page.getByRole('button', { name: trustName }).click();
    await expect(nav(page).locator('[data-nav=structure]')).toBeVisible();
    await closeTrustSettings(page);
    await checkVersions(page);
    await exercise(page, vault);
    expect(errors).toEqual([]);
  });
}

async function preparePage(page: Page) {
  page.setDefaultTimeout(5000);
  await page.setViewportSize(viewport);
  await page.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'));
}

async function checkVersions(page: Page) {
  const manifest = JSON.parse(await readFile(join(repo, 'plugin/manifest.json'), 'utf8'));
  await expect.poll(() => page.evaluate(() => [
    window.require('electron').ipcRenderer.sendSync('version'),
    window.app?.plugins.plugins['mi-planner']?.manifest.version,
  ])).toEqual(['1.13.7', manifest.version]);
}

export async function restartBoards(page: Page, vault: string, info: TestInfo, exercise: (page: Page) => Promise<void>) {
  const first = page.context().browser()!;
  await Promise.all([
    page.waitForEvent('close', { timeout: 15_000 }),
    expect.poll(() => first.isConnected(), { timeout: 15_000 }).toBe(false),
    page.evaluate(() => {
      const commands = window.app!.commands as unknown as { executeCommandById(id: string): boolean };
      setTimeout(() => { if (!commands.executeCommandById('app:quit')) window.close(); }, 0);
    }),
  ]);

  const run = await launchObsidian(vault);
  const errors: string[] = [];
  const rendererRequests: string[] = [];
  let browser: Browser | undefined;
  try {
    const endpoint = new URL(run.endpoint);
    expect(endpoint.hostname).toBe('127.0.0.1');
    browser = await chromium.connectOverCDP(run.endpoint);
    const context = browser.contexts()[0];
    context.on('request', request => {
      const url = new URL(request.url());
      if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== '127.0.0.1') rendererRequests.push(url.href);
    });
    const restarted = context.pages().find(tab => tab.url().startsWith('app://obsidian.md/'))
      ?? await context.waitForEvent('page', { timeout: 20_000 });
    await monitorPageErrors(restarted, errors);
    await restarted.waitForFunction(name => window.app?.vault.getName() === name && window.app?.workspace?.layoutReady, basename(vault));
    await preparePage(restarted);
    const trust = restarted.getByRole('button', { name: trustName });
    await expect.poll(async () => await trust.isVisible() || await boardUI(restarted).tree.isVisible()).toBe(true);
    if (await trust.isVisible()) {
      await trust.click();
      await closeTrustSettings(restarted);
    }
    await checkVersions(restarted);
    await exercise(restarted);
  } finally {
    try { await browser?.close(); }
    finally {
      await run.close();
      await info.attach('wp24-boards-restart-offline', {
        body: JSON.stringify({ proxyRequests: run.externalRequests, rendererRequests, errors }),
        contentType: 'application/json',
      });
    }
  }
  expect(run.externalRequests).toEqual([]);
  expect(rendererRequests).toEqual([]);
  // Obsidian itself logs this one; see docs/WORKLOG.md.
  expect(errors.filter(error=>error !== 'illegal access')).toEqual([]);
}

export function boardUI(page: Page) {
  const tree = page.locator('.mod-root .mi-structure:visible');
  const rows = tree.locator('[data-issue]');
  const row = (id: string) => tree.locator(`[data-issue="${id}"]`);
  const dialog = page.locator('dialog:visible,.mi-dialog:visible');
  const panel = issued(page);
  const menu = nav(page);
  const current = (id: string) => tree.locator(`[data-board-current="${id}"]`);
  const open = async (id: string) => {
    await menu.locator(`[data-board-id="${id}"]`).click();
    await expect(current(id)).toBeVisible();
    await expect(current(id)).not.toHaveText('구조 불러오는 중');
  };
  const scope = (scope: Scope) => tree.locator(`[data-board-scope="${scope}"]`).click();
  const names = () => rows.evaluateAll(items => items.map(item => item.getAttribute('data-issue')));

  async function create(scope: Scope, name: string) {
    await tree.locator(`[data-board-new="${scope}"]`).click();
    const input = dialog.locator('input[name="boardName"]');
    await input.fill(name);
    await dialog.locator('button[type=submit]').click();
    await expect(input).toBeHidden();
    const entry = menu.locator('[data-board-id]').filter({ hasText: name.trim() });
    await expect(entry).toBeVisible();
    const id = await entry.getAttribute('data-board-id');
    expect(id).toBeTruthy();
    await expect(current(id!)).toHaveText(name.trim());
    await expect(rows).toHaveCount(0);
    return id!;
  }

  async function importIssues(ids: readonly string[], alreadyIncluded: readonly string[] = []) {
    await tree.locator('[data-board-import]').click();
    const picker = dialog.filter({ has: page.locator('[data-board-issue]') });
    for (const id of alreadyIncluded) await expect(picker.locator(`[data-board-issue="${id}"]`)).toHaveCount(0);
    for (const id of ids) await picker.locator(`[data-board-issue="${id}"]`).check();
    await picker.locator('button[type=submit]').click();
    await expect(picker).toBeHidden();
    for (const id of ids) await expect(row(id)).toBeVisible();
  }

  const grip = (id: string) => row(id).getByRole('button', { name: /배치 이동|위치 이동/ });
  async function drag(id: string, target: string, fraction = .5) {
    await expect(tree.locator('.st')).not.toHaveAttribute('aria-busy','true');
    await tick(page);
    const height = await row(target).evaluate(element => element.getBoundingClientRect().height);
    await grip(id).dragTo(row(target), { targetPosition: { x: 55, y: height * fraction } });
  }

  return { page, tree, rows, row, dialog, panel, menu, current, open, scope, names, create, importIssues, grip, drag,
    pick: (id: string) => row(id).locator('.lvi').click(),
    tool: (name: string) => tree.locator(`[data-action="${name}"]`),
    structure: () => menu.locator('[data-nav=structure]').click(),
  };
}

export async function compareBoards(page: Page, theme: Theme) {
  const output = join(repo, 'qa/screens/WP-24');
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge', args: ['--disable-background-networking', '--disable-sync'] });
  try {
    const reference = await browser.newPage({ viewport, offline: true });
    const errors: string[] = [];
    reference.on('pageerror', error => errors.push(error.message));
    reference.on('request', request => {
      if (!request.url().startsWith('file:')) errors.push(request.url());
    });
    await reference.goto(pathToFileURL(join(repo, 'design/aurora/structure-boards.html')).href);
    if (theme === 'light') await reference.locator('#theme').click();
    await reference.getByRole('button', { name: '부서', exact: true }).click();
    await expect(reference.getByRole('heading', { name: '공동 검토', exact: true })).toBeVisible();
    await expect(reference.getByRole('heading', { name: '보드별 위치' })).toBeVisible();
    await expect(reference.locator('html')).toHaveAttribute('data-mode', theme);
    await expect(page.locator('body')).toHaveClass(new RegExp(`\\btheme-${theme}\\b`));
    await Promise.all([tick(reference), tick(page)]);
    const path = (kind: string) => join(output, `boards-${theme}-${kind}.png`);
    const shotOptions = { scale: 'css', animations: 'disabled' } as const;
    const target = await reference.screenshot({ ...shotOptions, path: path('target') });
    const actual = await page.screenshot({ ...shotOptions, path: path('actual') });
    await reference.goto('about:blank');
    const pair = await reference.evaluate(async images => {
      const canvas = document.createElement('canvas');
      canvas.width = 2 * innerWidth;
      canvas.height = innerHeight;
      const drawing = canvas.getContext('2d')!;
      for (const [index, data] of images.entries()) {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        if (image.naturalWidth !== innerWidth || image.naturalHeight !== innerHeight) {
          throw new Error('Board comparison requires matching 1440×900 captures');
        }
        drawing.drawImage(image, index * innerWidth, 0);
      }
      return canvas.toDataURL().split(',')[1];
    }, [target.toString('base64'), actual.toString('base64')]);
    await writeFile(join(output, `compare-${theme}-structure.png`), Buffer.from(pair, 'base64'));
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}
