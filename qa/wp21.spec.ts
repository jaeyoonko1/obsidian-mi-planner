import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Page, type TestInfo } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const path = 'MI/노트/MI 공정업무/설비사 평가/TSV Reveal 설비사 간 검출력 비교.md';
const col = '<!-- column -->';
const row = '<!-- row -->';
const body = ['## 비교 조건', '동일 시편 · 방향 고정', col, '## 관찰 결과', '중심부 차이 없음', row, '## 다음 확인', '외곽 구간 재측정', ''].join('\n');
const screens = join(repo, 'qa/screens/WP-21');
const pane = (p: Page) => p.locator('.mod-root [data-type=mi-note]:visible .mi-note');
const viewport = { width: 1440, height: 900 };

async function columnTool(p: Page, name: string, index = 0) {
  // 노트를 연 직후의 단축키는 글이 아니라 화면의 것이라(0.8.33), 쓰는 사람처럼 먼저 글을 누른다.
  await pane(p).locator('.col-cell .le').nth(index).locator('.le-t').first().click();
  await p.keyboard.press('Control+Alt+Slash');
  await pane(p).locator('.mi-ribbon-pop:visible').getByRole('button', { name, exact: true }).click({ timeout: 5000 });
}

async function desktop(info: TestInfo, initial: string,
  run: (p: Page, read: () => Promise<string>, header: string, vault: string) => Promise<void>, theme = 'dark') {
  let root = '';
  let header = '';
  await withIsolatedVault('MI-WP21', info, async vault => {
    root = vault;
    await cp(join(repo, 'sample-vault'), vault, { recursive: true });
    const config = join(vault, '.obsidian');
    await cp(join(repo, 'theme/MI Graphite'), join(config, 'themes/MI Graphite'), { recursive: true });
    await writeFile(join(config, 'appearance.json'), JSON.stringify({
      cssTheme: 'MI Graphite', theme: theme === 'dark' ? 'obsidian' : 'moonstone',
    }));
    await copyBuiltPlugin(vault);
    await writeFile(join(config, 'plugins/mi-planner/data.json'),
      JSON.stringify({ name: '나', firstRunDone: true, density: 'compact' }));
    const original = await readFile(join(vault, path), 'utf8');
    header = /^---[\s\S]*?\n---\r?\n/.exec(original)![0];
    await writeFile(join(vault, path), header + initial);
  }, async p => {
    const errors: string[] = [];
    onRendererError(p, error => { errors.push(error.stack || error.message); console.error(error); });
    await p.setViewportSize(viewport);
    await p.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    const nav = p.locator('[data-type=mi-nav]:visible [data-node]').filter({ hasText: 'TSV Reveal 설비사 간 검출력 비교' });
    await expect(nav).toBeAttached();
    await closeTrustSettings(p);
    await expect(p.locator('body')).toHaveClass(new RegExp('theme-' + theme));
    try {
      await nav.click();
      await expect(pane(p).locator('.col-cell').first()).toBeVisible();
      await run(p, () => readFile(join(root, path), 'utf8'), header, root);
      expect(errors).toEqual([]);
    } catch (error) {
      await p.screenshot({ path: info.outputPath('failure.png'), scale: 'css' });
      throw error;
    }
  });
}

