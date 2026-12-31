import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Locator } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { copyWithPowerPoint } from '../plugin/src/office/source/powerpoint';
import { presentationUrl } from '../plugin/src/core/markdown/fileLink';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const note = 'MI/노트/MI 공정업무/설비사 평가/TSV Reveal 설비사 간 검출력 비교.md';
const folder = note.slice(0,-3);
const moved = folder+'/'+basename(note);
const journal = 'MI/일지/2026/2026-12-15.md';
const fixture = join(repo,'plugin/test/fixtures/office/basic.pptx');
const shots = join(repo,'qa/screens/WP-59');

// Only a browser-level drag carries the original path that Electron's webUtils reads.
async function dropFile(line:Locator,path:string) {
  await line.scrollIntoViewIfNeeded();
  const box = (await line.boundingBox())!;
  const cdp = await line.page().context().newCDPSession(line.page());
  const at = {x:box.x+box.width-2,y:box.y+box.height/2,data:{items:[],files:[path],dragOperationsMask:1}};
  for (const type of ['dragEnter','dragOver','drop'] as const) await cdp.send('Input.dispatchDragEvent',{type,...at});
  await cdp.detach();
}

// A pasted File without a path can be copied but not linked.
async function pasteFile(line:Locator,name:string,bytes:Buffer) {
  await line.evaluate((el,{name,bytes})=>{
    const root = el.closest<HTMLElement>('.le')!;
    root.focus();
    document.getSelection()!.collapse(el,el.childNodes.length);
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(bytes)],name));
    root.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },{name,bytes:[...bytes]});
}

