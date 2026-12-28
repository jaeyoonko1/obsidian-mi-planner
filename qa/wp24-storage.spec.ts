import { readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import playwright, { type Browser, type Page, type TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import type { Context, Write } from '../plugin/src/contract';
import { launchObsidian } from '../tools/launch-obsidian.mjs';
import { command, desktop, issued, monitorPageErrors, nav, note, openNote, setup, tab } from './auroraHarness';
import { onRendererError, openInspectorDock, closeTrustSettings, expect, test, withIsolatedVault } from './harness';

const noteId = 'N-0001';
const issueId = 'T-0509';
const initialStep = 'S-28JT97';
const stepField = /^mi_step: [^\r\n]+/m;
const trustName = /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/;
const bodyOf = (text: string) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
type HostPlugin = { host: { context: Context } };

test('Step 선택 · 외부 Step, 본문, 같은 경로의 ID 교체, 쓰기 직전 변경', async ({}, info: TestInfo) => {
  await desktop(info, async (page, vault) => {
    const notePath = join(vault, note);
    const original = await readFile(notePath, 'utf8');
    expect(original).toMatch(/^mi_step: "S-28JT97"/m);
    await openNote(page);

    const dialog = page.getByRole('dialog', { name: '연결할 Step 찾기' }).and(page.locator('dialog[open]'));
    const options = dialog.locator('button[data-step]');
    const search = dialog.getByRole('searchbox');
    const openPicker = async () => {
      await tab(page, 'insert');
      await command(page, 'step');
      await expect(options.first()).toBeVisible();
    };
    const readInApp = () => page.evaluate(path => {
      const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as HostPlugin;
      return plugin.host.context.data.read(path);
    }, note);
    await openPicker();
    const [s2, s3] = (await options.evaluateAll(buttons => buttons.map(button => button.getAttribute('data-step')!)))
      .filter(step => step !== initialStep);
    expect(s2).toBeTruthy();
    expect(s3).toBeTruthy();

    async function chooseAfterChange(external: string, choice: string, conflict?: 'target' | 'cas') {
      const extension = await page.evaluateHandle(({ id, path, external, conflict }) => {
        const app = window.app!;
        const { vault } = app;
        const ctx = (app.plugins.plugins['mi-planner'] as unknown as HostPlugin).host.context;
        const { data } = ctx;
        const { notes } = data;
        const snapshot = notes.get(id);
        if (!snapshot || snapshot.path !== path) throw new Error('Missing the original note in the MI index.');
        const get = notes.get;
        const commit = data.commit;
        const notify = ctx.notify;
        const process = vault.process;
        const commitCalls: Array<Write['expected']> = [];
        const notices: string[] = [];
        // Hold the selection-time lookup stale even if Obsidian publishes metadata early.
        notes.get = key => key === id ? snapshot : get.call(notes, key);
        data.commit = async (label: string, writes: Write[]) => {
          if (label === '노트 Step 연결') commitCalls.push(writes[0].expected);
          await commit.call(data, label, writes);
        };
        ctx.notify = message => { notices.push(message); notify(message); };
        if (conflict === 'cas') {
          vault.process = async function (file, ...args) {
            if (file.path === path) {
              vault.process = process;
              await vault.adapter.write(path, external);
            }
            return process.call(vault, file, ...args);
          };
        }
        return { commitCalls, notices,
          restore() { notes.get = get; data.commit = commit; ctx.notify = notify; vault.process = process; },
        };
      }, { id: noteId, path: note, external, conflict });
      try {
        const expected = await readFile(notePath, 'utf8');
        if (conflict !== 'cas') {
          await writeFile(notePath, external, 'utf8');
          await expect.poll(readInApp).toBe(external);
        }
        await search.fill(choice);
        await dialog.locator(`[data-step="${choice}"]`).click();
        if (conflict) {
          const message = conflict === 'target' ? '다시 여세요' : '다시 저장하세요';
          await expect.poll(() => extension.evaluate(value => value.notices.join('\n'))).toContain(message);
          await expect(page.locator('.notice').filter({ hasText: message }).last()).toBeVisible();
          await expect(dialog).toBeVisible();
          await expect(search).toHaveValue(choice);
          expect(await readFile(notePath, 'utf8')).toBe(external);
          expect(await extension.evaluate(value => value.commitCalls)).toEqual(conflict === 'target' ? [] : [expected]);
          await dialog.getByRole('button', { name: '취소' }).click();
        } else {
          await expect(dialog).toBeHidden();
          const saved = await readFile(notePath, 'utf8');
          expect(saved).toMatch(new RegExp(`^mi_step: ["']?${choice}["']?\\r?$`, 'm'));
          expect(saved).toMatch(/^mi_id: ["']?N-0001["']?\r?$/m);
          expect(bodyOf(saved)).toBe(bodyOf(external));
          expect(await extension.evaluate(value => value.commitCalls)).toEqual([external]);
        }
      } finally {
        await extension.evaluate(value => value.restore());
        await extension.dispose();
      }
    }

    const indexedStep = () => page.evaluate(id => {
      const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as HostPlugin;
      return plugin.host.context.data.notes.get(id)?.step;
    }, noteId);
    const stepChanged = original.replace(stepField, `mi_step: "${s2}"`) + '\r\n외부 Step 변경  \r\n';
    await chooseAfterChange(stepChanged, s3, 'target');
    await expect.poll(indexedStep).toBe(s2);

    await openPicker();
    const bodyOnly = stepChanged + '외부 편집기 본문  \r\n';
    await chooseAfterChange(bodyOnly, s3);
    await expect.poll(indexedStep).toBe(s3);

    await openPicker();
    const late = await readFile(notePath, 'utf8') + 'CAS 직전 외부 본문  \r\n';
    await chooseAfterChange(late, s2, 'cas');

    await openPicker();
    const replaced = late.replace(/^mi_id: [^\r\n]+/m, 'mi_id: "N-9999"');
    await chooseAfterChange(replaced, s2, 'target');
  });
});

function issueRow(page: Page) {
  return page.locator(`.mod-root .mi-structure [data-issue="${issueId}"]:visible`).first();
}

test('S4 S7 · 이슈에서 연결 노트와 일지를 왕복하고 같은 Vault를 재시작한다', async ({}, info: TestInfo) => {
  let vault = '';
  await withIsolatedVault('MI-WP24-Restart', info, async root => {
    vault = root;
    await setup(vault, 'dark', 'compact');
    // Aurora's seed links its demonstration note to T-0509. Exercise actual creation here.
    const seededNote = join(vault, note);
    await writeFile(seededNote, (await readFile(seededNote, 'utf8')).replace(/^mi_issue: "T-0509"\r?\n/m, ''));
  }, async page => {
    const firstErrors: string[] = [];
    await monitorPageErrors(page, firstErrors);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'));
    await page.getByRole('button', { name: trustName }).click();
    await expect(nav(page).locator('[data-nav=today]')).toBeVisible();
    await closeTrustSettings(page);
    await openInspectorDock(page);
    const title = '합성 Step 재시작 노트';
    const body = '연결한 노트의 재시작 확인 본문';
    const renamed = '합성 Step 재시작 이슈';
    const issuePath = join(vault, 'MI/이슈', `${issueId}.md`);
    const journalPath = join(vault, 'MI/일지/2026/2026-12-15.md');
    const statePath = join(vault, 'MI/.mi/state.json');
    const linkCount = async () => (await readFile(journalPath, 'utf8')).split(`[[${issueId}]]`).length - 1;
    const row = issueRow(page);

    await nav(page).locator('[data-nav=structure]').click();
    await row.locator('.mi-structure-title').click();
    const titleInput = row.locator('[data-title-input]');
    await titleInput.fill(renamed);
    await titleInput.press('Enter');
    await expect.poll(() => readFile(issuePath, 'utf8')).toContain(renamed);
    await expect.poll(() => readFile(journalPath, 'utf8')).toContain(renamed);
    await row.dblclick({ position: { x: 35, y: 11 } });
    await expect(issued(page)).toContainText(issueId);
    await issued(page).locator('[data-action=create-note]').click();
    const create = page.locator('dialog[open]:visible,.mi-dialog:visible:not(.mi-closing)').filter({ has: page.locator('input[name=title]') });
    await create.locator('input[name=title]').fill(title);
    await create.getByText('생성', { exact: true }).click();
    const editor = page.locator('.mod-root [data-type=mi-note]:visible .le[contenteditable=true]').first();
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText(body);
    await page.keyboard.press('Control+s');
    const notes = join(vault, 'MI/노트');
    const entry = (await readdir(notes, { recursive: true })).find(path => basename(path) === `${title}.md`);
    expect(entry).toBeDefined();
    const path = join(notes, entry!);
    await expect.poll(() => readFile(path, 'utf8')).toContain(body);
    await tab(page, 'insert');
    await command(page, 'step');
    const option = page.getByRole('dialog', { name: '연결할 Step 찾기' }).and(page.locator('dialog[open]')).locator('[data-step]').first();
    const step = await option.getAttribute('data-step');
    expect(step).toBeTruthy();
    await option.click();
    await expect.poll(() => readFile(path, 'utf8')).toMatch(new RegExp(`^mi_step: ["']?${step}["']?\\r?$`, 'm'));
    const savedNote = await readFile(path, 'utf8');
    expect(savedNote).toMatch(/^mi_issue: ["']?T-0509["']?\r?$/m);
    const savedId = /^mi_id: ["']?(N-\d+)["']?\r?$/m.exec(savedNote)?.[1];
    expect(savedId).toBeTruthy();
    expect(bodyOf(savedNote)).toContain(body);
    await nav(page).locator('[data-date="2026-12-15"]').click();
    await expect(page.locator('.mod-root .le:visible').filter({ hasText: renamed }).first()).toBeVisible();
    await nav(page).locator('[data-nav=structure]').click();
    await expect(row).toHaveClass(/\bsel\b/);
    await expect(issued(page)).toContainText(issueId);
    expect(await linkCount()).toBe(1);
    await expect.poll(async () => {
      const snapshot = await readFile(statePath, 'utf8');
      return snapshot.length ? JSON.parse(snapshot) : null;
    }).toMatchObject({
      lastSelection: { issue: issueId }, lastView: { kind: 'structure' },
    });

    const firstBrowser = page.context().browser()!;
    await Promise.all([
      page.waitForEvent('close', { timeout: 15_000 }),
      expect.poll(() => firstBrowser.isConnected(), { timeout: 15_000 }).toBe(false),
      page.evaluate(() => {
        const commands = window.app!.commands as unknown as { executeCommandById(id: string): boolean };
        setTimeout(() => { if (!commands.executeCommandById('app:quit')) window.close(); }, 0);
      }),
    ]);

    const run = await launchObsidian(vault);
    const rendererRequests: string[] = [];
    const errors: string[] = [];
    let browser: Browser | undefined;
    try {
      browser = await playwright.chromium.connectOverCDP(run.endpoint);
      const context = browser.contexts()[0];
      context.on('request', request => {
        const url = new URL(request.url());
        if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== '127.0.0.1') rendererRequests.push(request.url());
      });
      const restarted = context.pages().find(tab => tab.url().startsWith('app://obsidian.md/'))
        ?? await context.waitForEvent('page', { timeout: 20_000 });
      onRendererError(restarted, error => errors.push(error.message));
      await restarted.waitForFunction(name => window.app?.vault.getName() === name && window.app?.workspace?.layoutReady, basename(vault));
      await restarted.setViewportSize({ width: 1440, height: 900 });
      const trust = restarted.getByRole('button', { name: trustName });
      await expect.poll(async () => await trust.isVisible() || await issueRow(restarted).isVisible()).toBe(true);
      if (await trust.isVisible()) {
        await trust.click();
        await closeTrustSettings(restarted);
      }
      await expect(issueRow(restarted)).toHaveClass(/\bsel\b/);
      await expect(issueRow(restarted)).toContainText(renamed);
      await openInspectorDock(restarted);
      await expect(issued(restarted)).toContainText(issueId);
      expect(await readFile(issuePath, 'utf8')).toMatch(/^mi_id: ["']?T-0509["']?\r?$/m);
      expect(await readFile(path, 'utf8')).toBe(savedNote);
      expect(await linkCount()).toBe(1);
      const indexedNote = await restarted.evaluate(id => {
        const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as HostPlugin;
        return plugin.host.context.data.notes.get(id!);
      }, savedId);
      expect(indexedNote).toMatchObject({ id: savedId, issue: issueId, step });
      expect(errors).toEqual([]);
      await info.attach('wp24-restart', { body: JSON.stringify({ sameVault: true, issueId, savedId, step, journalLinks: 1 }), contentType: 'application/json' });
    } finally {
      try { await browser?.close(); }
      finally {
        await run.close();
        await info.attach('wp24-restart-offline', {
          body: JSON.stringify({ proxyRequests: run.externalRequests, rendererRequests, errors }), contentType: 'application/json',
        });
      }
    }
    expect(run.externalRequests).toEqual([]);
    expect(rendererRequests).toEqual([]);
    expect(firstErrors).toEqual([]);
  });
});
