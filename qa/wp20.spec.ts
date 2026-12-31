import type { Grid } from '../plugin/src/editor/excel/bridge';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const path = 'MI/노트/MI 공정업무/설비사 평가/TSV Reveal 설비사 간 검출력 비교.md';
const screens = join(repo, 'qa/screens/WP-20');
const fence = (kind: string, data: unknown) => ['```mi-excel-' + kind, JSON.stringify(data), '```'].join('\n');
const cell = (v: string | number) => ({displayText: String(v), value: {type: typeof v === 'number' ? 'number' : 'text', raw: String(v)}});
const table = {version: 1, id: 'sample', columns: ['x','a','b'],
  rows: [['영역','계열 A','계열 B'], [1,212,219], [2,184,197], [3,96,132]].map((row,i) =>
    ({id: 'r' + i, cells: row.map(cell)}))};
const chart = {version: 1, id: 'c', kind: 'bar', source: {tableId:'sample', headerRowId:'r0',
  rowIds:['r1','r2','r3'], xColumnId:'x', yColumnIds:['a','b'], xAxis:'category'}};
const body = ['## 측정값 비교', fence('table', table), fence('chart', chart), '끝'].join('\n');
async function desktop(info: TestInfo, source: string, exercise: (p: Page, file: string) => Promise<void>, theme = 'dark') {
  let file = '';
  await withIsolatedVault('WP20', info, async vault => {
    file = join(vault, path);
    await cp(join(repo, 'sample-vault'), vault, {recursive:true});
    const original = await readFile(file, 'utf8');
    await writeFile(file, original.slice(0,original.indexOf('## 배경')) + source + '\n');
    const config = join(vault,'.obsidian');
    await cp(join(repo,'theme/MI Graphite'),join(config,'themes/MI Graphite'),{recursive:true});
    await writeFile(join(config,'appearance.json'), JSON.stringify({cssTheme:'MI Graphite',theme:theme === 'dark' ? 'obsidian' : 'moonstone'}));
    await copyBuiltPlugin(vault);
    await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({name:'나',firstRunDone:true,density:'normal'}));
  },async p => {
    p.setDefaultTimeout(6000);
    const errors: string[] = [];
    onRendererError(p, e => {errors.push(e.message); console.log(e.stack);});
    await p.setViewportSize({width:1440,height:900});
    await p.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'));
    await p.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    const today = p.locator('[data-type=mi-nav]:visible [data-nav=today]');
    await expect(today).toBeAttached({ timeout: 20_000 });
    await closeTrustSettings(p);
    await p.locator('[data-type=mi-nav]:visible').getByText('TSV Reveal 설비사 간 검출력 비교',{exact:true}).first().click();
    try {
      await expect(p.locator('.mi-note .note-excel-grid').first()).toBeVisible();
      await exercise(p,file);
      expect(errors).toEqual([]);
    } catch (error) {
      await p.screenshot({path:info.outputPath('failure.png')});
      throw error;
    }
  });
}
test('Excel grid, transfer, history and chart editing', async ({}, info) => {
  await desktop(info,body,async (p,file) => {
    const grid = p.locator('.mi-note [data-excel-id=sample]');
    const at = (row:number,col:number) => grid.locator('tr').nth(row).locator('td').nth(col);
    const key = (key:string) => p.keyboard.press(key);
    const stored = () => readFile(file,'utf8');
    const menu = p.locator('.excel-menu:visible');
    const field = grid.locator('.note-excel-field');
    const bars = p.locator('.mi-excel svg rect');
    await expect(bars).toHaveCount(6);
    await at(1,1).click();
    await key('Shift+ArrowRight');
    await expect(grid.locator('[aria-selected=true]')).toHaveCount(2);
    await key('Escape');
    await key('Enter');
    await expect(at(2,2)).toBeFocused();
    await key('Shift+Tab');
    await expect(at(2,1)).toBeFocused();
    await key('F2');
    await field.fill('변경');
    await field.dispatchEvent('keydown',{key:'Enter',isComposing:true});
    await expect(field).toBeFocused();
    await key('Enter');
    await expect(at(2,1)).toHaveText('변경');
    await expect(bars).toHaveCount(5);
    await key('Control+z');
    await expect(at(2,1)).toHaveText('184');
    await expect(bars).toHaveCount(6);
    await key('Control+Shift+z');
    await expect(at(2,1)).toHaveText('변경');
    await key('Control+z');
    await at(1,1).dragTo(at(2,2));
    await expect(grid.locator('[aria-selected=true]')).toHaveCount(4);
    await key('Control+d');
    await expect(at(2,1)).toHaveText('212');
    await key('Control+z');
    await key('Control+r');
    await expect(at(1,2)).toHaveText('212');
    await key('Control+z');
    const transfer = await grid.evaluate(el => {
      const data = new DataTransfer();
      const send = (type:string) => el.querySelector('[tabindex="0"]')!.dispatchEvent(new ClipboardEvent(type,{clipboardData:data,bubbles:true,cancelable:true}));
      send('copy');
      const copied = data.getData('application/x-mi-excel-range');
      send('cut');
      return {copied, text:data.getData('text/plain')};
    });
    expect(transfer.text).toContain('212\t219');
    expect(JSON.parse(transfer.copied).cells).toHaveLength(2);
    await expect(at(1,1)).toHaveText('');
    await at(1,1).click();
    const paste = async (type:string,value:string) => grid.evaluate((el,[type,value]) => {
      const data = new DataTransfer();
      data.setData(type,value);
      el.querySelector('[tabindex="0"]')!.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    },[type,value]);
    await paste('application/x-mi-excel-range',transfer.copied);
    await expect(at(1,1)).toHaveText('212');
    const html = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><table><tr><td style="font-weight:bold" x:num="0.25">25%</td><td x:str>001</td></tr></table></html>';
    await paste('text/html',html);
    await expect(at(1,1)).toHaveText('25%');
    await expect(at(1,1)).toHaveCSS('font-weight','700');
    await p.locator('.mi-note .excel-chip:visible').getByText('값만').click();
    await expect(at(1,1)).not.toHaveCSS('font-weight','700');
    await p.locator('.mi-note .excel-chip:visible').getByText('되돌리기').click();
    await expect(at(1,1)).toHaveText('212');
    await paste('text/plain','A\tB');
    await expect(at(1,2)).toHaveText('B');
    await key('Control+z');
    await at(1,1).click();
    await key('Alt+Shift+ArrowDown');
    await expect(grid.locator('tr')).toHaveCount(5);
    await key('Alt+Shift+Delete');
    await expect(grid.locator('tr')).toHaveCount(4);
    await key('Alt+Shift+ArrowRight');
    await expect(grid.locator('col')).toHaveCount(4);
    await key('Alt+Shift+Backspace');
    await expect(grid.locator('col')).toHaveCount(3);
    await at(1,1).click({button:'right'});
    await menu.getByText('오름차순').click();
    await expect(at(1,1)).toHaveText('96');
    await key('Shift+F10');
    await menu.getByText('내림차순').click();
    await expect(at(1,1)).toHaveText('212');
    await key('Shift+F10');
    await menu.getByText('열 너비 자동 맞춤').click();
    await expect(grid.locator('table')).toHaveAttribute('data-excel-fixed','');
    const handle = at(1,1).locator('.note-excel-resize');
    const box = (await handle.boundingBox())!;
    const width = (await at(1,1).boundingBox())!.width;
    await p.mouse.move(box.x+2,box.y+4);
    await p.mouse.down();
    await p.mouse.move(box.x+62,box.y+4,{steps:5});
    await expect(grid.locator('.note-excel-resize-guide')).toBeVisible();
    await p.mouse.up();
    await expect.poll(async () => (await at(1,1).boundingBox())!.width).toBeGreaterThan(width+40);
    await expect.poll(stored).toContain('columnWidths');
    await p.locator('[data-chart-edit]').press('Enter');
    const dialog = p.locator('.excel-dialog:visible');
    await dialog.locator('[name=kind]').selectOption('scatter');
    await dialog.locator('[name=y]').selectOption('a');
    await dialog.getByText('적용').click();
    await expect(p.locator('svg[aria-label="산점도 차트"] circle')).toHaveCount(3);
    await expect.poll(stored).toContain('"scatter"');
    await at(1,1).click();
    await key('Alt+Shift+Delete');
    await expect(p.locator('.mi-excel').filter({hasText:'참조한 행이나 열'})).toBeVisible();
    await key('Control+z');
    await expect(p.locator('svg[aria-label="산점도 차트"] circle')).toHaveCount(3);
    await p.locator('.mi-note [data-xl=chart]').press('Enter');
    await dialog.locator('[name=kind]').selectOption('line');
    await dialog.getByText('적용').click();
    await expect(p.locator('svg[aria-label="선 차트"] circle')).toHaveCount(6);
    await expect.poll(stored).toContain('"line"');
    await p.locator('.mi-note .le-t').last().click();
    await p.locator('.mi-note .le').evaluate((el,html) => {
      const data = new DataTransfer(); data.setData('text/html',html);
      el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    }, html);
    await expect(p.locator('.mi-note .note-excel-grid')).toHaveCount(2);
    await expect.poll(stored).toContain('"0.25"');
    await p.locator('.mi-note .excel-chip:visible').getByText('서식 없이').click();
    await expect(p.locator('.mi-note .note-table-grid')).toHaveCount(1);
    await p.locator('.mi-note .excel-chip:visible').getByText('서식 유지').click();
    await expect(p.locator('.mi-note .note-excel-grid')).toHaveCount(2);
    await p.locator('.mi-note .excel-chip:visible').getByText('되돌리기').click();
    await expect(p.locator('.mi-note .note-excel-grid')).toHaveCount(1);
    await p.locator('.mi-note .le-t').last().click();
    await p.locator('.mi-note .mi-ribbon button[data-rp=insert]').click();
    await p.locator('.mi-note .mi-ribbon [data-cmd=table]:visible').click();
    await expect(p.locator('.mi-note .note-excel-grid')).toHaveCount(2);
    await p.locator('.mi-note .le-t').last().click({button:'right'});
    await p.locator('.menu:visible').getByText('표 삽입',{exact:true}).click();
    const plain = p.locator('.mi-note .note-table-grid');
    await plain.locator('tbody textarea').first().dblclick();
    await plain.locator('tbody textarea').first().fill('검증');
    await key('Tab');
    await expect.poll(stored).toContain('검증');
    await key('Control+z');
    await expect(plain.locator('tbody textarea').first()).toHaveValue('');
    await key('Control+Shift+z');
    await expect(plain.locator('tbody textarea').first()).toHaveValue('검증');
  });
});

