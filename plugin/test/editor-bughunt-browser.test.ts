// 0.8.20(f9b88876)에서 실패하는 시험. plugin/test/ 에 넣고 npm test 로 실행한다. 모든 글은 지어낸 것이다.
// 기본은 Edge다. 다른 Chromium은 MI_BROWSER=/경로/chrome 으로 지정한다.
import assert from 'node:assert/strict';
import { fold, JOURNAL, NOTE, scenario } from './editor-bughunt-helper';

scenario('a pane moved to another document accepts keys in its new window',NOTE,'first\nlast',async e=>{
  await e.p.evaluate(()=>{
    const frame=document.createElement('iframe');
    document.body.append(frame);
    frame.contentDocument!.body.append(document.querySelector('main')!);
  });
  const row=e.p.frameLocator('iframe').locator('.le-t').last();
  await row.click();
  await e.keys('End');
  await e.p.keyboard.insertText(' new');
  assert.equal(await row.textContent(),'last new');
  assert.equal(await e.file(),'first\nlast new');
});

scenario('safe edit · queued column input after undo and escape never throws',NOTE,'왼쪽\n<!-- column -->\n오른쪽',async e=>{
  const errors:string[]=[];
  e.p.on('pageerror',error=>errors.push(error.message));
  e.p.on('console',message=>{ if(message.type()==='error') errors.push(message.text()); });
  await e.row('오른쪽','End');
  await e.p.evaluate(()=>(window as any).t.hold());
  await e.p.keyboard.type('vv');
  await e.keys('Control+z','Tab','Control+Home');
  await e.p.keyboard.insertText('한');
  await e.keys('Control+z','Backspace','Escape','End');
  await e.p.evaluate(()=>(window as any).t.release());
  const disk=await e.file();
  assert.deepEqual(errors,[]);
  assert.ok(disk.startsWith('왼쪽\n<!-- column -->\n'));
  assert.equal((await e.seen()).replace(/\n/g,''),disk.replace('<!-- column -->','').replace(/\n/g,''));
});

scenario('safe edit · a queued keystroke in the other column survives loss of the DOM range',NOTE,'왼쪽\n<!-- column -->\n오른쪽',async e=>{
  await e.row('왼쪽','End');
  await e.p.evaluate(()=>(window as any).t.hold());
  await e.p.keyboard.type('vv');
  await e.keys('Control+z');
  await e.row('오른쪽','End');
  await e.p.keyboard.insertText('한');
  await e.p.evaluate(()=>{
    document.getSelection()!.removeAllRanges();
    (window as any).t.release();
  });
  assert.equal(await e.file(),'왼쪽\n<!-- column -->\n오른쪽한');
});

scenario('safe edit · delayed layout undo cannot take the new field caret',NOTE,'원본',async e=>{
  await e.row('원본','End');
  await e.p.locator('.col-bar [data-column-action=right]').click();
  await e.p.waitForFunction(()=>document.querySelectorAll('.col-cell').length===2);
  await e.row('원본','End');
  await e.p.evaluate(()=>(window as any).t.hold());
  await e.keys('Control+z');
  await e.p.evaluate(()=>{
    const field=document.body.appendChild(document.createElement('textarea'));
    field.id='next';field.value='다른 글';field.focus();field.setSelectionRange(1,2);
    (window as any).t.release();
  });
  assert.equal(await e.file(),'원본');
  assert.deepEqual(await e.p.evaluate(()=>{
    const next=document.querySelector<HTMLTextAreaElement>('#next')!;
    return [document.activeElement===next,next.value,next.selectionStart,next.selectionEnd];
  }),[true,'다른 글',1,2]);
});

scenario('safe edit · delayed column save leaves another editor focused',NOTE,'첫 글',async e=>{
  await e.row('첫 글','End');
  await e.p.evaluate(()=>(window as any).t.hold());
  await e.keys('Alt+Shift+ArrowRight');
  await e.p.evaluate(()=>{
    const next=document.body.appendChild(document.createElement('textarea'));
    next.id='next';next.value='다른 글';next.focus();next.setSelectionRange(1,2);
    (window as any).t.release();
  });
  assert.match(await e.file(),/<!-- column -->/);
  await e.p.keyboard.insertText('한');
  assert.equal(await e.p.locator('#next').inputValue(),'다한 글');
  assert.doesNotMatch(await e.file(),/한/);
});

