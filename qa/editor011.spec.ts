import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '../plugin/node_modules/@playwright/test';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, openJournal, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const date = '2026-12-15';
const journal = 'MI/일지/2026/' + date + '.md';
const previous = 'MI/일지/2026/2026-12-14.md';
const note = 'MI/노트/MI 공정업무/설비사 평가/TSV Reveal 설비사 간 검출력 비교.md';
const view = (p: Page, kind: string) => ['today', 'day', 'week', 'month'].includes(kind)
  ? p.locator('.mod-root .mi-jr[data-view=' + (kind === 'today' ? 'day' : kind) + ']:visible')
  : p.locator('.mod-root .workspace-leaf-content[data-type="mi-' + kind + '"]:visible');
const currentDay = (p: Page) => view(p, 'today').locator('.jr-days:not(.mi-ghost) .jr-day.selected:visible');
const nav = (p: Page) => p.locator('[data-type=mi-nav]:visible');
const row = (editor: Locator, text: string) => editor.locator('.le-l').filter({ hasText: text });
const shot = (p: Page, info: TestInfo, name: string) =>
  p.screenshot({ path: info.outputPath(name + '.png'), scale: 'css' });

async function desktop(info: TestInfo, run: (p: Page, root: string) => Promise<void>, theme = 'dark', prepare?: (vault: string) => Promise<void>, cssTheme = 'MI Graphite') {
  let root = '';
  await withIsolatedVault('MI-Editor011', info, async vault => {
    root = vault;
    await cp(join(repo, 'sample-vault'), vault, { recursive: true });
    await prepare?.(vault);
    const config = join(vault, '.obsidian');
    await cp(join(repo, 'theme',cssTheme), join(config, 'themes',cssTheme), { recursive: true });
    await writeFile(join(config, 'appearance.json'), JSON.stringify({
      cssTheme, theme: theme === 'dark' ? 'obsidian' : 'moonstone',
    }));
    await copyBuiltPlugin(vault);
    await writeFile(join(config, 'plugins/mi-planner/data.json'),
      JSON.stringify({ name: '나', firstRunDone: true, density: 'compact' }));
  }, async p => {
    const errors: string[] = [];
    let phase = 'trust';
    onRendererError(p, e => {
      console.error('Renderer error', phase, e.stack || e.message);
      errors.push(e.message);
    });
    p.setDefaultTimeout(6000);
    await p.setViewportSize({ width: 1440, height: 900 });
    expect(await p.evaluate(() => window.require('electron').ipcRenderer.sendSync('version'))).toBe('1.13.7');
    await p.waitForFunction(() => {
      const cache = window.app!.metadataCache;
      return cache.initialized && cache.isCacheClean();
    });
    if (new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }) !== date) {
      await p.clock.setFixedTime(new Date(date + 'T09:10:00+09:00'));
    }
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    phase = 'startup';
    await expect(nav(p).locator('[data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(p);
    phase = 'editor';
    try {
      await expect(p.locator('body')).toHaveClass(new RegExp('theme-' + theme));
      await nav(p).locator('[data-nav=today]').click();
      await expect(currentDay(p).locator('.le')).toContainText('T-0517');
      await run(p, root);
      expect(errors).toEqual([]);
    } catch (error) {
      await shot(p, info, 'failure');
      throw error;
    }
  });
}

async function at(p: Page, line: Locator, key = 'End') {
  await line.locator('.le-t').click();
  await p.keyboard.press(key);
}

async function openNote(p: Page) {
  await currentDay(p).locator('.le-t [data-link]').filter({ hasText: 'TSV Reveal' }).click({ modifiers: ['Control'] });
  const editor = view(p, 'note');
  await expect(editor.locator('[data-note-title]')).toHaveValue('TSV Reveal 설비사 간 검출력 비교');
  await expect(editor.locator('.le').first()).toContainText('배경');
  return editor;
}

async function raw(pane: Locator, file: string) {
  const journal = await pane.evaluate(el => el.classList.contains('mi-jr'));
  const toggle = async (edit: boolean) => {
    if (!journal) return pane.locator(edit ? '[data-editor=edit]' : '[data-editor=raw]').click();
    await pane.locator('[data-jr-more]').click();
    await pane.page().locator('.menu:visible').getByText(edit ? '편집으로 돌아가기' : '원문 보기', {exact:true}).click();
  };
  await toggle(false);
  const source = pane.locator(journal ? 'pre.jr-raw' : '.raw');
  await expect(source).toBeVisible();
  expect(await source.evaluate(el => (el as HTMLElement).isContentEditable)).toBe(false);
  await expect.poll(() => readFile(file, 'utf8')).toBe(await source.textContent());
  await toggle(true);
  await expect(pane.locator(journal ? '.jr-days:not(.mi-ghost) .jr-day.selected:visible .le' : '.le')).toBeVisible();
}

for (const theme of ['dark', 'light']) {
  test('A4 A5 · 오늘·주간·날짜·노트 저장 표시와 T-0517 테마별 체크 대비 · ' + theme, async ({}, info) => {
    await desktop(info, async (p, root) => {
      for (const kind of ['today', 'week', 'day', 'note']) {
        if (kind === 'week') await openJournal(p, 'week');
        if (kind === 'day') await nav(p).locator('[data-date="2026-12-14"]').click();
        if (kind === 'note') {
          await view(p, 'day').locator('[data-jr-nav=today]').click();
          await expect(currentDay(p)).toHaveAttribute('data-day', date);
          await openNote(p);
        }
        const pane = view(p, kind);
        await expect(pane.locator(kind === 'note' ? '.le-status' : kind === 'week' ? '.jr-days:not(.mi-ghost) .jr-editor:visible .le-status' : '.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le-status')).toHaveCount(kind === 'week' ? 7 : 1);
        await expect(pane.locator('.le-status:visible')).toHaveCount(0);
        await expect(pane.locator('.mi-editor').filter({ hasText: '저장됨' })).toHaveCount(0);
        await expect(p.locator('.status-bar .mi-status')).toContainText('저장됨');
        if (kind === 'today' || kind === 'week') {
          const check = pane.locator('.jr-list .today-task[data-iss=T-0517]').getByRole('button', { name: '완료 해제' });
          await check.scrollIntoViewIfNeeded();
          const stroke = await pane.evaluate(el => getComputedStyle(el).backgroundColor);
          await expect(check.locator('svg path')).toHaveCSS('stroke', stroke);
          const fill = await check.locator('.mi-ring').evaluate(el => getComputedStyle(el).backgroundColor);
          expect(fill).not.toBe(stroke);
          const bytes = await check.screenshot({ scale: 'css' });
          const pixelsOnStroke = await p.evaluate(async ({data,stroke}) => {
            const rgb = stroke.match(/\d+/g)!.slice(0,3).map(Number);
            const image = new Image();
            image.src = 'data:image/png;base64,' + data;
            await image.decode();
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(image, 0, 0);
            const pixels = ctx.getImageData(3, 3, image.width - 6, image.height - 6).data;
            let count = 0;
            for (let i = 0; i < pixels.length; i += 4) {
              if (rgb.every((channel, j) => Math.abs(pixels[i+j] - channel) < 25)) count++;
            }
            return count;
          }, {data:bytes.toString('base64'),stroke});
          expect(pixelsOnStroke).toBeGreaterThanOrEqual(3);
          console.log(theme, kind, 'T-0517 check pixels:', pixelsOnStroke);
        }
        await shot(p, info, kind + '-' + theme);
        if (kind === 'day') await raw(pane, join(root, previous));
      }
    }, theme);
  });
}

// Ctrl+Shift+F belongs to Obsidian's global search (O-41); open MI's all-notes find via Ctrl+F + scope button.
async function openAllNotesFind(p: Page) {
  await p.keyboard.press('Control+f');
  const bar=findBar(p), all=bar.getByText('전체 노트',{exact:true});
  await showOptions(bar);
  if (await all.getAttribute('aria-pressed')!=='true') await all.click();
  await bar.getByLabel('찾기',{exact:true}).focus();
}
test('A4 · 지연 저장 1초 경계와 실패 후 초안 재시도', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const pane = currentDay(p);
    const status = pane.locator('.le-status');
    const before = await readFile(join(root, journal), 'utf8');
    // Delay and reject only the first journal write in this disposable vault.
    await status.evaluate((el, path) => {
      const vault = window.app!.vault;
      const process = vault.process;
      let started = 0;
      el.closest('.mi-editor')!.querySelector('.le')!.addEventListener('blur', () => {
        started = performance.now();
      }, { once: true });
      const observer = new MutationObserver(() => {
        if (!el.hasAttribute('hidden') && started) {
          el.setAttribute('data-elapsed', String(performance.now() - started));
          observer.disconnect();
        }
      });
      observer.observe(el, { attributes: true, attributeFilter: ['hidden'] });
      vault.process = async function (file, callback, options) {
        if (file.path !== path) return process.call(this, file, callback, options);
        vault.process = process;
        await new Promise<void>(resolve => el.addEventListener('release-write', () => resolve(), { once: true }));
        throw new Error('Synthetic journal I/O error');
      };
    }, journal);
    await at(p, pane.locator('.le-l').last());
    await p.keyboard.press('Enter');
    await p.keyboard.insertText('재시도 기록');
    await expect(status).toBeHidden();
    await pane.locator('.le').blur();
    await expect(p.locator('.status-bar .mi-status')).toContainText('저장 중');
    await expect(status).toHaveText('저장 중…');
    await expect(status).toBeVisible();
    expect(Math.round(Number(await status.getAttribute('data-elapsed')))).toBeGreaterThanOrEqual(1000);
    await status.dispatchEvent('release-write');
    await expect(status).toHaveText('저장 못 함 · 다시 시도');
    await expect(pane.locator('.le')).toContainText('재시도 기록');
    expect(await readFile(join(root, journal), 'utf8')).toBe(before);
    await shot(p, info, 'retry');
    await status.getByRole('button', { name: '다시 시도' }).click();
    await expect.poll(() => readFile(join(root, journal), 'utf8')).toContain('재시도 기록');
    await expect(status).toBeHidden();
    await expect(p.locator('.status-bar .mi-status')).toContainText('저장됨');
  });
});

