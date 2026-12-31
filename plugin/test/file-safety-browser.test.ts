import assert from 'node:assert/strict';
import { serializeExcelTable } from '../src/editor/excel/bridge.js';
import { NOTE, scenario } from './editor-bughunt-helper';

scenario('a rename during the opening read follows the original id',NOTE,'가나다\n',async e=>{
  const next='MI/노트/다음.md';
  await e.p.evaluate(async next=>{
    const t=(window as any).t, read=t.data.read;
    t.data.read=async (path:string)=>{
      t.data.read=read;
      t.move(next);
      t.outside('---\nmi_id: N-2\n---\n다른 글');
      return read(path);
    };
    await t.reopen();
  },next);
  await e.row('가나다','End');
  await e.p.keyboard.type('x');
  await e.p.evaluate(()=>(window as any).t.flush());
  assert.match(await e.p.evaluate(path=>(window as any).t.read(path),next),/가나다x/);
  assert.match(await e.p.evaluate(()=>(window as any).t.file()),/N-2\n---\n다른 글$/);
});

scenario('a live composition follows two moves with the old name reused',NOTE,'ABCD\n',async e=>{
  await e.row('ABCD','Home');
  await e.keys('ArrowRight','ArrowRight');
  await e.p.keyboard.type('x');
  await e.cdp.send('Input.imeSetComposition',{text:'ㅎ',selectionStart:1,selectionEnd:1});
  const end='MI/노트/새 폴더/끝.md';
  await e.p.evaluate(end=>{
    const t=(window as any).t;
    t.move('MI/노트/중간.md');
    t.outside('---\nmi_id: N-2\n---\n다른 글');
    t.move(end);
  },end);
  await e.cdp.send('Input.insertText',{text:'한'});
  await e.p.keyboard.type('y');
  await e.p.evaluate(()=>(window as any).t.flush());
  assert.match(await e.p.evaluate(path=>(window as any).t.read(path),end),/ABx한yCD/);
  assert.match(await e.p.evaluate(()=>(window as any).t.file()),/N-2\n---\n다른 글$/);
});

const cell=(displayText:string)=>({displayText,value:null});
const grid=(change='')=>'앞\n'+serializeExcelTable({
  version:1,id:'T',columns:change==='move'?['C2','C']:['C','C2'],
  rows:[
    ...(change==='move'?[{id:'new',cells:[cell('first'),cell('second')]}]:[]),
    {id:change==='gone'?'other':'R',cells:change==='move'?[cell('other'),cell('abcd')]:[cell('abcd'),cell('other')]},
  ],
},'\n')+'\n뒤\n';
for (const change of ['outside','move','gone','conflict']) {
  scenario('Excel F2 keeps the value and caret across '+change,NOTE,grid(),async e=>{
    await e.p.locator('[data-excel-id] td').first().focus();
    await e.keys('F2');
    const field=e.p.locator('.note-excel-field');
    if (change!=='outside') {
      await e.keys('Home','ArrowRight','ArrowRight');
      await e.p.keyboard.type('X');
    }
    const next=grid(change).replace('앞','수정').replace('abcd',change==='conflict'?'변경':'abcd');
    await e.p.evaluate(next=>{
      const t=(window as any).t;
      t.outside(t.file().split('앞')[0]+next);
    },next);
    await e.p.waitForTimeout(300);
    await e.p.keyboard.type('Y');
    assert.equal(await field.inputValue(),change==='outside'?'abcdY':'abXYcd');
    if (change==='gone' || change==='conflict') {
      assert.match(await e.p.locator('.col-root').innerText(),change==='gone'?/칸.*(사라|없|찾)/:/다른 곳에서 칸/);
      await e.keys('Enter');
      assert.equal(await field.inputValue(),'abXYcd');
      assert.equal(await e.file(),next);
      await e.keys('Escape');
      await e.p.waitForFunction(()=>document.querySelector('.le')?.textContent?.includes('수정'));
      assert.equal(await e.file(),next);
      return;
    }
    await e.keys('Enter');
    const file=await e.file();
    assert.match(file,change==='outside'?/abcdY/:/abXYcd/);
    assert.match(file,/수정/);
    if (change==='move') assert.match(file,/first[\s\S]+second[\s\S]+other[\s\S]+abXYcd/);
  });
}
