// 주간 화면: 체크 표시로 끌기, 제자리에 놓기, Esc, 체크만 하기 뒤에 커서와 다음 글자가 어디로 가는지 본다. 자료는 가상이다.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { expect, test } from './harness';
import { main, nav } from './auroraHarness';
import { child, isolatedBoards } from './wp24-boardHelpers';
const dir = 'MI/일지/2026/';
const days = async (v: string) => Object.fromEntries(await Promise.all((await readdir(join(v, dir))).filter(f => f.endsWith('.md')).map(async f => [f.slice(5, 10), await readFile(join(v, dir, f), 'utf8')])));
const caret = (p: Page) => p.evaluate(() => { const s = getSelection(), a = document.activeElement as HTMLElement; const row = (s?.anchorNode instanceof Element ? s.anchorNode : s?.anchorNode?.parentElement)?.closest('.le-l');
  return { focus: a?.closest<HTMLElement>('[data-day]')?.dataset.day?.slice(5) ?? a?.className?.toString().slice(0, 40), day: row?.closest<HTMLElement>('[data-day]')?.dataset.day?.slice(5), line: row?.querySelector('.le-t')?.textContent, offset: s?.anchorOffset }; });
const from = '2026-12-15', other = '2026-12-16', to = '2026-12-20';
for (const where of ['다른 날', '같은 날'] as const) for (const act of ['끌어 옮김', '제자리에 놓음', 'Esc로 취소', '체크', '체크 두 번'] as const) test(where + ' · ' + act, async ({}, info) => {
  await isolatedBoards(info, async (p, v) => {
    await p.setViewportSize({ width: 1440, height: 900 });
    await nav(p).locator('[data-nav=today]').click();
    const view = main(p).locator('.mi-jr'); await view.locator('[data-jr-view=week]').click();
    const sheet = p.locator('.jr-days:not(.mi-ghost)[data-layout=week]');
    await expect(sheet.locator('.jr-day[data-day]:visible')).toHaveCount(7); await p.waitForTimeout(800);
    const home = sheet.locator('[data-day="' + (where === '다른 날' ? other : from) + '"]');
    await home.locator('.le, .jr-day-body').first().click(); await p.waitForTimeout(400);
    await home.locator('.le').first().focus(); await p.keyboard.press('Control+End'); await p.keyboard.press('Enter');
    await p.keyboard.insertText('쓰던글'); await p.keyboard.press('ArrowLeft');
    const before = await caret(p), files0 = await days(v);
    const mark = sheet.locator('[data-day="' + from + '"] .le-l:has(.tchip[data-issue="' + child + '"]) > .le-m');
    const b = (await mark.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
    if (act.startsWith('체크')) { for (let i = 0; i < (act === '체크' ? 1 : 2); i++) { await mark.locator('[data-editor=done]').or(mark).first().click(); await p.waitForTimeout(700); } }
    else {
      const t = (await sheet.locator('[data-day="' + to + '"] .jr-day-head').boundingBox())!, h = (await sheet.locator('[data-day="' + from + '"] .jr-day-head').boundingBox())!;
      await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 20, y + 5, { steps: 3 }); await p.mouse.move(t.x + 30, t.y + 10, { steps: 5 });
      if (act === 'Esc로 취소') { await p.keyboard.press('Escape'); await p.mouse.up(); }
      else { if (act === '제자리에 놓음') await p.mouse.move(h.x + 30, h.y + 10, { steps: 5 }); await p.mouse.up(); }
      await p.waitForTimeout(900);
    }
    const after = await caret(p);
    const screen = () => sheet.locator('.le-t').evaluateAll(e => e.map(x => x.textContent!).filter(t => /[ZYX]/.test(t) || t.includes('쓰던')));
    await p.evaluate(() => { (window as any).log = []; for (const t of ['keydown', 'beforeinput', 'input', 'dragstart', 'dragend', 'drop']) document.addEventListener(t, e => (window as any).log.push(t + (e.defaultPrevented ? '!' : '') + ':' + (e.target as HTMLElement).className?.toString().slice(0, 12)), true); });
    await p.keyboard.insertText('Z'); await p.waitForTimeout(300); const s1 = await screen();
    await p.keyboard.type('Y'); await p.waitForTimeout(300); const s2 = await screen();
    const log = await p.evaluate(() => (window as any).log); await p.waitForTimeout(3500); const s3 = await screen();
    const files = await days(v), issue = await readFile(join(v, 'MI/이슈/' + child + '.md'), 'utf8');
    const z = Object.entries(files).flatMap(([d, t]) => t.split('\n').filter(l => /[ZY]/.test(l) && !(files0[d] ?? '').split('\n').includes(l)).map(l => d + ': ' + l));
    const link = Object.entries(files).flatMap(([d, t]) => t.split('\n').filter(l => l.includes('[[' + child + ']]')).map(l => d + ': ' + l));
    console.log('RESULT ' + where + ' · ' + act + ' ' + JSON.stringify({ s1, s2, s3, log, before, after, z, link, status: issue.match(/^status:.*$/m)?.[0], planned: issue.match(/^planned:.*$/m)?.[0], notices: await p.locator('.notice:visible').allTextContents() }));
    await p.screenshot({ path: info.outputPath('end.png') });
    expect.soft(z).toEqual([(where === '다른 날' ? '12-16' : '12-15') + ': 쓰던ZY글']);
  });
});
