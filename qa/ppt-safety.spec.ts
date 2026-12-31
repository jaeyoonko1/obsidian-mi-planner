import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { openZip } from '../plugin/src/office/ooxml/zip';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const basic = readFileSync(join(repo, 'plugin/test/fixtures/office/basic.pptx'));
const part = (n: number) => 'ppt/slides/slide' + n + '.xml';
const slide = (page: Page) => page.locator('.mod-root .pptx-view:visible .pptx-canvas .pptx-slide');
const title = (page: Page) => slide(page).locator('[data-editable="1"]').first();
const close = (page: Page) => page.locator('.mod-root .workspace-tab-header.is-active .workspace-tab-header-inner-close-button:visible').last().click();
const undo = (page: Page) => page.locator('.notice button').filter({hasText:'되돌리기'}).last();
async function open(page: Page, name: string, reuse = false) {
  await page.evaluate(async ({name,reuse}) => {
    const app = window.app!;
    const leaf = reuse ? app.workspace.activeLeaf! : app.workspace.getLeaf('tab');
    await leaf.openFile(app.vault.getFileByPath(name)!, {active:true});
  }, {name,reuse});
  await expect(page.locator('.mod-root .pptx-view:visible .pptx-ribbon')).toBeVisible();
}
async function edit(page: Page, value: string) {
  await title(page).dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(value);
}
async function xml(root: string, name: string, n = 1) {
  const zip = openZip(await readFile(join(root,name)));
  const untouched = n === 1 ? 4 : 1;
  expect(zip.read(part(untouched))).toEqual(openZip(basic).read(part(untouched)));
  return new TextDecoder().decode(zip.read(part(n))!);
}
function safety(label: string, run: (page: Page, root: string) => Promise<void>) {
  test('WP-54 · ' + label, async ({}, info) => {
    let root = '';
    await withIsolatedVault('MI-PptSafety', info, async vault => {
      root = vault;
      await cp(join(repo,'sample-vault'),vault,{recursive:true});
      await copyBuiltPlugin(vault);
      await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),
        JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
      for (const name of ['합성.pptx','다음.pptx','제한.pptx']) await writeFile(join(vault,name),basic);
    }, async page => {
      await page.setViewportSize({width:1440,height:900});
      await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
      await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
      await closeTrustSettings(page);
      await open(page,'합성.pptx');
      await run(page,root);
    });
  });
}

safety('Enter와 조합 중 바깥 클릭 뒤 XML에 두 줄을 남긴다', async (page,root) => {
  await title(page).locator('[data-run]').first().click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition',{text:'한',selectionStart:1,selectionEnd:1});
  await title(page).evaluate(box=>box.dispatchEvent(new KeyboardEvent('keydown',
    {key:'Enter',ctrlKey:true,isComposing:true,keyCode:229,bubbles:true})));
  await expect(title(page)).toHaveAttribute('contenteditable','true');
  await slide(page).click({position:{x:5,y:5}});
  await cdp.detach();
  await page.keyboard.press('Control+s');
  await expect(page.locator('.pptx-statusbar:visible')).not.toContainText('저장하지');
  await expect(async () => expect(await xml(root,'합성.pptx')).toContain('한성 공정 보고')).toPass({timeout:5000});
  expect(await xml(root,'합성.pptx')).toMatch(/<a:t>합<\/a:t>.*<\/a:p><a:p>.*한성 공정 보고/);
});

safety('종료 작업이 보류 중인 저장을 기다리고 보호 문서 거절을 알린다',async (page,root)=>{
  await edit(page,'종료 작업');
  await page.evaluate(async ()=>{
    const app = window.app!;
    const pending: Promise<unknown>[] = [];
    app.workspace.trigger('quit',{add:(fn:()=>Promise<unknown>)=>pending.push(fn()),addPromise:(p:Promise<unknown>)=>pending.push(p)});
    await Promise.all(pending);
  });
  expect(await xml(root,'합성.pptx')).toContain('종료 작업');
  await page.evaluate(()=>{
    const app = window.app as any;
    app.plugins.plugins['mi-planner'].registerOfficeSource({
      id:'wp54',label:'시험',matches:(file:any)=>file.name==='제한.pptx',
      open:async (file:any)=>({bytes:new Uint8Array(await app.vault.readBinary(app.vault.getFileByPath(file.path))),
        revision:'first',policy:{edit:true,copy:false,cache:false,export:false}}),
      save:async ()=>{throw Error('denied');},
    });
  });
  await open(page,'제한.pptx');
  await edit(page,'저장 거절');
  await close(page);
  await expect(page.locator('.notice').filter({hasText:'저장하지 못'}).last()).toBeVisible();
  expect(await readFile(join(root,'제한.pptx'))).toEqual(basic);
  expect((await readdir(root)).filter(name=>name.startsWith('제한'))).toEqual(['제한.pptx']);
});

