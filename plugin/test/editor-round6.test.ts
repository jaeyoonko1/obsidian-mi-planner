import assert from 'node:assert/strict';
import { fold, JOURNAL, NOTE, scenario } from './editor-bughunt-helper';

scenario('slow creation, activation, registration and composition deliver only to the requested file', NOTE, '기존', async e => {
  const result = await e.p.evaluate(async () => {
    const api = (window as any).bundle;
    const traces: string[][] = [];
    for (const stage of ['create','ready','register','compose']) {
      const log: string[] = [];
      const input = document.body.createEl('input');
      const host = document.body.createDiv();
      const root = host.createDiv({cls:'le'});
      const buffer = api.bufferFirstInput(input, () => log.push('notice'));
      const field = document.activeElement as HTMLTextAreaElement;
      field.value = '첫 글';
      const open = () => buffer.open('new.md');
      const register = () => api.registerStart(host,root,'new.md',(text:string)=>{ log.push(text);return true; },new AbortController().signal);
      const ready = () => api.readyForFirstInput(host,'new.md');
      if (stage !== 'create') open();
      if (stage !== 'register') register();
      if (stage === 'compose') field.dispatchEvent(new CompositionEvent('compositionstart'));
      api.readyForFirstInput(host,'other.md');
      if (stage !== 'ready') ready();
      await new Promise(resolve=>setTimeout(resolve,1050));
      log.push(field.matches('.mi-note-start.mi-first-recovery.mi-root') && field.clientHeight>20 &&
        getComputedStyle(field).opacity!=='0' ? 'visible recovery' : field.className);
      if (stage === 'create') open();
      if (stage === 'register') register();
      if (stage === 'ready') ready();
      if (stage === 'compose') {
        field.dispatchEvent(new CompositionEvent('compositionend'));
        // The next syllable may start right after this one. The text is handed over once none has.
        await new Promise(resolve=>setTimeout(resolve,80));
      }
      await Promise.resolve();
      traces.push(log);
      input.remove();host.remove();
    }
    return traces;
  });
  for (const log of result) assert.deepEqual(log,['notice','visible recovery','첫 글']);
});

scenario('a ready editor waits for the Escape decision and consumes the recovered selection once',NOTE,'기존',async e=>{
  const result=await e.p.evaluate(()=>{
    const api=(window as any).bundle, input=document.body.createEl('input');
    const host=document.body.createDiv(), root=host.createDiv({cls:'le'});
    const log:unknown[]=[];
    const buffer=api.bufferFirstInput(input,()=>{},{
      prior:{text:'합성 초안'},update:(text:string)=>log.push(text),move() {},drop:()=>log.push('drop'),
    });
    const field=document.activeElement as HTMLTextAreaElement;
    field.value+='!';field.dispatchEvent(new Event('input'));field.setSelectionRange(1,3,'backward');
    field.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    api.registerStart(host,root,'new.md',(text:string,bounds:unknown)=>{ log.push([text,bounds]);return true; },new AbortController().signal);
    api.readyForFirstInput(host,'new.md');
    buffer.open('new.md');
    log.push(document.querySelectorAll('dialog[open]').length);
    document.querySelector<HTMLButtonElement>('dialog[open] button')!.click();
    api.readyForFirstInput(host,'new.md');
    log.push(field.isConnected);
    return log;
  });
  assert.deepEqual(result,['합성 초안!',1,['합성 초안!',[1,3,'backward']],'drop',false]);
});

scenario('Escape asks before discarding either recovery field', NOTE, '기존', async e => {
  for (const journal of [true,false]) {
    await e.p.evaluate(async journal=>{
      const api = (window as any).bundle;
      const input = document.body.createEl('input');
      const buffer = journal ? api.journalInput(document.body,{data:{notes:new Map()},notify(){}},'MI/일지/2026/2026-12-15.md') : api.bufferFirstInput(input,()=>{});
      (document.activeElement as HTMLTextAreaElement).value = '남길 글';
      if (journal) await buffer(); else buffer.failed();
    },journal);
    const field = e.p.locator('.mi-first-recovery');
    await field.focus();
    await e.keys('Escape');
    assert.equal(await field.count(),1);
    await e.p.getByRole('button',{name:'취소',exact:true}).last().click();
    assert.equal(await field.inputValue(),'남길 글');
    await field.focus();
    await e.keys('Escape');
    await e.p.getByRole('button',{name:'글 버리기'}).click();
    assert.equal(await field.count(),0);
  }
});

