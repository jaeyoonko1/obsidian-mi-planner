import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.mjs';
import { onRendererError, openInspectorDock, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
import { repo } from '../tools/vault-fixtures.mjs';
import { readZip, writeZip } from '../plugin/src/import/zip';

const screens = join(repo, 'qa/screens/021/product');
const product = 'MI/제품/DEMO-HBM12';
const stepFile = product + '/R12A.steps.tsv';
const sizes = [[1440, 900], [1280, 800], [1024, 768]] as const;
const shot = (page: Page, name: string) => page.screenshot({
  path: join(screens, name + '.png'), scale: 'css', animations: 'disabled',
});

test('Visual QA · Plan 시안과 Step 카드, 가져오기', async ({}, info) => {
  await withIsolatedVault('MI-Product-Reference', info, async vault => {
    await mkdir(vault, { recursive: true });
  }, async page => {
    const html = await readFile(join(repo, 'design/mi-obsidian-mockup.html'), 'utf8');
    await page.setViewportSize({width:1440, height:900});
    await page.evaluate(source => {
      const frame = document.createElement('iframe');
      frame.id = 'plan-reference';
      frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:none;z-index:2147483647';
      frame.srcdoc = source;
      document.body.append(frame);
    }, html);
    const mock = page.frameLocator('#plan-reference');
    await mock.locator('.tr[data-plan="DEMO-HBM12/R12A"]').click({timeout:5000});
    await mock.locator('.grr[data-step]').filter({hasText:'300010'}).first().click();
    await expect(mock.locator('.seg [data-plan]')).toHaveText(['R12A','R12B']);
    for (const theme of ['dark','light']) {
      await mock.locator('html').evaluate((el, value) => el.dataset.theme = value, theme);
      await shot(page, 'reference-' + theme);
    }
    await mock.locator('.vh [data-a=import]').click();
    await expect(mock.getByText('머리글 줄', {exact:true})).toBeVisible();
  });
});

const gridView = (p: Page) => p.locator('.mod-root .mi-plan:visible');
const card = (p: Page) => p.locator('.workspace-leaf-content[data-type=mi-inspector]:visible');
const modal = (p: Page) => p.locator('dialog.mi-product-dialog[open]');
const activeRow = '[data-step="S-28JT97"]';
const nav = (p: Page) => p.locator('[data-type=mi-nav]:visible');

async function openPlan(p: Page) {
  const group = nav(p).locator('[data-toggle]').filter({hasText:'DEMO-HBM12'});
  await expect(group).toBeVisible();
  if (await group.getAttribute('aria-expanded') === 'false') await group.click();
  await nav(p).getByText('R12A', {exact:true}).click();
  await expect(gridView(p).locator(activeRow)).toBeAttached();
}

async function session(info: TestInfo, id: string, exercise: (page: Page, root: string) => Promise<void>, me = '나', theme = 'dark') {
  let root = '';
  const errors: string[] = [];
  await withIsolatedVault('MI-Product-' + id, info, async vault => {
    root = vault;
    await cp(join(repo, 'sample-vault'), vault, {recursive:true, filter:path => !path.endsWith('workspace.json')});
    const config = join(vault, '.obsidian');
    await cp(join(repo, 'theme/MI Graphite'), join(config, 'themes/MI Graphite'), {recursive:true});
    await writeFile(join(config, 'appearance.json'), JSON.stringify({cssTheme:'MI Graphite',theme:theme === 'dark' ? 'obsidian' : 'moonstone'}));
    await copyBuiltPlugin(vault);
    await writeFile(join(config, 'plugins/mi-planner/data.json'), JSON.stringify({name:me,firstRunDone:true,density:'compact'}));
  }, async p => {
    p.setDefaultTimeout(6000);
    onRendererError(p, error => errors.push(error.stack || error.message));
    await p.setViewportSize({width:1440,height:900});
    expect(await p.evaluate(() => window.require('electron').ipcRenderer.sendSync('version'))).toBe('1.13.7');
    await p.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
    if (id === 'Card' || id === 'Keys') await p.clock.setFixedTime(new Date('2026-12-15T10:00:00+09:00'));
    await p.getByRole('button', {name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(p);
    try {
      await openInspectorDock(p);
      await openPlan(p);
      await exercise(p, root);
      expect(errors).toEqual([]);
    } catch (error) {
      console.error(errors, await modal(p).innerText({timeout:200}).catch(() => ''));
      await shot(p, 'failure-' + id);
      throw error;
    }
  });
}

test('A3 A7 · Plan 세그먼트 순서와 양방향 전환', async ({}, info) => {
  await session(info, 'Tabs', async p => {
    const view = gridView(p);
    const tabs = view.locator('.seg [data-plan]');
    await expect(tabs).toHaveText(['R12A', 'R12B']);
    await tabs.last().click();
    await expect(view.locator('.seg .on')).toHaveText('R12B');
    await expect(view.locator('[data-step="S-HTPRE9"] .c-ppid')).toHaveText('RVL_05');
    await tabs.first().click();
    await expect(view.locator(activeRow + ' .c-ppid')).toHaveText('RVL_04');
  });
});

for (const theme of ['dark','light']) test('Visual QA · A3 공정·Step 코드 3해상도 × 3밀도 · ' + theme, async ({}, info) => {
  await session(info, 'Visual-' + theme, async p => {
    const view = gridView(p);
    await view.locator(activeRow + ' .c-name').click();
    await expect(card(p).locator('.kv')).toContainText('RVL_04');
    await expect(p.locator('body')).toHaveClass(new RegExp('theme-' + theme));
    for (const density of ['compact','normal','cozy']) {
      await expect(p.locator('.mod-root .mi-root:visible').first()).toHaveAttribute('data-density', density);
      for (const [width, height] of sizes) {
        await p.setViewportSize({width,height});
        await view.locator('.gr').evaluate(el => el.scrollTo(0,0));
        await p.evaluate(async () => { await document.fonts.ready; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); });
        await shot(p, [theme,density,width].join('-'));
        const result = await view.evaluate(async el => {
          const grid = el.querySelector('.gr')!;
          const codes = new Set<string>();
          const cut: string[] = [];
          for (const top of [0, grid.scrollHeight]) {
            grid.scrollTo(0,top);
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            for (const code of grid.querySelectorAll<HTMLElement>('.mi-plan-code')) {
              const range = document.createRange();
              range.selectNodeContents(code);
              const text = range.getBoundingClientRect();
              const cell = code.parentElement!.getBoundingClientRect();
              const value = code.textContent!;
              codes.add(value);
              if (!/^\d{6}$/.test(value) || text.width <= 0 || text.left < cell.left || text.right > cell.right
                  || text.right > grid.getBoundingClientRect().right || getComputedStyle(code).textOverflow === 'ellipsis') {
                cut.push(value);
              }
            }
          }
          return { width:el.clientWidth, count:codes.size, cut,
            hidden:['.grh .c-tool','.mtx','.packmeta'].map(s => getComputedStyle(el.querySelector(s)!).display === 'none') };
        });
        console.log(theme,density,width,result);
        expect(result.count).toBe(22);
        expect(result.cut).toEqual([]);
        expect(result.hidden).toEqual(Array(3).fill(result.width <= 800));
      }
      await p.locator('.mi-status button[aria-label="밀도 바꾸기"]').click();
    }
  }, '나', theme);
});

test('S8 · 그리드 키·셀 저장·단계 1~6·되돌리기·접기·필터', async ({}, info) => {
  await session(info, 'Keys', async (p, root) => {
    const view = gridView(p);
    const row = view.locator(activeRow);
    const edit = view.locator('[data-edit]');
    const key = (s: string) => p.keyboard.press(s);
    const read = () => readFile(join(root, stepFile),'utf8');
    const before = await read();
    await expect(view.locator('.big')).toHaveText('47%');
    await expect(view.locator('.legend span')).toHaveCount(6);
    await expect(view.locator('.grh [role=columnheader]')).toHaveCount(9);
    await row.locator('.c-name').click();
    for (const [press, selector] of [
      ['ArrowDown','[data-step="S-KB6CQ6"] .c-name'], ['ArrowUp',activeRow+' .c-name'],
      ['ArrowLeft',activeRow+' .c-code'], ['ArrowRight',activeRow+' .c-name'],
      ['Tab',activeRow+' .c-meth'], ['Tab',activeRow+' .c-ppid'], ['Shift+Tab',activeRow+' .c-meth'],
      ['Shift+Tab',activeRow+' .c-name'],
    ]) {
      await key(press);
      await expect(view.locator(selector + '.act')).toBeVisible();
    }
    await key('Enter');
    await expect(edit).toHaveValue('2D INSP');
    await edit.fill('합성 변경');
    await edit.press('Enter');
    await expect(view.locator('[data-step="S-KB6CQ6"] .c-name.act')).toBeVisible();
    await expect.poll(read).toBe(before.replace('300010\t2D INSP','300010\t합성 변경'));
    await view.locator('.toast button').click();
    await expect.poll(read).toBe(before);
    await row.locator('.c-name').click();
    await key('F2');
    await edit.fill('검증');
    await edit.press('Tab');
    await expect(row.locator('.c-meth.act')).toBeVisible();
    await expect(row.locator('.c-name')).toHaveText('검증');
    await key('Control+z');
    await expect(row.locator('.c-name')).toHaveText('2D INSP');
    await row.locator('.c-ppid').dblclick();
    await expect(edit).toHaveValue('RVL_04');
    await edit.fill('취소');
    await edit.press('Escape');
    await expect(row.locator('.c-ppid')).toHaveText('RVL_04');
    await key('a');
    await expect(edit).toHaveValue('a');
    await edit.press('Escape');
    await key('Tab');
    for (let stage=1; stage<=6; stage++) {
      await key(String(stage));
      await expect(row.locator('[data-stage][aria-pressed=true]')).toHaveAttribute('data-stage',String(stage));
    }
    await expect.poll(read).toContain('RVL_04\t6\t나');
    await expect(card(p).locator('.kv')).toContainText('안정 (6/6)');
    await key('Control+z');
    await expect.poll(read).toContain('RVL_04\t5\t나');
    await row.locator('[data-stage="4"]').click();
    await expect.poll(read).toBe(before);
    const fold = view.locator('[data-g="G-300000"] button');
    await fold.click();
    await expect(row).toHaveCount(0);
    await key('Space');
    await expect(row).toBeVisible();
    for (const [filter,count] of [['warn',2],['mine',4],['iss',2],['all',15]] as const) {
      await view.locator('[data-f=' + filter + ']').click();
      await expect(view.locator('[data-step]')).toHaveCount(count);
    }
    const search = view.locator('#pq');
    for (const text of ['300010','2d insp','op-12','rvl_04','나']) {
      await search.fill(text);
      await expect(row).toBeVisible();
    }
    await search.fill('미등록 합성 Step');
    await expect(view.locator('.mi-plan-empty')).toContainText('조건에 맞는 Step이 없어요');
    await search.clear();
    await expect(row).toBeVisible();
  });
});

test('S9 · Step 카드 셋업·Lot·연결 이슈·노트·일지 한 번 클릭', async ({}, info) => {
  await session(info, 'Card', async (p, root) => {
    const view = gridView(p);
    const panel = card(p);
    await view.locator(activeRow + ' .c-name').click();
    await expect(panel.locator('.ititle')).toHaveText('300010 · 2D INSP');
    await expect(panel.locator('.mi-step-path')).toContainText('DEMO-HBM12 › R12A › 300000 TSV Reveal CMP');
    await expect(panel.locator('.stepper button')).toHaveCount(6);
    for (const value of ['광학 검사','OP · OP-12','RVL_04','나','12/17 · D-2','검증 (4/6)']) {
      await expect(panel.locator('.kv')).toContainText(value);
    }
    await expect(panel.locator('[data-action=issue]')).toHaveCount(4);
    await expect(panel.locator('[data-action=note]')).toHaveCount(1);
    await expect(panel.locator('[data-action=journal]')).toHaveCount(1);
    await expect(panel).toContainText('팩 v12');
    await shot(p,'step-card');
    await panel.locator('[data-action=stage][data-value="5"]').click();
    await expect.poll(() => readFile(join(root, stepFile),'utf8')).toContain('RVL_04\t5\t나');
    await expect(view.locator(activeRow+' [data-stage="5"]')).toHaveAttribute('aria-pressed','true');
    await panel.locator('[data-action=undo]').click();
    await expect(view.locator(activeRow+' [data-stage="4"]')).toHaveAttribute('aria-pressed','true');
    await panel.locator('[data-action=issue][data-value="T-0509"]').click();
    await expect(panel.locator('[data-input=title]')).toHaveValue('설비사 간 검출력 비교');
    await panel.locator('[data-action=back]').click();
    await panel.locator('[data-action=note]').click();
    await expect(p.locator('.mod-root .workspace-leaf-content[data-type=mi-note]:visible')).toContainText('외곽 검출');
    await panel.locator('[data-action=journal]').click();
    await expect(p.locator('.mod-root .jr-days:not(.mi-ghost) .jr-day.selected:visible .le')).toContainText('외곽 검출 재확인');
    await panel.locator('[data-action=table]').click();
    await expect(view.locator(activeRow + '.sel')).toBeVisible();
  });
});

const imported = [
  ['공정 흐름 합성'],
  ['확인용'],
  ['Device','공정 Plan','MODULE','STEP_ID','STEP_NAME','MI_TYPE','RECIPE'],
  ['DEMO-HBM12','R12A','TSV Reveal CMP','300010','2D INSP','광학 검사','RVL_06'],
  ['','','','300020','Pad Height','형상 계측','PHT_11'],
  ['','','','300040','합성 계측','형상 계측','SYN_01'],
  ['','','','300040','중복','형상 계측','SYN_02'],
  ['','','','','코드 누락','광학 검사','SYN_03'],
];

function workbook(rows = imported) {
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const names = ['R12B','R12A','숨김'];
  const sheet = (rows: string[][]) => '<worksheet><sheetData>' + rows.map((cells, r) =>
    '<row r="' + (r+1) + '">' + cells.map(value => value === '#REF!' ? '<c t="e"><v>#REF!</v></c>' :
      '<c t="inlineStr"><is><t>' + value + '</t></is></c>').join('') + '</row>').join('') + '</sheetData></worksheet>';
  const files = {
    'xl/workbook.xml':'<workbook xmlns:r="' + rel + '"><sheets>' + names.map((name,i) =>
      '<sheet r:id="id' + i + '" name="' + name + '"' + (i===2 ? ' state="hidden"' : '') + '/>').join('') + '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships>' + names.map((_,i) =>
      '<Relationship Id="id' + i + '" Type="' + rel + '/worksheet" Target="worksheets/sheet' + i + '.xml"/>').join('') + '</Relationships>',
    'xl/worksheets/sheet0.xml':sheet([['OPER','DESC','TYPE'],['300010','2D INSP','광학 검사']]),
    'xl/worksheets/sheet1.xml':sheet(rows),
    'xl/worksheets/sheet2.xml':sheet([['숨김']]),
  };
  return Buffer.from(writeZip(new Map(Object.entries(files).map(([name,text]) => [name,Buffer.from(text)]))));
}

async function snapshot(root: string) {
  const dir = join(root,product);
  const files = (await readdir(dir)).sort();
  return Object.fromEntries(await Promise.all([...files.map(name => product+'/'+name), 'MI/이슈/T-0509.md']
    .map(async path => [path,await readFile(join(root,path),'utf8')])));
}

async function paste(p: Page, rows: string[][], html: boolean) {
  await modal(p).evaluate((el,{rows,html}) => {
    const transfer = new DataTransfer();
    transfer.setData('text/plain', rows.map(row => row.join('\t')).join('\n'));
    if (html) transfer.setData('text/html','<table>' + rows.map(row => '<tr><td>' + row.join('</td><td>') + '</td></tr>').join('') + '</table>');
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
  }, {rows,html});
}

test('S10 · xlsx 시트·머리글·열 지정·5분류·보존·재가져오기·한 번 되돌리기', async ({},info) => {
  await session(info, 'Import', async (p,root) => {
    const view = gridView(p), dialog = modal(p);
    const before = await snapshot(root);
    const upload = async () => {
      await view.locator('[data-a=import]').click();
      await dialog.locator('input[type=file]').setInputFiles({name:'공정흐름_합성.xlsx',
        mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:workbook()});
      await expect(dialog.locator('[data-sheet]')).toHaveText(['R12B','R12A']);
      await expect(dialog.locator('[data-sheet].on')).toHaveText('R12A');
      await expect(dialog.locator('[data-header]')).toHaveValue('3');
    };
    await upload();
    await dialog.locator('[data-sheet="0"]').click();
    await expect(dialog.locator('[data-header]')).toHaveValue('1');
    await dialog.locator('[data-sheet="1"]').click();
    await expect(dialog.locator('[data-column=code]')).toHaveValue('3');
    await expect(dialog.locator('[data-column=ppid]')).toHaveValue('6');
    await dialog.locator('[data-column=ppid]').selectOption('');
    await expect(dialog.locator('[data-column=ppid]')).toHaveValue('');
    await dialog.locator('[data-column=ppid]').selectOption('6');
    await expect(dialog.locator('[data-category]')).toHaveText(['새로 1','바뀜 1','같음 1','파일에 없음 19','확인 필요 2']);
    await expect(dialog.locator('[data-placement]')).toHaveValue('');
    await dialog.locator('[data-category=review]').click();
    await expect(dialog.locator('tbody')).toContainText('같은 Step 코드');
    await expect(dialog.locator('tbody')).toContainText('Step 코드가 비어');
    await dialog.locator('[data-category=changed]').click();
    await expect(dialog.locator('tbody')).toContainText('RVL_04 → RVL_06');
    await expect(dialog).toHaveCSS('width','780px');
    await shot(p,'import-preview');
    expect(await snapshot(root)).toEqual(before);
    await dialog.locator('[data-apply]').click();
    await expect(dialog).toHaveCount(0);
    await expect(view.locator(activeRow+' .c-ppid')).toHaveText('RVL_06');
    const after = await snapshot(root);
    expect(after[stepFile]).toContain('S-28JT97\t300010\t2D INSP\tmi\t광학 검사\tOP\tOP-12\tRVL_06\t4\t나\t2026-12-17');
    expect(after[stepFile]).toMatch(/S-[A-Z0-9]{6}\t300040\t합성 계측/);
    expect(after[stepFile].match(/\t300040\t/g)).toHaveLength(1);
    // A blank group cell cannot inherit the preceding Step's process.
    expect(after[stepFile].indexOf('300040')).toBeLessThan(after[stepFile].indexOf('100000'));
    expect(after[product+'/R12A.md']).toContain('공정흐름_합성.xlsx');
    for (const path of [product+'/R12B.steps.tsv',product+'/R12B.md','MI/이슈/T-0509.md']) expect(after[path]).toBe(before[path]);
    await expect(view.locator('[data-step="S-M9S346"] .mi-plan-stale')).toHaveText('파일에 없음');
    await upload();
    await expect(dialog.locator('[data-category=same]')).toHaveText('같음 3');
    await expect(dialog.locator('[data-apply]')).toBeDisabled();
    await dialog.getByText('취소',{exact:true}).click();
    await view.locator('.gr').press('Control+z');
    await expect.poll(() => snapshot(root)).toEqual(before);
  });
});

test('S10 · 오류 셀은 쓰는 열이면 그 행만 확인으로, 안 쓰는 열이면 그대로 가져온다', async ({},info) => {
  await session(info, 'BrokenCell', async (p,root) => {
    const view = gridView(p), dialog = modal(p);
    const before = await snapshot(root);
    const buffer = workbook([
      ['STEP_ID','STEP_NAME','MI_TYPE','RECIPE','검사 위치'],
      ['300010','2D INSP','광학 검사','RVL_06','#REF!'],
      ['300020','Pad Height','형상 계측','#REF!','확인'],
    ]);
    await view.locator('[data-a=import]').click();
    await dialog.locator('input[type=file]').setInputFiles({name:'오류셀_합성.xlsx',
      mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
    await expect(dialog.locator('[data-category=changed]')).toHaveText('바뀜 1');
    await expect(dialog.locator('[data-category=review]')).toHaveText('확인 필요 1');
    await dialog.locator('[data-category=review]').click();
    await shot(p,'import-broken-cell');
    await dialog.locator('[data-apply]').click();
    await expect(view.locator(activeRow+' .c-ppid')).toHaveText('RVL_06');
    const after = await snapshot(root);
    const row = (files: Record<string,string>) => files[stepFile].split(/\r?\n/).find(line => line.includes('\t300020\t'))?.trimEnd();
    expect(row(after)).toBe(row(before));
    expect(after[stepFile]).not.toContain('#REF!');
  });
});

test('S10 · HTML·TSV 붙여넣기와 담당 보호·셋업 인식, 오류·취소', async ({},info) => {
  await session(info, 'Paste', async (p,root) => {
    const view = gridView(p), dialog = modal(p);
    const before = await snapshot(root);
    await view.locator('[data-a=import]').click();
    await paste(p, [['스텝','이름','방식','레시피'],['300010','2D INSP','광학 검사','RVL_08']], false);
    await expect(dialog.locator('tbody')).toContainText('RVL_04 → RVL_08');
    await dialog.locator('[data-header]').fill('99');
    await dialog.locator('[data-header]').press('Tab');
    await expect(dialog.locator('[role=alert]')).toContainText('행 번호');
    await expect(dialog.locator('[data-apply]')).toBeDisabled();
    await dialog.getByText('취소',{exact:true}).click();
    expect(await snapshot(root)).toEqual(before);
    await view.locator('[data-a=import]').click();
    await paste(p, [['STEP','DESC','검사/계측','RCP','담당','셋업'],['300010','2D INSP','광학 검사','RVL_07','새 담당','1']], true);
    await expect(dialog.locator('tbody')).toContainText('RVL_04 → RVL_07');
    await expect(dialog.locator('[data-column=owner]')).toHaveValue('');
    await expect(dialog.locator('[data-column=stage]')).toHaveValue('5');
    expect(await snapshot(root)).toEqual(before);
    await dialog.locator('[data-apply]').click();
    await expect(view.locator(activeRow+' .c-ppid')).toHaveText('RVL_07');
    const after = await snapshot(root);
    expect(after[stepFile]).toContain('RVL_07\t1\t나\t2026-12-17');
    expect(after['MI/이슈/T-0509.md']).toBe(before['MI/이슈/T-0509.md']);
    await p.locator('.mi-import-toast button').click();
    await expect.poll(() => snapshot(root)).toEqual(before);
  });
});

test('S11 · 담당자 ZIP 내보내기 → 별도 수신자 미리보기·보관·읽기 전용·개인 연결', async ({},info) => {
  const downloads = info.outputPath('downloads');
  await mkdir(downloads,{recursive:true});
  const name = 'MI-팩_DEMO-HBM12_v13.zip';
  const path = join(downloads,name);
  await session(info,'Sender',async (p,root) => {
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
    const view = gridView(p), dialog = modal(p);
    const before = await snapshot(root);
    await view.locator('[data-a=packout]').click();
    await expect(dialog.locator('[data-export]')).toBeEnabled();
    for (const value of ['v12 → v13',name,'R12A.md','R12B.md','R12A.steps.tsv','R12B.steps.tsv','_제품.md']) {
      await expect(dialog).toContainText(value);
    }
    expect(await snapshot(root)).toEqual(before);
    await shot(p,'pack-export');
    await dialog.locator('[data-export]').click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => readdir(downloads)).toContain(name);
    const entries = await readZip(await readFile(path));
    expect(entries.size).toBe(6);
    const manifest = JSON.parse(Buffer.from(entries.get('pack.json')!).toString());
    expect(manifest).toMatchObject({owner:'나',ver:13,format:'mi-pack'});
    const after = await snapshot(root);
    for (const file of manifest.files) expect(Buffer.from(entries.get(file.path)!).toString()).toBe(after[product+'/'+file.path]);
  });
  await session(info,'Receiver',async (p,root) => {
    const view = gridView(p), dialog = modal(p);
    const before = await snapshot(root);
    await expect(view.locator('.mi-plan-banner')).toContainText('읽기 전용');
    await expect(view.locator('[data-a=packout],[data-a=import]')).toHaveCount(0);
    await p.evaluate(() => {
      const commands = window.app!.commands;
      if (!('executeCommandById' in commands) || typeof commands.executeCommandById !== 'function') {
        throw new Error('Obsidian command dispatcher unavailable');
      }
      commands.executeCommandById('mi-planner:pack-out');
    });
    await expect(p.locator('.notice').filter({hasText:'담당자만 팩'})).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await view.locator('[data-a=packin]').click();
    const entries = await readZip(await readFile(path));
    const invalid = new Map(entries);
    invalid.set('R12A.md',Buffer.from('검증 실패'));
    await dialog.locator('input[type=file]').setInputFiles({name:'합성_손상.zip',mimeType:'application/zip',buffer:Buffer.from(writeZip(invalid))});
    await expect(dialog.locator('[role=alert]')).toContainText('해시');
    await expect(dialog.locator('[data-apply]')).toBeDisabled();
    await dialog.locator('input[type=file]').setInputFiles(path);
    await expect(dialog.locator('tbody tr')).toHaveCount(5);
    await expect(dialog.locator('tbody tr').filter({hasText:'내 쪽이 바뀜'})).toHaveCount(3);
    await expect(dialog.locator('tbody tr').filter({hasText:'같음'})).toHaveCount(2);
    await expect(dialog.locator('[data-apply]')).toBeDisabled();
    await dialog.locator('[data-confirm]').check();
    await shot(p,'pack-preview');
    expect(await snapshot(root)).toEqual(before);
    await dialog.locator('[data-apply]').click();
    await expect(dialog).toHaveCount(0);
    await expect(view.locator('.mi-plan-banner')).toContainText('v13');
    const after = await snapshot(root);
    const archive = join(root,'MI/.mi/archive');
    const backups = await readdir(archive,{recursive:true});
    for (const [file,bytes] of entries) {
      if (file === 'pack.json') continue;
      const target = product+'/'+file;
      expect(after[target]).toBe(Buffer.from(bytes).toString());
      if (before[target] !== after[target]) {
        const original = backups.find(key => key.replaceAll('\\','/').endsWith('/'+target+'.bak'));
        expect(original).toBeTruthy();
        expect(await readFile(join(archive,original!),'utf8')).toBe(before[target]);
      }
    }
    const row = view.locator(activeRow);
    await row.locator('.c-name').click();
    await p.keyboard.press('F2');
    await expect(p.locator('.notice').filter({hasText:'값 변경은 담당자'}).first()).toBeVisible();
    await expect(view.locator('[data-edit]')).toHaveCount(0);
    await row.locator('[data-stage="1"]').click();
    await p.keyboard.press('6');
    await expect(row.locator('[data-stage="4"]')).toHaveAttribute('aria-pressed','true');
    const panel = card(p);
    await expect(panel.locator('[data-action=stage]:disabled')).toHaveCount(6);
    await shot(p,'pack-readonly');
    await panel.locator('[data-action=add-issue]').click();
    await expect(panel.locator('[data-input=title]')).toHaveValue('300010 2D INSP');
    const issueFiles = await readdir(join(root,'MI/이슈'));
    const issues = await Promise.all(issueFiles.map(file => readFile(join(root,'MI/이슈',file),'utf8')));
    expect(issues.some(text => /title: .*300010 2D INSP/.test(text) && /step: .*S-28JT97/.test(text))).toBeTruthy();
    await panel.locator('[data-action=back]').click();
    await panel.locator('[data-action=create-note]').click();
    const note = p.locator('dialog:visible,.mi-dialog:visible').filter({has:p.locator('input[name=title]')}).last();
    await note.locator('input[name=title]').fill('연결 시험');
    await note.getByText('생성',{exact:true}).click();
    await expect(p.locator('.mod-root .workspace-leaf-content[data-type=mi-note]:visible')).toBeVisible();
    const notes = await readdir(join(root,'MI/노트'),{recursive:true});
    const linked = notes.find(file => file.endsWith('연결 시험.md'));
    expect(linked).toBeTruthy();
    expect(await readFile(join(root,'MI/노트',linked!),'utf8')).toMatch(/mi_step: .*S-28JT97/);
    expect(await snapshot(root)).toEqual(after);
  },'합성 수신자');
});

test('S8 · 10행 연속 셋업 입력을 500ms 동안 모아 한 번 기록', async ({},info) => {
  await session(info,'Batch',async (p,root) => {
    const grid = gridView(p).locator('.gr');
    const before = await readFile(join(root,stepFile),'utf8');
    const ids = before.split('\n').map(line => line.split('\t')).filter(row => row[3]==='mi' && row[8]!=='1')
      .slice(0,10).map(row => row[0]);
    expect(ids).toHaveLength(10);
    const expected = before.split('\n').map(line => {
      const cells = line.split('\t');
      if (ids.includes(cells[0])) cells[8]='1';
      return cells.join('\t');
    }).join('\n');
    await grid.evaluate((el,ids) => {
      for (const id of ids) {
        el.querySelector<HTMLElement>('[data-step="'+id+'"] .c-stage')!.click();
        el.dispatchEvent(new KeyboardEvent('keydown',{key:'1',bubbles:true,cancelable:true}));
      }
    }, ids);
    await expect.poll(() => readFile(join(root,stepFile),'utf8')).toBe(expected);
    const archive = join(root,'MI/.mi/archive');
    const copies = (await readdir(archive,{recursive:true})).filter(path => path.replaceAll('\\','/').endsWith('/'+stepFile+'.bak'));
    expect(copies).toHaveLength(1);
    expect(await readFile(join(archive,copies[0]),'utf8')).toBe(before);
  });
});
