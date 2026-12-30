import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, journal, openJournal, test } from './harness';

test('G2 G3 G7 · a short slash list fits below, both copies have one confirmation', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await p.setViewportSize({width:1440,height:900});
    await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:new-note'));
    await p.locator('.modal-content input[aria-label="노트 제목"]').fill('간격 시험');
    await p.keyboard.press('Enter');
    const editor = main(p).locator('.mi-note .le:visible').first();
    await editor.click();
    for (let i=0;i<9;i++) {
      await p.keyboard.insertText('본문 '+i);
      await p.keyboard.press('Enter');
    }
    await p.keyboard.insertText('/');
    const menu = p.locator('.mi-slash:visible');
    await expect(menu).toBeVisible();
    const line = (await editor.locator('.le-t').last().boundingBox())!;
    await expect.poll(async ()=>(await menu.boundingBox())!.y).toBeGreaterThanOrEqual(line.y+line.height);
    await p.keyboard.insertText('표');
    await p.keyboard.press('Enter');
    const file = join(vault,'MI/노트/간격 시험.md');
    await expect.poll(()=>readFile(file,'utf8')).toMatch(/본문 8\r?\n\r?\n\|/);
    await editor.locator('.le-t').first().click();
    await p.keyboard.insertText('내 변경');
    await appendFile(file,'\n밖에서 변경');
    await main(p).getByText('둘 다 남기기',{exact:true}).click();
    const notice = p.locator('.mi-notices .notice:visible');
    await expect(notice).toContainText('두 글을 모두 남겼어요');
    await expect(notice).toHaveCount(1);
    expect(await readFile(file,'utf8')).toContain('밖에서 변경');
    await notice.getByText('열기',{exact:true}).click();
    await expect(main(p).locator('.mi-note:visible')).toContainText('내 변경');
  });
});

test('G5 G6 G8 · accurate properties, plain title, journal caret stays clear', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await writeFile(join(vault,'MI/이슈/T-9555.md'),'---\nmi_type: issue\nmi_id: T-9555\ntitle: [broken\nstatus: todo\nlevel: issue\n---\n');
    await p.locator('.mi-status:visible').getByText(/못 읽은 파일/).click();
    await expect(p.locator('dialog[open]')).toContainText(/T-9555.md · (4|2~6)행/);
    await p.keyboard.press('Escape');
    await nav(p).locator('[data-nav=issues]').click();
    await main(p).locator('[data-issue-detail=T-0511]').click();
    const mention = p.locator('.mi-peek:visible [data-action=journal]').first();
    await expect(mention).toContainText('임계값');
    await expect(mention).not.toContainText('[[');
    await p.keyboard.press('Escape');
    await openJournal(p,'day');
    const editor = journal(p).locator('.jr-day.selected .le:visible');
    await editor.locator('.le-t').last().click();
    await p.keyboard.press('End');
    for (let i=0;i<38;i++) await p.keyboard.press('Enter');
    await p.keyboard.insertText('- 간격 시험');
    await p.mouse.move(50,100);
    await p.keyboard.press('Control+Shift+Enter');
    const notice = p.locator('.mi-notices .notice:visible').last();
    await expect(notice).toContainText('되돌리기');
    const row = editor.locator('.le-l').filter({hasText:'간격 시험'}).last();
    await expect(row.locator('.tchip')).toBeAttached();
    await expect.poll(async ()=>{
      const r = (await row.boundingBox())!, n = (await notice.boundingBox())!;
      return n.y+n.height <= r.y || r.y+r.height <= n.y;
    }).toBe(true);
    const id = await row.locator('.tchip').getAttribute('data-issue');
    expect(await readFile(join(vault,'MI/이슈',id+'.md'),'utf8')).toMatch(/^title: "?- 간격 시험/m);
  });
});
