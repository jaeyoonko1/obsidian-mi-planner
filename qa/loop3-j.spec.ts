import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

test('J1–2 · switching keeps content and accessible names without board tooltips', async ({},info) => {
  await desktop(info, async p => {
    for (const [kind,selector,name] of [['structure','.st','구조 표'],['kanban','[data-kb-column]','할 일'],['plan','#gr','Step 표']]) {
      await p.evaluate(kind=>window.app!.commands.executeCommandById('mi-planner:'+kind),kind);
      const area = main(p).locator(selector).first();
      await expect(area).toHaveAccessibleName(name);
      await area.hover();
      await p.waitForTimeout(850);
      await expect(p.locator('.tooltip:visible').filter({hasText:name})).toHaveCount(0);
    }
    const screens = ['tasks','issues','kanban','structure','week','month','plan','today'];
    for (const kind of screens) {
      await p.evaluate(kind=>window.app!.commands.executeCommandById('mi-planner:'+kind),kind);
      await expect(main(p).locator('#host > .view:not(.mi-ghost)').first()).not.toBeEmpty();
      if (['week','month','today'].includes(kind)) {
        await expect(main(p).locator('.mi-jr')).toHaveAttribute('data-view',kind==='today'?'day':kind);
        await expect(main(p).locator('.jr-list #qa')).toHaveCount(1);
      }
    }
    // Record timing separately from the content assertions. The shared QA host
    // can also be running several other vaults when this spec is exercised.
    const timing = await p.evaluate(async screens => {
      const frame = () => new Promise<number>(resolve => requestAnimationFrame(() => resolve(performance.now())));
      let last = await frame();
      const gaps: number[] = [], week: number[] = [];
      for (let i=0; i<40; i++) {
        const screen = screens[i % screens.length], start = last;
        window.app!.commands.executeCommandById('mi-planner:'+screen);
        for (let j=0; j<2; j++) {
          const now = await frame();
          gaps.push(now-last);
          last = now;
        }
        if (screen === 'week') week.push(last-start);
      }
      return {over50:gaps.filter(ms=>ms>50).length, max:Math.max(...gaps), week};
    },screens);
    await info.attach('screen-switches',{body:JSON.stringify(timing),contentType:'application/json'});
    await expect(main(p).locator('.jr-list #qa')).toHaveCount(1);
  });
});

test('J5, J7, J8 · clear and add are adjacent, start is journal, rename has one ring',async ({},info)=>{
  await desktop(info,async p=>{
    const row=nav(p).getByText('TSV Reveal 설비사 간 검출력 비교',{exact:true}).first();
    await row.click({button:'right'});
    await p.getByRole('menuitem',{name:'이름 바꾸기',exact:true}).click();
    const field=p.locator('.mi-page-rename');
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS('border-top-style','none');
    await expect(field).toHaveCSS('outline-style','solid');
    await p.keyboard.press('Escape');
    const popup=p.context().waitForEvent('page');
    await nav(p).locator('[data-action=settings]').click();
    const settings=await popup;
    await expect(settings.getByRole('group',{name:'시작 화면'}).getByText('일지')).toBeVisible();
    await expect(settings.getByRole('button',{name:'예시 치우기'})).toBeDisabled();
    await settings.close();
    const prefixes=await p.evaluate(()=>Object.entries(window.app!.commands.commands)
      .filter(([id])=>id.startsWith('mi-planner:')).map(([,cmd])=>cmd.name.split(':')[0]));
    expect([...new Set(prefixes)]).toEqual(['MI']);
  });
});