test('S2 · 오늘 일지 키보드·계층·접힘·IME·날짜 원문', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const pane = currentDay(p);
    const editor = pane.locator('.le');
    const lines = editor.locator('.le-l');
    const last = lines.last();
    const file = join(root, journal);
    const read = () => readFile(file, 'utf8');
    const press = (key: string) => p.keyboard.press(key);
    const type = (text: string) => p.keyboard.insertText(text);
    const check = async (key: string, ending: string) => {
      await test.step(key + ' → ' + ending, async () => {
        await press(key);
        await expect(editor).toBeFocused();
        await expect.poll(async () => (await read()).trimEnd().split('\n').at(-1)).toBe(ending);
      });
    };
    // Today now opens on an empty paragraph after the final linked bullet.
    await expect(last).toHaveClass(/k-p m-none/);
    await expect(last.locator('.le-t')).toHaveText('');
    await at(p, last);
    await press('Backspace');
    await expect(last.locator('.tchip')).toHaveText('T-0517');
    await press('Enter');
    // Enter on a to-do continues with an open to-do.
    await expect(last).toHaveClass(/k-b m-todo/);
    await expect(last.locator('.tchip')).toHaveCount(0);
    await type('키 검사');
    await check('Control+.', '키 검사');
    await check('Control+.', '- 키 검사');
    for (const mark of ['[ ] ', '[x] ', '[*] ', '[!] ', '']) await check('Control+1', '- ' + mark + '키 검사');
    await check('Alt+1', '- 키 검사');
    await check('Control+Enter', '- [x] 키 검사');
    await check('Control+Enter', '- [ ] 키 검사');
    for (const number of [1, 2, 3, 0]) await check('Control+Alt+' + number, '#'.repeat(number) + (number ? ' ' : '') + '키 검사');
    await check('Tab', '  키 검사');
    await press('Tab');
    const em = await last.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(await last.evaluate(el => parseFloat(getComputedStyle(el).paddingLeft))).toBeCloseTo(1.7 * em, 1);
    await check('Shift+Tab', '키 검사');
    await check('Control+.', '- 키 검사');
    await press('Enter');
    await type('하위 검사');
    await check('Tab', '  - 하위 검사');
    await press('Enter');
    await type('손자 검사');
    await check('Tab', '    - 손자 검사');
    const indents: string[] = [];
    for (const [i, name] of ['키 검사', '하위 검사', '손자 검사'].entries()) {
      const entry = row(editor, name);
      expect((await entry.locator('.le-m').boundingBox())!.width).toBeCloseTo(1.13 * em, 1);
      const bullet = entry.locator('.bul.b' + i);
      await expect(bullet).toBeVisible();
      if (i === 1) await expect(bullet).toHaveCSS('box-shadow', /inset/);
      expect(await entry.evaluate(el => getComputedStyle(el, '::before').content)).toBe('none');
      indents.push(await entry.evaluate(el => getComputedStyle(el).paddingLeft));
      expect(parseFloat(indents[i])).toBeCloseTo(i * 1.7 * em, 1);
    }
    const parent = row(editor, '키 검사');
    await parent.hover();
    const bytes = await read();
    await parent.locator('.le-f').click();
    await expect(parent.locator('.fcnt')).toHaveText('+2');
    await expect(row(editor, '하위 검사')).toHaveCount(0);
    const folds = async () => {
      const state = await readFile(join(root, 'MI/.mi/state.json'), 'utf8');
      return state ? JSON.parse(state)['editor-fold:' + journal] : undefined;
    };
    await expect.poll(folds).toHaveLength(1);
    expect(await read()).toBe(bytes);
    await openJournal(p, 'week');
    await expect(row(view(p, 'week'), '키 검사').locator('.fcnt')).toHaveText('+2');
    // The journal navigation entry restores the current mode. Switch within this tab.
    await view(p, 'week').locator('[data-jr-view=day]').click();
    await expect(parent.locator('.fcnt')).toHaveText('+2');
    await parent.locator('.le-f').click();
    await expect.poll(folds).toHaveLength(0);
    expect(await read()).toBe(bytes);
    await at(p, parent);
    await press('ArrowDown');
    await press('Home');
    await type('첫');
    await expect(row(editor, '첫하위 검사')).toHaveCount(1);
    await press('ArrowDown');
    await type('둘');
    await expect(row(editor, '손둘자 검사')).toHaveCount(1);
    await press('ArrowUp');
    await type('셋');
    await expect(row(editor, '첫하셋위 검사')).toHaveCount(1);
    await at(p, parent);
    await press('Tab');
    await expect.poll(read).toContain('  - 키 검사\n    - 첫하셋위 검사\n      - 손둘자 검사');
    await press('Shift+Tab');
    await expect.poll(read).toContain('- 키 검사\n  - 첫하셋위 검사\n    - 손둘자 검사');
    await at(p, last);
    await press('Enter');
    await expect(last).toHaveCSS('padding-left', indents[2]);
    await press('Enter');
    await expect(last).toHaveCSS('padding-left', indents[1]);
    await press('Enter');
    await expect(last.locator('.b0')).toBeVisible();
    await press('Enter');
    await expect(last).toHaveClass(/k-p/);
    await type('형제 검사');
    const group = '- 키 검사\n  - 첫하셋위 검사\n    - 손둘자 검사';
    await at(p, parent);
    await press('Alt+ArrowDown');
    await expect.poll(read).toContain('형제 검사\n' + group);
    await press('Alt+ArrowUp');
    await expect.poll(read).toContain(group + '\n형제 검사');
    await at(p, last);
    await press('Enter');
    await type('합치기');
    await check('Tab', '  합치기');
    await check('Control+1', '  - [ ] 합치기');
    await press('Home');
    for (const text of ['  - 합치기', '  합치기', '합치기', '형제 검사합치기']) await check('Backspace', text);
    await press('Enter');
    await expect.poll(read).toContain('형제 검사\n합치기');
    await check('Control+Alt+2', '## 합치기');
    await press('Home');
    await check('Backspace', '합치기');
    await press('Enter');
    await type('맨앞');
    await expect.poll(read).toContain('맨앞\n합치기');
    await at(p, last);
    const count = await lines.count();
    await editor.evaluate(el => {
      el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      for (const key of ['Enter', 'Tab', '1']) {
        const init = { bubbles: true, cancelable: true, key, ctrlKey: key === '1' };
        el.dispatchEvent(new KeyboardEvent('keydown', { ...init, isComposing: true, keyCode: 229 }));
      }
      el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '한' }));
    });
    await expect(lines).toHaveCount(count);
    await expect.poll(async () => (await read()).trimEnd().split('\n').at(-1)).toBe('합치기한');
    await press('Alt+Shift+d');
    await type(' ');
    const now = () => p.evaluate(() => new Date().toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit',
    }));
    const minute = await now();
    await press('Alt+Shift+t');
    const expected = [minute, await now()].map(t => '합치기한' + date + ' ' + t);
    await expect.poll(async () => expected.includes((await read()).trimEnd().split('\n').at(-1)!)).toBe(true);
    await view(p, 'today').locator('[data-jr-more]').click();
    await p.locator('.menu:visible').getByText('원문 보기',{exact:true}).click();
    await expect.poll(() => view(p, 'today').locator('pre.jr-raw:visible').textContent()).toBe(await read());
    await view(p, 'today').locator('[data-jr-more]').click();
    await p.locator('.menu:visible').getByText('편집으로 돌아가기',{exact:true}).click();
    await expect(pane.locator('.le')).toContainText('합치기한' + date);
  });
});