for (const theme of ['dark', 'light']) test('시각 · ' + theme, async ({}, info) => {
  await desktop(info, body, async (p, read, header) => {
    const root = pane(p).locator('.col-root');
    await expect(root.locator('.col-grid')).toHaveCount(2);
    await expect(root.locator('.col-cell')).toHaveCount(3);
    await expect(root.locator('.le-t').last()).toHaveText('외곽 구간 재측정');
    expect(await read()).toBe(header + body);
    await mkdir(screens, { recursive: true });
    await p.mouse.move(0, 0);
    await p.screenshot({ path: join(screens, theme + '.png'), scale: 'css' });
    const clip = (await root.boundingBox())!;
    const actual = await root.screenshot({ scale: 'css' });
    const browser = await chromium.launch({ channel: 'msedge', args: ['--disable-background-networking'] });
    try {
      const mock = await browser.newPage({ viewport: { width: Math.round(clip.width), height: Math.round(clip.height) } });
      await mock.route(/^https?:/, route => route.abort());
      await mock.goto(pathToFileURL(join(repo, 'design/m2/wp21.html')).href);
      await mock.locator('main').evaluate((el, value) => el.classList.toggle('theme-dark', value === 'dark'), theme);
      const target = await mock.screenshot();
      await mock.setViewportSize({ width: Math.round(clip.width) * 2, height: Math.round(clip.height) });
      await mock.setContent('<body style="margin:0;display:flex">' + [target, actual].map(buf =>
        '<img src="data:image/png;base64,' + buf.toString('base64') + '">').join('') + '</body>');
      await mock.screenshot({ path: join(screens, 'compare-' + theme + '.png') });
    } finally { await browser.close(); }
    const content = root.locator('.col-grid').first();
    const density = root.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," mi-root ")][1]');
    for (const [level, height] of [['compact', '26px'], ['normal', '28px'], ['cozy', '30px']]) {
      await density.evaluate((element, value) => element.setAttribute('data-density', value), level);
      await expect(root.locator('.col-head button').first()).toHaveCSS('height', height);
    }
    await root.evaluate(el => { el.style.width = '380px'; });
    await expect(content).toHaveCSS('display', 'block');
    await expect(root.locator('.col-divider')).toBeHidden();
    await columnTool(p, '스크롤');
    await expect(content).toHaveCSS('display', 'grid');
    await expect(root.locator('.col-divider')).toBeVisible();
    expect(await read()).toBe(header + body);
  }, theme);
});

