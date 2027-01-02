import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

const note = 'MI/노트/칸.md';
const excel = '```mi-excel-table\n' + JSON.stringify({ version: 1, id: 'keys', columns: ['a', 'b'],
  rows: ['r1', 'r2'].map(id => ({ id, cells: [{ displayText: id + 'a', value: null }, { displayText: id + 'b', value: null }] })) }) + '\n```';
const everything = async (vault: string) => {
  const files = (await readdir(join(vault, 'MI'), { recursive: true })).filter(name => /\.(md|tsv|json)$/.test(name) && !name.startsWith('보관'));
  return (await Promise.all(files.map(name => readFile(join(vault, 'MI', name), 'utf8').catch(() => '')))).join('\n');
};
const openNote = (p: Page) => p.evaluate(path => window.app!.workspace.openLinkText(path, '', false), note);

const detail = async (p: Page) => {
  await openNote(p);
  await main(p).locator('.mi-note .le .tchip').first().click();
  await expect(p.locator('.mi-peek')).toBeVisible();
  await p.waitForTimeout(500);
};

// Each one leaves the keyboard in a field that an Enter or a click elsewhere would have saved.
const fields: Record<string, (p: Page) => Promise<void>> = {
  'Plan 칸': async p => {
    await nav(p).getByText('R12A', { exact: true }).first().click();
    await main(p).locator('.cell[data-col="1"]').first().click();
  },
  '이슈 상세 제목': async p => {
    await detail(p);
    await p.locator('.mi-peek textarea[data-input=title]').click();
  },
  '이슈 상세 요청자': async p => {
    await detail(p);
    await p.locator('.mi-peek button:has(+ [data-panel-pop=requester])').click();
    await p.locator('.mi-peek [data-panel-pop=requester] input').click();
  },
  '이슈 상세 새 라벨': async p => {
    await detail(p);
    await p.locator('.mi-peek [data-action="open-label"]').click();
  },
  '노트 엑셀 표 칸': async p => {
    await openNote(p);
    await main(p).locator('.mi-note td[data-excel-row]').first().click();
  },
  '노트 표 칸': async p => {
    await openNote(p);
    await main(p).locator('.mi-note .note-table-cell:not(.note-excel-field)').last().click();
  },
};

for (const [name, open] of Object.entries(fields)) for (const wait of [0, 4000]) {
  test('쓰던 칸은 창을 닫아도 남는다 · ' + name + ' · ' + wait, async ({}, info) => {
    test.setTimeout(90000);
    await desktop(info, async (p, vault) => {
      await writeFile(join(vault, note), '---\nmi_type: note\nmi_id: N-9001\ntitle: 칸\n---\n\n- [ ] 할 일 [[T-0509]]\n\n' + excel + '\n\n| A | B |\n| --- | --- |\n| c | d |\n');
      await p.waitForTimeout(1500);
      await open(p);
      await p.keyboard.type('quitword', { delay: 30 });
      await p.waitForTimeout(wait);
      await p.screenshot({ path: info.outputPath('before.png') });
      const closed = p.waitForEvent('close', { timeout: 15000 }).catch(() => undefined);
      await p.evaluate(() => { setTimeout(() => window.close(), 0); });
      await closed;
      await expect.poll(() => everything(vault), { timeout: 8000 }).toContain('quitword');
    }, 'light');
  });
}

for (const [name, order] of [['메모 다음 제목', ['memo', 'title']], ['제목 다음 메모', ['title', 'memo']]] as const)
  test('이슈 상세에서 이어 쓴 두 칸이 창을 닫아도 모두 남는다 · ' + name, async ({}, info) => {
    test.setTimeout(90000);
    await desktop(info, async (p, vault) => {
      await writeFile(join(vault, note), '---\nmi_type: note\nmi_id: N-9001\ntitle: 칸\n---\n\n- [ ] 할 일 [[T-0509]]\n');
      await p.waitForTimeout(1500);
      await detail(p);
      for (const part of order) {
        await p.locator(part === 'memo' ? '.mi-peek [data-inspector-memo] .le' : '.mi-peek textarea[data-input=title]').first().click();
        await p.keyboard.press('End');
        await p.keyboard.type(part + 'quit', { delay: 30 });
      }
      const closed = p.waitForEvent('close', { timeout: 15000 }).catch(() => undefined);
      await p.evaluate(() => { setTimeout(() => window.close(), 0); });
      await closed;
      await expect.poll(() => everything(vault), { timeout: 8000 }).toContain('memoquit');
      await expect.poll(() => everything(vault), { timeout: 8000 }).toContain('titlequit');
    }, 'light');
  });
