import assert from 'node:assert/strict';
import type { Page } from '@playwright/test';

export async function pptTextCases(page: Page, check: (name:string, run:()=>Promise<void>)=>Promise<unknown>, saved:(n?:number)=>Promise<string>) {
  const slide = page.locator('.pptx-canvas .pptx-slide');
  const key = (key:string)=>page.keyboard.press(key);
  const title = slide.locator('[data-editable="1"]').first();
  const cell = (r:number,c:number)=>slide.locator(`[data-cell-row="${r}"][data-cell-col="${c}"]`);
  const table = ()=>page.locator('.pptx-thumb').nth(3).click();
  await check('G-21 · 입력 커서의 굵게는 다른 셀을 바꾸지 않는다',async ()=>{
    await table();
    await cell(0,2).locator('[data-run]').first().click();
    await key('Control+End');
    const cells = ()=>page.evaluate(()=>Array.from(window.officeView.context().slide.shapes.find(s=>s.kind==='table').source.querySelectorAll('tc'),tc=>tc.outerHTML));
    const before = await cells();
    await key('Control+b');
    assert.equal((await cells())[0],before[0],'다른 셀의 XML 변경');
    assert.deepEqual(await cells(),before);
    await page.keyboard.insertText('Z');
    await key('Control+s');
    assert.match(await saved(4),/<a:rPr[^>]*b="0"[^>]*\/><a:t>Z<\/a:t>/);
    assert.equal((await cells())[0],before[0]);
  });
  const start = async () => { await title.dblclick(); await key('Control+Home'); };
  const home = async () => { await page.locator('.pptx-ribbon-tab').filter({hasText:'홈'}).click(); };
  const active = slide.locator('[contenteditable=true]');
  const xml = ()=>page.evaluate(()=>window.officeView.context().slide.shapes.find(s=>s.kind==='shape' && s.text?.source && s.placeholder?.toLowerCase().includes('title')).text.source.outerHTML);
  await check('G-21 · 선택한 셀 범위만 변경',async ()=>{
    await table();
    await cell(0,0).click();
    await cell(0,1).click({modifiers:['Shift']});
    const cells = ()=>page.evaluate(()=>Array.from(window.officeView.context().slide.shapes.find(s=>s.kind==='table').source.querySelectorAll('tc'),tc=>tc.outerHTML));
    const before = await cells();
    await key('Control+i');
    const after = await cells();
    assert.notEqual(after[0],before[0]);
    assert.notEqual(after[1],before[1]);
    assert.deepEqual(after.slice(2),before.slice(2));
  });
  await check('G-21·22 · 단어, 선택 글자, 커서 단락과 리본',async ()=>{
    await home(); await start();
    const bold = page.locator('.pptx-ribbon-btn:has([data-icon=bold])');
    await key('ArrowRight');
    await page.waitForFunction(()=>document.querySelector('.pptx-ribbon-btn:has([data-icon=bold])')?.classList.contains('is-active'));
    await key('Control+u');
    assert.match(await xml(),/u="sng"[^>]*\/><a:t>abc<\/a:t>.*u="sng"[^>]*\/><a:t>def<\/a:t>/);
    await key('Control+End');
    await page.waitForFunction(()=>!document.querySelector('.pptx-ribbon-btn:has([data-icon=bold])')?.classList.contains('is-active'));
    assert.equal(await bold.count(),1);
    await key('Shift+ArrowLeft'); await key('Control+b');
    assert.match(await xml(),/<a:t>gh<\/a:t>.*b="1".*<a:t>i<\/a:t>/);
    await page.locator('.pptx-ribbon-btn:has([data-icon=align-center])').click();
    assert.match(await xml(),/algn="l".*<a:pPr algn="ctr"/);
  });
  await check('G-37 · 이동, 병합, 탭 문자, 마지막 행과 실행 취소',async ()=>{
    await table();
    const merged = slide.locator('td[rowspan="2"]').first();
    await merged.click(); await key('Tab');
    const selected = ()=>page.evaluate(()=>window.getSelection()?.toString());
    assert.equal(await selected(),await active.textContent());
    await key('Shift+Tab');
    assert.equal(await merged.locator('[contenteditable=true]').count(),1);
    await cell(0,0).click(); await key('Control+End'); await key('ArrowDown');
    assert.equal(await cell(1,0).locator('[contenteditable=true]').count(),1);
    await key('ArrowLeft'); await key('Control+Home'); await key('ArrowUp');
    assert.equal(await cell(0,0).locator('[contenteditable=true]').count(),1);
    await key('Control+End'); await key('Control+Tab');
    assert.match(await active.textContent() ?? '',/\t$/);
    const rows = slide.locator('tr');
    const count = await rows.count();
    await slide.locator('td').last().click(); await key('Tab');
    assert.equal(await rows.count(),count+1);
    assert.equal(await cell(count,0).locator('[contenteditable=true]').count(),1);
    await key('Control+z');
    assert.equal(await rows.count(),count);
  });
  await check('G-26·27 · 목록 자동 전환, 취소, 들여쓰기, 이동과 종료',async ()=>{
    await start(); await key('Control+a'); await page.keyboard.type('1) ');
    assert.match(await xml(),/buAutoNum type="arabicParenR"/);
    await key('Control+z');
    assert.equal((await title.textContent())?.replace(/\u00a0/g,' '),'1) ');
    await key('Control+y'); await page.keyboard.insertText('item');
    await key('Enter'); await key('Tab');
    assert.match(await xml(),/lvl="1"/);
    await key('Shift+Tab'); await key('Enter');
    assert.match(await xml(),/buNone/);
    await page.keyboard.insertText('other'); await key('Alt+Shift+ArrowUp');
    assert.deepEqual(await title.locator('.pptx-runs').allTextContents(),['other','item']);
    await key('Alt+Shift+ArrowRight');
    assert.match(await xml(),/lvl="1"/);
    await key('Alt+Shift+ArrowLeft'); await key('Alt+Shift+ArrowDown');
    await key('Control+Home'); await key('Backspace');
    assert.equal(await active.count(),1);
    assert.equal(await title.locator('.pptx-bullet').count(),0);
    assert.deepEqual(await title.locator('.pptx-runs').allTextContents(),['item','other']);
  });
  await check('G-31 · 입력과 서식의 실행 취소, 다시 실행',async ()=>{
    await home(); await start(); await key('Control+End');
    await page.keyboard.insertText('X'); await key('Shift+ArrowLeft'); await key('Control+b');
    await key('Control+End'); await page.keyboard.insertText('Y');
    await page.locator('.pptx-ribbon-btn:has([data-icon=undo-2])').click();
    assert.equal(await title.textContent(),'abcdefghiX');
    await key('Control+z');
    assert.match(await xml(),/<a:t>ghiX<\/a:t>/);
    await key('Control+z');
    assert.equal(await title.textContent(),'abcdefghi');
    await key('Control+y'); await key('Control+y'); await key('Control+y');
    assert.equal(await active.textContent(),'abcdefghiXY');
  });
  await check('G-23·35 · 줄바꿈, 새 단락과 틀 이동',async ()=>{
    await start(); await key('ArrowRight'); await key('Shift+Enter');
    await page.keyboard.insertText('soft'); await key('Enter'); await page.keyboard.insertText('hard');
    await key('Control+s');
    const first = (await saved()).match(/<p:txBody>[\s\S]*?<\/p:txBody>/)![0];
    assert.match(first,/<a:t>a<\/a:t>.*<a:br.*soft.*<\/a:p><a:p>.*hardbc/);
    await start(); await key('Control+Enter');
    assert.equal(await slide.locator('[data-placeholder=body] [contenteditable=true]').count(),1);
    await key('Control+Enter');
    assert.equal(await page.locator('.pptx-thumb').count(),6);
    assert.equal(await active.count(),1);
  });
  await check('G-23·31 · 입력 서식을 이어 쓰고 한 번에 취소',async ()=>{
    await start(); await key('Control+End'); await key('Control+b');
    await page.keyboard.type('XYZ');
    assert.equal(await active.textContent(),'abcdefghiXYZ');
    await key('Control+z');
    assert.equal(await active.textContent(),'abcdefghi');
    await key('Control+y'); await key('Control+s');
    assert.match(await xml(),/b="1"[^>]*\/><a:t>XYZ<\/a:t>/);
  });
  await check('G-23 · 경계 왼쪽과 빈 단락 서식',async ()=>{
    await start();
    for (let i=0;i<3;i++) await key('ArrowRight');
    await page.keyboard.insertText('L'); await key('Control+s');
    assert.match(await xml(),/b="1"[^>]*\/><a:t>abcL<\/a:t>/);
    await start(); await key('End'); await key('Enter'); await key('Enter');
    await page.keyboard.insertText('next'); await key('Control+s');
    assert.match(await xml(),/i="1"[^>]*\/><a:t>next<\/a:t>/);
  });
  await check('G-21 · 크기 선택과 한글 조합은 한 셀에 남는다',async ()=>{
    await table(); await cell(0,2).click(); await key('Control+End'); await home();
    const size = page.locator('.pptx-ribbon-select[aria-label="글꼴 크기"]');
    await size.focus();
    await size.fill('10.5');
    await page.evaluate(() => window.officeView.ribbon.updateText());
    assert.equal(await size.inputValue(), '10.5');
    await page.getByRole('option',{name:'10.5',exact:true}).click();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition',{text:'한',selectionStart:1,selectionEnd:1});
    await active.evaluate(box=>box.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,keyCode:229,isComposing:true})));
    await cdp.send('Input.insertText',{text:'한'});
    await cdp.detach();
    await key('Control+s');
    assert.match(await saved(4),/sz="1050"[^>]*\/><a:t>한<\/a:t>/);
  });
  await check('G-26 · 기호와 번호 여섯 가지',async ()=>{
    for (const [text,kind] of [['* ','buChar'],['- ','buChar'],['> ','buChar'],['1. ','arabicPeriod'],['1) ','arabicParenR'],['a. ','alphaLcPeriod']]) {
      await start(); await key('Control+a'); await page.keyboard.type(text);
      assert.ok((await xml()).includes(kind),text + await xml());
      assert.equal(await active.locator('.pptx-bullet').count(),1);
      await key('Backspace'); await key('Escape');
    }
  });
  await check('G-31 · 다음 입력 서식도 한 명령씩 되돌린다',async ()=>{
    await start(); await key('Control+End');
    const state = ()=>page.evaluate(()=>window.officeTest.textState(window.officeView.context()));
    await key('Control+b'); await key('Control+i');
    assert.equal((await state()).italic,true);
    await key('Control+z');
    assert.equal((await state()).bold,true);
    assert.equal((await state()).italic,false);
    await key('Control+y');
    assert.equal((await state()).italic,true);
  });
  await check('묶음 A 명령 · 크기 단계, 첨자, 초기화와 단락 맞춤',async ()=>{
    await start(); await key('Shift+ArrowRight');
    const run = (action:string)=>page.evaluate(action=>{
      const api = window.officeTest;
      window.officeView.run(ctx=>{
        if (action==='reset') return api.clearTextFormat(ctx);
        if (action==='align') return api.alignParagraph(ctx,'r');
        if (action==='up' || action==='down') return api.stepFontSize(ctx,action==='up'?1:-1);
        return api.applyTextFormat(ctx,action==='size'?{size:10}:{baseline:Number(action)},action);
      });
      return api.textState(window.officeView.context());
    },action);
    assert.equal((await run('size')).size,10);
    assert.equal((await run('up')).size,10.5);
    assert.equal((await run('up')).size,11);
    assert.equal((await run('down')).size,10.5);
    for (const value of [30000,-25000,0]) assert.equal((await run(String(value))).baseline,value);
    assert.equal((await run('align')).align,'right');
    await run('reset');
    assert.match(await xml(),/<a:rPr\/><a:t>a<\/a:t>.*b="1".*<a:t>bc<\/a:t>/);
    await key('Control+z');
    assert.match(await xml(),/sz="1050" baseline="0"/);
  });
}
