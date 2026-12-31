import { join } from 'node:path';
import { desktop, main, nav, tick } from './auroraHarness';
import { expect, test } from './harness';
import { repo } from '../tools/vault-fixtures.mjs';

for (const theme of ['light', 'dark']) {
  test('issue screens · native menus, hit areas and layout · ' + theme, async ({}, info) => {
    await desktop(info, async p => {
      const view = main(p);
      const open = async (name: string) => {
        await nav(p).locator('[data-nav=' + name + ']').click();
        await expect(p.locator('.mod-root [data-type=mi-' + name + ']:visible').first()).toBeVisible();
        await tick(p);
      };
      const shot = async (name: string) => {
        await tick(p);
        await p.screenshot({ path: join(repo, 'qa/screens/WP-86', name + '-' + theme + '.png'), scale: 'css' });
      };
      await open('kanban');
      await expect(view.locator('[data-kb-head] .mi-ring')).toHaveCount(4);
      const plain = view.locator('.kb-card:not(:has(.kb-meta))').first();
      const full = view.locator('.kb-card:has(.kb-meta)').first();
      await expect(plain).toBeVisible();
      await expect(view.locator('.kb-card [data-mi-level-icon] svg').first()).toBeVisible();
      expect((await full.boundingBox())!.height).toBeGreaterThan((await plain.boundingBox())!.height);
      await shot('kanban');
      await view.locator('[data-kb=settings]').click();
      await expect(view.locator('[data-kb-config] input[type=checkbox]').first()).toBeVisible();
      await shot('kanban-columns');
      await p.keyboard.press('Escape');

      await open('issues');
      const columns = view.locator('[data-issues=columns]');
      await expect(view.locator('tr[data-issue]').first()).toBeVisible();
      for (const key of ['project','product','title']) {
        expect((await view.locator('[data-issue-head=' + key + ']').boundingBox())!.width).toBeGreaterThanOrEqual(key === 'title' ? 320 : 120);
      }
      await columns.click();
      const menu = p.locator('.menu:visible').last();
      await expect(menu.locator('.menu-item-title')).toHaveText(['번호','제목','상태','납기','담당자','요청자','우선순위','표시','라벨','프로젝트','제품','생성','수정']);
      await shot('issue-columns');
      await menu.getByText('담당자', { exact: true }).click();
      await expect(view.locator('[data-issue-head=assignee]')).toBeHidden();
      await open('tasks');
      const count = await view.locator('[data-f=open] .n').innerText();
      await expect(view.locator('.vh .sub')).toContainText('열림 ' + count + '개');
      await expect(view.locator('#tl2 [data-a=toggle]').first()).toHaveAccessibleName(/^T-\d+ 완료$/);
      await shot('tasks');
      await open('issues');
      await expect(view.locator('[data-issue-head=title]')).toBeVisible();
      await expect(view.locator('[data-issue-head=assignee]')).toBeHidden();
      await columns.click();
      await menu.getByText('담당자', { exact: true }).click();
      await expect(view.locator('[data-issue-head=assignee]')).toBeVisible();

      await open('structure');
      const fold = view.locator('button.tw[aria-expanded=true]').first();
      await expect(fold).toBeVisible();
      const rect = (await fold.boundingBox())!;
      await p.mouse.click(rect.x + rect.width / 2 - 11, rect.y + rect.height / 2 - 11);
      await expect(view.locator('button.tw').first()).toHaveAttribute('aria-expanded','false');
      await view.locator('button.tw').first().click();
      await view.locator('[data-action=columns]').click();
      await expect(view.getByText('너비(px)', {exact:true})).toBeVisible();
      const xs = await view.locator('[data-column] input[type=number]').evaluateAll(nodes=>nodes.map(e=>e.getBoundingClientRect().left));
      expect(xs.length).toBeGreaterThan(2);
      expect(new Set(xs).size).toBe(1);
      await shot('structure-columns');
      await p.keyboard.press('Escape');
      await p.setViewportSize({width: 1000, height: 768});
      await expect(view.locator('.mi-structure > .hint')).toBeHidden();
      await view.locator('[data-structure-help]').click();
      await expect(view.locator('.mi-structure > .hint')).toBeVisible();
      await p.setViewportSize({width: 1440, height: 900});
      await open('evaluation');
      await expect(view.locator('.eval-hero')).toBeVisible();
      await shot('evaluation');
      await expect(view.locator('.eval-list .estate button')).toHaveText('평가 만들기');
      await view.locator('.eval-list .estate button').click();
      await expect(view.locator('.sheet')).toContainText('평가 만들기');
    }, theme);
  });
}