safety('격리 앱을 종료한 뒤 마지막 입력을 파일에서 확인한다',async (page,root)=>{
  await edit(page,'마지막 입력');
  await page.keyboard.type('123');
  await expect(title(page)).toHaveText('마지막 입력123');
  await expect(page.locator('.pptx-statusbar:visible')).toContainText('저장하지');
  const closed = page.waitForEvent('close',{timeout:10000});
  const browser = page.context().browser()!;
  await page.locator('.titlebar-button.mod-close').click({timeout:3000});
  await closed;
  await expect.poll(()=>browser.isConnected()).toBe(false);
  expect(await xml(root,'합성.pptx')).toContain('마지막 입력123');
});

safety('도형에 바로 입력, 저장 상태와 색 변경 취소', async (page,root) => {
  await title(page).click({position:{x:2,y:10}});
  await page.keyboard.type('ABC');
  await expect(page.locator('.pptx-statusbar:visible')).toContainText('저장하지');
  await page.keyboard.press('Escape');
  await expect(title(page)).toHaveText('ABC');
  await page.keyboard.press('Control+s');
  await expect(page.locator('.pptx-statusbar:visible')).not.toContainText('저장하지');
  await expect(page.locator('.notice').filter({hasText:'저장했어요.'}).last()).toBeVisible();
  expect(await xml(root,'합성.pptx')).toContain('<a:t>ABC</a:t>');
  const saved = await readFile(join(root,'합성.pptx'));
  await title(page).click({position:{x:2,y:10}});
  const color = () => title(page).locator('[data-run]').first().evaluate(el => getComputedStyle(el).color);
  const before = await color();
  await page.locator('.pptx-ribbon-tab').filter({hasText:'홈'}).click();
  await page.locator('.pptx-ribbon-color[aria-label="글자색"]:visible').click();
  await page.locator('.pptx-color-cell[aria-label="#c92a2a"]').click();
  expect(await color()).not.toBe(before);
  await page.keyboard.press('Control+z');
  await expect.poll(color).toBe(before);
  await close(page);
  await expect(page.locator('.pptx-view:visible')).toHaveCount(0);
  await expect(undo(page)).toHaveCount(0);
  expect(await readFile(join(root,'합성.pptx'))).toEqual(saved);
});

safety('표의 선택 칸, 병합 칸과 새 표의 빈 칸', async (page,root) => {
  await page.locator('.pptx-thumb').nth(3).click();
  const cell = (row: number,col: number) => slide(page).locator('[data-cell-row="'+row+'"][data-cell-col="'+col+'"]');
  for (const [i,key] of ['Enter','F2'].entries()) {
    const target = cell(0,i+1);
    await target.click();
    await page.keyboard.press('Escape');
    await page.keyboard.press(key);
    await expect(target.locator('[contenteditable=true]')).toHaveCount(1);
    await page.keyboard.type('z');
    await page.keyboard.press('Escape');
  }
  await cell(1,0).click();
  await page.keyboard.press('Escape');
  await page.keyboard.type('merged');
  await page.keyboard.press('Control+s');
  await expect(page.locator('.pptx-statusbar:visible')).not.toContainText('저장하지');
  await expect.poll(()=>xml(root,'합성.pptx',4)).toContain('<a:t>merged</a:t>');
  const tbl = await xml(root,'합성.pptx',4);
  for (const value of ['1-1','1-2z','1-3z']) expect(tbl).toContain('<a:t>'+value+'</a:t>');
  expect(tbl).toMatch(/<a:tc rowSpan="2">(?:(?!<\/a:tc>)[\s\S])*merged/);
  await page.locator('.pptx-thumb').first().click();
  await page.locator('.pptx-ribbon-tab').filter({hasText:'삽입'}).click();
  await page.locator('.pptx-ribbon-btn[aria-label="표 삽입"]').click();
  await page.locator('.modal button.mod-cta').click();
  await cell(1,1).dblclick();
  await expect(cell(1,1).locator('[contenteditable=true]')).toHaveCount(1);
  await page.keyboard.insertText('빈칸 입력');
  await page.keyboard.press('Control+s');
  await expect(page.locator('.pptx-statusbar:visible')).not.toContainText('저장하지');
  const saved = openZip(await readFile(join(root,'합성.pptx')));
  expect(new TextDecoder().decode(saved.read(part(1))!).match(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g)?.[4]).toContain('<a:t>빈칸 입력</a:t>');
  expect(new TextDecoder().decode(saved.read(part(4))!)).toBe(tbl);
});