test('S3 · 토큰·중복 방지·상위 연결·표시 해제·계획 이동과 되돌리기', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const editor = currentDay(p).locator('.le');
    const file = join(root, journal);
    const read = () => readFile(file, 'utf8');
    const issues = join(root, 'MI/이슈');
    const files = async () => (await readdir(issues)).filter(n => /^T-\d+\.md$/.test(n)).sort();
    const initial = await files();
    const promote = () => p.keyboard.press('Control+Shift+Enter');
    await at(p, editor.locator('.le-l').last());
    await p.keyboard.press('Enter');
    await p.keyboard.insertText('승격 검사 @사람 ~내일 ! 제품:X 에픽:T-0501');
    await promote();
    const parent = row(editor, '승격 검사');
    await expect(parent.locator('.tchip')).toHaveText(/^T-\d{4,}$/);
    const id = (await parent.locator('.tchip').innerText()).trim();
    const issue = () => readFile(join(issues, id + '.md'), 'utf8');
    const bytes = await issue();
    for (const [key, value] of Object.entries({
      title: '승격 검사', requester: '사람', due: '2026-12-16', planned: date, mark: 'urgent',
      priority: 'high', f_product: 'X', parent: '[[T-0501]]',
    })) {
      expect(bytes.split('\n').find(s => s.startsWith(key + ':'))?.slice(key.length + 1).trim().replace(/^["']|["']$/g, '')).toBe(value);
    }
    expect(await files()).toEqual([...initial, id + '.md'].sort());
    const linked = '- [!] 승격 검사 @사람 ~내일 ! 제품:X 에픽:T-0501 [[' + id + ']]';
    expect((await read()).trimEnd().split('\n').at(-1)).toBe(linked);
    await at(p, parent);
    await promote();
    await expect(p.locator('.mi-peek')).toContainText(id);
    await p.locator('.mi-peek-close').click();
    expect(await files()).toHaveLength(initial.length + 1);
    expect((await read()).split('[[' + id + ']]')).toHaveLength(2);
    await at(p, parent);
    await p.keyboard.press('Enter');
    await p.keyboard.press('Tab');
    await p.keyboard.insertText('하위 승격');
    await promote();
    const child = row(editor, '하위 승격');
    await expect(child.locator('.tchip')).toHaveText(/^T-\d{4,}$/);
    const childId = (await child.locator('.tchip').innerText()).trim();
    const childFile = join(issues, childId + '.md');
    const childBytes = await readFile(childFile, 'utf8');
    const linkedBytes = await read();
    expect(childBytes).toContain('parent: "[[' + id + ']]"');
    expect(await read()).toContain(linked + '\n  - [ ] 하위 승격 [[' + childId + ']]');
    await at(p, child, 'Home');
    await p.keyboard.press('Backspace');
    await expect.poll(read).toBe(linkedBytes.replace('- [ ] 하위 승격 [[' + childId + ']]', '- 하위 승격'));
    // Removing the planned link clears planned. All other issue data must survive.
    const childMetadata = () => p.evaluate(path => {
      const { vault, metadataCache } = window.app!;
      const file = vault.getFileByPath(path);
      return file && metadataCache.getFileCache(file)?.frontmatter;
    }, 'MI/이슈/' + childId + '.md');
    await expect.poll(childMetadata).toMatchObject({
      mi_id: childId, title: '하위 승격', parent: '[[' + id + ']]', status: 'todo', priority: 'normal',
      level: 'issue', aliases: ['하위 승격'], planned: '', mark: '', due: '', requester: '', step: '',
    });
    await p.keyboard.press('Control+z');
    await expect.poll(read).toBe(linkedBytes);
    await expect.poll(() => readFile(childFile, 'utf8')).toBe(childBytes);
    await p.keyboard.press('Control+Shift+z');
    await expect.poll(read).toContain('\n  - 하위 승격');
    const before = await read();
    const block = linked + '\n  - 하위 승격';
    expect(before).toContain(block);
    await openJournal(p, 'week');
    const week = view(p, 'week');
    const days = week.locator('.jr-days:not(.mi-ghost)');
    const target = days.locator('.jr-day[data-day="2026-12-16"]');
    const chip = days.locator('.jr-day[data-day="' + date + '"] .tchip[data-issue="' + id + '"]');
    await expect.poll(issue).toMatch(/planned: ["']?2026-12-15/);
    await chip.locator('..').hover();
    await expect(chip).toHaveCSS('opacity', '1');
    await chip.dragTo(target.locator('.jr-day-head'), {steps: 12});
    const next = join(root, 'MI/일지/2026/2026-12-16.md');
    const destination = async () => readFile(next, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    await expect.poll(destination).toContain(block);
    expect((await destination()).split('[[' + id + ']]')).toHaveLength(2);
    expect(await read()).not.toContain(block);
    expect(await issue()).toMatch(/planned: ["']?2026-12-16/);
    expect(await issue()).toMatch(/due: ["']?2026-12-16/);
    await week.locator('.toast button').filter({ hasText: '되돌리기' }).click();
    await expect.poll(read).toBe(before);
    await expect.poll(issue).toMatch(/planned: ["']?2026-12-15/);
    expect(await destination()).not.toContain(block);
    expect(await files()).toHaveLength(initial.length + 2);
  });
});

test('S13 · 선택 서식 띠 12개·줄 전체 키·우클릭과 켬/끔·원문 왕복', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const pane = await openNote(p);
    const file = join(root, note);
    const read = () => readFile(file, 'utf8');
    const original = await read();
    const editor = pane.locator('.le');
    const bar = pane.getByRole('toolbar', { name: '줄 서식' });
    // The floating strip is available when the ribbon is collapsed.
    await pane.locator('.mi-ribbon [data-cmd=collapse]').click();
    await expect(pane.locator('.mi-ribbon')).toHaveClass(/\bmin\b/);
    const press = (key: string) => p.keyboard.press(key);
    await at(p, editor.locator('.le-l').first(), 'Home');
    await press('Enter');
    await p.keyboard.insertText('꾸미기 검사');
    const line = row(editor, '꾸미기 검사');
    await expect(bar).toBeHidden();
    await press('Shift+ArrowLeft');
    await press('Shift+ArrowLeft');
    await expect(bar).toBeVisible();
    await expect(bar.locator('button')).toHaveCount(12);
    const selection = await p.evaluate(() => document.getSelection()!.getRangeAt(0).getBoundingClientRect().toJSON());
    const toolbar = (await bar.boundingBox())!;
    expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(selection.top);
    expect(toolbar.x).toBeLessThan(selection.right);
    expect(toolbar.x + toolbar.width).toBeGreaterThan(selection.left);
    await shot(p, info, 'format');
    const selected = async (label: string, expected: string) => {
      await bar.getByRole('button', { name: label, exact: true }).click();
      await expect.poll(read).toContain('꾸미기 ' + expected + '\n');
      await expect(line.locator('.le-t')).toHaveText('꾸미기 검사');
    };
    for (const [label, expected] of [
      ['굵게', '**검사**'], ['기울임', '*검사*'], ['밑줄', '<u>검사</u>'], ['취소선', '~~검사~~'],
      ['형광펜', '==검사=='], ['빨강', '<span style="color:#e5484d">검사</span>'],
      ['주황', '<span style="color:#e8890c">검사</span>'], ['초록', '<span style="color:#2f9e5b">검사</span>'],
      ['파랑', '<span style="color:#3b74e6">검사</span>'], ['글자 키우기', '<span style="font-size:18px">검사</span>'],
      ['글자 줄이기', '<span style="font-size:13px">검사</span>'],
    ]) {
      await test.step(label, async () => {
        await selected(label, expected);
        await selected('서식 지우기', '검사');
      });
    }
    await press('ArrowRight');
    await expect(bar).toBeHidden();
    for (const [key, expected] of [
      ['Control+b', '**꾸미기 검사**'], ['Control+i', '*꾸미기 검사*'], ['Control+u', '<u>꾸미기 검사</u>'],
      ['Control+-', '~~꾸미기 검사~~'], ['Control+Alt+h', '==꾸미기 검사=='],
    ]) {
      await press('Home');
      await press('Shift+End');
      await press(key);
      await expect.poll(read).toContain('\n' + expected + '\n');
      await press('Control+Shift+n');
      await expect.poll(read).toContain('\n꾸미기 검사\n');
      await press('ArrowRight');
    }
    const context = async (label: string, on?: boolean) => {
      await line.locator('.le-t').click({ button: 'right' });
      const action = p.locator('.menu:visible .menu-item').filter({ has: p.getByText(label, { exact: true }) });
      await expect(action).toBeVisible();
      if (on !== undefined) {
        const checked = action.and(p.locator(':is([aria-checked=true], .is-checked, :has(.menu-item-icon.mod-checked, svg.lucide-check))'));
        await expect(checked).toHaveCount(Number(on));
      }
      await action.click();
    };
    await context('굵게');
    await expect.poll(read).toContain('**꾸미기 검사**');
    await context('편집기 단축키', true);
    await at(p, line);
    await press('Control+.');
    await expect(line).toHaveClass(/k-p/);
    await context('편집기 단축키', false);
    await at(p, line);
    await press('Control+.');
    await expect.poll(read).toContain('- **꾸미기 검사**');
    await context('붙여넣기 서식', true);
    await at(p, line);
    await press('Enter');
    await paste(editor, 'text/html', '<p><strong>일반 복사</strong></p>');
    await expect.poll(read).toContain('- 일반 복사\n');
    await context('붙여넣기 서식', false);
    await at(p, row(editor, '일반 복사'));
    await press('Enter');
    await paste(editor, 'text/html', '<ul><li><b>굵은 복사</b><ul><li>들여쓰기</li></ul></li><li>같은 깊이</li></ul>');
    await expect.poll(read).toContain('- **굵은 복사**\n  - 들여쓰기\n- 같은 깊이');
    await at(p, row(editor, '같은 깊이'));
    await press('Enter');
    await paste(editor, 'text/plain', '- [ ] 복제 검사 [[T-0517]]\n  - 복제 하위');
    await expect.poll(read).toContain('- [ ] 복제 검사\n  - 복제 하위');
    expect(await read()).not.toContain('[[T-0517]]');
    await expect(row(editor, '복제 검사').locator('.tchip')).toHaveCount(0);
    await raw(pane, file);
    const body = original.slice(original.indexOf('## 배경'));
    expect(await read()).toContain(body);
    const excel = pane.locator('.le .mi-excel').filter({ hasText: 'Excel 표' }).first();
    await expect(excel).toBeVisible();
    await expect(excel.locator('[data-excel-id] table td').first()).toBeVisible();
    await expect(excel.getByRole('button', {name:'표 도구'})).toBeEnabled();
    await nav(p).locator('[data-nav=today]').click();
    await openNote(p);
    await expect(line.locator('.le-t b')).toHaveText('꾸미기 검사');
  });
});

async function paste(editor: Locator, mime: string, value: string) {
  await editor.evaluate(async (el, { mime, value }) => {
    const data = new DataTransfer();
    if (mime === 'image/png') {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 120;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = 'steelblue';
      ctx.fillRect(0, 0, 800, 120);
      const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!), mime));
      data.items.add(new File([blob], value, { type: mime }));
    } else data.setData(mime, value);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, { mime, value });
}

test('S13 · 이미지 1개·자동/240/480/720/원본·핸들·링크 후보와 미리보기', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const pane = await openNote(p);
    const editor = pane.locator('.le');
    const file = join(root, note);
    const read = () => readFile(file, 'utf8');
    const attachments = join(root, 'MI/첨부');
    const initial = await readdir(attachments);
    const press = (key: string) => p.keyboard.press(key);
    await at(p, editor.locator('.le-l').first(), 'Home');
    await press('Enter');
    await paste(editor, 'image/png', '편집기검사.png');
    const image = editor.locator('.le-image').first();
    const img = image.locator('img');
    await expect.poll(() => readdir(attachments)).toHaveLength(initial.length + 1);
    const added = (await readdir(attachments)).filter(f => !initial.includes(f));
    expect(added).toHaveLength(1);
    await expect.poll(() => img.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBe(800);
    await expect(image.locator('.le-image-name')).toHaveText(added[0]);
    const prefix = '![[MI/첨부/' + added[0];
    const saved = async (size: string) => {
      await expect.poll(read).toContain(prefix + (size === 'auto' ? '' : '|' + size) + ']]');
      expect((await read()).split(prefix)).toHaveLength(2);
    };
    await saved('auto');
    const width = (label: string) => image.getByRole('button', { name: label, exact: true });
    for (const [label, value] of [['240', '240'], ['480', '480'], ['720', '720'], ['원본', 'orig'], ['자동', 'auto']]) {
      await width(label).click();
      await expect(width(label)).toHaveAttribute('aria-pressed', 'true');
      if (/^\d+$/.test(value)) await expect(img).toHaveAttribute('width', value);
      await saved(value);
    }
    await width('240').click();
    await saved('240');
    const handle = image.getByRole('button', { name: '이미지 크기 조절' });
    await handle.hover();
    const rect = (await handle.boundingBox())!;
    await p.mouse.down();
    await p.mouse.move(rect.x + rect.width / 2 + 80, rect.y + rect.height / 2, { steps: 6 });
    await p.mouse.up();
    await expect(img).toHaveAttribute('width', '320');
    await saved('320');
    await shot(p, info, 'image');
    await raw(pane, file);
    expect(await readdir(attachments)).toHaveLength(initial.length + 1);
    const first = editor.locator('.le-l').nth(1);
    await at(p, first, 'Home');
    await p.keyboard.type('[[');
    const choices = pane.getByRole('listbox', { name: '링크 후보' });
    await expect(choices).toBeVisible();
    await press('ArrowDown');
    await expect(choices.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
    await press('ArrowUp');
    await p.keyboard.insertText('T-0517');
    await expect(choices).toContainText('기준 시편 이미지 정리');
    await press('Enter');
    const issue = first.locator('[data-link="T-0517"]');
    await issue.hover();
    await expect(pane.locator('.le-link-popup')).toContainText('기준 시편 이미지 정리');
    await issue.click({ modifiers: ['Control'] });
    await expect(p.locator('.mi-peek')).toContainText('T-0517');
    await p.keyboard.press('Escape');
    await at(p, first);
    await p.keyboard.insertText(' [[');
    await p.keyboard.insertText('편광 조건');
    const name = '편광 조건 실험 노트';
    await choices.getByRole('option').filter({ hasText: name }).click();
    await expect.poll(read).toContain('[[T-0517]] [[' + name + ']]');
    const link = first.locator('[data-link="' + name + '"]');
    await link.hover();
    await expect(pane.locator('.le-link-popup')).toContainText('MI/노트/연구 개발/' + name + '.md');
    await shot(p, info, 'preview');
    await link.click({ modifiers: ['Control'] });
    await expect(view(p, 'note').locator('[data-note-title]')).toHaveValue(name);
    await expect(view(p, 'note').locator('.le')).toContainText('조명 방향별 차이 검토');
  });
});

async function attachmentHashes(root: string) {
  const folder = join(root, 'MI/첨부');
  return Promise.all((await readdir(folder)).sort().map(async file =>
    [file, createHash('sha256').update(await readFile(join(folder, file))).digest('hex')]));
}

for (const [kind, action] of [['단일', 'Backspace'], ['다단', 'Delete'], ['일지', 'menu']]) {
  test('WP25-2 이미지 삭제와 이력 · ' + kind + ' ' + action, async ({}, info) => {
    const target = kind === '일지' ? journal : note;
    const embed = '![둘째](MI/첨부/w03-edge-compare.png){width=240}';
    await desktop(info, async (p, root) => {
      const pane = kind === '일지' ? currentDay(p) : await openNote(p);
      const area = pane.locator('.le').last();
      const file = join(root, target);
      const read = () => readFile(file, 'utf8');
      const line = row(area, '직전 입력');
      await at(p, line);
      if (kind === '다단') {
        const select = area.locator('[data-editor="select-image"]');
        await select.click();
        await p.keyboard.press('Alt+ArrowLeft');
        await expect(pane.locator('.le').first()).toBeFocused();
        await expect(select).toHaveAttribute('aria-pressed', 'false');
        await at(p, line);
      }
      if (kind === '단일') {
        await paste(area, 'image/png', '합성검사.png');
        await expect.poll(read).toContain('합성검사');
        await at(p, line);
      }
      const hashes = await attachmentHashes(root);
      const before = (await read()).replace('직전 입력', '직전 입력xyz');
      const after = before.replace(embed + '\n', '');
      await p.keyboard.type('xyz');
      const image = area.locator('img[alt="둘째"]');
      if (action === 'menu') {
        await image.click({ button: 'right' });
        await p.locator('.menu:visible').getByText('본문에서 이미지 삭제', { exact: true }).click();
      } else {
        await image.click();
        await p.keyboard.press(action);
      }
      await expect(image).toHaveCount(0);
      await expect.poll(read).toBe(after);
      await expect(area).toBeFocused();
      await p.keyboard.press('Control+z');
      await expect.poll(read).toBe(before);
      await expect(image).toBeVisible();
      await p.keyboard.press('Control+Shift+z');
      await expect.poll(read).toBe(after);
      await expect(image).toHaveCount(0);
      await p.evaluate(kind => window.app!.workspace.getLeavesOfType(kind)[0].detach(), kind === '일지' ? 'mi-today' : 'mi-note');
      // The linked note now replaces the journal in the same history-enabled tab.
      await nav(p).locator('[data-nav=today]').click();
      if (kind !== '일지') await openNote(p);
      await expect(area).toContainText('직전 입력xyz');
      await expect(image).toHaveCount(0);
      expect(await read()).toBe(after);
      expect(await attachmentHashes(root)).toEqual(hashes);
    }, 'dark', async vault => {
      const file = join(vault, target);
      const header = (await readFile(file, 'utf8')).split('---')[1];
      await writeFile(file, '---' + header + '---\n배경 T-0517\n![[MI/첨부/w03-edge-compare.png|480]]\n' +
        (kind === '다단' ? '<!-- column -->\n' : '') + '직전 입력\n' + embed + '\n이후 본문\n');
    });
  });
}

test('WP25-2 누락 이미지 · 선택 해제, 조합, 연속 키, 빈 문서와 실행 취소', async ({}, info) => {
  await desktop(info, async (p, root) => {
    await nav(p).locator('[data-node="' + note + '"]').click();
    const area = view(p, 'note').locator('.le');
    const missing = area.locator('.le-image-missing');
    await missing.click();
    await p.keyboard.press('Escape');
    await p.keyboard.press('Delete');
    await expect(missing).toBeVisible();
    await missing.click();
    await area.dispatchEvent('keydown', { key: 'Delete', isComposing: true });
    await expect(missing).toBeVisible();
    await area.evaluate(el => {
      for (const repeat of [false, true]) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', repeat, bubbles: true, cancelable: true }));
    });
    await expect(area.getByRole('button', { name: '눌러서 쓰기' })).toBeVisible();
    await expect(missing).toHaveCount(0);
    await expect.poll(() => readFile(join(root, note), 'utf8')).not.toContain('누락.png');
    await p.keyboard.press('Control+z');
    await expect(missing).toBeVisible();
  }, 'light', async vault => {
    await writeFile(join(vault, note), '---\nmi_type: note\nmi_id: N-0001\n---\n![[누락.png]]\n');
  });
});

test('WP25-2 이미지 선택과 일반 삭제, beforeinput, 명령 대상 재검사', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const pane = await openNote(p);
    const area = pane.locator('.le');
    const image = area.locator('.le-image').first();
    const select = image.locator('[data-editor="select-image"]');
    const command = (checking: boolean) => p.evaluate(checking => {
      const cmd = window.app!.commands.commands['mi-planner:remove-image-embed'] as unknown as { checkCallback(checking: boolean): boolean };
      return cmd.checkCallback(checking);
    }, checking);
    const file = join(root, note);
    const read = () => readFile(file, 'utf8');
    const before = await read();
    await select.focus();
    await p.keyboard.press('Enter');
    await expect(select).toHaveAttribute('aria-pressed', 'true');
    expect(await command(true)).toBe(true);
    await image.getByRole('button', { name: '240', exact: true }).click();
    await expect(image.locator('img')).toHaveAttribute('width', '240');
    expect(await command(true)).toBe(false);
    await select.click();
    await at(p, area.locator('.le-l').first());
    await p.keyboard.press('Backspace');
    await expect(area.locator('.le-l').first()).toHaveText(/배$/);
    await expect(select).toHaveAttribute('aria-pressed', 'false');
    await select.click();
    await expect(area).toBeFocused();
    await area.evaluate(el => el.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'deleteContentForward', bubbles: true, cancelable: true,
    })));
    await expect(area.locator('.le-image')).toHaveCount(0);
    await p.keyboard.press('Control+z');
    await expect(select).toBeVisible();
    await image.locator('img').click({ button: 'right' });
    await expect(p.locator('.menu:visible').getByText('왼쪽에 단 추가', { exact: true })).toBeVisible();
    await p.keyboard.press('Escape');
    await select.click();
    expect(await command(false)).toBe(true);
    await expect(area.locator('.le-image')).toHaveCount(0);
    await expect.poll(read).not.toContain('![[MI/첨부/w03-edge-compare.png');
    expect(await read()).toBe(before.replace('## 배경', '## 배').replace(/!\[\[MI\/첨부\/w03-edge-compare\.png\|480\]\]\r?\n/, ''));
    expect(await command(true)).toBe(false);
  });
});

