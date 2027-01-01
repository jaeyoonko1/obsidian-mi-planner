import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { launchObsidian } from '../tools/launch-obsidian.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { main, nav, setup } from './auroraHarness';
import { createRequire } from 'node:module';
import { closeTrustSettings, expect, test } from './harness';

const { chromium } = createRequire(import.meta.url)('../plugin/node_modules/@playwright/test/index.js') as typeof import('../plugin/node_modules/@playwright/test/index.js');
const text = (file: string) => readFile(file, 'utf8').catch(() => '');

// `delay` is the time from Enter in the title to the first letter of the body, `slow` a slower computer.
test('새 노트에 쓴 첫 줄은 바로 끝내도 남는다', async ({}, info) => {
  test.setTimeout(900000);
  const tmp = join(repo, 'qa/.tmp');
  await mkdir(tmp, { recursive: true });
  const root = await mkdtemp(join(tmp, 'NewQuit-'));
  const vault = join(root, 'MI-NewQuit'), profile = join(root, 'profile');
  const cases = process.env.MI_QUIT_CASES ? JSON.parse(process.env.MI_QUIT_CASES) as number[][] :
    [[0, 12], [500, 3], [600, 6], [900, 8], [1140, 4], [1140, 8], [1140, 12], [2500, 12]];
  try {
    await mkdir(profile);
    await setup(vault, 'light', 'compact');
    for (let i = 0; i <= cases.length; i++) {
      const run = await launchObsidian(vault, profile);
      const browser = await chromium.connectOverCDP(run.endpoint);
      try {
        const context = browser.contexts()[0];
        const p = context.pages().find(page => page.url().startsWith('app://obsidian.md/')) ?? await context.waitForEvent('page');
        p.setDefaultTimeout(20000);
        const trust = p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ });
        await expect(trust.or(nav(p).locator('[data-nav=today]')).first()).toBeVisible({ timeout: 30000 });
        if (await trust.isVisible()) { await trust.click(); await closeTrustSettings(p); }
        await expect(nav(p).locator('[data-nav=today]')).toBeVisible({ timeout: 30000 });
        await p.waitForTimeout(1500);
        if (i) {
          const [delay, slow] = cases[i - 1], name = '첫줄' + i, file = join(vault, 'MI/노트/' + name + '.md');
          await p.evaluate(path => window.app!.workspace.openLinkText(path, '', false), 'MI/노트/' + name + '.md');
          await p.waitForTimeout(3500);
          const shown = (await main(p).innerText()).includes('본문' + i) ||
            await p.locator('textarea').evaluateAll((all, word) => all.some(el => (el as HTMLTextAreaElement).value.includes(word)), '본문' + i);
          console.log('CASE', JSON.stringify({ delay, slow, file: (await text(file)).includes('본문' + i), shown }));
          expect.soft((await text(file)).split('본문' + i).length, name + ' ' + delay + ' ' + slow).toBe(2);
          await p.screenshot({ path: info.outputPath('after' + i + '.png') });
        }
        if (i < cases.length) {
          const [delay, slow] = cases[i];
          const cdp = await context.newCDPSession(p);
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
          await p.evaluate(() => (window.app as any).commands.executeCommandById('mi-planner:new-note'));
          await p.waitForTimeout(460);
          await p.keyboard.insertText('첫줄' + (i + 1));
          await p.keyboard.press('Enter');
          await p.waitForTimeout(delay);
          await p.keyboard.insertText('본문' + (i + 1));
          console.log('AT', await p.evaluate(() => document.activeElement?.className + ' ' + document.activeElement?.textContent));
          const closed = p.waitForEvent('close', { timeout: 15000 }).catch(() => undefined);
          await p.evaluate(() => { setTimeout(() => window.close(), 0); });
          await closed;
          await new Promise(done => setTimeout(done, 1500));
          const kept = (await text(join(vault, 'MI/노트', '첫줄' + (i + 1) + '.md'))).includes('본문' + (i + 1));
          console.log('FILE AT QUIT', delay, slow, kept);
          // Obsidian destroys a closing window after 3 s. This slow, the write has not begun by then and the draft brings the text back below.
          if (slow < 12) expect.soft(kept, 'quit ' + delay + ' ' + slow).toBe(true);
        }
      } finally {
        await run.close();
        await browser.close().catch(() => undefined);
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
});

// What 0.8.27 left behind: a draft under the old name of a renamed note, and one of a subnote never made.
test('지난 버전이 남긴 첫 줄도 다음에 켤 때 노트에 들어간다', async ({}, info) => {
  test.setTimeout(150000);
  const tmp = join(repo, 'qa/.tmp');
  await mkdir(tmp, { recursive: true });
  const root = await mkdtemp(join(tmp, 'NewQuitOld-'));
  const vault = join(root, 'MI-NewQuitOld'), profile = join(root, 'profile');
  const open = async (work: (p: import('../plugin/node_modules/@playwright/test/index.js').Page) => Promise<void>) => {
    const run = await launchObsidian(vault, profile);
    const browser = await chromium.connectOverCDP(run.endpoint);
    try {
      const context = browser.contexts()[0];
      const p = context.pages().find(page => page.url().startsWith('app://obsidian.md/')) ?? await context.waitForEvent('page');
      p.setDefaultTimeout(20000);
      const trust = p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ });
      await expect(trust.or(nav(p).locator('[data-nav=today]')).first()).toBeVisible({ timeout: 30000 });
      if (await trust.isVisible()) { await trust.click(); await closeTrustSettings(p); }
      await expect(nav(p).locator('[data-nav=today]')).toBeVisible({ timeout: 30000 });
      await p.waitForTimeout(2500);
      await work(p);
      const closed = p.waitForEvent('close', { timeout: 15000 }).catch(() => undefined);
      await p.evaluate(() => { setTimeout(() => window.close(), 0); });
      await closed;
      await new Promise(done => setTimeout(done, 1500));
    } finally { await run.close(); await browser.close().catch(() => undefined); }
  };
  try {
    await mkdir(profile);
    await setup(vault, 'light', 'compact');
    await open(async p => {
      await p.evaluate(async () => {
        const app = window.app as any, ctx = app.plugins.plugins['mi-planner'].host.context;
        const renamed = await ctx.newNote('바뀐 제목', undefined, 'MI/노트'), parent = await ctx.newNote('상위', undefined, 'MI/노트');
        const draft = (path: string, id: string, text: string) => ({ path, id, field: 'newNoteBody', before: '', text });
        const key = 'mi-planner.field-drafts';
        const longer = await ctx.newNote('긴 줄', undefined, 'MI/노트'), other = await ctx.newNote('새 노트', undefined, 'MI/노트'), done = await ctx.newNote('이미 들어간 노트', undefined, 'MI/노트');
        for (const [note, body] of [[longer, '회의록 정리'], [done, '들어간 본문']] as const)
          await ctx.data.commit('시험', [{ path: note.path, expected: await ctx.data.read(note.path), text: await ctx.data.read(note.path) + body + '\n' }]);
        app.saveLocalStorage(key, { ...app.loadLocalStorage(key), a: draft('MI/노트/새 노트.md', renamed.id, '남은 첫 줄'), b: draft(parent.path, '하위', '하위의 첫 줄'),
          // A part of a longer line, a deleted note whose name is taken, a title no file can have, and a note written and renamed just before the window went.
          c: draft(longer.path, longer.id, '회의'), d: draft(other.path, 'N-99999', '지운 노트의 줄'), e: draft('MI/노트', '회의 3/4', '제목이 안 되는 줄'),
          f: { ...draft('MI/노트/새 노트 (9).md', done.id, '이미 들어간 노트\n들어간 본문'), field: 'newNoteText' } });
      });
      await p.waitForTimeout(1000);
    });
    await open(async p => {
      await expect.poll(() => text(join(vault, 'MI/노트/바뀐 제목.md'))).toContain('남은 첫 줄');
      await expect.poll(() => text(join(vault, 'MI/노트/상위/하위.md'))).toContain('하위의 첫 줄');
      expect(await text(join(vault, 'MI/노트/상위/상위.md'))).not.toContain('첫 줄');
      const files = async () => Promise.all((await readdir(join(vault, 'MI/노트'))).filter(name => name.endsWith('.md'))
        .map(async name => ({ name, body: (await text(join(vault, 'MI/노트', name))).replace(/^---[\s\S]*?\n---\n/, '').trim() })));
      const having = async (body: string) => (await files()).filter(file => file.body === body).map(file => file.name);
      await expect.poll(() => having('회의')).toEqual(['긴 줄 (2).md']);
      expect(await having('회의록 정리')).toEqual(['긴 줄.md']);
      await expect.poll(() => having('지운 노트의 줄')).toEqual(['새 노트 (2).md']);
      expect(await having('')).toContain('새 노트.md');
      await expect.poll(async () => (await having('회의 3/4\n제목이 안 되는 줄')).length).toBe(1);
      expect(await having('들어간 본문')).toEqual(['이미 들어간 노트.md']);
      expect(await p.evaluate(() => (window.app as any).loadLocalStorage('mi-planner.field-drafts'))).toBeNull();
      await p.screenshot({ path: info.outputPath('old.png') });
    });
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); }
});
