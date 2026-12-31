import { spawn } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const root = 'MI/노트/';
const nav = (p: Page) => p.locator('[data-type=mi-nav]:visible');
const row = (p: Page, path: string) => nav(p).locator('[data-node="' + root + path + '"]');
const note = (p: Page) => p.locator('.mod-root .mi-note:visible');
const dialog = (p: Page) => p.locator('dialog.mi-page-dialog[open]:visible');
const command = (p: Page, name: string) => p.getByRole('menuitem', { name, exact: true });
const button = (p: Page, name: string) => dialog(p).getByRole('button', { name, exact: true });
const right = async (p: Page, path: string) => {
  await row(p,path).click({button: 'right'});
  await expect(command(p,'열기')).toBeVisible();
};

async function desktop(info: TestInfo, theme: string, exercise: (page: Page, vault: string) => Promise<void>) {
  let base = '';
  await withIsolatedVault('MI-PageMenu021', info, async vault => {
    base = vault;
    await cp(join(repo,'sample-vault'),vault,{recursive:true});
    const obsidian = join(vault,'.obsidian');
    await copyBuiltPlugin(vault);
    await cp(join(repo,'theme','MI Graphite'),join(obsidian,'themes','MI Graphite'),{recursive:true});
    await writeFile(join(obsidian,'appearance.json'),JSON.stringify({ cssTheme:'MI Graphite',theme:theme === 'dark' ? 'obsidian' : 'moonstone' }));
    await writeFile(join(obsidian,'app.json'),JSON.stringify({ trashOption:'local',alwaysUpdateLinks:true,nativeMenus:false }));
    await writeFile(join(obsidian,'plugins/mi-planner/data.json'), JSON.stringify({name:'나',firstRunDone:true,density:'compact'}));
    await writeFile(join(vault,'MI/.mi/structure.json'),JSON.stringify({
      fields: [{ key:'f_area',name:'분류',type:'select',options:['시험','정리'] }],
      locations: [{ when:{f_area:'시험'}, path:'연구 개발/{f_area}', priority:1 }],
    }));
    await mkdir(join(vault,root,'메뉴'),{recursive:true});
    for (const [i,title] of ['가','나','다'].entries()) await writeFile(join(vault,root,'메뉴',title + '.md'),
      ['---','mi_type: note','mi_id: N-900' + i,'mi_order: ' + i,'---',title + ' 본문',
        ...(i === 2 ? ['## 개요','첫 줄','## 결과','마지막 줄'] : []),''].join('\n'));
  }, async p => {
    p.setDefaultTimeout(5000);
    await p.setViewportSize({width:1440,height:900});
    const errors: string[] = [];
    onRendererError(p, e => errors.push(e.stack || e.message));
    await p.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(nav(p).locator('[data-action=newpage]')).toBeVisible();
    await closeTrustSettings(p);
    try {
      await expect(p.locator('body')).toHaveClass(new RegExp('theme-' + theme));
      await exercise(p,base);
      expect(errors).toEqual([]);
    } catch (error) {
      console.log('Page menu', errors, await p.locator('.notice,dialog[open] [role=alert]').allTextContents(), await nav(p).locator('[data-node]').allTextContents());
      await p.screenshot({path:info.outputPath('failure.png'),scale:'css'});
      throw error;
    }
  });
}