for (const theme of ['light', 'dark']) test('WP25-2 Visual QA · 이미지 선택과 탐색기 · ' + theme, async ({}, info) => {
  await desktop(info, async p => {
    const pane = await openNote(p);
    const button = pane.locator('.le-image [data-editor="select-image"]').first();
    await expect.poll(() => button.locator('img').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(button).toHaveCSS('outline-style', 'solid');
    expect(await button.evaluate(el => {
      const style = getComputedStyle(el);
      return parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
    })).toBeLessThanOrEqual(0);
    await p.mouse.move(900, 800);
    const image = await p.screenshot({ path: join(repo, 'qa/screens/WP-25/image-' + theme + '.png'), scale: 'css', animations: 'disabled' });
    expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1440, 900]);
  }, theme);
});

const transferEmbed = '![[MI/첨부/w03-edge-compare.png|240]]';

async function transferFixture(vault: string, target: string) {
  const file = join(vault, target);
  const header = (await readFile(file, 'utf8')).split('---')[1];
  await writeFile(file, '---' + header + '---\n배경 T-0517\n' + transferEmbed + '\n중간 줄\n끝 줄\n');
}

async function dragImage(p: Page, area: Locator) {
  const image = area.locator('.le-image img').first();
  await image.scrollIntoViewIfNeeded();
  const start = (await image.boundingBox())!;
  const end = (await row(area, '끝 줄').boundingBox())!;
  await p.mouse.move(start.x + 12, start.y + 12);
  await p.mouse.down();
  await p.mouse.move(end.x + 48, end.y + end.height - 2, { steps: 9 });
  await expect(area.locator('[data-image-drop="after"]')).toBeVisible();
}

