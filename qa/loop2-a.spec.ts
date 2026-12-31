import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop } from './auroraHarness';
import { closeTrustSettings, copyBuiltPlugin, expect, journal, openJournal, settleJournal, test, withIsolatedVault } from './harness';
import { repo } from '../tools/vault-fixtures.mjs';

const caret = (p: Page) => p.evaluate(() => {
  const s = getSelection()!, n = s.anchorNode;
  return ((n instanceof Element ? n : n?.parentElement)?.closest('.le-l') as HTMLElement | null)?.innerText.trim() + '@' + s.anchorOffset;
});

test('loop2 · day, week, month and back returns to the line being written, and it is saved', async ({}, info) => {
  await desktop(info, async (p, root) => {
    await openJournal(p, 'day');
    const editor = journal(p).locator('.jr-sheet:not(.mi-ghost) .jr-day.selected:not([hidden]) .le');
    await editor.click();
    await p.keyboard.press('Control+End');
    await p.keyboard.press('Enter');
    await p.keyboard.insertText('이어 쓸 줄');
    const at = await caret(p);
    for (const key of ['Alt+2', 'Alt+3', 'Alt+1']) { await p.keyboard.press(key); await settleJournal(p); }
    await expect(editor).toBeFocused();
    expect(await caret(p)).toBe(at);
    await p.keyboard.insertText(' 하나');
    const day = await journal(p).locator('.jr-sheet:not(.mi-ghost) .jr-day.selected:not([hidden])').getAttribute('data-day');
    const file = join(root, 'MI/일지', day!.slice(0, 4), day + '.md');
    await expect.poll(() => readFile(file, 'utf8')).toContain('이어 쓸 줄 하나');
    await p.keyboard.press('Alt+PageUp');
    await settleJournal(p);
    await p.keyboard.press('Alt+PageDown');
    await settleJournal(p);
    await p.keyboard.insertText(' 둘');
    await expect.poll(() => readFile(file, 'utf8')).toContain('이어 쓸 줄 하나 둘');
  });
});

test('loop2 · a split note keeps each caret, and quoted lists stay lists', async ({}, info) => {
  let file = '';
  await withIsolatedVault('MI-Loop2-Split', info, async vault => {
    await cp(join(repo, 'sample-vault'), vault, { recursive: true });
    await copyBuiltPlugin(vault);
    await writeFile(join(vault, '.obsidian/plugins/mi-planner/data.json'), JSON.stringify({ firstRunDone: true, updateCheck: false }));
    file = join(vault, 'MI/노트/나눔.md');
    await writeFile(file, '---\nmi_type: note\nmi_id: N-9901\n---\n123.45 nm\n온도 22\n값9.50 nm\n> - [ ] 인용 할 일\n');
  }, async p => {
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await expect(p.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(p);
    await p.evaluate(async () => {
      const leaf = window.app!.workspace.getLeaf('tab');
      await leaf.setViewState({ type: 'mi-note', active: true, state: { file: 'MI/노트/나눔.md', ref: 'N-9901' } });
    });
    const editors = p.locator('.mod-root [data-type=mi-note] .le:visible');
    await expect(editors.locator('.le-t').first()).toHaveText('123.45 nm');
    await p.evaluate(() => window.app!.commands.executeCommandById('workspace:split-vertical'));
    await expect(editors).toHaveCount(2);
    await expect(editors.last().locator('.le-t')).toHaveCount(4);
    await editors.first().locator('.le-t').nth(1).click();
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await p.keyboard.insertText('새 줄');
    await editors.last().locator('.le-t').nth(2).click();
    await p.keyboard.press('Home');
    await p.keyboard.press('ArrowRight');
    await expect(editors.last().locator('.le-t')).toHaveCount(5);
    await p.keyboard.press('Delete');
    await expect.poll(() => readFile(file, 'utf8')).toContain('123.45 nm\n온도 22\n새 줄\n값.50 nm\n');
    await editors.last().locator('.le-t').nth(4).click();
    await p.keyboard.press('End');
    await p.keyboard.insertText(' 끝');
    await expect.poll(() => readFile(file, 'utf8')).toContain('> - [ ] 인용 할 일 끝');
  });
});
