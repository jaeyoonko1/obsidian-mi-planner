import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, nav, main } from './auroraHarness';
import { expect, journal, openJournal, test } from './harness';

test('loop2 · Alt+N returns to the editor, and repeated task entry stays in the list', async ({}, info) => {
  await desktop(info, async p => {
    await openJournal(p,'day');
    const editor = journal(p).locator('.jr-day.selected .le:visible');
    await editor.click();
    await p.keyboard.press('Alt+n');
    await expect(p.locator('dialog.mi-page-dialog input[name=title]')).toBeFocused();
    await p.keyboard.press('Escape');
    await expect(editor).toBeFocused();
    await nav(p).locator('[data-nav=tasks]').click();
    const box = main(p).locator('#tl2');
    await box.focus();
    await p.keyboard.press('j');
    const selection = await box.locator('.sel').getAttribute('data-iss');
    await p.keyboard.press('n');
    const input = main(p).locator('[data-inline-add] [data-inline-input=title]');
    for (const title of ['첫 번째 작업','두 번째 작업']) {
      await expect(input).toBeFocused();
      await p.keyboard.insertText(title);
      await p.keyboard.press('Enter');
      await expect(input).toHaveValue('');
      await expect(box).toContainText(title);
    }
    await p.keyboard.press('Escape');
    await expect(input).toBeHidden();
    await expect(box.locator('.sel')).toHaveAttribute('data-iss',selection!);
    await main(p).locator('[data-a=add]').click();
    await expect(input).toBeFocused();
  });
});

test('loop2 · collect twice without overwriting, compare, restore and undo', async ({}, info) => {
  await desktop(info, async (p, root) => {
    await openJournal(p,'week');
    await journal(p).locator('[data-jr-report]').click();
    const note = main(p).locator('.mi-note .le:visible').first();
    await expect(note).toBeFocused();
    await p.keyboard.insertText('내 기록');
    const folder = join(root,'MI/노트/주간 보고');
    const original = join(folder,(await readdir(folder)).find(name=>name.endsWith('.md'))!);
    await expect.poll(()=>readFile(original,'utf8')).toContain('내 기록');
    const saved = await readFile(original,'utf8');
    await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:history'));
    const panel = p.locator('dialog.mi-history[open]');
    await expect(panel.locator('.mi-changed').first()).toBeVisible();
    await panel.getByText('이 글로 되돌리기').click();
    await expect.poll(()=>readFile(original,'utf8')).not.toContain('내 기록');
    await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:undo'));
    await expect.poll(()=>readFile(original,'utf8')).toBe(saved);
    await openJournal(p,'week');
    await journal(p).locator('[data-jr-weekend]').click();
    await journal(p).locator('[data-jr-more]').click();
    await p.locator('.menu:visible').getByText('주간 보고로 모으기').click();
    await p.locator('dialog[open]').getByText('새로 만들기 (2)').click();
    await expect.poll(()=>readdir(folder)).toContainEqual(expect.stringMatching(/ \(2\)\.md$/));
    expect(await readFile(original,'utf8')).toBe(saved);
  });
});

test('loop2 · seven-day titles and large personal Step lists remain bounded', async ({}, info) => {
  await desktop(info, async (p,root) => {
    const dir = join(root,'MI/제품/DEMO-3DTV');
    const source = await readFile(join(dir,'TV01.md'),'utf8');
    const header = (await readFile(join(dir,'TV01.steps.tsv'),'utf8')).split('\n')[0];
    const rows = Array.from({length:800},(_,i)=>['S-9C'+(1000+i),900000+i,'합성 확인 '+i,'mi','','','','','2','나','',''].join('\t'));
    await writeFile(join(dir,'LC80.steps.tsv'),[header,...rows,''].join('\n'));
    await writeFile(join(dir,'LC80.md'),source.replaceAll('TV01','LC80').replace(/PL-[A-Z0-9]{6}/,'PL-9CTEST'));
    const template = await readFile(join(root,'MI/이슈/T-0509.md'),'utf8');
    const long = '주간 화면에서 두 줄을 넘는 긴 제목 '.repeat(6).trim();
    await writeFile(join(root,'MI/이슈/T-9901.md'),template.replaceAll('T-0509','T-9901')
      .replace(/^title:.*$/m,'title: "'+long+'"'));
    await openJournal(p,'week');
    const view = journal(p);
    if (await view.locator('.jr-pane').isHidden()) await view.locator('[data-jr-todo]').click();
    await expect(view.locator('.today-step')).toHaveCount(20);
    await view.locator('[data-a=more-steps]').click();
    await expect(view.locator('.today-step')).toHaveCount(40);
    const titles = view.locator('.jr-day:visible [data-jr-inspect]');
    await expect(view.locator('[data-iss=T-9901] [data-jr-inspect]').first()).toHaveAttribute('title',long);
    expect(await titles.evaluateAll(nodes=>nodes.every(n=>n.getAttribute('title') &&
      n.clientHeight <= 2 * parseFloat(getComputedStyle(n).lineHeight) + 1))).toBe(true);
    await openJournal(p,'day');
    const editor = journal(p).locator('.jr-day.selected .le:visible');
    await editor.click();
    await p.keyboard.press('Control+End');
    await p.keyboard.press('Enter');
    const samples:number[] = [];
    for (let pass=0;pass<3;pass++) {
      const text = 'abcdefghijklmno';
      const start = performance.now();
      await p.keyboard.type(text);
      samples.push((performance.now()-start)/text.length);
    }
    expect(samples.sort((a,b)=>a-b)[1]).toBeLessThan(20);
    await expect(editor).toContainText('abcdefghijklmno');
  });
});
