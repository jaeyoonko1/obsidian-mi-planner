import { cp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
import { restartBoards } from './wp24-boardHelpers';

const root = 'MI/노트/';
const screens = join(repo,'qa/screens/WP-57');
const nav = (p:Page) => p.locator('[data-type=mi-nav]:visible');
const row = (p:Page,path:string) => nav(p).locator('[data-node="' + root + path + '"]');
const dialog = (p:Page) => p.locator('dialog.mi-page-dialog[open]:visible');
const menu = (p:Page,name:string) => p.getByRole('menuitem',{name,exact:true});
const viewer = (p:Page) => p.locator('.mod-root .pptx-view:visible .pptx-viewer');
const active = (p:Page) => p.evaluate(() => window.app!.workspace.getActiveFile()?.path);
const target = '보관함/최종.pptx';
const order = (p:Page) => nav(p).locator('[data-node^="' + root + '보관함/"] .lb').allTextContents();

// Both rows must already be on screen: dragTo scrolls after pressing and would pick another row.
async function drag(from:Locator, to:Locator, options?:Parameters<Locator['dragTo']>[1]) {
  await to.evaluate(row => row.scrollIntoView({block:'center'}));
  await from.dragTo(to, options);
}
async function duplicate(p:Page,count:number) {
  await viewer(p).focus();
  await p.keyboard.press('Control+d');
  await expect(viewer(p).locator('.pptx-counter')).toContainText('/ '+count);
  await expect(viewer(p).locator('.pptx-statusbar')).toContainText('저장하지 않은 변경');
}

async function command(p:Page,id:string) {
  expect(await p.evaluate(id => {
    const commands = window.app!.commands as unknown as {executeCommandById(id:string):boolean};
    return commands.executeCommandById('mi-planner:'+id);
  },id)).toBe(true);
}

async function seed(vault:string,theme:string) {
  await cp(join(repo,'sample-vault'),vault,{recursive:true});
  await copyBuiltPlugin(vault);
  const config = join(vault,'.obsidian');
  await cp(join(repo,'theme/MI Graphite'),join(config,'themes/MI Graphite'),{recursive:true});
  await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:'MI Graphite',theme:theme==='light'?'moonstone':'obsidian'}));
  await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({
    firstRunDone:true,officeEnabled:true,updateCheck:false,explorerVaultWide:false,density:'compact',
  }));
  await writeFile(join(config,'app.json'),JSON.stringify({nativeMenus:false,trashOption:'local',alwaysUpdateLinks:true}));
  await mkdir(join(vault,root,'보관함'),{recursive:true});
  await mkdir(join(vault,'다른 자료'));
  await cp(join(repo,'plugin/test/fixtures/office/basic.pptx'),join(vault,'다른 자료/합성.potx'));
  for (const [i,path] of ['초안','보관함/가','보관함/나'].entries()) {
    await writeFile(join(vault,root,path+'.md'),['---','mi_type: note','mi_id: N-960'+i,'mi_order: '+i,'---','합성 본문',''].join('\n'));
  }
  await mkdir(screens,{recursive:true});
}

