import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { openZip } from '../plugin/src/office/ooxml/zip';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const basic = readFileSync(join(repo,'plugin/test/fixtures/office/basic.pptx'));
const name = '캔버스.pptx';
const view = (page: Page) => page.locator('.mod-root .pptx-view:visible');
const slide = (page: Page) => view(page).locator('.pptx-canvas .pptx-slide');
const shapes = (page: Page) => slide(page).locator('[data-selectable]');
const tab = (page: Page, id: string) => view(page).locator('.pptx-ribbon-tab[data-tab="'+id+'"]').click();
const button = (page: Page, label: string) => view(page).getByRole('button',{name:label,exact:true});
async function go(page: Page,n: number) {
  await view(page).locator('.pptx-thumb').nth(n-1).click();
  await expect(slide(page)).toHaveAttribute('data-slide-index',String(n));
  await slide(page).evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)).then(()=>undefined));
}
const part = (n: number) => 'ppt/slides/slide'+n+'.xml';
const readXml = async (root: string, n: number) => new TextDecoder().decode(openZip(await readFile(join(root,name))).read(part(n))!);

async function open(page: Page) {
  await page.evaluate(async name => {
    const app = window.app!;
    await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(name)!,{active:true});
  },name);
  await expect(view(page).locator('.pptx-ribbon')).toBeVisible();
}
function canvas(title: string, run: (page: Page, root: string) => Promise<void>) {
  test('WP-72 C · '+title,async ({},info)=>{
    let root = '';
    await withIsolatedVault('MI-PptCanvas',info,async vault=>{
      root = vault;
      await cp(join(repo,'sample-vault'),vault,{recursive:true});
      await copyBuiltPlugin(vault);
      await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),
        JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
      await writeFile(join(vault,name),basic);
      await writeFile(join(vault,'교체용.png'),openZip(basic).read('ppt/media/image2.png')!);
    },async page=>{
      await page.setViewportSize({width:1440,height:900});
      await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
      await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
      await closeTrustSettings(page);
      await open(page);
      await run(page,root);
    });
  });
}
async function drag(page: Page, x: number, y: number, dx: number, dy: number, keys: string[] = [], cancel = false) {
  await page.mouse.move(x,y);
  for (const k of keys) await page.keyboard.down(k);
  await page.mouse.down();
  await page.mouse.move(x+dx,y+dy,{steps:4});
  if (cancel) await page.keyboard.press('Escape');
  await page.mouse.up();
  for (const k of keys.reverse()) await page.keyboard.up(k);
}
async function draw(page: Page, label: string) {
  await tab(page,'insert');
  if (label === '텍스트 상자') await button(page,'텍스트 상자 삽입').click();
  else {
    await button(page,'도형 삽입').click();
    await page.locator('.menu-item:visible').filter({hasText:label}).last().click();
  }
  await expect(slide(page).locator('.pptx-draw')).toHaveCSS('cursor','crosshair');
}

canvas('G-03·04·05·10 · 복제, 취소, 축 제한, 포함 선택과 키 이동',async page=>{
  await go(page,2);
  const shape = slide(page).locator('[data-shape-id="2"]');
  const n = await shapes(page).count();
  const r = (await shape.boundingBox())!;
  const x = r.x+12, y = r.y+12;
  const linked = slide(page).locator('.pptx-line').first();
  const lineX = (await linked.boundingBox())!.x;
  await page.mouse.click(x,y);
  await page.keyboard.down('Control');
  await page.mouse.click(x,y);
  await expect(slide(page).locator('.pptx-selection')).toHaveCount(0);
  await page.mouse.click(x,y);
  await page.keyboard.up('Control');
  await expect(shapes(page)).toHaveCount(n);
  await drag(page,x,y,60,12,['Control'],true);
  await expect(shapes(page)).toHaveCount(n);
  await page.keyboard.down('Control');
  await page.mouse.move(x,y); await page.mouse.down(); await page.mouse.move(x+40,y+10);
  await page.mouse.move(x,y); await page.mouse.up(); await page.keyboard.up('Control');
  await expect(shapes(page)).toHaveCount(n);
  await drag(page,x,y,55,12,['Control','Shift']);
  await expect(shapes(page)).toHaveCount(n+1);
  expect((await shapes(page).last().boundingBox())!.y).toBeCloseTo(r.y,0);
  await page.keyboard.press('Control+z');
  await expect(shapes(page)).toHaveCount(n);
  await drag(page,x,y,50,8,['Alt','Shift']);
  await expect(shapes(page)).toHaveCount(n);
  expect((await shape.boundingBox())!.x).toBeCloseTo(r.x+50,0);
  expect((await linked.boundingBox())!.x).toBeCloseTo(lineX+50,0);
  expect((await shape.boundingBox())!.y).toBeCloseTo(r.y,0);
  await page.keyboard.press('Control+z');
  await drag(page,r.x-12,r.y-12,r.width,r.height);
  await expect(slide(page).locator('.pptx-selection')).toHaveCount(0);
  await drag(page,r.x-12,r.y-12,r.width+24,r.height+24);
  await expect(slide(page).locator('.pptx-selection')).toHaveCount(1);
  const top = () => shape.evaluate(el=>parseFloat((el as HTMLElement).style.top));
  const initial = await top();
  await page.keyboard.press('Control+ArrowDown');
  expect(await top()).toBeCloseTo(initial+1,2);
  await page.keyboard.press('ArrowDown');
  expect(await top()).toBeCloseTo(initial+1+72000/9525,2);
  await expect(slide(page)).toHaveAttribute('data-slide-index','2');
  await view(page).locator('.pptx-viewer').evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',
    {key:'ArrowUp',isComposing:true,keyCode:229,bubbles:true})));
  expect(await top()).toBeCloseTo(initial+1+72000/9525,2);
});

