import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { nav } from './auroraHarness';
import { expect, test } from './harness';
import { isolatedBoards, restartBoards } from './wp24-boardHelpers';

const body = '<button>기록</button><output></output>\r\n<script>\r\n' +
  'const out=document.querySelector("output");out.value=localStorage.score||"처음";' +
  'document.querySelector("button").onclick=()=>out.value=localStorage.score="완료";' +
  'fetch("https://mi-qa.invalid/html").catch(()=>document.body.dataset.blocked="yes");\r\n</script>\r\n';
const header = '---\r\nmi_type: note\r\nmi_id: N-9928\r\nmi_page: html\r\n---\r\n';
const screens=join(repo,'qa/screens/WP-62');
const row=(p:Page,path:string)=>nav(p).locator('[data-node="'+path+'"]');
const pane=(p:Page)=>p.locator('.mod-root .view-content:visible:has(.mi-html)').first();
const inside=(p:Page)=>pane(p).frameLocator('iframe').frameLocator('iframe');
async function fills(p:Page) {
  await expect.poll(()=>pane(p).evaluate(el=>{
    const outer=el.getBoundingClientRect(),inner=el.querySelector('iframe')?.getBoundingClientRect();
    return inner && [inner.x-outer.x,inner.y-outer.y,inner.width-outer.width,inner.height-outer.height];
  })).toEqual([0,0,0,0]);
}
async function closeTab(p:Page) {
  await p.locator('.mod-root .workspace-tab-header.is-active .workspace-tab-header-inner-close-button:visible').last().click();
  await expect(pane(p)).toHaveCount(0);
}

for(const plain of [true,false])test('HTML 탭 · '+(plain?'일반 파일':'MI 노트'),async({},info)=>{
  const path='MI/노트/합성 화면.'+(plain?'html':'md');
  const prefix='\ufeff'+(plain?'':header);
  const initial=Buffer.from(prefix+body);
  const theme=plain?'dark':'light';
  await isolatedBoards(info,async(p,vault)=>{
    const file=join(vault,path);
    const requests:string[]=[];
    await p.context().route('https://mi-qa.invalid/**',async route=>{
      requests.push(route.request().url());await route.abort();
    });
    await row(p,path).click();
    const child=inside(p);
    await expect(child.locator('output')).toHaveText('처음');
    await expect(child.locator('body')).toHaveAttribute('data-blocked','yes');
    await expect(pane(p).locator('.vh,.tb')).toHaveCount(0);
    await fills(p);
    await mkdir(screens,{recursive:true});
    await p.screenshot({path:join(screens,'html-'+theme+'.png'),scale:'css'});
    await p.setViewportSize({width:3840,height:2160});
    await fills(p);
    await p.setViewportSize({width:1440,height:900});
    await fills(p);
    await child.locator('button').click();
    await expect(child.locator('output')).toHaveText('완료');
    const fullscreen=()=>p.evaluate(()=>document.fullscreenElement?.classList.contains('mi-html')??false);
    await p.keyboard.press('F11');
    await expect.poll(fullscreen).toBe(true);
    await p.keyboard.press('Escape');
    await expect.poll(fullscreen).toBe(false);
    await expect.poll(()=>p.evaluate(()=>document.activeElement?.tagName)).toBe('IFRAME');
    await closeTab(p);
    expect(await readFile(file)).toEqual(initial);
    await row(p,path).click();
    await expect(child.locator('output')).toHaveText('완료');
    await row(p,path).click({button:'right'});
    await p.getByRole('menuitem',{name:'수정',exact:true}).click();
    const source=pane(p).getByLabel('HTML 원문');
    await expect(source).toHaveValue(body.replaceAll('\r\n','\n'));
    await source.fill((body+'<p>수정됨</p>\r\n').replaceAll('\r\n','\n'));
    await source.press('Control+s');
    await expect.poll(()=>readFile(file,'utf8')).toBe(prefix+body+'<p>수정됨</p>\r\n');
    await pane(p).getByRole('button',{name:'완료',exact:true}).click();
    await expect(child.locator('p')).toHaveText('수정됨');
    await p.locator('.mod-root .workspace-tab-header.is-active:visible').last().click({button:'right'});
    const tabMenu=p.locator('.menu:visible .menu-item-title');
    await expect(tabMenu.filter({hasText:/^수정$/})).toBeVisible();
    await tabMenu.filter({hasText:/^새로고침$/}).click();
    await expect(child.locator('output')).toHaveText('완료');
    await closeTab(p);
    expect(requests).toEqual([]);
    await restartBoards(p,vault,info,async reopened=>{
      await row(reopened,path).click();
      await expect(inside(reopened).locator('output')).toHaveText('완료');
      await expect(inside(reopened).locator('p')).toHaveText('수정됨');
    });
  },{theme,seed:async vault=>{
    const config=join(vault,'.obsidian/app.json');
    const settings=JSON.parse(await readFile(config,'utf8'));
    await writeFile(config,JSON.stringify({...settings,nativeMenus:false}));
    await writeFile(join(vault,path),initial);
  }});
});
