import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { frontmatter, repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
import { main, nav, tick } from './auroraHarness';

const path = 'MI/노트/합성 기록.md';
const other = 'MI/노트/다른 기록.md';
const missing = 'MI/노트/끊긴 기록.md';
const ids = 'MI/.mi/ids.json';
const journal = 'MI/일지/2026/2026-12-31.md';
const issue = 'MI/이슈/T-7900.md';
const row = (p:Page,file:string) => nav(p).locator('[data-node="' + file + '"]');
const picker = (p:Page) => p.locator('.mi-issue-picker:popover-open');
const chip = (p:Page) => main(p).locator('.mi-note-issue');
const menu = (p:Page,label:string) => p.locator('.menu:visible .menu-item-title').filter({hasText:label});
const read = (vault:string,file:string) => readFile(join(vault,file),'utf8').catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});

async function desktop(info:TestInfo, run:(p:Page,vault:string)=>Promise<void>, theme='light') {
  let vault = '';
  await withIsolatedVault('MI-NoteIssue',info,async root => {
    vault = root;
    await copyBuiltPlugin(root);
    for (const folder of ['MI/.mi','MI/노트','MI/일지/2026','MI/이슈']) await mkdir(join(root,folder),{recursive:true});
    const write = (file:string,text:string) => writeFile(join(root,file),text);
    await write('.obsidian/community-plugins.json','["mi-planner"]');
    await write('.obsidian/app.json','{"trashOption":"local","nativeMenus":false}');
    await write('.obsidian/appearance.json',JSON.stringify({theme:theme === 'light' ? 'moonstone' : 'obsidian'}));
    await write('.obsidian/plugins/mi-planner/data.json',JSON.stringify({name:'합성',firstRunDone:true,updateCheck:false,start:'today'}));
    await write(ids,'{"T":7902,"N":7902}\n');
    await write(journal,frontmatter({mi_type:'journal',mi_id:'jr/2026-12-31'},'- 기존 기록'));
    await write(path,frontmatter({mi_type:'note',mi_id:'N-7900'},'관련 T-7900\n' +
      Array.from({length:65},(_,i) => '- 합성 문장 ' + i).join('\n')));
    await write(other,frontmatter({mi_type:'note',mi_id:'N-7901'},'다른 글'));
    await write(missing,frontmatter({mi_type:'note',mi_id:'N-7902',mi_issue:'T-7899'},'연결 확인'));
    for (const [id,title] of [['T-7900','외곽 조건 검토와 측정 결과 비교를 위한 긴 합성 제목'],['T-7901','기록 검토']]) {
      await write('MI/이슈/'+id+'.md',frontmatter({mi_type:'issue',mi_id:id,title,level:'issue',status:'todo',priority:'normal',
        planned:'2026-12-31',due:'2027-01-02'},'합성 이슈'));
    }
  },async p => {
    p.setDefaultTimeout(10_000);
    await p.setViewportSize({width:1440,height:900});
    await p.clock.setFixedTime(new Date('2026-12-31T10:00:00+09:00'));
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(p);
    await row(p,path).click();
    await expect(main(p).locator('.le-t').first()).toContainText('관련');
    await run(p,vault);
  });
}

test('WP79 · Alt+I Enter creates once and one undo restores all four files',async ({},info) => {
  await desktop(info,async (p,vault) => {
    const created = 'MI/이슈/T-7903.md';
    const snapshot = () => Promise.all([path,created,ids,journal].map(file => read(vault,file)));
    const before = await snapshot();
    expect(before[1]).toBeNull();
    await main(p).locator('.le-t').first().click();
    await p.keyboard.press('Alt+i');
    const box = picker(p);
    await expect(box.locator('[aria-selected=true]')).toContainText('합성 기록');
    await expect(box.locator('.mi-issue-foot')).toContainText('T-7903 · 할 날');
    await expect(box.locator('[data-day=today]')).toHaveAttribute('aria-pressed','true');
    await box.getByRole('combobox').evaluate(input => {
      for (let i=0;i<2;i++) input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    });
    await expect(chip(p)).toContainText('T-7903');
    await expect(chip(p).locator('.mi-issue-title')).toHaveCount(0);
    const [note,task,sequence,day] = await snapshot();
    expect(note).toContain('mi_issue: "T-7903"');
    expect(task).toContain('title: "합성 기록"');
    expect(JSON.parse(sequence!).T).toBe(7903);
    expect(day).toContain('[[T-7903]]');
    await p.locator('.mi-undo-toast').filter({hasText:'T-7903 만들고 연결했어요.'}).getByRole('button').click();
    await expect.poll(snapshot).toEqual(before);
    await expect(chip(p)).toContainText('이슈 연결');
  });
});

