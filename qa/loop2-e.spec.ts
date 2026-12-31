import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop } from './auroraHarness';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
import { repo } from '../tools/vault-fixtures.mjs';
import { writeZip } from '../plugin/src/import/zip';
import { openZip } from '../plugin/src/office/ooxml/zip';
import { contentTypes, decode, relationships, targetPath } from '../plugin/src/office/clipboard/opc';

function workbook(name: string) {
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rows = [['Step','PPID'],['100010','R2'],['100015','R3'],['Z99','R4'],['100020','THK_09']];
  const xml = rows.map((row,i) => '<row r="'+(i+1)+'">'+row.map(x=>'<c t="inlineStr"><is><t>'+x+'</t></is></c>').join('')+'</row>').join('');
  return { name:'계획.xlsx', mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:Buffer.from(writeZip(new Map([
      ['xl/workbook.xml',Buffer.from('<workbook xmlns:r="'+rel+'"><sheets><sheet r:id="a" name="'+name+'"/></sheets></workbook>')],
      ['xl/_rels/workbook.xml.rels',Buffer.from('<Relationships><Relationship Id="a" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')],
      ['xl/worksheets/sheet1.xml',Buffer.from('<worksheet><sheetData>'+xml+'</sheetData></worksheet>')],
    ]))) };
}

test('loop2 E1–4 · Plan destination, preview, counts, undo and first-use guidance', async ({},info) => {
  await desktop(info,async (p,root)=>{
    const nav = p.locator('.workspace-leaf-content[data-type=mi-nav]:visible');
    const group = nav.locator('[data-toggle]').filter({hasText:'DEMO-HBM12'});
    if (await group.getAttribute('aria-expanded') === 'false') await group.click();
    await nav.getByText('R12A',{exact:true}).click();
    const view = p.locator('.mod-root .mi-plan:visible'), dialog = p.locator('dialog.mi-product-dialog[open]');
    await expect(view.locator('[data-plan].on')).toHaveAttribute('title',/Step/);
    await expect(view.locator('.packmeta')).toHaveAttribute('title',/공유/);
    await expect(view.locator('.grh .c-ppid')).toHaveAttribute('title',/레시피/);
    const product = join(root,'MI/제품/DEMO-HBM12');
    const steps = (plan: string) => readFile(join(product,plan+'.steps.tsv'),'utf8');
    const [before,sibling] = await Promise.all([steps('R12A'),steps('R12B')]);
    const toast = p.locator('.mi-import-toast');
    const pick = async (sheet: string) => {
      const chooser = p.waitForEvent('filechooser');
      await dialog.locator('[data-pick]').click();
      await (await chooser).setFiles(workbook(sheet));
      await expect(dialog.locator('[data-sheet].on')).toHaveText(sheet);
    };
    await view.locator('[data-a=import]').click();
    const target = dialog.locator('[data-target]');
    const apply = dialog.locator('[data-apply]');
    for (const sheet of ['R12B','계획']) {
      await pick(sheet);
      await expect(target.locator('option:checked')).toContainText('R12A');
      await expect(target).toContainText('R12B');
      await expect(target).toContainText('새 Plan');
      if (sheet === 'R12B') await expect(dialog.locator('[data-suggestion]')).toContainText('R12B');
      else await expect(dialog.locator('[data-suggestion]')).toHaveCount(0);
      await expect(dialog.locator('[data-category=new]')).toHaveText('새로 2');
      await expect(dialog.locator('[data-category=changed]')).toHaveText('바뀜 1');
      await expect(dialog.locator('[data-category=same]')).toHaveText('같음 1');
      await expect(dialog.locator('td').first()).toHaveCSS('display','table-cell');
      const tops = await dialog.locator('tbody tr').first().locator('td').evaluateAll(cells =>
        cells.map(cell => cell.getBoundingClientRect().top));
      expect(new Set(tops).size).toBe(1);
      await expect(apply).toHaveText('3개 반영');
    }
    await apply.click();
    await expect(toast).toContainText('새로 2 · 바뀜 1 · 같음 1');
    expect(await readFile(join(product,'R12A.md'),'utf8')).toContain('Step 표는 같은 폴더의 R12A.steps.tsv에 있어요.');
    const result = await steps('R12A');
    const codes = result.trimEnd().split(/\r?\n/).map(row=>row.split('\t')[1]);
    expect(codes.slice(1,6)).toEqual(['100015','Z99','100000','100010','100020']);
    expect(result).toMatch(/\t100010\t[^\n]*\tR2\t/);
    expect(await steps('R12B')).toBe(sibling);
    await toast.locator('button').click();
    await expect.poll(()=>steps('R12A')).toBe(before);

    await view.locator('[data-a=import]').click();
    await pick('R12B');
    await target.press('End');
    const name = dialog.locator('[data-new-plan]');
    await name.click();
    await p.keyboard.type('TestPlan');
    await expect(apply).toBeEnabled();
    await expect(name).toBeFocused();
    await apply.click();
    await expect(view.locator('[data-plan].on')).toHaveText('TestPlan');
    await expect(toast).toContainText('새로 4 · 바뀜 0 · 같음 0');
    expect(await readFile(join(product,'TestPlan.md'),'utf8')).toContain('Step 표는 같은 폴더의 TestPlan.steps.tsv에 있어요.');
    expect(await steps('TestPlan')).toContain('\t100015\t');
    await toast.locator('button').click();
    await expect(view.locator('[data-plan].on')).toHaveText(/R12[AB]/);
    await expect(view.locator('.mi-plan-banner')).toBeEmpty();
    await expect.poll(()=>readFile(join(product,'TestPlan.md')).then(()=>'있음',error=>error.code)).toBe('ENOENT');
    // The view moves on before the last file reaches the trash.
    await expect.poll(()=>steps('TestPlan').then(()=>'있음',error=>error.code)).toBe('ENOENT');

    await view.locator('[data-a=import]').click();
    await pick('계획');
    await dialog.locator('[data-product]').click();
    await p.keyboard.press('Control+a');
    await p.keyboard.insertText('DEMO-EMPTY');
    await expect(name).toHaveValue('계획');
    await expect(apply).toHaveText('4개 반영');
    await apply.click();
    await expect(toast).toContainText('DEMO-EMPTY');
    await expect(view.locator('[data-plan].on')).toHaveText('계획');
    await toast.locator('button').click();
    const empty = p.locator('.mod-root [data-empty-product]:visible');
    for (const term of ['Plan은','PPID는','팩은']) await expect(empty).toContainText(term);
    await expect.poll(()=>readFile(join(root,'MI/제품/DEMO-EMPTY/계획.md')).then(()=>'있음',error=>error.code)).toBe('ENOENT');
  });
});

