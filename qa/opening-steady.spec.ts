import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

// 쉬지 않고 치는 한글이 치는 동안에도 화면에 보이는지 본다. 조합은 흉내 낸 것이다.
const words = ['ㅎ하한', 'ㄱ그글', 'ㅇ이입', 'ㄹ려력', 'ㅅ시식', 'ㄱ가간', 'ㅎ호확', 'ㅇ이인', 'ㅎ하한', 'ㄱ그글', 'ㅇ이입', 'ㄹ려력', 'ㅅ시식', 'ㄱ가간'].map(x => [...x]);
const all = words.map(x => x[2]).join('');
for (const [how, gap] of [['연 노트', 100], ['연 노트', 500], ['새 노트', 0], ['새 노트', 300], ['느리게 여는 노트', 0]] as const)
  test('쉬지 않고 치는 한글이 바로 보인다 · ' + how + ' · ' + gap, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      const ref = 'MI/노트/보기.md';
      await writeFile(join(vault, ref), '---\nmi_type: note\nmi_id: N-9700\n---\n첫 줄\n끝 줄\n');
      const row = nav(p).locator('[data-node="' + ref + '"]').first();
      await expect(row).toBeVisible({ timeout: 20000 });
      await p.waitForTimeout(2000);
      if (how === '새 노트') {
        await nav(p).getByRole('button', { name: '새 노트', exact: true }).first().click();
        await p.keyboard.type('steady note', { delay: 20 });
        await p.waitForTimeout(1500);
        await p.keyboard.press('Enter');
      } else {
        if (how !== '연 노트') await p.evaluate(() => {
          const vault = (window as any).app.vault, read = vault.adapter.read;
          vault.adapter.read = async function (...a: any[]) { await new Promise(r => setTimeout(r, 600)); return read.apply(this, a); };
        });
        await row.click();
        if (how === '연 노트') await expect(main(p).locator('.mi-note[data-ready][data-note-id="N-9700"]')).toBeVisible();
      }
      await p.waitForTimeout(gap);
      const ime = await p.context().newCDPSession(p), log: string[] = [], start = Date.now();
      let hidden = 0;
      for (const [i, parts] of words.entries()) for (const [j, text] of parts.entries()) {
        await ime.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyG', windowsVirtualKeyCode: 229 });
        if (!j && i) await ime.send('Input.insertText', { text: words[i - 1][2] });
        await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
        await p.waitForTimeout(90);
        const typed = words.slice(0, i).map(x => x[2]).join('') + text;
        const at = await p.evaluate(() => {
          const a = document.activeElement as HTMLTextAreaElement, r = a.getBoundingClientRect(), c = getComputedStyle(a);
          return { name: a.className, text: a.value ?? a.innerText, shown: +c.opacity > 0.5 && r.width > 50 && r.top >= 0 && r.top + 15 < innerHeight };
        });
        const ok = at.shown && at.text.includes(typed);
        // 느리게 여는 동안에는 1초가 지나야 입력 상자가 보인다.
        if (!ok && (how !== '느리게 여는 노트' || Date.now() - start > 1500)) hidden++;
        log.push(Date.now() - start + ' ' + (ok ? 'ok' : 'NO') + ' ' + at.name + ' ' + JSON.stringify(at.text.slice(-20)));
        if (i === 9 && j === 2) await p.screenshot({ path: info.outputPath('typing.png') });
      }
      await ime.send('Input.insertText', { text: words.at(-1)![2] });
      console.log('SEE ' + how + ' ' + gap + ' hidden ' + hidden + '/' + log.length + '\n' + log.join('\n'));
      const files = async () => (await p.evaluate(async () => { const v = (window as any).app.vault; return Promise.all(v.getMarkdownFiles().map((f: any) => v.adapter.read(f.path))); })).join('\n');
      await expect.poll(async () => (await files()).split(all).length - 1, { timeout: 15000 }).toBe(1);
      expect(hidden).toBe(0);
    }, 'light');
  });
