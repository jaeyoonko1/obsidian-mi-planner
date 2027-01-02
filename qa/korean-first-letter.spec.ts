import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

// 진짜 한글 입력기(ibus-hangul)로 확인한 세 원인을, 입력기 없이도 확인할 수 있는 조건으로 옮긴 시험.
// 흉내 낸 조합(CDP)은 세 원인을 모두 지나치므로 여기서는 글자 결과가 아니라 커서와 초점을 본다.
const editable = (p: Page) => p.evaluate(() => {
  const at = document.activeElement as HTMLElement | null;
  return !!at && (at.isContentEditable || at.matches('input,textarea')) ? '글 쓰는 칸' : (at?.tagName + '.' + at?.className);
});
const caret = (p: Page) => p.evaluate(() => {
  const s = getSelection()!, n = s.anchorNode as Element | null;
  const row = (n?.nodeType === 1 ? n : n?.parentElement)?.closest('.le-t');
  return { empty: !!row && !row.textContent && !!row.querySelector('br'), node: n === row ? '줄' : n?.nodeName, offset: s.anchorOffset };
});
const text = (p: Page) => main(p).locator('.le:visible .le-t').filter({ hasText: /\S/ });

const empties: Record<string, (p: Page) => Promise<void>> = {
  '새 줄': async p => { await openNote(p); await text(p).first().click(); await p.keyboard.press('End'); await p.keyboard.press('Enter'); },
  '모두 지운 줄': async p => { await openNote(p); await text(p).first().click(); await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.type('abc'); await p.keyboard.press('Shift+Home'); await p.keyboard.press('Backspace'); },
  '빈 일지': async p => { await nav(p).locator('[data-date="2026-12-11"]').click(); await expect(main(p).locator('.jr-day.selected[data-day="2026-12-11"] .le:visible')).toBeFocused(); await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); },
};
for (const [name, go] of Object.entries(empties)) test('원인 2 · 빈 줄의 커서는 줄바꿈 표시 앞에 있다 · ' + name, async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async p => {
    await go(p);
    await p.waitForTimeout(500);
    // offset 1은 <br> 뒤다. 그 자리에서 조합을 시작하면 첫 자모가 끊긴다.
    expect(await caret(p)).toEqual({ empty: true, node: '줄', offset: 0 });
  }, 'light');
});

const opens: Record<string, (p: Page) => Promise<void>> = {
  '트리': async p => { await nav(p).locator('[data-node="' + note + '"]').first().click(); },
  '다른 탭에 갔다 오기': async p => {
    await openNote(p); await text(p).first().click();
    const name = await p.locator('.mod-root .workspace-tab-header.is-active').first().innerText();
    await p.evaluate(async () => { const app = window.app as any; const open = app.workspace.getActiveFile()?.path;
      await app.workspace.getLeaf('tab').openFile(app.vault.getMarkdownFiles().find((f: any) => f.path.startsWith('MI/노트/') && f.path !== open)); });
    await p.waitForTimeout(1200);
    await p.locator('.mod-root .workspace-tab-header').filter({ hasText: name.trim() }).first().click();
  },
  '설정 창 닫기': async p => {
    await openNote(p);
    await text(p).first().click();
    // 이 버전에서 설정은 따로 뜨는 창이다. Esc는 그 창에서 누른다.
    const opened = p.context().waitForEvent('page');
    await p.evaluate(() => { (window.app as any).setting.open(); });
    const settings = await opened;
    await settings.waitForTimeout(700);
    await settings.keyboard.press('Escape').catch(() => undefined);
    await p.waitForTimeout(500);
    await p.evaluate(() => { (window.app as any).setting.close(); });
  },
};
for (const [name, go] of Object.entries(opens)) test('원인 1 · 노트가 보이면 글 쓰는 칸에 초점이 있다 · ' + name, async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async p => {
    await go(p);
    await expect(text(p).first()).toBeVisible();
    await p.waitForTimeout(1500);
    expect(await editable(p)).toBe('글 쓰는 칸');
  }, 'light');
});

test('원인 3 · 새 노트의 본문을 치는 동안 앞 노트가 초점을 가져가지 않는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async p => {
    await openNote(p);
    await text(p).first().click();
    await p.evaluate(() => {
      // 앞에 열려 있던 노트의 편집기. 새 노트 창이 닫힐 때 Obsidian이 여기로 초점을 돌려준다.
      const before = document.activeElement!, log: string[] = (window as any).focusLog = []; let body = false;
      window.addEventListener('focusin', event => {
        const to = event.target as Element;
        if (to.matches('textarea.mi-first-input') && to.getAttribute('aria-label') === '새 노트 본문') body = true;
        else if (body && to === before) log.push('앞 노트');
      }, true);
    });
    await p.evaluate(() => { (window.app as any).commands.executeCommandById('mi-planner:new-note'); });
    await expect.poll(() => p.evaluate(() => document.activeElement?.matches('input') && !!document.activeElement.closest('.modal'))).toBe(true);
    await p.keyboard.insertText('첫 글자 시험');
    await p.keyboard.press('Enter');
    await p.keyboard.type('abc', { delay: 60 });
    await p.waitForTimeout(1200);
    await expect(main(p).locator('.le:visible')).toContainText('abc');
    expect(await p.evaluate(() => (window as any).focusLog)).toEqual([]);
  }, 'light');
});

// 원인 4: 한글은 키 하나로 앞 음절을 끝내고 다음 음절을 시작한다. 그 사이에 초점이 옮겨 가면 새 자모가 잘린다.
test('원인 4 · + 단추로 만든 노트의 제목을 이어 쳐도 음절 사이에서 초점이 옮겨 가지 않는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async p => {
    await p.evaluate(() => {
      const log: string[] = (window as any).moved = []; let composing = false, ended = 0;
      window.addEventListener('compositionstart', () => { composing = true; }, true);
      window.addEventListener('compositionend', () => { composing = false; ended = performance.now(); }, true);
      window.addEventListener('focusout', event => {
        if ((event.target as Element).matches('textarea.mi-first-input') && (composing || performance.now() - ended < 20)) log.push('음절 사이');
      }, true);
    });
    await nav(p).locator('[data-action="newnote"]:visible').first().click();
    const ime = await p.context().newCDPSession(p);
    const text = '안녕하세요반갑습니다';
    for (const syllable of text) {
      await ime.send('Input.imeSetComposition', { text: syllable, selectionStart: 1, selectionEnd: 1 });
      await p.waitForTimeout(90);
      if (syllable === '습') await p.screenshot({ path: info.outputPath('composing.png') });
      await ime.send('Input.insertText', { text: syllable });
    }
    await expect(main(p).locator('[data-note-title]')).toHaveValue(text);
    await expect(main(p).locator('[data-note-title]')).toBeFocused();
    await p.screenshot({ path: info.outputPath('title.png') });
    expect(await p.evaluate(() => (window as any).moved)).toEqual([]);
  }, 'light');
});

test('새 노트 이름이 이미 있으면 제목 칸에 초점이 남는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    await writeFile(join(vault, 'MI/노트/겹치는 이름.md'), '처음 글\n');
    await openNote(p);
    await p.waitForTimeout(1500);
    await p.evaluate(() => { (window.app as any).commands.executeCommandById('mi-planner:new-note'); });
    const title = p.locator('.mi-new-note input');
    await expect(title).toBeFocused();
    await title.fill('겹치는 이름');
    await p.keyboard.press('Enter');
    await p.waitForTimeout(1000);
    await p.screenshot({ path: info.outputPath('same-name.png') });
    await expect(title).toBeFocused();
  }, 'light');
});