test('page menu · tree commands, protected roots, rename and trash undo', async ({},info) => {
  await desktop(info,'dark',async (p,vault) => {
    await right(p,'MI 공정업무');
    await expect(command(p,'휴지통으로 옮기기')).toBeDisabled();
    await command(p,'표시 이름 바꾸기').click();
    await p.getByLabel('표시 이름',{exact:true}).fill('고정 작업');
    await p.keyboard.press('Enter');
    await expect(row(p,'MI 공정업무')).toContainText('고정 작업');
    await right(p,'메뉴/가.md');
    await p.screenshot({path:info.outputPath('page-menu-dark.png'),scale:'css'});
    await command(p,'이동').click();
    await expect(command(p,'위로')).toBeDisabled();
    await command(p,'아래로').click();
    await expect.poll(() => nav(p).locator('[data-node^="MI/노트/메뉴/"] .lb').allTextContents()).toEqual(['나','가','다']);
    await right(p,'메뉴/가.md');
    await command(p,'이동').click();
    await command(p,'앞 페이지 안으로').click();
    await expect(row(p,'메뉴/나/가.md')).toBeVisible();
    await right(p,'메뉴/나');
    await command(p,'접기').click();
    await expect(row(p,'메뉴/나/가.md')).toHaveCount(0);
    await right(p,'메뉴/나');
    await command(p,'펼치기').click();
    await right(p,'메뉴/나/가.md');
    await command(p,'이동').click();
    await command(p,'한 단계 바깥으로').click();
    await expect(row(p,'메뉴/가.md')).toBeVisible();
    await right(p,'메뉴/나');
    await command(p,'이름 바꾸기').click();
    await p.getByLabel('페이지 이름').fill('바뀐 이름');
    await p.keyboard.press('Enter');
    await expect(row(p,'메뉴/바뀐 이름')).toBeVisible();
    // A name with a forbidden character says which one and stays open, in the tree and in the title.
    await right(p,'메뉴/다.md');
    await command(p,'이름 바꾸기').click();
    await p.getByLabel('페이지 이름').fill('[공유] 다');
    await p.keyboard.press('Enter');
    await expect(p.locator('.notice').filter({hasText:'이름에 [ ] 글자는 쓸 수 없어요'})).toBeVisible();
    await expect(p.getByLabel('페이지 이름')).toHaveValue('[공유] 다');
    await p.getByLabel('페이지 이름').fill('공유 다');
    await p.keyboard.press('Enter');
    await row(p,'메뉴/공유 다.md').click();
    const title = note(p).locator('[data-note-title]');
    await title.fill('12:30 다');
    await title.press('Enter');
    await expect(p.locator('.notice').filter({hasText:'이름에 : 글자는 쓸 수 없어요'})).toBeVisible();
    await expect(title).toHaveValue('12:30 다');
    await title.fill('다');
    await title.press('Enter');
    await expect(row(p,'메뉴/다.md')).toBeVisible();
    await expect.poll(() => p.evaluate(() => !!window.app!.vault.getFileByPath('MI/노트/메뉴/바뀐 이름/바뀐 이름.md'))).toBe(true);
    expect(await readFile(join(vault,root,'메뉴/바뀐 이름/바뀐 이름.md'),'utf8')).toContain('나 본문');
    await right(p,'메뉴/가.md');
    await command(p,'휴지통으로 옮기기').click();
    await p.locator('dialog[open] [type=submit]').click();
    await expect(row(p,'메뉴/가.md')).toHaveCount(0);
    await p.locator('.toast.show button').click();
    await expect(row(p,'메뉴/가.md')).toBeVisible();
  });
});

test('page dialog · preview, cancel, note, HTML and editable table', async ({},info) => {
  await desktop(info,'light',async (p,vault) => {
    const create = async (title: string, kind: string) => {
      await dialog(p).getByLabel('페이지 제목').fill(title);
      await button(p,kind).click();
      await button(p,'만들기').click();
      await expect(dialog(p)).toHaveCount(0);
      if (kind==='HTML') await expect(note(p).locator('iframe')).toBeVisible();
      else await expect(note(p).locator('[data-note-title]')).toHaveValue(title);
    };
    await nav(p).locator('[data-action=newpage]').click();
    await button(p,'폴더 지정').click();
    await dialog(p).getByLabel('폴더 경로').fill('../보관');
    await expect(button(p,'만들기')).toBeDisabled();
    await dialog(p).getByLabel('폴더 경로').fill('미리보기/경로');
    await dialog(p).getByLabel('페이지 제목').fill('실험');
    await expect(dialog(p).locator('.page-preview')).toContainText('새 폴더 2개');
    await p.screenshot({path:info.outputPath('page-dialog-light.png'),scale:'css'});
    await button(p,'취소').click();
    expect(await p.evaluate(() => !!window.app!.vault.getAbstractFileByPath('MI/노트/미리보기'))).toBe(false);
    await p.evaluate(()=>{(window as any).app.commands.executeCommandById('mi-planner:new-note')});
    await p.locator('.modal input[aria-label="노트 제목"]').fill('새 묶음');
    await p.locator('.modal [type=submit]').click();
    await expect(note(p).locator('[data-note-title]')).toHaveValue('새 묶음');
    await right(p,'새 묶음.md');
    await command(p,'다른 형식으로 만들기…').click();
    await create('내부 화면','HTML');
    await right(p,'새 묶음/내부 화면.md');
    await command(p,'수정').click();
    await expect(note(p).getByLabel('HTML 원문')).toBeVisible();
    expect(await readFile(join(vault,root,'새 묶음/내부 화면.md'),'utf8')).toContain('mi_page: "html"');
    await right(p,'새 묶음');
    await command(p,'다른 형식으로 만들기…').click();
    await create('기록표','표');
    await expect(note(p).locator('[data-excel-slot] td').first()).toBeVisible();
    await expect(row(p,'새 묶음/기록표.md').locator('.rt')).toHaveText('표');
    expect(await readFile(join(vault,root,'새 묶음/기록표.md'),'utf8')).toContain('mi-excel-table');
    await expect(row(p,'새 묶음/기록표.md').locator('.rt')).toHaveText('표');
    await right(p,'메뉴/다.md');
    await command(p,'새 하위 노트').click();
    await p.locator('.modal input[aria-label="노트 제목"]').fill('추가');
    await p.locator('.modal [type=submit]').click();
    await expect(row(p,'메뉴/다/추가.md')).toBeVisible();
  });
});