for (const kind of ['노트', '일지']) {
  const target = kind === '일지' ? journal : note;
  test('WP25-7 이미지 잘라내기·붙여넣기·복사와 이력 · ' + kind, async ({}, info) => {
    await desktop(info, async (p, root) => {
      const pane = kind === '일지' ? currentDay(p) : await openNote(p);
      const area = pane.locator('.le').last();
      const read = () => readFile(join(root, target), 'utf8');
      const before = await read();
      const cut = before.replace(transferEmbed + '\n', '');
      const pasted = cut.replace('끝 줄', '끝 \n' + transferEmbed + '\n줄');
      const hashes = await attachmentHashes(root);
      const image = area.locator('.le-image img');
      await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      await image.click();
      await p.keyboard.press('Control+x');
      await expect(image).toHaveCount(0);
      await expect.poll(read).toBe(cut);
      await expect.poll(() => p.evaluate(() => navigator.clipboard.readText())).toBe(transferEmbed);
      expect(await p.evaluate(async () => (await navigator.clipboard.read()).flatMap(i => i.types))).toContain('image/png');
      await p.keyboard.press('Control+z');
      await expect.poll(read).toBe(before);
      await p.keyboard.press('Control+Shift+z');
      await expect.poll(read).toBe(cut);
      await at(p, row(area, '끝 줄'));
      await p.keyboard.press('ArrowLeft');
      await p.keyboard.press('Control+v');
      await expect.poll(read).toBe(pasted);
      await expect(image).toHaveCount(1);
      await p.keyboard.press('Control+z');
      await expect.poll(read).toBe(cut);
      await p.keyboard.press('Control+Shift+z');
      await expect.poll(read).toBe(pasted);
      await p.evaluate(async () => {
        await navigator.clipboard.writeText('이전 값');
        Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async () => { throw Error('PNG'); } });
      });
      await image.click();
      await p.keyboard.press('Control+c');
      await expect.poll(() => p.evaluate(() => navigator.clipboard.readText())).toBe(transferEmbed);
      await expect(image).toHaveCount(1);
      await at(p, row(area, '중간 줄'), 'Home');
      await p.keyboard.press('Control+v');
      await expect(image).toHaveCount(2);
      await expect.poll(read).toBe(pasted.replace('중간 줄', transferEmbed + '\n중간 줄'));
      expect(await attachmentHashes(root)).toEqual(hashes);
    }, 'dark', vault => transferFixture(vault, target));
  });

  test('WP25-7 이미지 이동·취소와 이력 · ' + kind, async ({}, info) => {
    await desktop(info, async (p, root) => {
      const pane = kind === '일지' ? currentDay(p) : await openNote(p);
      const area = pane.locator('.le').last();
      const hashes = await attachmentHashes(root);
      const read = () => readFile(join(root, target), 'utf8');
      const before = await read();
      const after = before.replace(transferEmbed + '\n', '') + transferEmbed + '\n';
      await dragImage(p, area);
      await p.keyboard.press('Escape');
      await expect(area.locator('[data-image-drop]')).toHaveCount(0);
      await p.mouse.up();
      expect(await read()).toBe(before);
      await dragImage(p, area);
      await p.mouse.up();
      await expect.poll(read).toBe(after);
      await p.keyboard.press('Control+z');
      await expect.poll(read).toBe(before);
      await p.keyboard.press('Control+Shift+z');
      await expect.poll(read).toBe(after);
      expect(await attachmentHashes(root)).toEqual(hashes);
    }, 'dark', vault => transferFixture(vault, target));
  });
}

test('WP25-7 노트에서 일지의 할일 앞으로 복사 · 직전 입력과 할일 보존', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const hashes = await attachmentHashes(root);
    const read = () => readFile(join(root, journal), 'utf8');
    const before = await read();
    await nav(p).locator('[data-node="' + note + '"]').click();
    const image = view(p, 'note').locator('.le-image img');
    await image.click();
    await p.keyboard.press('Control+c');
    await expect.poll(() => p.evaluate(() => navigator.clipboard.readText())).toBe(transferEmbed);
    await nav(p).locator('[data-nav=today]').click();
    const area = currentDay(p).locator('.le');
    await at(p, row(area, '확인할 일'));
    await p.keyboard.type('abc');
    await p.keyboard.press('Home');
    await p.keyboard.press('Control+v');
    const typed = before.replace('확인할 일', '확인할 일abc');
    await expect.poll(read).toBe(typed.replace('- [ ]', transferEmbed + '\n- [ ]'));
    await p.keyboard.press('Control+z');
    await expect.poll(read).toBe(typed);
    expect(await attachmentHashes(root)).toEqual(hashes);
  }, 'dark', async vault => {
    await transferFixture(vault, note);
    const file = join(vault, journal);
    const header = (await readFile(file, 'utf8')).split('---')[1];
    await writeFile(file, '---' + header + '---\n배경 T-0517\n- [ ] 확인할 일\n');
  });
});

