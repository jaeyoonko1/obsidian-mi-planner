import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';

test('note issue picker groups and escapes options and describes both actions', async t => {
  const load = createRequire(resolve('package.json'));
  const { build } = load('esbuild') as typeof import('esbuild');
  const { chromium } = load('playwright') as typeof import('playwright');
  const bundle = await build({
    entryPoints:['src/views/issuePicker.ts'], bundle:true, platform:'browser', globalName:'mi',
    external:['obsidian','node:*','../editor/LineEditor'], write:false,
  });
  const browser = await chromium.launch({channel:'msedge'});
  t.after(() => browser.close());
  const p = await browser.newPage({offline:true});
  await p.addScriptTag({content:`window.require = () => ({Modal:class {},PluginSettingTab:class {}});
    ${bundle.outputFiles[0].text}
    const fresh = {kind:'new',title:'<img src=x> & "글"'};
    const old = {kind:'issue',group:'최근 이슈',title:'<b>제목</b>',issue:{id:'T-0100',status:'doing',due:'2026-12-31'}};
    document.body.innerHTML = mi.pickerRows([fresh,old,old],1,'opt-','2026-12-31',()=>3)
      + '<footer></footer>';
    window.foot = (choice,mode)=>document.querySelector('footer').innerHTML =
      mi.pickerFoot([fresh,old,{...fresh,disabled:true,title:''}][choice],'tomorrow',mode,'T-0101');
  `});
  assert.equal(await p.locator('[role=option]').count(),3);
  assert.equal(await p.locator('[aria-selected=true]').getAttribute('data-option'),'1');
  assert.equal(await p.locator('#opt-1 .mi-ring[data-status=doing]').getAttribute('data-tone'),'3');
  assert.equal(await p.getByText('최근 이슈',{exact:true}).count(),1);
  assert.equal(await p.locator('img,b').count(),0);
  assert.match(await p.locator('#opt-0').innerText(),/새 이슈.*<img src=x> & "글"/);
  assert.match(await p.locator('#opt-1').textContent() ?? '',/T-0100.*<b>제목<\/b>.*납기 오늘/);
  assert.deepEqual(await p.evaluate(`['2027-01-01','2027-01-02','2026-12-30','2026-01-01','2027-09-01','2025-12-30']
    .map(planned=>mi.issueWhen({planned},'2026-12-31'))`),
    ['할 날 내일','할 날 1/2','할 날 12/30','할 날 1/1','할 날 2027/9/1','할 날 2025/12/30']);
  await p.evaluate(`document.querySelector('#opt-0').outerHTML = mi.pickerRows([{...fresh,
    fields:{due:'2027-01-02',requester:'<이름>',labels:['라벨'],mark:'urgent'}}],0,'opt-','2026-12-31',()=>0)`);
  assert.equal(await p.locator('#opt-0 .mi-issue-meta').textContent(),'납기 1/2 · <이름> · #라벨 · !');
  for (const mode of ['link','insert']) {
    await p.evaluate(`document.querySelector('footer').innerHTML = mi.pickerFoot(
      {...fresh,disabled:true,error:'에픽을 찾을 수 없어요. <확인>'},'today','${mode}','T-0101')`);
    assert.match(await p.locator('footer').innerText(),/에픽을 찾을 수 없어요\. <확인>/);
    assert.ok(await p.locator('[data-commit]').isDisabled());
    await p.evaluate(`foot(0,'${mode}')`);
    assert.match(await p.locator('footer').innerText(),/T-0101 · 할 날/);
    assert.equal(await p.locator('[data-day]').count(),3);
    assert.equal(await p.locator('[aria-pressed=true]').innerText(),'내일');
    assert.ok((await p.locator('[data-commit]').innerText()).includes(mode === 'link' ? '만들고 연결' : '만들고 넣기'));
    await p.evaluate(`foot(1,'${mode}')`);
    assert.equal(await p.locator('[data-day]').count(),0);
    assert.ok((await p.locator('footer').innerText()).includes(mode === 'link' ? '이 노트에 T-0100 연결' : '이 줄에 T-0100 넣기'));
    assert.ok((await p.locator('[data-commit]').innerText()).includes(mode === 'link' ? '연결' : '글에 넣기'));
  }
  await p.evaluate("foot(2,'link')");
  assert.match(await p.locator('footer').innerText(),/제목을 치면 만들거나 찾아요/);
  assert.ok(await p.locator('[data-commit]').isDisabled());
});