scenario('highlight retains the visible caret inside bold and the selected range across styles', NOTE, 'aa **bold** bb',async e=>{
  await e.row('bold','Home');
  await e.keys(...Array(5).fill('ArrowRight'),'Control+Alt+h','Control+Alt+h');
  await e.p.keyboard.type('x');
  assert.equal(await e.file(),'aa **boxld** bb');
  await e.keys('Home','Shift+End','Control+Alt+h');
  assert.equal(await e.p.evaluate(()=>getSelection()?.toString()),'aa boxld bb');
  await e.keys('Control+Alt+h','End');
  await e.p.keyboard.type(' cc');
  assert.equal(await e.file(),'aa **boxld** bb cc');
});

scenario('undo readback and subsequent keys survive immediate journal close and reopen', JOURNAL,'시작',async e=>{
  await e.row('시작','End');
  await e.p.evaluate(()=>{
    const t=(window as any).t, before=t.file();
    t.data.undo=async()=>{await new Promise(r=>setTimeout(r,70));t.outside(before);};
  });
  await e.p.keyboard.type('A');
  await e.file();
  await e.keys('Control+z');
  await e.p.keyboard.type('B');
  await e.p.evaluate(()=>(window as any).t.reopen());
  await e.p.waitForTimeout(110);
  assert.equal(await e.file(),'시작B');
  assert.equal(await e.seen(),'시작B');
});

scenario('seeded delayed notifications, highlight twice, undo, leave and reopen respect external edits',NOTE,'aa **bold** bb',async e=>{
  await e.p.evaluate(()=>{
    const t=(window as any).t, data=t.data, commit=data.commit, read=data.read;
    let seed=9042;
    const delay=()=>new Promise(r=>setTimeout(r,(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%13));
    data.commit=async(...args:any[])=>{await delay();await commit(...args);await delay();};
    data.read=async(path:string)=>{const snapshot=await read(path);await delay();return snapshot;};
  });
  for(let i=0;i<12;i++) {
    await e.row('bold','End');
    await e.keys('Control+Alt+h');
    if(i%3===0) await e.file();
    else if(i%3===1) await e.p.evaluate(()=>{void (window as any).t.flush();});
    await e.keys('Control+Alt+h','Control+z');
    await e.p.evaluate(()=>(window as any).t.reopen());
    assert.equal(await e.p.locator('.le-conflict:visible').count(),0,'iteration '+i);
    assert.equal(await e.seen(),'aa bold bb');
    assert.equal(await e.p.evaluate(()=> (window as any).t.text()===(window as any).t.file()),true);
    assert.equal(await e.p.locator('.le-t mark').count()>0,i%2===0,'undo last highlight '+i);
  }
  await e.row('bold','End');
  await e.p.keyboard.type('X');
  await e.p.evaluate(()=>{const t=(window as any).t;t.outside(t.file()+'Y');});
  await e.file();
  await e.p.locator('[data-column-action=both]').waitFor();
  assert.match(await e.file(),/Y$/);
  assert.match(await e.seen(),/X$/);
});

scenario('inline and relative pictures preserve spelling through adjacent typing, size, copy and undo',NOTE,
  '# 제목\n글 ![[a.png|100]] 글 ![alt](../첨부/a%20b.png "title") 끝\n![](../첨부/a.png)\n![](https://example.invalid/a.png)\n다음',async e=>{
  const before=await e.file();
  await e.p.evaluate(async()=>{
    const t=(window as any).t;
    t.data.resource=(path:string)=>['MI/첨부/a.png','MI/첨부/a b.png'].includes(path)?'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=':'';
    await t.reopen();
  });
  const imgs=e.p.locator('.le img');
  assert.equal(await imgs.count(),3);
  assert.equal(await imgs.first().getAttribute('width'),'100');
  assert.equal(await e.p.locator('.le [data-link]').innerText(),'https://example.invalid/a.png');
  await fold(e,'제목');
  assert.equal(await imgs.count(),0);
  await fold(e,'제목');
  assert.equal(await e.file(),before);
  await e.row('끝','Home');
  await e.keys('ArrowRight','ArrowRight','ArrowRight');
  await e.p.keyboard.type('X');
  assert.equal(await e.file(),before.replace('100]]','100]]X'));
  await e.keys('Control+z');
  assert.equal(await e.file(),before);
  await e.keys('Control+a');
  const copy=await e.p.evaluate(()=>{
    const data=new DataTransfer();
    document.activeElement!.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));
    return data.getData('text/plain');
  });
  assert.equal(copy,before);
  await imgs.nth(1).click();
  await e.p.locator('.le-t [data-width="480"]:visible').click();
  assert.equal(await e.file(),before.replace('"title")','"title"){width=480}'));
  await e.keys('Control+z');
  assert.equal(await e.file(),before);
});

