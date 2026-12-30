import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const note = 'MI/노트/MI 공정업무/설비사 평가/TSV Reveal 설비사 간 검출력 비교.md';
const shots = join(repo,'qa/screens/WP-43');
const body = [
  '목차 위치 ', '# 실험 기록', '## 배경', '실험 조건을 정리합니다.', '### 측정 범위',
  '입력 확인 ', '제목 연습 ', '확인할 일 ', '표 위치 ', '수식 위치 ', '다음 명령 ',
  '```text', '# 코드 안 제목', '```', ...Array.from({length:42},(_,i)=>'합성 측정값 ' + i),
  '## 결과', '반복 측정 결과를 비교합니다.', '## 다음 단계', '기록 끝',
].join('\n');

for (const theme of ['light','dark']) test('WP-43 노트 목차와 / 명령 · ' + theme, async ({},info) => {
  let file = '';
  let settings = '';
  await mkdir(shots,{recursive:true});
  await withIsolatedVault('MI-TocSlash',info,async vault => {
    await cp(join(repo,'sample-vault'),vault,{recursive:true});
    const config = join(vault,'.obsidian');
    await cp(join(repo,'theme/MI Aurora'),join(config,'themes/MI Aurora'),{recursive:true});
    await writeFile(join(config,'appearance.json'),JSON.stringify({
      cssTheme:'MI Aurora',theme:theme === 'dark' ? 'obsidian' : 'moonstone',
    }));
    await copyBuiltPlugin(vault);
    settings = join(config,'plugins/mi-planner/data.json');
    await writeFile(settings,JSON.stringify({firstRunDone:true,density:'compact',updateCheck:false}));
    file = join(vault,note);
    const header = (await readFile(file,'utf8')).match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)![0];
    await writeFile(file,header + body);
    // MI/노트 files open in the MI view, so the native preview check uses a plain note.
    await writeFile(join(vault,'toc-preview.md'),'```mi-toc\n```\n## 연구 배경\n```text\n# 코드 안 제목\n```\n## 결과\n');
  },async p => {
    await p.setViewportSize({width:1440,height:900});
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(p.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached();
    await closeTrustSettings(p);
    await p.evaluate(async path => {
      const ws = window.app!.workspace;
      const leaf = ws.getLeaf('tab');
      await leaf.setViewState({type:'mi-note',active:true,state:{file:path,ref:'N-0001'}});
      await ws.revealLeaf(leaf);
    },note);
    const pane = p.locator('.mod-root [data-type=mi-note]:visible').last();
    const rail = pane.locator('.mi-toc-rail');
    const menu = pane.getByRole('listbox',{name:'넣기'});
    const row = (value:string) => pane.locator('.le-t').filter({hasText:value}).first();
    const type = async (line:string,value:string) => {
      await row(line).click();
      await p.keyboard.press('End');
      await p.keyboard.insertText(value);
    };
    const screenshot = async (name:string) => {
      await p.evaluate(async () => { await document.fonts.ready; });
      await p.screenshot({path:join(shots,theme + '-' + name + '.png'),scale:'css'});
    };
    await expect(rail).toBeVisible();
    await expect(rail.locator('[data-toc-id]')).toHaveCount(5);
    await rail.getByRole('button',{name:'목차 숨기기'}).click();
    await expect.poll(async () => JSON.parse(await readFile(settings,'utf8')).tocHidden).toBe(true);
    await rail.getByRole('button',{name:'목차',exact:true}).click();
    await expect.poll(async () => JSON.parse(await readFile(settings,'utf8')).tocHidden).toBe(false);
    await pane.locator('.k-h1 .le-f').click({force:true});
    await expect(row('측정 범위')).toHaveCount(0);
    await rail.getByText('측정 범위').click();
    await expect(row('측정 범위')).toBeVisible();
    await expect.poll(() => row('측정 범위').evaluate(el => {
      const s = el.ownerDocument.getSelection()!;
      return el.contains(s.focusNode) && s.focusOffset === 0;
    })).toBe(true);
    await expect(rail.locator('[aria-current]')).toHaveText('측정 범위');
    const scroll = pane.locator('[data-editor-host]');
    await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(rail.locator('[aria-current]')).toHaveText('다음 단계');
    await scroll.evaluate(el => { el.scrollTop = 0; });
    await type('목차 위치','/목차');
    await expect(menu.getByRole('option')).toHaveCount(1);
    await p.keyboard.press('Enter');
    const toc = pane.locator('.mi-toc-block');
    await expect(toc.locator('[data-toc-id]')).toHaveCount(5);
    await expect.poll(() => readFile(file,'utf8')).toMatch(/```mi-toc\r?\n\r?\n```/);
    await toc.getByRole('button',{name:'목차 블록 선택'}).click();
    await p.keyboard.press('Delete');
    await expect(toc).toHaveCount(0);
    await p.keyboard.press('Control+z');
    await expect(toc).toBeVisible();
    await toc.getByText('배경').click();
    await p.keyboard.insertText('연구 ');
    await expect(rail.getByText('연구 배경')).toBeVisible();
    await expect(toc.getByText('연구 배경')).toBeAttached();
    await type('입력 확인','a/b');
    await expect(menu).toBeHidden();
    await type('제목 연습','/h2');
    await p.keyboard.press('Tab');
    await expect(pane.locator('.k-h2 .le-t').filter({hasText:'제목 연습'})).toBeVisible();
    await p.keyboard.press('Control+z');
    await expect(row('제목 연습')).toContainText('/h2');
    await p.keyboard.press('Control+Shift+z');
    await expect(toc.getByText('제목 연습')).toBeAttached();
    await type('확인할 일','/체크');
    await p.keyboard.press('Enter');
    await expect(pane.locator('.m-todo .mbox')).toBeVisible();
    await type('수식 위치','/수식');
    await p.keyboard.press('Enter');
    await expect.poll(() => readFile(file,'utf8')).toMatch(/수식 위치 ?\r?\n\$\$\r?\n\r?\n\$\$/);
    await type('표 위치','/');
    await p.keyboard.insertText('표');
    await expect(menu.getByRole('option',{name:'표',exact:true})).toHaveAttribute('aria-selected','true');
    await expect(menu.getByRole('option',{name:'Excel 표',exact:true})).toHaveAttribute('data-command','excel');
    await screenshot('slash');
    await p.keyboard.press('Enter');
    await expect(pane.locator('.note-table textarea').first()).toBeVisible();
    await expect.poll(() => readFile(file,'utf8')).toContain('| --- |');
    expect(await readFile(file,'utf8')).not.toContain('mi-excel-table');
    await expect.poll(async () => { try { return JSON.parse(await readFile(settings,'utf8')).slashRecent?.[0]; } catch { return null; } }).toBe('table');
    await type('다음 명령','/');
    await expect(menu.locator('.mi-slash-group').first()).toHaveText('최근');
    await expect(menu.getByRole('option')).toHaveCount(19);
    await expect(menu.getByRole('option').first()).toHaveAttribute('data-command','table');
    await p.keyboard.press('ArrowUp');
    await expect(menu.getByRole('option').last()).toHaveAttribute('aria-selected','true');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(row('다음 명령')).toContainText('/');
    await p.keyboard.insertText('엑셀');
    await expect(menu.getByRole('option',{name:'Excel 표',exact:true})).toHaveAttribute('aria-selected','true');
    await p.keyboard.press('Enter');
    await expect(pane.locator('[data-excel-slot] [data-excel-id] table').first()).toBeVisible();
    await expect.poll(() => readFile(file,'utf8')).toContain('mi-excel-table');
    await scroll.evaluate(el => { el.scrollTop = 0; });
    await screenshot('toc');
    await p.evaluate(async path => {
      const ws = window.app!.workspace;
      const leaf = ws.getLeaf('tab');
      await leaf.setViewState({type:'markdown',active:true,state:{file:path,mode:'preview'}});
      await ws.revealLeaf(leaf);
    },'toc-preview.md');
    const preview = p.locator('.markdown-preview-view:visible .mi-toc-native');
    await expect(preview.getByText('연구 배경')).toBeVisible();
    await expect(preview.getByText('코드 안 제목')).toHaveCount(0);
  });
});
