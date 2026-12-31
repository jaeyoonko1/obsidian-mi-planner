import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

test('M safety · closing a Plan with the keyboard flushes a valid cell without a blur event', async ({}, info) => {
  await desktop(info, async p => {
    const plan = nav(p).locator('[data-plan]').filter({hasText:'R12B'});
    await plan.click();
    const cell = main(p).locator('.grr[data-step] .c-name').first();
    await cell.dblclick();
    await p.keyboard.insertText('CloseDraft');
    await p.keyboard.press('Control+w');
    await expect(cell).toHaveCount(0);
    await p.waitForTimeout(800);
    await plan.click();
    await expect(cell).toHaveText('CloseDraft');
  });
});

test('M safety · direct typing preserves order and repeated undo cannot replay the inverse write', async ({}, info) => {
  await desktop(info, async p => {
    await nav(p).locator('[data-plan]').filter({hasText:'R12B'}).click();
    const cell = main(p).locator('.grr[data-step] .c-name').first();
    const before = await cell.innerText();
    await cell.click();
    await p.keyboard.type('Alpha');
    await p.keyboard.press('Enter');
    await expect(cell).toHaveText('Alpha');
    await p.waitForTimeout(800);
    await main(p).locator('[data-a=undo-cell]').click();
    await p.waitForTimeout(800);
    await p.keyboard.press('Control+z');
    await expect(cell).toHaveText(before);
    await p.keyboard.press('Control+Shift+z');
    await expect(cell).toHaveText('Alpha');
  });
});

test('M1 M3 · immediate arrows enter the active board, WIP survives text search', async ({}, info) => {
  await desktop(info, async p => {
    await nav(p).locator('[data-nav=kanban]').click();
    await p.keyboard.press('ArrowDown');
    const board = main(p).locator('.mi-kanban');
    await expect(board.locator('[data-kb-column=todo] [data-kb-grip]').nth(1)).toBeFocused();
    await board.locator('[data-kb=settings]').click();
    await p.locator('dialog[open] [data-kb-config=doing] [data-wip]').fill('1');
    await p.locator('dialog[open]').getByText('적용',{exact:true}).click();
    const search = board.locator('.mi-filter-basic input');
    await expect(p.locator('dialog[open]')).toHaveCount(0);
    await search.fill('T-0509');
    await expect(board.locator('[data-kb-head=doing] .kb-count')).toHaveText('1개 표시 · 전체 2 / 1');
    await expect(search).toBeFocused();
    await nav(p).locator('[data-nav=structure]').click();
    await p.keyboard.press('ArrowDown');
    await expect(main(p).locator('.mi-structure .st')).toBeFocused();
    await expect(main(p).locator('.str.cur')).toHaveCount(1);
    await nav(p).locator('[data-plan]').filter({hasText:'R12B'}).click();
    await p.keyboard.press('ArrowDown');
    await expect(main(p).locator('.gr')).toBeFocused();
    await expect(main(p).locator('.grr[data-step] .cell.act')).toHaveCount(1);
    await p.keyboard.press('Control+k');
    await p.keyboard.insertText('주간 보고');
    await expect(p.locator('.mi-palette [data-result="0"]')).toContainText('주간 보고로 모으기');
    const headings = await p.locator('.mi-palette .pg').allTextContents();
    expect(new Set(headings).size).toBe(headings.length);
    await expect(p.locator('.mi-palette input')).toBeFocused();
  });
});

test('M5 M6 · checkboxes stay put and the default issue columns fit', async ({},info) => {
  await desktop(info,async p=>{
    await p.setViewportSize({width:1440,height:900});
    await nav(p).locator('[data-nav=issues]').click();
    const scroll=main(p).locator('.mi-issues-scroll');
    const first=scroll.locator('tbody input[type=checkbox]').first();
    await first.click({trial:true});
    const before=(await first.boundingBox())!.y;
    await first.check();
    expect(Math.abs((await first.boundingBox())!.y-before)).toBeLessThan(1);
    expect(await scroll.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await scroll.locator('[data-inline-field=due]').evaluateAll(cells =>
      cells.every(cell => cell.scrollWidth <= cell.clientWidth + 1))).toBe(true);
  });
});

test('M7 · a manual Step is immediately visible and undone in one operation', async ({},info) => {
  await desktop(info,async p=>{
    await nav(p).locator('[data-plan]').filter({hasText:'R12B'}).click();
    await main(p).getByRole('button',{name:'Step 추가',exact:true}).click();
    const box=p.getByRole('dialog',{name:'Step 추가'});
    await box.getByLabel('Step 코드').fill('991001');
    await box.getByLabel('이름').fill('직접 추가 시험');
    await box.getByRole('button',{name:'추가',exact:true}).click();
    const row=main(p).locator('.grr[data-step]').filter({hasText:'직접 추가 시험'});
    await expect(row).toHaveCount(1);
    await p.locator('.mi-plan .toast.show button').click();
    await expect(row).toHaveCount(0);
  });
});

test('M6 · apply one field immediately, undo, trash and restore the selected issues', async ({},info) => {
  await desktop(info,async (p,root)=>{
    await nav(p).locator('[data-nav=issues]').click();
    const view = main(p).locator('.mi-issues');
    const ids = ['T-0509','T-0510'];
    const read = () => Promise.all(ids.map(id => readFile(join(root,'MI/이슈',id+'.md'),'utf8').catch(() => '')));
    const before = await read();
    for (const field of ['planned','trash']) {
      for (const id of ids) await view.locator('[data-issue-pick='+id+']').check();
      await view.locator('[data-issues=bulk]').click();
      await view.locator('[data-quick-field='+field+']').click();
      // Tomorrow, because T-0509 and T-0510 may already be planned for today.
      const value = view.locator('[data-quick-values] button').nth(field === 'planned' ? 1 : 0);
      const date = await value.getAttribute('data-quick-value');
      await value.click();
      const undo = main(p).locator('.toast.show button');
      await expect(undo).toBeVisible();
      if (field === 'planned') for (const file of await read()) expect(file).toMatch(new RegExp('planned: ["\']?'+date));
      else for (const id of ids) await expect(view.locator('[data-issue-pick='+id+']')).toHaveCount(0);
      await undo.click();
      await expect.poll(read).toEqual(before);
    }
    await view.locator('[data-issue-pick=T-0502]').check();
    await view.locator('[data-issues=bulk]').click();
    await view.locator('[data-quick-field=trash]').click();
    await expect(view.locator('[data-quick-values]')).toContainText('T-0503');
    await expect(view.locator('[data-quick-value=trash]')).toHaveText('7건 휴지통으로 옮기기');
    await view.locator('[data-quick-value=trash]').click();
    await expect(view.locator('[data-issue-pick=T-0503]')).toHaveCount(0);
    await main(p).locator('.toast.show button').click();
    await expect(view.locator('[data-issue-pick=T-0503]')).toHaveCount(1);
    const text = view.locator('.mi-filter-basic input');
    await text.fill('T-0509');
    await view.locator('[data-if=new]').click();
    await view.getByLabel('필터 이름').fill('매일 확인');
    await view.locator('[data-saved-edit] [type=submit]').click();
    await view.locator('[data-if=reset]').click();
    await expect(text).toHaveValue('');
    await view.locator('[data-if=library]').click();
    await view.getByRole('button',{name:'매일 확인'}).click();
    await expect(text).toHaveValue('T-0509');
    await expect(view.locator('tbody [data-issue]')).toHaveCount(1);
  });
});