test('WP79 · search, composition, caret and pending note edit',async ({},info) => {
  await desktop(info,async (p,vault) => {
    const line = main(p).locator('.le-t').filter({hasText:'합성 문장 55'}).first();
    await line.click();
    await p.keyboard.press('End');
    const cursor = () => line.evaluate(el => {
      const selection = getSelection()!;
      return [el.contains(selection.anchorNode),selection.anchorOffset,el.closest('.pscroll')!.scrollTop];
    });
    let sample = await cursor();
    let stableSince = performance.now();
    await expect.poll(async () => {
      const current = await cursor();
      if (current.some((value,i) => value !== sample[i])) {
        sample = current;
        stableSince = performance.now();
      }
      return performance.now() - stableSince;
    },{intervals:[50]}).toBeGreaterThanOrEqual(500);
    const before = sample;
    expect(before[0]).toBe(true);
    expect(before[2]).toBeGreaterThan(0);
    await p.keyboard.press('Alt+i');
    const box = picker(p), input = box.getByRole('combobox');
    await expect(box).toContainText('이 글에 적은 이슈');
    await expect(box).toContainText('최근 이슈');
    await input.fill('외곽 에픽:없음');
    await expect(box.locator('[data-option="0"]')).toBeDisabled();
    await expect(box.locator('.mi-issue-foot')).toContainText('에픽을 찾을 수 없어요.');
    await input.fill('외곽 ~금 @이름 #라벨 !');
    await expect(box.locator('[aria-selected=true]')).toContainText('T-7900');
    await expect(box.locator('[data-option="0"] .mi-issue-title')).toHaveText('새 이슈 외곽');
    await expect(box.locator('[data-option="0"] .mi-issue-meta')).toHaveText('납기 내일 · 이름 · #라벨 · !');
    await input.fill('외 곽');
    await expect(box.locator('[aria-selected=true]')).toContainText('T-7900');
    const match = box.locator('[data-option="1"]');
    await expect(match).toContainText('납기 1/2');
    await match.hover();
    await p.keyboard.press('ArrowUp');
    await expect(box.locator('[aria-selected=true]')).toContainText('새 이슈');
    await expect(match).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await p.keyboard.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant','mi-issue-option-1');
    for (const init of [{isComposing:true},{keyCode:229}]) await input.dispatchEvent('keydown',{key:'Enter',...init});
    await expect(input).toBeFocused();
    await p.keyboard.press('Escape');
    await expect.poll(cursor).toEqual(before);
    await p.keyboard.insertText(' 추가한 문장');
    await p.keyboard.press('Alt+i');
    await input.fill('7900');
    await p.keyboard.press('Enter');
    await expect(chip(p)).toContainText('T-7900');
    await expect(chip(p)).toContainText('납기 1/2');
    const saved = await read(vault,path);
    expect(saved).toContain('추가한 문장');
    expect(saved).toContain('mi_issue: "T-7900"');
    await expect(p.locator('.notice').filter({hasText:/충돌|다른 곳에서/})).toHaveCount(0);
  });
});

test('WP79 · a changed link is preserved and the picker explains the conflict',async ({},info) => {
  await desktop(info,async (p,vault) => {
    await chip(p).getByRole('button').click();
    const box = picker(p);
    await box.getByRole('combobox').fill('7900');
    await expect(box.locator('[aria-selected=true]')).toContainText('T-7900');
    await p.evaluate(async file => {
      const vault = window.app!.vault;
      await vault.process(vault.getFileByPath(file)!,text => text.replace('---\n','---\nmi_issue: "T-7901"\n'));
    },path);
    await expect(chip(p)).toContainText('T-7901');
    const outside = await read(vault,path);
    await box.locator('[data-commit]').click();
    await expect(box.getByRole('alert')).toContainText('다른 곳에서 연결이 바뀌었어요.');
    expect(await read(vault,path)).toBe(outside);
    await p.keyboard.press('Escape');
  });
});

