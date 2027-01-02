import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

// CDP keeps the next syllable composing before the handoff timer expires.
const words = ['ㅎ하한', 'ㄱ그글', 'ㅇ이입', 'ㄹ려력', 'ㅅ시식', 'ㄱ가간', 'ㅎ호확', 'ㅇ이인', 'ㅎ하한', 'ㄱ그글', 'ㅇ이입', 'ㄹ려력', 'ㅅ시식', 'ㄱ가간'].map(x => [...x]);
const all = words.map(x => x[2]).join('');
const table = '| 가 | 나 |\n| --- | --- |\n| 1 | 2 |';
for (const [how, gap, body = '첫 줄\n끝 줄'] of [
  ['연 노트', 100], ['연 노트', 500], ['연 노트', 0], ['새 노트', 0, ''], ['새 노트', 300, ''],
  ['느리게 여는 노트', 0], ['한 음절 3초', 0, '긴 줄\n'.repeat(120) + '끝 줄'],
  ['기억한 위치', 0, '가나다라\n다음 줄\n<!-- column -->\n오른쪽'], ['체크박스', 0, '첫 줄\n- [ ] 확인'],
  ['표 아래', 0, table], ['두 열', 0, '왼쪽\n<!-- column -->\n오른쪽'],
] as const)
  test('쉬지 않고 치는 한글이 바로 보인다 · ' + how + ' · ' + gap, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      const ref = 'MI/노트/보기.md';
      const fresh = how === '새 노트', native = how === '연 노트' && gap > 0;
      const head = '---\nmi_type: note\nmi_id: N-9700\n---\n';
      await writeFile(join(vault, ref), head + body + '\n');
      const row = nav(p).locator('[data-node="' + ref + '"]').first();
      await expect(row).toBeVisible({ timeout: 20000 });
      await p.waitForTimeout(2000);
      const ime = await p.context().newCDPSession(p);
      if (how === '기억한 위치') {
        await row.click();
        const editor = main(p).locator('.mi-note .le').first();
        await expect(main(p).locator('.mi-note .le').last()).toBeFocused();
        await editor.focus();
        await editor.evaluate(el => el.ownerDocument.getSelection()!.collapse(el.querySelector('.le-t')!.firstChild, 2));
        await nav(p).locator('[data-nav=today]').first().click();
        await expect(main(p).locator('.mi-jr')).toBeVisible();
      }
      if (fresh) {
        await nav(p).getByRole('button', { name: '새 노트', exact: true }).first().click();
        await p.keyboard.type('steady note', { delay: 20 });
        await expect(main(p).locator('[data-note-title]')).toHaveValue('steady note');
      } else if (!native) {
        // Keep the first key in the opening field even on a warm cache.
        await p.evaluate(({ref, delay}) => {
          const v = (window as any).app.vault;
          const until = Date.now() + delay;
          for (const owner of [v, v.adapter]) for (const key of ['read', 'cachedRead']) {
            const read = owner[key];
            if (read) owner[key] = async function (file: any, ...args: unknown[]) {
              if ((file.path ?? file) === ref && Date.now() < until) await new Promise(r => setTimeout(r, until - Date.now()));
              return read.call(this, file, ...args);
            };
          }
        }, {ref, delay: how === '느리게 여는 노트' ? 1600 : 300});
      }
      const syllables = how === '한 음절 3초' ? words.slice(0, 1) : words;
      const prefix = how === '기억한 위치' ? '가나' : how === '표 아래' ? '' : body.split('\n').at(-1)!.replace('- [ ] ', '');
      const suffix = how === '기억한 위치' ? '다라' : '';
      const owner = await p.evaluateHandle(() => {
        const state = {field: document.activeElement as HTMLTextAreaElement, blurred: false};
        document.addEventListener('compositionstart',event=>{
          state.field = event.target as HTMLTextAreaElement;
          state.field.addEventListener('blur', () => state.blurred = true);
        },{capture:true,once:true});
        return state;
      });
      const check = async (typed: string) => {
        const at = await owner.evaluate(({field, blurred}) => {
          const mark = document.querySelector<HTMLElement>('.mi-note [data-editor-host] .le .mi-input-preview[contenteditable=false][aria-hidden=true]');
          const line = mark?.closest('.le-t'), caret = mark?.querySelector('.mi-input-caret');
          const rect = caret?.getBoundingClientRect(), pane = mark?.closest('.pscroll')?.getBoundingClientRect();
          const block = mark?.closest('.le')?.querySelector('[data-excel-slot]');
          const drafts = (window as any).app.loadLocalStorage('mi-planner.field-drafts') ?? {};
          const range = document.createRange();
          if (line && mark) { range.selectNodeContents(line); range.setEndBefore(mark); }
          const generated = (el: Element) => getComputedStyle(el, '::before').content.slice(1, -1);
          return {
            focused: field === document.activeElement && !blurred, value: field.value ?? field.innerText,
            draft: Object.values(drafts).some((d: any) => d.text === field.value && ['lateText','newNoteBody'].includes(d.field)),
            nativeVisible: field.matches('.mi-note .le') && field.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}),
            hidden: field.matches('textarea.mi-first-input') && +getComputedStyle(field).opacity === 0,
            box: !!document.querySelector('textarea.mi-first-recovery, textarea.mi-note-start'),
            preview: mark && generated(mark) + generated(mark.firstElementChild!),
            visible: !!(mark && mark.checkVisibility({checkOpacity: true, checkVisibilityCSS: true}) &&
              rect && rect.height && rect.width && pane && rect.top >= pane.top && rect.bottom <= Math.min(pane.bottom, innerHeight)),
            near: !!rect && Math.abs(field.getBoundingClientRect().left - rect.left) < 4 &&
              Math.abs(field.getBoundingClientRect().top - rect.top) < 4,
            before: range.toString(), line: line?.textContent, empty: mark?.textContent === '',
            column: [...(mark?.closest('.mi-note')?.querySelectorAll('.le') ?? [])].indexOf(mark?.closest('.le')!),
            checkbox: !!line?.closest('.m-todo')?.querySelector('.mbox'),
            below: !!block && !!rect && rect.top >= block.getBoundingClientRect().bottom,
          };
        });
        expect(at.focused).toBe(true);
        if (native) {
          expect(at.nativeVisible).toBe(true);
          return expect(at.value).toContain(prefix + typed);
        }
        expect(at).toMatchObject({value: typed, draft: true, hidden: true, box: false, preview: typed, visible: true, near: true,
          before: prefix, line: prefix + suffix, empty: true, column: how === '두 열' ? 1 : 0});
        if (how === '체크박스') expect(at.checkbox).toBe(true);
        if (how === '표 아래') expect(at.below).toBe(true);
      };
      if (fresh) await p.keyboard.press('Enter');
      else {
        await row.click();
        if (native) await expect(main(p).locator('.mi-note .le')).toBeFocused();
      }
      if (gap) await p.waitForTimeout(gap);
      for (const [i, parts] of syllables.entries()) for (const [j, text] of parts.entries()) {
        await ime.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyG', windowsVirtualKeyCode: 229 });
        if (!j && i) await ime.send('Input.insertText', { text: words[i - 1][2] });
        await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
        const typed = words.slice(0, i).map(x => x[2]).join('') + text;
        if (!i && !j && !native) {
          if (how === '느리게 여는 노트') await expect(p.locator('textarea.mi-first-recovery')).toBeFocused();
          const since = Date.now();
          await expect(main(p).locator('.mi-note .mi-input-preview')).toBeVisible({ timeout: 15000 });
          console.log('READY ' + how + ' ' + (Date.now() - since));
        }
        await p.waitForTimeout(90);
        await check(typed);
        if (how === '기억한 위치' && i === 1 && j === 2) {
          // Replace the row's contents as an editor redraw would, without sending another input.
          await main(p).locator('.le-t:has(.mi-input-preview)').evaluate(el => el.textContent = el.textContent);
          await check(typed);
        }
        if (how === '한 음절 3초' && j === 2) {
          await p.waitForTimeout(3000);
          await check(typed);
          expect(await readFile(join(vault, ref), 'utf8')).toBe(head + body + '\n');
        }
        if (i === 9 && j === 2) await p.screenshot({ path: info.outputPath('typing.png') });
      }
      await ime.send('Input.insertText', { text: syllables.at(-1)![2] });
      await expect(p.locator('.mi-input-preview, .mi-first-input, .mi-first-recovery')).toHaveCount(0);
      const file = fresh ? (await readdir(join(vault, 'MI'), {recursive:true})).find(n => n.endsWith('steady note.md'))! : ref;
      const saved = async () => (await readFile(join(vault, fresh ? 'MI' : '', file), 'utf8')).replace(/\r/g, '').split('\n---\n').slice(1).join('\n---\n').trim();
      const written = how === '한 음절 3초' ? '한' : all;
      const expected = how === '기억한 위치' ? body.replace('가나', '가나' + written) : body + (how === '표 아래' ? '\n\n' : '') + written;
      await expect.poll(saved, {timeout:15000}).toBe(expected);
      if (written === all) {
        const files = await readdir(join(vault, 'MI'), {recursive:true});
        const copies = await Promise.all(files.filter(n=>n.endsWith('.md')).map(async n =>
          (await readFile(join(vault, 'MI', n), 'utf8')).split(all).length - 1));
        expect(copies.reduce((sum,n)=>sum+n,0)).toBe(1);
      }
    }, 'light');
  });
