import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { openZip } from '../plugin/src/office/ooxml/zip';
import { caretFixture } from '../plugin/test/office/caretFixture';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

test('PPT 단축키와 입력 중 서식', async ({}, info) => {
  await withIsolatedVault('MI-PptKeys', info, async vault => {
    await cp(join(repo,'sample-vault'),vault,{recursive:true});
    await copyBuiltPlugin(vault);
    await cp(join(repo,'plugin/test/fixtures/office/basic.pptx'),join(vault,'기존.pptx'));
    await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
  }, async p => {
    await p.setViewportSize({width:1440,height:900});
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(p.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(p);
    await p.evaluate(async () => {
      const app = window.app!;
      await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath('기존.pptx')!,{active:true});
    });
    const view = p.locator('.mod-root .pptx-view:visible');
    const box = view.locator('.pptx-canvas .pptx-slide [data-editable="1"]').first();
    const runs = () => box.evaluate(b=>[...b.querySelectorAll<HTMLElement>('[data-run]')].map(r=>r.textContent+':'+getComputedStyle(r).fontWeight));
    await expect(view.locator('.pptx-counter')).toHaveText('1 / 5');

    // Typed text is committed first, the selection stays, and typing goes on.
    await box.dblclick();
    await p.keyboard.press('Control+a');
    await p.keyboard.type('Second');
    await p.keyboard.press('Control+a');
    await p.keyboard.press('Control+b');
    await expect.poll(runs).toEqual(['Second:700']);
    await p.keyboard.press('End');
    await p.keyboard.type(' tail');
    for (let i=0;i<4;i++) await p.keyboard.press('Shift+ArrowLeft');
    await p.keyboard.press('Control+b');
    await expect.poll(runs).toEqual(['Second :700','tail:400']);
    await expect.poll(()=>p.evaluate(()=>getSelection()!.toString())).toBe('tail');
    await p.keyboard.type('END');
    await p.keyboard.press('Escape');
    await expect.poll(runs).toEqual(['Second :700','END:400']);
    await expect(p.locator('.notice').filter({hasText:'편집하지 못했어요'})).toHaveCount(0);

    // Obsidian used to swallow these before the deck saw them.
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+d');
    await expect(view.locator('.pptx-counter')).toHaveText('2 / 6');
    await p.keyboard.press('Control+f');
    await expect(p.locator('.modal:visible')).toContainText('찾기 및 바꾸기');
  });
});

const view = (page: Page) => page.locator('.mod-root .pptx-view:visible');
const canvas = (page: Page) => view(page).locator('.pptx-canvas .pptx-slide');
const title = (page: Page) => canvas(page).locator('[data-placeholder=title] .pptx-text');
const menu = (page: Page, label: string) => page.locator('.menu.mi-overlay:visible .menu-item').filter({hasText:label});
const selection = (page: Page) => page.evaluate(() => getSelection()?.toString());
const current = (page: Page) => page.evaluate(() => (window.app as any).workspace.activeLeaf.view.viewer.currentSlideNumber);
const part = (n: number) => 'ppt/slides/slide' + n + '.xml';
const xml = (page: Page, n = 1) => page.evaluate(path =>
  (window.app as any).workspace.activeLeaf.view.loaded.pkg.xml(path).documentElement.outerHTML, part(n));

function keys(label: string, run: (page: Page, root: string, bytes: Buffer) => Promise<void>, large = false) {
  test('WP-72 A · ' + label, async ({}, info) => {
    const basic = await readFile(join(repo, 'plugin/test/fixtures/office/basic.pptx'));
    const bytes = large ? Buffer.from(caretFixture(basic)) : basic;
    let root = '';
    await withIsolatedVault('MI-PptKeys', info, async vault => {
      root = vault;
      await cp(join(repo,'sample-vault'), vault, {recursive:true});
      await copyBuiltPlugin(vault);
      await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),
        JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
      for (const name of ['합성.pptx','기존.pptx']) await writeFile(join(vault,name),bytes);
    }, async page => {
      await page.setViewportSize({width:1440,height:900});
      await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
      await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
      await closeTrustSettings(page);
      await page.evaluate(async () => {
        const app = window.app!;
        await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath('합성.pptx')!,{active:true});
      });
      await expect(view(page).locator('.pptx-ribbon')).toBeVisible();
      await run(page,root,bytes);
    });
  });
}

