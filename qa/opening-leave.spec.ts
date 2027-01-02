import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

// 여는 중에 치다가 다른 곳으로 가도 글은 친 노트에 한 번 들어간다. 조합은 흉내 낸 것이다.
const names = ['가', '나', '다', '라'];
async function files(vault: string, word: string) {
  const found: string[] = [];
  for (const name of await readdir(join(vault, 'MI'), { recursive: true })) if (name.endsWith('.md')) {
    const n = (await readFile(join(vault, 'MI', name), 'utf8')).split(word).length - 1;
    if (n) found.push(name.replaceAll('\\', '/') + ' ×' + n);
  }
  return found;
}
const start = (p: any, time: number) => p.evaluate((time: number) => {
  const vault = (window as any).app.vault;
  for (const owner of [vault, vault.adapter]) for (const name of ['read', 'cachedRead', 'readBinary']) {
    const real = owner[name];
    if (real) owner[name] = async function (...args: unknown[]) { await new Promise(done => setTimeout(done, time)); return real.apply(this, args); };
  }
}, time);

for (const [slow, gap] of [[150, 0], [150, 120], [500, 0], [500, 120]])
  test('노트 여럿을 빠르게 누르며 친 글이 누른 노트에 한 번씩 들어간다 · ' + slow + ' · ' + gap, async ({}, info) => {
    test.setTimeout(240000);
    await desktop(info, async (p, vault) => {
      for (const [i, n] of names.entries()) await writeFile(join(vault, 'MI/노트/' + n + '빠름.md'), '---\nmi_type: note\nmi_id: N-' + (9400 + i) + '\n---\n처음 ' + n + '\n');
      const row = (n: string) => nav(p).locator('[data-node="MI/노트/' + n + '빠름.md"]').first();
      await expect(row('라')).toBeVisible({ timeout: 20000 });
      await p.waitForTimeout(1500);
      await row('라').click();
      await p.waitForTimeout(1500);
      await start(p, slow);
      const typed: [string, string][] = [];
      for (const order of ['가. 나. 다.', '가. 나 가.', '가 나. 가. 나.', '다. 다. 가.']) {
        for (const step of order.split(' ')) {
          await row(step[0]).click();
          await p.waitForTimeout(gap);
          if (!step[1]) continue;
          const word = 'q' + typed.length + 'zz';
          await p.keyboard.type(word, { delay: 15 });
          typed.push([word, step[0]]);
          await p.waitForTimeout(gap);
        }
        await p.waitForTimeout(2500 + slow * 6);
      }
      for (const [word, n] of typed) await expect.poll(() => files(vault, word), { message: word, timeout: 30000 }).toEqual(['노트/' + n + '빠름.md ×1']);
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
    }, 'light');
  });

