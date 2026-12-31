import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const root = 'MI/노트/';
const parent = root+'모음';
const child = parent+'/기록';
const original = '---\nmi_type: note\nmi_id: N-0002\nmi_order: 2\n---\n기록 본문\n';

test('Task Q · 현재 노트 펼치기, 하위 PPT와 아이콘 이동 되돌리기', async ({},info) => {
  let vault = '', source = '';
  const bytes = await readFile(join(repo,'plugin/test/fixtures/office/basic.pptx'));
  await withIsolatedVault('MI-NoteFollow',info,async dir => {
    vault = dir;
    source = join(dir,'..','발표.pptx');
    await writeFile(source,bytes);
    await mkdir(join(dir,parent),{recursive:true});
    await mkdir(join(dir,'MI/.mi'),{recursive:true});
    await writeFile(join(dir,parent,'모음.md'),'---\nmi_type: note\nmi_id: N-0001\nmi_order: 1\n---\n모음 본문\n');
    await writeFile(join(dir,child+'.md'),original);
    await writeFile(join(dir,root,'이동.md'),'---\nmi_type: note\nmi_id: N-0003\nmi_order: 3\n---\n이동 본문\n');
    await writeFile(join(dir,'MI/.mi/state.json'),JSON.stringify({
      navigationOpen:[], 'noteIcon:N-0001':{shape:'star',color:'teal'}, 'noteIcon:N-0003':{shape:'heart',color:'pink'},
    }));
    await copyBuiltPlugin(dir);
    await writeFile(join(dir,'.obsidian/community-plugins.json'),'["mi-planner"]');
    await writeFile(join(dir,'.obsidian/plugins/mi-planner/data.json'),JSON.stringify({
      firstRunDone:true,officeEnabled:true,updateCheck:false,advancedMotion:false,start:'today',
    }));
  },async page => {
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    const nav = page.locator('[data-type=mi-nav]:visible');
    const row = (path:string) => nav.locator('[data-node="'+path+'"]');
    await expect(row(parent)).toHaveAttribute('aria-expanded','false',{timeout:20000}); // Start-up on a busy PC.
    await closeTrustSettings(page);
    await page.evaluate(async file => {
      await window.app!.workspace.getLeaf('tab').setViewState({type:'mi-note',active:true,state:{file,ref:'N-0002'}});
    },child+'.md');
    await expect(row(child+'.md')).toHaveAttribute('aria-current','page');
    await expect(row(child+'.md')).toBeInViewport({ratio:1});
    await expect(row(child+'.md').locator('[data-color=teal][data-shape=file-text]')).toBeVisible();
    await row(parent).locator('.tw').click();
    await expect(row(parent)).toHaveAttribute('aria-current','page');
    await expect(row(child+'.md')).toHaveCount(0);

    const line = page.locator('.mod-root [data-type=mi-note]:visible .le-t').filter({hasText:'기록 본문'}).first();
    await line.scrollIntoViewIfNeeded();
    const box = (await line.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const at = {x:box.x+box.width-2,y:box.y+box.height/2,data:{items:[],files:[source],dragOperationsMask:1}};
    try {
      for (const type of ['dragEnter','dragOver','drop'] as const) await cdp.send('Input.dispatchDragEvent',{type,...at});
    } finally { await cdp.detach(); }
    const dialog = page.getByRole('dialog',{name:'PPT 넣기'});
    await expect(dialog.getByRole('button',{name:'원본에 링크만 연결'})).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button',{name:'노트에 복사하고 하위 PPT로 만들기'})).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    const deck = child+'/발표.pptx';
    await expect(row(deck).locator('[data-color=teal][data-shape=presentation]')).toBeVisible();
    await expect(row(child)).toHaveAttribute('aria-current','page');
    expect(await readFile(join(vault,child,'기록.md'),'utf8')).toBe(original);
    expect(await readFile(join(vault,deck))).toEqual(bytes);
    expect(await readFile(source)).toEqual(bytes);

    const from = row(root+'이동.md'), to = row(child+'/이동.md');
    await from.dragTo(row(child),{targetPosition:{x:70,y:(await row(child).boundingBox())!.height/2}});
    await expect(to.locator('[data-shape=heart][data-color=teal]')).toBeVisible();
    await to.press('Control+z');
    await expect(from.locator('[data-shape=heart][data-color=pink]')).toBeVisible();
    await from.press('Control+Shift+z');
    await expect(to.locator('[data-shape=heart][data-color=teal]')).toBeVisible();
  });
});

test('note colour covers deep children, keeps their shapes and undoes together', async ({},info) => {
  const own = {'noteIcon:N-0001':{shape:'star',color:'teal'},'noteIcon:N-0002':{shape:'heart',color:'pink'},'noteIcon:N-0003':{shape:'microscope',color:'red'}};
  let vault = '';
  await withIsolatedVault('MI-NoteColor',info,async dir => {
    vault = dir;
    await mkdir(join(dir,parent,'중간'),{recursive:true});
    await mkdir(join(dir,'MI/.mi'),{recursive:true});
    for (const [path,id] of [['모음/모음',1],['모음/중간/중간',2],['모음/중간/깊은',3],['모음/무색',4],['바깥',5]] as const)
      await writeFile(join(dir,root,path+'.md'),`---\nmi_type: note\nmi_id: N-000${id}\nmi_order: ${id}\n---\n본문\n`);
    await writeFile(join(dir,'MI/.mi/state.json'),JSON.stringify({navigationOpen:[],...own,'noteIcon:N-0005':{shape:'star',color:'red'}}));
    await copyBuiltPlugin(dir);
    await writeFile(join(dir,'.obsidian/community-plugins.json'),'["mi-planner"]');
    await writeFile(join(dir,'.obsidian/plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,updateCheck:false,advancedMotion:false,start:'today'}));
  },async page => {
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(page);
    const nav = page.locator('[data-type=mi-nav]:visible');
    const row = (path:string) => nav.locator('[data-node="'+root+path+'"]');
    await row('모음').locator('.tw').click();
    await row('모음/중간').locator('.tw').click();
    const shows = async (rows: Record<string,[string,string]>) => {
      for (const [path,[shape,color]] of Object.entries(rows)) await expect(row(path).locator(`[data-shape=${shape}][data-color=${color}]`)).toBeVisible();
    };
    const before = {'모음':['star','teal'],'모음/중간':['heart','pink'],'모음/중간/깊은.md':['microscope','red'],'모음/무색.md':['file-text','teal'],'바깥.md':['star','red']} as Record<string,[string,string]>;
    const violet = {...before,'모음':['star','violet'],'모음/중간':['heart','violet'],'모음/중간/깊은.md':['microscope','violet'],'모음/무색.md':['file-text','violet']} as typeof before;
    await shows(before);
    const picker = page.getByRole('dialog',{name:'노트 아이콘 변경'});
    const pick = async (path:string,...buttons:string[]) => {
      await row(path).click({button:'right'});
      await page.getByRole('menuitem',{name:'노트 아이콘 변경'}).click();
      for (const name of buttons) await picker.locator(name).click();
      await picker.locator('[data-apply]').click();
      await expect(picker).toHaveCount(0);
    };
    await pick('모음','[data-color=violet]');
    await shows(violet);
    await expect(page.locator('.notice').filter({hasText:'하위 노트 2개의 색도 바꿨어요.'})).toBeVisible();
    await page.screenshot({path:info.outputPath('note-color.png')});
    await row('모음').press('Control+z');
    await shows(before);
    await row('모음').press('Control+Shift+z');
    await shows(violet);
    // A child may differ again, and a new shape alone leaves it alone.
    await pick('모음/중간','[data-color=lime]');
    await shows({'모음/중간':['heart','lime'],'모음/중간/깊은.md':['microscope','lime']});
    await pick('모음','[data-shape=bookmark]');
    await shows({'모음':['bookmark','violet'],'모음/중간':['heart','lime'],'모음/무색.md':['file-text','violet']});
    await pick('모음','[data-color=orange]');
    await page.locator('.notice').filter({hasText:'하위 노트 2개의 색도'}).getByRole('button',{name:'되돌리기'}).click();
    await shows({'모음':['bookmark','violet'],'모음/중간':['heart','lime'],'모음/중간/깊은.md':['microscope','lime']});
    await expect.poll(async () => JSON.parse(await readFile(join(vault,'MI/.mi/state.json'),'utf8'))['noteIcon:N-0002']).toEqual({shape:'heart',color:'lime'});
  });
});
