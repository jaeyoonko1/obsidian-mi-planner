import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { GVML_FORMAT, readGvml } from '../plugin/src/office/clipboard';
import { caretFixture, measureCaretClick } from '../plugin/test/office/caretFixture';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

test('WP-70A · 글자와 셀의 커서, 깜빡임, 미수정 종료와 Esc 뒤 도형 조작', async ({}, info) => {
  const name = '합성 커서.pptx';
  const bytes = Buffer.from(caretFixture(await readFile(join(repo,'plugin/test/fixtures/office/basic.pptx'))));
  let root = '';
  await withIsolatedVault('MI-PptCaret', info, async vault => {
    root = vault;
    await cp(join(repo,'sample-vault'),vault,{recursive:true});
    await copyBuiltPlugin(vault);
    await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),
      JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false,advancedMotion:false}));
    await writeFile(join(vault,name),bytes);
  }, async page => {
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached();
    await closeTrustSettings(page);
    await page.evaluate(async name=>{
      const app = window.app!;
      await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(name)!,{active:true});
    },name);
    const view = page.locator('.mod-root .pptx-view:visible');
    await expect(view.locator('.pptx-ribbon')).toBeVisible();
    const slide = view.locator('.pptx-canvas .pptx-slide');
    const title = slide.locator('[data-placeholder=title]');
    const run = title.locator('[data-run]').first();
    const caret = page.locator('body > .pptx-caret');
    const key = (value:string) => page.keyboard.press(value);
    const selection = () => page.evaluate(()=>getSelection()!.toString().trim());
    const clean = async () => {
      await expect(view.locator('.pptx-statusbar')).not.toContainText('저장하지');
      expect(await page.evaluate(()=>{
        const deck = (window.app as any).workspace.activeLeaf.view;
        return [deck.loaded.pkg.isDirty,deck.deckEditor.history.canUndo,deck.hasUnsavedChanges];
      })).toEqual([false,false,false]);
    };
    const blink = async () => {
      await expect(caret).toBeVisible();
      await expect(caret).toHaveCSS('animation-name','pptx-caret-blink');
      const state = await caret.evaluate(el=>{
        const a = el.getAnimations()[0];
        const timing = a.effect!.getTiming();
        const running = a.playState;
        a.pause();
        const opacity = [0,529,531,1059,1061].map(ms=>{
          a.currentTime = ms;
          return getComputedStyle(el).opacity;
        });
        a.play();
        return [running,timing.duration,timing.iterations===Infinity,opacity];
      });
      expect(state).toEqual(['running',1060,true,['1','1','0','0','1']]);
    };
    await expect(slide.locator('[data-selectable]')).toHaveCount(502);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await expect(page.locator('body')).toHaveClass(/mi-motion-off/);
    const original = await run.elementHandle();
    await run.evaluate(measureCaretClick);
    const point = await run.evaluate(el=>{
      const r = document.createRange();
      r.setStart(el.firstChild!,7);
      r.setEnd(el.firstChild!,8);
      const rect = r.getBoundingClientRect();
      return {x:rect.left+rect.width/4,y:rect.top+rect.height/2};
    });
    await page.mouse.click(point.x,point.y);
    await expect(title.locator('[contenteditable=true]')).toBeFocused();
    await page.waitForFunction(()=>performance.getEntriesByName('wp70a:caret').length);
    const ms = await page.evaluate(()=>(performance.getEntriesByName('wp70a:caret')[0] as PerformanceMark).detail);
    console.log('WP-70A · 502 shapes (ms)',ms);
    expect(ms).toBeLessThanOrEqual(100);
    expect(await run.evaluate(el=>{
      const s = getSelection()!;
      return [s.isCollapsed,s.anchorNode===el.firstChild,s.anchorOffset];
    })).toEqual([true,true,7]);
    await blink();
    await page.evaluate(()=>document.body.classList.remove('mi-motion-off'));
    await page.emulateMedia({reducedMotion:'reduce'});
    await blink();
    const shots = join(repo,'qa/screens/WP-70A');
    await mkdir(shots,{recursive:true});
    for (const theme of ['light','dark']) {
      await page.evaluate(theme=>{
        document.body.classList.toggle('theme-dark',theme==='dark');
        document.body.classList.toggle('theme-light',theme==='light');
      },theme);
      await caret.evaluate(el=>{const a=el.getAnimations()[0]; a.pause(); a.currentTime=0;});
      await page.screenshot({path:join(shots,theme+'.png')});
    }
    await key('Escape');
    await expect(caret).toHaveCount(0);
    expect(await original!.evaluate(el=>el.isConnected)).toBe(true);
    await clean();
    const zoom = view.locator('.pptx-statusbar input.pptx-zoom-label');
    await expect(zoom).toHaveValue(/^\d+%$/);
    const fit = parseInt(await zoom.inputValue());
    await page.mouse.move(point.x,point.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0,-100);
    await expect.poll(async ()=>parseInt(await zoom.inputValue())).toBeGreaterThan(fit);
    await page.mouse.wheel(0,100);
    await page.keyboard.up('Control');
    await expect(zoom).toHaveValue(fit+'%');
    await page.mouse.dblclick(point.x,point.y);
    expect(await selection()).toBe('Bravo');
    await key('Escape');
    await page.mouse.click(point.x,point.y,{clickCount:3});
    expect(await selection()).toBe('Alpha Bravo Charlie');
    await key('Escape');
    const blank = slide.locator('[data-placeholder=body] .pptx-text');
    await expect(blank).toHaveText('');
    await blank.click({position:{x:40,y:60}});
    await expect(blank).toBeFocused();
    await expect(caret).toBeVisible();
    await key('Escape');
    await expect(blank.locator('br')).toHaveCount(0);
    await view.locator('.pptx-thumb').nth(3).click();
    const cell = (i:number)=>slide.locator('[data-cell-row="0"][data-cell-col="'+i+'"]');
    await expect(cell(1)).toHaveText('');
    for (const i of [1,0]) {
      await cell(i).click();
      await expect(cell(i).locator('[contenteditable=true]')).toBeFocused();
      await expect(caret).toBeVisible();
    }
    await cell(2).click({modifiers:['Shift']});
    await expect(slide.locator('.pptx-cell-selected')).toHaveCount(3);
    await cell(2).dragTo(cell(1));
    await expect(slide.locator('.pptx-cell-selected')).toHaveCount(2);
    await expect(caret).toHaveCount(0);
    await clean();
    await key('Control+s');
    expect(await readFile(join(root,name))).toEqual(bytes);

    await view.locator('.pptx-thumb').first().click();
    await run.click();
    await key('Escape');
    await expect(view.locator('.pptx-viewer')).toBeFocused();
    await key('Control+c');
    const copied = await page.evaluate(format=>(window as any).require('electron').clipboard
      .readBuffer(format).toString('base64'),GVML_FORMAT);
    expect(readGvml(Buffer.from(copied,'base64')).shapes[0]).toContain('Alpha Bravo Charlie');
    const x = await title.evaluate(el=>el.getBoundingClientRect().x);
    await key('ArrowRight');
    expect(await title.evaluate(el=>el.getBoundingClientRect().x)).toBeGreaterThan(x);
    await key('Delete');
    await expect(title).toHaveCount(0);
    await key('Control+z');
    await expect(title).toHaveCount(1);
    await key('Control+z');
    await expect(view.locator('.pptx-statusbar')).not.toContainText('저장하지');
  });
});
