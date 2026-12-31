import { Modal } from 'obsidian';
import { basename,dirname,isAbsolute,join } from 'node:path';
import { esc } from '../util/dom';
import { miNotice } from '../ui/notice';
import { choose } from './dialog';
import { location,overlap } from './location';
import { backups,compareText } from './history';
import { problem,type BackupService } from './service';
import { restoreFiles } from './actions';
import { differences,type Difference,type RestoreRequest } from './restore';
import { bytes,when } from './settingsModel';
import { disk,pause } from './io';
import type { Summary } from './lists';
import type { Engine } from './engine';

export function registerRestore(service:BackupService) {
  backups.set(service.host.context,service);
  service.restore=id=>new RestoreWindow(service,id).open();
  service.plugin.addCommand({id:'restore-backup',name:'백업에서 되돌리기',callback:()=>service.restore?.()}).name = 'MI: 백업에서 되돌리기';
}

class RestoreWindow extends Modal {
  private epoch=0;
  private preview=0;
  private engine!:Engine;
  private date?:Summary;
  private changes:Difference[]=[];
  private picked=new Set<Difference>();
  private filter='모두';
  private focus?:Difference;
  private busy=false;

  constructor(private service:BackupService,private id?:string) {super(service.plugin.app)}
  private el<T extends HTMLElement=HTMLElement>(selector:string){return this.contentEl.querySelector<T>(selector)!}
  private message(text:string){this.el('[role=status]').textContent=text}
  private fail=(error:unknown)=>{if(this.contentEl.isConnected)this.message(problem(error));else miNotice(problem(error))};
  onClose(){this.epoch++;this.preview++}
  onOpen(){
    this.setTitle('백업에서 되돌리기');
    this.modalEl.addClasses(['mi-root','mi-restore']);
    const root=this.contentEl;
    root.innerHTML=`<div class="mi-restore-grid">
      <div class="mi-versions-list" aria-label="백업 날짜"></div>
      <div class="mi-restore-middle"><input type="search" placeholder="이름으로 찾기" aria-label="이름으로 찾기">
      <div class="mi-setting-segment">${['모두','바뀜','지워짐'].map((n,i)=>'<button type="button" data-filter="'+n+'" aria-pressed="'+(!i)+'">'+n+'</button>').join('')}</div>
      <div class="mi-restore-list"></div></div>
      <div class="mi-diff"><div class="mi-diff-head"><b>백업</b><b>지금</b></div><div class="mi-diff-lines" tabindex="0"></div></div>
      </div><div class="mi-restore-actions"><button type="button" data-extract disabled>새 폴더로 꺼내기</button>
      <span role="status">백업을 읽는 중이에요.</span><button type="button" class="mod-cta" data-restore disabled>되돌리기</button></div>`;
    root.addEventListener('mi-backup-applied',event=>{
      this.message((event as CustomEvent).detail);
      if(this.date) void this.select(this.date,true).catch(this.fail);
    });
    root.addEventListener('input',e=>{
      if((e.target as Element).matches('input[type=search]')) this.render();
    });
    root.addEventListener('click',event=>{
      const el=(event.target as Element).closest<HTMLElement>('button,input[type=checkbox]');
      if(!el || this.busy) return;
      const d=el.dataset;
      if(d.filter) {
        this.filter=d.filter;
        root.querySelectorAll<HTMLElement>('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b===el)));
        this.render();
      } else if(d.row!==undefined) {
        const item=this.changes[Number(d.row)];
        if(el.matches('input')) {
          if((el as HTMLInputElement).checked) this.picked.add(item);
          else this.picked.delete(item);
          this.count();
        }
        void this.show(item).catch(this.fail);
      } else if(d.restore!==undefined || d.extract!==undefined) void this.submit(d.extract!==undefined).catch(this.fail);
    });
    void this.init().catch(this.fail);
  }
  private async init() {
    this.engine=await this.service.engine();
    const dates=(await this.engine.summaries()).reverse();
    if(!dates.length) throw Error('아직 백업이 없어요. 설정에서 먼저 백업하세요.');
    for(const date of dates){
      const b=this.el('.mi-versions-list').createEl('button',{text:when(date.finished),attr:{type:'button','data-date':date.id}});
      b.onclick=()=>{if(!this.busy) void this.select(date).catch(this.fail)};
    }
    if(this.contentEl.isConnected) await this.select(dates.find(d=>d.id===this.id)??dates[0]);
  }
  private async select(date:Summary,keepMessage=false) {
    const epoch=++this.epoch;
    this.preview++;this.date=date;this.focus=undefined;
    this.picked.clear();this.changes=[];this.render();
    this.el('.mi-diff-lines').empty();
    this.el('.mi-diff-head b').textContent=when(date.finished)+' 백업';
    this.contentEl.querySelectorAll<HTMLElement>('[data-date]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.date===date.id)));
    this.el<HTMLButtonElement>('[data-extract]').disabled=false;
    if(!keepMessage)this.message('지금 파일과 비교하는 중이에요.');
    const items=await differences(this.engine,await this.engine.snapshot(date.id),async()=>{
      if(epoch!==this.epoch) throw Error('다른 날짜를 선택했어요.');
    }).catch(error=>{if(epoch===this.epoch)throw error;return []});
    if(epoch!==this.epoch) return;
    this.changes=items;
    this.render();
    if(!keepMessage)this.message(date.skipped.length?'담지 못한 파일 · '+date.skipped.join(', '):items.length?'지금 글은 이전 글에 남겨 둬요.':'달라진 파일이 없어요.');
    if(items.length) await this.show(items[0]);
  }
  private count(){
    const b=this.el<HTMLButtonElement>('[data-restore]');
    b.disabled=this.busy || !this.picked.size;
    b.textContent=this.picked.size?this.picked.size+'개 되돌리기':'되돌리기';
  }
  private render() {
    const query=this.el<HTMLInputElement>('input[type=search]').value.toLowerCase();
    const list=this.el('.mi-restore-list');
    // Selections hidden by a new search or filter cannot be applied unseen.
    for(const item of this.picked) if(!item.path.toLowerCase().includes(query) || (this.filter!=='모두' && this.filter!==item.kind)) this.picked.delete(item);
    list.empty();this.count();
    const epoch=++this.renderId;
    const append=async()=>{
      let html='';
      for(const [i,item] of this.changes.entries()){
        if(!item.path.toLowerCase().includes(query) || (this.filter!=='모두' && this.filter!==item.kind)) continue;
        const path=esc(item.path),disabled=!['바뀜','지워짐'].includes(item.kind);
        html+=`<div aria-current="${item===this.focus}"><input type="checkbox" aria-label="${path}" data-row="${i}" ${disabled?'disabled':''} ${this.picked.has(item)?'checked':''}>
        <button type="button" data-row="${i}"><span>${esc(basename(item.path))}<small>${esc(dirname(item.path))}</small></span><span>${item.kind}</span></button></div>`;
        if(html.length>20000) {
          list.insertAdjacentHTML('beforeend',html);html='';
          await pause(0);
          if(epoch!==this.renderId || !list.isConnected) return;
        }
      }
      list.insertAdjacentHTML('beforeend',html);
    };
    void append().catch(this.fail);
  }
  private renderId=0;

  private async show(item:Difference) {
    const token=++this.preview;
    this.focus=item;
    this.el('.mi-restore-list [aria-current=true]')?.setAttribute('aria-current','false');
    this.el('[data-row="'+this.changes.indexOf(item)+'"]')?.parentElement?.setAttribute('aria-current','true');
    const pane=this.el('.mi-diff-lines');
    pane.textContent='읽는 중…';
    if(item.moved) {pane.textContent=item.path+' → '+item.moved;return}
    if(item.kind==='없음') {pane.textContent='이 날짜의 파일이 없어요. 큰 파일은 최신본만 남을 수 있어요.';return}
    if(item.kind==='읽기 실패') {pane.textContent='파일 권한을 확인하세요.';return}
    const source=await this.engine.source(await this.engine.catalog(await this.engine.summaries()),item.path,item.entry);
    if(!source) throw Error('이 날짜의 큰 파일이 없어요. 다른 날짜를 고르세요.');
    const now=this.engine.vault+'/'+item.path;
    const size=(await disk.stat(now))?.size??0;
    if(token!==this.preview) return;
    if(!/\.(md|txt|json|html?|css|tsv)$/i.test(item.path)||Math.max(size,item.entry.size)>256*1024){
      pane.textContent=item.path+' · '+bytes(item.entry.size)+' → '+(item.expected?bytes(size):'지워짐');return;
    }
    const [old,current]=await Promise.all([disk.read(source),item.expected?disk.read(now):'']);
    if(token===this.preview) pane.innerHTML=compareText(old,current);
  }
  private async submit(extract:boolean) {
    if(!this.date) return;
    this.busy=true;this.count();
    const date=this.date;
    this.el<HTMLButtonElement>('[data-extract]').disabled=true;
    try {
      if(extract) {
        const parent=await choose(this.app,'새 폴더를 만들 위치',dirname(this.engine.vault));
        if(!parent) return;
        if(!isAbsolute(parent)) throw Error('폴더의 전체 경로를 입력하세요.');
        const dest=await location(this.engine.vault,join(parent,basename(this.engine.vault)+' 복원 '+date.id));
        if(overlap(this.engine.root,dest) || await disk.stat(dest)) throw Error('빈 새 폴더가 필요해요. 다른 위치를 고르세요.');
        await this.service.exclusive(async()=>{
          this.message('새 폴더로 꺼내는 중이에요.');
          const gone=await this.engine.extract(date.id,dest);
          this.message(gone.length||date.skipped.length?'빠진 파일 · '+[...gone,...date.skipped].join(', '):'모두 꺼냈어요. '+dest);
        });
      } else {
        const catalog=await this.engine.catalog(await this.engine.summaries());
        const requests:RestoreRequest[]=[];
        for(const item of this.picked) {
          const source=await this.engine.source(catalog,item.path,item.entry);
          if(!source) throw Error('이 날짜의 파일이 없어요. '+item.path);
          requests.push({path:item.path,source,hash:item.entry.hash,expected:item.expected});
        }
        if(!this.contentEl.isConnected) return;
        this.contentEl.tabIndex=-1;this.contentEl.focus();
        await restoreFiles(this.service,requests,this.contentEl);
      }
    } finally {this.busy=false;this.count();this.el<HTMLButtonElement>('[data-extract]').disabled=false}
  }
}
