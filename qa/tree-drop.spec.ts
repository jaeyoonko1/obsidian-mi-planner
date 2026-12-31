import { cp, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

test('WP-62 M · 탐색기 파일 하위 복사, 이름 충돌, 사이 이동과 되돌리기',async ({},info)=>{
  const root = 'MI/노트/합성 검사';
  const a = root+'/가.md', b = root+'/나.md';
  const html = '예제.html', ppt = '발표.pptx';
  const htmlBytes = Buffer.from('<!doctype html><title>합성</title>');
  const pptBytes = await readFile(join(repo,'plugin/test/fixtures/office/basic.pptx'));
  const screens = join(repo,'qa/screens/WP-62');
  let vault = '', source = '';
  await withIsolatedVault('MI-Tree-Drop',info,async dir=>{
    vault = dir;
    source = join(dir,'..','incoming');
    await cp(join(repo,'sample-vault'),dir,{recursive:true});
    await copyBuiltPlugin(dir);
    await mkdir(source);
    await mkdir(screens,{recursive:true});
    await mkdir(join(dir,root));
    await writeFile(join(dir,'.obsidian/plugins/mi-planner/data.json'),
      JSON.stringify({firstRunDone:true,officeEnabled:false,updateCheck:false}));
    for (const [index,path] of [a,b].entries()) {
      await writeFile(join(dir,path),'---\nmi_type: note\nmi_id: N-980'+index+'\nmi_order: '+index+'\n---\n합성\n');
    }
    await writeFile(join(dir,root,ppt),'기존');
    await writeFile(join(source,html),htmlBytes);
    await writeFile(join(source,ppt),pptBytes);
  },async page=>{
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    const nav = page.locator('[data-type=mi-nav]:visible');
    await expect(nav.locator('[data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(page);
    const row = (path:string)=>nav.locator('[data-node="'+path+'"]');
    if (await row(root).getAttribute('aria-expanded')==='false') await row(root).locator('.tw').click();
    await expect(row(a)).toBeVisible();
    // Only this fixture may reach the simulated recycle bin.
    await page.exposeFunction('trashFixture',async (path:string)=>{
      expect(path).toBe(join(source,ppt));
      await rename(path,join(source,'recycled.pptx'));
    });
    await page.evaluate(paths=>{
      const ctx = (window.app!.plugins.plugins['mi-planner'] as any).host.context;
      ctx.filePath = (file:File)=>paths[file.name];
      ctx.trashItem = (path:string)=>(window as any).trashFixture(path);
    },{[html]:join(source,html),[ppt]:join(source,ppt)});
    const dialog = page.getByRole('dialog',{name:'파일 넣기'});
    const undo = page.locator('.mi-undo-toast button');
    async function drop(name:string,fraction:number) {
      await row(a).scrollIntoViewIfNeeded();
      await row(a).evaluate((el,{name,fraction})=>{
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['path stub'],name));
        const rect = el.getBoundingClientRect();
        for (const type of ['dragover','drop']) el.dispatchEvent(new DragEvent(type,{
          bubbles:true,cancelable:true,dataTransfer,clientY:rect.top+rect.height*fraction,
        }));
      },{name,fraction});
      await expect(dialog.getByRole('button',{name:'복사하기'})).toBeFocused();
      await expect(dialog).toContainText(name);
    }
    await drop(html,.5);
    await expect(dialog).toContainText('‹가› 아래에 넣어요.');
    for (const theme of ['dark','light']) {
      await page.evaluate(theme=>{
        document.body.classList.toggle('theme-dark',theme==='dark');
        document.body.classList.toggle('theme-light',theme==='light');
      },theme);
      await page.screenshot({path:join(screens,'tree-drop-'+theme+'.png')});
    }
    await page.keyboard.press('Enter');
    const child = root+'/가/'+html;
    await expect(row(child)).toBeFocused();
    expect(await readFile(join(vault,child))).toEqual(htmlBytes);
    expect(await readFile(join(source,html))).toEqual(htmlBytes);
    await undo.click();
    await expect(row(child)).toHaveCount(0);
    await expect(row(a)).toBeVisible();
    await expect(readFile(join(vault,child))).rejects.toMatchObject({code:'ENOENT'});

    await drop(ppt,.9);
    await expect(dialog).toContainText('‹가› 다음에 넣어요.');
    await dialog.getByRole('button',{name:'옮기기'}).click();
    const moved = root+'/발표 (2).pptx';
    await expect(row(moved)).toBeFocused();
    await expect.poll(()=>nav.locator('[data-node]').evaluateAll((rows,root)=>rows
      .map(el=>el.getAttribute('data-node')!).filter(path=>path.startsWith(root+'/')),root))
      .toEqual([a,moved,b,root+'/'+ppt]);
    expect(await readFile(join(vault,moved))).toEqual(pptBytes);
    expect(await readFile(join(vault,root,ppt),'utf8')).toBe('기존');
    await expect(readFile(join(source,ppt))).rejects.toMatchObject({code:'ENOENT'});
    await expect(undo.locator('..')).toContainText(basename(moved));
    await undo.click();
    await expect(row(moved)).toHaveCount(0);
    expect(await readFile(join(source,ppt))).toEqual(pptBytes);
    await expect(readFile(join(vault,moved))).rejects.toMatchObject({code:'ENOENT'});
  });
});
