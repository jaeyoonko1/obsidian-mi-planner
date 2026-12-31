import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo, Locator } from '../plugin/node_modules/@playwright/test/index.js';
import { onRendererError, closeTrustSettings, copyBuiltPlugin, createStartupDiagnostics, expect, test, withIsolatedVault } from './harness';
import { repo } from '../tools/vault-fixtures.mjs';
import { ribbonCommands } from '../plugin/src/core/ribbon';

const note = 'MI/노트/MI 공정업무/설비사 평가/TSV Reveal 설비사 간 검출력 비교.md';
const issue = 'MI/이슈/T-0509.md';
const shots = join(repo,'qa/screens/040');
const nav = (p:Page)=>p.locator('[data-type=mi-nav]:visible');
const main = (p:Page)=>p.locator('.mod-root .workspace-leaf-content:visible .mi-root').first();
const ribbon=(p:Page)=>main(p).locator('.mi-ribbon:visible').first();
const tick=(p:Page)=>p.evaluate(async ()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
const tab=async(p:Page,rp:string)=>ribbon(p).locator('button[data-rp="'+rp+'"]').click();
const issued=(p:Page)=>p.locator('.mi-native-inspector:visible .insp').first();

async function openNote(p:Page){
  await nav(p).getByText('TSV Reveal 설비사 간 검출력 비교',{exact:true}).first().click();
  await expect(main(p).locator('.mi-note .le').first()).toBeVisible();
}
async function setup(vault:string,theme:string,density:string){
  await cp(join(repo,'sample-vault'),vault,{recursive:true});
  const config=join(vault,'.obsidian');
  await cp(join(repo,'theme/MI Graphite'),join(config,'themes/MI Graphite'),{recursive:true});
  await cp(join(repo,'theme/MI Aurora'),join(config,'themes/MI Aurora'),{recursive:true});
  await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:'MI Aurora',theme:theme==='light'?'moonstone':'obsidian'}));
  await copyBuiltPlugin(vault);
  await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({name:'나',density,firstRunDone:true,advancedMotion:true,start:'today'}));
  const text=(await readFile(join(vault,note),'utf8')).replace(/\r\n/g,'\n');
  await writeFile(join(vault,note),text.replace('mi_order: 0','mi_order: 0\nmi_issue: "T-0509"').replace(/!\[\[MI\/첨부\/w03-edge-compare.png.*?\n/,'')
    .replace('## 결과','<!-- row -->\n## 결과').replace('```mi-excel-table','<!-- column -->\n```mi-excel-table').replace('## 다음','<!-- row -->\n## 다음'));
  await mkdir(join(vault,'MI/.mi'),{recursive:true});
  await writeFile(join(vault,'MI/.mi/state.json'),JSON.stringify({lastSelection:{issue:'T-0509'}}));
}

export async function monitorPageErrors(p: Page, errors: string[]) {
  onRendererError(p, e=>{console.log('PageError',e.stack||e.message);errors.push(e.message);});
  p.on('console',msg=>{
    if (msg.text().startsWith('MI-QA renderer ')) console.log(msg.text());
  });
  await p.evaluate(()=>{
    window.addEventListener('error',e=>{
      const plugin=window.app?.plugins?.plugins?.['mi-planner'];
      console.log('MI-QA renderer '+JSON.stringify({
        loaded:!!plugin,mark:performance.getEntriesByName('mi-planner:onload').length,
        view:document.querySelector('.mod-root .workspace-leaf-content:has(.mi-root)')?.getAttribute('data-type'),
        source:e.filename?.split('/').at(-1),line:e.lineno,col:e.colno,message:e.message,
      }));
    });
  });
}
type StartupOptions = {
  settingsAction?: Parameters<typeof closeTrustSettings>[2];
  disablePlugin?: boolean;
  skipBringToFront?: boolean;
};

async function desktop(
  info: TestInfo,
  exercise: (p: Page, root: string) => Promise<void>,
  theme = 'dark',
  density = 'compact',
  startup?: StartupOptions,
) {
  const diagnostics = startup || process.env.MI_QA_STARTUP_DIAGNOSTICS === '1'
    ? createStartupDiagnostics()
    : undefined;
  let root='';
  if (!diagnostics) await mkdir(shots,{recursive:true});
  await withIsolatedVault('MI-Aurora',info,async vault=>{
    root=vault;
    await setup(vault,theme,density);
    if (startup?.disablePlugin) {
      await writeFile(join(vault,'.obsidian','community-plugins.json'), '[]');
    }
  },async p=>{
    const errors = diagnostics?.errors ?? [];
    if (!diagnostics) await monitorPageErrors(p,errors);
    p.setDefaultTimeout(5000);
    await p.setViewportSize({width:1440,height:900});
    await p.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'));
    diagnostics?.mark('trust:click-start', p);
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    diagnostics?.mark('trust:click-resolved', p);
    try {
      if (!startup?.disablePlugin) {
        await expect(nav(p).locator('[data-nav=today]')).toBeVisible({ timeout: 30_000 });
        diagnostics?.mark('mi:navigation-visible', p);
      }
      const settings = await closeTrustSettings(p, diagnostics, startup?.settingsAction, !startup?.skipBringToFront);
      if (startup) {
        expect(settings, 'Trust must open a separate settings window for this comparison').toBeTruthy();
        expect(settings?.isClosed()).toBe(startup.settingsAction !== 'keep-open');
      }
      if (!startup?.disablePlugin) {
        await expect(main(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le')).toBeVisible();
        diagnostics?.mark('mi:today-visible', p);
      }
      const versions = await p.evaluate(()=>[
        window.require('electron').ipcRenderer.sendSync('version'),
        window.app!.plugins.plugins['mi-planner']?.manifest.version ?? null,
        getComputedStyle(document.body).getPropertyValue('--mi-aurora').trim(),
      ]);
      diagnostics?.mark('main:versions', p, versions);
      const manifest = JSON.parse(await readFile(join(repo,'plugin/manifest.json'),'utf8'));
      expect(versions.slice(0, 2)).toEqual(['1.13.7', startup?.disablePlugin ? null : manifest.version]);
      if (!startup?.disablePlugin) expect(versions[2]).toBe('1');
      diagnostics?.mark('exercise:start', p);
      await exercise(p,root);
      diagnostics?.mark('exercise:finished', p);
      if (startup?.settingsAction === 'keep-open') expect(settings?.isClosed()).toBe(false);
      expect(errors).toEqual([]);
    } catch(e){
      if (!p.isClosed()) {
        try {
          console.log('Notices',await p.locator('.notice').allTextContents());
          await p.screenshot({path:info.outputPath('failure.png'),scale:'css'});
        } catch (diagnostic) { console.warn('Could not capture failure evidence', diagnostic); }
      }
      throw e;
    }
  }, diagnostics);
}

async function command(p:Page,id:keyof typeof ribbonCommands,value?:string){
  const bar=ribbon(p);
  const btn=bar.locator('button[data-cmd="'+id+'"]:visible').first();
  if(!await btn.isVisible()){
    if(['h1','h2','h3','body'].includes(id))await command(p,'styles');
    else if(['promote','star','urgent'].includes(id))await bar.locator('[data-more]').click();
  }
  await btn.click();
  if(value!==undefined)await bar.locator('.mi-ribbon-pop:visible [data-value="'+value+'"]').click();
  console.log('COMMAND',id);
}
async function focusText(p:Page,word='DEMO-HBM12 R12A'){
  const line=main(p).locator('.le-t').filter({hasText:word}).first();
  await line.click();
  await p.keyboard.press('End');
  return line;
}
const readNote=(root:string)=>readFile(join(root,note),'utf8');
async function changed(p:Page,root:string,before:string){
  await expect.poll(()=>readNote(root)).not.toBe(before);
  return readNote(root);
}

export { desktop,main,ribbon,openNote,command,tab,readNote,note,changed,focusText,nav,issued,tick,shots,issue,setup };

// Rendered foreground and composite backing colour, including translucent panels.
export async function audit(p:Page,view:string){
  await tick(p);
  return await p.evaluate(view=>{
    const overlay = [...document.querySelectorAll<HTMLElement>('dialog[open],.modal-content,.mi-ribbon-dialog,.pal,.mi-month-edit,.vertical-tab-content-container')]
      .reverse().find(node => !node.closest('.mi-ghost,.jr-leaving') && node.offsetWidth && node.offsetHeight);
    const root=overlay ?? document.querySelector<HTMLElement>('.mod-root .workspace-leaf.mod-active .mi-root') ??
      [...document.querySelectorAll<HTMLElement>('.mod-root .mi-root')].find(e=>e.offsetWidth)!;
    const issues=new Set<string>();
    const visible=(el:HTMLElement)=>!el.closest('.mi-ghost,.jr-leaving')&&el.offsetWidth>0&&el.offsetHeight>0&&getComputedStyle(el).visibility==='visible'&&getComputedStyle(el).opacity!=='0';
    const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})!;
    const colors=new Map<string,number[]>();
    const color=(s:string)=>{
      if(!colors.has(s)){
        ctx.clearRect(0,0,1,1);
        ctx.fillStyle=s;
        ctx.fillRect(0,0,1,1);
        const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
        colors.set(s,[r,g,b,a/255]);
      }
      return colors.get(s)!;
    };
    const mix=(a:number[],b:number[])=>b.slice(0,3).map((n,i)=>n+(a[i]-n)*(a[3]??1));
    const back=new Map<HTMLElement,number[]>();
    function bg(e:HTMLElement):number[]{
      if(back.has(e))return back.get(e)!;
      const c=color(getComputedStyle(e).backgroundColor);
      const v=c[3]===undefined?c:mix(c,e.parentElement?bg(e.parentElement):[255,255,255]);
      back.set(e,v);return v;
    }
    const luminance=(a:number[])=>a.slice(0,3).reduce((r,v,i)=>{
      const f=v/255;
      return r+[.2126,.7152,.0722][i]*(f<=.04045?f/12.92:((f+.055)/1.055)**2.4);
    },.05);
    const composite = new Set<string>();
    const ratios:Record<string,number>={};
    const select='.mi-root :is(.le-t,.meta,.hint,.sec,.gl,.lb,.ct,.vh,.sub,.name,.desc,.path,.vtitle,.mi-panel-value,.rtab,.title,.sfoot,.gl-t,.code,.t,.lbl,.stat,.sum,.subtle,.muted,.card-h,.rt,.mi-note-meta,.mi-n-head,.note-meta,.clabel,.mi-meta,.stitle,.jr-head h1,.today-title,.today-section,.today-text small,.today-when,.today-late,.today-hint,.mi-crumb,.mi-dim,.le-h,.vh h1,.vh h2)';
    for(const node of document.querySelectorAll<HTMLElement>(select)){
      if(!visible(node)||node.closest('[disabled]')||!node.textContent?.trim())continue;
      const cs=getComputedStyle(node);
      const bgColor=bg(node);
      const first=luminance(mix(color(cs.color),bgColor)),second=luminance(bgColor);
      const ratio=Math.max(first,second)/Math.min(first,second);
      const key=node.classList[0]||node.tagName;
      for (let el:HTMLElement|null=node;el;el=el.parentElement) {
        if (getComputedStyle(el).backgroundImage !== 'none') { composite.add(key); break; }
        if ((color(getComputedStyle(el).backgroundColor)[3]??1)===1) break;
      }
      ratios[key]=Math.min(ratios[key]??22,ratio);
      if(ratio<4.5) issues.add('contrast '+key+' '+ratio.toFixed(2)+' '+cs.color+' on '+bgColor.map(Math.round).join(','));
    }
    if(root.scrollWidth>root.clientWidth+1)issues.add('root overflow '+(root.scrollWidth-root.clientWidth));
    for(const bar of document.querySelectorAll<HTMLElement>('.mi-ribbon,.jr-top,.jr-tools,.vh,.toolbar,.mi-panel-row,.jr-head,.mi-board-bar,.mi-board-locations')){
      if(!visible(bar)) continue;
      const frame=bar.getBoundingClientRect();
      const buttons=[...bar.querySelectorAll<HTMLElement>('button')].filter(e=>visible(e)&&!e.closest('[popover]'));
      for(const [i,button] of buttons.entries()){
        const rect=button.getBoundingClientRect();
        const label=button.dataset.cmd||button.title||button.textContent?.trim().slice(0,12);
        if(rect.x<frame.x-1||rect.right>frame.right+1||rect.top<frame.y-1||rect.bottom>frame.bottom+1||rect.right>innerWidth+1||rect.left< -1)
          issues.add('clip '+bar.classList[0]+' '+label);
        for(const other of buttons.slice(0,i)){
          const b=other.getBoundingClientRect();
          if(Math.min(rect.right,b.right)>Math.max(rect.x,b.x)+1&&Math.min(rect.bottom,b.bottom)>Math.max(rect.y,b.y)+1)
            issues.add('overlap '+label+' '+other.dataset.cmd);
        }
      }
    }
    return {view,width:innerWidth,density:root.dataset.density,theme:document.body.classList.contains('theme-dark')?'dark':'light',ratios,reviewComposite:[...composite],issues:[...issues]};
  },view);
}