test('1000 × 20 cell edit p95', async ({},info) => {
  const big = {version:1,id:'big',columns:Array.from({length:20},(_,i)=>'c'+i),
    rows:Array.from({length:1000},(_,i)=>({id:'r'+i,cells:Array.from({length:20},(_,j)=>cell(i*20+j))}))};
  await desktop(info, fence('table',big), async (p,file) => {
    const grid = p.locator('[data-excel-id=big] table');
    await expect(grid.locator('td')).toHaveCount(20000);
    const {samples,typing} = await grid.evaluate(async (element: HTMLTableElement) => {
      const times: number[] = [], typing: number[] = [];
      for (let i=0;i<30;i++) {
        const td = element.rows[1+i%8].cells[i%5];
        td.focus();
        // Let Obsidian and LineEditor push the focused view and cell keymap scopes.
        await new Promise(requestAnimationFrame);
        td.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true,cancelable:true}));
        const field = td.querySelector('textarea')!;
        if (!field) throw new Error("F2 failed on sample " + i + " focus " + document.activeElement?.className);
        field.value = 'updated-'+i;
        const typed = performance.now();
        field.dispatchEvent(new InputEvent('input',{bubbles:true}));
        typing.push(performance.now()-typed);
        await new Promise(requestAnimationFrame);
        const start = performance.now();
        field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
        if (td.innerText !== 'updated-'+i || !td.getBoundingClientRect().height) throw new Error('Edit not visible');
        times.push(performance.now()-start);
      }
      return {samples:times,typing};
    });
    const last = (list:number[]) => list.slice().sort((a,b)=>a-b)[Math.ceil(list.length*.95)-1];
    const p95 = last(samples), typingP95 = last(typing);
    console.log({samples,p95,typingP95});
    // A letter typed in a cell of a large table must not wait for the whole table.
    expect(typingP95).toBeLessThanOrEqual(50);
    await info.attach('edit-ms',{body:JSON.stringify({samples,p95}),contentType:'application/json'});
    expect(p95).toBeLessThanOrEqual(50);
    await expect.poll(() => readFile(file,'utf8')).toContain('updated-29');
  });
});

