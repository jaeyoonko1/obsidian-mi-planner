import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

async function compose(p: Page, words: string[]) {
  const ime = await p.context().newCDPSession(p);
  for (const text of words) {
    await ime.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await p.waitForTimeout(30);
    await ime.send('Input.insertText', { text });
    await p.waitForTimeout(30);
  }
}

for (const kind of ['journal', 'note'] as const) test('열린 상세 뒤의 줄에 한글이 들어가지 않는다 · ' + kind, async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const file = join(vault, kind === 'note' ? note : 'MI/일지/2026/2026-12-15.md');
    if (kind === 'note') await openNote(p);
    const line = main(p).locator(kind === 'note' ? '.mi-note .le .le-l:has(.tchip)' : '.jr-day.selected .le:visible .le-l:has(.tchip)').first();
    const before = await readFile(file, 'utf8');
    const shown = await line.locator('.le-t').innerText();
    for (const wait of [0, 100, 400, 1000]) {
      await line.locator('.le-t').click();
      await p.keyboard.press('Home');
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press('Control+Shift+Enter');
      await p.waitForTimeout(wait);
      await compose(p, ['가', '운데', '새글']);
      await expect(p.locator('.mi-peek')).toBeVisible();
      expect(await line.locator('.le-t').innerText()).toBe(shown);
      await p.keyboard.press('Escape');
      await expect(p.locator('.mi-peek')).toHaveCount(0);
      // Back in the line, the caret is where it was.
      await p.keyboard.insertText('Q');
      expect((await line.locator('.le-t').innerText()).trim()).toBe((shown[0] + 'Q' + shown.slice(1)).trim());
      await p.keyboard.press('Backspace');
    }
    await p.waitForTimeout(3000);
    expect(await readFile(file, 'utf8')).toBe(before);
  }, 'light');
});

test('체크해도 아래 글자 수가 그대로다. 치는 중에는 곧 저장이라고 알린다', async ({}, info) => {
  await desktop(info, async p => {
    const line = main(p).locator('.jr-day.selected .le:visible .le-l:has(.tchip)').first();
    const words = p.locator('.mi-status [data-words]'), dot = p.locator('.mi-status .dot');
    await line.locator('.le-t').click();
    await p.keyboard.press('End');
    await p.keyboard.insertText('x');
    await p.keyboard.press('Backspace');
    await expect(words).toContainText('문자');
    await p.waitForTimeout(3000);
    const count = await words.innerText();
    const texts = () => main(p).locator('.jr-day.selected .le:visible .le-t').evaluateAll(all => all.map(el => JSON.stringify(el.textContent)));
    const first = await texts();
    for (let i = 0; i < 2; i++) {
      await line.locator('[data-editor=done]').click();
      await p.waitForTimeout(3500);
      expect(await texts()).toEqual(first);
      expect(await words.innerText()).toBe(count);
    }
    await p.keyboard.insertText('x');
    await expect(dot).toHaveAttribute('data-saved', 'soon');
    await expect(p.locator('.mi-status')).toContainText('곧 저장');
    await p.screenshot({ path: info.outputPath('soon.png') });
    await expect(dot).toHaveAttribute('data-saved', 'true');
  }, 'light');
});

const fence = String.fromCharCode(96).repeat(3);
const excel = [fence + 'mi-excel-table', JSON.stringify({ version: 1, id: 'keys', columns: ['a', 'b'],
  rows: ['r1', 'r2'].map(id => ({ id, cells: [{ displayText: id + 'a', value: null }, { displayText: id + 'b', value: null }] })) }), fence].join('\n');

