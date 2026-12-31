import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

// Uses the real PowerPoint, Excel and system clipboard: MI_OFFICE_LIVE=1 npx playwright test office-live
test.skip(process.env.MI_OFFICE_LIVE !== '1', '실제 Office가 필요하다');

test('WP-48 · 실제 PowerPoint·Excel 왕복', async ({},info)=>{
  test.setTimeout(240_000);
  const out = join(repo,'qa/results/office-live');
  await rm(out,{recursive:true,force:true});
  await mkdir(out,{recursive:true});
  const host = spawn('powershell',['-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',join(repo,'qa/live/office-host.ps1'),'-dir',out],{stdio:['pipe','pipe','inherit']});
  const lines = createInterface({input:host.stdout})[Symbol.asyncIterator]();
  const reply = async ()=>{ const {value} = await lines.next(); return String(value); };
  const ask = async (command:string)=>{ host.stdin.write(command+'\n'); const r = await reply(); console.log(command,'=>',r); return r; };
  try {
    const ready = await reply();
    expect(ready).toBe('READY');
    let root = '';
    await withIsolatedVault('MI-Live',info,async vault=>{
      root = vault;
      await cp(join(repo,'sample-vault'),vault,{recursive:true});
      await copyBuiltPlugin(vault);
      await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
      const basic = await readFile(join(repo,'plugin/test/fixtures/office/basic.pptx'));
      for (const name of ['shapes','table','slides','range','xlchart']) await writeFile(join(vault,name+'.pptx'),basic);
      await cp(join(out,'source.pptx'),join(vault,'source.pptx'));
    },async page=>{
      await page.setViewportSize({width:1440,height:900});
      await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
      await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
      await closeTrustSettings(page);
      const slide = page.locator('.mod-root .pptx-view:visible .pptx-canvas .pptx-slide').last();
      const open = async (name:string)=>{
        await page.evaluate(async name=>{ const app = window.app!; await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(name)!,{active:true}); },name);
        await expect(slide).toBeVisible();
        await page.waitForTimeout(400);
      };
      const results:Record<string,string> = {};
      for (const kind of ['shapes','table','slides','range','xlchart']) {
        results['copy '+kind] = await ask(kind);
        await open(kind+'.pptx');
        await page.keyboard.press('Control+v');
        await page.waitForTimeout(900);
        await page.screenshot({path:join(out,kind+'-obsidian.png')});
        await page.keyboard.press('Control+s');
        await page.waitForTimeout(900);
        await cp(join(root,kind+'.pptx'),join(out,kind+'.pptx'));
        results['open '+kind] = await ask('open|'+join(out,kind+'.pptx')+'|'+kind+'-ppt');
      }
      await open('source.pptx');
      await page.screenshot({path:join(out,'source-obsidian-1.png')});
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+c');
      await page.waitForTimeout(500);
      results['paste shapes'] = await ask('paste|shapes|out-shapes.pptx');
      await page.locator('.mod-root .pptx-view:visible .pptx-thumb').nth(1).click();
      await page.waitForTimeout(400);
      await page.screenshot({path:join(out,'source-obsidian-2.png')});
      await page.keyboard.press('Control+c');
      await page.waitForTimeout(500);
      results['paste slides'] = await ask('paste|slides|out-slides.pptx');
      await ask('open|'+join(out,'source.pptx')+'|source-ppt');
      for (const [key,value] of Object.entries(results)) expect.soft(value,key).toMatch(/^OK/);
    });
  } finally {
    host.stdin.write('exit\n');
    host.stdin.end();
    await new Promise(resolve=>{ if (host.exitCode !== null) resolve(0); else host.once('close',resolve); });
  }
});
