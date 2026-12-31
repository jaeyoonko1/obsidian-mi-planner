import { Setting } from 'obsidian';
import { shell } from 'electron';
import { parse } from 'node:path';
import { location } from './location';
import { choose,promptFor } from './dialog';
import { backupStatus,bytes,copies,when } from './settingsModel';
import { problem,type BackupService } from './service';

export function mountBackup(root:HTMLElement,service:BackupService) {
  const {app}=service.plugin;
  root.classList.add('mi-backup','mi-root');
  let stats='보관본을 세고 있어요.';
  const draw=()=>{
    const p=service.prefs,running=service.scheduler.running;
    const same=parse(service.vault).root.toLowerCase()===parse(p.folder).root.toLowerCase();
    const drive=same?'볼트와 같은 드라이브예요.':'볼트와 다른 드라이브예요.';
    root.empty();
    const fail=(error:unknown)=>{service.error=problem(error);draw()};
    const action=(row:Setting,label:string,work:()=>unknown,primary=false)=>row.addButton(button=>{
      button.setButtonText(label);
      if(primary) button.setCta();
      button.onClick(async()=>{
        button.setDisabled(true);
        try {await work()} catch(error){fail(error)} finally {button.setDisabled(false)}
      });
    });
    const change=async()=>{
      const path=await choose(app,'백업 위치',p.folder);
      if(!path) return;
      const folder=await location(service.vault,path);
      if(folder===p.folder) return;
      service.rows=[];service.missing=undefined;service.error='';
      service.save({folder,root:'',checked:0,skipped:[],count:0,size:0,links:false});
      if(p.enabled) await service.start();
    };
    const state=backupStatus(p,running,service.error,service.missing?.length);
    const top=new Setting(root).setName(state.title).setDesc(state.detail+(!p.enabled?' · '+drive:''));
    top.settingEl.addClass('mi-backup-summary');
    const mark=running?'◷':service.error||p.skipped.length?'!':p.checked?'✓':'□';
    top.settingEl.prepend(createSpan({cls:'mi-backup-mark',text:mark,attr:{'aria-hidden':'true'}}));
    top.settingEl.dataset.state=running?'busy':service.error||p.skipped.length?'warn':p.checked?'ok':'off';
    if(running) {
      const [done,total]=service.progress;
      if(total) top.setDesc(total.toLocaleString()+'개 가운데 '+done.toLocaleString()+'개. '+state.detail);
      const progress=top.infoEl.createEl('progress');
      if(total){progress.max=total;progress.value=done}
      action(top,'멈추기',()=>service.scheduler.stop());
    } else if(service.missing) {
      action(top,'맞아요, 계속',()=>service.start(true,service.missing));
      action(top,'없어진 파일 보기',()=>promptFor(app,'없어진 파일','확인',service.missing!.join('\n')),true);
    } else if(!p.enabled) {
      action(top,'다른 곳 고르기',change);
      action(top,'백업 켜기',async()=>{
        await location(service.vault,p.folder);
        service.save({enabled:true,started:Date.now()});
        await service.start();
      },true);
    } else if(service.error){
      if(service.error.includes('자리')) action(top,'유지 기간 줄이기',()=>root.querySelector<HTMLElement>('[aria-label="유지 기간"] button')?.focus());
      else action(top,'위치 바꾸기',change);
      action(top,'다시 확인',()=>service.start(),true);
    } else action(top,'지금 백업',()=>service.start(),true);

    function segment(name:string,desc:string,values:Record<string,string>,selected:string|number,save:(value:string)=>unknown) {
      const row=new Setting(root).setName(name).setDesc(desc);
      const group=row.controlEl.createDiv({cls:'mi-setting-segment',attr:{role:'group','aria-label':name}});
      for(const [value,text] of Object.entries(values)){
        const button=group.createEl('button',{text,attr:{type:'button','aria-pressed':String(String(selected)===value)}});
        button.disabled=running;
        button.onclick=async()=>{
          if(String(selected)===value) return;
          try {await save(value)}catch(error){fail(error)}
        };
      }
    }
    if(p.enabled){
      const path=new Setting(root).setName('백업 위치').setDesc((p.root||p.folder)+' · '+drive);
      if(p.root) action(path,'폴더 열기',async()=>{
        if(await shell.openPath((await service.engine()).root)) throw Error('폴더를 열 수 없어요. 위치를 확인하세요.');
      });
      if(!running) {
        action(path,'바꾸기',change);
        action(path,'백업 끄기',()=>{service.missing=undefined;service.error='';service.save({enabled:false})});
      }
      segment('주기','5분 동안 입력이 없을 때 시작해요.',{manual:'수동',daily:'매일',weekly:'매주',monthly:'매달'},p.period,
        period=>service.save({period:period as typeof p.period}));
      segment('유지 기간','기간이 지나도 최근 3번은 남아요.',{1:'1개월',3:'3개월',6:'6개월',12:'1년',forever:'계속'},p.months||'forever',
        value=>service.save({months:Number(value)||0}));
      segment('큰 파일 · 20MB 이상','지금 '+p.bigCount+'개, '+bytes(p.bigBytes)+' · '+(p.big==='latest'?'마지막 모습 하나만 둬요.':p.big==='skip'?'새 백업에서 빼요.':'이전 모습도 남겨요.'),
        {latest:'최신본만',all:'이전 것도',skip:'빼기'},p.big,big=>service.save({big:big as typeof p.big}));
    }
    if(service.rows.length){
      const dates=new Setting(root).setName('남아 있는 백업').setDesc(service.rows.length+'번'+(p.links?' · 같은 파일은 한 번만 저장':''));
      action(dates,'백업에서 되돌리기',()=>service.restore?.());
      for(const date of service.rows.slice(-4).reverse()){
        const b=root.createEl('button',{cls:'mi-backup-date',attr:{type:'button'}});
        b.createSpan({text:when(date.finished)});
        b.createSpan({text:'파일 '+Math.max(0,date.changed-date.moved*2)+'개 바뀜'+(date.moved?', '+date.moved+'개 옮김':'')+(date.skipped.length?', '+date.skipped.length+'개 빠짐':'')});
        b.createSpan({text:bytes(date.bytes)});
        b.onclick=()=>service.restore?.(date.id);
      }
    }
    segment('이전 글 · 고치기 전 글 보관',stats+(p.archive?'':' 지우지 않아요.'),{6:'6개월',12:'1년',forever:'계속'},p.archive||'forever',async value=>{
      const archive=Number(value)||0;
      if(archive && (!p.archive || p.archive>archive)){
        const count=(await copies(service.vault,archive,async()=>{})).old.length;
        if(!await promptFor(app,'이전 글 보관 기간','기간 줄이기',archive+'개월이 지난 이전 글 '+count+'개를 휴지통으로 옮겨요. 이후에도 기간이 지나면 옮겨요.')) return;
      }
      service.save({archive});service.cleanupDue=0;
    });
  };
  service.changed=draw;draw();
  void service.refresh();
  void copies(service.vault,0,async()=>{}).then(result=>{
    stats=result.count.toLocaleString()+'개, '+bytes(result.bytes)+'.';
    if(service.changed===draw && !service.scheduler.running)draw();
  }).catch(()=>{stats='보관본을 세지 못했어요. 권한을 확인하세요.';if(service.changed===draw) draw()});
}
