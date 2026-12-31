import { desktop } from './auroraHarness';
import { expect, journal, openJournal, test } from './harness';

for (const theme of ['light','dark']) {
  test('loop2 F · first steps, settings, help, focus and typography · '+theme, async ({},info) => {
    await desktop(info,async p => {
      const command = (id:string) => p.evaluate(name=>window.app!.commands.executeCommandById('mi-planner:'+name),id);
      for (const mode of ['day','week','month'] as const) {
        await openJournal(p,mode);
        // Writing keeps its own size and headings; the interface around it uses five.
        const sizes = await journal(p).evaluate(root=>new Set([...root.querySelectorAll('*')].filter(el=>
          el.getClientRects().length && !el.closest('.mi-ghost,svg,[hidden],.le') &&
          [...el.childNodes].some(n=>n.nodeType===3 && n.textContent?.trim())
        ).map(el=>getComputedStyle(el).fontSize)).size);
        expect(sizes).toBeLessThanOrEqual(5);
      }
      await command('help');
      const help = p.locator('.mi-shortcut-help');
      const field = help.getByRole('searchbox');
      await expect(field).toBeFocused();
      await field.fill('Ctrl+Shift+.');
      await expect(help.locator('li:visible')).toHaveCount(3); // journal, tables and PPT each say what the key does there
      await expect(help.locator('li:visible').filter({ hasText: '글자 크게' })).not.toHaveCount(0);
      await field.fill('애니메이션');
      await expect(help.locator('li:visible')).toContainText('설정');
      await p.keyboard.press('Escape');
      await command('new-note');
      const form = p.locator('.mi-new-note');
      await expect(form.locator('.mf button')).toHaveText(['취소','만들기']);
      await form.getByText('취소',{exact:true}).click();
      await p.getByText('R12A',{exact:true}).first().click();
      await p.locator('.grr[data-step] .cell.c-ppid').first().dblclick();
      const cell = p.locator('.cell.act [data-edit]');
      await expect(cell).toBeFocused();
      expect(await cell.evaluate(el=>[getComputedStyle(el).outlineStyle,getComputedStyle(el).boxShadow])).toEqual(['none','none']);
      await p.keyboard.press('Escape');
      await command('tasks');
      const search = p.locator('#tq:visible');
      await search.fill('없는합성어12345');
      await expect(p.locator('#tl2 .mi-empty-action button')).toHaveCount(1);
      expect(await search.evaluate(el=>getComputedStyle(el).outlineStyle)).toBe('none');
      await p.locator('#tl2 .mi-empty-action button').click();
      await expect(search).toHaveValue('');
      const title = p.locator('#tl2 .ir .tt').first();
      await expect(title).toBeVisible();
      expect(await title.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
      await p.setViewportSize({width:3840,height:2160});
      expect(await title.evaluate(el=>el.getBoundingClientRect().width)).toBeLessThan(1600);
      await p.setViewportSize({width:1440,height:900});
      const popup = p.context().waitForEvent('page');
      await p.locator('[data-type=mi-nav]:visible [data-action=settings]').click();
      const settings = await popup;
      await expect(settings.locator('.mi-settings .setting-item-heading .setting-item-name')).toHaveText(
        ['시작','화면','편집','이슈와 일지','백업','자료와 업데이트']);
      await expect(settings.getByRole('button',{name:'예시 넣기'})).toBeVisible();
      await settings.close();
    },theme,'normal');
  });
}

test('loop2 F · word count, unsaved indicator and replace feedback',async ({},info)=>{
  await desktop(info,async p=>{
    await openJournal(p,'day');
    const editor = journal(p).locator('.jr-sheet:not(.mi-ghost) .jr-day.selected .le:visible').first();
    await editor.click();
    await p.keyboard.press('Control+End');
    await p.keyboard.press('Enter');
    await p.keyboard.insertText('합성455 합성455 합성455');
    await expect(p.locator('.mi-status [data-words]')).toContainText(/\d+개 단어/);
    await expect(p.locator('.mi-status .dot[data-saved=true]')).toBeVisible();
    await p.keyboard.press('Control+f');
    const find = p.locator('.mi-find');
    await find.locator('input').first().fill('합성455');
    if (!await find.locator('[data-find=all]').isVisible()) await find.locator('[data-find=options]').click();
    await find.locator('input').last().fill('바꿈');
    await find.locator('[data-find=one]').click();
    await expect(find.locator('.find-status')).toContainText(/1곳을 바꿨어요.*2곳 남음.*다음/);
    await find.locator('[data-find=all]').click();
    await expect(find.locator('.find-status')).toHaveText('2곳을 바꿨어요.');
  });
});
