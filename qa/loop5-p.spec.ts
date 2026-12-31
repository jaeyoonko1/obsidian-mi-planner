import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeZip } from '../plugin/src/import/zip';
import { desktop, main, nav } from './auroraHarness';
import { expect, journal, openJournal, test } from './harness';

const steps = 'MI/제품/DEMO-HBM12/R12A.steps.tsv';

test('P1 · scoped Plan undo survives navigation and reveals a filtered cell without losing the query', async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const open = () => nav(p).locator('[data-plan]').filter({hasText:'R12A'}).click();
    await open();
    const view = main(p).locator('.mi-plan');
    const cell = view.locator('.grr').filter({hasText:'200010'}).locator('.c-ppid');
    const file = join(vault,steps);
    const disk = () => readFile(file,'utf8');
    const before = await disk();
    await cell.dblclick();
    await p.keyboard.type('BAD');
    await p.keyboard.press('Enter');
    await expect.poll(disk).toContain('\tBAD\t');
    await p.keyboard.press('Control+z');
    await expect.poll(disk).toBe(before);
    await nav(p).locator('[data-nav=today]').click();
    await expect(journal(p)).toBeVisible();
    await open();
    const search = view.locator('#pq');
    await search.fill('VIA');
    await expect(cell).toHaveCount(0);
    await view.locator('.grr .c-ppid').first().click();
    await p.keyboard.press('Control+z');
    await expect(p.getByText(/여기서 되돌릴 변경이 없어요/).last()).toBeVisible();
    expect(await disk()).toBe(before);
    await p.keyboard.press('Control+Shift+z');
    await expect(cell).toHaveText('BAD');
    await expect(search).toHaveValue('VIA');
    await p.keyboard.press('Control+z');
    await expect(cell).toHaveText('EDGE_03');
    await expect(p.getByText(/200010 PPID BAD → EDGE_03/).last()).toBeVisible();
    await expect(search).toHaveValue('VIA');
    await p.keyboard.press('Control+y');
    await expect(cell).toHaveText('BAD');
    const outside = before.replace('\tEDGE_03\t','\tOUTSIDE\t');
    await writeFile(file,outside);
    await p.keyboard.press('Control+z');
    await expect(p.locator('.notice').filter({hasText:/변경을 되돌릴 수 없어 건너뛰었어요/}).last()).toBeVisible();
    expect(await disk()).toBe(outside);
  });
});

function workbook(product?: string) {
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const headers = product ? ['Step','PPID','Product','Plan','Lot'] : ['Step','PPID'];
  const text = (x:string) => '<c t="inlineStr"><is><t>'+x+'</t></is></c>';
  const number = (x:number) => '<c s="1"><v>'+x+'</v></c>';
  const cells = product ? number(14)+number(1234)+product+text('Alpha')+number(32) : number(200010)+number(1234);
  return { name:'시험.xlsx', mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:Buffer.from(writeZip(new Map([
      ['xl/workbook.xml',Buffer.from('<workbook xmlns:r="'+rel+'"><sheets><sheet r:id="a" name="R12A"/></sheets></workbook>')],
      ['xl/_rels/workbook.xml.rels',Buffer.from('<Relationships><Relationship Id="a" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')],
      ['xl/styles.xml',Buffer.from('<styleSheet><numFmts><numFmt numFmtId="165" formatCode="000000"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="165"/></cellXfs></styleSheet>')],
      ['xl/worksheets/sheet1.xml',Buffer.from('<worksheet><sheetData><row>'+headers.map(text).join('')+'</row><row>'+cells+'</row></sheetData></worksheet>')],
    ]))) };
}

