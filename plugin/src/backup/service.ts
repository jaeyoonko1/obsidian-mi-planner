import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { FileSystemAdapter, MarkdownView, Plugin } from 'obsidian';
import type { NativeHost } from '../host';
import { flushLocalSoon } from '../data/localFlush';
import { saveOpenNotes } from '../data/folderNotes';
import { editorsFor } from '../editor/findDocuments';
import { copies,trashCopies } from './settingsModel';
import { code,disk } from './io';
import { Engine, SafetyStop } from './engine';
import { connect } from './location';
import { defaults,due,Stopped,Scheduler,shiftMonths,type Preferences } from './schedule';
import type { Summary } from './lists';

const storage='mi-planner-vault-backup-v1';
export const problem=(error:unknown)=>code(error)==='ENOSPC'?'드라이브에 자리가 없어요. 공간을 비우고 다시 시도하세요.':
  ['ENOENT','ENODEV','EIO','ENOTDIR'].includes(code(error))?'백업 폴더가 연결되지 않았어요. 드라이브를 확인하세요.':
  error instanceof Error && /[가-힣]/.test(error.message)?error.message:'백업을 마치지 못했어요. 폴더와 권한을 확인하세요.';

export class BackupService {
  readonly vault:string;
  readonly scheduler:Scheduler;
  prefs:Preferences;
  rows:Summary[]=[];
  error='';
  missing?:string[];
  progress=[0,0];
  changed?:()=>void;
  restore?:(id?:string)=>void;
  cleanupDue=0;
  private cleaning=false;
  private closed=false;
  private nextAttempt=0;
  private approved?:string[];
  private task?:Promise<void>;
  private dot:HTMLElement;

  constructor(readonly plugin:Plugin,readonly host:NativeHost) {
    const {app}=plugin;
    this.vault=(app.vault.adapter as FileSystemAdapter).getBasePath();
    this.prefs={...defaults(randomUUID(),join(homedir(),'Documents','MI-Planner 백업')),...app.loadLocalStorage(storage)};
    this.dot=plugin.addStatusBarItem();
    this.dot.textContent='●';
    this.dot.setAttribute('aria-label','백업이 두 주기 넘게 밀렸어요. 설정에서 확인하세요.');
    this.scheduler=new Scheduler(()=>this.prefs,Date.now,work=>this.exclusive(work),()=>this.flush(),step=>this.run(step));
    // Plugin.registerDomEvent would keep every closed pop-out window until the plugin unloads.
    const windows=new Map<Document,AbortController>();
    const bind=(doc:Document)=>{
      const abort=new AbortController();
      windows.set(doc,abort);
      for(const event of ['pointerdown','keydown','input','wheel','pointermove'])
        doc.addEventListener(event,()=>this.scheduler.input(),{capture:true,passive:true,signal:abort.signal});
    };
    const release=(doc:Document)=>{
      windows.get(doc)?.abort();
      windows.delete(doc);
    };
    bind(app.workspace.containerEl.ownerDocument);
    plugin.register(()=>{for(const abort of windows.values()) abort.abort()});
    plugin.registerEvent(app.workspace.on('window-close',(_,win)=>release(win.document)));
    plugin.registerEvent(app.workspace.on('window-open',(_,win)=>bind(win.document)));
    const close=()=>{this.closed=true;this.scheduler.stop()};
    plugin.register(close);
    plugin.registerEvent(app.workspace.on('quit',tasks=>{close();tasks.add(async()=>{await this.task})}));
    plugin.registerInterval(window.setInterval(()=>this.poll(),15000));
    this.poll();
  }

