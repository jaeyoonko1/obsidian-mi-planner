import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const journalPath = 'MI/일지/2026/2026-12-15.md';

test('journal input belongs to the visible menu, dialog or editor even on the first key', async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const key = (k:string)=>p.keyboard.press(k);
    const editor = main(p).locator('.jr-day.selected .le:visible');
    const read = ()=>readFile(join(vault,journalPath),'utf8');
    const before = await read();
    const line = editor.locator('.le-t').first();
    await line.click();
    await key('End');
    await line.click({button:'right'});
    await key('Backspace');
    await key('Delete');
    await p.keyboard.insertText('가려진 글');
    await key('Escape');
    await expect(editor).not.toContainText('가려진 글');
    await line.click();
    await key('Alt+n');
    await p.keyboard.insertText('바로 입력');
    await expect(p.locator('dialog[open] [name=title]')).toHaveValue('바로 입력');
    await key('Escape');
    await nav(p).locator('[data-nav=tasks]').click();
    await expect(main(p).locator('#tl2')).toBeVisible();
    expect(await read()).toBe(before);
    await nav(p).locator('[data-nav=today]').click();
    await p.keyboard.type('immediate');
    await expect.poll(read).toContain('immediate');
    await key('Control+Shift+Enter');
    await p.keyboard.type('whileSaving');
    await expect.poll(read).toContain('immediatewhileSaving [[');
  });
});

test('a reopened line moves with no phantom newline, a task unlinks and reconnects by ID', async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const editor = main(p).locator('.jr-day.selected .le:visible');
    const read = ()=>readFile(join(vault,journalPath),'utf8');
    const key = (k:string)=>p.keyboard.press(k);
    const files = async ()=>(await readdir(join(vault,'MI/이슈'))).sort();
    const menu = p.locator('.menu:visible .menu-item');
    const reopen = async ()=>{
      await nav(p).locator('[data-nav=tasks]').click();
      await expect(main(p).locator('#tl2')).toBeVisible();
      await nav(p).locator('[data-nav=today]').click();
      await expect(editor).toBeFocused();
    };
    await editor.locator('.le-t').last().click();
    await key('Control+End');
    await key('Enter');
    await p.keyboard.insertText('단독 줄');
    await expect.poll(read).toMatch(/단독 줄$/);
    const before = await read();
    const row = editor.locator('.le-l').filter({hasText:'단독 줄'});
    const line = row.locator('.le-t');
    await reopen();
    await reopen();
    await line.click({button:'right'});
    await menu.filter({hasText:'다음 날로 옮기기'}).click();
    const destination = ()=>readFile(join(vault,'MI/일지/2026/2026-12-16.md'),'utf8').catch((error:NodeJS.ErrnoException)=>{
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    await expect.poll(destination).toContain('단독 줄');
    expect(await read()).not.toContain('단독 줄');
    await p.locator('.mi-undo-toast:visible').filter({hasText:'다음 날로 옮기기'}).locator('button').click();
    await expect.poll(read).toBe(before);
    await expect.poll(destination).toBeNull();
    await line.click();
    await key('Control+Shift+Enter');
    const chip = row.locator('.tchip');
    // Undo of the task while its issue is still being written must act on the task.
    await key('Home');
    await key('Backspace');
    await expect(chip).toHaveCount(0);
    await expect(p.locator('.notice:visible').filter({hasText:'이슈는 할 일 목록에 남아 있어요'})).toBeVisible();
    await key('Control+Shift+Enter');
    await expect(chip).toHaveText(/^T-\d+$/);
    const id = await chip.innerText();
    const ids = await files();
    for (const method of ['Backspace','cycle','menu']) {
      await line.click();
      await key('Home');
      if (method === 'menu') {
        await line.click({button:'right'});
        // 10 until 0.8.27. 0.8.28 added 위로 옮기기 and 아래로 옮기기.
        expect(await menu.count()).toBeLessThanOrEqual(11);
        expect((await menu.allTextContents()).slice(0,6)).toEqual(['완료','할 날','납기','상세 열기','다음 날로 옮기기','할 일 풀기']);
        await menu.filter({hasText:'할 일 풀기'}).click();
      } else if (method === 'cycle') {
        for (let i=0;i<4;i++) await key('Control+1');
      } else await key(method);
      await expect(chip).toHaveCount(0);
      await expect(p.locator('.notice:visible').filter({hasText:'이슈는 할 일 목록에 남아 있어요'})).toBeVisible();
      await expect.poll(read).not.toContain(id);
      await reopen();
      await line.click();
      await key('Control+Shift+Enter');
      await expect(chip).toHaveText(id);
      await expect(p.getByRole('button',{name:'이슈도 지우기'})).toHaveCount(0);
      expect(await files()).toEqual(ids);
    }
    await line.click();
    await key('Home');
    await key('Backspace');
    await p.getByRole('button',{name:'이슈도 지우기'}).click();
    await expect.poll(files).not.toContain(id+'.md');
    await p.locator('.mi-undo-toast:visible').filter({hasText:id+' 이슈를 휴지통으로'}).locator('button').click();
    await expect.poll(files).toContain(id+'.md');
    expect(await read()).toContain('단독 줄');
  });
});