test('조작 · 저장, 너비, 이력, 이동, 삭제, 제한', async ({}, info) => {
  await desktop(info, '한 줄\n둘째\n', async (p, read, header, vault) => {
    const note = pane(p);
    const cells = note.locator('.col-cell');
    const edit = (i: number) => cells.nth(i).locator('.le');
    const line = (i: number) => edit(i).locator('.le-t').first();
    const button = (name: string) => note.locator('.col-bar [data-column-action=' + name + ']');
    const key = (name: string) => p.keyboard.press(name);
    await expect(cells).toHaveCount(1);
    await expect(cells.locator('[data-column-action=remove]')).toBeDisabled();
    await columnTool(p, '단·표 단축키');
    await expect(note.locator('.col-help dt')).toHaveCount(25);
    await expect(note.locator('.col-help')).toContainText('Ctrl+K / Ctrl+Space');
    await expect(note.locator('.col-help')).toContainText('Ctrl+Alt+Space');
    await columnTool(p, '단·표 단축키');
    await line(0).click();
    await edit(0).evaluate(el => {
      for (const props of [{ isComposing: true }, { keyCode: 229 }]) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, shiftKey: true, bubbles: true, ...props }));
      }
    });
    await expect(cells).toHaveCount(1);
    await key('Alt+Shift+ArrowRight');
    await expect(cells).toHaveCount(2);
    await expect(edit(1)).toBeFocused();
    await p.keyboard.insertText('오른쪽');
    await key('Alt+ArrowLeft');
    await expect(edit(0)).toBeFocused();
    await key('End');
    await p.keyboard.insertText(' 추가');
    const before = header + '한 줄 추가\n둘째\n' + col + '\n오른쪽';
    await expect.poll(read).toBe(before);
    await note.locator('[data-editor=raw]').click();
    await expect(note.locator('.raw')).toHaveCount(1);
    expect(await note.locator('.raw').textContent()).toBe(before);
    await expect(note.locator('[data-column-action=native]')).toHaveCount(1);
    await note.locator('[data-editor=edit]').click();
    await expect(edit(1)).toBeVisible();
    await line(0).click();
    await key('Home');
    await key('Shift+End');
    await key('Control+b');
    await expect(line(0).locator('b')).toHaveText('한 줄 추가');
    await expect(line(1).locator('b')).toHaveCount(0);
    await key('Control+z');
    await expect(line(0).locator('b')).toHaveCount(0);
    await expect.poll(read).toBe(before);
    await key('Control+Shift+z');
    await expect(line(0).locator('b')).toHaveText('한 줄 추가');
    await key('Control+z');
    await expect(line(0).locator('b')).toHaveCount(0);
    await expect.poll(read).toBe(before);
    await line(0).click();
    await key('Control+Alt+ArrowRight');
    await expect(edit(1).locator('.le-t')).toHaveText(['오른쪽', '한 줄 추가']);
    await expect(edit(0).locator('.le-t')).toHaveText(['둘째']);
    await edit(1).locator('.le-t').last().hover();
    await cells.nth(1).locator('.col-grip').dragTo(line(0));
    await expect(edit(0).locator('.le-t')).toHaveText(['한 줄 추가', '둘째']);
    await expect(edit(1).locator('.le-t')).toHaveText(['오른쪽']);
    const divider = note.getByRole('separator');
    await divider.focus();
    await key('ArrowRight');
    await expect(divider).toHaveAttribute('aria-valuenow', '51');
    await key('Shift+ArrowRight');
    await expect(divider).toHaveAttribute('aria-valuenow', '56');
    await key('Control+z');
    await expect(divider).toHaveAttribute('aria-valuenow', '51');
    await key('Control+Shift+z');
    await expect(divider).toHaveAttribute('aria-valuenow', '56');
    const box = (await divider.boundingBox())!;
    await p.mouse.move(box.x + box.width / 2, box.y + 20);
    await p.mouse.down();
    await p.mouse.move(box.x + 50, box.y + 20);
    await divider.dispatchEvent('pointercancel');
    await p.mouse.up();
    await expect(divider).toHaveAttribute('aria-valuenow', '56');
    await p.mouse.move(box.x + box.width / 2, box.y + 20);
    await p.mouse.down();
    await p.mouse.move(box.x + 90, box.y + 20);
    await p.mouse.up();
    const width = Number(await divider.getAttribute('aria-valuenow'));
    expect(width).toBeGreaterThan(56);
    await expect(async () => {
      const state = JSON.parse(await readFile(join(vault, 'MI/.mi/state.json'), 'utf8'));
      expect(state['column-layout:N-0001']?.widths).toEqual([width, 100 - width]);
    }).toPass({ timeout: 5000 });
    await columnTool(p, '스크롤');
    await expect(button('scroll')).toHaveAttribute('aria-pressed', 'true');
    await columnTool(p, '맞춤');
    await expect(button('fit')).toHaveAttribute('aria-pressed', 'true');
    await line(1).click();
    await key('Alt+Shift+ArrowDown');
    await expect(note.locator('.col-grid')).toHaveCount(2);
    await expect(edit(2)).toBeFocused();
    await key('Alt+Shift+Delete');
    await expect(cells).toHaveCount(2);
    await line(1).click({ button: 'right' });
    const menu = p.locator('.menu:visible');
    await expect(menu.locator('.menu-item-title').filter({ hasText: /^(왼쪽에 단 추가|오른쪽에 단 추가|아래에 행 추가|단·행 변경 되돌리기|이 단 삭제)$/ })).toHaveCount(5);
    await menu.getByText('왼쪽에 단 추가', { exact: true }).click();
    await expect(menu).toHaveCount(0);
    await expect(cells).toHaveCount(3);
    await key('Alt+Shift+ArrowLeft');
    await expect(cells).toHaveCount(4);
    await expect(button('right')).toBeDisabled();
    await key('Control+z');
    await expect(cells).toHaveCount(3);
    await key('Control+z');
    await expect(cells).toHaveCount(2);
    await line(1).click();
    await key('Alt+Shift+Delete');
    const confirm = note.getByRole('alertdialog');
    await expect(confirm.locator('[data-column-action=merge]')).toHaveAttribute('aria-pressed', 'true');
    await key('Escape');
    await expect(confirm).toHaveCount(0);
    await columnTool(p, '이 단 삭제', 1);
    await confirm.locator('[data-column-action=confirm]').click();
    await expect(cells).toHaveCount(1);
    await expect.poll(read).toBe(header + '한 줄 추가\n둘째\n\n오른쪽\n');
    await note.locator('.col-toast button').click();
    await expect(cells).toHaveCount(2);
    await columnTool(p, '이 단 삭제', 1);
    await confirm.locator('[data-column-action=drop]').click();
    await confirm.locator('[data-column-action=confirm]').click();
    await expect.poll(read).toBe(header + '한 줄 추가\n둘째\n');
  });
});

