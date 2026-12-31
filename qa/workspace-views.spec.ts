import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { main, nav, tick } from './auroraHarness';
import { expect, test } from './harness';
import { boardUI, child, isolatedBoards, issueHashes, personalParent, read } from './wp24-boardHelpers';

for (const theme of ['light','dark'] as const) {
  test('표 너비 · 미분류 · 새 노트 · 칸반 이동 · ' + theme, async ({},info) => {
    const path = 'MI/이슈/' + child + '.md';
    await isolatedBoards(info, async (page,vault) => {
      const ui = boardUI(page);
      const sidebar = nav(page);
      const view = main(page);
      const capture = async (name:string) => {
        for (const [width,height] of [[1440,900],[1040,800]]) {
          await page.setViewportSize({width,height});
          await tick(page);
          await page.screenshot({path:join(repo,'qa/screens/WP-88',name+'-'+theme+'-'+width+'x'+height+'.png')});
        }
        await page.setViewportSize({width:1440,height:900});
      };
      const resize = async (selector:string) => {
        const grip = view.locator(selector+' [data-resize-column="0"]');
        await grip.scrollIntoViewIfNeeded();
        const before = await grip.evaluate(e=>e.parentElement!.getBoundingClientRect().width);
        const box = (await grip.boundingBox())!;
        const x=box.x+box.width/2, y=box.y+box.height/2;
        await page.mouse.move(x,y);
        await page.mouse.down();
        await page.mouse.move(x+60,y,{steps:6});
        await page.mouse.up();
        await expect.poll(()=>grip.evaluate(e=>e.parentElement!.getBoundingClientRect().width)).toBeGreaterThan(before+55);
        await grip.dblclick();
        await expect.poll(()=>grip.evaluate(e=>e.parentElement!.getBoundingClientRect().width)).toBeLessThan(before+55);
      };

      const original = await issueHashes(vault);
      await ui.structure();
      const group = ui.tree.locator('[data-group=":unclassified"] button');
      await expect(group).toContainText('미분류');
      if (await group.getAttribute('aria-expanded')==='false') await group.click();
      await resize('.sth');
      const query = ui.tree.locator('[data-board-search]');
      await query.fill(child);
      await expect(ui.rows).toHaveCount(1);
      await expect(group).toContainText('1');
      await capture('unclassified');
      await query.fill('');
      await expect(ui.row(personalParent)).toBeVisible();
      await tick(page);
      expect(await issueHashes(vault)).toEqual(original);
      // Both rows must fit: Playwright scrolls to the target after pressing the mouse, which grabs another row.
      await page.setViewportSize({width:1440,height:1100});
      await ui.drag(child,personalParent);
      await page.setViewportSize({width:1440,height:900});
      await expect.poll(()=>read(vault,path)).toContain('[['+personalParent+']]');
      await ui.tool('undo').click();
      await expect.poll(()=>issueHashes(vault)).toEqual(original);

      await sidebar.locator('[data-nav=issues]').click();
      const sort = view.locator('[data-issue-head=key]');
      await expect(sort).toHaveAttribute('aria-sort','none');
      await resize('.mi-issues thead');
      await expect(sort).toHaveAttribute('aria-sort','none');
      await capture('issue-columns');
      await sidebar.locator('[data-plan]').first().click();
      await expect(view.locator('.grr[data-step]').first()).toBeVisible();
      await resize('.grh');
      await capture('plan-columns');

      await page.mouse.move(500,400);
      await expect(sidebar.locator('[data-action=newnote]')).toHaveCSS('opacity','1');
      await expect(sidebar.locator('[data-action=newpage]')).toHaveCSS('opacity','1');
      await sidebar.locator('[data-action=newnote]').click();
      const title = view.locator('[data-note-title]');
      await expect(title).toBeFocused();
      await expect(title).toHaveValue('');
      await capture('new-note');
      await page.keyboard.insertText('합성 제목');
      await page.keyboard.press('Enter');
      const body = view.locator('.le[contenteditable=true]').first();
      await expect(body).toBeFocused();
      await page.keyboard.insertText('합성 본문');
      await expect.poll(()=>read(vault,'MI/노트/합성 제목.md').catch(()=>'' )).toContain('합성 본문');
      await sidebar.locator('[data-action=newnote]').click();
      await expect(title).toBeFocused();
      const empty = await title.getAttribute('placeholder');
      await sidebar.locator('[data-action=newpage]').click();
      const dialog = page.locator('dialog.mi-page-dialog[open]');
      await expect(dialog.locator('[data-choice=kind][value=html]')).toBeVisible();
      await expect(dialog.locator('[data-choice=kind][value=note]')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await sidebar.locator('[data-nav=kanban]').click();
      await expect.poll(()=>read(vault,'MI/노트/'+empty+'.md')).toContain('mi_type');
      const cards = view.locator('[data-kb-column=todo] [data-kb-card]');
      const first = cards.first().locator('[data-kb-grip]');
      await first.click({modifiers:['Control']});
      await cards.nth(1).locator('[data-kb-grip]').click({modifiers:['Control']});
      const box = (await first.boundingBox())!;
      const target = (await cards.nth(2).boundingBox())!;
      await page.mouse.move(box.x+4,box.y+4);
      await page.mouse.down();
      try {
        await page.mouse.move(target.x+30,target.y+10,{steps:8});
        await expect(view.locator('.kb-lift .kb-drag-count')).toHaveText('2개');
        await expect(view.locator('.kb-source')).toHaveCount(2);
        await expect(view.locator('[data-drop]')).toHaveCount(1);
        await capture('kanban-drag');
        await page.keyboard.press('Escape');
        await expect(view.locator('.kb-source,.kb-lift,[data-drop]')).toHaveCount(0);
      } finally { await page.mouse.up(); }
      expect(await issueHashes(vault)).toEqual(original);
    },{theme,seed:async vault=>{
      const before = await read(vault,path);
      expect(before).toContain('[['+personalParent+']]');
      await writeFile(join(vault,path),before.replace(/^parent:.*$/m,'parent: ""'));
    }});
  });
}
