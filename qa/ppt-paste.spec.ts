import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { openZip } from '../plugin/src/office/ooxml/zip';
import { scatterFixture } from '../plugin/test/office/scatterFixture';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const view = (page:Page) => page.locator('.mod-root .pptx-view:visible');
const slide = (page:Page) => view(page).locator('.pptx-canvas .pptx-slide');
function check(label:string, run:(page:Page, root:string)=>Promise<void>, chart=false) {
  test('WP-72 E · '+label,async ({},info)=>{
    let root = '';
    const name = chart ? '산점도.pptx' : '붙여넣기.pptx';
    await withIsolatedVault('MI-PptPaste',info,async vault=>{
      root = vault;
      await cp(join(repo,'sample-vault'),vault,{recursive:true});
      await copyBuiltPlugin(vault);
      await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),
        JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
      await writeFile(join(vault,name),chart ? scatterFixture() : await readFile(join(repo,'plugin/test/fixtures/office/basic.pptx')));
    },async page=>{
      await page.setViewportSize({width:1440,height:900});
      await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
      await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
      await closeTrustSettings(page);
      await page.evaluate(async name=>{
        const app = window.app!;
        await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(name)!,{active:true});
      },name);
      await expect(view(page).locator('.pptx-ribbon')).toBeVisible();
      await run(page,root);
    });
  });
}

check('G-42 · 화면과 PNG, PDF의 측정 위치',async (page,root)=>{
  const circles = slide(page).locator('.pptx-chart circle');
  await expect(circles).toHaveCount(4);
  const points = await circles.evaluateAll(nodes=>nodes.map(n=>({
    x:Number(n.getAttribute('cx')),y:Number(n.getAttribute('cy')),color:n.getAttribute('fill')!,
  })));
  expect((points[3].x-points[0].x)/(points[1].x-points[0].x)).toBeCloseTo(3);
  await view(page).locator('.pptx-ribbon-tab').filter({hasText:/^보기$/}).click();
  for (const kind of ['PNG','PDF']) {
    await view(page).locator('button').filter({hasText:new RegExp('^'+kind+'$')}).first().click();
    await expect(page.locator('.notice').filter({hasText:/내보냈어요/}).last()).toBeVisible({timeout:20000});
  }
  const output = async (ext:string) => {
    const path = () => page.evaluate(ext=>window.app!.vault.getFiles().find(f=>f.basename.startsWith('산점도') && f.extension===ext)?.path,ext);
    await expect.poll(path,{timeout:20000}).toBeTruthy();
    return readFile(join(root,(await path())!));
  };
  const png = await output('png');
  const pixels = await page.evaluate(async ({data,points})=>{
    const image = new Image();
    image.src = 'data:image/png;base64,'+data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width=image.width; canvas.height=image.height;
    const g=canvas.getContext('2d')!;
    g.drawImage(image,0,0);
    return points.map(p=>[...g.getImageData(Math.round(p.x*2),Math.round(p.y*2),1,1).data.slice(0,3)]);
  },{data:png.toString('base64'),points});
  const pdf = await output('pdf');
  const offset = pdf.indexOf('stream\n',pdf.indexOf('/Subtype /Image'))+7;
  const rgb = inflateSync(pdf.subarray(offset));
  points.forEach(({x,y,color},i)=>{
    const at = (Math.round(y*2)*2560+Math.round(x*2))*3;
    expect([...rgb.subarray(at,at+3)]).toEqual(pixels[i]);
    expect(pixels[i]).toEqual([...Buffer.from(color.slice(1),'hex')]);
  });
},true);

check('G-53 · 발표 중 이동과 마지막 장 복귀',async page=>{
  await view(page).getByRole('button',{name:'발표',exact:true}).last().click();
  const show = page.locator('.pptx-presenter');
  await expect(show).toBeVisible();
  await page.keyboard.press('3');
  await page.keyboard.press('Enter');
  await expect(show.locator('.pptx-slide')).toHaveAttribute('data-slide-index','3');
  for (const key of ['b','w']) {
    await page.keyboard.press(key);
    await expect(show.locator('.pptx-presenter-frame')).toBeHidden();
    await page.keyboard.press(key);
    await expect(show.locator('.pptx-presenter-frame')).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(show).toHaveCount(0);
  await expect(slide(page)).toHaveAttribute('data-slide-index','3');
});

check('시스템 클립보드 · G-30 글자 서식과 G-39 Excel 범위',async (page,root)=>{
  const title = slide(page).locator('[data-editable="1"]').first();
  const clipboard = (html:string,text:string) => page.evaluate(({html,text})=>
    (window as any).require('electron').clipboard.write({html,text}),{html,text});
  await title.locator('[data-run]').first().click();
  await page.keyboard.press('Control+Home');
  await clipboard('<b style="font-size:19pt">m<sup>2</sup></b>','m2');
  await page.keyboard.press('Control+v');
  const options = view(page).locator('.pptx-paste-options');
  await options.locator('button').first().click();
  await options.getByText('원본 서식 유지').click();
  await expect(title).toContainText('m2');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+s');
  const xml = async () => new TextDecoder().decode(openZip(await readFile(join(root,'붙여넣기.pptx'))).read('ppt/slides/slide1.xml')!);
  await expect.poll(xml).toContain('baseline="30000"');
  expect(await xml()).toContain('sz="1900"');
  await page.keyboard.press('Control+z');
  await expect(title).not.toContainText('m2');
  await slide(page).click({position:{x:4,y:4}});
  await clipboard('<table><col width="80"><col width="120"><tr height="32"><td style="font-size:11pt;border:1.5pt solid #123456">50.00%</td><td>단위</td></tr></table>','50.00%\t단위');
  await page.keyboard.press('Control+v');
  await expect(slide(page).locator('td').first()).toContainText('50.00%');
  await page.keyboard.press('Control+s');
  await expect.poll(xml).toContain('w="762000"');
  expect(await xml()).toContain('w="19050"');
  await page.keyboard.press('Control+z');
  await expect(slide(page).locator('td')).toHaveCount(0);
});