// Exercise both a diagram with a nested drawing and a frame with no drawable fallback.
function frameDeck(source: ReturnType<typeof openZip>, diagram: boolean) {
  const parts = new Map(source.names().map(name => [name,source.read(name)!]));
  const set = (path: string, xml: string) => parts.set(path,Buffer.from(xml));
  const slide = 'ppt/slides/slide2.xml';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ns = 'http://schemas.openxmlformats.org/drawingml/2006/diagram';
  const frame = diagram
    ? '<a:graphicData uri="'+ns+'"><dgm:relIds xmlns:dgm="'+ns+'" xmlns:r="'+rel+'" r:dm="rId2"/></a:graphicData>'
    : '<a:graphicData uri="urn:example:frame"><x:payload xmlns:x="urn:example:frame" value="test"/></a:graphicData>';
  set(slide,decode(source.read(slide)!).replace(/<a:graphicData.*?<\/a:graphicData>/,frame));
  if (diagram) {
    const rels = 'ppt/slides/_rels/slide2.xml.rels';
    set(rels,decode(source.read(rels)!).replace('/chart"','/diagramData"').replace('../charts/chart1.xml','../diagrams/data1.xml'));
    set('ppt/diagrams/data1.xml','<dgm:dataModel xmlns:dgm="'+ns+'"><dgm:ptLst/></dgm:dataModel>');
    set('ppt/diagrams/_rels/data1.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2007/relationships/diagramDrawing" Target="drawing1.xml"/></Relationships>');
    set('ppt/diagrams/drawing1.xml','<dsp:drawing xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<dsp:spTree><dsp:sp><dsp:nvSpPr><dsp:cNvPr id="10" name="Step"/></dsp:nvSpPr><dsp:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="7620000" cy="4572000"/></a:xfrm>' +
      '<a:prstGeom prst="roundRect"/><a:solidFill><a:srgbClr val="2277AA"/></a:solidFill></dsp:spPr></dsp:sp></dsp:spTree></dsp:drawing>');
    set('[Content_Types].xml',decode(source.read('[Content_Types].xml')!).replace('</Types>',
      '<Override PartName="/ppt/diagrams/data1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.diagramData+xml"/>' +
      '<Override PartName="/ppt/diagrams/drawing1.xml" ContentType="application/vnd.ms-office.drawingml.diagramDrawing+xml"/></Types>'));
  }
  return writeZip(parts);
}