for (const theme of ['dark','light']) test('Visual QA '+theme, async ({},info) => {
  await desktop(info, body, async p => {
    await mkdir(screens,{recursive:true});
    await expect(p.locator('body')).toHaveClass(new RegExp('theme-'+theme));
    await expect(p.locator('.mi-excel svg rect')).toHaveCount(6);
    await p.locator('[data-excel-row=r1][data-excel-column=a]').click();
    for (const density of ['normal','compact','cozy']) {
      await p.locator('.mi-note').evaluate((node,d) => node.closest<HTMLElement>('.mi-root')!.dataset.density=d,density);
      await p.screenshot({path:join(screens,theme+'-'+density+'.png'),scale:'css'});
    }
  },theme);
});
test('Two columns, preserved IDs, legacy and guarded sources', async ({},info) => {
  const opaque = fence('table',{...table,id:'duplicate',version:2});
  const other = fence('table',{...table,id:'duplicate'});
  const legacy = fence('table',{version:1,id:'legacy',columns:['one','two'],rows:[
    {id:'r',cells:[{displayText:'병합',colSpan:2},null]},
    {id:'s',cells:[{displayText:'값'},null]},
  ]});
  const source = [fence('table',table),other,legacy,'<!-- column -->',fence('chart',chart),opaque,'끝'].join('\n');
  await desktop(info,source,async (p,file) => {
    const note = p.locator('.mi-note');
    const slot = note.locator('[data-excel-id=legacy]');
    await expect(note.locator('.col-cell')).toHaveCount(2);
    await expect(note.locator('.mi-excel').filter({hasText:'같은 ID'})).toHaveCount(2);
    await expect(note.locator('[data-excel-id=duplicate]')).toHaveCount(0);
    await expect(note.locator('svg[aria-label="막대 차트"] rect')).toHaveCount(6);
    await note.locator('[data-excel-row=r1][data-excel-column=b]').click();
    await note.locator('[data-excel-row=r1][data-excel-column=b]').dblclick();
    await note.locator('.note-excel-field').fill('취소');
    await p.keyboard.press('Escape');
    await expect(note.locator('[data-excel-row=r1][data-excel-column=b]')).toHaveText('219');
    await p.keyboard.press('Delete');
    await expect(note.locator('svg[aria-label="막대 차트"] rect')).toHaveCount(5);
    await p.keyboard.press('Control+z');
    await expect(note.locator('svg[aria-label="막대 차트"] rect')).toHaveCount(6);
    await expect(slot.locator('tr').first().locator('td')).toHaveCount(1);
    await slot.locator('td').first().click();
    await p.keyboard.press('F2');
    await p.keyboard.press('Alt+Enter');
    await p.keyboard.insertText('새 줄');
    await p.keyboard.press('Tab');
    await expect(slot.locator('td').first()).toContainText('새 줄');
    await expect(slot.locator('td').nth(1)).toBeFocused();
    const saved = () => readFile(file, 'utf8');
    await expect.poll(saved).toContain('새 줄');
    const md = await saved();
    expect(md).toContain(other);
    expect(md).toContain(opaque);
    expect(md).toContain(fence('chart',chart));
    expect(md).toContain('<!-- column -->');
    await slot.locator('td').nth(1).click();
    await p.keyboard.press('Alt+Shift+Backspace');
    await expect(slot.locator('col')).toHaveCount(2);
    await expect(note.locator('.col-cell')).toHaveCount(2);
  });
});

