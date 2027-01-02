import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

const day = '2026-12-11', file = '2026/' + day + '.md';
const open = (p: Page) => p.evaluate(day => (window.app as any).plugins.plugins['mi-planner'].host.context.open('day', day), day);
const editor = (p: Page, date: string) => main(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected[data-day="' + date + '"] .le:visible');
async function journals(vault: string) {
  const root = join(vault, 'MI/일지'), found: Record<string, string> = {};
  for (const name of await readdir(root, { recursive: true })) if (name.endsWith('.md')) found[name.replaceAll('\\', '/')] = await readFile(join(root, name), 'utf8');
  return found;
}
const holding = async (vault: string, text: string) => Object.entries(await journals(vault)).filter(([, value]) => value.includes(text)).map(([name]) => name);

// Escape allows T and N once. Going somewhere else in between ends that.
const trips: Record<string, (p: Page) => Promise<void>> = {
  'another tab': async p => {
    await p.evaluate(async () => {
      const app = window.app as any;
      app.workspace.activeLeaf.tabHeaderEl.dataset.back = 'yes';
      await app.workspace.getLeaf('tab').openFile(app.vault.getMarkdownFiles().find((f: any) => f.path.startsWith('MI/노트/')));
    });
    await p.waitForTimeout(800);
    await p.locator('.workspace-tab-header[data-back=yes]').click();
  },
  'Ctrl+K and back': async p => {
    await p.keyboard.press('Control+k');
    await expect(p.locator('.mi-palette')).toBeVisible();
    await p.keyboard.press('Escape');
    await expect(p.locator('.mi-palette')).toHaveCount(0);
  },
  'Ctrl+C': p => p.keyboard.press('Control+c'),
};
for (const [name, trip] of Object.entries(trips)) for (const words of ['task 하나', 'note 하나'])
  test('Esc 뒤 다른 일을 하고 친 글은 첫 글자부터 남는다 · ' + name + ' · ' + words, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await open(p);
      await expect(editor(p, day)).toBeFocused();
      await p.keyboard.press('Escape');
      await trip(p);
      await p.waitForTimeout(500);
      await p.keyboard.type(words, { delay: 60 });
      await p.screenshot({ path: info.outputPath('typed.png') });
      await expect.poll(() => holding(vault, words), { timeout: 9000 }).toEqual([file]);
    });
  });

const slow = (p: Page, time: number) => p.evaluate(time => {
  const vault = window.app!.vault as any;
  for (const owner of [vault, vault.adapter]) for (const name of ['read', 'cachedRead', 'readBinary']) {
    const real = owner[name];
    if (real) owner[name] = async function (...args: unknown[]) { await new Promise(done => setTimeout(done, time)); return real.apply(this, args); };
  }
}, time);
for (const [how, time] of [['dblclick', 700], ['click', 700], ['dblclick', 1600], ['prev button', 1600]] as const)
  test('느린 디스크에서 날짜를 고르고 바로 친 글이 그 날짜에 남는다 · ' + how + ' · ' + time, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      const target = how === 'prev button' ? '2026-12-10' : '2026-12-09', words = 'tnv late words';
      await mkdir(join(vault, 'MI/일지/2026'), { recursive: true });
      await writeFile(join(vault, 'MI/일지/2026/' + target + '.md'), '---\nmi_type: "journal"\nmi_id: "jr/' + target + '"\n---\n- 지난 글\n');
      await open(p);
      await expect(editor(p, day)).toBeFocused();
      if (how === 'prev button') {
        await slow(p, time);
        await main(p).locator('[data-jr-nav=prev]').click();
      } else {
        await p.keyboard.press('Alt+3');
        const cell = main(p).locator('.jr-month:not(.mi-ghost) .mog [data-day="' + target + '"]:visible');
        await expect(cell).toBeVisible();
        await p.waitForTimeout(900);
        await slow(p, time);
        await cell[how]({ position: { x: 60, y: 60 } });
      }
      await p.keyboard.type(words, { delay: 30 });
      await p.screenshot({ path: info.outputPath('typing.png') });
      await expect.poll(() => holding(vault, words), { timeout: 25000 }).toEqual(['2026/' + target + '.md']);
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
      await p.screenshot({ path: info.outputPath('typed.png') });
    });
  });