safety('탭 닫기, 원본 보관과 되돌리기, 외부 변경 보호', async (page,root) => {
  await edit(page,'닫기 직전');
  const shots = join(repo,'qa/screens/WP-54');
  await mkdir(shots,{recursive:true});
  for (const theme of ['light','dark']) {
    await page.evaluate(theme => {
      document.body.classList.toggle('theme-dark',theme==='dark');
      document.body.classList.toggle('theme-light',theme==='light');
    },theme);
    await page.mouse.move(0,0);
    await page.screenshot({path:join(shots,theme+'.png')});
  }
  await close(page);
  await expect(async () => expect(await xml(root,'합성.pptx')).toContain('닫기 직전')).toPass({timeout:5000});
  const backups = (await readdir(join(root,'MI/.mi/archive'),{recursive:true,withFileTypes:true}))
    .filter(entry=>entry.isFile() && entry.name === '합성.pptx.bak');
  expect(backups).toHaveLength(1);
  expect(await readFile(join(backups[0].parentPath,backups[0].name))).toEqual(basic);
  await undo(page).click();
  await expect.poll(async ()=>(await readFile(join(root,'합성.pptx'))).equals(basic)).toBe(true);
  await open(page,'합성.pptx');
  await edit(page,'두 번째');
  await close(page);
  await expect(async () => expect(await xml(root,'합성.pptx')).toContain('두 번째')).toPass({timeout:5000});
  await writeFile(join(root,'합성.pptx'),basic);
  await undo(page).click();
  await expect(page.locator('.notice').filter({hasText:/되돌릴 수 없|되돌리지 못/}).last()).toBeVisible();
  expect(await readFile(join(root,'합성.pptx'))).toEqual(basic);
});

safety('두 탭 충돌은 수정본으로, 파일 전환과 플러그인 종료도 저장', async (page,root) => {
  await edit(page,'먼저 연 탭');
  await open(page,'합성.pptx');
  await edit(page,'나중에 연 탭');
  await close(page);
  await expect(async () => expect(await xml(root,'합성.pptx')).toContain('나중에 연 탭')).toPass({timeout:5000});
  await expect(title(page)).toContainText('먼저 연 탭');
  await close(page);
  const copies = async () => (await readdir(root)).filter(n=>/^합성 \(수정본 \d{4}-\d\d-\d\d \d{4}\)\.pptx$/.test(n));
  await expect.poll(copies).toHaveLength(1);
  await expect(page.locator('.notice').filter({hasText:(await copies())[0]}).last()).toBeVisible();
  expect(await xml(root,(await copies())[0])).toContain('먼저 연 탭');
  expect(await xml(root,'합성.pptx')).toContain('나중에 연 탭');
  await open(page,'다음.pptx');
  await edit(page,'전환 전');
  await open(page,'합성.pptx',true);
  await expect(async () => expect(await xml(root,'다음.pptx')).toContain('전환 전')).toPass({timeout:5000});
  await edit(page,'플러그인 종료 전');
  await page.evaluate(()=> (window.app as any).plugins.disablePlugin('mi-planner'));
  await expect(async () => expect(await xml(root,'합성.pptx')).toContain('플러그인 종료 전')).toPass({timeout:5000});
});

safety('같은 이름으로 다시 만든 파일을 예전 탭이 덮어쓰지 않는다',async (page,root)=>{
  await edit(page,'예전 탭 편집');
  await page.evaluate(async ()=>{
    const app = window.app as any, file = app.vault.getFileByPath('합성.pptx');
    const next = app.vault.getFileByPath('다음.pptx');
    await app.vault.delete(file);
    await app.fileManager.renameFile(next,'합성.pptx');
  });
  await expect.poll(async ()=>(await readdir(root)).some(name=>name.startsWith('합성 (수정본')),{timeout:15_000}).toBe(true);
  expect(await readFile(join(root,'합성.pptx'))).toEqual(basic);
  const copy = (await readdir(root)).find(name=>name.startsWith('합성 (수정본'))!;
  expect(await xml(root,copy)).toContain('예전 탭 편집');
});