test('번호 칩, 우클릭 메뉴, 표 칸에서 친 글이 뒤의 줄에 들어가지 않는다', async ({}, info) => {
  test.setTimeout(150000);
  await desktop(info, async (p, vault) => {
    const file = join(vault, note);
    const header = (await readFile(file, 'utf8')).match(/^---[\s\S]*?\n---\n/)![0];
    await writeFile(file, header + '커서 줄\n- [ ] 할 일 [[T-0509]]\n\n' + excel + '\n\n| 가 | 나 |\n| --- | --- |\n| one | two |\n');
    await openNote(p);
    const line = main(p).locator('.mi-note .le .le-t').first(), chip = main(p).locator('.mi-note .le .tchip').first();
    const words = () => line.innerText().then(text => text.trim());
    const place = async () => { await line.click(); await p.keyboard.press('Home'); await p.keyboard.press('ArrowRight'); };
    const back = async (from = '') => {
      await p.keyboard.insertText('Q');
      expect(from + await words()).toBe(from + '커Q서 줄');
      await p.keyboard.press('Backspace');
    };
    await expect(line).toHaveText('커서 줄');

    await place();
    await chip.click();
    await expect(p.locator('.mi-peek')).toBeVisible();
    await compose(p, ['가', '운데']);
    expect(await words()).toBe('커서 줄');
    await p.keyboard.press('Escape');
    await expect(p.locator('.mi-peek')).toHaveCount(0);
    await back('chip ');

    // Another program adds a line above while the detail is open. The caret stays with its words.
    await place();
    await chip.click();
    await expect(p.locator('.mi-peek')).toBeVisible();
    await expect(p.locator('.mi-status .dot')).toHaveAttribute('data-saved', 'true');
    await p.waitForTimeout(500);
    await writeFile(file, (await readFile(file, 'utf8')).replace('커서 줄', '위 줄\n커서 줄'));
    await expect(line).toHaveText('위 줄');
    await p.keyboard.press('Escape');
    await expect(p.locator('.mi-peek')).toHaveCount(0);
    await p.keyboard.insertText('Q');
    await expect(main(p).locator('.mi-note .le .le-t').nth(1)).toHaveText('커Q서 줄');
    await p.keyboard.press('Backspace');
    await expect(p.locator('.mi-status .dot')).toHaveAttribute('data-saved', 'true');
    await p.waitForTimeout(1500);
    await writeFile(file, (await readFile(file, 'utf8')).replace('위 줄\n', ''));
    await expect(line).toHaveText('커서 줄');

    await place();
    await line.click({ button: 'right', position: { x: 12, y: 8 } });
    await expect(p.locator('.menu')).toBeVisible();
    await compose(p, ['가', '운데']);
    expect(await words()).toBe('커서 줄');
    await p.keyboard.press('Escape');
    await expect(p.locator('.menu')).toHaveCount(0);
    await p.keyboard.insertText('Q');
    expect(await words()).toMatch(/^커?Q커?서 줄$/);
    await p.keyboard.press('Backspace');

    // The words a menu is about stay marked.
    await line.dblclick({ position: { x: 12, y: 8 } });
    await line.click({ button: 'right', position: { x: 12, y: 8 } });
    await expect(p.locator('.menu')).toBeVisible();
    expect(await p.evaluate(() => (CSS as any).highlights.has('mi-held'))).toBe(true);
    await p.screenshot({ path: info.outputPath('menu.png') });
    await p.keyboard.press('Escape');
    expect(await p.evaluate(() => (CSS as any).highlights.has('mi-held'))).toBe(false);

    await place();
    const cell = main(p).locator('.mi-note td[data-excel-row]').first();
    await cell.click();
    await compose(p, ['가']);
    expect(await words()).toBe('커서 줄');
    const ime = await p.context().newCDPSession(p);
    await ime.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', windowsVirtualKeyCode: 229, code: 'KeyR', key: 'Process' });
    await compose(p, ['가', '운데']);
    await p.keyboard.press('Enter');
    await expect(cell).toContainText('가운데');
    expect(await words()).toBe('커서 줄');

    // Coming back from a dialog goes on with the cell being edited.
    const plain = main(p).locator('.mi-note .note-table-cell:not(.note-excel-field)').last();
    // The Excel tools close first, and the table below moves.
    await plain.click();
    await p.waitForTimeout(500);
    await plain.dblclick();
    await p.keyboard.press('End');
    await p.keyboard.press('ArrowLeft');
    await p.keyboard.press('Control+k');
    await expect(p.locator('dialog[open],.mi-palette').first()).toBeVisible();
    await p.keyboard.press('Escape');
    await expect(p.locator('dialog[open],.mi-palette')).toHaveCount(0);
    await p.keyboard.insertText('Q');
    await expect(plain).toHaveValue('twQo');
    await plain.evaluate(el => {
      const dialog = document.createElement('dialog');
      dialog.innerHTML = '<button>x</button>';
      document.body.append(dialog);
      dialog.showModal();
      setTimeout(() => { dialog.close(); dialog.remove(); }, 200);
    });
    await p.waitForTimeout(500);
    await p.keyboard.insertText('Z');
    await expect(plain).toHaveValue('twQZo');
  }, 'light');
});