for (const theme of ['light','dark']) test('WP-57 · PPT 생성, 편집과 트리 이동 · '+theme,async ({},info)=>{
  let vault = '';
  await withIsolatedVault('MI-PptTree',info,async dir=>{
    vault=dir;
    await seed(dir,theme);
  },async p=>{
    const errors:string[]=[];
    p.on('pageerror',error=>errors.push(error.message));
    await p.setViewportSize({width:1440,height:900});
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(row(p,'초안.md')).toBeVisible();
    await closeTrustSettings(p);
    await expect(p.locator('body')).toHaveClass(new RegExp('theme-'+theme));
    await row(p,'초안.md').hover();
    await nav(p).locator('[data-add-page="'+root+'초안.md"]').click();
    const sheet = dialog(p);
    const ppt = sheet.getByRole('button',{name:'PPT',exact:true});
    await ppt.click();
    await sheet.getByLabel('페이지 제목').fill('발표');
    const original = '초안/발표.pptx';
    await expect(sheet.locator('.page-preview strong')).toHaveText(root+original);
    await p.screenshot({path:join(screens,'create-'+theme+'.png'),scale:'css'});
    await sheet.locator('[type=submit]').click();
    await expect(sheet).toBeHidden();
    await expect.poll(()=>active(p)).toBe(root+original);
    await expect(viewer(p).locator('.pptx-counter')).toHaveText('1 / 1');
    expect((await stat(join(vault,root,original))).size).toBeGreaterThan(0);
    expect(await readFile(join(vault,root,'초안/초안.md'),'utf8')).toContain('합성 본문');
    await expect(row(p,original).locator('.rt')).toHaveText('PPT');
    await expect(row(p,original).locator('[data-host-icon=presentation]')).toHaveCount(1);
    await expect(nav(p).locator('[data-add-page="'+root+original+'"]')).toHaveCount(0);
    await row(p,'초안').click();
    await expect(p.locator('.mod-root .mi-note:visible')).toBeVisible();
    await row(p,original).press('Enter');
    await expect(viewer(p)).toBeVisible();
    await row(p,original).click();
    expect(await p.evaluate(()=>window.app!.workspace.getLeavesOfType('mi-office-pptx').length)).toBe(1);
    await p.screenshot({path:join(screens,'tree-'+theme+'.png'),scale:'css'});

    await row(p,original).click({button:'right'});
    await expect(menu(p,'이름 변경')).toBeVisible();
    await expect(menu(p,'새 하위 페이지')).toHaveCount(0);
    await expect(menu(p,'새 하위 노트')).toHaveCount(0);
    await menu(p,'이름 변경').click();
    await p.getByLabel('페이지 이름',{exact:true}).fill('최종');
    await p.keyboard.press('Enter');
    const renamed='초안/최종.pptx';
    await expect(row(p,renamed)).toBeVisible();
    await row(p,renamed).press('Control+z');
    await expect(row(p,original)).toBeVisible();
    await row(p,original).press('Control+Shift+z');
    await expect(row(p,renamed)).toBeVisible();

    await row(p,renamed).click();
    const initialSize = (await stat(join(vault,root,renamed))).size;
    await duplicate(p,2);
    await drag(row(p,renamed), row(p,'보관함'));
    await expect(row(p,target)).toBeVisible();
    await expect(row(p,renamed)).toHaveCount(0);
    await expect(viewer(p).locator('.pptx-counter')).toContainText('/ 2');
    await expect(viewer(p).locator('.pptx-statusbar')).not.toContainText('저장하지 않은 변경');
    const saved = (await stat(join(vault,root,target))).size;
    expect(saved).not.toBe(initialSize);
    await duplicate(p,3);
    await p.keyboard.press('Control+s');
    await expect.poll(async ()=>(await stat(join(vault,root,target))).size).not.toBe(saved);
    expect(await readdir(join(vault,root,'초안'))).not.toContain('최종.pptx');
    await drag(row(p,target), row(p,'보관함/나.md'),{targetPosition:{x:50,y:2}});
    await expect.poll(()=>order(p)).toEqual(['가','최종','나']);
    await expect.poll(async()=>JSON.parse(await readFile(join(vault,'MI/.mi/tree.json'),'utf8'))[root+target]).toBe(1.5);

    await cp(join(repo,'plugin/test/fixtures/office/basic.pptx'),join(vault,root,'외부.pptx'));
    await expect(row(p,'외부.pptx')).toBeVisible();
    await p.evaluate(async path=>{
      const {vault,fileManager}=window.app!;
      const file=vault.getFileByPath(path+'외부.pptx')!;
      await fileManager.renameFile(file,path+'외부 변경.pptx');
    },root);
    await expect(row(p,'외부.pptx')).toHaveCount(0);
    await expect(row(p,'외부 변경.pptx')).toBeVisible();
    await p.evaluate(async path=>{
      const {vault}=window.app!;
      await vault.trash(vault.getFileByPath(path)!,false);
    },root+'외부 변경.pptx');
    await expect(row(p,'외부 변경.pptx')).toHaveCount(0);
    await command(p,'office-new');
    await expect(ppt).toHaveAttribute('aria-pressed','true');
    await sheet.getByRole('button',{name:'폴더 지정'}).click();
    await sheet.getByLabel('폴더 경로').fill('보관함');
    await sheet.getByLabel('페이지 제목').fill('최종');
    await sheet.locator('[type=submit]').click();
    await expect(sheet.getByRole('alert')).toContainText('같은 이름');
    await sheet.getByRole('button',{name:'취소'}).click();
    expect(await readdir(join(vault,root,'보관함'))).not.toContain('최종 (2).pptx');
    expect(await readdir(vault)).not.toContain('새 프레젠테이션.pptx');
    await command(p,'office-template');
    await p.locator('.suggestion-item').filter({hasText:'합성.potx'}).click();
    await expect(ppt).toHaveAttribute('aria-pressed','true');
    await expect(sheet.getByLabel('페이지 제목')).toHaveValue('합성');
    await sheet.getByRole('button',{name:'폴더 지정'}).click();
    await sheet.getByLabel('폴더 경로').fill('자료/양식');
    await sheet.locator('[type=submit]').click();
    await expect.poll(()=>active(p)).toBe(root+'자료/양식/합성.pptx');
    await expect(row(p,'자료/양식/합성.pptx')).toBeVisible();

    await p.evaluate(async()=>{
      const w=window.app!.workspace;
      await w.revealLeaf(w.getLeavesOfType('file-explorer')[0]);
    });
    await p.locator('[data-type=file-explorer] .nav-folder-title[data-path="다른 자료"]').click({button:'right'});
    await p.locator('.menu .menu-item-title').filter({hasText:/^새 프레젠테이션$/}).click();
    await expect.poll(()=>active(p)).toBe('다른 자료/새 프레젠테이션.pptx');
    await p.evaluate(async()=>{
      const w=window.app!.workspace;
      await w.revealLeaf(w.getLeavesOfType('mi-nav')[0]);
    });
    await nav(p).locator('[data-nav=structure]').click();
    await expect(p.locator('.mod-root .mi-structure:visible')).toBeVisible();
    // Obsidian itself logs this one around settings windows; see docs/WORKLOG.md.
  expect(errors.filter(error=>error !== 'illegal access')).toEqual([]);
    await restartBoards(p,vault,info,async next=>{
      await expect.poll(()=>order(next)).toEqual(['가','최종','나']);
      await row(next,target).click();
      await expect(viewer(next).locator('.pptx-thumb')).toHaveCount(3);
      await row(next,target).click({button:'right'});
      await menu(next,'휴지통으로 이동').click();
      const confirm=next.locator('dialog[open]');
      await expect(confirm).toContainText('휴지통에서');
      await confirm.locator('[type=submit]').click();
      await expect(row(next,target)).toHaveCount(0);
      await expect(next.locator('.toast.show button,.mi-undo-toast button')).toHaveCount(0);
      expect(await readdir(join(vault,root,'보관함'))).not.toContain('최종.pptx');
      expect((await readdir(join(vault,'.trash'),{recursive:true})).some(path=>path.endsWith('최종.pptx'))).toBe(true);
    });
  });
});
