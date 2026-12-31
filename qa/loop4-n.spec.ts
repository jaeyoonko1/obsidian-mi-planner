import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { openZip } from '../plugin/src/office/ooxml/zip';
import { desktop, main, nav, openNote } from './auroraHarness';
import { expect, test } from './harness';

test('N safety · immediate F2 input survives, a replacement at the same path is left alone',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const path='MI/노트/빠른 입력.md';
    const file=join(vault,path);
    await writeFile(file,'---\nmi_type: note\nmi_id: N-8851\n---\n첫 글');
    const row=nav(p).locator('[data-node="'+path+'"]');
    await row.click();
    await p.keyboard.press('F2');
    await p.keyboard.type('FastTest');
    const input=p.locator('.mi-page-rename:not(.mi-closing)');
    await expect(input).toHaveValue('FastTest');
    const replacement='---\nmi_type: note\nmi_id: N-8852\n---\n다른 글';
    await writeFile(file,replacement);
    await p.waitForTimeout(900);
    await p.keyboard.press('Enter');
    await expect(p.locator('.notice').filter({hasText:/바뀌었어요/}).last()).toBeVisible();
    expect(await readFile(file,'utf8')).toBe(replacement);
  });
});

test('N safety and N1 · each file tab owns the marker, a second Ctrl+S saves the latest input',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const file=join(vault,'MI/노트/a.pptx');
    await copyFile(join(repo,'plugin/test/fixtures/office/basic.pptx'),file);
    await writeFile(join(vault,'MI/노트/b.pptx'),'broken');
    const selected=nav(p).locator('[data-node][aria-current=page]');
    for (const name of ['a','b','a']) {
      const path='MI/노트/'+name+'.pptx';
      await nav(p).locator('[data-node="'+path+'"]').click();
      await expect(selected).toHaveAttribute('data-node',path);
    }
    const title=p.locator('.pptx-canvas:visible [data-run]').filter({hasText:'합성 공정 보고'}).first();
    await expect(title).toBeVisible();
    const box=await title.boundingBox();
    await title.dblclick();
    for (const text of ['A','B']) {
      if (text==='B') await p.mouse.dblclick(box!.x+20,box!.y+10);
      await p.keyboard.press('End');
      await p.keyboard.type(text);
      await p.keyboard.press('Control+s');
    }
    await expect.poll(async()=>new TextDecoder().decode(openZip(await readFile(file)).read('ppt/slides/slide1.xml')!)).toContain('보고AB');
    await nav(p).locator('[data-nav=tasks]').click();
    await expect(main(p).locator('#host')).toBeVisible();
    await expect(selected).toHaveCount(0);
  });
});

test('N2 · six views share the journal scale at each width',async ({},info)=>{
  await desktop(info,async p=>{
    const sizes=['today','issues','kanban','structure','plan'] as const;
    const selectors=['.jr-day.selected .jr-editor .le','.mi-issues .tt','[data-kb-card] .tt','.mi-structure-title','.grr .cell'];
    const baseline = new Map<string, number[]>();
    for (const width of [1920,1366,1440,2560,3840]) {
      await p.setViewportSize({width,height:width===1440 ? 900 : Math.round(width*9/16)});
      const scale = width >= 3300 ? 1.6 : width >= 2400 ? 1.25 : 1;
      const measure = async (selector: string) => {
        const item = main(p).locator(selector).first();
        await expect(item).toBeVisible();
        const metrics = await item.evaluate(el => {
          const style = getComputedStyle(el);
          return [parseFloat(style.fontSize), parseFloat(style.height)];
        });
        if (width === 1920) baseline.set(selector,metrics);
        for (const [j,value] of metrics.entries())
          expect(Math.abs(value / baseline.get(selector)![j] / scale - 1), selector+' at '+width).toBeLessThan(.02);
        return metrics;
      };
      let filters: number[][] = [];
      let expected='';
      for (const [i,name] of sizes.entries()) {
        if(name==='plan') await nav(p).locator('[data-plan]').first().click();
        else await nav(p).locator('[data-nav='+name+']').click();
        const text=main(p).locator(selectors[i]).first();
        await expect(text).toBeVisible();
        if(!i) expected=await text.evaluate(el=>getComputedStyle(el).fontSize);
        await expect(text).toHaveCSS('font-size',expected);
        if (name==='issues' || name==='kanban') {
          const metrics = [];
          for (const part of ['.vh h1','.vh .btn:visible','.mi-filter-toolbar .btn','.mi-filter-basic input','.mi-filter-facets .btn'])
            metrics.push(await measure('.mi-'+name+' '+part));
          if (name==='issues') filters=metrics;
          else expect(metrics).toEqual(filters);
        }
        if (name==='structure' || name==='plan') {
          const row = name==='structure' ? '.str' : '.grr';
          const [,height] = await measure(row);
          const stride = await text.evaluate(el=>parseFloat(getComputedStyle(el).getPropertyValue('--mi-srh')));
          expect(height).toBeCloseTo(stride,1);
        }
        if (name==='structure') {
          const hints=main(p).locator('.mi-structure > .hint > span');
          expect(await hints.evaluateAll(items=>new Set(items.map(el=>el.getBoundingClientRect().top)).size)).toBe(1);
          const counts=main(p).locator('.mi-structure-status > .tnum:visible');
          await expect(counts.first()).toBeVisible();
          expect(await counts.evaluateAll(items=>items.every(el=>
            el.getBoundingClientRect().right <= el.closest('.mi-structure-status')!.getBoundingClientRect().right))).toBe(true);
        }
      }
      await openNote(p);
      await expect(main(p).locator('.mi-note .le').first()).toHaveCSS('font-size',expected);
      await measure('.mi-note [data-note-title]');
      await measure('.mi-note .le-m:visible');
      await measure('.mi-note .mi-ribbon [data-rp]');
      const delta=await main(p).locator('.mi-note').evaluate(note=>{
        const title=note.querySelector('[data-note-title]')!;
        const text=note.querySelector('.col-cell:only-child .le-t')!;
        return text.getBoundingClientRect().left + parseFloat(getComputedStyle(text).paddingLeft)
          - title.getBoundingClientRect().left;
      });
      expect(Math.abs(delta)).toBeLessThan(1);
    }
  });
});