for (const kind of ['note', 'journal'] as const) test('창을 닫거나 체크한 뒤에도 커서가 쓰던 자리에 있다 · ' + kind, async ({}, info) => {
  test.setTimeout(150000);
  await desktop(info, async (p, vault) => {
    if (kind === 'note') {
      const file = join(vault, note);
      const header = (await readFile(file, 'utf8')).match(/^---[\s\S]*?\n---\n/)![0];
      await writeFile(file, header + '첫 줄\n둘째 줄\n- [ ] 할 일 줄\n셋째 줄\n\n| 가 | 나 |\n| --- | --- |\n| one | two |\n');
      // The window only asks when this week already has a report.
      await p.evaluate(() => (window.app as any).commands.executeCommandById('mi-planner:week-report'));
      await expect(main(p).locator('.mi-note')).toContainText('보고 복사');
      await openNote(p);
    }
    const root = main(p).locator(kind === 'note' ? '.mi-note .le' : '.jr-day.selected .le:visible').first();
    const rows = root.locator('.le-l:has([data-editor=done])');
    const line = rows.last().locator('.le-t'), words = await line.innerText();
    const place = async () => { await line.click(); await p.keyboard.press('Home'); await p.keyboard.press('ArrowRight'); };
    const typed = async (from: string) => {
      await p.keyboard.insertText('Q');
      expect.soft(from + ' ' + await line.innerText()).toBe(from + ' ' + words[0] + 'Q' + words.slice(1));
      await p.keyboard.press('Control+z');
      await p.waitForTimeout(700);
      if (await line.innerText() !== words) throw Error(from + ' wrote elsewhere: ' + await root.innerText());
    };
    await place();
    await p.keyboard.press('Alt+n');
    await expect(p.locator('dialog.mi-page-dialog[open]')).toBeVisible();
    await p.waitForTimeout(500);
    await p.keyboard.press('Escape');
    await expect(p.locator('dialog[open]')).toHaveCount(0);
    await typed('alt+n');

    if (kind === 'note') {
      await place();
      await p.evaluate(() => (window.app as any).commands.executeCommandById('mi-planner:week-report'));
      await expect(p.locator('dialog[open],.modal-container').first()).toBeVisible();
      await p.waitForTimeout(500);
      await p.screenshot({ path: info.outputPath('report.png') });
      await p.keyboard.press('Escape');
      await expect(p.locator('dialog[open],.modal-container')).toHaveCount(0);
      await typed('report');
    }

    for (const mark of [rows.last(), rows.first()]) {
      await place();
      await mark.locator('[data-editor=done]').click();
      await typed('check');
      await mark.locator('[data-editor=done]').click();
      await p.waitForTimeout(700);
    }
  }, 'light');
});

for (const table of ['excel', 'plain'] as const) test('표 칸에서 상세를 열고 닫으면 글이 문서 맨 위에 들어가지 않는다 · ' + table, async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const file = join(vault, note);
    const header = (await readFile(file, 'utf8')).match(/^---[\s\S]*?\n---\n/)![0];
    await writeFile(file, header + '맨 윗줄\n- [ ] 할 일 [[T-0509]]\n\n' + excel + '\n\n| 가 | 나 |\n| --- | --- |\n| one | two |\n');
    await openNote(p);
    const words = main(p).locator('.mi-note .le .le-t');
    await expect(words.first()).toHaveText('맨 윗줄');
    const cell = table === 'excel' ? main(p).locator('.mi-note td[data-excel-row]').first() : main(p).locator('.mi-note .note-table-cell:not(.note-excel-field)').last();
    await cell.dblclick();
    await p.keyboard.press('End');
    await main(p).locator('.mi-note .le .tchip').first().click();
    await expect(p.locator('.mi-peek')).toBeVisible();
    await p.waitForTimeout(500);
    await p.keyboard.press('Escape');
    await expect(p.locator('.mi-peek')).toHaveCount(0);
    await p.keyboard.insertText('Q');
    await expect(words.nth(1)).toContainText('Q');
    await expect(words.first()).toHaveText('맨 윗줄');
    await p.screenshot({ path: info.outputPath(table + '.png') });
  }, 'light');
});
