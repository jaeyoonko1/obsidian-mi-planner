import type { Locator } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main } from './auroraHarness';
import { expect, test } from './harness';

// Dispatch only synthetic events. Never replace the user's system clipboard.
async function transfer(target: Locator, type: 'copy' | 'cut' | 'paste', input: Record<string, string> = {}) {
  return target.evaluate((el, { type, input }) => {
    const data = new DataTransfer();
    for (const [format, value] of Object.entries(input)) data.setData(format, value);
    const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    return Object.fromEntries(data.types.map(format => [format, data.getData(format)]));
  }, { type, input });
}

test('Excel copy, cut, undo and whole-table paste into MI and native Markdown', async ({}, info) => {
  await desktop(info, async p => {
    const open = async (name: string, id: string) => {
      await p.evaluate(async ({ name, id }) => {
        const { vault, workspace } = window.app!;
        const file = await vault.create('MI/노트/' + name + '.md',
          '---\nmi_type: "note"\nmi_id: "' + id + '"\n---\n입력\n');
        // Obsidian opens its own editor until it has read the new properties.
        while (!window.app!.metadataCache.getFileCache(file)?.frontmatter) await new Promise(done => setTimeout(done, 50));
        await workspace.openLinkText(file.path, '', false);
      }, { name, id });
      await expect(main(p).locator('[data-note-title]')).toHaveValue(name);
      const editor = main(p).locator('.mi-note .le').first();
      await editor.locator('.le-t').first().click();
      await p.keyboard.press('Home');
      await p.keyboard.press('Shift+End');
      await p.keyboard.press('Backspace');
      return editor;
    };
    const editor = await open('QA-표 복사', 'N-8801');
    const html = '<table><col width="100"><col width="120"><tr><td x:str="00123">00123</td>'
      + '<td x:num="1234.5" style="font-weight:700;background-color:#ffeecc;mso-number-format:0.00">1,234.50</td></tr></table>';
    await transfer(editor, 'paste', { 'text/html': html });
    const grid = editor.locator('.note-excel-grid');
    const first = grid.locator('td').first();
    await first.click();
    await p.keyboard.press('Shift+ArrowRight');
    const active = grid.locator('td[tabindex="0"]');
    const copied = await transfer(active, 'copy');
    expect(copied['text/plain']).toBe('00123\t1,234.50');
    expect(copied['text/html']).toContain('background-color:#ffeecc');
    expect(copied['text/html']).toContain('x:num="1234.5"');
    expect(JSON.parse(copied['application/x-mi-excel-range']).cells[0]).toHaveLength(2);
    expect(await transfer(active, 'cut')).toEqual(copied);
    await expect(first).toHaveText('');
    await p.keyboard.press('Control+z');
    await expect(first).toHaveText('00123');
    await first.click();
    await transfer(first, 'paste', { ...copied, 'text/html': '<table><tr><td x:str>other</td></tr></table>' });
    await expect(first).toHaveText('00123');

    await editor.evaluate(el => { el.focus(); window.getSelection()!.selectAllChildren(el); });
    const whole = await transfer(editor, 'copy');
    expect(whole['text/plain']).toBe(whole['application/x-mi-lines']);
    expect(whole['text/plain']).toContain('mi-excel-table');
    expect(whole['text/html']).toContain('x:num="1234.5"');
    const destination = await open('QA-표 붙여넣기', 'N-8802');
    await transfer(destination, 'paste', whole);
    await expect(destination.locator('.note-excel-grid td').last()).toHaveText('1,234.50');
    expect(await destination.locator('[data-excel-id]').getAttribute('data-excel-id'))
      .toBe(JSON.parse(whole['text/plain'].trim().split('\n').slice(1, -1).join('\n')).id);

    await p.evaluate(async () => {
      const { vault, workspace } = window.app!;
      const file = await vault.create('QA-기본 편집기.md', '');
      await workspace.getLeaf('tab').openFile(file, { active: true, state: { mode: 'source' } });
    });
    const native = p.locator('.mod-root [data-type=markdown]:visible .cm-content').first();
    await native.click();
    await transfer(native, 'paste', whole);
    await expect.poll(() => p.evaluate(() => window.app!.workspace.activeEditor?.editor?.getValue()))
      .toBe(whole['text/plain'].replace(/\r\n/g, '\n'));
  });
});