test('page task · single commit, linked issue warning and relocation preserving identity', async ({},info) => {
  await desktop(info,'light',async (p,vault) => {
    await nav(p).locator('[data-action=newpage]').click();
    await dialog(p).locator('[data-new-task]').click();
    await dialog(p).getByLabel('이슈 제목').fill('합성 분류');
    await button(p,'시험').click();
    await expect(dialog(p).locator('.page-preview')).toContainText('연구 개발/시험/합성 분류.md');
    await button(p,'이슈와 노트 만들기').click();
    const file = '연구 개발/시험/합성 분류.md';
    await expect(row(p,file)).toBeVisible();
    await expect(row(p,'연구 개발/시험').locator('.rt')).toHaveText('자동');
    const read = (path: string) => readFile(join(vault,path),'utf8');
    await expect(row(p,'연구 개발/시험').locator('.rt')).toHaveText('자동');
    const bytes = await read(root + file);
    const issue = /mi_issue: "(T-\d+)"/.exec(bytes)![1];
    const task = await read('MI/이슈/' + issue + '.md');
    expect(task).toContain('f_area: "시험"');
    const day = /planned: "(\d{4}-\d{2}-\d{2})"/.exec(task)![1];
    expect(await read('MI/일지/' + day.slice(0,4) + '/' + day + '.md')).toContain('[[' + issue + ']]');
    await expect(note(p).locator('[data-note-action=detail]')).toContainText(issue);
    for (const path of ['연구 개발',file]) {
      await right(p,path);
      await command(p,'휴지통으로 옮기기').click();
      const confirm = p.getByRole('dialog',{name:'휴지통으로 옮기기'});
      await expect(confirm).toContainText('연결된 이슈는 그대로 남아요.');
      await confirm.getByRole('button',{name:'취소'}).click();
      expect(await read(root + file)).toBe(bytes);
      expect(await read('MI/이슈/' + issue + '.md')).toBe(task);
    }
    await right(p,file);
    await command(p,'페이지 위치 변경').click();
    await button(p,'폴더 지정').click();
    await dialog(p).locator('[data-folder="MI/노트/메뉴"]').click();
    await button(p,'여기로 이동').click();
    await expect(row(p,'메뉴/합성 분류.md')).toBeVisible();
    const moved = await read(root + '메뉴/합성 분류.md');
    expect(moved).toContain(issue);
    expect(moved).toContain(/N-\d+/.exec(bytes)![0]);
    expect(await p.evaluate(path => !!window.app!.vault.getAbstractFileByPath(path),root + file)).toBe(false);
  });
});

test('page task · Alt+N, existing issue expansion, no duplicate on reopen', async ({},info) => {
  await desktop(info,'dark',async (p,vault) => {
    await nav(p).locator('[data-nav=today]').focus();
    await p.keyboard.press('Alt+n');
    await expect(dialog(p)).toHaveAttribute('aria-label','이슈와 노트 만들기');
    await button(p,'취소').click();
    await nav(p).locator('[data-nav=issues]').click();
    await p.locator('[data-issue-detail=T-0509]').click();
    const expand = p.locator('.mi-peek [data-action=issue-page]');
    await expand.click();
    await expect(dialog(p)).toHaveAttribute('aria-label','페이지로 확장');
    await dialog(p).getByLabel('페이지 제목').fill('연결 페이지');
    await button(p,'일지 아래').click();
    await expect(dialog(p).locator('.page-preview')).toContainText('일지/2026/2026-12/연결 페이지.md');
    await button(p,'페이지 만들기').click();
    await expect(note(p).locator('[data-note-action=detail]')).toContainText('T-0509');
    const ids = () => readFile(join(vault,'MI/.mi/ids.json'),'utf8');
    const after = await ids();
    await note(p).locator('[data-note-action=detail]').click();
    await expand.click();
    await expect(note(p).locator('[data-note-title]')).toHaveValue('연결 페이지');
    await expect(dialog(p)).toHaveCount(0);
    expect(await ids()).toEqual(after);
  });
});