test('WP25-3 Markdown 표에서 찾기 취소 후 셀과 범위 유지', async ({},info) => {
  const plain = '| 구분 | 값 |\n| --- | --- |\n| 둘 | 2 |\n| 하나 | 1 |';
  await desktop(info,body+'\n'+plain,async p => {
    const block = p.locator('.mi-note .note-table');
    const field = block.locator('textarea').nth(2);
    for (const [shortcut, count] of [['Control+Alt+Space',3],['Control+Shift+Space',3],['Control+a',6],['Shift+Space',2]] as const) {
      await field.click();
      await p.keyboard.press(shortcut);
      await expect(block.locator('[data-selected]')).toHaveCount(count);
      const before = await block.evaluate(el => (el as Grid)._selection!());
      for (const key of ['Control+k','Control+Space']) {
        await p.keyboard.press(key);
        await expect(p.locator('.mi-palette-panel:not(.mi-ghost) .pal input')).toBeFocused();
        await p.keyboard.press('Escape');
        await expect(field).toBeFocused();
        await expect.poll(()=>block.evaluate(el => (el as Grid)._selection!()),{message:shortcut}).toEqual(before);
      }
    }
  });
});

test('Markdown table commands, deletion and document history', async ({},info) => {
  const plain = '| 구분 | 값 |\n| --- | --- |\n| **둘** | 2 |\n| 하나 | 1 |';
  await desktop(info,body+'\n'+plain+'\n이후',async (p,file) => {
    const note = p.locator('.mi-note');
    const block = note.locator('.note-table');
    const fields = block.locator('textarea');
    const key = (name:string) => p.keyboard.press(name);
    await expect(block.locator('.note-table-view b')).toHaveText('둘');
    await block.getByRole('button',{name:'표 단축키 보기'}).click();
    await expect(block.locator('dl')).toContainText('Ctrl+D');
    await block.getByRole('button',{name:'표 단축키 보기'}).click();
    await block.locator('[data-sort="1"]').click();
    await expect(fields.nth(3)).toHaveValue('1');
    await block.locator('[data-sort="1"]').click();
    await expect(fields.nth(3)).toHaveValue('2');
    await block.locator('[data-sort="1"]').click();
    await expect(block.locator('[aria-sort]')).toHaveCount(0);
    await fields.nth(2).click();
    await key('Control+a');
    await expect(block.locator('[data-selected]')).toHaveCount(6);
    await key('ArrowDown');
    await key('Alt+Shift+ArrowRight');
    await expect(block.locator('col')).toHaveCount(3);
    await key('Alt+Shift+Backspace');
    await expect(block.locator('col')).toHaveCount(2);
    await fields.last().click();
    await key('Tab');
    await expect(block.locator('tbody tr')).toHaveCount(3);
    await key('Control+z');
    await expect(block.locator('tbody tr')).toHaveCount(2);
    await fields.nth(2).click();
    await key('Alt+Shift+h');
    await expect(block.locator('thead textarea').first()).toHaveValue('');
    await key('Alt+Shift+h');
    await expect(block.locator('thead textarea').first()).toHaveValue('구분');
    await fields.nth(2).click();
    await key('Shift+ArrowDown');
    await key('Control+d');
    await expect(fields.nth(4)).toHaveValue('**둘**');
    await key('Control+z');
    await fields.nth(2).click();
    await key('Escape');
    await key('Delete');
    await block.locator('.note-table-confirm').getByText('취소').click();
    await expect(block).toBeVisible();
    await block.getByRole('button',{name:'표 삭제'}).click();
    await block.locator('.note-table-confirm button.danger').click();
    await expect(block).toHaveCount(0);
    await expect.poll(() => readFile(file,'utf8')).not.toContain('**둘**');
    await note.locator('.le-t').last().click();
    await key('Control+z');
    await expect(block).toHaveCount(1);
    await note.locator('.le-t').last().click();
    await key('Control+Shift+z');
    await expect(block).toHaveCount(0);
  });
});
