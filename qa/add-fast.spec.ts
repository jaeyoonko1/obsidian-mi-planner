import { expect, test } from './harness';
import { main, nav } from './auroraHarness';
import { isolatedBoards, issueHashes, read } from './wp24-boardHelpers';

for (const screen of ['kanban', 'issues', 'structure', 'tasks']) {
  test(`빠른 연속 추가 · ${screen}`, async ({}, info) => {
    await isolatedBoards(info, async (page, vault) => {
      await nav(page).locator('[data-nav=' + screen + ']').click();
      const view = main(page);
      if (screen === 'tasks') await view.locator('.vh [data-a=add]').click();
      const scope = screen === 'kanban' ? view.locator('[data-kb-column=doing]').first()
        : screen === 'structure' ? view.locator('[data-structure-inline]') : view;
      if (screen === 'kanban' || screen === 'issues') await scope.locator('[data-inline-open]').click();
      const input = scope.locator('[data-inline-add] [data-inline-input=title]');
      await input.focus();
      const before = await issueHashes(vault);
      await page.evaluate(() => {
        const vault = window.app!.vault;
        const original = vault.create;
        const gate = new Promise<void>(resolve => {
          Object.assign(window, { releaseCreate: () => { vault.create = original; resolve(); } });
        });
        vault.create = async function(path, text, options) {
          if (path.startsWith('MI/이슈/')) await gate;
          return original.call(this, path, text, options);
        };
      });
      const titles = ['새 하위 하나', '새 하위 둘'];
      try {
        for (const title of titles) {
          await page.keyboard.insertText(title);
          await page.keyboard.press('Enter');
        }
        await page.keyboard.insertText('작성 중');
        await expect(input).toBeFocused();
        await expect(input).toHaveValue('작성 중');
        await expect(scope.locator('[data-inline-add][aria-busy=true]')).toHaveCount(1);
      } finally {
        await page.evaluate(() => (window as Window & {releaseCreate?:()=>void}).releaseCreate?.());
      }
      await expect.poll(async () => {
        const names = Object.keys(await issueHashes(vault)).filter(name => !(name in before));
        return Promise.all(names.map(async name =>
          /^title:\s*["']?(.+?)["']?\r?$/m.exec(await read(vault, 'MI/이슈/' + name))?.[1]));
      }).toEqual(titles);
      await expect(input).toHaveValue('작성 중');
      await expect(input).toBeFocused();
    });
  });
}