test('page editor · safe link, unlink, block format and table insertion', async ({},info) => {
  await desktop(info,'dark',async (p,vault) => {
    await row(p,'메뉴/가.md').click();
    const text = note(p).locator('.le-t').first();
    const menu = p.locator('.menu:visible');
    const action = (name: string) => menu.locator('.menu-item:not(.is-disabled,[aria-disabled=true])').getByText(name,{exact:true});
    await expect(text).toHaveText('가 본문');
    await text.evaluate(el => {
      (el.closest('.le') as HTMLElement).focus();
      window.getSelection()!.selectAllChildren(el);
      el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:560,clientY:320}));
    });
    for (const label of ['복사','잘라내기','붙여넣기','텍스트로 붙여넣기','모두 선택','굵게','표 삽입']) {
      await expect(action(label)).toBeEnabled();
    }
    await action('링크 걸기…').click();
    const input = dialog(p).getByLabel('링크 주소');
    await input.fill('javascript:alert(1)');
    await button(p,'링크 걸기').click();
    await expect(dialog(p).getByRole('alert')).toContainText('주소를 입력하세요');
    await input.fill('https://example.invalid/only-text');
    await button(p,'링크 걸기').click();
    const link = text.locator('.md-link');
    await expect(link).toHaveText('가 본문');
    const saved = () => readFile(join(vault,root,'메뉴/가.md'),'utf8');
    await expect.poll(saved).toContain('[가 본문](https://example.invalid/only-text)');
    await link.click({button:'right'});
    await expect(action('링크 열기')).toBeVisible();
    await expect(action('링크 주소 복사')).toBeVisible();
    await action('링크 해제').click();
    await expect(link).toHaveCount(0);
    await text.click({button:'right'});
    await action('문단 모양').hover();
    if (!await action('문단 모양').evaluate(el => el.closest('.menu-item')?.querySelector('.menu-item-icon.mod-submenu, .menu-item-submenu-indicator') != null)) {
      await action('제목 2').waitFor({ state: 'visible', timeout: 800 }).catch(async error => {
        if (error.name !== 'TimeoutError') throw error;
        await action('문단 모양').click();
      });
    }
    await action('제목 2').click();
    await expect.poll(saved).toContain('## 가 본문');
    await text.click({button:'right'});
    await action('표 삽입').click();
    await expect(note(p).locator('[data-excel-slot] table').first()).toBeVisible();
    await expect.poll(saved).toContain('| 열 1 | 열 2 |');
  });
});

test('page editor · heading folds, double click and local image drop', async ({},info) => {
  await desktop(info,'light',async (p,vault) => {
    await row(p,'메뉴/다.md').click();
    const view = note(p);
    const text = (value:string) => view.locator('.le-t').filter({hasText:value});
    await view.getByRole('tab',{ name:'보기' }).click();
    await view.locator('.rb').filter({ hasText:'모두 접기' }).click();
    await expect(text('마지막 줄')).toHaveCount(0);
    await expect(text('첫 줄')).toHaveCount(0);
    await view.locator('.rb').filter({ hasText:'모두 접기' }).click();
    await expect(text('마지막 줄')).toBeVisible();
    await text('개요').dblclick({ position:{ x:8,y:8 } });
    expect(await p.evaluate(() => getSelection()!.toString().trim())).toBe('개요');
    await expect(text('첫 줄')).toBeVisible();
    const box = (await text('개요').locator('xpath=ancestor::*[contains(@class,"le-l")]').boundingBox())!;
    await p.mouse.dblclick(box.x + box.width - 20,box.y + box.height / 2);
    await expect(text('첫 줄')).toHaveCount(0);
    await expect(text('마지막 줄')).toBeVisible();
    await text('마지막 줄').evaluate(el => {
      const transfer = new DataTransfer();
      const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+X8yGJwAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
      transfer.items.add(new File([bytes],'그림.png',{type:'image/png'}));
      el.dispatchEvent(new DragEvent('drop',{ dataTransfer:transfer,bubbles:true,cancelable:true }));
    });
    await expect(view.locator('.le img')).toBeVisible();
    const saved = () => readFile(join(vault,root,'메뉴/다.md'),'utf8');
    await expect.poll(saved).toContain('![[MI/첨부/그림.png]]');
    expect(await saved()).toContain('첫 줄');
  });
});

