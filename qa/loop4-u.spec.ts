import { desktop, main, nav, openNote } from './auroraHarness';
import { expect, test } from './harness';

test('U · Ctrl+K and slash share frequency and recent order across a restart',async({},info)=>{
  await desktop(info,async p=>{
    const key = (k:string)=>p.keyboard.press(k);
    const palette = p.locator('.mi-palette');
    const search = palette.locator('input');
    const menu = p.locator('.mi-slash:visible');
    const line = main(p).locator('.mi-note .le-t').first();
    async function open() {
      await key('Control+k');
      await expect(search).toBeFocused();
    }
    async function checkPalette(recent:boolean) {
      const names = ['MI: 칸반 열기','MI: 구조 열기'];
      if (recent) names.reverse();
      await expect(palette.locator('.pg-commands .seg .on[aria-pressed=true]')).toHaveText(recent?'최근 실행순':'자주 쓴 순');
      for (const [i,name] of names.entries()) await expect(palette.locator('.pi .tt').nth(i)).toHaveText(name);
    }
    async function checkSlash(recent:boolean) {
      await key('End');
      await p.keyboard.insertText(' /');
      await expect(menu.locator('[data-command]').first()).toHaveAttribute('data-command',recent?'h3':'h2');
      await expect(menu.locator('[data-command]').nth(1)).toHaveAttribute('data-command',recent?'h2':'h3');
      await key('Escape');
      await key('Backspace');
      await key('Backspace');
    }
    for (const name of ['칸반','칸반','구조']) {
      await open();
      await p.keyboard.insertText(name);
      await expect(palette.locator('.pi.on .tt')).toHaveText('MI: '+name+' 열기');
      await key('Enter');
      await expect(main(p).locator(name==='칸반'?'.mi-kanban':'.mi-structure')).toBeVisible();
    }
    await openNote(p);
    await line.click();
    for (const id of ['h2','h2','h3']) {
      await key('End');
      await p.keyboard.insertText(' /'+id);
      await expect(menu.locator('[aria-selected=true]')).toHaveAttribute('data-command',id);
      await key('Enter');
      await expect(menu).toBeHidden();
    }
    await checkSlash(false);
    await open();
    await checkPalette(false);
    await key('ArrowDown');
    await key('Tab');
    await key('Tab');
    await expect(palette.getByRole('button',{name:'최근 실행순'})).toBeFocused();
    await key('Enter');
    await checkPalette(true);
    await expect(search).toBeFocused();
    await expect(palette.locator('.pi.on')).toContainText('구조 열기');
    await expect(palette.locator('.pi.on')).toBeInViewport();
    await key('Escape');
    await line.click();
    await checkSlash(true);
    await nav(p).locator('[data-nav=today]').click();
    await main(p).locator('.jr-day.selected .jr-editor:visible .le-t').first().click();
    await checkSlash(true);

    await p.reload();
    await expect(nav(p).locator('[data-nav=today]')).toBeVisible({timeout:30000});
    await openNote(p);
    await open();
    await checkPalette(true);
    await key('Escape');
    await line.click();
    await checkSlash(true);
    await open();
    await palette.getByRole('button',{name:'자주 쓴 순'}).click();
    await checkPalette(false);
    await key('Escape');
    await line.click();
    await checkSlash(false);
  });
});