test('WP25-7 텍스트 선택·조합·클립보드 쓰기 거부 시 이미지 보존', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const area = (await openNote(p)).locator('.le').last();
    const image = area.locator('.le-image img');
    const read = () => readFile(join(root, note), 'utf8');
    const before = await read();
    await at(p, row(area, '중간 줄'));
    await p.keyboard.press('Shift+Home');
    await p.keyboard.press('Control+c');
    await expect.poll(() => p.evaluate(() => navigator.clipboard.readText())).toBe('중간 줄');
    await p.keyboard.press('Control+x');
    await expect.poll(read).toBe(before.replace('중간 줄', ''));
    await p.keyboard.press('Control+v');
    await expect.poll(read).toBe(before);
    await image.click();
    await area.dispatchEvent('keydown', { key: 'x', code: 'KeyX', ctrlKey: true, isComposing: true });
    await area.dispatchEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, keyCode: 229 });
    expect(await p.evaluate(() => navigator.clipboard.readText())).toBe('중간 줄');
    await p.evaluate(() => {
      // Obsidian can rebind writeText while the trust settings window is open.
      const denied = (key: string) => async () => {
        document.body.dataset.denied = key;
        throw new DOMException('denied', 'NotAllowedError');
      };
      for (const key of ['write', 'writeText']) {
        const reject = denied(key);
        Object.defineProperty(navigator.clipboard, key, { configurable: true, get: () => reject, set: () => {} });
      }
    });
    await p.keyboard.press('Control+x');
    await expect(p.locator('body')).toHaveAttribute('data-denied', 'writeText');
    if (process.env.MI_QA_KEEP_SETTINGS !== '1') await expect(p.getByText(/클립보드에 쓰지 못했어요/).first()).toBeVisible();
    await expect(image).toHaveCount(1);
    expect(await read()).toBe(before);
  }, 'dark', vault => transferFixture(vault, note));
});

for (const theme of ['light', 'dark']) test('WP25-7 Visual QA · 이미지 이동 · ' + theme, async ({}, info) => {
  await desktop(info, async p => {
    const area = (await openNote(p)).locator('.le').last();
    await dragImage(p, area);
    const marker = area.locator('[data-image-drop]');
    await expect(marker).not.toHaveCSS('box-shadow', 'none');
    const image = await p.screenshot({ path: join(repo, 'qa/screens/WP-25/image-move-' + theme + '.png'), scale: 'css', animations: 'disabled' });
    expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1440, 900]);
    await p.mouse.up();
  }, theme, vault => transferFixture(vault, note));
});

async function openFindNote(p:Page) {
  await p.evaluate(async path => {
    const app = window.app!;
    await app.workspace.getLeaf('tab').setViewState({ type:'mi-note', active:true, state:{file:path,ref:'N-0001'} });
  },note);
  const pane = view(p,'note');
  await expect(pane.locator('.le').first()).toContainText('배경');
  return pane;
}
const findBar = (p: Page) => p.locator('.mi-find:not(.mi-ghost)');
async function showOptions(bar: Locator) {
  const button = bar.locator('[data-find=options]');
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click();
  await expect(bar.locator('.find-options')).toBeVisible();
}
const secondNote = 'MI/노트/비교/TSV Reveal 설비사 간 검출력 비교.md';
async function findFixture(vault: string) {
  const a = join(vault, note);
  await writeFile(join(vault, 'MI/.mi/state.json'), JSON.stringify({
    'noteIcon:N-9911': { shape: 'microscope', color: 'teal' },
  }));
  await writeFile(a, (await readFile(a,'utf8')).split('## 배경')[0] +
    '## 배경\n가나 한글시료\n**가나**\n<!-- column -->\n## 접힌 제목\n가나\n## 확인\n직전 입력 한글시료 [[대상|보호어]]\n');
  await mkdir(join(vault,'MI/노트/비교'),{recursive:true});
  await writeFile(join(vault,secondNote),'---\nmi_type: note\nmi_id: N-9911\n---\n첫째 단\n<!-- column -->\n둘째 단 한글시료\n');
}

test('WP45 editor Ctrl+Home/End and Ctrl+Shift+End', async ({}, info) => {
  await desktop(info, async p => {
    const pane = await openFindNote(p);
    await at(p, row(pane, '가운데'));
    const selection = () => p.evaluate(() => {
      const s = document.getSelection()!;
      return [s.anchorNode?.textContent, s.anchorOffset, s.focusNode?.textContent, s.focusOffset];
    });
    await p.keyboard.press('Control+Home');
    expect(await selection()).toEqual(['배경', 0, '배경', 0]);
    await p.keyboard.press('Control+Shift+End');
    expect(await selection()).toEqual(['배경', 0, '마지막', 3]);
    await p.keyboard.press('Control+Home');
    await p.keyboard.press('Control+End');
    expect(await selection()).toEqual(['마지막', 3, '마지막', 3]);
  }, 'dark', async vault => {
    const file = join(vault, note);
    await writeFile(file, (await readFile(file, 'utf8')).split('## 배경')[0] + '## 배경\n가운데\n마지막\n');
  });
});

test('WP25-6 현재 본문 찾기', async ({},info) => {
  await desktop(info,async p=>{
    const pane = await openFindNote(p);
    await row(pane,'접힌 제목').locator('.le-f').click();
    await at(p,row(pane,'직전 입력'));
    await p.keyboard.insertText('가나');
    await p.keyboard.press('Control+f');
    const bar = findBar(p), input = bar.getByLabel('찾기',{exact:true}), count = bar.locator('output');
    await expect(input).toBeFocused();
    await input.fill('가나');
    await expect(count).toHaveText('1/4');
    for (const [key,value] of [['Enter','2/4'],['Shift+Enter','1/4'],['Shift+F3','4/4'],['F3','1/4'],['Enter','2/4'],['Enter','3/4']]) {
      await p.keyboard.press(key); await expect(count).toHaveText(value);
    }
    expect(await p.evaluate(()=>['mi-match','mi-current'].map(key=>CSS.highlights.get(key)?.size))).toEqual([4,1]);
    await input.dispatchEvent('compositionstart');
    for (const key of ['Enter','Escape','F3','Control+f','Control+Shift+f']) await p.keyboard.press(key);
    await expect(count).toHaveText('3/4');
    await input.dispatchEvent('compositionend');
    await input.fill('한글');
    await expect(count).toHaveText('1/2');
    await input.press('Escape');
    await expect(bar).toHaveCount(0);
    await p.keyboard.insertText('다');
    await expect(row(pane,'직전 입력')).toContainText('가나다');
    await p.keyboard.press('Control+f');
    await input.fill('보호어');
    await showOptions(bar);
    await expect(bar.getByText('하나 바꾸기')).toBeDisabled();
    await input.fill('가나');
    await bar.getByLabel('바꿀 내용').fill('다라');
    await bar.getByText('하나 바꾸기').click();
    await expect(count).toHaveText('1/3');
    await bar.getByText('모두 바꾸기').click();
    await expect(bar.locator('.find-status')).toHaveText('3곳을 바꿨어요.');
    await expect(count).toBeEmpty();
    await input.press('Escape');
    await p.keyboard.press('Control+z');
    await expect(row(pane,'직전 입력')).toContainText('가나다');
    await p.keyboard.press('Control+Shift+z');
    await expect(row(pane,'직전 입력')).toContainText('다라다');
  },'dark',findFixture);
});

test('WP25-6 전체 바꾸기 확인',async ({},info)=>{
  await desktop(info,async (p,root)=>{
    const pane=await openFindNote(p);
    await at(p,row(pane,'직전 입력'));
    const a=join(root,note), b=join(root,secondNote), bar=findBar(p);
    const before=await Promise.all([a,b].map(path=>readFile(path,'utf8')));
    await openAllNotesFind(p);
    const input=bar.getByLabel('찾기',{exact:true});
    await expect(input).toBeFocused();
    await input.fill('한글시료');
    await expect(bar.locator('[data-find-group]')).toHaveCount(2);
    await expect(bar.locator('[data-find-group="N-9911"] header [data-note-icon="N-9911"][data-shape="microscope"][data-color="teal"] svg')).toBeVisible();
    await expect(bar.locator('[data-find-group="N-0001"] header [data-note-icon="N-0001"] svg')).toBeVisible();
    await bar.locator('[data-find-group="N-9911"] [data-hit]').click();
    await expect(view(p,'note').locator('.le').nth(1)).toContainText('둘째 단');
    await expect.poll(()=>p.evaluate(()=>Array.from(CSS.highlights.get('mi-current')??[])[0]?.toString())).toBe('한글시료');
    await bar.getByLabel('바꿀 내용').fill('합성결과');
    const all=bar.getByText('모두 바꾸기',{exact:true});
    const backups=async()=>readdir(join(root,'MI/.mi/archive'),{recursive:true}).catch((e)=>{if(e.code==='ENOENT')return [];throw e});
    const initial=await backups();
    await all.click();
    await expect(bar).toContainText('노트 2개에서 3건을 바꿀까요?');
    await expect(bar.locator('[data-confirm]')).toContainText(secondNote);
    await p.keyboard.press('Escape');
    expect(await backups()).toEqual(initial);
    await all.click();
    const field = bar.getByLabel('바꿀 내용');
    await field.focus();
    await field.dispatchEvent('compositionstart');
    await expect(bar.locator('[data-confirm]')).toHaveCount(0);
    await field.dispatchEvent('compositionend');
    await field.fill('새결과');
    await field.fill('합성결과');
    await all.click();
    await bar.getByText('바꾸기 실행').click();
    await expect(bar.locator('[data-restore]')).toHaveCount(2);
    for(const [i,path] of [a,b].entries())expect(await readFile(path,'utf8')).toBe(before[i].replaceAll('한글시료','합성결과'));
    await bar.locator('[data-restore="N-9911"]').click();
    await expect.poll(()=>readFile(b,'utf8')).toBe(before[1]);
    expect(await readFile(a,'utf8')).toContain('합성결과');
  },'dark',findFixture);
});