scenario('table previews, missing files and repeated embeds keep their own source', NOTE,
  '| 칸 | 메모 |\n| --- | --- |\n| ![](../첨부/a.png) | ![[a.png\\|100]] |\n\n앞 ![[a.png]] 중간 ![[a.png]] 뒤\n![](../../../../secret.png)',async e=>{
  const before=await e.file();
  await e.p.evaluate(async()=>{
    const t=(window as any).t;
    t.data.resource=(path:string)=>path==='MI/첨부/a.png'?'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=':'';
    await t.reopen();
  });
  const previews=e.p.locator('.note-table-view img');
  assert.equal(await previews.count(),2);
  assert.ok(await previews.last().evaluate(async img=>{
    await (img as HTMLImageElement).decode();
    const picture=img.getBoundingClientRect();
    return picture.height > 0 && picture.bottom <= img.parentElement!.getBoundingClientRect().bottom;
  }),'the cell preview must fit its image');
  assert.equal(await e.p.locator('.le-image-missing').count(),1);
  assert.equal(await e.file(),before);
  await e.p.locator('.le-t img').last().click();
  await e.keys('Delete');
  await e.p.waitForTimeout(50);
  assert.equal(await e.file(),before.replace('중간 ![[a.png]] 뒤','중간  뒤'));
  await e.keys('Control+z');
  assert.equal(await e.file(),before);
});

scenario('9042 and 9046: a focused button never writes through to the detail title', NOTE,'뒤 글',async e=>{
  await e.p.evaluate(()=>{
    const panel=document.body.createDiv({cls:'mi-root mi-peek'});
    panel.innerHTML='<textarea data-input="title">제목</textarea><button>속성</button>';
    (window as any).bundle.guardFieldHistory(panel);
  });
  const title=e.p.locator('[data-input=title]'), button=e.p.getByText('속성',{exact:true});
  await title.focus();
  await e.keys('End','Tab');
  await e.p.keyboard.type('v');
  await e.korean();
  assert.equal(await title.inputValue(),'제목');
  assert.equal(await button.evaluate(b=>b===document.activeElement),true);
  const accepted=await title.evaluate(t=>t.dispatchEvent(new InputEvent('beforeinput',{
    inputType:'insertText',data:'한',bubbles:true,cancelable:true})));
  assert.equal(accepted,false);
  await title.focus();
  await e.keys('End');
  await e.korean();
  assert.equal(await title.inputValue(),'제목한글');
});

scenario('connector selection follows the drawn elbow at two zoom levels and gives the shape priority',NOTE,'글',async e=>{
  const hits=await e.p.evaluate(()=>{
    const api=(window as any).bundle;
    (window as any).createSvg=(tag:string)=>document.createElementNS('http://www.w3.org/2000/svg',tag);
    (SVGElement.prototype as any).setCssStyles=function(style:object){Object.assign(this.style,style);};
    const slide=document.body.createDiv({cls:'pptx-slide'});
    slide.style.cssText='position:fixed;inset:0;transform-origin:0 0';
    const shape=slide.createDiv(), line=slide.createDiv({cls:'pptx-line'});
    for(const el of [shape,line]) el.dataset.selectable='1';
    shape.style.cssText='position:absolute;left:30px;top:30px;width:40px;height:40px;transform:rotate(45deg)';
    shape.dataset.shapeId='diamond';
    line.dataset.shapeId='line';
    line.style.cssText='position:absolute;width:100px;height:100px';
    line.append(api.connectorSvg({frame:{w:100,h:100},geom:'bentConnector3'},{width:1,color:'black'}));
    return [.5,2].map(zoom=>{
      slide.style.transform='scale('+zoom+')';
      const hit=(x:number,y:number,alt=false)=>api.pickShape(slide,x*zoom,y*zoom,alt?'diamond':undefined)?.dataset.shapeId;
      return [hit(15,45),hit(50,50),hit(50,50,true),hit(50+3/zoom,12),hit(50+8/zoom,12)];
    });
  });
  for(const picked of hits) assert.deepEqual(picked,[undefined,'diamond','line','line',undefined]);
});