test('이동 · 0.1.x 두 단의 줄 끌기와 키 이동', async ({}, info) => {
  await desktop(info, body, async (p, read, header) => {
    const cells = pane(p).locator('.col-cell');
    const line = (i: number) => cells.nth(i).locator('.le-t');
    await line(0).last().click();
    await p.keyboard.press('Control+Alt+ArrowRight');
    await expect(line(1)).toHaveText(['관찰 결과', '중심부 차이 없음', '동일 시편 · 방향 고정']);
    await line(1).last().hover();
    await cells.nth(1).locator('.col-grip').dragTo(line(2).last());
    await expect(line(2)).toHaveText(['다음 확인', '동일 시편 · 방향 고정', '외곽 구간 재측정']);
    await expect.poll(read).toBe(header + body.replace('동일 시편 · 방향 고정\n', '').replace('외곽 구간 재측정', '동일 시편 · 방향 고정\n외곽 구간 재측정'));
  });
});

test('동기화 · 외부 변경, 충돌 초안 복사와 최신 본문 복원', async ({}, info) => {
  await desktop(info, body, async (p, read, header) => {
    const note = pane(p);
    const cells = note.locator('.col-cell');
    const right = cells.nth(1).locator('.le');
    const external = header + body.replace('중심부 차이 없음', '바깥 내용');
    await right.locator('.le-t').last().click();
    await p.evaluate(async ({ path, external }) => {
      const vault = window.app!.vault;
      await vault.modify(vault.getFileByPath(path)!, external);
    }, { path, external });
    await expect(right).toContainText('바깥 내용');
    await expect(right).toBeFocused();
    await right.locator('.le-t').last().click();
    await p.keyboard.press('End');
    await right.evaluate(async (el, { path, external }) => {
      // Keep this test's synthetic clipboard inside the disposable renderer.
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true,
        value: async (value: string) => { document.body.dataset.wp21Draft = value; } });
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: ' 초안' }));
      const vault = window.app!.vault;
      await vault.modify(vault.getFileByPath(path)!, external + '새 기록\n');
    }, { path, external });
    const copy = note.getByRole('button', { name: '초안 복사 후 최신 본문 열기' });
    await expect(copy).toBeVisible();
    await expect(right).toContainText('바깥 내용 초안');
    expect(await read()).toBe(external + '새 기록\n');
    await copy.click();
    await expect(cells.last().locator('.le')).toContainText('새 기록');
    expect(await p.evaluate(() => document.body.dataset.wp21Draft)).toBe(external.replace('바깥 내용', '바깥 내용 초안'));
    await expect(copy).toBeHidden();
    expect(await read()).toBe(external + '새 기록\n');
  });
});

