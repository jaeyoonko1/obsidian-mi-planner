import type { Locator,Page } from '../../plugin/node_modules/@playwright/test/index.js';
import { type Driver,until } from './driver';
import { issue,note,read } from './fixtures';
import type { Operation } from './operations';
import { draftPath,recoveryPath,saved,type Check,type Entry } from './recovery';
import { paneMatches } from './model';

async function insert(row:Locator,text:string,path:string) {
  const k=row.page().keyboard;
  await row.click();
  await k.press('End');
  await k.insertText(text);
  const at=Date.now();
  const value=await row.evaluate(e=>e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement?e.value:e.textContent);
  return value?.includes(text)?{path,text,at}:undefined;
}

export async function editors(d:Driver,a:Operation,marker:string):Promise<Check> {
  const {p,vault}=d, linked=a.screen==='linked', path=note(linked?'plain':'split');
  await d.open(linked?'plain':'split');
  const header=read(vault,path)?.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)?.[0]??'';
  let popup:Page|undefined;
  const entries:Entry[]=[];
  const errors:string[]=[];
  try {
    if(a.screen==='popout') {
      const opened=p.context().waitForEvent('page',{timeout:8000});
      await d.target('split','last').click();
      await p.evaluate(()=>(window as any).app.commands.executeCommandById('workspace:move-to-new-window'));
      popup=await opened;
      popup.setDefaultTimeout(8000);
      popup.on('pageerror',err=>errors.push(err.message));
      popup.on('console',msg=>{if(msg.type()==='error'&&!/illegal access/i.test(msg.text())) errors.push(msg.text());});
      await popup.locator('.mi-note:visible .le-t').first().waitFor();
    }
    const roots='.mod-root .mi-note:visible';
    const left=p.locator(roots).first(),right=(popup??p).locator(roots).last();
    const first=left.locator('.le-t').first();
    const second=linked?d.target('detail'):right.locator('.le-t').last();
    if(!linked && (!popup && await p.locator(roots).count()!==2 ||
      await left.locator('[data-note-title]').inputValue()!==await right.locator('[data-note-title]').inputValue()))
      throw Error('Same note did not open in both panes');
    const add=async(row:Locator,suffix:string,file:string)=>{
      const entry=await insert(row,marker+suffix,file);
      if(entry) entries.push(entry);
      if(entry && a.op==='turns') await until(()=>!!read(vault,file)?.includes(entry.text));
    };
    if(linked) {
      await add(first,'A',path);
      await left.locator('[data-note-action=detail]').click();
      await add(second,'B',issue);
      await p.keyboard.press('Tab');
    } else {
      // Same-window keys share one focus. Back-to-back inputs overlap saves.
      if(popup && a.op==='together') await Promise.all([add(first,'A',path),add(second,'B',path)]);
      else {
        const reverse=a.target==='last';
        await add(reverse?second:first,'A',path);
        await add(reverse?first:second,'B',path);
      }
    }
    if(errors.length) return {silent:true,detail:errors,allowed:[path,issue]};
    if(entries.length!==2) return {routed:false,allowed:[path,issue],detail:entries};
    const evidence=await saved(p,vault,entries,undefined,popup);
    if(!linked && evidence.converged) {
      const both=async()=> {
        for(const root of [left,right]) {
          // Each plain split fixture needs its own complete text, even when both panes report a conflict.
          const pane=await root.evaluate(el=>({
            body:Array.from(el.querySelectorAll('.le-l .le-t'),row=>row.textContent).join('\n'),
            conflict:[...el.querySelectorAll('.le-conflict,.mi-save-state')].some(e=>e.getClientRects().length && /저장 안 됨|충돌|다른 곳/.test(e.textContent??'')),
            drafts:Object.entries(localStorage).filter(([key])=>/draft|recover/i.test(key)).map(([,value])=>value),
          }));
          const raw=[...pane.drafts,read(vault,draftPath)??'',read(vault,recoveryPath)??''];
          if(!paneMatches(path,header+pane.body,read(vault,path),pane.conflict,raw)) return false;
        }
        return true;
      };
      evidence.converged=await until(both,Math.max(0,entries[1].at+4000-Date.now()));
    }
    return {...evidence,allowed:linked?[path,issue]:[path],silent:evidence.silent||errors.length>0,
      detail:{errors,status:evidence.detail,left:await left.innerText(),right:linked?await second.inputValue():await right.innerText()}};
  } finally {
    if(popup && !popup.isClosed()) {
      const closed=popup.waitForEvent('close',{timeout:8000});
      await popup.evaluate(()=>window.close());
      await closed;
    }
    d.screen=undefined;
  }
}
