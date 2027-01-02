import { cp, mkdir, readFile, writeFile, truncate } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { writeZip } from '../plugin/src/import/zip';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

test('Explorer files · dialog, links, safe tree, sheets and list undo',async ({},info)=>{
  const screens = join(repo,'qa/screens/WP-88');
  const note = 'MI/노트/합성 자료.md', book = '표 원본.xlsx', large = '가 #20% (1).png';
  const before = '\ufeff---\r\nmi_type: note\r\nmi_id: N-9888\r\nmi_order: -1\r\n---\r\n기존 글';
  const files:Record<string,string> = {};
  let vault = '';
  await withIsolatedVault('MI-Drop-Types',info,async dir=>{
    vault = dir;
    await cp(join(repo,'sample-vault'),dir,{recursive:true});
    await copyBuiltPlugin(dir);
    await mkdir(screens,{recursive:true});
    await writeFile(join(dir,'.obsidian/plugins/mi-planner/data.json'),
      JSON.stringify({firstRunDone:true,officeEnabled:false,updateCheck:false}));
    await writeFile(join(dir,note),before);
    const source = join(dir,'..','drop-source');
    await mkdir(source);
    for (const name of [book,large,'묶음.zip','자료','합성.exe','깨짐.xlsm','문서.html']) {
      files[name] = join(source,name);
      await writeFile(files[name],'합성 자료');
    }
    await truncate(files[large],21*1024*1024);
    const parts = {
      'xl/workbook.xml':'<workbook xmlns:r="urn:r"><sheets><sheet name="값" r:id="r1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r1" Type="rel/worksheet" Target="sheet.xml"/></Relationships>',
      'xl/sheet.xml':'<worksheet><sheetData><row><c r="A1"><f>1+2</f><v>3</v></c></row></sheetData></worksheet>',
    };
    await writeFile(files[book],writeZip(new Map(Object.entries(parts).map(([k,v])=>[k,Buffer.from(v)]))));
  },async page=>{
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    const nav = page.locator('[data-type=mi-nav]:visible');
    await expect(nav.locator('[data-nav=today]')).toBeAttached({timeout:30000});
    await closeTrustSettings(page);
    await page.evaluate(paths=>{
      const ctx=(window.app!.plugins.plugins['mi-planner'] as any).host.context;
      ctx.filePath=(file:File)=>paths[file.name];
    },files);
    const dialog = page.getByRole('dialog',{name:'파일 넣기'});
    const button = (name:string)=>dialog.getByRole('button',{name,exact:true});
    const undo = page.locator('.mi-undo-toast button');
    const row = (path:string)=>nav.locator('[data-node="'+path+'"]');
    const drop = async (names:string[],empty=false)=>{
      await (empty?nav.locator('.mi-note-rows'):row(note)).evaluate((el,names)=>{
        const dataTransfer=new DataTransfer();
        for (const name of names) dataTransfer.items.add(new File(['stub'],name));
        const rect=el.getBoundingClientRect();
        for (const type of ['dragover','drop']) el.dispatchEvent(new DragEvent(type,{
          bubbles:true,cancelable:true,dataTransfer,clientY:rect.top+rect.height/2,
        }));
      },names);
      await expect(dialog).toBeVisible();
    };
    await drop([large]);
    await expect(button('노트에 링크만')).toBeFocused();
    await expect(dialog).toContainText('볼트에 넣으면 백업과 동기화도 그만큼 커져요.');
    await page.keyboard.press('Enter');
    const read=()=>readFile(join(vault,note),'utf8');
    await expect.poll(read).toContain('%2320%25%20%281%29.png');
    await undo.click();
    await expect.poll(read).toBe(before);
    await drop(['깨짐.xlsm']);
    await expect(button('표로 넣기')).toBeDisabled();
    await expect(dialog).toContainText('손상');
    await page.keyboard.press('Escape');
    await drop(['문서.html']);
    await expect(button('HTML 페이지로 복사하기')).toBeFocused();
    await button('취소').click();
    await drop([book],true);
    await expect(button('표로 넣기')).toBeFocused();
    for (const theme of ['dark','light']) {
      await page.evaluate(theme=>{
        document.body.classList.toggle('theme-dark',theme==='dark');
        document.body.classList.toggle('theme-light',theme==='light');
      },theme);
      await page.screenshot({path:join(screens,'file-drop-'+theme+'.png')});
    }
    await page.keyboard.press('Enter');
    const created='MI/노트/표 원본.md';
    await expect(row(created)).toBeFocused();
    const original=await readFile(files[book]);
    const snapshot=await readFile(join(vault,created),'utf8');
    expect(snapshot).toContain('mi-excel-table');
    for (const key of ['Control+y','Control+Shift+z']) {
      await page.keyboard.press('Control+z');
      await expect(row(created)).toHaveCount(0);
      await page.keyboard.press(key);
      await expect(row(created)).toBeVisible();
      expect(await readFile(join(vault,created),'utf8')).toBe(snapshot);
      expect(await readFile(files[book])).toEqual(original);
      await row(created).focus();
    }
    await page.keyboard.press('Control+z');
    await expect(row(created)).toHaveCount(0);
    await drop(['합성.exe','자료','묶음.zip'],true);
    await button('복사하기').click();
    for (const name of ['합성.exe','자료','묶음.zip']) await expect(row('MI/노트/'+name)).toBeAttached();
    await undo.click();
    for (const name of ['합성.exe','자료','묶음.zip']) await expect(row('MI/노트/'+name)).toHaveCount(0);
    // 넣은 파일의 이름을 바꿨으면 그 이름부터 되돌아간다.
    await drop(['합성.exe'],true);
    await button('복사하기').click();
    await expect(row('MI/노트/합성.exe')).toBeFocused();
    await page.keyboard.press('F2');
    const rename=page.locator('.mi-page-rename');
    await rename.press('Control+a');
    await rename.pressSequentially('바꾼 이름');
    await rename.press('Enter');
    await expect(row('MI/노트/바꾼 이름.exe')).toBeVisible();
    await row('MI/노트/바꾼 이름.exe').focus();
    await page.keyboard.press('Control+z');
    await expect(row('MI/노트/합성.exe')).toBeVisible();
    await row('MI/노트/합성.exe').focus();
    await page.keyboard.press('Control+z');
    await expect(row('MI/노트/합성.exe')).toHaveCount(0);
    await row(note).click();
    await drop([book]);
    await button('표로 넣기').click();
    await expect.poll(read).toContain(before+'\r\n'+String.fromCharCode(96).repeat(3)+'mi-excel-table');
    await expect(page.locator('.mi-note [data-excel-id]').first()).toBeVisible();
    await undo.click();
    await expect.poll(read).toBe(before);
  });
});
