import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { main } from './auroraHarness';
import { isolatedBoards } from './wp24-boardHelpers';
import { expect, journal, openJournal, test } from './harness';

for (const skin of ['Aurora','Graphite']) for (const theme of ['light','dark'] as const) {
  test('주간 보고 · 편집, 일지 넣기, 되돌리기, 복사 · '+skin+' '+theme, async ({},info)=>{
    await isolatedBoards(info,async (page,vault)=>{
      const file = join(vault,'MI/일지/2026/2026-12-15.md');
      const journalBefore = await readFile(file,'utf8');
      await openJournal(page,'week');
      await journal(page).locator('[data-jr-report]').click();
      const note = main(page).locator('.mi-note');
      const body = note.locator('.le:visible').first();
      const rail = note.locator('.mi-report-side');
      const add = rail.getByRole('button',{name:/외곽 검출 재확인/});
      const copy = note.locator('[data-report-copy]');
      await expect(body).toBeFocused();
      await expect(add).toBeVisible();
      await expect(note.locator('.mi-report-overdue').first()).toContainText('지남');
      const folder = join(vault,'MI/노트/주간 보고');
      const path = join(folder,(await readdir(folder)).find(name=>name.endsWith('.md'))!);
      const disk = ()=>readFile(path,'utf8');
      const saved = await disk();
      expect(saved).toContain('mi_report_scope:');
      expect(saved).not.toContain('이번 주 기록');
      for (const [width,height] of [[1440,900],[1040,800]]) {
        await page.setViewportSize({width,height});
        await page.evaluate(async()=>{ await document.fonts.ready; });
        const rect = await note.locator('.mi-toc-layout').evaluate(layout=>{
          const stack = layout.querySelector('.col-stack')!.getBoundingClientRect();
          const side = layout.querySelector('.mi-report-side')!.getBoundingClientRect();
          return {width:layout.clientWidth,under:side.top>=stack.bottom-1,overflow:layout.scrollWidth-layout.clientWidth};
        });
        expect(rect.under).toBe(rect.width<900);
        expect(rect.overflow).toBeLessThanOrEqual(1);
        await page.screenshot({path:join(repo,'qa/screens/WP-89','week-'+skin+'-'+theme+'-'+width+'x'+height+'.png'),scale:'css'});
      }
      await page.setViewportSize({width:1440,height:900});
      const heading = body.locator('.k-h3:has(.mi-report-heading)').first();
      await heading.hover();
      const fold = heading.locator('[data-editor=fold]');
      await fold.click();
      await expect(fold).toHaveAttribute('aria-expanded','false');
      await fold.click();
      await expect(fold).toHaveAttribute('aria-expanded','true');
      expect(await disk()).toBe(saved);
      const overdue = body.locator('.mi-report-overdue').first();
      await overdue.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+Home');
      expect(await page.evaluate(()=>document.getSelection()?.toString())).toContain('지남');
      await page.keyboard.press('ArrowRight');
      await body.dispatchEvent('keydown',{key:'Enter',isComposing:true,keyCode:229});
      expect(await disk()).toBe(saved);
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('직접 쓴 값 003');
      await add.press('Enter');
      await expect(add).toHaveCount(0);
      await expect.poll(disk).toContain('같은 위치 ==3점 재측정==');
      const added = await disk();
      expect(added).toContain('직접 쓴 값 003');
      expect(added).toContain('| 0003 |');
      expect(added).toContain('![[MI/첨부/w03-edge-compare.png]]');
      await page.keyboard.press('Control+z');
      await expect(add).toBeVisible();
      const typed = await disk();
      expect(typed).toContain('직접 쓴 값 003');
      expect(typed).not.toContain('외곽 검출 재확인');
      await add.click();
      await expect.poll(disk).toBe(added);
      await page.locator('.mi-undo-toast:visible').filter({hasText:'넣었어요'}).getByRole('button',{name:'되돌리기'}).click();
      await expect.poll(disk).toBe(typed);
      expect(await readFile(file,'utf8')).toBe(journalBefore);
      await copy.press('Enter');
      await expect(copy).toHaveText('복사됨');
      const clip = await page.evaluate(()=>{
        const clipboard = window.require('electron').clipboard;
        return [clipboard.readText(),clipboard.readHTML()];
      });
      for (const text of clip) {
        expect(text).toContain('직접 쓴 값 003');
        expect(text).not.toMatch(/T-\d{4,}|\[\[|<a\b|mi_report_/);
      }
      expect(clip[1]).toContain('<h2');
      expect(await disk()).toBe(typed);
      await page.evaluate(()=>{
        Object.defineProperty(navigator.clipboard,'write',{configurable:true,value:()=>Promise.reject(new Error('denied'))});
      });
      try {
        await copy.click();
        await expect(page.getByText('클립보드에 쓰지 못했어요. 권한을 확인하고 다시 시도하세요.').last()).toBeVisible();
      } finally {
        await page.evaluate(()=>Reflect.deleteProperty(navigator.clipboard,'write'));
      }
    },{theme,async seed(vault){
      const appearance = join(vault,'.obsidian/appearance.json');
      const settings = JSON.parse(await readFile(appearance,'utf8'));
      await writeFile(appearance,JSON.stringify({...settings,cssTheme:'MI '+skin}));
      const file = join(vault,'MI/일지/2026/2026-12-15.md');
      const sample = await readFile(file,'utf8');
      const block = ['  | 측정 |','  | --- |','  | 0003 |','  ![[MI/첨부/w03-edge-compare.png]]'].join('\n');
      await writeFile(file,sample.replace('- [ ] 설비사 간',block+'\n- [ ] 설비사 간'));
    }});
  });
}
