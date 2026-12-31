import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import type { Browser, CDPSession, Page } from 'playwright';
import { store } from './editorBrowserStore';

const local = createRequire(resolve('package.json'));
let browser: Browser, page: Page, cdp: CDPSession;
const errors: string[] = [];
const note = 'MI/노트/시험.md', day = 'MI/일지/2026/2026-12-17.md';
const columns = 'Left\n<!-- column -->\n';
let prefix: string;
before(async () => {
  const { build } = local('esbuild') as typeof import('esbuild');
  const { chromium } = local('playwright') as typeof import('playwright');
  const out = await build({ stdin:{contents:"export * from './src/editor/columnEditor'; export * from './src/editor/LineEditor';",
    resolveDir:resolve('.'),loader:'ts'}, globalName:'bundle',write:false,platform:'browser',bundle:true,external:['obsidian','node:*','electron'] });
  browser = await chromium.launch(process.env.MI_BROWSER ? {executablePath:process.env.MI_BROWSER} : {channel:'msedge'});
  page = await browser.newPage();
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', m=>{ if(m.type()==='error') errors.push(m.text()); });
  await page.setContent('<main class="mi-root"><div class="mi-note"><div><div id="host"></div></div></div></main>');
  for (const css of ['tokens','views','editor-extra','column','excel','math'])
    await page.addStyleTag({content:readFileSync('styles/'+css+'.css','utf8')});
  await page.addScriptTag({content:store+out.outputFiles[0].text});
  cdp = await page.context().newCDPSession(page);
});
after(async()=>{ await browser?.close(); assert.deepEqual(errors,[]); });

type Place = 'note'|'columns'|'day';
async function setup(body:string, label='Fold', offset=4, place:Place='note', owners=['Fold']) {
  prefix = place==='day' ? '---\nmi_type: "journal"\nmi_id: "jr/2026-12-17"\n---\n' :
    '---\nmi_id: N-1\n---\n'+(place==='columns'?columns:'');
  await page.evaluate(async ({path,text,label,offset,owners})=>{
    const w=window as any;
    w.t?.dispose();
    document.querySelector('#host')!.replaceChildren();
    await w.start(path,text);
    const t=w.t, past:string[]=[], future:string[]=[];
    const commit=t.data.commit;
    t.data.commit=async(...args:any[])=>{past.push(t.file()); future.length=0; await commit(...args);};
    t.data.undo=async()=>{future.push(t.file());t.outside(past.pop());};
    t.data.redo=async()=>{past.push(t.file());t.outside(future.pop());};
    t.line=(name:string)=>Array.from(document.querySelectorAll<HTMLElement>('.le-t')).find(el=>el.textContent===name);
    t.fold=(name:string)=>t.line(name).closest('.le-l').querySelector('.le-f').click();
    for(const name of owners) t.fold(name);
    t.at=(name:string,pos:number)=>{
      const line=t.line(name);
      if(!line) throw Error('Missing '+name+' in '+document.body.innerText);
      line.closest('.le').focus();
      getSelection()!.collapse(line.firstChild,pos);
    };
    t.at(label,offset);
  },{path:place==='day'?day:note,text:prefix+body,label,offset,owners});
}
async function file() {
  const text=await page.evaluate(async()=>{const t=(window as any).t; await t.flush(); return t.file() as string;});
  assert.ok(text.startsWith(prefix),JSON.stringify(text));
  return text.slice(prefix.length);
}
async function key(...names:string[]) { for(const name of names) await page.keyboard.press(name); }
const visible=(name:string)=>page.evaluate(name=>!!(window as any).t.line(name),name);
const body='Top\n- Fold\n  - Secret\nNext';
test('Backspace below a fold reveals and keeps the very first letter on the following row',async()=>{
  await setup(body,'Next',0);
  await key('Backspace','x','y','z');
  assert.equal(await file(),body.replace('Next','xyzNext'));
  assert.ok(await visible('Secret'));
});
test('forward join never consumes a hidden child',async()=>{
  await setup(body);
  await key('Delete');
  assert.equal(await file(),body);
  assert.ok(await visible('Secret'));
});
test('range typing cannot delete an unrendered row',async()=>{
  await setup(body);
  await key('Shift+ArrowDown','x');
  assert.equal(await file(),body);
  assert.ok(await visible('Secret'));
});
test('renamed owner remains folded on reopen',async()=>{
  await setup(body);
  await key('x');
  assert.equal(await file(),body.replace('Fold','Foldx'));
  await page.evaluate(()=>(window as any).t.reopen());
  assert.equal(await visible('Secret'),false);
});
async function paste(text:string) {
  await page.evaluate(value=>{
    const data=new DataTransfer();
    data.setData('text/plain',value);
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },text);
}
async function ime() {
  for(const text of ['ㅎ','하','한']) await cdp.send('Input.imeSetComposition',{text,selectionStart:1,selectionEnd:1});
  await cdp.send('Input.insertText',{text:'한'});
}
async function checkHistory(before:string, after:string) {
  assert.equal(await file(),after);
  if(before===after) return;
  await key('Control+z');
  assert.equal(await file(),before,'one undo');
  await key('Control+y');
  assert.equal(await file(),after,'redo');
}