test('N3 · native and plugin dialogs share a close affordance, focus ring and trailing action',async ({},info)=>{
  await desktop(info,async p=>{
    await nav(p).locator('[data-nav=issues]').click();
    await main(p).locator('[data-if=new]').click();
    const dialog=p.locator('dialog[open]');
    await expect(dialog.getByRole('button',{name:'닫기',exact:true})).toBeVisible();
    await expect(dialog.locator('input:focus')).toHaveCSS('outline-style','solid');
    const primary=dialog.locator('button.pri:visible');
    const right=await primary.evaluate(button=>button.closest('dialog')!.getBoundingClientRect().right-button.getBoundingClientRect().right);
    expect(right).toBeLessThan(36);
    await p.keyboard.press('Escape');
    await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:new-note'));
    await expect(p.locator('.mi-new-note input')).toHaveCSS('outline-style','solid');
  });
});

test('N3 · rename and move name the page and preserve the original on undo',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const folder=join(vault,'MI/노트');
    const names=['N-A.md','N-B.md','N-C.md'];
    for (const name of names) await writeFile(join(folder,name),'original');
    const files=nav(p).locator('[data-node^="MI/노트/N-"]');
    const order=()=>files.evaluateAll(rows=>rows.map(row=>(row as HTMLElement).dataset.node!.split('/').at(-1)));
    await expect.poll(order).toEqual(names);
    const b=nav(p).locator('[data-node="MI/노트/N-B.md"]');
    const action=(name:string)=>p.getByRole('menuitem',{name,exact:true}).click();
    const toast=p.locator('.mi-undo-toast:visible');
    await b.click({button:'right'});
    await action('이름 바꾸기');
    await p.keyboard.type('N-Z');
    await p.keyboard.press('Enter');
    await expect(toast).toContainText('이름을 바꿨어요 · N-Z');
    await expect.poll(order).toEqual(['N-A.md','N-Z.md','N-C.md']);
    await toast.locator('button').click();
    await expect.poll(order).toEqual(names);
    await b.click({button:'right'});
    await action('이동');
    await action('위로');
    await expect(toast).toContainText('순서를 바꿨어요 · N-B');
    await expect.poll(order).toEqual(['N-B.md','N-A.md','N-C.md']);
    await toast.locator('button').click();
    await expect.poll(order).toEqual(names);
    expect(await readFile(join(folder,'N-B.md'),'utf8')).toBe('original');
  });
});

test('N6 · navigation preserves unchanged tree controls and reaches the requested view',async ({},info)=>{
  await desktop(info,async p=>{
    const tree=nav(p);
    const row=tree.locator('[data-node]').first();
    await expect(row).toBeVisible();
    const control=await row.elementHandle();
    const times:Record<string,number[]>={};
    for(let pass=0;pass<3;pass++) for(const name of ['tasks','issues','kanban','structure','today']){
      const point=await tree.locator('[data-nav='+name+']').boundingBox();
      const start=performance.now();
      await p.mouse.click(point!.x+20,point!.y+10);
      await p.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      (times[name]??=[]).push(Math.round(performance.now()-start));
      await expect(p.locator('.mod-root .workspace-leaf-content[data-type="mi-'+name+'"]:visible #host')).toBeVisible();
      expect(await control!.evaluate(el=>el.isConnected)).toBe(true);
    }
    console.log('N6 click to second frame (ms)',times);
  });
});