test('a task menu undo must not edit an invisible journal behind a filtered list',async({},info)=>{
  await desktop(info,async (p,vault)=>{
    const line=main(p).locator('.jr-day.selected .le-l').filter({hasText:'T-0509'}).locator('.le-t');
    const journal=()=>readFile(join(vault,journalPath),'utf8');
    const issue=()=>readFile(join(vault,'MI/이슈/T-0509.md'),'utf8');
    const original=await issue();
    await line.click({button:'right'});
    await p.locator('.menu:visible .menu-item').filter({hasText:/^완료$/}).click();
    const undo=p.locator('.mi-undo-toast:visible').filter({hasText:'T-0509 할 일을 변경했어요'}).locator('button');
    await expect(undo).toBeVisible();
    const edited=await issue(), saved=await journal();
    expect(edited).not.toBe(original);
    await nav(p).locator('[data-nav=tasks]').click();
    await main(p).locator('#tq').fill('결과 없는 필터');
    await expect(main(p).locator('#tl2 [data-iss]')).toHaveCount(0);
    await undo.click();
    await expect(p.locator('.mi-notices')).toContainText('작업한 일지를 열고 다시 시도하세요.');
    expect(await issue()).toBe(edited);
    expect(await journal()).toBe(saved);
    await nav(p).locator('[data-nav=today]').click();
    await line.click();
    await p.keyboard.press('Control+z');
    await expect.poll(issue).toBe(original);
  });
});

test('carry dates and the scope of task totals stay explicit',async({},info)=>{
  await desktop(info,async p=>{
    const list=main(p).locator('.jr-pane');
    if (!await list.isVisible()) await main(p).locator('[data-jr-todo]').click();
    const row=list.locator('.today-task[data-planned]:visible').filter({has:p.locator('time[data-carry]')}).first();
    const day=await row.getAttribute('data-planned');
    const date=day!.split('-').slice(1).map(Number).join('/');
    await expect(row.locator('time[data-carry]')).toHaveText(date);
    expect(await row.getAttribute('aria-label')).toContain('이월 '+date);
    const summary=await list.locator('[data-group=today] .today-section').innerText();
    await nav(p).locator('[data-nav=tasks]').click();
    await expect(main(p).locator('.vh .sub')).toContainText('나와 미지정 · '+summary);
    for (const [key,label] of [['today','오늘'],['over','지남']]) {
      const filter=main(p).locator('[data-f='+key+']');
      await expect(filter).toContainText(label);
      await expect(main(p).locator('.vh .sub')).toContainText(label+' '+await filter.locator('.n').innerText());
    }
  });
});

test('the empty journal hint works at a writing caret',async({},info)=>{
  await withIsolatedVault('MI-Loop4-Empty',info,async dir=>{
    await copyBuiltPlugin(dir);
    await writeFile(join(dir,'.obsidian/community-plugins.json'),JSON.stringify(['mi-planner']));
    await writeFile(join(dir,'.obsidian/plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,start:'today'}));
  },async p=>{
    await p.setViewportSize({width:1440,height:900});
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(p);
    const editor=main(p).locator('.jr-day.selected .le:visible');
    await expect(editor).toBeFocused();
    await expect(main(p).locator('.today-empty')).toContainText('Alt+N');
    await p.keyboard.press('Alt+n');
    await p.keyboard.insertText('새 항목');
    await expect(p.locator('dialog[open] [name=title]')).toHaveValue('새 항목');
    await p.keyboard.press('Escape');
    await expect(editor).not.toContainText('새 항목');
  });
});
