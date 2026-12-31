import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav, note, openNote } from './auroraHarness';
import { expect, journal, openJournal, test } from './harness';

test('I3, I5, I6 · board counts, names and undo announcement', async ({},info)=>{
  await desktop(info,async p=>{
    await nav(p).locator('[data-nav=kanban]').click();
    const board=main(p).locator('.mi-kanban');
    await board.locator('[data-kb-card=T-0501] [data-kb-grip]').press('Space');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('Enter');
    await expect(board.locator('.kb-live')).toContainText('이동했어요');
    await p.keyboard.press('Control+z');
    await expect(board.locator('[data-kb-column=todo] [data-kb-card=T-0501]')).toBeAttached();
    await expect(board.locator('.kb-live')).toContainText('되돌렸어요');
    await board.locator('[data-kb=settings]').click();
    const dialog=p.getByRole('dialog',{name:'열 설정'});
    await dialog.locator('[data-kb-config=doing] [data-wip]').fill('1');
    await dialog.getByText('적용',{exact:true}).click();
    await board.locator('[data-quick="3"]').click();
    const count=board.locator('[data-kb-head=doing] .kb-count');
    await expect(count).toHaveText('0개 표시 · 전체 2 / 1');
    await expect(count.locator('.warn')).toHaveText('전체 2 / 1');
  });
});

test('I7, I8 · global search and navigator commands work without a caret',async({},info)=>{
  await desktop(info,async p=>{
    await nav(p).locator('[data-nav=issues]').click();
    await expect(main(p).locator('.mi-issues, [data-issue-detail]').first()).toBeVisible();
    await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:find-body-all'));
    await expect(p.locator('.mi-find input').first()).toBeFocused();
    await p.keyboard.press('Escape');
    const folder=nav(p).locator('[data-node$="연구 개발"]').first();
    if(await folder.getAttribute('aria-expanded')==='false') await folder.click();
    for(const path of ['실험 노트.md','연구 개발']){
      const row=nav(p).locator('[data-node$="'+path+'"]').first();
      await row.click();
      if(path.endsWith('.md')) await expect(main(p).locator('.mi-note')).toBeVisible();
      await p.keyboard.press('F2');
      await expect(p.locator('.mi-page-rename:not(.mi-closing)')).toBeFocused();
      await p.keyboard.press('Escape');
      await row.press('Delete');
      await expect(p.getByRole('dialog',{name:'휴지통으로 옮기기'})).toBeVisible();
      await p.keyboard.press('Escape');
    }
  });
});

test('I9 · compact Structure keeps visible folds and the shortcuts',async({},info)=>{
  await desktop(info,async p=>{
    await nav(p).locator('[data-nav=structure]').click();
    await p.setViewportSize({width:960,height:600});
    const view=main(p).locator('.mi-structure');
    await expect(view.locator('[data-action=fold]').first()).toHaveCSS('opacity','1');
    await expect(view.locator('.hint')).toBeHidden();
    await view.locator('[data-structure-help]').click();
    await expect(view.locator('.hint')).toBeVisible();
    await expect(view.locator('.hint')).toContainText('하위 추가');
  });
});

test('I11 · creating a task changes the action to opening it',async({},info)=>{
  await desktop(info,async p=>{
    await nav(p).locator('[data-nav=today]').click();
    const day=main(p).locator('.jr-day.selected .le:visible').first();
    await day.click();
    await p.keyboard.press('Control+End');
    await p.keyboard.press('Enter');
    await p.keyboard.insertText('할 일 전환 확인');
    await p.keyboard.press('Control+Shift+Enter');
    await expect(p.locator('.mi-undo-toast:visible')).toContainText('만들었어요');
    await expect(main(p).locator('[data-cmd=promote]:visible').first()).toHaveAttribute('aria-label','할 일 열기');
  });
});

test('undo on the board never takes back writing in a note that is not on screen', async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    await openNote(p);
    await main(p).locator('.mi-note .le .le-t').last().click();
    await p.keyboard.press('End');
    await p.keyboard.insertText(' 회의 기록');
    const disk = () => readFile(join(vault,note),'utf8');
    await expect.poll(disk).toContain('회의 기록');
    for (const screen of ['issues','kanban','structure']) {
      await nav(p).locator('[data-nav='+screen+']').click();
      await expect(main(p).locator('.mi-kanban,.mi-structure,.mi-issues-scroll').first()).toBeVisible();
      await p.keyboard.press('Control+z');
      await p.waitForTimeout(500);
      expect(await disk()).toContain('회의 기록');
    }
  });
});

test('the selected day is the widest one in the week at laptop widths', async ({},info)=>{
  await desktop(info,async p=>{
    await openJournal(p,'week');
    for (const width of [1366,1440,1536,1920]) {
      await p.setViewportSize({width,height:900});
      const widths = () => journal(p).locator('.jr-days:not(.mi-ghost) .jr-day:visible').evaluateAll(days=>days.map(day=>
        ({on:day.classList.contains('selected'),w:day.getBoundingClientRect().width})));
      await expect.poll(async()=>{const all=await widths();return all.length === 7 && all.find(day=>day.on)!.w>=Math.max(...all.map(day=>day.w)) && Math.min(...all.map(day=>day.w))>=108;}).toBe(true);
      // The whole week stays on screen, so seven days share the width instead of keeping 139 px each.
      expect(await journal(p).locator('.jr-days:not(.mi-ghost):visible').first().evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    }
  });
});

test('Tab stays in the detail panel, so typing never replaces the selected journal line', async ({},info)=>{
  await desktop(info,async p=>{
    await openJournal(p,'day');
    await journal(p).locator('.jr-sheet:not(.mi-ghost) .jr-day.selected .le:visible').first().click();
    await p.keyboard.press('End');
    await p.keyboard.press('Shift+Home');
    await p.keyboard.press('Control+k');
    await p.keyboard.insertText('T-0501');
    await p.waitForTimeout(400);
    await p.keyboard.press('Enter');
    const peek = p.locator('.mi-peek');
    await expect(peek).toBeVisible();
    const seen = new Set<string>();
    for (const key of ['Shift+Tab','Tab']) for (let i=0;i<45;i++) {
      await p.keyboard.press(key);
      const [inside,name] = await p.evaluate(()=>[!!document.activeElement?.closest('.mi-peek'),document.activeElement?.outerHTML.slice(0,120) ?? '']);
      expect(inside,key+' '+i+' '+name).toBe(true);
      seen.add(String(name));
    }
    expect(seen.size).toBeGreaterThan(8);
    await p.keyboard.press('Escape');
    await expect(peek).toHaveCount(0);
  });
});
