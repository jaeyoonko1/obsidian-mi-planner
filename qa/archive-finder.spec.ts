import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const outside='합성/같은 제목.md';
const note='MI/노트/같은 제목.md';
const old='MI/보관/2026-12-31/123456 같은 제목.md/'+note+'.bak';
const hidden=old.replace('MI/보관/','MI/.mi/archive/');
const bytes=Buffer.from('\ufeff그대로\r\n둘째 줄\r\n');
const head='---\nmi_type: note\nmi_id: N-0001\n---\n';

test('archive, finder and navigator in a real vault',async({},info)=>{
  let base='';
  await withIsolatedVault('MI-ArchiveFinder',info,async vault=>{
    base=vault;
    const put=async(path:string,body:string|Buffer)=>{
      const target=join(vault,path);
      await mkdir(dirname(target),{recursive:true});
      await writeFile(target,body);
    };
    await copyBuiltPlugin(vault);
    await put(note,head+'지금 글');
    await put('MI/노트/다른 글.md',head.replace('0001','0002')+'다른 글');
    await put(outside,bytes);
    await put('제외/같은 제목.md',bytes);
    await put(old,head+'이전 원문');
    await put('MI/보관/개인.md',bytes);
    await put('.obsidian/app.json',JSON.stringify({userIgnoreFilters:['제외/'],trashOption:'local',nativeMenus:false}));
    await put('.obsidian/community-plugins.json','["mi-planner"]');
    await put('.obsidian/plugins/mi-planner/data.json',JSON.stringify({firstRunDone:true,name:'나',start:'today'}));
  },async p=>{
    await p.setViewportSize({width:1440,height:900});
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    const nav=p.locator('[data-type=mi-nav]:visible');
    const row=nav.locator('[data-node="'+note+'"]');
    await expect(row).toBeVisible({timeout:20000});
    await closeTrustSettings(p);
    await expect.poll(()=>readFile(join(base,hidden),'utf8').catch(()=>''),{timeout:30000}).toBe(head+'이전 원문');
    await expect.poll(()=>p.evaluate(([old,hidden])=>{
      const vault=window.app!.vault;
      return [vault.getFileByPath(old),vault.getFileByPath(hidden)].map(Boolean);
    },[old,hidden])).toEqual([false,false]);
    expect(await readFile(join(base,'MI/보관/개인.md'))).toEqual(bytes);
    await expect(nav.locator('[data-node="'+outside+'"]')).toHaveCount(0);
    await nav.locator('[data-node="MI/노트/다른 글.md"]').click();
    await row.click({button:'right'});
    const menu=p.locator('.mi-page-menu:popover-open');
    await expect(menu.locator(':scope > :first-child')).toHaveText('같은 제목');
    await expect(row).toHaveAttribute('data-menu-target','true');
    await menu.getByRole('menuitem',{name:'이전 글 보기'}).click();
    await expect(p.locator('.mi-diff-lines')).toContainText('이전 원문');
    await p.keyboard.press('Escape');
    await expect(row).not.toHaveAttribute('data-menu-target','true');
    for (const name of ['구조','제품']) await nav.locator('.sec').getByRole('button',{name,exact:true}).click();
    await expect(nav.locator('.mi-board-nav')).toBeHidden();
    await expect(row).toBeVisible();
    await p.keyboard.press('Control+k');
    const panel=p.locator('.mi-palette-panel:not(.mi-ghost)');
    await panel.locator('input').fill('같은 제목');
    const matches=panel.getByRole('option').filter({hasText:'같은 제목'});
    await expect(matches).toHaveCount(2);
    await expect(matches.last()).toContainText('합성');
    await matches.last().click();
    await expect.poll(()=>p.evaluate(()=>window.app!.workspace.activeLeaf?.getViewState().type)).toBe('markdown');
    await expect.poll(()=>p.evaluate(()=>window.app!.workspace.getActiveFile()?.path)).toBe(outside);
    await row.click();
    expect(await readFile(join(base,outside))).toEqual(bytes);
  });
});