scenario('safe edit · losing a selection while the other cell undoes keeps the queued letter',NOTE,'왼쪽\n<!-- column -->\n오른쪽',async e=>{
  await e.row('왼쪽','End');
  await e.p.evaluate(()=>(window as any).t.hold());
  await e.p.keyboard.type('vv');
  await e.row('오른쪽','End');
  await e.keys('Control+z');
  await e.p.keyboard.insertText('한');
  await e.p.evaluate(()=>{
    document.getSelection()!.removeAllRanges();
    (window as any).t.release();
  });
  assert.equal(await e.file(),'왼쪽\n<!-- column -->\n오른쪽한');
});

scenario('대조: 평소 입력과 한글 조합은 저장된다 (지금도 통과해야 한다)', NOTE, '1. 첫째\n2. 둘째\n', async e => {
  await e.row('첫째', 'End'); await e.p.keyboard.type('XYZ'); await e.korean();
  assert.match(await e.file(), /^1\. 첫째XYZ한글$/m);
});
scenario('문제 1: 접힌 목록 아래 줄을 합친 뒤 친 글이 남는다', NOTE, '- a\n  - 숨은\n보통 글\n', async e => {
  await fold(e, 'a'); await e.row('보통', 'Home'); await e.keys('Backspace');
  await e.p.keyboard.type('XYZ');
  assert.match(await e.file(), /XYZ/);
  assert.match(await e.seen(), /보통 글/);
});
scenario('문제 1: 접힌 목록 아래에서 Tab을 눌러도 줄이 보인다', NOTE, '- a\n  - 숨은\n- 다음 줄\n', async e => {
  await fold(e, 'a'); await e.row('다음', 'End'); await e.keys('Tab');
  assert.match(await e.seen(), /다음 줄/);
});
scenario('문제 1: 접힌 제목 아래 제목에서 백스페이스를 눌러도 글이 보인다', NOTE, '# A\n숨은 글\n# B 제목\n본문 글\n', async e => {
  await fold(e, 'A'); await e.row('B 제목', 'Home'); await e.keys('Backspace');
  const seen = await e.seen();
  assert.match(seen, /B 제목/); assert.match(seen, /본문 글/);
});
scenario('문제 3: 코드 블록을 잘라 붙여도 코드가 그대로다', NOTE, '앞\n```sh\n* x\n\tb\n1) y\n```\n끝\n', async e => {
  await e.row('앞', 'Home');
  const text = await e.p.evaluate(async () => {
    const s = getSelection()!, rows = document.querySelectorAll('.le-t');
    s.setBaseAndExtent(rows[0], 0, rows[rows.length - 1], rows[rows.length - 1].childNodes.length);
    const data = new DataTransfer();
    document.activeElement!.dispatchEvent(new ClipboardEvent('cut', { clipboardData: data, bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 50));
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData('text/plain');
  });
  assert.ok(text);
  assert.match(await e.file(), /```sh\n\* x\n\tb\n1\) y\n```/);
});
scenario('문제 5: 완료한 할 일 맨 앞에 목록을 붙여도 완료 표시가 남는다', NOTE, '- [x] 끝난 일\n끝\n', async e => {
  await e.row('끝난 일', 'Home'); await e.paste('- 가\n- 나');
  assert.match(await e.file(), /^- \[x\] .*끝난 일$/m);
});
scenario('문제 6: 일지 이슈 줄 맨 앞에 두 줄을 붙여도 이슈 줄의 제목이 남는다', JOURNAL, '- 가\n- [!] 첫 Lot 대응 준비 [[T-0513]]\n- 끝\n', async e => {
  await e.row('첫 Lot', 'Home'); await e.paste('첫 줄\n둘째 줄');
  assert.match(await e.file(), /둘째 줄/, '붙인 글이 저장되어야 한다');
  assert.equal(await e.p.evaluate(() => (window as any).t.title()), '첫 Lot 대응 준비');
  assert.match(await e.file(), /첫 Lot 대응 준비 \[\[T-0513\]\]/);
});
for (const [kind, body] of [['번호 목록', '1. 첫째\n2. 둘째\n3. 셋째\n'], ['할 일', '- [ ] 첫째\n- [ ] 둘째\n- [ ] 셋째\n']] as const) {
  for (const key of ['Shift+ArrowRight', 'Shift+ArrowDown']) {
    scenario('문제 7: ' + kind + ' 줄 끝에서 ' + key + '로 고르고 친 한글이 저장된다', NOTE, body, async e => {
      await e.row('첫째', 'End'); await e.keys(key); await e.korean();
      assert.match(await e.file(), /한글/);
    });
  }
}
scenario('문제 8: 표 칸을 고른 동안 위에 행이 끼어도 그 행을 지우지 않는다', NOTE, '앞\n| 이름 | 값 |\n| --- | --- |\n| 가 | 1 |\n| 나 | 2 |\n뒤\n', async e => {
  await e.p.locator('.note-table textarea').nth(4).click({ force: true }); await e.keys('F2');
  await e.p.evaluate(() => { const t = (window as any).t; t.outside(t.file().replace('| 가 | 1 |', '| 가 | 1 |\n| 다 | 3 |')); });
  await e.p.waitForTimeout(300);
  await e.p.keyboard.type('XYZ');
  const file = await e.file();
  assert.match(file, /\| 다 \| 3 \|/);
  assert.match(file, /나/);
});

scenario('Excel keeps a pending edit visible if its source changed before confirmation', NOTE, '앞\n끝\n', async e => {
  await e.p.evaluate(()=>{ crypto.randomUUID ??= ()=>'00000000-0000-4000-8000-000000000001'; });
  await e.row('앞','End');
  await e.p.locator('[data-xl=new]').evaluate(b=>(b as HTMLButtonElement).click());
  const grid = e.p.locator('[data-excel-id]').first();
  await grid.locator('td').first().focus();
  await e.keys('F2');
  const field = grid.locator('.note-excel-field');
  await field.fill('남길 글');
  await grid.evaluate(el=>{ (el as any)._source += '\n'; });
  await e.keys('Enter');
  assert.equal(await field.inputValue(),'남길 글');
});

scenario('F2 keeps the caret when only text outside the table changes', NOTE, '앞\n| 이름 | 값 |\n| --- | --- |\n| 가 | 1 |\n뒤\n', async e => {
  await e.p.locator('.note-table textarea').nth(2).click({ force:true }); await e.keys('F2');
  await e.p.evaluate(() => { const t = (window as any).t; t.outside(t.file().replace('앞','수정')); });
  await e.p.waitForTimeout(300);
  await e.p.keyboard.type('XYZ');
  assert.match(await e.file(), /가XYZ/);
});
scenario('Triple click and IME keep the next paragraph separate', NOTE, '앞 문단\n다음 문단\n', async e => {
  await e.p.locator('.le-t').first().click({clickCount:3});
  await e.korean();
  assert.equal(await e.file(), '한글\n다음 문단\n');
});
scenario('Enter replaces a selection starting inside code', NOTE, '```\nabc\n```\n끝글\n', async e => {
  await e.row('abc');
  await e.p.evaluate(() => {
    const rows = document.querySelectorAll('.le-t');
    getSelection()!.setBaseAndExtent(rows[0].firstChild!,1,rows[1].firstChild!,1);
  });
  await e.keys('Enter');
  assert.equal(await e.file(), '```\na\n```\n\n글\n');
});
scenario('A literal backtick before highlighted code preserves the code', NOTE, '==`code` 뒤 글==\n', async e => {
  await e.row('code','Home'); await e.p.keyboard.type('`');
  assert.equal(await e.seen(), '`code 뒤 글');
  assert.match(await e.file(), /`code` 뒤 글==/);
});
scenario('A copied column marker stays literal', NOTE, '앞\n끝\n', async e => {
  await e.row('앞','End');
  await e.p.evaluate(() => {
    const data = new DataTransfer();
    for (const type of ['text/plain','application/x-mi-lines']) data.setData(type,'\n<!-- column -->\n');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  });
  assert.match(await e.file(), /column/);
  assert.equal(await e.p.locator('.col-cell').count(),1);
});
scenario('Paste notice undo keeps subsequent paragraphs', NOTE, '앞\n끝\n', async e => {
  await e.row('앞','End'); await e.paste('가\t나\n다\t라');
  const undo = e.p.locator('.excel-chip button').filter({hasText:'되돌리기'});
  const button = await undo.elementHandle();
  await e.row('끝','End'); await e.keys('Enter'); await e.p.keyboard.type('XYZ');
  await button.evaluate(b=>(b as HTMLButtonElement).click());
  assert.match(await e.file(), /끝\nXYZ/);
  assert.doesNotMatch(await e.file(), /가/);
});

for (const key of ['X','Enter']) scenario('First key '+key+' goes to the end of the note',NOTE,'처음\n마지막\n',async e=>{
  await e.p.evaluate(key=>(window as any).t.resume(key),key);
  await e.p.keyboard.type('Y');
  assert.equal(await e.file(),'처음\n마지막'+(key==='Enter'?'\n':key)+'Y\n');
});
scenario('Deletion keeps the latest input and offers to save it as a new note',NOTE,'본문\n',async e=>{
  await e.row('본문','End');
  await e.p.keyboard.type('XYZ');
  await e.p.evaluate(()=>(window as any).t.remove());
  await e.p.waitForTimeout(300);
  assert.match(await e.seen(),/XYZ/);
  const recovery=e.p.getByRole('button',{name:'새 노트로 저장'});
  assert.equal(await recovery.isVisible(),true);
  assert.match(await e.p.locator('.le-compare:visible').innerText(),/XYZ/);
  await recovery.click();
  await e.p.waitForFunction(()=>(window as any).t.created());
  const copy = await e.p.evaluate(()=>(window as any).t.created());
  assert.match(copy,/본문XYZ/);
  assert.doesNotMatch(copy,/mi_id: N-1\b/);
});

scenario('safe edit · find and replace tracks a moved note instead of its old name',NOTE,'원본\n',async e=>{
  const next='MI/노트/옮김/시험.md';
  await e.p.evaluate(path=>(window as any).t.move(path),next);
  assert.equal(await e.p.evaluate(()=>(window as any).t.findPath()),next);
});

scenario('Live editor follows folder delete/create and saves subsequent typing',NOTE,'원본\n',async e=>{
  const next = 'MI/노트/다른/시험.md';
  await e.row('원본','End');
  await e.p.keyboard.type('XYZ');
  await e.p.evaluate(()=>(window as any).t.remove());
  await e.p.waitForFunction(()=>document.querySelector('.le-compare')?.textContent?.includes('XYZ'));
  await e.p.evaluate(path=>(window as any).t.move(path),next);
  await e.p.waitForFunction(path=>(window as any).t.read(path)?.includes('XYZ'),next);
  await e.row('원본','End'); await e.p.keyboard.type('ABC');
  await e.p.evaluate(()=>(window as any).t.flush());
  assert.match(await e.p.evaluate(path=>(window as any).t.read(path),next),/원본XYZABC/);
  assert.equal(await e.p.evaluate(()=>(window as any).t.file()),undefined);
});
scenario('A first key restores the prior caret instead of appending',NOTE,'가나다\n마지막\n',async e=>{
  await e.row('가나다','Home'); await e.keys('ArrowRight');
  await e.p.evaluate(()=>{ (document.activeElement as HTMLElement).blur(); (window as any).t.resume('Z'); });
  assert.equal(await e.file(),'가Z나다\n마지막\n');
});

scenario('formula shortcut cannot turn display math into a completed task',NOTE,'$$\nx + y\n$$\n끝',async e=>{
  await e.p.locator('.mi-math-preview').first().click();
  await e.keys('Control+Enter');
  assert.equal(await e.file(),'$$\nx + y\n$$\n끝');
});

scenario('formula shortcut preserves both inline TeX and surrounding text',NOTE,'글 $x+y$ 끝',async e=>{
  await e.row('글','Home');
  await e.keys('ArrowRight','ArrowRight','ArrowRight','ArrowRight','Control+Enter');
  assert.equal(await e.file(),'글 $x+y$ 끝');
});