scenario('90023: a delayed undo followed by double click and typing stays on the caption', NOTE,
  'F84 introduction\n![[F84.pptx]]\nF84 caption',async e=>{
  const rows=e.p.locator('.le-t');
  await rows.first().click();
  await e.p.keyboard.type('vvv');
  await e.p.evaluate(()=>(window as any).t.hold());
  await e.keys('Control+z','ArrowDown','Shift+End');
  await e.p.keyboard.type('vvxx');
  await e.keys('Backspace');
  await rows.last().dblclick();
  await e.p.keyboard.type('xxx');
  await e.p.evaluate(()=>(window as any).t.release());
  const body=await e.file();
  assert.equal(body.split('\n')[0],'F84 introduction');
  assert.ok(body.includes('![[F84.pptx]]'),body);
  assert.match(body.split('\n').at(-1)!,/xxx/);
});

scenario('8401: flush cannot report a settled fold while its undo write is still held', NOTE,
  '> [!note]+ F84 fold\n> folded text\n\nF84 end',async e=>{
  await e.row('F84 fold','End');
  await e.p.keyboard.insertText('한한');
  await e.file();
  await e.p.evaluate(()=>(window as any).t.hold());
  await e.keys('Control+z','Shift+End');
  await e.p.locator('.le-t').first().click();
  const result=await e.p.evaluate(async()=>{
    const t=(window as any).t;
    let settled=false;
    const flushed=t.flush().then(()=>{settled=true;});
    await new Promise(resolve=>setTimeout(resolve,20));
    const early=settled;
    t.release();
    await flushed;
    return {early,same:t.file()===t.text()};
  });
  assert.deepEqual(result,{early:false,same:true});
  assert.equal(await e.file(),'> [!note]+ F84 fold\n> folded text\n\nF84 end');
});

scenario('a highlight shortcut during the undo write cannot race the child readback',NOTE,'aa **bold** bb',async e=>{
  await e.row('bold','End');
  await e.keys('Control+Alt+h');
  await e.file();
  await e.keys('Control+Alt+h');
  await e.file();
  await e.p.evaluate(()=> (window as any).t.hold());
  await e.keys('Control+z');
  await e.p.waitForTimeout(20);
  await e.keys('Control+Alt+h');
  await e.p.evaluate(()=> (window as any).t.release());
  assert.equal(await e.file(),'aa **bold** bb');
  assert.equal(await e.p.locator('.le-conflict:visible').count(),0);
  assert.equal(await e.p.locator('.le-t mark').count(),0);
});

scenario('a later pointer selection cannot redirect keys already queued after undo',NOTE,
  'F84 introduction\n![[F84.pptx]]\nF84 caption',async e=>{
  const rows=e.p.locator('.le-t');
  await e.row('introduction','End');
  await e.p.keyboard.type('vvv');
  await e.file();
  await e.p.evaluate(()=> (window as any).t.hold());
  await e.keys('Control+z');
  await e.p.keyboard.type('a');
  await rows.last().dblclick();
  await e.p.keyboard.type('xxx');
  await e.p.evaluate(()=> (window as any).t.release());
  const file=await e.file();
  assert.equal(file.split('\n')[0],'F84 introductiona');
  assert.match(file.split('\n')[2],/xxx/);
});

scenario('local replay and randomly timed formatting do not create a foreign edit',NOTE,'기록',async e=>{
  let seed=15;
  for(let i=0;i<8;i++) {
    await e.row('기록','End');
    await e.p.keyboard.type('x');
    await e.file();
    await e.p.evaluate(()=> (window as any).t.hold());
    await e.keys('Control+z');
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    await e.p.waitForTimeout(seed%25);
    await e.keys('Control+Alt+h');
    await e.p.evaluate(()=> (window as any).t.release());
    const body=await e.file();
    assert.equal(await e.p.locator('.le-conflict:visible').count(),0,'local conflict at '+i);
    assert.equal(body,i%2===0?'==기록==':'기록');
  }
});

scenario('90023: a double click ending on the editor boundary keeps both endpoints on the caption',NOTE,
  'F84 introduction\n![[F84.pptx]]\nF84 caption',async e=>{
  const caption=e.p.locator('.le-t').last();
  await caption.click();
  const endpoints=await caption.evaluate(line=>{
    const root=line.closest('.le')!;
    const selection=getSelection()!;
    selection.setBaseAndExtent(line.firstChild!,4,root,root.childNodes.length);
    line.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,detail:2}));
    return [selection.anchorNode,selection.focusNode].map(node=>line.contains(node));
  });
  assert.deepEqual(endpoints,[true,true]);
  await e.p.keyboard.type('xxx');
  assert.equal(await e.file(),'F84 introduction\n![[F84.pptx]]\nF84 xxx');
});