test('WP79 · status, detail, replace, unlink and missing issue',async ({},info) => {
  await desktop(info,async (p,vault) => {
    await chip(p).getByRole('button').click();
    await picker(p).getByRole('option').filter({hasText:'T-7900'}).click();
    await chip(p).locator('[data-note-action=status]').click();
    await expect(p.locator('.menu:visible .mi-issue-status')).toHaveCount(4);
    await menu(p,'진행').click();
    await expect(chip(p)).toContainText('진행');
    expect(await read(vault,issue)).toMatch(/status: "?doing/);
    await chip(p).locator('[data-note-action=detail]').click();
    await expect(p.locator('.mi-peek')).toContainText('T-7900');
    await p.locator('.mi-peek-close').click();
    await chip(p).getByLabel('이슈 연결 메뉴').click();
    await menu(p,'다른 이슈로 바꾸기').click();
    await picker(p).getByRole('combobox').fill('7901');
    await picker(p).locator('[data-commit]').click();
    await expect(chip(p)).toContainText('T-7901');
    await chip(p).getByLabel('이슈 연결 메뉴').click();
    await menu(p,'연결 해제').click();
    await expect(chip(p)).toContainText('이슈 연결');
    expect(await read(vault,path)).not.toContain('mi_issue:');
    await row(p,missing).click();
    await chip(p).getByText('없어진 이슈 T-7899').click();
    await expect(picker(p)).toBeVisible();
    await p.keyboard.press('Alt+i');
    await expect(picker(p)).toHaveCount(0);
    await chip(p).getByLabel('이슈 연결 메뉴').click();
    await expect(menu(p,'이슈 상세 열기')).toHaveCount(0);
    await menu(p,'연결 해제').click();
    await expect(chip(p)).toContainText('이슈 연결');
    expect(await read(vault,missing)).not.toContain('mi_issue:');
  });
});

test('WP79 · undo from another note, today and kanban leaves the link intact',async ({},info) => {
  await desktop(info,async (p,vault) => {
    await chip(p).getByRole('button').click();
    await picker(p).getByRole('option').filter({hasText:'T-7900'}).click();
    await expect(chip(p)).toContainText('T-7900');
    const linked = await read(vault,path);
    expect(linked).toContain('mi_issue: "T-7900"');
    for (const [target,selector] of [[row(p,other),'[data-note-id=N-7901]'],[nav(p).locator('[data-nav=today]'),'.mi-jr'],
      [nav(p).locator('[data-nav=kanban]'),'.mi-kanban']] as const) {
      await target.click();
      await expect(main(p).locator(selector).first()).toBeVisible();
      await main(p).focus();
      await p.keyboard.press('Control+z');
      await tick(p);
      expect(await read(vault,path)).toBe(linked);
    }
    await row(p,path).click();
    await expect(chip(p)).toContainText('T-7900');
  });
});

test('WP79 · tree linking, note chooser and trash preserve the issue',async ({},info) => {
  await desktop(info,async (p,vault) => {
    const original = await read(vault,issue);
    for (const file of [other,path]) {
      await row(p,file).click({button:'right'});
      await p.getByRole('menuitem',{name:'이슈 연결',exact:true}).click();
      await picker(p).getByRole('combobox').fill('7900');
      await p.keyboard.press('Enter');
      await expect.poll(() => read(vault,file)).toContain('mi_issue: "T-7900"');
      await expect(picker(p)).toHaveCount(0);
    }
    await chip(p).locator('[data-note-action=detail]').click();
    const peek = p.getByRole('dialog',{name:'MI 상세',exact:true});
    await expect(peek.locator('.itop .mono')).toHaveText('T-7900',{timeout:10_000});
    await p.evaluate(() => {
      const ws = window.app!.workspace;
      ws.trigger('active-leaf-change',ws.activeLeaf);
    });
    await expect(peek.locator('.itop .mono')).toHaveText('T-7900');
    const create = peek.getByRole('button',{name:'노트 만들기',exact:true});
    await create.scrollIntoViewIfNeeded();
    await expect(create).toBeInViewport();
    await create.click();
    const chooser = p.getByRole('dialog',{name:'어느 노트를 열까요?'});
    await expect(chooser.locator('.page-folders button')).toHaveCount(2);
    await chooser.locator('[value=N-7901]').click();
    await expect(main(p).locator('[data-note-title]')).toHaveValue('다른 기록');
    await row(p,path).click({button:'right'});
    await p.getByRole('menuitem',{name:'휴지통으로 옮기기'}).click();
    const confirm = p.getByRole('dialog',{name:'휴지통으로 옮기기'});
    await expect(confirm).toContainText('연결된 이슈는 그대로 남아요.');
    await confirm.getByRole('button',{name:'휴지통으로 옮기기'}).click();
    await expect.poll(() => read(vault,path)).toBeNull();
    expect(await read(vault,issue)).toBe(original);
  });
});

for (const theme of ['light','dark']) test('WP79 · chip and picker sizing · '+theme,async ({},info) => {
  await desktop(info,async p => {
    const shots = join(repo,'qa/screens/WP-79');
    await mkdir(shots,{recursive:true});
    const shot = (name:string) => p.screenshot({path:join(shots,theme+'-'+name+'.png'),animations:'disabled'});
    const centered = async (scope:Locator,icon:string,text:string) => {
      const delta = await scope.evaluate((el,[icon,text]) => {
        const mid = (node:Element) => {
          const rect = node.getBoundingClientRect();
          return rect.top + rect.height / 2;
        };
        return Math.abs(mid(el.querySelector('[data-host-icon='+icon+'] svg')!) - mid(el.querySelector(text)!));
      },[icon,text]);
      expect(delta,icon).toBeLessThanOrEqual(1);
    };
    await centered(chip(p),'plus','.mi-issue-meta');
    await shot('start');
    await chip(p).getByRole('button').click();
    await expect(picker(p)).toContainText('이 글에 적은 이슈');
    await shot('open');
    await picker(p).getByRole('option').filter({hasText:'T-7900'}).click();
    await expect(chip(p)).toContainText('T-7900');
    await centered(chip(p),'more','.mi-issue-id');
    await shot('linked');
    for (const [name,width,height] of [['narrow',1440,900],['fhd',1920,1080],['4k',3840,2160]] as const) {
      await p.setViewportSize({width,height});
      await main(p).evaluate((el,narrow) => {
        const tab = el.closest<HTMLElement>('.workspace-leaf-content')!;
        tab.style.width = narrow ? '380px' : '';
        tab.style.maxWidth = narrow ? '380px' : '';
      },name === 'narrow');
      await tick(p);
      if (name === 'narrow') {
        expect((await main(p).boundingBox())!.width).toBeLessThanOrEqual(380);
        expect(await chip(p).locator('.mi-issue-title').evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
        await expect(chip(p).locator('[data-note-action=status]')).toBeVisible();
        await expect(chip(p).locator('.mi-issue-id')).toBeVisible();
        expect(await chip(p).locator('[data-note-action=detail]').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      }
      await chip(p).locator('[data-note-action=status]').focus();
      await p.keyboard.press('Alt+i');
      const box = picker(p);
      await expect(box).toContainText('최근 이슈');
      await tick(p);
      const wide = await box.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--mi-wide')) || 1);
      expect(await box.evaluate(el => el.offsetWidth)).toBe(440 * wide);
      await centered(box,'search','input');
      await centered(box,'plus','.mi-issue-new');
      expect(await box.locator('.mi-issue-search').evaluate(el => el.offsetHeight)).toBeCloseTo(44 * wide,-1);
      expect(await box.getByRole('option').first().evaluate(el => (el as HTMLElement).offsetHeight)).toBeCloseTo(34 * wide,-1);
      expect(await box.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
      })).toBe(true);
      for (const el of [main(p),chip(p),box,box.locator('.mi-issue-list'),box.locator('.mi-issue-foot')])
        expect(await el.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
      await shot(name);
      await p.keyboard.press('Escape');
    }
  },theme);
});
