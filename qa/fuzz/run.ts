import { existsSync, mkdirSync, readdirSync, statSync, watch, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { BrowserContext, ConsoleMessage, Page } from '../../plugin/node_modules/@playwright/test/index.js';
import { fixtures, read, restore, source, trash, type Files } from './fixtures';
import { generate, type Screen, type Operation } from './operations';
import { contentChanged, matches, matchesSource, observe, range, routedInput, shownSource, warned } from './observe';
import { armLate, consumeLate, draftBodies, evidenceFailures, failureGroup, minimize, violations, type Observation, type Rule } from './model';
import { visits } from './visits';
import { scenario } from './scenario';
import { killDuringSave,type Restart } from './crash';
import { backupRoots, copyOf, type Check } from './recovery';
import { Driver, moved, until, type Probe } from './driver';

export type Options = {
  page: Page; context: BrowserContext; vault: string; seed: number; steps: number;
  host?:Restart;
  screens?: Screen[]; log: (line:string)=>void; output?: string; trace?: Operation[]; defer?: boolean;
};
export type Failure = { seed:number; step:number; rule:Rule; group:string; path:string; shortest:Operation[]; replays:number };
export type Result = { seed:number; steps:number; ms:number; failures:Failure[] };

function backups(vault:string,start:number,paths:string[]) {
  const files:string[]=[];
  for (const dir of backupRoots) {
    const root=join(vault,dir);
    if (existsSync(root)) for (const f of readdirSync(root,{recursive:true,encoding:'utf8'})) {
      if (!paths.some(path=>copyOf(f,path))) continue;
      const info=statSync(join(root,f),{throwIfNoEntry:false});
      if (info?.isFile() && info.birthtimeMs>=start) files.push(read(root,f)??'');
    }
  }
  return files;
}
const drafts=(p:Page)=>p.evaluate(()=>Object.entries(localStorage)
  .filter(([key])=>/draft|recover/i.test(key)).map(([,value])=>value));

export async function runFuzz(options: Options): Promise<Result> {
  let p=options.page;
  const {context,vault,seed,steps,screens,log}=options;
  const start=Date.now();
  await p.setViewportSize({width:1440,height:900});
  const date=await p.evaluate(()=>new Date().toLocaleDateString('sv-SE'));
  const base=fixtures(date), journal=Object.keys(base)[0];
  const original=read(vault,journal);
  let cdp=await context.newCDPSession(p);
  let driver=new Driver(p,cdp,vault,base,date);
  const out=options.output??resolve('test-results','fuzz');
  mkdirSync(out,{recursive:true});
  const errors:string[]=[];
  const consoleError=(msg:ConsoleMessage)=>{if(msg.type()==='error'&&!/illegal access/i.test(msg.text())) errors.push(msg.text());};
  const pageError=(e:Error)=>{if(!/illegal access/i.test(e.message)) errors.push(e.message);};
  p.on('console',consoleError);p.on('pageerror',pageError);
  async function reconnect(next:Page) {
    p.off('console',consoleError);p.off('pageerror',pageError);
    p=next;
    p.on('console',consoleError);p.on('pageerror',pageError);
    cdp=await p.context().newCDPSession(p);
    driver=new Driver(p,cdp,vault,base,date);
    options.page=p;options.context=p.context();
  }
  const trace=options.trace??generate(seed,steps,screens);
  const nonce=Date.now().toString(36);
  const failures:Failure[]=[];
  const touched=new Set([...Object.keys(base),...moved]);
  const contents:Files={};
  const watcher=watch(join(vault,'MI'),{recursive:true},(_,file)=>{
    if (file && /\.(md|tsv)$/.test(file) && !/^(보관|\.mi)[\\/]/.test(file))
      touched.add('MI/'+file.replaceAll('\\','/'));
  });
  function snapshot() {
    for(const file of touched) {
      const value=read(vault,file);
      if(value!==undefined) contents[file]=value;
      else delete contents[file];
    }
    touched.clear();
    return {...contents};
  }
  async function reset() {
    await driver.dismiss();
    if (!await p.locator('.mi-issues:visible').count()) await driver.nav('issues');
    await p.locator('.mi-issues:visible').first().waitFor();
    const archived=await p.evaluate(paths=>{
      const app=(window as any).app;
      const archive:Record<string,unknown>={};
      for(const key of ['mi-planner.pending-drafts','mi-planner.field-drafts']) {
        const entries=Object.entries<{path:string}>(app.loadLocalStorage(key)??{});
        const kept=entries.filter(([,d])=>!paths.includes(d.path));
        if(kept.length===entries.length) continue;
        archive[key]=Object.fromEntries(entries.filter(([,d])=>paths.includes(d.path)));
        app.saveLocalStorage(key,kept.length ? Object.fromEntries(kept) : null);
      }
      return archive;
    },[...Object.keys(base),...moved]);
    if(Object.keys(archived).length) writeFileSync(join(out,seed+'-'+Date.now()+'-drafts.json'),JSON.stringify(archived));
    for(const file of moved) trash(vault,file);
    restore(vault,base);
    for (const path of Object.keys(base)) driver.fresh.add(path);
    // A recovered draft can reopen both panes long after the split was closed.
    // Archive only this synthetic set before starting a new independent history.
    const draftPath='MI/.mi/drafts.json';
    const raw=read(vault,draftPath);
    if (raw) {
      const records=JSON.parse(raw) as Record<string,{path:string}>;
      const retained=Object.entries(records).filter(([,d])=>!Object.hasOwn(base,d.path) && !moved.includes(d.path));
      if (retained.length!==Object.keys(records).length) {
        trash(vault,draftPath);
        restore(vault,{[draftPath]:JSON.stringify(Object.fromEntries(retained))});
      }
    }
    await driver.reload(true);
    errors.length=0;
  }
  let attempt=0;
  async function execute(sequence:Operation[], replay?:string) {
    await reset();
    for (const file of [...Object.keys(base),...moved]) touched.add(file);
    let previous=snapshot(), view=await observe(p);
    const pending=new Map<string,{value:string;at:number}>();
    const late:Files={};
    let edited:string|undefined;
    for (const [i,a] of sequence.entries()) {
      const step=i+1, file=source(a.screen,journal);
      const started=Date.now();
      let check:Check|undefined;
      try {
        const before=previous, prior=view;
        const entering=driver.screen!==a.screen;

        const marker='F'+seed+'Q'+(trace.indexOf(a)+1);
        const special=a.screen in visits && (visits[a.screen as keyof typeof visits] as readonly string[]).includes(a.op);
        if(special) {
          const id=marker+'X'+nonce+'Z'+(++attempt)+'Z';
          if(a.screen==='crash') {
            if(!options.host) throw Error('Kill requires an isolated lab host');
            check=await killDuringSave(driver,a,id,options.host,reconnect);
          } else check=await scenario(driver,a,id);
          driver.screen=undefined;
        }
        const typed=['letter','korean','compose','paste','burst'].includes(a.op);
        if(typed && entering) await driver.open(a.screen);
        const owner=typed && entering ? await observe(p) : prior;
        const probe:Probe=special?{checkpoint:a.op}:await driver.perform(a,marker);
        if (a.wait) await new Promise(r=>setTimeout(r,a.wait));
        view=await observe(p);
        const path=probe.file??file;
        const aliases=a.op==='rename'?[moved[0]]:a.op==='move'?[moved[1]]:[];
        const allowed=special?[...check?.allowed??[]]:[path,...aliases,...(a.screen==='plan'?[path.replace('.steps.tsv','.md')]:[])];
        const changed=contentChanged(prior,view);
        const editable=path && a.op!=='open' && (!view.day || view.day===date) && (view.lines.length||view.values.length||view.plan.length||view.issue!==undefined);
        if (editable && (changed || view.saving || /Control\+(?:Shift\+)?[zy]/.test(a.keys)) && !probe.checkpoint && !probe.refused) {
          pending.set(path,{value:view.lines.join('\n'),at:Date.now()});
        }
        const boundary=!sequence[i+1] || sequence[i+1].screen in visits || sequence[i+1].op==='open' || sequence[i+1].screen!==a.screen;
        let same=true,settled=false;
        const item=pending.get(path);
        if (item && !probe.checkpoint) {
          const saved=()=>{
            const disk=read(vault,path);
            return matchesSource(view,path,disk) && matches(view,disk,a);
          };
          if (saved() && !view.saving && !boundary) pending.delete(path);
          else if (boundary || Date.now()-item.at>=4000 || a.op==='convert') {
            settled=true;
            // Undo and the keys queued behind it can finish while a write is in flight.
            await until(async()=>{
              view=await observe(p);
              return !view.saving && saved();
            },Math.max(0,4000-(Date.now()-item.at)));
            view=await observe(p);same=saved();
            pending.delete(path);
          }
        }
        if (probe.checkpoint) pending.delete(path);
        if (probe.accepted && probe.checkpoint) {
          same=await until(async()=>{
            if ([path,...aliases].some(f=>read(vault,f)?.includes(probe.accepted!))) return true;
            view=await observe(p);
            return warned(view,path) && [...await drafts(p),read(vault,'MI/.mi/drafts.json')??'',read(vault,'MI/.mi/recovery.json')??'']
              .some(raw=>draftBodies(raw,path,aliases).some(body=>body.includes(probe.accepted!)));
          });
          view=await observe(p);
          settled=true;
          same=[path,...aliases].some(f=>read(vault,f)?.includes(probe.accepted!));
        }
        const last=probe.departed??shownSource(prior);
        for(const name of allowed) delete late[name];
        if(last && last.path!==view.source?.path) {
          armLate(late,last,probe.departed?.path??edited,before);
          edited=undefined;
        }
        if(!special && a.op!=='open' && !probe.checkpoint && view.source?.path===path &&
           owner.source?.path===path && shownSource(owner)?.text!==shownSource(view)?.text) edited=path;
        for (const file of [...allowed,...Object.keys(late)]) if (file) touched.add(file);
        const after=snapshot();
        const recovery=(!same||probe.accepted)?[...await drafts(p),read(vault,'MI/.mi/drafts.json')??'',read(vault,'MI/.mi/recovery.json')??'']:[];
        const wanted=probe.checkpoint ? probe.accepted : item?.value;
        // A cell checkpoint holds the edited field, not a serialized note or a whole table.
        const cellDraft=a.screen==='plan' && !probe.checkpoint && !same && await p.evaluate(({path,disk})=>{
          type Field = {path:string; id:string; field:string; text:string};
          const app=(window as Window & {app?:{loadLocalStorage(key:string):Record<string,Field>}}).app;
          const drafts=Object.values(app?.loadLocalStorage('mi-planner.field-drafts') ?? {});
          const cells=[...document.querySelectorAll<HTMLElement>('.mi-plan .grr[data-step] .c-ppid')].filter(el=>el.offsetWidth);
          const rows=disk?.split('\n').slice(1).map(line=>line.split('\t'));
          return !!cells.length && cells.every(cell=>{
            const id=cell.closest<HTMLElement>('[data-step]')?.dataset.step;
            const text=cell.querySelector('input')?.value ?? cell.innerText;
            return !!id && (rows?.find(row=>row[0]===id)?.[7]===text ||
              drafts.some(d=>d.path===path && d.id===id && d.field==='ppid' && d.text===text));
          });
        },{path,disk:read(vault,path)});
        const savedDraft=cellDraft || !!wanted && recovery.some(raw=>draftBodies(raw,path,aliases).some(body=>
          probe.checkpoint && probe.accepted ? body.includes(probe.accepted) :
            matchesSource(view,path,body) && matches(view,body,a)));
        const warning=warned(view,path);
        const state:Observation={
          before,after,allowed,late:{...late},lines:prior.lines,rendered:view.lines,selection:entering?undefined:range(prior,view,a),
          edgeBefore:prior.edge,edgeAfter:view.edge,
          expected:probe.expected,settled,same,warning,
          draft:savedDraft,
          errors:errors.splice(0),refused:probe.refused,focus:view.focus,
          routed:!typed || routedInput(owner,view,before[path]),
          accepted:probe.accepted,checkpoint:probe.checkpoint,recovery:[...recovery.flatMap(raw=>draftBodies(raw,path,aliases)),...(probe.accepted&&probe.checkpoint&&!same?backups(vault,started,[path,...aliases]):[])],
        };
        const rules=[...new Set([...violations(state),...evidenceFailures(check??{})])];
        consumeLate(late,state);

        if (probe.external && !after[path]?.includes(probe.external)) rules.push('R2');
        for (const rule of rules) {
          const signature=[rule,a.screen,a.op,a.keys].join('/');
          if (replay) { if (replay===signature) return true; continue; }
          if (failures.some(f=>f.rule===rule && sequence[f.step-1].screen===a.screen && sequence[f.step-1].op===a.op)) continue;
          const directory=join(out,seed+'-'+step+'-'+rule);
          mkdirSync(directory,{recursive:true});
          const path=join(directory,'failure');
          await p.screenshot({path:path+'.png'});
          const shortest=sequence.slice(0,step);
          writeFileSync(path+'.json',JSON.stringify({seed,step,rule,state,check,prior,view,shortest},null,2));
          failures.push({seed,step,rule,group:failureGroup(rule,a),path,shortest,replays:0});
          log('FAIL '+signature+' '+path);
        }
        if ((view.overlay && !['detail','finder'].includes(a.screen)) || (view.day && view.day!==date)) driver.screen=undefined;
        previous=after;
      } catch(error) {
        if(!replay && !p.isClosed()) await p.screenshot({path:join(out,seed+'-'+step+'-driver.png')}).catch(e=>log(String(e)));
        throw error;
      } finally {
        try {
          if(check?.cleanup) {
            if(check.offline && options.host) {
              try {await reconnect(await options.host.restart(check.offline));}
              finally {await check.offline();}
            } else await check.cleanup();
            // Folder restore while ll is offline cannot emit watcher events on the old directory handle.
            for (const file of check.allowed??[]) touched.add(file);
            previous=snapshot();
            view=await observe(p);
            if(errors.length) throw Error('Console during fixture restore: '+errors.splice(0).join('\n'));
          }
        } finally {
          if(!replay) log(JSON.stringify({step,...a,...(a.op==='kill'?{accepted:check?.accepted,intact:check?.intact}:{}),ms:Date.now()-started,elapsed:Date.now()-start}));
        }
      }
    }
    return false;
  }

  try {
    await execute(trace);
    for (const failure of options.defer?[]:failures) {
      const a=trace[failure.step-1], signature=[failure.rule,a.screen,a.op,a.keys].join('/');
      failure.shortest=await minimize(failure.shortest,async candidate=>{
        failure.replays++;
        try {return await execute(candidate,signature);}
        catch(e) {log('Rejected replay '+String(e).slice(0,180));return false;}
      });
      writeFileSync(failure.path+'-min.json',JSON.stringify(failure,null,2));
    }
    return {seed,steps:trace.length,ms:Date.now()-start,failures};
  } finally {
    watcher.close();
    p.off('console',consoleError);p.off('pageerror',pageError);
    if(!p.isClosed()) {
      await cdp.detach();
      await driver.dismiss();
      await driver.nav('issues');
    }
    for(const file of moved) trash(vault,file);
    restore(vault,base);
    if (original!==undefined) restore(vault,{[journal]:original}); else trash(vault,journal);
  }
}
