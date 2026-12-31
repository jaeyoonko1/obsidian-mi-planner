import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav, note, openNote } from './auroraHarness';
import { expect, journal, openJournal, test } from './harness';

test('H3 H9 · tab activation, task keyboard round trip and editor keys', async ({}, info) => {
  await desktop(info, async p => {
    await openJournal(p,'day');
    const editor = journal(p).locator('.jr-day.selected .le:visible');
    await p.locator('.workspace-tab-header.mod-active .workspace-tab-header-inner-title').click();
    await editor.locator('.le-t').last().click();
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await p.keyboard.press('Home');
    await p.keyboard.insertText('합성검사');
    await p.keyboard.press('ArrowLeft');
    await p.keyboard.press('F6');
    await expect(journal(p).locator('.jr-pane [data-iss]:focus')).toHaveCount(1);
    await p.keyboard.press('Escape');
    await expect(editor).toBeFocused();
    await p.keyboard.press('Control+b');
    await p.keyboard.insertText('확인');
    await expect(editor).toContainText('합성검확인사');
    await expect(editor.locator('strong,b').filter({hasText:'확인'}).first()).toBeVisible();
    await p.keyboard.press('Control+Enter');
    await expect(editor.locator('.le-l.m-done').filter({hasText:'합성검확인사'})).toBeVisible();
  });
});

test('H3 · editor keys work on the first click after a sidebar tab', async ({}, info) => {
  await desktop(info, async p => {
    await openJournal(p,'day');
    await p.locator('.mod-left-split .workspace-tab-header:not(.is-active)').first().click();
    const line = journal(p).locator('.jr-day.selected .le:visible .le-l').filter({hasText:'임계값'}).first();
    await line.locator('.le-t').click();
    await p.keyboard.press('Control+Enter');
    await expect(line).toHaveClass(/m-done/);
  });
});

test('H4 H5 H6 · selected task, quick marks and issue history', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await nav(p).locator('[data-nav=tasks]').click();
    const box = main(p).locator('#tl2');
    await box.focus();
    await p.keyboard.press('j');
    const id = await box.locator('.ir.sel').getAttribute('data-iss');
    await p.keyboard.press('t');
    await expect.poll(()=>readFile(join(vault,'MI/이슈/'+id+'.md'),'utf8')).toMatch(/^planned: "?2026-12-16/m);
    await nav(p).locator('[data-nav=issues]').click();
    await main(p).locator('[data-inline-open]').click();
    await p.keyboard.insertText('합성 ~금 @수연 ! #시험');
    await expect(main(p).locator('[data-inline-message]:visible')).toContainText('수연');
    await p.keyboard.press('Escape');
    const scroll = main(p).locator('.mi-issues-scroll');
    await scroll.focus();
    await p.keyboard.press('j');
    const selected = await scroll.locator('tr[aria-current]').getAttribute('data-issue');
    await scroll.hover();
    await p.mouse.wheel(0,80);
    await p.waitForTimeout(250);
    const top = await scroll.evaluate(e=>e.scrollTop);
    await nav(p).locator('[data-nav=tasks]').click();
    await expect(box).toBeVisible();
    await p.keyboard.press('Alt+ArrowLeft');
    await expect.poll(()=>scroll.evaluate(e=>e.scrollTop)).toBe(top);
    await expect(scroll.locator('tr[aria-current]')).toHaveAttribute('data-issue',selected!);
  });
});

test('H7 H8 · date strip reschedule and undo, readable week', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await openJournal(p,'day');
    const view = journal(p);
    if (await view.locator('.jr-pane').isHidden()) await view.locator('[data-jr-todo]').click();
    const row = view.locator('.jr-pane [data-iss]:not([data-planned="2026-12-17"])').first();
    const id = await row.getAttribute('data-iss');
    const planned = async () => (await readFile(join(vault,'MI/이슈/'+id+'.md'),'utf8')).match(/^planned:.*$/m)?.[0];
    const before = await planned();
    await row.hover();
    await p.mouse.down();
    const dayButton = view.locator('.jr-strip [data-jr-open="2026-12-17"]');
    await dayButton.hover();
    await dayButton.hover({position:{x:8,y:10}});
    await expect(dayButton).toHaveClass(/drop-in/);
    await p.mouse.up();
    await expect.poll(planned).toContain('2026-12-17');
    await p.keyboard.press('Control+z');
    await expect.poll(planned).toBe(before);
    await p.setViewportSize({width:911,height:680});
    await openJournal(p,'week');
    const day = journal(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected');
    // All seven days share 867 px here. Before, two days were off screen.
    await expect.poll(()=>day.evaluate(e=>e.clientWidth)).toBeGreaterThanOrEqual(125);
  });
});

test('H4 · Back and Forward keep a reading position and clamp it after shortening', async ({}, info) => {
  await desktop(info, async p => {
    const replaceBody = (body:string) => p.evaluate(async ({path,body})=>{
      const vault = window.app!.vault;
      await vault.process(vault.getFileByPath(path)!, text =>
        text.replace(/^(---\r?\n[\s\S]*?\r?\n---\r?\n)[\s\S]*$/, '$1'+body));
    },{path:note,body});
    await replaceBody(Array.from({length:120},(_,i)=>'- 합성 줄 '+i).join('\n'));
    await openNote(p);
    const area = main(p).locator('.mi-note [data-editor-host]').first();
    const top = () => area.evaluate(e=>e.scrollTop);
    await area.locator('.le-t').last().click();
    await p.keyboard.press('End');
    await expect.poll(top).toBeGreaterThan(300);
    await p.waitForTimeout(300);
    const before = await top();
    await nav(p).locator('[data-nav=tasks]').click();
    await expect(main(p).locator('#tl2')).toBeVisible();
    await p.keyboard.press('Alt+ArrowLeft');
    await expect.poll(top).toBe(before);
    await p.keyboard.press('Alt+ArrowRight');
    await expect(main(p).locator('#tl2')).toBeVisible();
    await replaceBody('- 짧은 합성 글\n');
    await p.keyboard.press('Alt+ArrowLeft');
    await expect(area).toContainText('짧은 합성 글');
    await expect(area.locator('.le').first()).toBeFocused();
    await expect.poll(top).toBe(0);
  });
});

test('H6 · a focused month task takes priority over the calendar T shortcut', async ({}, info) => {
  await desktop(info, async (p,vault) => {
    await p.evaluate(async ()=>{
      const data = window.app!.vault;
      await data.process(data.getFileByPath('MI/일지/2026/2026-12-15.md')!, text=>text.replace(/ \[\[T-\d+\]\]/g,''));
    });
    await openJournal(p,'month');
    const cell = journal(p).locator('.jr-month:not(.mi-ghost) .mog > .c[data-day="2026-12-15"]');
    await cell.hover();
    await cell.locator('[data-issues-expand]').click();
    const row = journal(p).locator('[data-day-panel] .mi-month-list .ir:not(.done)').first();
    const id = await row.getAttribute('data-iss');
    const planned = async () => (await readFile(join(vault,'MI/이슈/'+id+'.md'),'utf8')).match(/^planned:.*$/m)?.[0];
    const before = await planned();
    await row.locator('.tt').focus();
    await p.keyboard.press('t');
    await expect.poll(planned).toContain('2026-12-16');
    await p.keyboard.press('Control+z');
    await expect.poll(planned).toBe(before);
  });
});
