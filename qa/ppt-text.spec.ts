import { cp, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { openZip } from '../plugin/src/office/ooxml/zip';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const basic = readFileSync(join(repo, 'plugin/test/fixtures/office/basic.pptx'));
const name = '합성.pptx';
const part = (n: number) => 'ppt/slides/slide' + n + '.xml';
const view = (page: Page) => page.locator('.mod-root .pptx-view:visible');
const slide = (page: Page) => view(page).locator('.pptx-canvas .pptx-slide');
const active = (page: Page) => slide(page).locator('[contenteditable=true]');
const home = (page: Page) => view(page).locator('.pptx-ribbon-tab').filter({hasText:'홈'}).click();
const button = (page: Page, label: string) => view(page).locator('.pptx-ribbon').getByRole('button',{name:label,exact:true});

function textCase(label: string, run: (page: Page, root: string) => Promise<void>) {
  test('WP-72 B · ' + label, async ({}, info) => {
    let root = '';
    await withIsolatedVault('MI-PptText', info, async vault => {
      root = vault;
      await cp(join(repo,'sample-vault'),vault,{recursive:true});
      await copyBuiltPlugin(vault);
      await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),
        JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
      await writeFile(join(vault,name),basic);
    }, async page => {
      await page.setViewportSize({width:1440,height:900});
      await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
      await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
      await closeTrustSettings(page);
      await page.evaluate(async name => {
        const app = window.app!;
        await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(name)!, {active:true});
      }, name);
      await expect(view(page).locator('.pptx-ribbon')).toBeVisible();
      await run(page, root);
    });
  });
}

async function saved(root: string, n: number) {
  const zip = openZip(await readFile(join(root,name)));
  const other = part(n === 1 ? 4 : 1);
  expect(zip.read(other)).toEqual(openZip(basic).read(other));
  return new TextDecoder().decode(zip.read(part(n))!);
}

textCase('G-21·22·23 · 셀 안의 서식과 한글 입력',async (page,root)=>{
  await view(page).locator('.pptx-thumb').nth(3).click();
  const cell = slide(page).locator('[data-cell-row="0"][data-cell-col="2"]');
  await cell.locator('[data-run]').first().click();
  await page.keyboard.press('Control+End');
  await home(page);
  await expect(button(page,'굵게 (Ctrl+B)')).toHaveClass(/is-active/);
  await page.keyboard.press('Control+b');
  await expect(button(page,'굵게 (Ctrl+B)')).not.toHaveClass(/is-active/);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition',{text:'한',selectionStart:1,selectionEnd:1});
  await active(page).evaluate(box=>{
    for (const key of ['Tab','Enter','Backspace','ArrowUp','ArrowDown']) {
      box.dispatchEvent(new KeyboardEvent('keydown',{key,isComposing:true,keyCode:229,bubbles:true}));
    }
  });
  await expect(cell.locator('[contenteditable=true]')).toHaveCount(1);
  await cdp.send('Input.insertText',{text:'한'});
  await cdp.detach();
  await page.keyboard.press('Control+s');
  await expect(async ()=>{
    const cells = (s:string) => s.match(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g)!;
    const before = cells(new TextDecoder().decode(openZip(basic).read(part(4))!));
    const after = cells(await saved(root,4));
    expect(after[2]).toMatch(/b="0"[^>]*\/><a:t>한<\/a:t>/);
    expect(after.filter((_,i)=>i!==2)).toEqual(before.filter((_,i)=>i!==2));
  }).toPass({timeout:5000});
});

textCase('G-37 · 병합 셀과 마지막 행',async page=>{
  await view(page).locator('.pptx-thumb').nth(3).click();
  const cells = slide(page).locator('td[data-cell-row]');
  const merged = slide(page).locator('td[rowspan="2"]').first();
  const i = await merged.evaluate(td=>Array.from(td.closest('table')!.querySelectorAll('td')).indexOf(td));
  await merged.click();
  await page.keyboard.press('Tab');
  await expect(cells.nth(i+1).locator('[contenteditable=true]')).toHaveCount(1);
  expect(await page.evaluate(()=>window.getSelection()?.toString())).toBe(await active(page).textContent());
  await page.keyboard.press('Shift+Tab');
  await expect(merged.locator('[contenteditable=true]')).toHaveCount(1);
  const rows = slide(page).locator('tr');
  const count = await rows.count();
  await cells.last().click();
  await page.keyboard.press('Tab');
  await expect(rows).toHaveCount(count+1);
  await expect(rows.last().locator('td').first().locator('[contenteditable=true]')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(rows).toHaveCount(count);
});

textCase('G-26·27·31 · 목록, 단락 이동, 리본과 키보드 이력',async page=>{
  await home(page);
  await slide(page).locator('[data-run]').first().click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('1. ');
  await button(page,'실행 취소 (Ctrl+Z)').click();
  await expect(active(page)).toHaveText('1.');
  await page.keyboard.press('Control+y');
  await page.keyboard.insertText('하나');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('둘');
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect(active(page).locator('.pptx-runs')).toHaveText(['둘','하나']);
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect(active(page).locator('.pptx-runs')).toHaveText(['하나','둘']);
});

textCase('G-35 · 줄바꿈과 단락의 XML 및 다음 틀',async (page,root)=>{
  const title = slide(page).locator('[data-editable="1"]').first();
  await title.dblclick();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('가');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('나');
  await page.keyboard.press('Control+s');
  await expect(async ()=>expect(await saved(root,1)).toMatch(/<a:br\b.*가.*<\/a:p><a:p>.*나성/)).toPass({timeout:5000});
  await title.dblclick();
  await page.keyboard.press('Control+Enter');
  await expect(slide(page).locator('[data-placeholder=body] [contenteditable=true]')).toHaveCount(1);
  await page.keyboard.press('Control+Enter');
  await expect(view(page).locator('.pptx-thumb')).toHaveCount(6);
  await expect(active(page)).toHaveCount(1);
});
