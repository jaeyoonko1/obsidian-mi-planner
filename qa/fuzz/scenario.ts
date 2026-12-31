import { type Driver,until } from './driver';
import { note,task,read,restore,trash,folder } from './fixtures';
import type { Operation } from './operations';
import { editors } from './panes';
import { outside } from './outside';
import { choose,colourOf } from './icon';
import { type Check } from './recovery';
import { EVAL_PATH, evaluationApi,parseEvaluations } from '../../plugin/src/core/eval/evalData';

async function tree(d:Driver,a:Operation):Promise<Check> {
  const {p,vault}=d, nested=folder+'/F84-nested';
  const path=a.op==='move'?nested+'/F84-inner.md':note('treeProbe');
  await d.openNote('treeProbe');
  if(a.op==='move') {
    const dir=p.locator('[data-type=mi-nav]:visible [data-node="'+nested+'"]');
    if(await dir.getAttribute('aria-expanded')==='false') await dir.locator('.tw').click();
  }
  const before=read(vault,path)!;
  const row=p.locator('[data-type=mi-nav]:visible [data-node="'+path+'"]');
  const menu=(name:string)=>p.getByRole('menuitem',{name,exact:true});
  const dest=a.op==='move'?note('inner'):folder+'/F84-newTree.md';
  await row.click({button:'right'});
  if(a.op==='rename') {
    await menu('이름 바꾸기').click();
    await p.locator('.mi-page-rename:visible').fill('F84-newTree');
    await p.keyboard.press('Enter');
  } else if(a.op==='trash') {
    await menu('휴지통으로 옮기기').click();
    await p.locator('dialog[open] [type=submit]').click();
  } else {
    await menu('이동').click();
    await menu('한 단계 바깥으로').click();
  }
  const changed=await until(()=>read(vault,path)===undefined && (a.op==='trash'||read(vault,dest)!==undefined));
  const during=read(vault,dest);
  if(changed) {
    const undo=p.locator('.mi-undo-toast:visible button,.toast.show button').last();
    await row.waitFor({state:'hidden'});
    if(await until(()=>undo.isVisible())) await undo.click();
    else await p.keyboard.press('Control+z');
  }
  const restored=changed && await until(()=>read(vault,path)===before && read(vault,dest)===undefined);
  return {allowed:[path,dest],restored,detail:{before,changed,during,after:read(vault,path)},
    cleanup:async()=>{if(!restored) {trash(vault,dest);restore(vault,{[path]:before});}}};
}

async function evaluation(d:Driver,a:Operation,text:string):Promise<Check> {
  const {p,vault}=d;
  const prior=read(vault,EVAL_PATH);
  const db=parseEvaluations(null);
  evaluationApi(db,()=>{}).createEvaluation({name:'F84 board',request_id:'synthetic',template_id:1,excluded:[],
    equipment:[{name:'A',vendor:null},{name:'B',vendor:null}],lots:[{lot_no:'F84',wafers:['01','02']}]});
  const cleanup=async()=>{if(prior===undefined) trash(vault,EVAL_PATH);else restore(vault,{[EVAL_PATH]:prior});};
  try {
    await d.nav('issues');
    restore(vault,{[EVAL_PATH]:JSON.stringify(db)});
    // Store.read uses Obsidian's file index, which may not yet know a newly created fixture.
    await p.waitForFunction(path=>!!(window as any).app.vault.getFileByPath(path),EVAL_PATH);
    await d.nav('evaluation');
    const board=p.locator('.mi-eval-page:visible');
    const cell=board.locator('td[data-id="1"]');
    if(!await cell.isVisible()) {
      const row=board.locator('.eval-row').filter({hasText:'F84 board'}).first();
      await row.or(cell).first().waitFor();
      if(await row.isVisible()) await row.locator('button').first().click();
    }
    await cell.click();
    if(a.op==='range') {
      await cell.press('Shift+ArrowRight');
      return {allowed:[EVAL_PATH],routed:await board.locator('td.sel').count()===2,cleanup};
    }
    const field=board.locator('.eb-panel textarea');
    await field.fill(text);
    await field.press('Control+Enter');
    const converged=await until(()=>!!read(vault,EVAL_PATH)?.includes(text));
    return {converged,allowed:[EVAL_PATH],detail:read(vault,EVAL_PATH),cleanup};
  } catch(error) {await cleanup();throw error;}
}

