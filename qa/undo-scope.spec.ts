import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

test('다른 화면의 되돌리기는 이슈 메모와 구조의 분류를 바꾸지 않고, 되돌린 것을 알린다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const ctx = (work: string, arg?: unknown) => p.evaluate(([code, value]) =>
      new Function('ctx', 'value', 'return ' + code)((window.app!.plugins.plugins['mi-planner'] as any).host.context, value), [work, arg] as const);
    await nav(p).locator('[data-nav=issues]').click();
    const id = 'T-0509', at = await ctx('ctx.data.issues.get(value).path', id) as string;
    const file = () => readFile(join(vault, at), 'utf8');
    const notices = () => p.locator('.notice').allInnerTexts();
    const undo = () => p.evaluate(() => (window.app as any).commands.executeCommandById('mi-planner:undo'));
    await p.locator('.mi-issues:visible [data-issue-detail="' + id + '"]').click();
    const memo = p.locator('[data-inspector-memo] .le:visible, .mi-peek [data-section=memo] .le:visible').first();
    await memo.click();
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText(' 합성메모0007');
    await expect.poll(file, { timeout: 15000 }).toContain('합성메모0007');
    const board = await ctx(`ctx.data.commit('시험',[{path:'MI/.mi/boards/undo-scope.json',expected:null,text:'{}'}],{listAction:'구조 만들기'})`);
    expect(board).toBeUndefined();
    await ctx('void ctx.open("today")');
    await p.waitForTimeout(700);
    const plan = await ctx('[...ctx.data.plans.values()][0].id ?? [...ctx.data.plans.keys()][0]') as string;
    for (const [view, ref] of [['plan', plan], ['kanban', undefined], ['issues', undefined]] as const) {
      await ctx('void ctx.open(value[0], value[1])', [view, ref]);
      await expect(main(p)).toBeVisible();
      await p.waitForTimeout(1200);
      await undo();
      await expect.poll(async () => (await notices()).join('|'), view).toContain('여기서 되돌릴 변경이 없어요');
      await p.screenshot({ path: info.outputPath(view + '.png') });
      expect(await file(), view).toContain('합성메모0007');
      expect(await readFile(join(vault, 'MI/.mi/boards/undo-scope.json'), 'utf8'), view).toBe('{}');
      await p.locator('.notice').evaluateAll(all => all.forEach(el => (el as HTMLElement).click()));
    }
    // What a screen does undo is named, even if no row on screen shows it.
    await ctx(`ctx.data.commit("T-0509 수정",[{path:value,fields:{mi_due:"2026-12-31"}}])`, at);
    await undo();
    await expect.poll(async () => (await notices()).join('|')).toMatch(/되돌렸어요/);
    expect(await file()).toContain('합성메모0007');
    await p.screenshot({ path: info.outputPath('named.png') });
  }, 'light');
});

test('열린 상세의 메모는 Ctrl+K의 되돌리기로도 돌아가고, 커서가 상세에 남는다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const id = 'T-0509';
    const at = await p.evaluate(key => (window.app!.plugins.plugins['mi-planner'] as any).host.context.data.issues.get(key).path, id) as string;
    const file = () => readFile(join(vault, at), 'utf8');
    const before = await file();
    for (const [view, opener] of [['issues', '.mi-issues:visible [data-issue-detail="' + id + '"]']] as const) {
      await nav(p).locator('[data-nav=' + view + ']').click();
      await p.locator(opener).first().click();
      const memo = p.locator('.mi-peek .le:visible').first();
      await memo.click();
      await p.keyboard.press('Control+End');
      await p.keyboard.insertText(' 합성메모0011');
      await expect.poll(file, { timeout: 15000 }).toContain('합성메모0011');
      await p.keyboard.press('Control+k');
      const input = p.locator('.mi-palette:visible input');
      await expect(input).toBeFocused();
      await p.keyboard.insertText('되돌리기');
      await expect(p.locator('.mi-palette:visible .pi').first()).toContainText('되돌리기');
      await p.keyboard.press('Enter');
      await expect.poll(file, { timeout: 8000 }).not.toContain('합성메모0011');
      await expect(memo).not.toContainText('합성메모0011');
      await p.screenshot({ path: info.outputPath(view + '-memo.png') });
      // The keyboard is still in the panel, so search opens again.
      await p.waitForTimeout(800);
      expect(await p.evaluate(() => !!document.activeElement?.closest('.mi-peek'))).toBe(true);
      await p.keyboard.press('Control+k');
      await expect(input).toBeFocused();
      await p.keyboard.press('Escape');
      await p.keyboard.press('Escape');
    }
    expect((await file()).replace(/^mi_updated:.*$/m, '')).toBe(before.replace(/^mi_updated:.*$/m, ''));
  }, 'light');
});
