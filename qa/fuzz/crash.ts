import type { Page } from '../../plugin/node_modules/@playwright/test/index.js';
import { type Driver,until } from './driver';
import { note,read } from './fixtures';
import { checkpoint,intact,saved,type Check } from './recovery';
import type { Operation } from './operations';

export type Restart={
  arm:()=>Promise<()=>Promise<void>>;
  restart:(offline?:()=>Promise<void>)=>Promise<Page>;
};
export async function killDuringSave(driver:Driver,a:Operation,marker:string,host:Restart,
  reconnect:(page:Page)=>Promise<void>):Promise<Check> {
  const path=note('kill'), {p,vault}=driver;
  await driver.dismiss();
  await driver.openNote('kill');
  const row=driver.target('plain','last');
  await row.click();
  await p.keyboard.press('Control+End');
  // A previously accepted edit remains due even if the new input is killed immediately.
  const previous=marker+'A';
  await p.keyboard.insertText(previous);
  const firstAt=Date.now();
  if(!(await row.innerText()).endsWith(previous)) return {routed:false,silent:true};
  const firstSaved=await until(()=>!!read(vault,path)?.endsWith(previous));
  const kill=await host.arm();
  const before=checkpoint(vault,path);
  if(!before[path] || firstSaved && !before[path].endsWith(await row.innerText())) throw Error('Crash fixture has stale text');
  // insertText emits one input. No intermediate prefix of that input is a complete save.
  const text=marker+'한';
  await p.keyboard.insertText(text);
  const at=Date.now();
  const accepted=(await row.innerText()).endsWith(text);
  if(!accepted) return {routed:false,silent:true};
  const remaining=at+a.size-Date.now();
  if(remaining>0) await new Promise(r=>setTimeout(r,remaining));
  const killed=Date.now();
  await kill();
  const immediately=checkpoint(vault,path);
  const next=await host.restart();
  await reconnect(next);
  const after=checkpoint(vault,path);
  const versions=[before[path]+(firstSaved?'':previous)+text];
  const evidence=await saved(next,vault,[{path,text:previous,at:firstAt,deadline:400},{path,text,at,deadline:400}],killed);
  return {...evidence,intact:[immediately,after].every(s=>intact(before,s,path,versions)),
    allowed:[path],detail:{firstAt,at,killed,requested:a.size,before,immediately,after,current:read(vault,path)}};
}
