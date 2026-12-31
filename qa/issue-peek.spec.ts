import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, nav, tick } from './auroraHarness';
import { expect, test } from './harness';

const key = (p: Page) => p.locator('.mi-issues:visible [data-issue-detail="T-0509"]');
const peek = (p: Page) => p.locator('.mi-peek');
const sidebar = (p: Page) => p.locator('.mod-right-split [data-type=mi-inspector]');

async function issues(p: Page) {
  await nav(p).locator('[data-nav=issues]').click();
  await expect(key(p)).toBeVisible();
}

test('WP42 issue detail, edit priority, links, focus and dismissal', async ({}, info) => {
  await desktop(info, async p => {
    await expect(sidebar(p)).toHaveCount(0);
    await issues(p);
    await p.evaluate(() => window.app!.workspace.rightSplit.collapse());
    await key(p).click();
    const panel = peek(p);
    await expect(panel.locator('.itop .mono')).toHaveText('T-0509');
    expect(await panel.evaluate(el => el.closest('.workspace-leaf-content') === window.app!.workspace.activeLeaf?.view.containerEl)).toBe(true);
    await expect(sidebar(p)).toHaveCount(0);
    expect(await p.evaluate(() => window.app!.workspace.rightSplit.collapsed)).toBe(true);
    await panel.locator('[data-panel-open=more]').click();
    await panel.locator('[data-action=source]').click({ trial: true });
    await panel.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
    await expect(panel).not.toHaveClass(/mi-closing/);
    await expect(panel.locator('[data-panel-pop=more]')).toBeVisible();
    await p.keyboard.press('Escape');
    await panel.locator('[data-panel-open=due]').click();
    await p.keyboard.press('Escape');
    await expect(panel.locator('[data-panel-pop=due]')).toBeHidden();
    await panel.locator('[data-panel-open=assignee]').click();
    await p.keyboard.press('Escape');
    await expect(panel.locator('[data-panel-pop=assignee]')).toBeHidden();
    await panel.locator('[data-action=step]').first().click();
    await panel.locator('[data-action=back]').click();
    await expect(panel.locator('.itop .mono')).toHaveText('T-0509');
    await p.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(key(p)).toBeFocused();
    await key(p).click();
    await p.locator('.mi-peek-scrim').click({ position: { x: 10, y: 10 } });
    await expect(panel).toHaveCount(0);
    await expect(key(p)).toBeFocused();
    await key(p).click();
    await panel.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(panel).toHaveCount(0);
    await key(p).click();
    const title = panel.locator('[data-input=title]');
    await title.fill('합성 상세 저장');
    await title.press('Enter');
    await expect(p.locator('.mi-issues tr[data-issue=T-0509]')).toContainText('합성 상세 저장');
    await p.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(key(p)).toBeFocused();
  });
});

test('WP42 sidebar fallback, live dock, rapid reopen and document replacement', async ({}, info) => {
  await desktop(info, async p => {
    await issues(p);
    await p.evaluate(() => window.app!.commands.executeCommandById('mi-planner:right'));
    const dock = p.locator('.mod-right-split .mi-native-inspector');
    await expect(dock).toBeVisible();
    await p.evaluate(async () => {
      const ws = window.app!.workspace;
      ws.setActiveLeaf(ws.getLeavesOfType('mi-nav')[0], { focus: true });
      const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as { host: import('../plugin/src/host').NativeHost };
      await plugin.host.open('inspector', 'T-0510');
    });
    await expect(dock.locator('.itop .mono')).toHaveText('T-0510');
    await expect(p.locator('[data-type=mi-issues] .mi-peek .itop .mono')).toHaveText('T-0510');
    expect(await key(p).evaluate(el => {
      document.querySelector<HTMLButtonElement>('.mi-peek-close')!.click();
      el.click();
      return document.querySelectorAll('.mi-peek').length;
    })).toBe(1);
    await expect(peek(p).locator('.itop .mono')).toHaveText('T-0509');
    await expect(dock.locator('.itop .mono')).toHaveText('T-0509');
    await p.evaluate(() => window.app!.workspace.getLeavesOfType('mi-issues')[0].setViewState({ type: 'empty' }));
    await expect(peek(p)).toHaveCount(0);
  });
});

for (const theme of ['light', 'dark']) {
  test('WP42 split pane and kanban · ' + theme, async ({}, info) => {
    await desktop(info, async p => {
      await issues(p);
      const capture = async (name: string) => {
        await expect(peek(p).locator('[data-inspector-memo] .le')).toBeVisible();
        await expect(p.locator('.notice:visible')).toHaveCount(0, { timeout: 12000 });
        await tick(p);
        await p.mouse.move(10, 10);
        await p.screenshot({ path: join(repo, 'qa/screens/WP-42', name + '-' + theme + '.png'), scale: 'css', animations: 'disabled' });
      };
      await key(p).click();
      await capture('issue');
      await p.keyboard.press('Escape');
      await expect(peek(p)).toHaveCount(0);
      await p.evaluate(async () => {
        const ws = window.app!.workspace;
        const right = ws.createLeafBySplit(ws.activeLeaf!, 'vertical');
        await right.setViewState({ type: 'mi-kanban', active: true });
      });
      const card = p.locator('.mi-kanban [data-kb-field=key]').first();
      await expect(card).toBeVisible();
      await key(p).click();
      await capture('split');
      const left = p.locator('.workspace-leaf-content[data-type=mi-issues]:visible');
      const bounds = (await left.boundingBox())!;
      const panel = (await left.locator('.mi-peek').boundingBox())!;
      expect(Math.abs(panel.width - Math.min(880, bounds.width - 48))).toBeLessThan(1);
      expect(Math.abs(panel.x - bounds.x - (bounds.width - panel.width) / 2)).toBeLessThan(1);
      expect(Math.abs(panel.y - bounds.y - bounds.height * .08)).toBeLessThan(1);
      expect(panel.height).toBeLessThanOrEqual(bounds.height * .84 + 1);
      const id = await card.textContent();
      await card.click();
      await expect(p.locator('[data-type=mi-kanban] .mi-peek .itop .mono')).toHaveText(id!);
      await expect(peek(p)).toHaveCount(1);
      await expect(sidebar(p)).toHaveCount(0);
      await p.keyboard.press('Escape');
      await expect(peek(p)).toHaveCount(0);
      await p.evaluate(async () => {
        const ws = window.app!.workspace;
        const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as { host: import('../plugin/src/host').NativeHost };
        const opening = plugin.host.open('inspector', 'S-28JT97');
        ws.setActiveLeaf(ws.getLeavesOfType('mi-issues')[0], { focus: true });
        await opening;
      });
      await expect(p.locator('[data-type=mi-kanban] .mi-peek .mi-step-path')).toBeVisible();
      await p.evaluate(() => window.app!.workspace.getLeavesOfType('mi-kanban')[0].detach());
      await expect(peek(p)).toHaveCount(0);
    }, theme);
  });
}