test('P1 P2 P3 · Excel identifiers, actual destination and import history',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const open = () => nav(p).locator('[data-plan]').filter({hasText:'R12A'}).click();
    await open();
    const disk = () => readFile(join(vault,steps),'utf8');
    const before = await disk();
    const dialog = p.locator('dialog.mi-product-dialog[open]');
    const pick = async (product?:string) => {
      await main(p).locator('.mi-plan [data-a=import]').click();
      const chooser = p.waitForEvent('filechooser');
      await dialog.locator('[data-pick]').click();
      await (await chooser).setFiles(workbook(product));
      const row = dialog.locator('tbody tr').first();
      await expect(row).toContainText('1234 → 001234');
      return row;
    };
    const search = main(p).locator('#pq');
    await search.fill('VIA');
    const existing = await pick();
    await expect(existing).toContainText('DEMO-HBM12');
    await expect(existing).toContainText('R12A');
    await dialog.locator('[data-apply]').click();
    await expect.poll(disk).toContain('\t001234\t');
    await p.locator('.mi-import-toast button').click();
    await expect.poll(disk).toBe(before);
    await expect(main(p).locator('.grr').filter({hasText:'200010'}).locator('.c-ppid')).toHaveText('EDGE_03');
    await expect(search).toHaveValue('VIA');
    await nav(p).locator('[data-nav=today]').click();
    await expect(journal(p)).toBeVisible();
    await open();
    await main(p).locator('.grr .c-ppid').first().click();
    await p.keyboard.press('Control+z');
    await expect(p.getByText(/여기서 되돌릴 변경이 없어요/).last()).toBeVisible();
    expect(await disk()).toBe(before);
    await p.keyboard.press('Control+Shift+z');
    await expect.poll(disk).toContain('\t001234\t');
    await p.keyboard.press('Control+z');
    await expect.poll(disk).toBe(before);
    const row = await pick('<c s="1"><v>71</v></c>');
    for (const value of ['000014','000071','Alpha','000032']) await expect(row).toContainText(value);
    await expect(dialog).toContainText('기본 제품을 쓰지 않아요');
    await dialog.locator('[data-new-plan]').fill('Chosen');
    await expect(row).toContainText('Chosen');
    await dialog.locator('[data-apply]').click();
    const target = join(vault,'MI/제품/000071/Chosen.steps.tsv');
    await expect.poll(()=>readFile(target,'utf8').catch(error=>error.code)).toMatch(/\t000014\t.*\t001234\t.*\t000032\t/);
    expect(await disk()).toBe(before);
  });
});

test('P4 P5 · preserve journal records, count exclusions and choose existing reports by scope and time',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const issue = join(vault,'MI/이슈/T-0509.md');
    const task = join(vault,'MI/이슈/T-0511.md');
    await writeFile(issue,(await readFile(issue,'utf8')).replace('status:','assignee: "다른 담당"\nstatus:'));
    await writeFile(task,(await readFile(task,'utf8')).replace('2026-12-18','2026-12-23'));
    const gather = async (all:boolean) => {
      await openJournal(p,'week');
      const scope = journal(p).locator('[data-jr-scope]');
      if ((await scope.innerText()).trim() !== (all ? '모두' : '나와 미지정')) {
        await scope.click();
        await p.locator('.menu:visible').getByText(all ? '모두' : '나와 미지정',{exact:true}).click();
      }
      await journal(p).locator('[data-jr-report]').click();
    };
    const folder = join(vault,'MI/노트/주간 보고');
    const editor = main(p).locator('.mi-note .le:visible').first();
    const dialog = p.locator('dialog.mi-week-report[open]');
    await gather(false);
    await expect(editor).toBeFocused();
    const original = join(folder,(await readdir(folder)).find(name=>name.endsWith('.md'))!);
    const saved = await readFile(original,'utf8');
    expect(saved).not.toContain('[[T-0509]]');
    expect(saved).toMatch(/mi_report_excluded: [1-9]\d*/);
    expect(await readFile(join(vault,'MI/일지/2026/2026-12-15.md'),'utf8')).toContain('- [ ] 설비사 간 검출력 비교 [[T-0509]]');
    expect(saved.match(/T-0511/g)).toHaveLength(1);
    expect(saved).toMatch(/### 다음 주\n[^#]*T-0511/);
    await gather(true);
    await dialog.locator('[data-copy]').click();
    await expect(editor).toBeFocused();
    const id = await main(p).locator('.mi-note').getAttribute('data-note-id');
    await gather(true);
    const select = dialog.locator('select');
    await expect(select.locator('option')).toHaveCount(2);
    await expect(select.locator('option:checked')).toHaveText(/모두.*\d\d:\d\d/);
    await dialog.getByText('기존 보고 열기').click();
    await expect(main(p).locator('.mi-note')).toHaveAttribute('data-note-id',id!);
    await expect(editor).toBeFocused();
    await gather(false);
    await expect(select.locator('option:checked')).toHaveText(/나와 미지정/);
    await select.selectOption({index:1});
    await dialog.getByText('기존 보고 열기').click();
    await expect(main(p).locator('.mi-note')).toHaveAttribute('data-note-id',id!);
    expect(await readFile(original,'utf8')).toBe(saved);
  });
});
