import { appendFile, cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '../plugin/node_modules/@playwright/test';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const date = '2026-12-15';
const journal = 'MI/일지/2026/' + date + '.md';
const note = 'MI/노트/글 메뉴 검증.md';
const nav = (page: Page) => page.locator('[data-type=mi-nav]:visible');
const screen = (page: Page, kind: string) => page.locator('.mod-root [data-type=mi-' + kind + ']:visible');

async function desktop(info: TestInfo, exercise: (page: Page, read: (path: string) => Promise<string>) => Promise<void>) {
  let root = '';
  await withIsolatedVault('MI-TextMenu', info, async vault => {
    root = vault;
    await cp(join(repo, 'sample-vault'), vault, { recursive: true, filter: path => !path.endsWith('workspace.json') });
    const config = join(vault, '.obsidian');
    await cp(join(repo, 'theme/MI Graphite'), join(config, 'themes/MI Graphite'), { recursive: true });
    await writeFile(join(config, 'appearance.json'), JSON.stringify({ cssTheme: 'MI Graphite', theme: 'obsidian' }));
    await copyBuiltPlugin(vault);
    await writeFile(join(config, 'plugins/mi-planner/data.json'), JSON.stringify({ name: '나', firstRunDone: true, density: 'compact' }));
    await writeFile(join(vault, note), '---\nmi_type: note\nmi_id: N-9000\n---\n**굵은 글** 보통 글\n붙일 곳\n<!-- column -->\n둘째 단 글\n');
    await appendFile(join(vault, journal), '\n일지 서식 검사\n');
  }, async page => {
    const errors: string[] = [];
    onRendererError(page, error => errors.push(error.stack || error.message));
    page.setDefaultTimeout(6000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
    if (new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }) !== date) {
      await page.clock.setFixedTime(new Date(date + 'T09:10:00+09:00'));
    }
    await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await expect(nav(page).locator('[data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(page);
    try {
      await exercise(page, path => readFile(join(root, path), 'utf8'));
      expect(errors).toEqual([]);
    } catch (error) {
      await page.screenshot({ path: info.outputPath('failure.png'), scale: 'css' });
      throw error;
    }
  });
}

async function openMenu(text: Locator, select = true) {
  await text.evaluate((el, select) => {
    (el.closest('.le') as HTMLElement).focus();
    if (select) getSelection()!.selectAllChildren(el);
    const { left, top } = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2, clientX: left, clientY: top,
    }));
  }, select);
}

for (const linked of [false, true]) {
  test('일지 글 메뉴 · 색·크기 저장과 단계별 실행 취소' + (linked ? ' · 이슈 연결' : ''), async ({}, info) => {
    await desktop(info, async (page, read) => {
      await nav(page).locator('[data-nav=today]').click();
      const editor = screen(page, 'today').locator('.mi-editor');
      const title = linked ? '설비사 간 검출력 비교' : '일지 서식 검사';
      const link = ' [[T-0509]]';
      const line = linked ? editor.locator('.le-l:has(.tchip[data-issue=T-0509])') : editor.locator('.le-l').filter({ hasText: title });
      const text = line.locator('.le-t');
      const menu = page.locator('.menu:visible');
      const saved = () => read(journal);
      await expect(text).toHaveText(title);
      const original = await saved();
      await openMenu(text);
      await expect(menu.locator('.menu-item:not(.is-disabled,[aria-disabled=true])').getByText('복사', { exact: true })).toBeEnabled();
      await expect(menu.getByText('문단 모양', { exact: true })).toHaveCount(0);
      await expect(menu.getByText('표 삽입', { exact: true })).toHaveCount(0);
      await menu.getByText('서식', { exact: true }).hover();
      await menu.getByText('글자색', { exact: true }).hover();
      await menu.getByText('파랑', { exact: true }).waitFor({ state: 'visible', timeout: 800 }).catch(async error => {
        if (error.name !== 'TimeoutError') throw error;
        await menu.getByText('글자색', { exact: true }).click();
      });
      await expect(menu.getByText('파랑', { exact: true }).locator('.mi-menu-swatch')).toBeVisible();
      await menu.getByText('파랑', { exact: true }).click();
      const colored = '<span style="color:#3b74e6">' + title + '</span>';
      await expect.poll(saved).toContain(colored + (linked ? link : ''));
      const afterColor = await saved();
      await openMenu(text);
      await menu.getByText('서식', { exact: true }).hover();
      await menu.getByText('글자 크기', { exact: true }).hover();
      await menu.getByText('15px', { exact: true }).waitFor({ state: 'visible', timeout: 800 }).catch(async error => {
        if (error.name !== 'TimeoutError') throw error;
        await menu.getByText('글자 크기', { exact: true }).click();
      });
      await menu.getByText('15px', { exact: true }).click();
      const sized = '<span style="color:#3b74e6;font-size:15px">' + title + '</span>';
      await expect.poll(saved).toContain(sized + (linked ? link : ''));
      if (linked) await expect(line.locator('.tchip[data-issue=T-0509]')).toBeVisible();
      await page.keyboard.press('Control+z');
      await expect.poll(saved).toBe(afterColor);
      await page.keyboard.press('Control+z');
      await expect.poll(saved).toBe(original);
    });
  });
}

