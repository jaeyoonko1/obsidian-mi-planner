import { cp,mkdir,readFile,readdir,rename,writeFile } from 'node:fs/promises';
import { basename,dirname,join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings,copyBuiltPlugin,expect,test,withIsolatedVault } from './harness';

const note='MI/노트/기준.md';
const original='---\nmi_type: note\nmi_id: N-0001\n---\n첫 번째 글\n';
const viewport={width:1440,height:900};
async function tree(folder:string,prefix='',out=new Map<string,Buffer>()){
  for(const item of await readdir(join(folder,prefix),{withFileTypes:true})){
    const p=prefix?prefix+'/'+item.name:item.name;
    if(item.isDirectory()) await tree(folder,p,out);
    else out.set(p,await readFile(join(folder,p)));
  }
  return out;
}

// Keep native pickers out of the user's desktop. All subsequent validation and I/O are real.
async function pick(main:Page,settings:Page,label:string,path:string) {
  const native=await main.evaluate(path=>{
    const dialog=window.require('electron').remote?.dialog;
    if(!dialog) return false;
    const original=dialog.showOpenDialog;
    dialog.showOpenDialog=async()=>{dialog.showOpenDialog=original;return {filePaths:[path],canceled:false}};
    return true;
  },path);
  await settings.getByRole('button',{name:label,exact:true}).click();
  if(!native){
    const field=settings.getByRole('textbox',{name:'폴더 경로'});
    await field.fill(path);
    await settings.getByRole('button',{name:'선택',exact:true}).click();
  }
}

for(const theme of ['light','dark']) test('vault backup · '+theme,async({},info)=>{
  test.setTimeout(150000);
  let vault='';
  await withIsolatedVault('MI-Backup',info,async target=>{
    vault=target;
    await mkdir(dirname(join(vault,note)),{recursive:true});
    await writeFile(join(vault,note),original);
    await writeFile(join(vault,'자료.bin'),Buffer.from([0,255,128,1]));
    await copyBuiltPlugin(vault);
    const config=join(vault,'.obsidian');
    await cp(join(repo,'theme','MI Aurora'),join(config,'themes','MI Aurora'),{recursive:true});
    await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:'MI Aurora',theme:theme==='dark'?'obsidian':'moonstone'}));
    await writeFile(join(config,'community-plugins.json'),JSON.stringify(['mi-planner']));
    await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,name:'나',density:'compact',start:'today'}));
  },async page=>{
    const parent=dirname(vault),folder=join(parent,'copies'),root=join(folder,basename(vault));
    const output=join(repo,'qa','screens','WP-88');
    await mkdir(output,{recursive:true});
    await page.setViewportSize(viewport);
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    const nav=page.locator('[data-type=mi-nav]:visible');
    await expect(nav.locator('[data-node]').first()).toBeVisible({timeout:30000});
    await closeTrustSettings(page);
    const popup=page.context().waitForEvent('page');
    await nav.locator('[data-action=settings]').click();
    const settings=await popup;
    await settings.setViewportSize(viewport);
    const group=settings.locator('.mi-backup');
    await expect(group.getByText('아직 백업이 없어요')).toBeVisible();
    const shot=async(name:string)=>{
      await settings.screenshot({path:join(output,name+'-'+theme+'.png'),scale:'css',animations:'disabled',
        mask:[settings.locator('.setting-item').filter({hasText:/볼트 경로|백업 위치/}).locator('.setting-item-description')]});
    };
    await pick(page,settings,'다른 곳 고르기',folder);
    expect(await readdir(parent)).not.toContain('copies');
    await group.getByText('백업 켜기',{exact:true}).click();
    const dates=group.locator('.mi-backup-date');
    await expect(dates).toHaveCount(1,{timeout:45000});
    const first=await tree(join(root,'최신'));
    expect(first.get(note)?.toString()).toBe(original);
    expect(first.get('자료.bin')).toEqual(Buffer.from([0,255,128,1]));
    expect(first.has('.obsidian/appearance.json')).toBe(true);
    const newer=original+'두 번째 글\n';
    await writeFile(join(vault,note),newer);
    await group.getByText('지금 백업',{exact:true}).click();
    await expect(dates).toHaveCount(2,{timeout:45000});
    expect(await readFile(join(root,'최신',note),'utf8')).toBe(newer);
    await group.evaluate(el=>el.scrollIntoView({block:'center'}));
    await shot('1-settings');
    await dates.last().click();
    const modal=settings.locator('.mi-restore');
    const checkbox=modal.getByRole('checkbox',{name:note,exact:true});
    await checkbox.check({timeout:30000});
    await expect(modal.locator('.mi-diff-lines')).toContainText('두 번째 글');
    await shot('2-restore');
    await modal.getByRole('button',{name:'1개 되돌리기'}).click();
    await expect.poll(()=>readFile(join(vault,note),'utf8')).toBe(original);
    await expect(modal.getByRole('status')).toContainText('복원했어요');
    await pick(page,settings,'새 폴더로 꺼내기',parent);
    await expect(modal.getByRole('status')).toContainText('모두 꺼냈어요',{timeout:45000});
    const dir=(await readdir(parent)).find(n=>n.startsWith(basename(vault)+' 복원 '))!;
    const restored=await tree(join(parent,dir));
    expect([...restored.keys()].sort()).toEqual([...first.keys()].sort());
    for(const [path,bytes] of first) expect(restored.get(path),path).toEqual(bytes);
    await settings.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await rename(folder,folder+'-offline');
    await group.getByText('지금 백업',{exact:true}).click();
    await expect(group).toContainText('연결되지 않았어요');
    expect(await readdir(parent)).not.toContain('copies');
    await shot('3-states');
    await settings.close();
  });
});
