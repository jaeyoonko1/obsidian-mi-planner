import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { launchObsidian } from '../tools/launch-obsidian.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { main, nav, setup } from './auroraHarness';
import { createRequire } from 'node:module';
import { closeTrustSettings, expect, test } from './harness';

const { chromium } = createRequire(import.meta.url)('../plugin/node_modules/@playwright/test/index.js') as typeof import('../plugin/node_modules/@playwright/test/index.js');
const text = (file: string) => readFile(file, 'utf8').catch(() => '');

// 날짜가 열리는 동안 친 글은 아직 어느 편집기에도 없다. 그때 창을 닫아도 다음에 켜면 그 날짜에 한 번 있어야 한다.
// [파일 읽기가 늦는 시간, 이미 글이 있는 날인지, 붙여넣기인지]
const cases: [number, boolean, boolean][] = [[700, true, false], [3500, true, false], [3500, false, false], [3500, true, true]];
test('월간에서 날짜가 열리는 중에 쓰고 바로 끝낸 글이 남는다', async ({}, info) => {
  test.setTimeout(600000);
  const tmp = join(repo, 'qa/.tmp');
  await mkdir(tmp, { recursive: true });
  const root = await mkdtemp(join(tmp, 'DayQuit-'));
  const vault = join(root, 'MI-DayQuit'), profile = join(root, 'profile');
  const holding = async (words: string) => (await Promise.all((await readdir(join(vault, 'MI'), { recursive: true })).filter(name => name.endsWith('.md'))
    .map(async name => [name.replaceAll('\\', '/'), (await text(join(vault, 'MI', name))).split(words).length - 1] as const))).filter(([, n]) => n);
  const dates: string[] = [];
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
        if (i) {
          const date = dates[i - 1];
          // 날짜가 이미 열려 편집기가 받은 글은 그 날짜를 다시 열 때 초안에서 돌아온다.
          if (!cases[i - 1][1]) await p.evaluate(date => (window.app as any).plugins.plugins['mi-planner'].host.context.open('day', date), date);
          await expect.poll(() => holding('tnv last words ' + i), { message: JSON.stringify(cases[i - 1]), timeout: 15000 })
            .toEqual([['일지/' + date.slice(0, 4) + '/' + date + '.md', 1]]);
          if (cases[i - 1][1]) expect(await text(join(vault, 'MI/일지', date.slice(0, 4), date + '.md'))).toContain('- 지난 글\n');
          await p.evaluate(date => (window.app as any).plugins.plugins['mi-planner'].host.context.open('day', date), date);
          await expect(main(p).locator('.jr-days:not(.mi-ghost) .jr-day[data-day="' + date + '"]')).toContainText('tnv last words ' + i);
          await p.screenshot({ path: info.outputPath('after' + i + '.png') });
        }
        if (i < cases.length) {
          const [time, written, paste] = cases[i], words = 'tnv last words ' + (i + 1);
          await nav(p).locator('[data-nav=today]').click();
          await p.keyboard.press('Alt+3');
          const cell = main(p).locator('.jr-month:not(.mi-ghost) .mog [data-day]:visible').nth(8 + i);
          await expect(cell).toBeVisible();
          const date = dates[i] = (await cell.getAttribute('data-day'))!;
          await mkdir(join(vault, 'MI/일지', date.slice(0, 4)), { recursive: true });
          if (written) await writeFile(join(vault, 'MI/일지', date.slice(0, 4), date + '.md'), '---\nmi_type: "journal"\nmi_id: "jr/' + date + '"\n---\n- 지난 글\n');
          if (paste) await p.evaluate(words => navigator.clipboard.writeText(words), words);
          await p.waitForTimeout(1500);
          await p.evaluate(time => {
            const vault = window.app!.vault as any;
            for (const owner of [vault, vault.adapter]) for (const name of ['read', 'cachedRead', 'readBinary']) {
              const real = owner[name];
              if (real) owner[name] = async function (...args: unknown[]) { await new Promise(done => setTimeout(done, time)); return real.apply(this, args); };
            }
          }, time);
          await cell.click({ position: { x: 60, y: 60 } });
          if (paste) await p.keyboard.press('Control+v');
          else await p.keyboard.type(words, { delay: 20 });
          await p.waitForTimeout(100);
          await p.screenshot({ path: info.outputPath('typing' + (i + 1) + '.png') });
          // 파일이 없는 날은 읽을 것이 없어 바로 열린다.
          if (written) expect(await p.locator('.mi-first-input').inputValue()).toBe(words);
          else await expect(main(p).locator('[data-day-panel] .le')).toContainText(words);
          // 파일에 쓰기 직전의 초안에는 그 글이 파일에 몇 번 있었는지가 붙는다.
          if (i === 1) await p.evaluate(words => {
            const app = window.app as any, key = Object.keys(localStorage).find(key => localStorage[key].includes(words) && localStorage[key].includes('lateText'))!;
            const drafts = JSON.parse(localStorage[key]);
            for (const draft of Object.values<any>(drafts)) if (draft.field === 'lateText') draft.id += '-0';
            localStorage[key] = JSON.stringify(drafts);
            app.saveLocalStorage = () => {};
          }, words);
          const closed = p.waitForEvent('close', { timeout: 15000 }).catch(() => undefined);
          await p.evaluate(() => { setTimeout(() => window.close(), 0); });
          await closed;
          await new Promise(done => setTimeout(done, 1500));
          console.log('FILE AT QUIT', JSON.stringify(cases[i]), JSON.stringify(await holding(words)));
          // 끝내면서 파일에 쓰고, 쓰던 글을 지우기 전에 창이 닫힌 때와 같다. 그 뒤에 다른 프로그램이 줄을 더해도 다음에 켤 때 한 번 더 넣으면 안 된다.
          const file = join(vault, 'MI/일지', date.slice(0, 4), date + '.md');
          if (i === 1 && !(await holding(words)).length) await writeFile(file, (await text(file)).trimEnd() + '\n\n' + words + '\n- 다른 프로그램의 줄\n');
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