test('저장 · 독립 접힘, 선택 서식, 단 내부 표 우선, 재시도, 제목 변경', async ({}, info) => {
  const part = '## 제목\n첫 줄\n둘째 줄\n';
  await desktop(info, part + col + '\n' + part, async (p, read, header, vault) => {
    const note = pane(p);
    const cells = note.locator('.col-cell');
    const left = cells.first();
    const right = cells.last();
    await note.locator('.mi-ribbon [data-cmd=collapse]').click();
    await left.locator('.le-f').first().click();
    await expect(left.locator('.le-t')).toHaveCount(1);
    await expect(right.locator('.le-t')).toHaveCount(3);
    await right.locator('.le-t').last().click();
    await p.keyboard.press('Home');
    await p.keyboard.press('Shift+End');
    await expect(right.locator('.ftb:visible button')).toHaveCount(12);
    await expect(left.locator('.ftb')).toBeHidden();
    await right.locator('.ftb [data-format=bold]').click();
    await expect.poll(read).toBe(header + part + col + '\n' + part.replace('둘째 줄', '**둘째 줄**'));
    await expect(left.locator('.le-t')).toHaveCount(1);
    await right.locator('.le-t').last().click({button:'right'});
    await p.locator('.menu:visible').getByText('표 삽입',{exact:true}).click();
    const table = right.locator('.note-table');
    await expect(table).toBeVisible();
    const count = await table.locator('tr').first().locator('td,th').count();
    expect(count).toBeGreaterThan(0);
    await table.locator('td,th').first().click();
    await p.keyboard.press('Alt+Shift+ArrowRight');
    await expect(table.locator('tr').first().locator('td,th')).toHaveCount(count + 1);
    await expect(cells).toHaveCount(2);
    await note.locator('[data-editor=raw]').click();
    await expect(note.locator('.raw')).toBeVisible();
    expect(await note.locator('.raw').textContent()).toBe(await read());
    await note.locator('[data-editor=edit]').click();
    await left.locator('.le-f').first().click();
    await left.locator('.le-t').last().click();
    await p.keyboard.press('End');
    const prior = await read();
    await p.evaluate(path => {
      const vault = window.app!.vault;
      const process = vault.process;
      vault.process = async function (file, callback, options) {
        if (file.path !== path) return process.call(this, file, callback, options);
        vault.process = process;
        throw new Error('Synthetic column I/O failure');
      };
    }, path);
    await p.keyboard.insertText(' 저장 검사');
    await expect(left.locator('.le-status')).toContainText('저장 못 함');
    expect(await read()).toBe(prior);
    await note.locator('.col-bar [data-column-action=retry]').click();
    await expect.poll(read).toBe(prior.replace('둘째 줄', '둘째 줄 저장 검사'));
    await left.locator('.le-t').last().click();
    await p.keyboard.press('End');
    await p.keyboard.insertText(' 변경');
    const title = note.locator('[data-note-title]');
    await title.fill('단 합성 수정');
    await title.press('Enter');
    const dest = join(vault, path.slice(0, path.lastIndexOf('/') + 1), '단 합성 수정.md');
    await expect.poll(async () => readFile(dest, 'utf8').catch(() => '')).toBe(prior.replace('둘째 줄', '둘째 줄 저장 검사 변경'));
    await expect(cells).toHaveCount(2);
  });
});

