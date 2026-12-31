import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { store } from './editorBrowserStore';

const local = createRequire(resolve('package.json'));
const { chromium } = local('playwright') as typeof import('playwright');
const { build } = local('esbuild') as typeof import('esbuild');

test('large offline workspace · first usable rows and background input', async t => {
  const bundle = await build({stdin:{resolveDir:process.cwd(),contents:`
    export * from './src/editor/LineEditor';
    export * from './src/editor/columnEditor';
    export * from './src/editor/findDocuments';
    export * from './src/editor/newNoteFocus';
    export { workspaceYaml } from './src/data/document';
    export { DEFAULT_LEVELS } from './src/core/structure/definitions';
    export { renderTasks } from './src/views/tasks';
    export { drawDayTasks } from './src/views/journalDayTasks';
    export { renderJournal } from './src/views/journal';
    export { renderIssues } from './src/views/issues';
    export { renderKanban } from './src/views/kanban';
    export { renderStructure } from './src/views/structure';
    export { renderPlan } from './src/views/plan';
    export { openPalette } from './src/views/palette';
  `},bundle:true,write:false,globalName:'bundle',external:['obsidian','node:*','electron','mi:sample']});
  const browser = await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const p = await browser.newPage({offline:true,viewport:{width:1440,height:900},reducedMotion:'reduce'});
  p.setDefaultTimeout(4000);
  const errors:string[] = [];
  p.on('pageerror',e=>errors.push(e.message));
  await p.setContent('<body class="theme-light"><main class="mi-root" style="height:880px;display:flex;flex-direction:column;overflow:hidden"></main></body>');
  for (const path of [...readdirSync('styles').filter(s=>s.endsWith('.css')).map(s=>'styles/'+s),'src/util/host.css'])
    await p.addStyleTag({path});
  await p.addScriptTag({content:store.replace('notify(){}','notify(message){notices.push(message)}')+`
    const notices=[]; crypto.randomUUID ??= ()=>'fixture'; const original = window.require;
    window.require = k=>Object.assign(original(k),{
      Scope:class {register(){}}, parseYaml:JSON.parse, getIconIds:()=>[],
      Modal:class {
        containerEl=Object.assign(document.createElement('div'),{className:'modal-container'});
        modalEl=this.containerEl.createDiv({cls:'modal'});
        contentEl=this.modalEl.createDiv({cls:'modal-content'});
        scope={register(){}};
        setTitle(){} open(){document.body.append(this.containerEl)}
        close(){this.onClose?.();this.containerEl.remove()}
      }
    });
    ${bundle.outputFiles[0].text}
    const main=document.querySelector('main'), today='2026-12-17', messages=[], opened=[], listeners=new Set();
    const plan={id:'PL-000001',productId:'P-000001',productName:'합성',plan:'Plan 1',owner:'',path:'MI/제품/합성/Plan 1.md'};
    const steps=Array.from({length:9549},(_,i)=>({id:'S-'+i,code:String(i),name:'합성 Step '+i,kind:i?'mi':'proc',
      owner:'',stage:'2',next_lot:'2026-12-16',tool_group:'OP',tool:'OP-01',method:'검사',ppid:'',note:''}));
    const issues=new Map(Array.from({length:3000},(_,i)=>{
      const id='T-'+(1000+i);
      return [id,{id,title:'합성 '+id,level:'issue',priority:'normal',status:'todo',mark:'',due:'2027-01-02',order:i,
        step:'S-'+i,planned:i<160?today:'2027-01-02',requester:'',parent:'',assignee:'',fields:{},path:'MI/이슈/'+id+'.md'}];
    }));
    const data={issues,plans:new Map([[plan.id,plan]]),steps:async()=>steps.slice(),journals:new Map(),notes:new Map(),
      state:(k,v)=>k==='structureView'?{otherFolded:false}:v,read:async path=>path===plan.path?'---\\n{}\\n---\\n':null,
      recentFiles:()=>[],subscribe:f=>{listeners.add(f);return ()=>listeners.delete(f)},remember:async()=>{}};
    const ctx={data,today,me:'',selection:{},select:v=>ctx.selection=v,levels:()=>bundle.DEFAULT_LEVELS,
      notify:msg=>messages.push(msg),refresh(){},open:(...args)=>opened.push(args)};
    const frame=()=>new Promise(requestAnimationFrame), blocks=[];
    new PerformanceObserver(list=>blocks.push(...list.getEntries().map(e=>Math.round(e.duration)))).observe({type:'longtask'});
    const journal='MI/일지/2026/2026-12-17.md', head='---\\nmi_type: "journal"\\nmi_id: "jr/2026-12-17"\\n---\\n';
    async function editor(path,bytes){
      main.innerHTML='<div class="mi-note"><div><div id="host"></div></div></div>';
      await start(path,bytes);
      bundle.workspaceYaml.set(t.data.journals,{parse:text=>Object.fromEntries(text.trim().split('\\n').map(line=>{
        const i=line.indexOf(': ');return [line.slice(0,i),JSON.parse(line.slice(i+2))]}))});
      await frame();
    }
  `});
  const profile = process.env.MI_PROFILE ? await p.context().newCDPSession(p) : undefined;
  await profile?.send('Profiler.enable');
  await profile?.send('Profiler.start');
  await t.test('measure mount through the frame following visible content',async()=>{
    const result=await p.evaluate(`(async()=>{
      const times={}, counts={}, sync={};
      for(let pass=0;pass<3;pass++) for(const [name,selector] of Object.entries({
        Tasks:'.ir',day:'.jr-day .le',week:'.jr-day .le',month:'.dn',Issues:'tr[data-issue]',Structure:'.str[data-issue]',Kanban:'[data-kb-card]',Plan:'[data-step="S-1"]'
      })){
        main.innerHTML='<div id="host"><div class="view"></div></div>';
        const host=main.querySelector('.view');
        await frame();performance.mark('start');
        const draw=bundle['render'+name]??bundle.renderJournal;
        const dispose=await draw(host,ctx,name==='Plan'?plan.id:draw===bundle.renderJournal?name+':'+today:'');
        (sync[name]??=[]).push(Math.round(performance.measure('mount','start').duration));
        for(let i=0;i<30&&!host.querySelector(selector);i++)await frame();
        await frame();
        (times[name]??=[]).push(Math.round(performance.measure('paint','start').duration));
        counts[name]=host.querySelectorAll(selector).length;
        await frame();await frame();dispose?.();host.remove();
      }
      return {times,sync,counts,blocks,messages};
    })()`);
    t.diagnostic(JSON.stringify(result));
    assert.ok(Object.values(result.counts).every(Boolean));
    assert.deepEqual(result.messages,[]);
  });
  await t.test('220 lines · end typing keeps earlier rows and caret',async()=>{
    await p.evaluate(`editor('MI/노트/시험.md','---\\nmi_id: N-1\\n---\\n'+Array.from({length:220},(_,i)=>'합성 줄 '+i).join('\\n'))`);
    await p.locator('.le-t').last().click();
    await p.keyboard.press('End');
    const sample=await p.evaluate(`(async()=>{
      const first=main.querySelector('.le-t'), samples=[],sync=[];
      for(let i=0;i<7;i++){
        performance.mark('key');document.activeElement.dispatchEvent(new InputEvent('beforeinput',{inputType:'insertText',data:'a',cancelable:true,bubbles:true}));
        sync.push(performance.measure('input','key').duration);
        await frame();await frame();samples.push(Math.round(performance.measure('second','key').duration));
      }
      const retained=first===main.querySelector('.le-t') && document.activeElement.matches('.le');await t.flush();const text=t.file();t.dispose();
      return {samples,sync,text:text.slice(-10),first:retained};
    })()`);
    t.diagnostic(JSON.stringify(sample));
    assert.ok(sample.first);
    assert.ok(sample.text.endsWith('219aaaaaaa'));
  });
  await t.test('time the first usable frame with a 200 ms vault delay',async()=>{
    await p.evaluate("editor(journal,head+'대기 측정')");
    await p.locator('.le-t').click();
    const result=await p.evaluate(`(async()=>{
      const measure=async ready=>{
        do {await frame()} while(!ready()&&performance.now()-start<3000);
        return Math.round(performance.now()-start);
      };
      t.hold();
      const root=main.querySelector('.le');
      let start=performance.now();
      root.dispatchEvent(new KeyboardEvent('keydown',{code:'Enter',key:'Enter',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}));
      setTimeout(()=>t.release(),200);
      const journalInput=await measure(()=>root.isContentEditable&&document.activeElement===root);
      await t.flush();await frame();
      const created=t.file().includes('[[T-');t.dispose();
      const notes=new Map(Array.from({length:2000},(_,i)=>['N-'+i,{id:'N-'+i,title:'합성'+i,path:'MI/노트/'+i+'.md'}]));
      const search={...data,notes,issues:new Map(),plans:new Map(),read:async path=>{
        if(path.endsWith('/1999.md')) await new Promise(r=>setTimeout(r,200));
        return path.endsWith('/0.md')?'측정용 본문':'합성 문서';
      }};
      bundle.openPalette({}, {...ctx,data:search}, [],'normal');
      const input=document.querySelector('.pq input');
      start=performance.now();
      input.value='측정용 본문';input.dispatchEvent(new Event('input'));
      const bodyHit=await measure(()=>document.querySelector('.mi-palette .pi.on'));
      const hit=!!document.querySelector('.mi-palette .pi.on');
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
      await frame();
      main.innerHTML='<input>';
      start=performance.now();
      const buffer=bundle.bufferFirstInput(main.firstChild,()=>{});
      const noteSync=Math.round(performance.now()-start);
      const ready=new Promise(r=>setTimeout(r,200)).then(async()=>{
        buffer.open('MI/노트/측정.md');
        await editor('MI/노트/측정.md','---\\nmi_id: N-1\\n---\\n');
      });
      const noteInput=await measure(()=>document.activeElement.matches('.le')||
        (document.activeElement.matches('textarea')&&getComputedStyle(document.activeElement).opacity!=='0'));
      await ready;t.dispose();
      return {journalInput,created,bodyHit,hit,noteSync,noteInput};
    })()`);
    t.diagnostic(JSON.stringify(result));
    assert.ok(result.created && result.hit);
  });
  await t.test('unchanged Structure notification retains row, control and focus',async()=>{
    assert.equal(await p.evaluate(`(async()=>{
      main.innerHTML='<div id="host"><div class="view"></div></div>';
      const host=main.querySelector('.view'), dispose=bundle.renderStructure(host,ctx,'');
      await frame();await frame();
      const button=host.querySelector('.str [data-action=status]');
      button.focus();listeners.forEach(fn=>fn('MI/이슈/T-3999.md'));
      await frame();
      const retained=button.isConnected&&document.activeElement===button;dispose();return retained;
    })()`),true);
  });
  await t.test('five consecutive journal promotions and intervening typing during a held write',async()=>{
    await p.evaluate("editor(journal,head+'first\\nsecond\\nthird\\nfourth\\nfifth')");
    await p.locator('.le-t').last().click();
    await p.keyboard.press('End');
    await p.evaluate("t.hold();window.firstText=main.querySelector('.le-t')");
    for(let i=0;i<5;i++){
      if(i) await p.keyboard.press('ArrowUp');
      await p.keyboard.press('Control+Shift+Enter');
    }
    await p.keyboard.press('End');
    await p.keyboard.insertText('XY');
    const pending=await p.evaluate("document.activeElement.matches('.le') && main.querySelectorAll('.le-l[aria-busy=true]').length");
    const result=await p.evaluate(`(async()=>{t.release();await t.flush();const value=t.file();const kept=firstText.isConnected;t.dispose();return [value.slice(head.length),kept]})()`);
    assert.equal(pending,5);
    assert.equal(result[1],true);
    const lines=result[0].split('\n');
    assert.deepEqual(lines.map((s:string)=>s.replace(/^- \[ \] /,'').replace(/ \[\[T-\d+\]\]$/,'')),['firstXY','second','third','fourth','fifth']);
    assert.equal(new Set(result[0].match(/\[\[T-\d+\]\]/g)).size,5);
  });
  await t.test('closing drains promotion before undo, then saves the following input',async()=>{
    await p.evaluate("editor(journal,head+'합성')");
    await p.locator('.le-t').click();
    await p.keyboard.press('End');
    await p.evaluate(`t.hold();window.replayed=[];
      t.data.undo=async()=>{replayed.push(t.file().slice(head.length)); t.outside(head+'합성')};`);
    await p.keyboard.press('Control+Shift+Enter');
    await p.keyboard.press('Control+z');
    await p.keyboard.insertText('Z');
    const result=await p.evaluate(`(async()=>{
      const closing=t.reopen();
      t.release();
      await Promise.race([closing,new Promise((_,reject)=>setTimeout(()=>reject(Error('close stalled')),3000))]);
      const result=[replayed,t.file().slice(head.length),main.querySelector('.le-t').textContent];
      t.dispose();return result;
    })()`);
    assert.match(result[0][0],/합성 .*T-/);
    assert.deepEqual(result.slice(1),['합성Z','합성Z']);
  });
  await t.test('a new journal scope cancels the unfinished batch and excludes linked tasks',async()=>{
    const ids=await p.evaluate(`(async()=>{
      const host=main.createDiv(), list=[...issues.values()].slice(0,120).map((issue,i)=>({...issue,assignee:['A','','B'][i%3]}));
      const draw=(me,unassigned)=>bundle.drawDayTasks(host,ctx,today,new Set(['T-1000']),list,me,unassigned);
      draw('',false);draw('A',true);draw('A',false);
      for(let i=0;i<10;i++)await frame();
      const result=[...host.children].map(el=>el.dataset.iss);
      host.remove();return result;
    })()`);
    assert.deepEqual(ids,Array.from({length:39},(_,i)=>'T-'+(1003+3*i)));
  });
  for (const newer of [false,true]) await t.test('closing during clipboard attachment, newer text: '+newer,async()=>{
    await p.evaluate("editor(journal,head+'원문')");
    await p.locator('.le-t').click();
    await p.keyboard.press('End');
    await p.evaluate(`(()=>{
      const data=new DataTransfer();
      data.items.add(new File(['synthetic'],'test.png',{type:'image/png'}));
      t.data.attach=()=>new Promise(resolve=>t.finishImage=()=>resolve('MI/첨부/test.png'));
      document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    })()`);
    if(newer) await p.keyboard.insertText('X');
    const result=await p.evaluate(`(async()=>{
      const opening=t.reopen();t.finishImage();await opening;
      const value=t.file().slice(head.length);t.dispose();return value;
    })()`);
    if(newer) assert.equal(result,'원문X');
    else assert.equal(result.trimEnd(),'원문\n![[MI/첨부/test.png]]');
  });
  await t.test('close waits for an image link pasted during a held save',async()=>{
    await p.evaluate("editor(journal,head+'원문')");
    await p.locator('.le-t').click();
    await p.keyboard.press('End');
    await p.keyboard.insertText('A');
    const value=await p.evaluate(`(async()=>{
      t.hold();
      const data=new DataTransfer();
      data.setData('text/plain','![[MI/첨부/test.png]]');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
      const opening=t.reopen();t.release();await opening;
      const value=t.file().slice(head.length);t.dispose();return value;
    })()`);
    assert.equal(value.trimEnd(),'원문A\n![[MI/첨부/test.png]]');
  });
  await t.test('a failed promotion leaves the original and subsequent text',async()=>{
    await p.evaluate(`(async()=>{
      notices.length=0;await editor(journal,head+'원문');
      const commit=t.data.commit;
      t.data.commit=async(label,writes)=>{if(writes.length>1)throw Error('잠금');return commit(label,writes)};
      t.hold();
    })()`);
    await p.locator('.le-t').click();
    await p.keyboard.press('End');
    await p.keyboard.press('Control+Shift+Enter');
    await p.keyboard.insertText('abc');
    assert.deepEqual(await p.evaluate(`(async()=>{
      t.release();await t.flush();const value=[t.file().slice(head.length),!!main.querySelector('[aria-busy=true]'),notices.length>0];t.dispose();return value;
    })()`),['원문abc',false,true]);
  });
  for(const cancel of ['','Escape','input','slow sibling']) await t.test('early Enter while reading '+cancel,async()=>{
    const result=await p.evaluate(`(async()=>{
      opened.length=0;
      const notes=new Map(Array.from({length:2000},(_,i)=>['N-'+i,{id:'N-'+i,title:'합성'+i,path:'MI/노트/'+i+'.md'}]));
      let release;
      const gate=new Promise(r=>release=r);
      const searchData={...data,notes,issues:new Map(),plans:new Map(),read:async path=>{
        if(path.endsWith('${cancel==='slow sibling'?'/1.md':'/1999.md'}')) await gate;
        return path.endsWith('${cancel==='slow sibling'?'/45.md':'/0.md'}')?'과거 교정':'본문';
      }};
      bundle.openPalette({}, {...ctx,data:searchData}, [],'normal');
      const input=document.querySelector('.pq input');
      input.value='과거 교정';input.dispatchEvent(new Event('input'));
      const key=key=>input.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
      key('Enter');
      if('${cancel}'==='Escape')key('Escape');
      if('${cancel}'==='input'){input.value='없음';input.dispatchEvent(new Event('input'))}
      for(let i=0;i<10&&!opened.length;i++)await frame();
      const early=opened.slice();release();
      await new Promise(r=>setTimeout(r,150));if(input.isConnected)key('Escape');
      return [early,opened];
    })()`);
    const expected=cancel==='slow sibling'?[['note','N-45']]:cancel?[]:[['note','N-0']];
    assert.deepEqual(result,[expected,expected]);
  });
  await t.test('new note body is visible before the file exists and delivered once',async()=>{
    const result=await p.evaluate(`(async()=>{
      main.innerHTML='<input>';
      const buffer=bundle.bufferFirstInput(main.firstChild,()=>{});
      const field=document.activeElement,visible=field.clientHeight>20&&getComputedStyle(field).opacity!=='0';
      field.value='초안';buffer.open('MI/노트/시험.md');
      await editor('MI/노트/시험.md','---\\nmi_id: N-1\\n---\\n');
      await t.flush();const value=t.file();t.dispose();return [visible,value.split('---\\n').at(-1)];
    })()`);
    assert.deepEqual(result,[true,'초안']);
  });
  await t.test('week and sidebar render the viewport first and finish in order',async()=>{
    const result=await p.evaluate(`(async()=>{
      main.innerHTML='<div id="host"><div class="view"></div></div>';
      const host=main.querySelector('.view'),dispose=bundle.renderJournal(host,ctx,'week:'+today);
      const counts=()=>['.jr-day-tasks [data-iss]','.today-task[data-iss]'].map(s=>host.querySelectorAll(s).length);
      for(let n=0;n<12&&counts().includes(0);n++)await frame();
      const first=counts();
      for(let n=0;n<60&&counts().some(n=>n<160);n++)await frame();
      const ids=[...host.querySelectorAll('.jr-day-tasks [data-iss]')].map(el=>el.dataset.iss);
      const last=counts();dispose();return {first,last,ids};
    })()`);
    assert.ok(result.first.every((n:number)=>n>0&&n<160), JSON.stringify(result.first));
    assert.deepEqual(result.last,[160,160]);
    assert.deepEqual(result.ids,Array.from({length:160},(_,i)=>'T-'+(1000+i)));
  });
  await t.test('delayed note activation preserves the insertion point and line breaks',async()=>{
    const text=await p.evaluate(`(async()=>{
      main.innerHTML='<input>';
      const buffer=bundle.bufferFirstInput(main.firstChild,()=>{});
      const field=document.activeElement;
      field.value='첫 줄\\n가다';field.setSelectionRange(5,5);
      buffer.open('MI/노트/시험.md');
      await editor('MI/노트/시험.md','---\\nmi_id: N-1\\n---\\n');
      document.activeElement.dispatchEvent(new InputEvent('beforeinput',{inputType:'insertText',data:'나',cancelable:true,bubbles:true}));
      await t.flush();const value=t.file();t.dispose();return value.split('---\\n').at(-1);
    })()`);
    assert.equal(text,'첫 줄\n가나다');
  });
  await t.test('Kanban restores the filtered column window when the pane takes focus',async()=>{
    const result=await p.evaluate(`(async()=>{
      const issuesMine=new Map([...issues].slice(0,200).map(([id,issue],i)=>[id,{...issue,assignee:i%2?'':'A'}]));
      const owner={...ctx,me:'A',data:{...data,issues:issuesMine}};
      main.tabIndex=-1;
      const open=async()=>{
        main.innerHTML='<div id="host"><div class="view"></div></div>';
        const dispose=bundle.renderKanban(main.querySelector('.view'),owner,'');
        main.focus();
        await frame();await frame();
        return dispose;
      };
      const list=()=>main.querySelector('[data-kb-card]').closest('.kb-list');
      const close=await open();
      main.querySelector('[data-quick="0"]').click();
      list().scrollTop=2400;
      await frame();await frame();
      const top=list().scrollTop;
      close();
      const end=await open();
      const result=[top,list().scrollTop,main.querySelector('[data-quick="0"]').getAttribute('aria-pressed'),
        [...list().querySelectorAll('[data-kb-card]')].every(el=>issuesMine.get(el.dataset.kbCard).assignee==='A')];
      end();main.removeAttribute('tabindex');return result;
    })()`);
    assert.deepEqual(result,[2400,2400,'true',true]);
  });
  await t.test('Kanban keeps selection on unrelated updates',async()=>{
    const kept=await p.evaluate(`(async()=>{
      main.innerHTML='<div id="host"><div class="view"></div></div>';
      const host=main.querySelector('.view'),dispose=bundle.renderKanban(host,ctx,'');
      await frame();await frame();
      const card=host.querySelector('[data-kb-card]');
      card.dispatchEvent(new MouseEvent('click',{ctrlKey:true,bubbles:true}));
      listeners.forEach(fn=>fn('MI/이슈/T-3999.md'));
      await frame();await frame();
      const result=host.querySelector('.kb-selected')?.dataset.kbCard===card.dataset.kbCard;
      dispose();return result;
    })()`);
    assert.equal(kept,true);
  });
  await t.test('Tasks leaves a focused control in place on an unrelated save',async()=>{
    const kept=await p.evaluate(`(async()=>{
      main.innerHTML='<div id="host"><div class="view"></div></div>';
      const host=main.querySelector('.view'),dispose=bundle.renderTasks(host,ctx,'');
      await frame();await frame();
      const button=host.querySelector('#tl2 .ir button');
      button.focus();listeners.forEach(fn=>fn('MI/이슈/T-3999.md'));
      await frame();
      const result=button.isConnected&&document.activeElement===button;dispose();return result;
    })()`);
    assert.equal(kept,true);
  });
  if (profile) {
    const {profile:{nodes}}=await profile.send('Profiler.stop');
    t.diagnostic(JSON.stringify(nodes.sort((a,b)=>(b.hitCount??0)-(a.hitCount??0)).slice(0,30)
      .map(n=>[n.callFrame.functionName,n.hitCount,n.callFrame.lineNumber])));
  }
  assert.deepEqual(errors,[]);
});
