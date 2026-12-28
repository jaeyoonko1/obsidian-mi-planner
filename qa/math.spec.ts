import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, expect, test, withIsolatedVault } from './harness';
import { main, note, openNote, setup, tick } from './auroraHarness';

const rate = 'RepRate = \\frac{1000}{27.5} = 36.364\\ \\mathrm{kHz}';
const inline = '인라인 $x^2$ 및 $\\sqrt{y}$';
const body = [
  '## 수식 확인', inline, '$$', rate, '$$', '본문 끝',
  '금액 $5 and $6, \\$x\\$, \x60$code$\x60', '~~~tex', '$x$', '~~~', '오류 $\\frac{1}{$',
].join('\r\n');

for (const theme of ['dark', 'light']) {
  test('WP-43 수식 렌더와 원문 편집 왕복 · ' + theme, async ({}, info) => {
    let file = '', original = '';
    await withIsolatedVault('MI-Math', info, async vault => {
      await setup(vault, theme, 'compact');
      file = join(vault, note);
      const fixture = await readFile(file, 'utf8');
      original = fixture.slice(0, fixture.indexOf('## 배경')) + body;
      await writeFile(file, original);
    }, async p => {
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
      await p.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'));
      await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
      await expect(p.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeVisible();
      await closeTrustSettings(p);
      await expect(main(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le')).toBeVisible();
      await expect(p.locator('.notice:visible')).toHaveCount(0, { timeout: 10000 });
      await openNote(p);
      await expect(p.locator('body')).toHaveClass(new RegExp('theme-' + theme));
      const editor = main(p).locator('.le').first();
      const formulas = editor.locator('.mi-math-preview:not(.mi-math-block)');
      const block = editor.locator('.mi-math-block');
      const line = editor.locator('.le-t').filter({ hasText: '인라인' });
      const source = editor.locator('.le-t').filter({ hasText: 'RepRate' });
      const outside = editor.getByText('본문 끝', { exact: true });
      await expect(formulas).toHaveCount(2);
      await expect(formulas.first().locator('mjx-container')).toBeVisible();
      await expect(block.locator('mjx-container')).toBeVisible();
      await expect(source).toBeHidden();
      await expect(editor.locator('.mi-math-error')).toHaveText('$\\frac{1}{$');
      await tick(p);
      await p.screenshot({ path: join(repo, 'qa/screens/WP-43/math-' + theme + '.png'), scale: 'css' });
      await formulas.last().click();
      await expect(line).toHaveText(inline);
      await expect(formulas).toHaveCount(0);
      await p.keyboard.insertText('a');
      await expect(line).toHaveText(inline.replace('\\sqrt', 'a\\sqrt'));
      await p.keyboard.press('Backspace');
      await expect(line).toHaveText(inline);
      await block.click();
      await expect(source).toBeVisible();
      await expect(source).toHaveText(rate);
      await expect(formulas).toHaveCount(2);
      await p.keyboard.press('End');
      await p.keyboard.insertText('1');
      await expect.poll(() => readFile(file, 'utf8')).toBe(original.replace(rate, rate + '1'));
      await p.keyboard.press('Backspace');
      await outside.click();
      await expect(block).toBeVisible();
      await expect.poll(() => readFile(file, 'utf8')).toBe(original);
      await block.click();
      await p.keyboard.press('End');
      await p.keyboard.press('Enter');
      const extra = 'a*b*c = \\frac{3}{4} \\\\';
      await editor.evaluate((el, text) => {
        const data = new DataTransfer();
        data.setData('text/plain', text);
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      }, extra);
      await expect(editor.getByText(extra, { exact: true })).toBeVisible();
      const expanded = original.replace(rate, rate + '\r\n' + extra);
      await expect.poll(() => readFile(file, 'utf8')).toBe(expanded);
      await outside.click();
      await p.keyboard.press('End');
      await p.keyboard.press('Enter');
      const oneLine = '$$ \\frac{1}{2} = a*b*c $$';
      await p.keyboard.insertText(oneLine);
      await outside.click();
      await expect(block).toHaveCount(2);
      const withDisplay = expanded.replace('본문 끝', () => '본문 끝\r\n' + oneLine);
      await expect.poll(() => readFile(file, 'utf8')).toBe(withDisplay);
      await editor.locator('.le-t').last().click();
      await p.keyboard.press('End');
      for (const text of ['$$', rate, '$$']) {
        await p.keyboard.press('Enter');
        await p.keyboard.insertText(text);
      }
      await outside.click();
      await expect(block).toHaveCount(3);
      await expect.poll(() => readFile(file, 'utf8')).toBe(withDisplay + '\r\n$$\r\n' + rate + '\r\n$$');
    });
  });
}
