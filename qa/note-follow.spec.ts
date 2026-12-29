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
    await expect(row(parent)).toHaveAttribute('aria-expanded','false');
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