for (const key of ['Control+v', 'Shift+Insert', 'n'] as const) for (const time of [0, 700, 1600])
  test('느린 디스크에서 월간 날짜를 고르고 바로 한 일이 그 날짜에 남는다 · ' + key + ' · ' + time, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      const target = '2026-12-09', words = key === 'n' ? 'tnv late title' : '늦은 붙여넣기';
      await mkdir(join(vault, 'MI/일지/2026'), { recursive: true });
      await writeFile(join(vault, 'MI/일지/2026/' + target + '.md'), '---\nmi_type: "journal"\nmi_id: "jr/' + target + '"\n---\n- 지난 글\n');
      await p.evaluate(words => navigator.clipboard.writeText(words), words);
      await open(p);
      await expect(editor(p, day)).toBeFocused();
      await p.keyboard.press('Alt+3');
      const cell = main(p).locator('.jr-month:not(.mi-ghost) .mog [data-day="' + target + '"]:visible');
      await expect(cell).toBeVisible();
      await p.waitForTimeout(900);
      await slow(p, time);
      if (key === 'n') {
        await cell.focus();
        await p.keyboard.press('n');
        await p.keyboard.type(words, { delay: 30 });
        await p.keyboard.press('Enter');
        await expect.poll(async () => p.evaluate(words => [...(window.app as any).plugins.plugins['mi-planner'].host.context.data.issues.values()]
          .filter((issue: any) => issue.title === words).map((issue: any) => issue.planned), words), { timeout: 30000 }).toEqual([target]);
        await p.screenshot({ path: info.outputPath('title.png') });
      } else {
        await cell.click({ position: { x: 60, y: 60 } });
        await p.keyboard.press(key);
        await expect.poll(() => holding(vault, words), { timeout: 25000 }).toEqual(['2026/' + target + '.md']);
        expect((await journals(vault))['2026/' + target + '.md']!.split(words)).toHaveLength(2);
      }
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
      await p.screenshot({ path: info.outputPath('done.png') });
    });
  });

for (const from of ['Escape', 'month, Enter'] as const) for (const key of ['Control+v', 'Shift+Insert'])
  test('커서 없이 붙여 넣은 글이 화면의 날짜에 들어간다 · ' + from + ' · ' + key, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await p.evaluate(() => navigator.clipboard.writeText('붙여 넣은 글'));
      await open(p);
      await expect(editor(p, day)).toBeFocused();
      if (from === 'Escape') await p.keyboard.press('Escape');
      else {
        await p.keyboard.press('Alt+3');
        await p.waitForTimeout(900);
        await p.keyboard.press('Enter');
      }
      await p.keyboard.press(key);
      await expect.poll(() => holding(vault, '붙여 넣은 글'), { timeout: 9000 }).toEqual([file]);
      expect((await journals(vault))[file]!.split('붙여 넣은 글')).toHaveLength(2);
    });
  });

// Names and settings are typed beside an open journal. None of it may reach the journal or its issues.
test('트리 이름 바꾸기와 설정 창에서 친 글은 일지와 이슈에 들어가지 않고, 닫은 뒤 친 글은 일지에 남는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const issues = async () => Object.fromEntries(await Promise.all((await readdir(join(vault, 'MI/이슈'))).filter(name => name.endsWith('.md'))
      .map(async name => [name, await readFile(join(vault, 'MI/이슈', name), 'utf8')])));
    await open(p);
    await expect(editor(p, day)).toBeFocused();
    const before = [await issues(), await journals(vault)];
    await p.keyboard.press('Escape');
    const row = nav(p).locator('[data-node^="MI/노트/"][data-node$=".md"]:visible').first();
    await row.click({ button: 'right' });
    await p.getByRole('menuitem', { name: '이름 바꾸기' }).click();
    await p.keyboard.press('Control+a');
    await p.keyboard.type('task kit next x');
    await p.screenshot({ path: info.outputPath('rename.png') });
    await p.keyboard.press('Enter');
    await expect.poll(async () => (await readdir(join(vault, 'MI/노트'), { recursive: true })).filter(name => name.includes('task kit next x')).length, { timeout: 9000 }).toBe(1);
    const popup = p.context().waitForEvent('page');
    await nav(p).locator('[data-action=settings]').click();
    const settings = await popup;
    const name = settings.locator('.mi-settings .setting-item').filter({ hasText: '내 이름' }).locator('input');
    await name.click();
    await settings.keyboard.press('Control+a');
    await settings.keyboard.type('tknx 이름');
    await expect(name).toHaveValue('tknx 이름');
    await settings.screenshot({ path: info.outputPath('settings.png') });
    // Links to the renamed note follow its new name.
    const old = (text: string) => JSON.parse(text.replaceAll('[[task kit next x', '[[TSV Reveal 설비사 간 검출력 비교'));
    expect(old(JSON.stringify([await issues(), await journals(vault)]))).toEqual(before);
    await settings.close();
    await main(p).locator('.jr-head').first().click({ position: { x: 5, y: 5 } });
    await p.keyboard.type('tnk 뒤에', { delay: 40 });
    await expect.poll(() => holding(vault, 'tnk 뒤에'), { timeout: 9000 }).toEqual([file]);
    expect(old(JSON.stringify(await issues()))).toEqual(before[0]);
  });
});
