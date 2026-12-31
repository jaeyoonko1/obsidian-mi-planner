import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, toNamespacedPath } from 'node:path';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

// Archive copies repeat the note's path, so they pass 260 characters long before the note does.
const deep='MI/노트/'+'아주 긴 폴더 이름을 가진 합성 자료/'.repeat(3)+'검사 조건과 결과를 자세히 적어 둔 길고 긴 합성 노트 이름입니다.md';
const head='---\nmi_type: note\nmi_id: N-0001\n---\n';

test('a long note in a deep folder saves and keeps its earlier text',async({},info)=>{
  let base='';
  await withIsolatedVault('MI-LongPath',info,async vault=>{
    base=vault;
    const put=async(path:string,body:string)=>{
      const target=toNamespacedPath(join(vault,path));
      await mkdir(dirname(target),{recursive:true});
      await writeFile(target,body);
    };
    await copyBuiltPlugin(vault);
    await put(deep,head+'첫 글\n');
    await put('.obsidian/app.json',JSON.stringify({trashOption:'local',nativeMenus:false}));
    await put('.obsidian/community-plugins.json','["mi-planner"]');
    await put('.obsidian/plugins/mi-planner/data.json',JSON.stringify({firstRunDone:true,name:'나',start:'today'}));
  },async p=>{
    await p.setViewportSize({width:1440,height:900});
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(p.locator('[data-type=mi-nav]:visible').first()).toBeVisible({timeout:20000});
    await closeTrustSettings(p);
    await p.evaluate(path=>window.app!.workspace.openLinkText(path,'',false),deep);
    const line=p.locator('.le:visible').filter({hasText:'첫 글'});
    await line.locator('.le-row,.le-t').filter({hasText:'첫 글'}).last().click();
    await p.keyboard.press('End');
    await p.keyboard.type(' 고친 글');
    const file=toNamespacedPath(join(base,deep));
    await expect.poll(()=>readFile(file,'utf8')).toBe(head+'첫 글 고친 글\n');
    const root=toNamespacedPath(join(base,'MI/.mi/archive'));
    const copies=async()=>(await readdir(root,{recursive:true}).catch(()=>[] as string[])).filter(path=>path.endsWith('.bak'));
    await expect.poll(async()=>(await copies()).length).toBeGreaterThan(0);
    const [copy]=await copies();
    info.annotations.push({type:'path lengths',description:`${file.length-4} · ${join(root,copy).length-4}`});
    console.log('path lengths',file.length-4,join(root,copy).length-4);
    expect(join(root,copy).length-4).toBeGreaterThan(260);
    expect(await readFile(join(root,copy),'utf8')).toBe(head+'첫 글\n');
    await p.locator('[data-node="'+deep+'"]').first().click({button:'right'});
    await p.locator('.mi-page-menu:popover-open').getByRole('menuitem',{name:'이전 글 보기'}).click();
    await expect(p.locator('.mi-diff-lines')).toContainText('첫 글');
    await p.screenshot({path:info.outputPath('long-path.png')});
  });
});