test('성능 · 1000줄 단 입력 30회, 16ms와 저장 결과', async ({}, info) => {
  const lines = Array.from({ length: 1000 }, (_, i) => '- 합성 항목 ' + i).join('\n');
  await desktop(info, lines + '\n' + col + '\n다른 단', async (p, read, header) => {
    const left = pane(p).locator('.col-cell').first();
    await expect(left.locator('.le-l')).toHaveCount(1000);
    const line = left.locator('.le-t').last();
    await line.click();
    await p.keyboard.press('End');
    const samples: number[] = [];
    for (let i = 1; i <= 30; i++) {
      const pending = await line.evaluateHandle((el, count) => ({
        result: new Promise<number>((resolve, reject) => {
          window.addEventListener('keydown', event => {
            if (!event.isTrusted || event.key !== 'x') return reject(Error('Unexpected key'));
            const start = event.timeStamp;
            requestAnimationFrame(() => {
              if (!el.clientHeight || !el.textContent?.endsWith('x'.repeat(count))) return reject(Error('Expected line edit'));
              resolve(performance.now() - start);
            });
          }, { once: true, capture: true });
        }),
      }), i);
      await p.keyboard.press('x');
      samples.push(await pending.evaluate(value => value.result));
      await pending.dispose();
      await expect.poll(read).toBe(header + lines + 'x'.repeat(i) + '\n' + col + '\n다른 단');
      await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }
    const p95 = [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * .95) - 1];
    console.log('WP-21 typing ms', JSON.stringify({ samples, p95 }));
    expect(p95).toBeLessThanOrEqual(16);
  });
});

test('단 동기화 · Excel 셀 포커스 복원과 행 한도', async ({}, info) => {
  await desktop(info, body, async (p, read) => {
    const note = pane(p);
    const cells = note.locator('.col-cell');
    const right = cells.nth(1);
    await right.locator('.le-t').last().click();
    await note.locator('.mi-ribbon button[data-rp=insert]').click();
    await note.locator('.mi-ribbon [data-cmd=table]:visible').click();
    const cell = right.locator('td[data-excel-row]').nth(4);
    await cell.click();
    await expect(cell).toBeFocused();
    await expect.poll(read).toContain('mi-excel');
    const current = await read();
    await p.evaluate(async ({ path, current }) => {
      const vault = window.app!.vault;
      await vault.modify(vault.getFileByPath(path)!, current.replace('동일 시편', '다른 시편'));
    }, { path, current });
    await expect(cells.first()).toContainText('다른 시편');
    await expect(cell).toBeFocused();
    const add = note.locator('.col-bar [data-column-action=row]');
    for (let i = 3; i <= 6; i++) {
      await cells.first().locator('.le').focus();
      await p.keyboard.press('Alt+Shift+ArrowDown');
      await expect(note.locator('.col-grid')).toHaveCount(i);
    }
    await expect(add).toBeDisabled();
    await expect(cells.locator('.col-head [data-column-action=row]:enabled')).toHaveCount(0);
    await expect.poll(async () => (await read()).split(row).length).toBe(6);
  });
});

test('원문 · 저장 중 새 입력과 원문 전환은 마지막 쓰기까지 기다린다', async ({}, info) => {
  await desktop(info, '시작', async (p, read, header) => {
    const note = pane(p);
    const line = note.locator('.le-t');
    await line.click();
    await p.keyboard.press('End');
    await p.evaluate(path => {
      const vault = window.app!.vault;
      const process = vault.process;
      vault.process = async function (file, callback, options) {
        if (file.path !== path) return process.call(this, file, callback, options);
        vault.process = process;
        document.body.dataset.wp21Saving = '1';
        await new Promise(resolve => window.addEventListener('wp21-release', resolve, { once: true }));
        return process.call(this, file, callback, options);
      };
    }, path);
    await p.keyboard.insertText(' 첫째');
    await expect(p.locator('body')).toHaveAttribute('data-wp21-saving', '1');
    await p.keyboard.insertText(' 둘째');
    await note.locator('[data-editor=raw]').click();
    await expect(note.locator('.raw')).toHaveCount(0);
    await p.evaluate(() => window.dispatchEvent(new Event('wp21-release')));
    await expect(note.locator('.raw')).toHaveText(header + '시작 첫째 둘째');
    expect(await read()).toBe(header + '시작 첫째 둘째');
    await note.locator('[data-editor=edit]').click();
    await expect(line).toHaveText('시작 첫째 둘째');
    await expect(note.locator('.col-bar [data-column-action=retry]')).toBeHidden();
  });
});