test('loop2 E5–9 · chart frame operations survive reopen, keys, thumbnail gap, broken file and PPT picker',async ({},info)=>{
  let root = '';
  const bytes = await readFile(join(repo,'plugin/test/fixtures/office/source.pptx'));
  const original = openZip(bytes);
  const ole = Buffer.from([208,207,17,224,161,177,26,225]);
  await withIsolatedVault('MI-Loop2-Office',info,async vault=>{
    root=vault;
    await cp(join(repo,'sample-vault'),vault,{recursive:true});
    await copyBuiltPlugin(vault);
    await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'), JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
    await writeFile(join(vault,'ledeck.pptx'),bytes);
    await writeFile(join(vault,'diagram.pptx'),frameDeck(original,true));
    await writeFile(join(vault,'foreign.pptx'),frameDeck(original,false));
    await writeFile(join(vault,'broken.pptx'),Buffer.from([80,75,3,4,20,0,1,0,0,0,0,0]));
    await writeFile(join(vault,'cut.pptx'),bytes.subarray(0,-50));
    await writeFile(join(vault,'unknown.pptx'),ole);
    await writeFile(join(vault,'protected.pptx'),Buffer.concat([ole,Buffer.alloc(504),Buffer.from('EncryptionInfo\0EncryptedPackage\0','utf16le')]));
    await writeFile(join(vault,'MI/노트/삽입.md'),'---\nmi_type: note\nmi_id: N-9901\n---\n시작\n');
  },async p=>{
    await p.setViewportSize({width:1440,height:900});
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(p.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(p);
    await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:help'));
    await expect(p.getByText(/PPT에서 글을 편집하거나 선택한 경우에만 링크 삽입/)).toBeVisible();
    await p.keyboard.press('Escape');
    await p.locator('.workspace-tab-header[data-type=file-explorer]').click();
    const open = async (name:string)=>{
      await p.locator('[data-type=file-explorer] [data-path="'+name+'.pptx"]').click();
      await expect(p.locator('.mod-root .workspace-tab-header.is-active')).toHaveAttribute('aria-label',name);
    };
    const view=p.locator('.mod-root .pptx-view:visible'), thumbs=view.locator('.pptx-thumb');
    const charts=view.locator('.pptx-canvas .pptx-chart');
    await open('cut');
    await expect(view.locator('.pptx-error')).toContainText('파일이 깨졌어요');
    await open('unknown');
    await expect(view.locator('.pptx-error')).toContainText(/보호.*손상.*PowerPoint.*복사/);
    await open('protected');
    await expect(view.locator('.pptx-error-title')).toHaveText('보호된 문서');
    await open('ledeck');
    const text=view.locator('.pptx-canvas [data-editable="1"]').first();
    for (const key of ['ArrowRight','Control+a']) {
      await text.dblclick();
      await p.keyboard.press(key);
      await p.keyboard.press('Control+k');
      await expect(p.locator('.mi-palette input:visible')).toHaveCount(0);
      if (key==='ArrowRight') await expect(p.getByText('링크를 적용할 글자를 선택하세요.').first()).toBeVisible();
      else await expect(p.locator('.modal:visible')).toContainText('링크');
      await p.keyboard.press('Escape');
      await expect(p.locator('.modal:visible')).toHaveCount(0);
    }
    const shape=view.locator('.pptx-canvas [data-selectable="1"]').filter({hasText:'Step A'}).first();
    await shape.click({position:{x:12,y:8}});
    if (await view.locator('.is-editing').count()) await p.keyboard.press('Escape');
    await expect(view.locator('.pptx-selection')).toBeVisible();
    await expect(view.locator('.is-editing')).toHaveCount(0);
    await p.keyboard.press('Control+k');
    await expect(p.locator('.mi-palette input:visible')).toBeVisible();
    await p.keyboard.press('Escape');
    await thumbs.nth(1).click();
    await charts.dblclick();
    await expect(p.getByText(/차트 값은 PowerPoint에서/).first()).toBeVisible();
    await expect(view.locator('.pptx-selection')).toBeVisible();
    await p.keyboard.press('Control+k');
    await expect(p.locator('.mi-palette input:visible')).toBeVisible();
    await p.keyboard.press('Escape');
    await charts.click({button:'right'});
    await expect(p.locator('.menu:visible')).toContainText('차트 값은 PowerPoint에서 고칠 수 있어요. 여기서는 옮기기, 크기, 지우기가 됩니다.');
    await p.keyboard.press('Escape');
    const drag=async(selector:string,dx:number,dy:number)=>{
      const r=(await view.locator(selector).first().boundingBox())!;
      const x=r.x+r.width/2,y=r.y+r.height/2;
      await p.mouse.move(x,y); await p.mouse.down();
      await p.mouse.move(x+dx,y+dy,{steps:8}); await p.mouse.up();
    };
    for (const deck of ['diagram','foreign','ledeck']) {
      await open(deck);
      await thumbs.nth(1).click();
      const selector='.pptx-canvas [data-office-frame='+(deck==='ledeck'?'chart':'object')+']';
      const frames=view.locator(selector);
      await expect(frames).toHaveCount(1);
      if (deck!=='ledeck') {
        await frames.dblclick();
        await expect(p.getByText(/개체 내용은 PowerPoint에서/).first()).toBeVisible();
        await expect(view.locator('.pptx-selection')).toBeVisible();
      }
      const disk=async()=>openZip(await readFile(join(root,deck+'.pptx')));
      const slide='ppt/slides/slide2.xml';
      const source=await disk();
      let previous=decode(source.read(slide)!);
      const check = async (count:number)=>{
        await p.keyboard.press('Control+s');
        // Frame moves, resize and ordering leave the number of charts unchanged.
        await expect.poll(async()=>decode((await disk()).read(slide)!)).not.toBe(previous);
        await open('broken');
        await expect(view.locator('.pptx-error')).toContainText('파일이 깨졌어요');
        const saved=await disk();
        previous=decode(saved.read(slide)!);
        const links=relationships(saved,slide);
        const chartIds=[...previous.matchAll(/<c:chart\b[^>]*r:id="([^"]+)"/g)];
        expect(chartIds).toHaveLength(deck==='ledeck'?count:0);
        if (deck==='diagram') expect(previous.match(/<dgm:relIds\b/g)).toHaveLength(count);
        if (deck==='foreign') expect(previous.match(/<x:payload\b/g)).toHaveLength(count);
        for (const [,id] of chartIds) expect(links.find(link=>link.id===id)?.type).toMatch(/\/chart$/);
        const types=contentTypes(saved);
        for (const name of source.names().filter(n=>/^ppt\/(charts|embeddings|diagrams)\//.test(n))) expect(saved.read(name)).toEqual(source.read(name));
        for (const name of ['',...saved.names().filter(n=>!n.endsWith('.rels') && n!=='[Content_Types].xml')]) {
          if (name) expect(types(name)).not.toBe('application/octet-stream');
          for (const link of relationships(saved,name)) if (!link.external) expect(saved.has(targetPath(name,link.target))).toBe(true);
        }
        await open(deck);
        await thumbs.nth(1).click();
        await expect(frames).toHaveCount(count);
      };
      const before=(await frames.boundingBox())!;
      await drag(selector,32,20);
      await check(1);
      expect((await frames.boundingBox())!.x).toBeGreaterThan(before.x+10);
      await frames.click();
      await drag('[data-handle=se]',32,20);
      await check(1);
      expect((await frames.boundingBox())!.width).toBeGreaterThan(before.width+10);
      await frames.click();
      await p.keyboard.press('Control+d');
      await check(2);
      const ids=()=>frames.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-shape-id')));
      const order=await ids();
      await frames.last().click();
      await p.keyboard.press('Control+Shift+BracketLeft');
      await check(2);
      expect(await ids()).toEqual(order.reverse());
      await frames.last().click();
      await view.getByText('서식',{exact:true}).first().click();
      await view.getByRole('button',{name:'개체 맞춤 및 배분'}).click();
      await p.locator('.menu:visible').getByText('왼쪽 맞춤',{exact:true}).click();
      await check(2);
      expect((await frames.last().boundingBox())!.x).toBeLessThan(before.x-20);
      await frames.last().click();
      await p.keyboard.press('Delete');
      await expect(frames).toHaveCount(1);
      await p.keyboard.press('Control+z');
      await expect(frames).toHaveCount(2);
      await p.keyboard.press('Control+y');
      await check(1);
    }
    const disk=async()=>openZip(await readFile(join(root,'ledeck.pptx')));
    const orderOnDisk=async()=>decode((await disk()).read('ppt/presentation.xml')!).match(/<p:sldIdLst>.*?<\/p:sldIdLst>/s)?.[0];
    const initialOrder=await orderOnDisk();
    expect(initialOrder).toBeTruthy();
    for (const after of [true,false]) {
      const source=thumbs.nth(after?0:1), target=thumbs.nth(after?1:0);
      const a=(await source.boundingBox())!, b=(await target.boundingBox())!;
      const y=b.y+(after?b.height-6:6);
      await p.mouse.move(a.x+35,a.y+15); await p.mouse.down();
      try {
        await p.mouse.move(b.x+35,y,{steps:12});
        await p.mouse.move(b.x+40,y);
        await expect(target).toHaveClass(after?/is-drop-after/:/is-drop-before/);
        await expect(target).not.toHaveCSS('box-shadow','none');
      } finally { await p.mouse.up(); }
      await expect(view.locator('.pptx-counter')).toHaveText(after?'2 / 2':'1 / 2');
      await p.keyboard.press('Control+s');
      await expect.poll(async()=>(await orderOnDisk())===initialOrder).toBe(!after);
      await open('broken');
      await expect(view.locator('.pptx-error')).toBeVisible();
      await open('ledeck');
      await expect(thumbs.nth(after?1:0)).toContainText('Source theme slide');
    }
    await p.locator('.workspace-tab-header[data-type=mi-nav]').click();
    await p.locator('[data-type=mi-nav]:visible').getByText('삽입',{exact:true}).click();
    const editor=p.locator('.mod-root .mi-note .le:visible').first();
    await editor.click();
    await p.keyboard.press('Control+End'); await p.keyboard.press('Enter');
    await p.keyboard.type('/');
    await p.locator('button:visible').filter({hasText:'파일명 또는 파일명#2'}).first().click();
    await p.keyboard.type('ledeck#2'); await p.keyboard.press('Enter');
    const note=()=>readFile(join(root,'MI/노트/삽입.md'),'utf8');
    await expect.poll(note).toContain('![[ledeck.pptx#2]]');
    await editor.getByText('시작',{exact:true}).first().click();
    await p.keyboard.press('End'); await p.keyboard.press('Enter');
    await p.keyboard.type('/ppt'); await p.keyboard.press('Enter');
    await p.getByText('ledeck.pptx',{exact:true}).last().click();
    await expect.poll(note).toMatch(/시작\r?\n!\[\[ledeck\.pptx\]\]\r?\n!\[\[ledeck\.pptx#2\]\]/);
  });
});
