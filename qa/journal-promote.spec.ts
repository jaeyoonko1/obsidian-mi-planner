import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, openNote } from './auroraHarness';
import { expect, test } from './harness';

const journal = (p: Page) => main(p).locator('.jr-day[data-day="2026-12-15"] .le:visible');
const menu = (p: Page) => p.locator('.menu:visible .menu-item');
const undo = (p: Page) => p.locator('.mi-undo-toast button:visible').last().click();

async function insertRows(p: Page) {
  const editor = journal(p);
  await editor.locator('.le-t').last().click();
  await p.keyboard.press('Control+End');
  await p.keyboard.press('Enter');
  await editor.evaluate(el => {
    const data = new DataTransfer();
    data.setData('application/x-mi-lines','- 합성 첫줄\n- [*] 합성 둘째\n## 합성 제목\n- [ ] \n- [!] 합성 끝줄');
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  });
  return editor.locator('.le-l').filter({hasText:'합성 '});
}

test('일지 줄 끝에서 눌렀을 때 선택을 유지하고 한 번만 추가한다',async ({},info) => {
  await desktop(info,async (p,vault) => {
    const rows = await insertRows(p);
    const first = rows.first(), second = rows.nth(1);
    const button = first.locator('[data-editor=promote]');
    const files = async () => (await readdir(join(vault,'MI/이슈'))).filter(name => /^T-\d+\.md$/.test(name)).length;
    const count = await files();
    await second.locator('.le-t').click();
    await p.keyboard.press('Home');
    await p.mouse.move(1,1);
    await expect(second.locator('.le-promote')).toBeVisible();
    await expect(button).toBeHidden();
    await p.keyboard.press('ArrowLeft');
    expect(await first.locator('.le-t').evaluate(el => el.contains(getSelection()!.focusNode))).toBe(true);
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Shift+ArrowRight');
    const before = await first.locator('.le-t').boundingBox();
    // The selection's format bar can cover the start of the row above it.
    const width = (await first.boundingBox())!.width;
    await first.hover({position:{x:width - 12,y:10}});
    await expect(button).toBeVisible();
    expect(await first.locator('.le-t').boundingBox()).toEqual(before);
    await button.evaluate(el => el.addEventListener('click',() => el.click(),{once:true}));
    await button.click();
    await expect(first.locator('.tchip')).toHaveText(/^T-\d{4,}$/);
    await expect.poll(files).toBe(count+1);
    expect(await p.evaluate(() => getSelection()?.toString())).toBe('합');
    await expect(second.locator('.tchip')).toHaveCount(0);
    await p.keyboard.press('ArrowRight');
    await expect(p.locator('.ftb:visible')).toHaveCount(0);
    await first.locator('.le-t').click({button:'right'});
    const linkedId = (await first.locator('.tchip').innerText()).trim();
    await expect(menu(p).first()).toHaveText(linkedId + ' 열기');
    await expect(menu(p).filter({hasText:'할 일로 만들기'})).toHaveCount(0);
    await p.keyboard.press('Escape');
    await undo(p);
    await expect.poll(files).toBe(count);
    await expect(first.locator('.tchip')).toHaveCount(0);
  });
});

test('일지 우클릭으로 선택한 본문만 올리고 한 번에 되돌린다',async ({},info) => {
  await desktop(info,async (p,vault) => {
    const rows = await insertRows(p);
    const editor = journal(p);
    const file = join(vault,'MI/일지/2026/2026-12-15.md');
    const read = () => readFile(file,'utf8');
    await expect.poll(read).toContain('합성 끝줄');
    const before = await read();
    await rows.nth(2).locator('.le-t').click({button:'right'});
    await expect(menu(p).filter({hasText:'할 일로 만들기'})).toHaveCount(0);
    await p.keyboard.press('Escape');
    await rows.evaluateAll(lines => {
      const start = lines[0].querySelector('.le-t')!, end = lines[3].querySelector('.le-t')!;
      getSelection()!.setBaseAndExtent(start,0,end,end.childNodes.length);
    });
    const copied = await editor.evaluate(el => {
      const data = new DataTransfer();
      el.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
      return data.getData('text/plain');
    });
    expect(copied).toContain('합성 끝줄');
    expect(copied).not.toContain('할 일로');
    await rows.first().locator('.le-t').click({button:'right',position:{x:10,y:10}});
    await expect(menu(p).first()).toContainText('할 일로 만들기');
    await menu(p).first().click();
    await expect(rows.locator('.tchip')).toHaveCount(3);
    expect(await read()).not.toContain('할 일로');
    await undo(p);
    await expect.poll(read).toBe(before);
    await expect(rows.locator('.tchip')).toHaveCount(0);
  },'light');
});

test('체크 표시와 빈 줄, 조합 중, 노트의 우클릭',async ({},info) => {
  await desktop(info,async p => {
    const editor = journal(p);
    await editor.locator('.le-t').last().click();
    await p.keyboard.press('Control+End');
    await p.keyboard.press('Enter');
    await p.keyboard.press('Control+1');
    await p.mouse.move(1,1);
    const action = editor.locator('.le-l').last().locator('.le-promote');
    await expect(action).toHaveCount(0);
    await p.keyboard.insertText('합성 입력');
    await expect(action).toBeVisible();
    await editor.dispatchEvent('compositionstart');
    await expect(action).toBeHidden();
    await action.evaluate(el => el.click());
    await editor.dispatchEvent('compositionend',{data:''});
    await expect(action).toBeVisible();
    await openNote(p);
    const note = main(p).locator('.mi-note');
    await expect(note.locator('.le-promote')).toHaveCount(0);
    const line = note.locator('.le-l.k-b .le-t').first();
    await line.click({button:'right'});
    await expect(menu(p).first()).toContainText('할 일로 추가');
    await menu(p).first().click();
    await undo(p);
  });
});