// Predict the next insertion from the rendered caret, independently of row IDs.
async function probe(text:string) {
  const pos=await page.evaluate(()=>{
    const sel=getSelection()!, node=sel.focusNode!;
    const line=(node.nodeType===1 ? node as Element : node.parentElement)?.closest('.le-t');
    if(!sel.isCollapsed || !line?.getClientRects().length || line.closest('.le')!==document.activeElement)
      throw Error('No visible insertion point: '+node.parentElement?.outerHTML.slice(0,180));
    const range=document.createRange();
    range.selectNodeContents(line);
    range.setEnd(node,sel.focusOffset);
    return {name:line.textContent!,offset:range.toString().length};
  });
  const lines=text.split('\n');
  const i=lines.findIndex(row=>row.replace(/^(?:#+ |- )/,'')===pos.name);
  assert.ok(i>=0,'No matching line '+JSON.stringify(pos)+' in '+text);
  const at=lines[i].length-pos.name.length+pos.offset;
  lines[i]=lines[i].slice(0,at)+'q'+lines[i].slice(at);
  await key('q');
  assert.equal(await file(),lines.join('\n'),'next letter at '+JSON.stringify(pos));
}

const places:Place[]=['note','columns','day'];
const positions = [['Prev',4],['Fold',0],['Fold',2],['Fold',4],['Next',0]] as const;
const operations=['Backspace','Delete','Control+Backspace','Control+Delete','Enter','Shift+Enter',
  'Tab','Shift+Tab','x','ime','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','Control+Home','Control+End',
  'Alt+ArrowUp','Alt+ArrowDown','paste','lines','table','all'];
const payloads=['Secret','## Inner\nSecret','\n| A | B |\n| --- | --- |\n| C | D |\n',
  '```ts\nSecret\n```','![[MI/첨부/picture.png]]','- [ ] Secret [[T-0513]]'];
function expected(source:string,label:string,pos:number,op:string,heading:boolean) {
  const left=label.slice(0,pos), right=label.slice(pos);
  const put=(text:string)=>source.replace(label,text);
  if(op==='all') return 'x';
  if(op.startsWith('Alt+')) {
    const branch=source.slice(5,source.lastIndexOf('\n')), next=heading?'# Next':'Next';
    const up=op==='Alt+ArrowUp';
    if((label==='Fold' && up) || (label==='Prev' && !up)) return branch+'\nPrev\n'+next;
    if((label==='Fold' && !up) || (label==='Next' && up)) return 'Prev\n'+next+'\n'+branch.replace(/\|\n$/,'|'); // A table separator exists only between blocks.
  }
  if(['x','ime','paste'].includes(op)) return put(left+(op==='ime'?'한':op==='paste'?'AB':'x')+right);
  if(op.endsWith('Backspace') && left) return put((op.startsWith('Control')?'':left.slice(0,-1))+right);
  if(op.endsWith('Delete') && right) return put(left+(op.startsWith('Control')?'':right.slice(1)));
  if(op.endsWith('Enter')) {
    if(label==='Prev') return put('Prev\n');
    if(label==='Next') return heading ? source : put('\nNext');
    const marker=heading?'# ':'- ';
    if(!pos) return source.replace(marker+'Fold','\n'+marker+'Fold');
    if(right) return put(left+'\n'+(heading?'':'- ')+right);
    return source.replace('\n'+(heading?'# ':'')+'Next','\n'+marker+'\n'+(heading?'# ':'')+'Next');
  }
  if(op==='lines' && label==='Prev') return put('PrevA\nB');
  if(op==='table' && label==='Prev') return put('Prev\n\n| a | b |\n| --- | --- |\n| c | d |\n');
  return source;
}
async function perform(op:string) {
  if(op==='ime') await ime();
  else if(op==='all') await key('Control+a','x');
  else if(op==='paste' || op==='lines' || op==='table') await paste(op==='paste'?'AB':op==='lines'?'A\nB':'a\tb\nc\td');
  else await key(op);
}

for(const place of places) test('model · '+place,async t=>{
  const failures:string[]=[];
  let count=0;
  for(const [label,pos] of positions) for(const op of operations) {
    const heading=(count+places.indexOf(place)+positions.findIndex(x=>x[0]===label && x[1]===pos))%2===0;
    const payload=payloads[(Math.floor(count/2)+places.indexOf(place)+Math.floor(count/operations.length))%payloads.length];
    const source=heading?'Prev\n# Fold\n'+payload+'\n# Next':'Prev\n- Fold\n  - Secret\nNext';
    const owners=heading && payload.startsWith('##')?['Inner','Fold']:['Fold'];
    count++;
    try {
      await setup(source,label,pos,place,owners);
      const text=expected(source,label,pos,op,heading);
      await perform(op);
      await checkHistory(source,text);
      await probe(text);
    } catch(error) {
      failures.push([label,pos,op,heading?'heading':'bullet',String(error).slice(0,230)].join(' '));
    }
  }
  t.diagnostic(count+' cases');
  assert.equal(failures.length,0,failures.join('\n'));
});

const toggle = (label:string) => page.evaluate(name=>(window as any).t.fold(name),label);
for (const place of places) {
  test('collapse, undo and redo inside a nested branch · '+place,async()=>{
    const source='Top\n- Fold\n  - Inner\n    - Secret\nNext';
    await setup(source,'Secret',6,place,[]);
    await key('x');
    assert.equal(await file(),source.replace('Secret','Secretx'));
    await toggle('Inner');
    await toggle('Fold');
    await key('Control+z');
    assert.equal(await file(),source);
    assert.ok(await visible('Secret'));
    await toggle('Fold');
    await key('Control+y');
    await key('q');
    assert.equal(await file(),source.replace('Secret','Secretxq'));
    await toggle('Fold');
    await key('r');
    assert.equal(await file(),source.replace('Secret','Secretxq').replace('Fold','Foldr'));
  });
  test('outside indent reveals the same caret · '+place,async()=>{
    const text=body.replace('Next','- Next');
    await setup(text,'Next',4,place);
    await page.evaluate(()=>{const t=(window as any).t;t.outside(t.file().replace('- Next','  - Next'));});
    await page.waitForFunction(()=>(window as any).t.line('Secret'),null,{timeout:3000});
    await key('x');
    assert.equal(await file(),text.replace('- Next','  - Nextx'));
  });
  test('crossing actions preserve exact bytes · '+place,async t=>{
    const actions=['Control+b','Control+.','Control+1','Tab','Shift+Tab','Alt+ArrowUp','Alt+ArrowDown',
      'Shift+Enter','Control+Delete','Control+Backspace','ime','lines','table','x','Control+x','Delete'];
    for(const [i,op] of actions.entries()){
      const source='Top\n- Fold\n  - Secret\n- Next\n  - Private\nTail';
      const backward=i%2===1;
      await setup(source,backward?'Next':'Fold',backward?0:4,place,['Next','Fold']);
      await key(backward?'Shift+ArrowLeft':'Shift+ArrowRight');
      await perform(op);
      assert.equal(await file(),source,op);
      assert.equal(await visible('Secret'),true,op);
      assert.ok(await visible('Next'),op);
      assert.ok(await visible('Fold'),op);
      await key('End');
      await probe(source);
    }
    t.diagnostic(actions.length+' cases');
  });
}
test('a whole section moves with its table, code, picture and linked task',async()=>{
  const branch='# Fold\n## Inner\nSecret\n\n| A | B |\n| --- | --- |\n| C | D |\n\n```ts\ncode\n```\n![[MI/첨부/picture.png]]\n- [ ] Work [[T-0513]]';
  const source=branch+'\n# Next\nTail';
  await setup(source,'Fold',4,'note',['Inner','Fold']);
  await key('Alt+ArrowDown');
  await checkHistory(source,'# Next\nTail\n'+branch);
  assert.equal(await visible('Inner'),false);
  await page.evaluate(()=>(window as any).t.reopen());
  assert.equal(await visible('Inner'),false);
  await toggle('Fold');
  assert.equal(await visible('Inner'),true);
  assert.equal(await visible('Secret'),false);
});
test('ordinary English triple click does not include the next newline',async()=>{
  await setup('Top\nMiddle\nNext','Middle',3,'note',[]);
  await page.getByText('Middle',{exact:true}).click({clickCount:3});
  await key('x');
  await checkHistory('Top\nMiddle\nNext','Top\nx\nNext');
});
test('two live panes keep separate caret positions on refresh',async()=>{
  await setup(body.replace('Next','- Next'),'Next',4);
  await page.evaluate(async()=>{
    const t=(window as any).t;
    await t.second();
    const panes=document.querySelectorAll('.le');
    panes[1].querySelector<HTMLButtonElement>('.le-f.closed')!.click();
    const row=Array.from(panes[1].querySelectorAll('.le-t')).find(e=>e.textContent==='Next')!;
    (panes[1] as HTMLElement).focus();
    getSelection()!.collapse(row.firstChild!,4);
  });
  await key('Tab');
  await page.evaluate(async()=>{
    const t=(window as any).t;
    t.at('Next',4);
    await t.flushSecond();
  });
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('#host .le-t')).some(e=>e.textContent==='Secret'),null,{timeout:3000});
  await key('q');
  assert.equal(await file(),body.replace('Next','  - Nextq'));
});

test('boundary navigation at the very top and bottom never enters the fold badge',async()=>{
  for(const place of places) for(const op of ['Home','End','ArrowLeft','ArrowRight','Control+Home','Control+End']) {
    const source='# Fold\n## Inner\nSecret';
    const start=op==='ArrowLeft' || op.endsWith('Home');
    await setup(source,'Fold',start?0:4,place,['Inner','Fold']);
    await key(op,'q');
    await checkHistory(source,source.replace('Fold',start?'qFold':'Foldq'));
    assert.equal(await visible('Secret'),false);
  }
});
test('drag across a fold reveals it before moving any rows',async()=>{
  const text='- Prev\n- Fold\n  - Secret\n- Next\n- Tail';
  for (const [from,to] of [['Prev','Next'],['Fold','Tail'],['Tail','Fold']]) {
    await setup(text,from,0);
    const row=(name:string)=>page.locator('.le-l').filter({hasText:name}).first();
    await row('Next').evaluate(el=>el.scrollIntoView({block:'center'}));
    const grip=(await row(from).locator('.le-m').boundingBox())!;
    const target=(await row(to).boundingBox())!;
    await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);
    await page.mouse.down();
    await page.mouse.move(target.x+target.width/2,target.y+target.height*.25,{steps:3});
    await page.mouse.up();
    assert.equal(await file(),text);
    assert.ok(await visible('Secret'),from+' to '+to);
    await probe(text);
  }
});
test('column move from a folded owner and into a folded tail requires a retry',async()=>{
  await setup('- Fold\n  - Secret','Fold',4,'columns');
  await key('Control+Alt+ArrowLeft');
  assert.equal(await file(),'- Fold\n  - Secret');
  assert.ok(await visible('Secret'));
  await toggle('Fold');
  await page.evaluate(()=>(window as any).t.at('Left',4));
  await key('Control+Alt+ArrowRight');
  assert.equal(await file(),'- Fold\n  - Secret');
  assert.ok(await visible('Secret'));
});
test('shortcuts beside folds keep their literal undo step',async()=>{
  for(const place of places) for(const [input,output,literal] of [
    ['# ','# ','\\# '],['- ','- ','\\- '],['> ','> ','\\> '],
    ['---','\n***\n','\\---'],['https://example.test ','[https://example.test](https://example.test) ','https://example.test '],
  ]) {
    const source='Prev\n\n- Fold\n  - Secret\nNext';
    await setup(source,'Prev',4,place);
    await key('ArrowDown');
    await page.keyboard.type(input);
    if(input==='---') await key('Enter');
    const changed=source.replace('\n\n','\n'+output+'\n');
    await checkHistory(source.replace('\n\n','\n'+literal+'\n'),changed);
    assert.equal(await visible('Secret'),false);
  }
});