keys('한글 자판과 조합, 장 이동 충돌, 찾기 대화상자와 새 장', async page => {
  const key = (k: string) => page.keyboard.press(k);
  const thumbs = view(page).locator('.pptx-thumb');
  await thumbs.nth(1).click();
  // Ctrl+Up/Down intentionally reorders slides while the rail has focus.
  await view(page).locator('.pptx-viewer').focus();
  for (const k of ['Control+ArrowDown','Control+ArrowUp','Control+j']) {
    await key(k);
    expect(await current(page)).toBe(2);
  }
  await view(page).locator('.pptx-viewer').evaluate(el => {
    for (const ime of [{keyCode:229},{isComposing:true}]) {
      el.dispatchEvent(new KeyboardEvent('keydown',{ctrlKey:true,code:'KeyM',key:'ㅡ',bubbles:true,cancelable:true,...ime}));
    }
  });
  await expect(thumbs).toHaveCount(5);
  await key('Control+h');
  const input = page.locator('.modal:visible input[type=text]').first();
  await expect(input).toBeVisible();
  await input.press('Control+m');
  await expect(thumbs).toHaveCount(5);
  await key('Escape');
  await thumbs.first().click();
  await title(page).locator('[data-run]').first().click();
  await page.keyboard.insertText('새 내용');
  await title(page).evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown',
    {ctrlKey:true,code:'KeyM',key:'ㅡ',bubbles:true,cancelable:true})));
  await expect(thumbs).toHaveCount(6);
  expect(await current(page)).toBe(2);
  await key('Control+z');
  await expect(thumbs).toHaveCount(5);
  expect(await xml(page)).toContain('새 내용');
  await thumbs.first().click();
  await key('Control+Shift+d');
  await expect(thumbs).toHaveCount(6);
  await expect(title(page)).toContainText('새 내용');
});

keys('502개 도형에서 선택 서식, 우클릭과 미니 도구', async page => {
  const run = title(page).locator('[data-run]').first();
  await run.click();
  const points = await run.evaluate(el => {
    const range = document.createRange();
    range.setStart(el.firstChild!, 6);
    range.setEnd(el.firstChild!, 11);
    const r = range.getBoundingClientRect();
    return {x:r.left + 1,y:r.top + r.height / 2,end:r.right - 1};
  });
  await page.mouse.move(points.x,points.y);
  await page.mouse.down();
  await page.mouse.move(points.end,points.y,{steps:6});
  await page.mouse.up();
  expect(await selection(page)).toBe('Bravo');
  const bar = view(page).locator('.pptx-context-toolbar:not(.is-hidden)');
  await expect(bar.getByLabel('글자색')).toBeVisible();
  const shots = join(repo,'qa/screens/WP-72');
  await mkdir(shots,{recursive:true});
  for (const theme of ['dark','light']) {
    await page.evaluate(theme => {
      document.body.classList.toggle('theme-dark',theme === 'dark');
      document.body.classList.toggle('theme-light',theme === 'light');
    },theme);
    await page.screenshot({path:join(shots,'obsidian-keys-'+theme+'.png')});
  }
  const before = await xml(page);
  const ms = await bar.getByLabel('밑줄').evaluate(el => {
    const start = performance.now();
    el.click();
    return performance.now() - start;
  });
  expect(ms).toBeLessThanOrEqual(100);
  expect(await selection(page)).toBe('Bravo');
  expect(await xml(page)).toMatch(/u="sng"[^>]*>[\s\S]*?<a:t>Bravo<\/a:t>/);
  await page.mouse.click((points.x+points.end)/2,points.y,{button:'right'});
  await expect(menu(page,'기울임꼴').locator('kbd')).toHaveText('Ctrl+I');
  await menu(page,'기울임꼴').click();
  expect(await selection(page)).toBe('Bravo');
  await page.keyboard.press('Control+Shift+Equal');
  expect(await xml(page)).toContain('baseline="30000"');
  await page.keyboard.press('Escape');
  for (let i=0;i<3;i++) await page.keyboard.press('Control+z');
  expect(await xml(page)).toBe(before);
}, true);

