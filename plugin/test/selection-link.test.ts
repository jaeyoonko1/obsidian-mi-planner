import assert from 'node:assert/strict';
import { JOURNAL, NOTE, scenario } from './editor-bughunt-helper';

for (const path of [NOTE,JOURNAL]) scenario('Ctrl+K uses only the live selection in '+path,path,'앞 시험 뒤\n다음',async e=>{
  const {p}=e;
  const initial=await p.evaluate(path=>{
    const {bundle,t} = window as any;
    t.actions=[];
    t.ctx.action=(id:string)=>t.actions.push(id);
    t.ctx.notify=(message:string)=>t.message=message;
    t.settings=bundle.readSettings({});
    if (path.includes('일지')) {
      const before=t.file();
      t.data.undo=async (key:string)=>{ if(key===path) t.outside(before); };
    }
    bundle.registerRibbon(t.ctx,()=>t.settings,async()=>{});
    window.addEventListener('keydown',event=>bundle.routePaletteKey(event,t.ctx),true);
    return t.settings.linkSelection;
  },path);
  assert.equal(initial,false);
  const actions=()=>p.evaluate(()=>(window as any).t.actions);
  await e.row('앞 시험 뒤','Home');
  await e.keys('ArrowRight','ArrowRight','Shift+ArrowRight','Shift+ArrowRight','Control+k');
  assert.deepEqual(await actions(),['palette']);
  await p.evaluate(()=>{
    const {bundle,t}=window as any;
    t.settings=bundle.readSettings({linkSelection:true});
    for (const guard of [{isComposing:true},{keyCode:229},{repeat:true}]) {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{
        ...guard,key:'k',code:'KeyK',ctrlKey:true,bubbles:true,cancelable:true,
      }));
    }
  });
  assert.deepEqual(await actions(),['palette']);
  await e.keys('Control+Space','Control+k');
  assert.deepEqual(await actions(),['palette','palette']);
  assert.equal(await e.file(),'앞 [[시험]] 뒤\n다음');
  await e.keys('Control+k');
  assert.deepEqual(await actions(),['palette','palette','palette']);
  await e.keys('Control+z');
  assert.equal(await e.file(),'앞 시험 뒤\n다음');
  await e.keys('Control+Home','Control+Shift+End','Control+k');
  assert.match(await p.evaluate(()=>(window as any).t.message),/한 줄/);
  assert.equal(await e.file(),'앞 시험 뒤\n다음');
});
