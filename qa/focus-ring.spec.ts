import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, nav, openNote } from './auroraHarness';
import { expect, openJournal, test } from './harness';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';

/** Focus every control on the screen and list the lines that a clipping or rounded parent cuts. */
const cut = (p:Page,scope:string) => p.evaluate(async scope => {
  const px = (v:string) => parseFloat(v) || 0;
  const bad = new Map<string,string>();
  let rings = 0;
  const items = [...document.querySelectorAll<HTMLElement>(scope)].flatMap(root=>
    [root,...root.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex],[contenteditable=true]')]);
  for (const el of items) {
    if (!el.checkVisibility({visibilityProperty:true}) || el.matches(':disabled')) continue;
    el.scrollIntoView({block:'nearest',inline:'nearest'});
    el.focus({preventScroll:true});
    if (document.activeElement !== el) continue;
    for (let own:HTMLElement|null=el, up=0; own && up<3; own=own.parentElement, up++) {
      const css = getComputedStyle(own), box = own.getBoundingClientRect();
      const color = (c:string) => !/rgba\([^)]*, 0\)|transparent/.test(c);
      const outline = css.outlineStyle !== 'none' && color(css.outlineColor) ? px(css.outlineWidth) : 0;
      const inset = /inset/.test(css.boxShadow) && /0px 0px 0px (1\.\d+|[2-9])/.test(css.boxShadow);
      if ((!outline && !inset) || (up && !own.matches(':has(:focus)'))) continue;
      rings++;
      const grow = outline ? outline + px(css.outlineOffset) : 0;
      const edge = {l:box.left-grow,t:box.top-grow,r:box.right+grow,b:box.bottom+grow};
      const round = Math.min(px(css.borderTopLeftRadius)+Math.max(0,grow),(edge.b-edge.t)/2);
      for (let clip=own.parentElement; clip && clip!==document.body; clip=clip.parentElement) {
        const c = getComputedStyle(clip);
        if (c.overflowX === 'visible' && c.overflowY === 'visible') continue;
        const r = clip.getBoundingClientRect();
        const l=r.left+clip.clientLeft, t=r.top+clip.clientTop, R=l+clip.clientWidth, B=t+clip.clientHeight;
        const name = (own.id ? '#'+own.id : own.tagName.toLowerCase()+'.'+[...own.classList].slice(0,3).join('.'))+
          ' in '+clip.tagName.toLowerCase()+'.'+[...clip.classList].slice(0,3).join('.');
        const sides = [['left',l-edge.l],['top',t-edge.t],['right',edge.r-R],['bottom',edge.b-B]] as const;
        for (const [side,by] of sides) if (by > 1 && by <= Math.max(6,outline+grow+1)) bad.set(name,side+' '+by.toFixed(1));
        const radius = Math.max(0,px(c.borderTopLeftRadius)-clip.clientLeft);
        // A square corner this close to a rounder one loses its tip.
        const near = Math.max(edge.l-l,edge.t-t);
        if (radius-round > 2 && near >= -1 && near < (radius-round)*.29-.5) bad.set(name,'corner '+radius+'/'+round);
      }
    }
  }
  (document.activeElement as HTMLElement | null)?.blur();
  return {rings,bad:[...bad].map(([name,why])=>name+' · '+why)};
},scope);

for (const theme of ['light','dark'] as const) test('Focus line is whole on every screen · '+theme,async({},info)=>{
  test.setTimeout(400000);
  await desktop(info,async p=>{
    const found:string[] = [];
    const look = async (name:string,scope:string) => {
      await p.waitForTimeout(400);
      // Focus lines show only after the keyboard was used.
      await p.keyboard.press('Shift');
      const {rings,bad} = await cut(p,scope);
      console.log(name,rings,'lines');
      expect(rings,name).toBeGreaterThan(0);
      for (const line of bad) found.push(name+' · '+line);
    };
    for (const kind of ['today','tasks','issues','kanban','structure','evaluation','plan','week','month']) {
      await p.evaluate(async kind=>{
        const leaf=(window as any).app.workspace.getLeaf(false);
        await leaf.setViewState({type:'mi-'+kind,active:true,state:{}});
      },kind);
      await look(kind,'.mod-root .mi-root:visible'.replace(':visible',''));
    }
    await look('nav','[data-type=mi-nav] .mi-root, [data-type=mi-navigator] .mi-root');
    await p.locator('#side [data-action=guide-help]').click();
    await p.locator('.menu:visible').getByText('처음 5분 다시 보기').click();
    await look('처음 5분','.mi-guide');
    await p.locator('.mi-guide [data-guide=fold]').click();
    await look('접은 안내','.mi-guide');
    await p.locator('.mi-guide [data-guide=expand]').click();
    await p.locator('.mi-guide [data-guide=close]').click();
    await openNote(p);
    await look('note','.mod-root .mi-root');
    await p.evaluate(()=>(window as any).app.commands.executeCommandById('mi-planner:palette'));
    await expect(p.locator('.mi-palette-panel')).toBeVisible();
    await p.waitForTimeout(400);
    await p.screenshot({path:join(repo,'qa/screens/WP-88/palette-'+theme+'.png')});
    const planted = await p.addStyleTag({content:'.mi-root .pq:has(input:focus){box-shadow:inset 0 0 0 2px red;border-radius:7px}'});
    await p.locator('.mi-palette-panel input').first().focus();
    expect((await cut(p,'.mi-palette-panel')).bad.join()).toContain('corner');
    await planted.evaluate(el=>(el as Element).remove());
    for (const line of (await cut(p,'.mi-palette-panel')).bad) found.push('palette · '+line);
    await p.keyboard.press('Escape');
    console.log(found.join('\n'));
    expect(found).toEqual([]);
  },theme);
});