keys('셀 입력 중 행 삽입, 여러 셀 병합, 숨기기와 한 번 되돌리기', async page => {
  const thumbs = view(page).locator('.pptx-thumb');
  await thumbs.nth(3).click();
  const cell = (i: number) => canvas(page).locator('[data-cell-row="0"][data-cell-col="'+i+'"]');
  const before = await xml(page,4);
  await cell(1).click();
  await cell(1).click({button:'right'});
  await menu(page,'아래에 행 삽입').click();
  expect(await xml(page,4)).not.toBe(before);
  await page.keyboard.press('Control+z');
  expect(await xml(page,4)).toBe(before);
  await cell(0).click();
  await cell(2).click({modifiers:['Shift']});
  await cell(1).click({button:'right'});
  await expect(canvas(page).locator('.pptx-cell-selected')).toHaveCount(3);
  await menu(page,'셀 병합').click();
  await expect(cell(1)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  expect(await xml(page,4)).toBe(before);
  await thumbs.first().click({button:'right'});
  await menu(page,'슬라이드 숨기기').click();
  expect(await xml(page)).toContain('show="0"');
  await thumbs.first().click({button:'right'});
  await menu(page,'슬라이드 보이기').click();
  await expect(thumbs.first().locator('.pptx-thumb-hidden')).toHaveCount(0);
});

keys('다른 이름으로 저장은 원본과 기존 파일을 유지하고 새 파일에서 이어 간다', async (page,root,bytes) => {
  const saveAs = async (name: string) => {
    await view(page).locator('.pptx-viewer').focus();
    await page.keyboard.press('Control+Shift+s');
    const input = page.locator('.modal:visible input').first();
    await input.fill(name);
    await input.press('Enter');
  };
  await title(page).locator('[data-run]').first().click();
  await page.keyboard.insertText('분기');
  await page.keyboard.press('Escape');
  await saveAs('기존');
  await expect(page.locator('.notice').filter({hasText:'같은 이름'}).last()).toBeVisible();
  expect(await readFile(join(root,'기존.pptx'))).toEqual(bytes);
  await saveAs('새 보고서');
  await expect.poll(() => page.evaluate(() => window.app!.workspace.getActiveFile()?.name)).toBe('새 보고서.pptx');
  await expect(title(page)).toContainText('분기');
  await title(page).locator('[data-run]').first().click();
  await page.keyboard.insertText('후속');
  await page.keyboard.press('Control+s');
  await expect.poll(async () => new TextDecoder().decode(openZip(await readFile(join(root,'새 보고서.pptx'))).read(part(1))!)).toContain('후속');
  expect(await readFile(join(root,'합성.pptx'))).toEqual(bytes);
  expect(openZip(await readFile(join(root,'새 보고서.pptx'))).read(part(4))).toEqual(openZip(bytes).read(part(4)));
});

keys('시스템 클립보드 · 서식 복사와 반복 적용은 일반 복사 내용을 보존한다', async page => {
  const key = (k: string) => page.keyboard.press(k);
  await title(page).locator('[data-run]').first().click();
  await key('Control+Home'); await key('Shift+ArrowRight'); await key('Control+u');
  await page.evaluate(() => navigator.clipboard.writeText('합성 클립보드'));
  await key('Control+Shift+c');
  await key('Control+End');
  const before = await xml(page);
  await key('Control+Shift+v');
  expect(await xml(page)).toBe(before);
  for (let i=0;i<2;i++) {
    await key('Shift+ArrowLeft');
    await key('Control+Shift+v');
    await key('ArrowLeft');
    await key('ArrowLeft');
  }
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('합성 클립보드');
  expect((await xml(page)).match(/u="sng"/g)?.length).toBeGreaterThanOrEqual(3);
});