export async function scenario(d:Driver,a:Operation,marker:string):Promise<Check> {
  const {p,vault}=d;
  if(['panes','popout','linked'].includes(a.screen)) return editors(d,a,marker);
  await d.dismiss();
  if(a.screen.startsWith('outside')) return outside(d,a,marker);
  if(a.screen==='noteTree') return tree(d,a);
  if(a.screen==='evaluation') return evaluation(d,a,marker);
  if(a.screen==='tasks') {
    await d.nav('tasks');
    const list=p.locator('#tl2:visible');
    const open=p.locator('#fseg:visible [data-f=open]');
    if(await open.getAttribute('aria-pressed')!=='true') await open.press('Enter');
    await p.locator('#fseg:visible [data-f=open][aria-pressed=true]').waitFor();
    const search=p.locator('#tq:visible');
    await search.fill('T-9842');
    await list.locator('[data-iss=T-9842]').waitFor();
    if(a.op==='filter') {
      await p.locator('#fseg:visible [data-f=done]').press('Enter');
      return {routed:await until(async()=>!await list.locator('[data-iss=T-9842]').count())};
    }
    const before=read(vault,task);
    await list.press('ArrowDown');
    await list.locator('.sel[data-iss=T-9842]').waitFor();
    await list.press('x');
    const changed=await until(()=>/status: "?done/.test(read(vault,task)??''));
    if(changed) await p.keyboard.press('Control+z');
    return {allowed:[task],restored:changed && await until(()=>read(vault,task)===before),detail:{before,changed}};
  }
  await d.openNote('plain');
  if(a.screen==='icon') {
    const before=colourOf(vault);
    const colour=a.keys===before?'pink':a.keys;
    await (await choose(d,colour)).click();
    const changed=await until(()=>colourOf(vault)===colour);
    if(changed && a.op==='undo') {
      await p.locator('[data-node="'+note('plain')+'"]:visible').press('Control+z');
      return {restored:await until(()=>colourOf(vault)===before),detail:{before,colour,after:colourOf(vault)}};
    }
    return {converged:changed,detail:{before,colour,after:colourOf(vault)}};
  }
  if(a.screen!=='recent') throw Error('Unknown scenario '+a.screen);
  // The note DOM can mount before Obsidian publishes the file-open event used by Recents.
  const opened=(name:string)=>p.waitForFunction(path=>(window as any).app.workspace.getActiveFile()?.path===path,note(name));
  await opened('plain');
  await d.openNote('race');
  await opened('race');
  await p.keyboard.press('Control+k');
  const palette=p.locator('.mi-palette:visible');
  if(a.op==='count') {
    const count=palette.getByRole('group',{name:'최근 노트 개수'}).getByRole('button',{name:a.target==='last'?'20':'10',exact:true});
    await count.press('Enter');
    return {routed:await count.getAttribute('aria-pressed')==='true'};
  }
  const recent=palette.locator('[data-recent] .tt');
  await recent.first().waitFor();
  await until(async()=>recent.allTextContents().then(items=>items.includes('F84-plain')&&!items.includes('F84-race')));
  const titles=await recent.allTextContents();
  if(!titles.includes('F84-plain')||titles.includes('F84-race')) return {routed:false,detail:titles};
  const option=palette.locator('[data-recent]').filter({has:p.getByText('F84-plain',{exact:true})}).first();
  // A palette can still be animating or rebuilding. Hit-test the current button before the real click.
  const hit=()=>option.evaluate(el=>{
    el.scrollIntoView({block:'nearest'});
    const rect=el.getBoundingClientRect(), x=rect.x+rect.width/2, y=rect.y+rect.height/2;
    return el.contains(document.elementFromPoint(x,y)) ? {x,y} : undefined;
  });
  let point=await hit();
  if(!point) await until(async()=>!!(point=await hit()));
  if(!point) throw Error('Recent note is obscured');
  await p.mouse.click(point.x,point.y);
  return {routed:await until(async()=>await p.locator('.mi-note:visible [data-note-title]').first().inputValue()==='F84-plain')};
}