test('WP25-6 일지와 월간 편집기 · 첫 Esc와 한글 찾기',async({},info)=>{
  await desktop(info,async p=>{
    for (const kind of ['today','week','day','month']) {
      if (kind==='week') await openJournal(p, 'week');
      if (kind==='day') await nav(p).locator('[data-date="2026-12-14"]').click();
      if (kind==='month') {
        await openJournal(p, 'month');
        await view(p,'month').locator('.mog [data-day="'+date+'"] [data-mini-edit]').click();
      }
      const editor=kind==='week'?view(p,kind).locator('[data-day="'+date+'"]'):
        kind==='month'?p.locator('.mi-month-edit[data-day-panel]'):currentDay(p);
      await editor.locator('.le-t').first().click();
      await p.keyboard.press('Control+f');
      const bar=findBar(p);
      await bar.getByLabel('찾기',{exact:true}).fill(kind==='day'?'T-0512':'T-0517');
      await expect(bar.locator('output')).toHaveText(/^1\//);
      await showOptions(bar);
      await expect(bar.getByText('하나 바꾸기')).toBeDisabled();
      await p.keyboard.press('Escape');
      await expect(bar).toHaveCount(0);
      await expect(editor.locator('.le').first()).toBeFocused();
    }
  });
});

for(const css of ['Aurora','Graphite']) for(const theme of ['dark','light']) {
  test('WP25-visual 본문 찾기 · '+css+' '+theme,async({},info)=>{
    await desktop(info,async p=>{
      const pane=await openFindNote(p);
      await at(p,row(pane,'직전 입력'));
      await p.keyboard.press('Control+f');
      const bar=findBar(p);
      const capture=async(name:string)=>{
        const image=await p.screenshot({path:join(repo,'qa/screens/WP-25/find-'+name+'-'+css.toLowerCase()+'-'+theme+'.png'),scale:'css',animations:'disabled'});
        expect([image.readUInt32BE(16),image.readUInt32BE(20)]).toEqual([1440,900]);
      };
      await bar.getByLabel('찾기',{exact:true}).fill('한글시료');
      await expect(bar.locator('output')).toHaveText('1/2');
      await capture('local');
      await showOptions(bar);
      await bar.getByText('전체 노트',{exact:true}).click();
      await expect(bar.locator('output')).toHaveText('1/3');
      await bar.getByLabel('바꿀 내용').fill('합성결과');
      await capture('groups');
      await bar.getByText('모두 바꾸기').click();
      await expect(bar.locator('[data-confirm]')).toBeVisible();
      await capture('confirm');
    },theme,findFixture,'MI '+css);
  });
}

test('WP25-6 HTML 원문과 더 보기 · 연속 입력, 대소문자, 닫힌 노트',async({},info)=>{
  await desktop(info,async(p,root)=>{
    const pane=await openFindNote(p);
    await at(p,row(pane,'직전 입력'));
    await openAllNotesFind(p);
    const bar=findBar(p),query=bar.getByLabel('찾기',{exact:true});
    await query.fill('한글시료');
    await query.fill('caseonly');
    await expect(bar.locator('output')).toHaveText('1/8');
    await bar.getByLabel('대소문자 구분').click();
    await expect(bar.locator('output')).toHaveText('1/7');
    await expect(bar.locator('[data-hit]')).toHaveCount(5);
    await bar.locator('[data-more]').click();
    await expect(bar.locator('[data-hit]')).toHaveCount(7);
    await bar.getByLabel('바꿀 내용').fill('완료');
    await bar.getByText('모두 바꾸기').click();
    await bar.getByText('바꾸기 실행').click();
    await expect(bar.locator('[data-restore]')).toHaveCount(1);
    expect(await readFile(join(root,secondNote),'utf8')).toContain('CaseOnly '+'완료 '.repeat(7));
    await query.fill('원본시료');
    await bar.locator('[data-hit]').click();
    const source=view(p,'note').getByLabel('HTML 원문');
    const selected=()=>source.evaluate((t:HTMLTextAreaElement)=>t.value.slice(t.selectionStart,t.selectionEnd));
    await expect.poll(selected).toBe('원본시료');
    await showOptions(bar);
    await expect(bar.getByText('하나 바꾸기')).toBeDisabled();
    await query.press('Escape');
    await source.fill('<p>긴 합성 문장을 추가했습니다.</p>\n<p>수정시료</p>');
    await source.press('Control+f');
    await query.fill('수정시료');
    await expect.poll(selected).toBe('수정시료');
  },'dark',async vault=>{
    await findFixture(vault);
    const path=join(vault,secondNote);
    await writeFile(path,(await readFile(path,'utf8'))+'CaseOnly '+'caseonly '.repeat(7)+'\n');
    await writeFile(join(vault,'MI/노트/원본.md'),'---\r\nmi_type: note\r\nmi_id: N-9912\r\nmi_page: html\r\n---\r\n<p>첫 줄</p>\r\n<p>원본시료</p>\r\n');
  });
});

test('WP25-6 한 건 치환 뒤 다른 노트의 원래 일치로 이동',async({},info)=>{
  await desktop(info,async p=>{
    const pane=await openFindNote(p);
    await at(p,row(pane,'직전 입력'));
    await openAllNotesFind(p);
    const bar=findBar(p);
    await bar.getByLabel('찾기',{exact:true}).fill('한글시료');
    await expect(bar.locator('output')).toHaveText('1/3');
    const first=await bar.locator('[data-find-group]').first().getAttribute('data-find-group');
    await bar.locator('[data-find-group]').first().locator('[data-hit]').last().click();
    await expect.poll(()=>p.evaluate(()=>CSS.highlights.get('mi-current')?.size)).toBe(1);
    await bar.getByLabel('바꿀 내용').fill('한글시료추가');
    await bar.getByText('하나 바꾸기').click();
    await expect(bar.locator('[data-find-group]').nth(1).locator('[aria-current=true]')).toHaveCount(1);
    expect(await bar.locator('[data-find-group]').nth(1).getAttribute('data-find-group')).not.toBe(first);
    await expect(bar.locator('[data-find-group]').first()).toContainText('한글시료추가');
    await expect.poll(()=>p.evaluate(()=>CSS.highlights.get('mi-current')?.size)).toBe(1);
  },'dark',findFixture);
});

test('WP25-6 전체 바꾸기 · 도중 보관 실패와 후속 편집 보호',async({},info)=>{
  await desktop(info,async(p,root)=>{
    const pane=await openFindNote(p);
    await at(p,row(pane,'직전 입력'));
    await openAllNotesFind(p);
    const bar=findBar(p);
    await bar.getByLabel('찾기',{exact:true}).fill('한글시료');
    await expect(bar.locator('output')).toHaveText('1/3');
    await bar.getByLabel('바꿀 내용').fill('부분성공');
    await bar.getByText('모두 바꾸기').click();
    const initial=await readFile(join(root,secondNote),'utf8');
    await p.evaluate(path=>{
      const adapter=window.app!.vault.adapter,exists=adapter.exists.bind(adapter);
      adapter.exists=async(file,...args)=>{
        if(file.startsWith('MI/.mi/archive/')&&file.endsWith('/'+path+'.bak')) throw Error('합성 보관 실패');
        return exists(file,...args);
      };
    },secondNote);
    await bar.getByText('바꾸기 실행').click();
    await expect(bar).toContainText('완료 1개 2건');
    await expect(bar).toContainText('미처리 0개 0건');
    await expect(bar.locator('[data-restore]')).toHaveCount(1);
    expect(await readFile(join(root,secondNote),'utf8')).toBe(initial);
    const current=await readFile(join(root,note),'utf8');
    expect(current).toContain('부분성공');
    await p.evaluate(async path=>{
      const v=window.app!.vault;
      await v.process(v.getFileByPath(path)!,text=>text+'외부 변경\n');
    },note);
    await bar.locator('[data-restore]').click();
    await expect(bar).toContainText('본문이 바뀌었어요');
    expect(await readFile(join(root,note),'utf8')).toBe(current+'외부 변경\n');
  },'dark',findFixture);
});

test('WP25-6 표와 긴 문서 · 역방향 선택과 스크롤 복귀',async({},info)=>{
  await desktop(info,async p=>{
    const pane=await openFindNote(p);
    const target=row(pane,'선택할문장').locator('.le-t');
    await target.click();
    await target.evaluate(el=>document.getSelection()!.setBaseAndExtent(el.firstChild!,5,el.firstChild!,1));
    const scroll=()=>pane.locator('[data-editor-host]').evaluate(el=>el.scrollTop);
    const before=await scroll();
    expect(before).toBeGreaterThan(0);
    const bar=findBar(p), query=bar.getByLabel('찾기',{exact:true});
    await p.keyboard.press('Control+f');
    await query.fill('가나');
    await expect(bar.locator('output')).toHaveText('1/3');
    // Closing the bar stays on the match, as in Word and VS Code. It used to jump back to the old place.
    await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const found=await scroll();
    expect(found).not.toBe(before);
    await query.press('Escape');
    await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await scroll()).toBe(found);
    expect(await pane.evaluate(()=>{
      const s=document.getSelection()!;
      return [document.activeElement?.matches('.le'),s.isCollapsed,s.anchorNode?.textContent?.slice(s.anchorOffset,s.anchorOffset+2)];
    })).toEqual([true,true,'가나']);
    const field=pane.locator('textarea.note-table-cell').last();
    await field.dblclick();
    await p.keyboard.press('Control+f');
    await query.fill('보호셀');
    await expect(bar.locator('output')).toHaveText('1/1');
    await showOptions(bar);
    await expect(bar.getByText('하나 바꾸기')).toBeDisabled();
    await expect(pane.locator('[data-find-cell]')).toHaveCount(1);
    await query.press('Escape');
    await expect(pane.locator('[data-find-cell]')).toHaveCount(0);
    await expect(field).toBeFocused();
  },'light',async vault=>{
    await findFixture(vault);
    const path=join(vault,note);
    await writeFile(path,(await readFile(path,'utf8'))+'긴 본문\n'.repeat(90)+'선택할문장\n\n| 제목 |\n| --- |\n| 보호셀 |\n');
  });
});

