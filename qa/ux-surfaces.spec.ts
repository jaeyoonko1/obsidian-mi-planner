import { cp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, journal, onRendererError, openJournal, test, withIsolatedVault } from './harness';

for (const theme of ['MI Aurora','MI Graphite']) for (const mode of ['light','dark']) {
  test('MI controls and native settings · '+theme+' · '+mode, async ({}, info)=>{
    await withIsolatedVault('MI-Controls', info, async vault=>{
      await cp(join(repo,'sample-vault'),vault,{recursive:true});
      const config=join(vault,'.obsidian');
      await cp(join(repo,'theme',theme),join(config,'themes',theme),{recursive:true});
      await copyBuiltPlugin(vault);
      await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:theme,theme:mode==='dark'?'obsidian':'moonstone'}));
      await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({
        name:'나',firstRunDone:true,density:'compact',start:'today',advancedMotion:false,updateCheck:false,
      }));
    },async p=>{
      const errors:string[]=[];
      onRendererError(p,e=>errors.push(e.message));
      await p.setViewportSize({width:1366,height:768});
      await p.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'));
      expect(await p.evaluate(()=>window.require('electron').ipcRenderer.sendSync('version'))).toMatch(/^1\.13\./);
      await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
      const nav=p.locator('[data-type=mi-nav]:visible');
      await expect(nav.locator('[data-nav=today]')).toBeVisible({timeout:30000});
      await closeTrustSettings(p);
      await expect(p.locator('body')).toHaveClass(new RegExp('theme-'+mode));
      const command=async (id:string)=>expect(await p.evaluate(id=>window.app!.commands.executeCommandById('mi-planner:'+id),id)).toBe(true);
      const shot=(name:string)=>join(repo,'qa/screens/WP-86',theme.slice(3)+'-'+mode+'-'+name+'.png');

      await openJournal(p,'week');
      const days=journal(p).locator('.jr-days:not([hidden])');
      await expect(journal(p).locator('.jr-pane')).toBeVisible();
      await expect(days.locator('.jr-day:visible')).toHaveCount(7);
      // Monday to Friday fit. The weekend is one scroll away.
      await expect.poll(()=>days.evaluate(el=>[...el.querySelectorAll('.jr-day')][4].getBoundingClientRect().right-el.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
      expect(await days.locator('.jr-day-head button:visible').evaluateAll(buttons=>buttons.every(b=>b.scrollWidth<=b.clientWidth+1))).toBe(true);
      await p.screenshot({path:shot('week'),scale:'css'});
      await openJournal(p,'month');
      const grid=journal(p).locator('.mog');
      expect(await grid.evaluate(el=>el.closest('.jr-month')!.getBoundingClientRect().bottom -
        el.lastElementChild!.getBoundingClientRect().bottom)).toBeLessThanOrEqual(14);
      await p.screenshot({path:shot('month'),scale:'css'});

      await command('structure');
      const entry=p.locator('.mi-structure:visible [data-structure-inline]');
      await expect(entry).toBeVisible();
      await p.locator('.mi-structure:visible .stc[data-action=status][aria-pressed=false]').first().click();
      const toast=p.locator('.toast.show:visible').filter({hasText:'완료'});
      await expect(toast).toBeVisible();
      expect((await toast.boundingBox())!.y+(await toast.boundingBox())!.height).toBeLessThanOrEqual((await entry.boundingBox())!.y);
      await toast.getByRole('button').click();

      await p.setViewportSize({width:1440,height:900});
      await command('tasks');
      await expect(p.locator('#tl2:visible')).toBeVisible();
      await command('help');
      const help=p.locator('.mi-shortcut-help');
      await expect(help.locator('h3').first()).toHaveText('할 일과 이슈');
      await expect(help.locator('kbd').first()).toHaveText('T');
      await p.screenshot({path:shot('help'),scale:'css'});
      await p.keyboard.press('Escape');
      expect(await p.evaluate(()=>window.app!.commands.commands['mi-planner:help'].name)).toBe('MI: 단축키 도움말');
      await command('palette');
      const palette=p.locator('.mi-palette-panel:visible');
      await palette.locator('input').first().fill('MI: 단축키 도움말');
      await expect(palette.locator('.pi .tt').first()).toHaveText('단축키 도움말');
      await p.keyboard.press('Escape');
      for (const label of ['MI 탐색','MI 찾기','MI 일지','MI 단축키 도움말'])
        await expect(p.locator('.workspace-ribbon [aria-label="'+label+'"] svg path').first()).toBeAttached();

      const popup=p.context().waitForEvent('page');
      await nav.locator('[data-action=settings]').click();
      const settings=await popup;
      await settings.setViewportSize({width:1440,height:900});
      const groups=settings.locator('.mi-settings .setting-group');
      await expect(groups).toHaveCount(6);
      await expect(groups.locator(':scope > .setting-item-heading .setting-item-name')).toHaveText(['시작','화면','편집','이슈와 일지','백업','자료와 업데이트']);
      expect(await groups.evaluateAll(groups=>groups.every(group=>{
        const title=getComputedStyle(group.querySelector('.setting-item-heading')!);
        const cards=group.querySelectorAll(':scope > .setting-items');
        return title.borderTopWidth==='0px' && title.backgroundColor==='rgba(0, 0, 0, 0)' &&
          cards.length===1 && cards[0].querySelectorAll(':scope > .setting-item').length>=2;
      }))).toBe(true);
      await settings.screenshot({path:shot('settings'),scale:'css'});
      await settings.close();
      expect(errors).toEqual([]);
    });
  });
}