test('WP-59 · 취소, 원본 링크, 폴더 전환, 일지와 보호 파일 실패',async ({},info)=>{
  let vault = '', source = '', protectedSource = '', original = '';
  const bytes = await readFile(fixture);
  await mkdir(shots,{recursive:true});
  await withIsolatedVault('MI-PPT-Drop',info,async dir=>{
    vault = dir;
    await cp(join(repo,'sample-vault'),dir,{recursive:true});
    await copyBuiltPlugin(dir);
    await writeFile(join(dir,'.obsidian/plugins/mi-planner/data.json'),
      JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
    const header = (await readFile(join(dir,note),'utf8')).match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)![0];
    original = header+'링크 위치\n복사 위치\n끝 문단\n';
    await writeFile(join(dir,note),original);
    source = join(dir,'..','발표 자료 (1)#50%.pptx');
    protectedSource = join(dir,'..','보호 문서.pptx');
    await writeFile(source,bytes);
    await writeFile(protectedSource,Uint8Array.of(208,207,17,224));
  },async page=>{
    page.setDefaultTimeout(10_000);
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(page);
    const open = (type:string,file:string,ref:string)=>page.evaluate(async ({type,file,ref})=>{
      await window.app!.workspace.getLeaf('tab').setViewState({type,active:true,state:{file,ref}});
    },{type,file,ref});
    await open('mi-note',note,'N-0001');
    const editor = page.locator('.mod-root [data-type=mi-note]:visible .le').first();
    const row = (text:string)=>editor.locator('.le-t').filter({hasText:text});
    const dialog = page.getByRole('dialog',{name:'PPT 넣기'});
    const link = dialog.getByRole('button',{name:'원본에 링크만 연결'});
    const copy = dialog.getByRole('button',{name:'노트에 복사하고 링크 연결',exact:true});
    const read = (file:string)=>readFile(join(vault,file),'utf8');
    await dropFile(row('링크 위치'),source);
    await expect(dialog).toContainText(basename(source));
    await dialog.getByRole('button',{name:'취소'}).click();
    await expect(dialog).toBeHidden();
    expect(await read(note)).toBe(original);
    await expect(read(moved)).rejects.toMatchObject({code:'ENOENT'});
    await dropFile(row('링크 위치'),source);
    await link.click();
    await expect.poll(()=>read(note)).toContain('[발표 자료 (1)#50%]('+presentationUrl(source)+')');
    await expect(editor.locator('.md-link')).toHaveText('발표 자료 (1)#50%');
    await expect(editor.locator('.mi-office-card')).toHaveCount(0);
    await row('복사 위치').click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 작성 중');
    await dropFile(row('복사 위치'),source);
    await copy.click();
    await expect(dialog).toBeHidden();
    await expect(editor.locator('.mi-office-card')).toHaveCount(1);
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('이어서 작성');
    const name = '발표 자료 (1)_50%.pptx';
    await expect.poll(()=>read(moved)).toContain('복사 위치 작성 중\n![['+folder+'/'+name+']]\n이어서 작성\n끝 문단');
    expect(await read(moved)).toContain(presentationUrl(source));
    await expect(read(note)).rejects.toMatchObject({code:'ENOENT'});
    expect(await readFile(join(vault,folder,name))).toEqual(bytes);
    await pasteFile(row('끝 문단'),basename(source),bytes);
    await expect(link).toBeDisabled();
    await expect(dialog).toContainText('파일 탐색기에서 끌어 놓으세요.');
    await copy.click();
    await expect.poll(()=>read(moved)).toContain('![['+folder+'/발표 자료 (1)_50% 1.pptx]]');
    expect(await readFile(join(vault,folder,name))).toEqual(bytes);
    await open('mi-day',journal,'2026-12-15');
    const line = page.locator('.mod-root [data-type=mi-day]:visible .le .le-t').first();
    await dropFile(line,source);
    await copy.click();
    await expect.poll(()=>read(journal)).toContain('![[MI/첨부/'+name+']]');
    expect(await readFile(join(vault,'MI/첨부',name))).toEqual(bytes);

    await dropFile(line,protectedSource);
    await expect(link).toBeFocused();
    await expect(dialog).toContainText('회사 규정에서 허용할 때만 만드세요.');
    const powerPoint = dialog.getByRole('button',{name:'노트에 복사하고 링크 연결'});
    for (const theme of ['light','dark']) {
      await page.evaluate(async theme=>{
        document.body.classList.toggle('theme-dark',theme==='dark');
        document.body.classList.toggle('theme-light',theme==='light');
        await document.fonts.ready;
        await Promise.allSettled(document.getAnimations().filter(a=>a instanceof CSSTransition || a instanceof CSSAnimation &&
          a.effect?.getTiming().iterations !== Infinity).map(a=>a.finished));
      },theme);
      await page.screenshot({path:join(shots,'ppt-drop-'+theme+'.png')});
    }
    if (process.platform !== 'win32') { await expect(powerPoint).toBeDisabled(); return; }
    // Stub the native boundary in the isolated renderer. Never start Office in the default QA run.
    await page.evaluate(()=>{
      const child = (window as any).require('node:child_process');
      const exec = child.execFile;
      child.execFile = function(exe:string,args:string[],options:any,done:Function) {
        if (exe !== 'powershell.exe') return exec.apply(this,arguments);
        (window as any).failCopy = ()=>{
          child.execFile = exec;
          done(null,JSON.stringify({ok:false,stage:'copy',code:'0x80004005',message:'합성 복사 거부'}),'');
        };
      };
    });
    await powerPoint.click();
    await expect(dialog.getByRole('status')).toHaveText('PowerPoint로 복사하는 중이에요.');
    await expect(dialog.locator('button:enabled')).toHaveCount(0);
    await page.waitForFunction(()=>!!(window as any).failCopy);
    await page.evaluate(()=>(window as any).failCopy());
    await expect(dialog.getByRole('alert')).toContainText('복사 (0x80004005) · 슬라이드 복사가 막혔을 수 있어요. 링크로 넣으세요. 합성 복사 거부');
    await expect(dialog.getByRole('alert')).toHaveCSS('user-select','text');
    await expect(powerPoint).toBeDisabled();
    await expect(link).toBeEnabled();
    await link.click();
    await expect.poll(()=>read(journal)).toContain(presentationUrl(protectedSource));
    expect(await readFile(source)).toEqual(bytes);
  });
});