test('노트 글 메뉴 · 단일 서식과 섞인 선택의 체크, 복사 후 붙여넣기', async ({}, info) => {
  await desktop(info, async (page, read) => {
    await nav(page).locator('[data-node="' + note + '"]').click();
    const editor = screen(page, 'note').locator('.mi-editor');
    const text = editor.locator('.le-t').filter({ hasText: '굵은 글 보통 글' });
    const menu = page.locator('.menu:visible');
    const bold = menu.locator('.menu-item').filter({ has: page.getByText('굵게', { exact: true }) });
    const checked = bold.and(page.locator(':is([aria-checked=true], .is-checked, :has(.menu-item-icon.mod-checked, svg.lucide-check))'));
    await openMenu(text.locator('b'));
    await expect(checked).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await openMenu(text);
    await expect(bold).toBeVisible();
    await expect(checked).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await text.evaluate(el => {
      const tail = el.lastChild!;
      getSelection()!.setBaseAndExtent(tail, 1, tail, tail.textContent!.length);
    });
    await openMenu(text, false);
    await menu.getByText('복사', { exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('보통 글');
    await openMenu(text);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    const destination = editor.locator('.le-t').filter({ hasText: '붙일 곳' });
    await destination.click();
    await page.keyboard.press('End');
    await openMenu(destination, false);
    await menu.getByText('붙여넣기', { exact: true }).click();
    await expect(destination).toHaveText('붙일 곳보통 글');
    await expect.poll(() => read(note)).toContain('붙일 곳보통 글');
  });
});

test('단 노트 · 글과 단 명령이 한 메뉴에 있고 Escape 뒤 선택과 초점이 남는다', async ({}, info) => {
  await desktop(info, async page => {
    await nav(page).locator('[data-node="' + note + '"]').click();
    const cells = screen(page, 'note').locator('.col-cell');
    await expect(cells).toHaveCount(2);
    const editor = cells.nth(1).locator('.le');
    const text = editor.locator('.le-t').filter({ hasText: '둘째 단 글' });
    await openMenu(text);
    const menu = page.locator('.menu:visible');
    await expect(menu).toHaveCount(1);
    await expect(menu.getByText('굵게', { exact: true })).toBeVisible();
    await expect(menu.getByText('왼쪽에 단 추가', { exact: true })).toBeVisible();
    await expect(menu.getByText('이 단 삭제', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(editor).toBeFocused();
    expect(await page.evaluate(() => getSelection()?.toString())).toBe('둘째 단 글');
  });
});