  private poll() {
    const p=this.prefs;
    if(p.archive && !this.closed && !this.cleaning && !this.scheduler.running && this.scheduler.idle() && Date.now()>=this.cleanupDue)
      void this.cleanup(p.archive);
    this.dot.hidden=!p.enabled || !due(p.period,p.checked||p.started,Date.now(),2);
    if(!this.closed && this.host.ready && !this.missing && !this.scheduler.running && Date.now()>=this.nextAttempt &&
      p.enabled && this.scheduler.idle() && due(p.period,p.checked,Date.now())) void this.start(false);
  }
  private async cleanup(months:number) {
    this.cleaning=true;
    this.cleanupDue=Date.now()+86400000;
    const step=async()=>{
      if(this.closed || this.prefs.archive!==months || !this.scheduler.idle() || this.scheduler.running) throw new Stopped();
    };
    try {
      const {old}=await copies(this.vault,months,step);
      await trashCopies(this.vault,old,step,p=>this.plugin.app.vault.adapter.trashLocal(p));
    } catch(error) {
      if(error instanceof Stopped) this.cleanupDue=0;
      else {this.error='이전 글을 정리하지 못했어요. 폴더 권한을 확인하세요.';this.changed?.()}
    } finally {this.cleaning=false}
  }
  save(change:Partial<Preferences>) {
    this.prefs={...this.prefs,...change};
    this.plugin.app.saveLocalStorage(storage,this.prefs);
    flushLocalSoon();
    this.changed?.();
  }
  async exclusive(work:()=>Promise<void>) {
    await navigator.locks.request('mi-vault-backup:'+this.vault.toLowerCase(),{ifAvailable:true},async lock=>{
      if(!lock) throw Error('다른 창에서 백업 중이에요. 끝난 뒤 다시 시도하세요.');
      await work();
    });
  }
  private async flush() {
    if(!this.host.ready) throw Error('볼트가 준비된 뒤 다시 시도하세요.');
    const {data,office}=this.host.context;
    await saveOpenNotes(data,'MI');
    for(const editor of editorsFor(data)) if(!await editor.flush()) throw Error('편집 중인 글을 저장한 뒤 다시 시도하세요. '+editor.path);
    for(const leaf of this.plugin.app.workspace.getLeavesOfType('markdown')) {
      const view=leaf.view as MarkdownView;
      if(view.file && view.getViewData()!==view.data) await view.save();
    }
    for(const path of data.presentationPaths?.()??[]) await office?.flush(path);
    await data.html.flush();
    await data.drafts?.flush();
    await data.flushBackup?.();
    const dirty=[...data.drafts?.states??[]].find(entry=>entry.state!=='saved');
    if(dirty) throw Error('저장하지 않은 글이 있어요. 저장 후 다시 시도하세요. '+dirty.path);
  }
  async engine() {
    if(!this.prefs.root) throw Error('백업을 먼저 만드세요.');
    return new Engine(disk,this.vault,await connect(this.vault,this.prefs));
  }
  async refresh() {
    if(!this.prefs.root || this.scheduler.running) return;
    try {this.rows=await (await this.engine()).summaries()}
    catch(error) {this.error=problem(error)}
    this.changed?.();
  }
  async start(manual=true,confirm?:string[]) {
    if(this.closed || this.scheduler.running) return;
    this.error='';this.approved=confirm;this.progress=[0,0];
    this.task=this.scheduler.tick(manual).catch(error=>{
      this.error=problem(error);
      if(error instanceof SafetyStop) this.missing=error.missing;
      this.nextAttempt=Date.now()+300000;
    });
    this.changed?.();
    await this.task;
    this.changed?.();
  }
  private async run(step:()=>Promise<void>) {
    const prefs=this.prefs;
    const root=await connect(this.vault,prefs);
    if(!prefs.root) this.save({root});
    const engine=new Engine(disk,this.vault,root);
    let render=0;
    const result=await engine.run({step,big:prefs.big,confirm:this.approved,progress:(done,total)=>{
      if(Date.now()-render<180) return;
      render=Date.now();this.progress=[Math.floor(done/2),total/2];this.changed?.();
    }});
    this.missing=undefined;
    if(result.lost) this.error='백업했지만 이전 내용 '+result.lost+'개는 백업 폴더에서 바뀌어 없어요.';
    const {count,size,finished,bigBytes,bigCount,links,skipped}=result;
    this.save({count,size,bigCount,bigBytes,checked:finished,links:links??prefs.links,skipped});
    if(prefs.months && !skipped.length) await engine.prune(shiftMonths(finished,-prefs.months),step);
    this.rows=await engine.summaries(step);
    this.poll();
  }
}