test('WP-59 · 실제 PowerPoint로 보호 파일 흉내 복사',async ({},info)=>{
  test.skip(process.env.MI_OFFICE_LIVE !== '1' || process.platform !== 'win32','Windows Office 명시 실행만 허용');
  let vault = '', source = '', original = '';
  const bytes = await readFile(fixture);
  await mkdir(shots,{recursive:true});
  await withIsolatedVault('MI-PPT-Drop',info,async dir=>{
    vault = dir;
    await cp(join(repo,'sample-vault'),dir,{recursive:true});
    await copyBuiltPlugin(dir);
    await writeFile(join(dir,'.obsidian/plugins/mi-planner/data.json'),
      JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
    const header = (await readFile(join(dir,note),'utf8')).match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)![0];
    original = header+'링크 위치\n복사 위치\n끝 문단\n';
    await writeFile(join(dir,note),original);
    source = join(dir,'..','발표 자료 (1)#50%.pptx');
    await writeFile(source,bytes);
  },async page=>{
    page.setDefaultTimeout(10_000);
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(page);
    const open = (type:string,file:string,ref:string)=>page.evaluate(async ({type,file,ref})=>{
      await window.app!.workspace.getLeaf('tab').setViewState({type,active:true,state:{file,ref}});
    },{type,file,ref});
    await open('mi-note',note,'N-0001');
    const editor = page.locator('.mod-root [data-type=mi-note]:visible .le').first();
    const row = (text:string)=>editor.locator('.le-t').filter({hasText:text});
    const dialog = page.getByRole('dialog',{name:'PPT 넣기'});
    const link = dialog.getByRole('button',{name:'원본에 링크만 연결'});
    const copy = dialog.getByRole('button',{name:'노트에 복사하고 링크 연결',exact:true});
    const read = (file:string)=>readFile(join(vault,file),'utf8');
    // Company DRM shows ciphertext to Obsidian and the real deck to PowerPoint.
    await page.evaluate(()=>{
      const slice = File.prototype.slice;
      File.prototype.slice = function(from,to,type) {
        return from === 0 && to === 4 ? new Blob([Uint8Array.of(208,207,17,224)]) : slice.call(this,from,to,type);
      };
    });
    await dropFile(row('링크 위치'),source);
    await dialog.getByRole('button',{name:'노트에 복사하고 링크 연결'}).click();
    await expect(dialog).toBeHidden({timeout:90_000});
    await expect(editor.locator('.mi-office-card canvas')).toBeVisible({timeout:15_000});
    await expect.poll(()=>read(moved)).toContain('링크 위치\n![['+folder+'/발표 자료 (1)_50%.pptx]]\n');
    expect(await readFile(source)).toEqual(bytes);
    await page.screenshot({path:join(shots,'ppt-drop-copied.png')});
  });
});

test('WP-59 · 실제 PowerPoint 슬라이드 복사 합성 문서',async ({},info)=>{
  test.skip(process.env.MI_OFFICE_LIVE !== '1' || process.platform !== 'win32','Windows Office 명시 실행만 허용');
  test.setTimeout(210_000);
  await mkdir(info.outputDir,{recursive:true});
  const dir = await mkdtemp(join(info.outputDir,'ppt-live-'));
  try {
    const source = join(dir,'합성 원본.pptx'), target = join(dir,'합성 복사본.pptx');
    await cp(fixture,source);
    await copyWithPowerPoint(source,target);
    expect(await readFile(source)).toEqual(await readFile(fixture));
    expect((await readFile(target)).subarray(0,4)).toEqual(Buffer.from([80,75,3,4]));
  } finally { await rm(dir,{recursive:true,force:true}); }
});