for (const to of ['다른 노트', '오늘', '같은 행', '빈 곳', '누르지 않고 다른 노트', 'Tab'] as const)
  test('노트 안에 보이던 조합 중인 글이 다른 곳을 눌러도 그 자리에 남는다 · ' + to, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      for (const [i, n] of names.entries()) await writeFile(join(vault, 'MI/노트/' + n + '빠름.md'), '---\nmi_type: note\nmi_id: N-' + (9400 + i) + '\n---\n가나다라\n다음 줄\n');
      const row = (n: string) => nav(p).locator('[data-node="MI/노트/' + n + '빠름.md"]').first(), file = join(vault, 'MI/노트/가빠름.md');
      await expect(row('라')).toBeVisible({ timeout: 20000 });
      await p.waitForTimeout(1500);
      // 커서를 첫 줄 가운데 두었던 노트다.
      await row('가').click();
      const editor = main(p).locator('.mi-note .le').last();
      await expect(editor).toBeFocused();
      await editor.evaluate(el => el.ownerDocument.getSelection()!.collapse(el.querySelector('.le-t')!.firstChild, 2));
      await p.waitForTimeout(300);
      await row('라').click();
      await p.waitForTimeout(1500);
      await start(p, 100);
      const ime = await p.context().newCDPSession(p);
      const key = () => ime.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyG', windowsVirtualKeyCode: 229 });
      await row('가').click();
      for (const text of ['ㅎ', '하', '한']) { await key(); await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 }); await p.waitForTimeout(40); }
      await expect(main(p).locator('.mi-note .mi-input-preview')).toBeVisible({ timeout: 15000 });
      if (to === '다른 노트') await row('나').click();
      else if (to === '오늘') await nav(p).locator('[data-nav=today]').first().click();
      else if (to === '같은 행') await row('가').click();
      else if (to === 'Tab') await p.keyboard.press('Tab');
      else if (to === '누르지 않고 다른 노트') await p.evaluate(() => { void (window as any).app.workspace.openLinkText('MI/노트/나빠름.md', ''); });
      else await main(p).locator('.mi-note .pscroll').click({ position: { x: 300, y: 400 } });
      if (to === '같은 행') { await p.waitForTimeout(150); await p.keyboard.type('abc', { delay: 40 }); }
      await expect.poll(async () => (await readFile(file, 'utf8')).replace(/\r/g, '').split('---\n')[2].trimEnd(), { timeout: 15000 })
        .toBe('가나한' + (to === '같은 행' ? 'abc' : '') + '다라\n다음 줄');
      await p.waitForTimeout(1500);
      expect(await files(vault, '한다라')).toEqual(to === '같은 행' ? [] : ['노트/가빠름.md ×1']);
      await expect(p.locator('.mi-first-input, .mi-first-recovery, .mi-input-preview')).toHaveCount(0);
      await p.screenshot({ path: info.outputPath('after.png') });
    }, 'light');
  });

for (const how of ['click', 'dblclick'] as const)
  test('느리게 여는 날짜에도 조합 중인 글이 그 날짜 안에 바로 보인다 · ' + how, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      const day = '2026-12-09', path = join(vault, 'MI/일지/2026/' + day + '.md');
      await writeFile(path, '---\nmi_type: "journal"\nmi_id: "jr/' + day + '"\n---\n- 지난 글\n');
      await nav(p).locator('[data-nav=today]').first().click();
      await expect(main(p).locator('.jr-day .le').first()).toBeVisible({ timeout: 20000 });
      await p.waitForTimeout(1000);
      await p.keyboard.press('Alt+3');
      const cell = main(p).locator('.jr-month:not(.mi-ghost) .mog [data-day="' + day + '"]:visible');
      await expect(cell).toBeVisible();
      await p.waitForTimeout(900);
      await start(p, 300);
      await cell[how]({ position: { x: 60, y: 60 } });
      const ime = await p.context().newCDPSession(p), words = ['ㅎ하한', 'ㄱ그글', 'ㅇ이입'].map(x => [...x]), mark = main(p).locator('.le .mi-input-preview');
      let shown = false;
      for (let i = 0; i < 20; i++) for (const [j, text] of words[i % 3].entries()) {
        await ime.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyG', windowsVirtualKeyCode: 229 });
        if (!j && i) await ime.send('Input.insertText', { text: words[(i - 1) % 3][2] });
        await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
        await p.waitForTimeout(90);
        // 한 번 보인 뒤에는 멈출 때까지 계속 보인다.
        const now = await mark.isVisible();
        if (shown) expect(now).toBe(true);
        else if (now) { shown = true; await p.screenshot({ path: info.outputPath('shown.png') }); }
      }
      expect(shown).toBe(true);
      await expect(p.locator('.mi-first-recovery')).toHaveCount(0);
      await ime.send('Input.insertText', { text: words[1][2] });
      const all = Array.from({ length: 20 }, (_, i) => words[i % 3][2]).join('');
      await expect.poll(() => files(vault, all), { timeout: 20000 }).toEqual(['일지/2026/' + day + '.md ×1']);
      await expect(p.locator('.mi-first-input, .mi-first-recovery, .mi-input-preview')).toHaveCount(0);
    }, 'light');
  });