test('page rename · a file held by another program delays or names the folder rename', async ({},info) => {
  await desktop(info,'light',async (p,vault) => {
    const dir = join(vault,root,'l1 관리');
    await mkdir(dir,{recursive:true});
    await writeFile(join(dir,'l1 관리.md'),'---\nmi_type: note\nmi_id: N-9500\n---\n본문\n');
    await writeFile(join(dir,'hbm-c.md'),'---\nmi_type: note\nmi_id: N-9501\n---\n하위\n');
    await expect(row(p,'l1 관리')).toBeVisible();
    // Like PowerPoint: the file stays readable, but its folder cannot be renamed.
    const hold = async (seconds:number) => {
      const held = spawn('powershell',['-NoProfile','-Command',
        '$f=[IO.File]::Open($env:HELD,"Open","Read","Read");[Console]::Out.WriteLine("held");Start-Sleep ' + seconds + ';$f.Close()'],
        {env:{...process.env,HELD:join(dir,'hbm-c.md')}});
      await new Promise(resolve => held.stdout.once('data',resolve));
      return held;
    };
    const rename = async () => {
      await right(p,'l1 관리');
      await command(p,'이름 바꾸기').click();
      await p.getByLabel('페이지 이름').fill('l1 관리 이슈 이력');
      await p.keyboard.press('Enter');
    };
    const held = await hold(60);
    try {
      await rename();
      await expect(p.locator('.notice').filter({hasText:'다른 프로그램이 hbm-c.md를 열고 있어'})).toBeVisible({timeout:10000});
      await p.screenshot({path:info.outputPath('rename-locked.png')});
      await expect(row(p,'l1 관리')).toBeVisible();
    } finally { held.kill(); }
    const brief = await hold(2);
    try {
      await rename();
      await expect(row(p,'l1 관리 이슈 이력')).toBeVisible({timeout:10000});
    } finally { brief.kill(); }
    expect(await readFile(join(vault,root,'l1 관리 이슈 이력/l1 관리 이슈 이력.md'),'utf8')).toContain('본문');
    expect(await readFile(join(vault,root,'l1 관리 이슈 이력/hbm-c.md'),'utf8')).toContain('하위');
  });
});

test('page menu · Windows Explorer selects the note file, its folder or the opened file', async ({},info) => {
  await desktop(info,'light',async (p,vault) => {
    const dir = join(vault,root,'탐색기 시험');
    await mkdir(join(dir,'빈 폴더'),{recursive:true});
    await writeFile(join(dir,'탐색기 시험.md'),'---\nmi_type: note\nmi_id: N-9510\n---\n본문\n');
    await writeFile(join(dir,'하위 #1.md'),'---\nmi_type: note\nmi_id: N-9511\n---\n하위\n');
    await writeFile(join(dir,'자료.pdf'),'%PDF-1.4\n');
    await expect(row(p,'탐색기 시험')).toBeVisible();
    // Record the request instead of opening windows on the test PC.
    await p.evaluate(() => {
      const w = window as any;
      w.__shown = [];
      w.require('electron').shell.showItemInFolder = (path:string) => { w.__shown.push(path); };
    });
    const twisty = row(p,'탐색기 시험').locator('.tw');
    if (await row(p,'탐색기 시험').getAttribute('aria-expanded') !== 'true') await twisty.click();
    for (const [node,file] of [['탐색기 시험','탐색기 시험/탐색기 시험.md'],['탐색기 시험/하위 #1.md','탐색기 시험/하위 #1.md'],
      ['탐색기 시험/자료.pdf','탐색기 시험/자료.pdf'],['탐색기 시험/빈 폴더','탐색기 시험/빈 폴더/빈 폴더.md']]) {
      await right(p,node);
      await command(p,'Windows 탐색기에서 열기').click();
      await expect.poll(() => p.evaluate(() => (window as any).__shown.at(-1))).toBe(resolve(vault,root,file));
    }
    // Deleted from outside while the menu is open.
    await right(p,'탐색기 시험/하위 #1.md');
    await p.screenshot({path:info.outputPath('explorer-menu.png')});
    const { rm } = await import('node:fs/promises');
    await rm(join(dir,'하위 #1.md'));
    await p.waitForTimeout(1500);
    const item = command(p,'Windows 탐색기에서 열기');
    if (await item.isVisible()) {
      await item.click();
      await expect(p.locator('.notice').filter({hasText:'파일을 찾지 못했어요'})).toBeVisible();
    }
    expect(await p.evaluate(() => (window as any).__shown.length)).toBe(4);
  });
});