test('WP25-6 현재 범위에 머무는 동안 닫힌 노트 변경과 재열기',async({},info)=>{
  await desktop(info,async(p,root)=>{
    const pane=await openFindNote(p);
    await at(p,row(pane,'직전 입력'));
    await openAllNotesFind(p);
    const bar=findBar(p),query=bar.getByLabel('찾기',{exact:true});
    await query.fill('한글시료');
    await expect(bar.locator('output')).toHaveText('1/3');
    await bar.getByText('현재 노트',{exact:true}).click();
    await expect(bar.locator('output')).toHaveText('1/2');
    await p.evaluate(async path=>{
      const v=window.app!.vault;
      await v.process(v.getFileByPath(path)!,text=>text.replace('한글시료','닫힌수정'));
    },secondNote);
    await expect.poll(()=>readFile(join(root,secondNote),'utf8')).toContain('닫힌수정');
    await query.fill('닫힌수정');
    await expect(bar.locator('output')).toHaveText('0/0');
    await showOptions(bar);
    await bar.getByText('전체 노트',{exact:true}).click();
    await expect(bar.locator('output')).toHaveText('1/1');
    await bar.getByLabel('바꿀 내용').fill('저장결과');
    await bar.getByText('모두 바꾸기').click();
    await bar.getByText('바꾸기 실행').click();
    await expect(bar.locator('[data-restore]')).toHaveCount(1);
    await query.fill('저장결과');
    await bar.locator('[data-hit]').click();
    await expect(view(p,'note').locator('.le').nth(1)).toContainText('저장결과');
  },'dark',findFixture);
});

const linkNotes = ['hbm 기준', '비교 HBM 결과', '오늘 평가 hbm', '링크 작성'];
async function linkFixture(vault: string) {
  for (const [i, title] of linkNotes.entries()) {
    await writeFile(join(vault, 'MI/노트', title + '.md'), [
      '---', 'mi_type: note', 'mi_id: N-950' + i, 'mi_order: ' + i,
      'aliases: [합성별명' + i + ']', '---', '합성 기록', '',
    ].join('\n'));
  }
}

async function openLinkNotes(p: Page, order: number[]) {
  // The editor harness freezes the journal date, while the vault uses real file times.
  let time = Date.now() + 60000;
  const pane = view(p, 'note');
  for (const i of [...order, 3]) {
    await p.clock.setFixedTime(new Date(++time));
    await nav(p).locator('[data-node="MI/노트/' + linkNotes[i] + '.md"]').click();
    await expect(pane.locator('[data-note-title]')).toHaveValue(linkNotes[i]);
  }
  await at(p, pane.locator('.le-l').first());
  await p.keyboard.type('[[');
  return pane.getByRole('listbox', { name: '링크 후보' }).locator('[role=option] b');
}

test('WP25-8 · 노트 열림 순서 변경과 빈 입력·역순 단어·별칭·조합', async ({}, info) => {
  await desktop(info, async p => {
    const options = await openLinkNotes(p, [0, 1, 2]);
    const newest = [linkNotes[2], linkNotes[1], linkNotes[0]];
    await expect(options).toHaveCount(8);
    expect((await options.allTextContents()).filter(text => newest.includes(text))).toEqual(newest);
    await p.keyboard.type('hbm');
    await expect.poll(async () => (await options.allTextContents()).slice(0, 3)).toEqual(newest);
    await p.keyboard.insertText(' ');
    const editor = view(p, 'note').locator('.le').first();
    await editor.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
    expect((await options.allTextContents()).slice(0, 3)).toEqual(newest);
    await editor.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '평가' })));
    await expect(options).toHaveText([linkNotes[2]]);
    await p.keyboard.press('Enter');
    await expect(editor.locator('[data-link]')).toHaveAttribute('data-link', linkNotes[2]);
    const reopened = await openLinkNotes(p, [0]);
    await p.keyboard.type('HBM');
    await expect.poll(async () => (await reopened.allTextContents()).slice(0, 3)).toEqual([linkNotes[0], linkNotes[2], linkNotes[1]]);
    await p.keyboard.insertText(' 합성별명1');
    await expect(reopened).toHaveText([linkNotes[1]]);
  }, 'dark', linkFixture);
});

test('WP36 · 한글 조합 중 링크 추천 즉시 갱신', async ({}, info) => {
  await desktop(info, async p => {
    const options = await openLinkNotes(p, []);
    const editor = view(p, 'note').locator('.le').first();
    const compose = (type: string, data = '') => editor.evaluate((el, { type, data }) =>
      el.dispatchEvent(new CompositionEvent(type, { bubbles: true, data })), { type, data });
    await compose('compositionstart');
    await compose('compositionupdate', '평');
    await expect(options).toHaveText([linkNotes[2]]);
    await options.first().click();
    await expect(editor.locator('.le-t').first()).toHaveText('합성 기록[[');
    await compose('compositionupdate', '평가');
    await expect(options).toHaveText([linkNotes[2]]);
    await compose('compositionend', '평가');
    await expect(options).toHaveText([linkNotes[2]]);
    await expect(editor.locator('.le-t').first()).toHaveText('합성 기록[[평가');
  }, 'dark', async vault => {
    await linkFixture(vault);
    // Notes outside MI are suggested too, so other samples matching '평' leave the vault.
    await rm(join(vault, 'MI/노트/MI 공정업무/설비사 평가'), { recursive: true });
    await rm(join(vault, 'MI/이슈/T-0512.md'));
  });
});

test('WP33 · 키워드 추천은 노트를 Task보다 먼저 보여 준다', async ({}, info) => {
  await desktop(info, async p => {
    const options = await openLinkNotes(p, []);
    await p.keyboard.type('hbm');
    await expect.poll(async () => (await options.allTextContents()).slice(0, 3).sort()).toEqual([...linkNotes.slice(0, 3)].sort());
    const texts = await options.allTextContents();
    const firstTask = texts.findIndex(text => /^T-\d+$/.test(text));
    if (firstTask >= 0) expect(texts.slice(firstTask).every(text => /^T-\d+$/.test(text))).toBe(true);
    await p.keyboard.type(' 평가');
    await expect(options).toHaveText([linkNotes[2]]);
  }, 'dark', linkFixture);
});

test('WP25-8 · 열지 않고 수정한 노트와 일지 링크 이동', async ({}, info) => {
  await desktop(info, async p => {
    await p.evaluate(async title => {
      const vault = window.app!.vault;
      await vault.append(vault.getFileByPath('MI/노트/' + title + '.md')!, '추가 기록');
    }, linkNotes[2]);
    const options = await openLinkNotes(p, []);
    await p.keyboard.type('hbm');
    await expect(options.first()).toHaveText(linkNotes[2]);
    for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace');
    await p.keyboard.insertText('2026-12-14 일지');
    await expect(options).toHaveText([previous.slice(0, -3)]);
    await p.keyboard.press('Enter');
    const link = view(p, 'note').locator('[data-link]');
    await link.hover();
    await expect(view(p, 'note').locator('.le-link-popup')).toContainText(previous);
    await link.click({ modifiers: ['Control'] });
    await expect(currentDay(p).locator('.le')).toBeVisible();
  }, 'dark', linkFixture);
});

for (const theme of ['light', 'dark']) test('WP25-8 Visual QA · 링크 추천 · ' + theme, async ({}, info) => {
  await desktop(info, async p => {
    const options = await openLinkNotes(p, [0, 1, 2]);
    await p.keyboard.type('hbm');
    await expect(options.first()).toHaveText(linkNotes[2]);
    await p.mouse.move(900, 800);
    const image = await p.screenshot({ path: join(repo, 'qa/screens/WP-25/links-' + theme + '.png'), scale: 'css', animations: 'disabled' });
    expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1440, 900]);
  }, theme, linkFixture);
});