test('outline jump opens only the path to its target and persists it',async()=>{
  const text='# Fold\n## Inner\n### Target\nSecret\n# Next\nPrivate';
  await setup(text,'Fold',2,'columns',['Inner','Fold','Next']);
  await page.locator('.mi-toc-rail [data-toc-id][title=Target]').evaluate(el=>(el as HTMLElement).click());
  await key('x');
  assert.equal(await file(),text.replace('Target','xTarget'));
  await page.evaluate(()=>(window as any).t.reopen());
  assert.equal(await visible('xTarget'),true);
  assert.equal(await visible('Private'),false);
});
test('renaming a heading to a duplicate then undo, redo and reopen keeps its own children',async()=>{
  const source='# Fold\nSecret\n# Foldx\nPrivate';
  await setup(source);
  await key('x');
  assert.equal(await file(),source.replace('Fold','Foldx'));
  for(const k of ['Control+z','Control+y']) {
    await key(k);
    assert.equal(await file(),k==='Control+z'?source:source.replace('Fold','Foldx'));
    assert.equal(await visible('Secret'),false,k);
    assert.equal(await visible('Private'),true,k);
  }
  await page.evaluate(()=>(window as any).t.reopen());
  assert.equal(await visible('Secret'),false);
  assert.equal(await visible('Private'),true);
});
test('outside reorder keeps a unique caret row with its own text',async()=>{
  await setup(body,'Next',4);
  const moved='Top\nNext\n- Fold\n  - Secret';
  await page.evaluate(text=>(window as any).t.outside(text),prefix+moved);
  await page.waitForFunction(()=>document.querySelectorAll('.le-t')[1]?.textContent==='Next',null,{timeout:3000});
  await key('x');
  assert.equal(await file(),moved.replace('Next','Nextx'));
  assert.equal(await visible('Secret'),false);
});

test('renaming a visible sibling cannot steal the saved fold',async()=>{
  const source='# Fold\nPublic\n# Foldx\nSecret';
  await setup(source,'Fold',4,'note',['Foldx']);
  await key('x');
  assert.equal(await file(),source.replace('Fold','Foldx'));
  await page.evaluate(()=>(window as any).t.reopen());
  assert.equal(await visible('Public'),true);
  assert.equal(await visible('Secret'),false);
});

test('a fold button in another column cannot redirect typing',async()=>{
  await setup(body,'Left',4,'columns',[]);
  await toggle('Fold');
  await key('x');
  const disk = await page.evaluate(async()=>{const t=(window as any).t;await t.flush();return t.file();});
  assert.equal(disk,prefix.replace('Left','Leftx')+body);
});
