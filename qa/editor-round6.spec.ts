import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, tick } from './auroraHarness';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
import { step } from './fuzz/operations';
import { runFuzz } from './fuzz/run';

const cases = [
  {seed:8401,trace:[
    step('fold','open','-','first',1,0),
    step('fold','click','click','first',1,0),
    step('fold','key','Control+b','first',1,0),
    step('fold','key','Shift+End','first',2,16),
    step('fold','korean','한한','last',2,0),
    step('fold','key','Tab','last',2,30),
    step('fold','key','Control+s','first',1,16),
    step('fold','key','Shift+End','last',1,0),
    step('fold','key','Backspace','last',3,16),
    step('fold','letter','vvvv','last',4,0),
    step('fold','key','Shift+Tab','first',3,0),
    step('fold','key','Tab','last',1,0),
    step('fold','key','Delete','last',4,8),
    step('fold','key','Control+b','last',1,0),
    step('fold','key','Backspace','first',2,0),
    step('fold','letter','x','first',1,0),
    step('fold','compose','한','last',1,0),
    step('fold','key','Tab','last',4,0),
    step('fold','key','Control+End','last',3,0),
    step('fold','key','End','first',2,0),
    step('fold','key','Control+z','first',1,0),
    step('fold','key','Shift+End','last',3,8),
    step('fold','drag','drag','first',4,30),
    step('fold','click','click','first',1,8),
    step('quote','open','-','first',1,0),
  ]},
];

test('편집 중 이동 · 줄과 파일 보존',async ({},info)=>{
  test.setTimeout(180000);
  await desktop(info,async (page,vault)=>{
    for(const {seed,trace} of cases) {
      const result=await runFuzz({page,context:page.context(),vault,seed,trace,steps:trace.length,
        log:console.log,output:info.outputPath('fuzz'),defer:true});
      expect.soft(result.failures).toEqual([]);
    }
  });
});

const source = [
  '---','mi_type: "note"','mi_id: "N-89001"','---','# 그림 확인',
  '앞 ![[w03-edge-compare.png|100]] 뒤',
  '설명 ![합성](../첨부/w03-edge-compare.png "제목") 끝',
  '![](../첨부/w03-edge-compare.png){width=240}',
  '![](https://example.invalid/test.png)','![[없는그림.png]]',
  'aa **bold** bb',
].join('\n');

for (const theme of ['light','dark'] as const) {
  test('주 보기에서 새 노트, 본문 그림과 슬라이드 · '+theme,async ({},info)=>{
    test.setTimeout(120000);
    let vault = '';
    const note = 'MI/노트/그림 확인.md';
    const deck = '선택.pptx';
    await withIsolatedVault('MI-Editor89',info,async dir=>{
      vault = dir;
      await cp(join(repo,'sample-vault'),dir,{recursive:true});
      await copyBuiltPlugin(dir);
      await writeFile(join(dir,'.obsidian/appearance.json'),JSON.stringify({cssTheme:'',theme:theme==='light'?'moonstone':'obsidian'}));
      await writeFile(join(dir,'.obsidian/plugins/mi-planner/data.json'),
        JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false,start:'today'}));
      await writeFile(join(dir,note),source);
      await cp(join(repo,'plugin/test/fixtures/office/basic.pptx'),join(dir,deck));
    },async page=>{
      await page.setViewportSize({width:1440,height:900});
      await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
      const nav=page.locator('[data-type=mi-nav]:visible');
      await expect(nav.locator('[data-nav=today]')).toBeAttached({timeout:30000});
      await closeTrustSettings(page);
      await nav.locator('[data-nav=today]').click();
      await page.locator('[data-jr-view=week]:visible').first().click();
      const line=page.locator('.jr-day.selected .le-t:visible').last();
      await line.click();
      await page.keyboard.press('End');
      await page.keyboard.insertText('선택할 합성 문장');
      await tick(page);
      const rect=await line.boundingBox();
      if (!rect) throw Error('일지 본문이 보이지 않아요.');
      await page.mouse.move(rect.x+3,rect.y+10);
      await page.mouse.down();
      await page.mouse.move(rect.x+55,rect.y+10,{steps:6});
      await page.mouse.up();
      expect(await page.evaluate(()=>getSelection()?.toString().length)).toBeGreaterThan(0);
      await nav.locator('[data-action=newnote]').click();
      const title=page.locator('.mi-note:visible [data-note-title]');
      await expect(title).toBeFocused();
      await title.fill('합성 첫 입력');
      await page.keyboard.press('Enter');
      await page.keyboard.type('first');
      const editor=page.locator('.mi-note:visible .le').first();
      await expect(editor).toBeFocused();
      await expect(editor.locator('.le-t').first()).toHaveText('first');
      await expect(page.locator('.mi-first-input,.mi-first-recovery')).toHaveCount(0);
      await nav.locator('[data-node="'+note+'"]').click();
      await expect(editor.locator('img')).toHaveCount(3);
      await expect(editor.locator('[data-link^="https:"]')).toHaveText('https://example.invalid/test.png');
      await expect(editor.locator('.le-image-missing')).toBeVisible();
      expect(await readFile(join(vault,note),'utf8')).toBe(source);
      const capture=async (screen:string)=>{
        for(const [width,height] of [[1440,900],[1040,800]]) {
          await page.setViewportSize({width,height});
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
          if(screen==='ppt') {
            const bar=page.locator('.pptx-view:visible .pptx-statusbar');
            await expect(bar).toBeVisible();
            await expect.poll(()=>bar.evaluate(el=>el.getBoundingClientRect().bottom <=
              (document.querySelector('.status-bar')?.getBoundingClientRect().top ?? innerHeight))).toBe(true);
          }
          await page.screenshot({path:join(repo,'qa/screens/WP-89',screen+'-'+theme+'-'+width+'x'+height+'.png')});
        }
      };
      await editor.locator('.le-t img').first().click();
      await capture('editor');
      await editor.locator('.le-t').filter({hasText:'bold'}).click();
      for(const key of ['End','Control+Alt+h','Control+Alt+h','Control+z']) await page.keyboard.press(key);
      await nav.locator('[data-nav=today]').click();
      await nav.locator('[data-node="'+note+'"]').click();
      await expect(editor.locator('mark').first()).toBeVisible();
      await expect(page.locator('.le-conflict:visible')).toHaveCount(0);
      await page.evaluate(async name=>{
        const app=window.app!;
        await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(name)!,{active:true});
      },deck);
      await page.locator('.pptx-canvas .pptx-slide [data-selectable]:not(.pptx-line):visible').first().click();
      await capture('ppt');
    });
  });
}