canvas('G-12·13·14 · 그리기, 빈 상자, 연결점과 재열기',async (page,root)=>{
  const n = await shapes(page).count();
  await draw(page,'텍스트 상자');
  const r = (await slide(page).boundingBox())!;
  const x = r.x+45, y = r.y+55;
  await page.mouse.click(x,y);
  await expect(slide(page).locator('.is-editing')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(shapes(page)).toHaveCount(n);
  await draw(page,'텍스트 상자');
  await page.mouse.click(x,y);
  const initial = (await shapes(page).last().boundingBox())!.width;
  await page.keyboard.insertText('합성 텍스트 상자');
  await page.keyboard.press('Escape');
  expect((await shapes(page).last().boundingBox())!.width).toBeGreaterThan(initial);
  await page.keyboard.press('Control+z');
  await expect(shapes(page)).toHaveCount(n);
  await draw(page,'직사각형');
  await page.keyboard.press('Escape');
  await expect(slide(page).locator('.pptx-draw')).toHaveCount(0);
  await draw(page,'직사각형');
  await drag(page,x,y,95,60,['Shift']);
  const first = (await shapes(page).last().boundingBox())!;
  expect(first.width).toBeCloseTo(first.height,0);
  await draw(page,'직사각형');
  await drag(page,x+280,y+90,100,70);
  await draw(page,'직선 화살표');
  await page.mouse.move(x+95,y+47);
  await expect(slide(page).locator('.pptx-site')).toHaveCount(4);
  await drag(page,x+95,y+47,185,78);
  const end = (await slide(page).locator('[data-endpoint=endCxn]').boundingBox())!;
  await drag(page,end.x+4,end.y+4,90,120);
  await page.keyboard.press('Control+z');
  const line = slide(page).locator('.pptx-line').last();
  const before = (await line.boundingBox())!.x;
  await drag(page,x+25,y+25,32,0,['Alt']);
  expect((await line.boundingBox())!.x).toBeCloseTo(before+32,0);
  await draw(page,'꺾은선 연결선');
  await drag(page,x+80,y+95,250,-5);
  await page.keyboard.press('Control+s');
  await expect(async()=>{
    const xml = await readXml(root,1);
    expect(xml).toContain('bentConnector3');
    expect(xml.match(/<a:stCxn\b/g)).toHaveLength(2);
    expect(xml.match(/<a:endCxn\b/g)).toHaveLength(2);
    expect(xml).toContain('tailEnd');
  }).toPass({timeout:5000});
  expect(openZip(await readFile(join(root,name))).read(part(4))).toEqual(openZip(basic).read(part(4)));
  await page.locator('.mod-root .workspace-tab-header.is-active .workspace-tab-header-inner-close-button:visible').last().click();
  await open(page);
  await expect(slide(page).locator('.pptx-line')).toHaveCount(2);
});

canvas('G-07·15·40 · 그림 교체, 중심 확대, 표 경계와 외곽 크기',async (page,root)=>{
  await go(page,3);
  const image = slide(page).locator('.pptx-image');
  await image.click();
  const before = (await image.boundingBox())!;
  // Rotating the cropped fixture changes the screen bounding box when only its height changes.
  const width = await image.evaluate(el=>(el as HTMLElement).style.width);
  const src = await image.locator('img').getAttribute('src');
  const handle = slide(page).locator('[data-handle=se]');
  const corner = (await handle.boundingBox())!;
  await drag(page,corner.x+4,corner.y+4,42,10,['Control']);
  const after = (await image.boundingBox())!;
  expect(after.width/after.height).toBeCloseTo(before.width/before.height,3);
  expect(after.x+after.width/2).toBeCloseTo(before.x+before.width/2,0);
  await page.keyboard.press('Control+z');
  await image.click();
  await tab(page,'format');
  await button(page,'그림 바꾸기').click();
  await page.locator('.suggestion-item:visible').filter({hasText:'교체용.png'}).first().click();
  await expect.poll(()=>image.locator('img').getAttribute('src')).not.toBe(src);
  await page.keyboard.press('Control+s');
  await expect(async()=>{
    const zip = openZip(await readFile(join(root,name)));
    expect(zip.read('ppt/media/image3.png')).toEqual(openZip(basic).read('ppt/media/image2.png'));
    expect(await readXml(root,3)).toContain('srcRect l="3333"');
  }).toPass({timeout:5000});
  expect(await image.evaluate(el=>(el as HTMLElement).style.width)).toBe(width);
  await go(page,4);
  const cell = slide(page).locator('td[data-cell-row="1"][data-cell-col="0"]');
  await expect(cell).toHaveAttribute('rowspan','2');
  const r = (await cell.boundingBox())!;
  await page.mouse.move(r.x+r.width-1,r.y+12);
  await drag(page,r.x+r.width-1,r.y+12,25,0);
  const wider = (await cell.boundingBox())!;
  expect(wider.width).toBeCloseTo(r.width+25,0);
  await drag(page,r.x+20,r.y+r.height-1,0,14);
  expect((await cell.boundingBox())!.height).toBeCloseTo(r.height+14,0);
  await page.mouse.dblclick(wider.x+wider.width-1,wider.y+12);
  expect((await cell.boundingBox())!.width).toBeLessThan(wider.width);
  const last = slide(page).locator('td[data-cell-row="0"][data-cell-col="3"]');
  const lastRect = (await last.boundingBox())!;
  const table = slide(page).locator('.pptx-table');
  const tableWidth = (await table.boundingBox())!.width;
  await drag(page,lastRect.x+lastRect.width-1,lastRect.y+10,18,0);
  expect((await table.boundingBox())!.width).toBeCloseTo(tableWidth+18,0);
  const grip = (await handle.boundingBox())!;
  await drag(page,grip.x+4,grip.y+4,35,30);
  await page.keyboard.press('Control+s');
  await expect(async()=>{
    const xml = await readXml(root,4);
    const ext = xml.match(/<p:xfrm[^>]*>[\s\S]*?<a:ext cx="(\d+)" cy="(\d+)"/)!;
    expect(+ext[1]).toBeGreaterThan(7620000);
    expect([...xml.matchAll(/<a:gridCol w="(\d+)"/g)].reduce((sum,m)=>sum+Number(m[1]),0)).toBe(+ext[1]);
    expect([...xml.matchAll(/<a:tr h="(\d+)"/g)].reduce((sum,m)=>sum+Number(m[1]),0)).toBe(+ext[2]);
  }).toPass({timeout:5000});
  const shots = join(repo,'qa/screens/WP-72');
  await mkdir(shots,{recursive:true});
  for (const theme of ['light','dark']) {
    await page.evaluate(theme=>{
      document.body.classList.toggle('theme-dark',theme==='dark');
      document.body.classList.toggle('theme-light',theme==='light');
    },theme);
    await page.screenshot({path:join(shots,'obsidian-canvas-'+theme+'.png')});
  }
});

canvas('다크 테마의 새 텍스트 상자 글자색, 메뉴 Esc와 입력 중 Shift+F5',async page=>{
  await page.evaluate(()=>document.body.classList.replace('theme-light','theme-dark'));
  await go(page,2);
  const label = (await slide(page).getByText('판정').boundingBox())!;
  const x = label.x+label.width/2, y = label.y-20;
  await page.mouse.click(x,y);
  await expect(slide(page).locator('.pptx-selection')).toHaveCount(1);
  await page.mouse.click(x,y,{button:'right'});
  await expect(page.locator('.menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu')).toHaveCount(0);
  await expect(slide(page).locator('.pptx-selection')).toHaveCount(1);
  await draw(page,'텍스트 상자');
  const r = (await slide(page).boundingBox())!;
  await page.mouse.click(r.x+45,r.y+r.height-90);
  await page.keyboard.insertText('검은 글자');
  const color = () => slide(page).getByText('검은 글자').evaluate(el=>getComputedStyle(el).color);
  const typed = await color();
  await page.keyboard.press('Shift+F5');
  await expect(page.locator('.pptx-presenter')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.pptx-presenter')).toHaveCount(0);
  expect(typed).toBe(await color());
});