for (const [back, slow] of [[300, 400], [900, 400], [1500, 400], [900, 150]])
  test('날짜에 치고 노트에 갔다가 바로 돌아와 이어 친 글도 그 날짜에 저장된다 · ' + back + ' · ' + slow, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      const day = '2026-10-05';
      await writeFile(join(vault, 'MI/일지/2026/' + day + '.md'), '---\nmi_type: "journal"\nmi_id: "jr/' + day + '"\n---\n- 지난 글\n');
      for (const n of ['가', '나']) await writeFile(join(vault, 'MI/노트/' + n + '빠름.md'), '---\nmi_type: note\nmi_id: N-' + (n === '가' ? 9400 : 9401) + '\n---\n처음\n');
      const row = (n: string) => nav(p).locator('[data-node="MI/노트/' + n + '빠름.md"]').first();
      const open = () => p.evaluate(day => { void (window as any).app.plugins.plugins['mi-planner'].host.context.open('day', day); }, day);
      await expect(row('나')).toBeVisible({ timeout: 20000 });
      await p.waitForTimeout(1500);
      await row('가').click();
      await p.waitForTimeout(1500);
      await start(p, slow);
      await open();
      await p.waitForTimeout(60);
      await p.keyboard.type('q0zz', { delay: 25 });
      // 노트가 아직 열리는 중일 때 날짜로 돌아온다.
      await row('나').click();
      await p.waitForTimeout(back);
      await open();
      await p.waitForTimeout(60);
      await p.keyboard.type('q1zz', { delay: 25 });
      for (const word of ['q0zz', 'q1zz']) await expect.poll(() => files(vault, word), { message: word, timeout: 30000 }).toEqual(['일지/2026/' + day + '.md ×1']);
      await p.waitForTimeout(1500);
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
      await expect(p.getByText('다른 곳에서 바뀌었어요')).toHaveCount(0);
      await p.screenshot({ path: info.outputPath('back.png') });
    }, 'light');
  });

test('날짜를 여는 순간 누른 첫 한글 키와 조합 사이에 초점이 옮겨 가지 않는다', async ({}, info) => {
  test.setTimeout(240000);
  await desktop(info, async (p, vault) => {
    const days = Array.from({ length: 12 }, (_, i) => '2026-10-' + String(i + 1).padStart(2, '0'));
    for (const day of days) await writeFile(join(vault, 'MI/일지/2026/' + day + '.md'), '---\nmi_type: "journal"\nmi_id: "jr/' + day + '"\n---\n- 지난 글\n');
    await writeFile(join(vault, 'MI/노트/쉼.md'), '---\nmi_type: note\nmi_id: N-9490\n---\n쉬는 글\n');
    const rest = nav(p).locator('[data-node="MI/노트/쉼.md"]').first(), ime = await p.context().newCDPSession(p);
    await expect(rest).toBeVisible({ timeout: 20000 });
    await p.waitForTimeout(1500);
    const moved: string[] = [];
    for (const [i, day] of days.entries()) {
      await rest.click();
      await p.waitForTimeout(1200);
      await p.evaluate(day => { void (window as any).app.plugins.plugins['mi-planner'].host.context.open('day', day); }, day);
      await p.waitForTimeout(i * 7);
      await ime.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyD', windowsVirtualKeyCode: 229 });
      // 입력기는 키를 받고 조금 뒤에 조합을 시작한다. 그사이 초점이 옮겨 가면 첫 자음을 버린다.
      const stays = await p.evaluate(() => new Promise<string>(done => {
        const first = document.activeElement!;
        const look = () => document.activeElement !== first ? first.className + ' > ' + document.activeElement!.className : '';
        let seen = '';
        const timer = setInterval(() => { seen ||= look(); }, 1);
        setTimeout(() => { clearInterval(timer); done(seen || look()); }, 100);
      }));
      if (stays) moved.push(i * 7 + 'ms ' + stays);
      for (const text of ['ㅇ', '오', '온']) await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
      await ime.send('Input.insertText', { text: '온' + i + '끝' });
      await expect.poll(() => files(vault, '온' + i + '끝'), { timeout: 15000 }).toEqual(['일지/2026/' + day + '.md ×1']);
    }
    expect(moved).toEqual([]);
  }, 'light');
});
