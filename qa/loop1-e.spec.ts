import { appendFile, cp, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { frontmatter, repo } from '../tools/vault-fixtures.mjs';
import { setup } from './auroraHarness';
import { closeTrustSettings, expect, journal, test, withIsolatedVault } from './harness';

const today = '2026-12-15';
const nav = (p:Page)=>p.locator('.workspace-leaf-content[data-type=mi-nav]:visible');
const palette = (p:Page)=>p.locator('.mi-palette input');
const title = (p:Page)=>p.locator('.mod-root .workspace-leaf-content[data-type=mi-note]:visible [data-note-title]');
const note = (id:string,body:string)=>frontmatter({mi_type:'note',mi_id:id,mi_order:0},body);
const lines = (word:string)=>Array.from({length:66},(_,i)=>i===48?'앞 '+word+' 뒤':'합성 문장 '+(i+1)).join('\n');

async function run(info:TestInfo,theme:string,exercise:(p:Page,vault:string)=>Promise<void>) {
  let vault = '';
  await withIsolatedVault('MI-Loop1E',info,async dir=>{
    vault = dir;
    await setup(dir,theme,'compact');
    await cp(join(repo,'plugin/test/fixtures/office/basic.pptx'),join(dir,'합성.pptx'));
    await writeFile(join(dir,'MI/노트/출발.md'),note('N-9701','[[검 출 력 목표]]'));
    await writeFile(join(dir,'MI/노트/검 출 력 목표.md'),note('N-9702',lines('Needle885')));
    await writeFile(join(dir,'MI/노트/일반 문서.md'),lines('Plain885'));
    await appendFile(join(dir,'MI/이슈/T-0509.md'),'\n'+lines('Issue885'));
    for (const date of ['2026-11-30',...Array.from({length:15},(_,i)=>'2026-12-'+String(i+1).padStart(2,'0'))]) {
      await writeFile(join(dir,'MI/일지/2026',date+'.md'),frontmatter({mi_type:'journal',mi_id:'jr/'+date},
        date===today?lines('Journal885'):'합성 기록'));
    }
  },async p=>{
    await p.setViewportSize({width:1440,height:900});
    await p.clock.setFixedTime(new Date(today+'T09:10:00+09:00'));
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(p);
    await exercise(p,vault);
  });
}

async function search(p:Page,term:string) {
  await p.keyboard.press('Control+k');
  await expect(palette(p)).toBeFocused();
  await palette(p).fill(term);
}

for (const theme of ['light','dark']) test('E2 E3 E6 E9 · launch, titles and line 49 · '+theme,async({},info)=>run(info,theme,async (p,vault)=>{
  await nav(p).locator('[data-node="MI/노트/출발.md"]').click();
  await expect(title(p)).toHaveValue('출발');
  await expect(p.getByText(/노트를 찾지 못했어요/)).toHaveCount(0);
  const dates = nav(p).locator('.mi-journals [data-date]');
  await expect(dates).toHaveCount(7);
  await nav(p).locator('[data-more-month]').click();
  // The sample vault also contains December 17. Compare the expanded list with disk.
  const december=(await readdir(join(vault,'MI/일지/2026'))).filter(f=>/^2026-12-\d{2}\.md$/.test(f))
    .map(f=>f.slice(0,-3)).sort().reverse();
  await expect.poll(()=>dates.evaluateAll(rows=>rows.map(row=>row.getAttribute('data-date')))).toEqual(december);
  await nav(p).locator('[data-month="2026-12"]').click();
  await expect(dates).toHaveCount(0);
  await expect.poll(async()=>JSON.parse(await readFile(join(vault,'MI/.mi/state.json'),'utf8')).journalMonths?.['2026-12']).toBe(false);
  await search(p,'ㄱㅊㄹㅁㅍ');
  await expect(p.locator('.mi-palette .pi.on .tt')).toHaveText('검 출 력 목표');
  await palette(p).fill('검출력목표');
  await expect(p.locator('.mi-palette .pi.on .tt')).toHaveText('검 출 력 목표');
  await palette(p).press('Enter');
  await expect(title(p)).toHaveValue('검 출 력 목표');
  for (const term of ['Needle885','Journal885','Needle885','Issue885','Plain885']) {
    await search(p,term);
    await expect(p.locator('.mi-palette .pi.on mark')).toHaveText(term);
    await palette(p).press('Enter');
    const plain = term === 'Plain885';
    const line = plain ? p.locator('.mod-root .cm-line:visible').filter({hasText:term}) : p.locator('.mi-palette-hit:visible');
    const highlighted = () => line.evaluate(el=>el.getAnimations().some(a=>a.id==='mi-palette-hit'));
    await expect(line).toContainText(term);
    if (plain) await expect.poll(highlighted).toBe(true);
    await expect.poll(()=>p.evaluate(()=>getSelection()?.toString())).toBe(term);
    expect(await line.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      let pane=el.parentElement!;
      while (pane.parentElement && !(pane.scrollHeight>pane.clientHeight && /auto|scroll/.test(getComputedStyle(pane).overflowY)))
        pane=pane.parentElement;
      const view=pane.getBoundingClientRect();
      return Math.abs(rect.top+rect.height/2-view.top-view.height/2)/view.height;
    })).toBeLessThan(.15);
    if (term==='Journal885') {
      await expect(nav(p).locator('[data-date="'+today+'"]')).toBeVisible();
      await p.screenshot({path:join(repo,'qa/screens/WP-73/E-'+theme+'.png'),scale:'css'});
    }
    if (plain) await expect.poll(highlighted,{timeout:2500}).toBe(false);
    else await expect(line).toHaveCount(0,{timeout:2500});
  }
}));

test('E1 E4 E5 E10 · fields, modal ownership, creation and help',async({},info)=>run(info,'light',async(p,vault)=>{
  for (const [route,selector] of [['tasks','#tq'],['issues','[aria-label="이슈 텍스트"]'],['plan','.cell.c-name'],['plan','.cell.c-iss']]) {
    await nav(p).locator(route==='plan'?'[data-plan]':'[data-nav="'+route+'"]').first().click();
    const field = p.locator('[data-type=mi-'+route+']:visible '+selector+':visible').first();
    await field.click({position:{x:3,y:3}});
    await expect(route==='plan' ? p.locator('.mi-plan .gr:visible') : field).toBeFocused();
    await p.evaluate(()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',
      {key:'k',ctrlKey:true,isComposing:true,bubbles:true,cancelable:true})));
    await expect(palette(p)).toHaveCount(0);
    await search(p,'검출력');
    await palette(p).press('Escape');
    await expect(palette(p)).toHaveCount(0);
  }
  await nav(p).locator('[data-node="MI/노트/출발.md"]').click();
  await expect(title(p)).toHaveValue('출발');
  await p.locator('.workspace-tab-header[data-type=file-explorer]').click();
  await p.locator('.nav-file-title[data-path="합성.pptx"]').click();
  const slide=p.locator('.pptx-view:visible .pptx-canvas .pptx-slide:visible');
  const box=slide.locator('[data-editable="1"]').first();
  for (const editing of [false,true]) {
    if (editing) { await box.dblclick(); await p.keyboard.press('Control+a'); }
    else await box.click();
    await p.keyboard.press('Control+k');
    if (!editing) {
      // A selected shape is not text, so Ctrl+K searches (0.8.13).
      await palette(p).press('Escape');
      await expect(palette(p)).toHaveCount(0);
      continue;
    }
    await expect(p.locator('.modal-title:visible')).toHaveText('링크');
    await expect(palette(p)).toHaveCount(0);
    await p.locator('.modal-container .modal-header-button:has(.lucide-x):visible').click();
    await expect(p.locator('.modal-title:visible')).toHaveCount(0);
  }
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await slide.click({position:{x:10,y:10}});
  await search(p,'검출력');
  await palette(p).press('Escape');
  await expect(palette(p)).toHaveCount(0);
  await p.keyboard.press('Alt+ArrowLeft');
  await expect(title(p)).toHaveValue('출발');
  // Playwright's mouse helper exposes only the three primary buttons.
  const cdp = await p.context().newCDPSession(p);
  try {
    for (const button of ['forward','back'] as const) {
      for (const type of ['mousePressed','mouseReleased'] as const) {
        await cdp.send('Input.dispatchMouseEvent',{type,x:740,y:380,button,clickCount:1,
          buttons:type==='mouseReleased' ? 0 : button==='back' ? 8 : 16});
      }
      if (button==='forward') await expect(box).toBeVisible();
      else await expect(title(p)).toHaveValue('출발');
    }
  } finally { await cdp.detach(); }
  await p.locator('.workspace-tab-header[data-type=mi-nav]').click();
  await nav(p).locator('[data-nav=tasks]').click();
  await expect(p.locator('#tq:visible')).toBeVisible();
  // Reproduce a stale native activeWindow without opening or closing the user's settings.
  await nav(p).locator('[data-action=newnote]').evaluate(button=>{
    const frame=document.body.appendChild(document.createElement('iframe'));
    frame.hidden=true;
    const win=window as any, original=win.activeWindow;
    try {
      win.activeWindow=frame.contentWindow;
      (button as HTMLButtonElement).click();
      if (!button.ownerDocument.querySelector('.mi-new-note input')) throw Error('Wrong dialog owner');
      if (win.activeWindow!==frame.contentWindow) throw Error('activeWindow was not restored');
    } finally { win.activeWindow=original; frame.remove(); }
  });
  const input = p.locator('.mi-new-note input');
  await input.fill('첫 글');
  await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:new-note'));
  await expect(input).toHaveCount(1);
  await expect(input).toBeFocused();
  await input.press('Control+k');
  await expect(palette(p)).toHaveCount(0);
  await expect(input).toBeFocused();
  await input.press('Enter');
  await expect(p.locator('.mi-note .le:focus')).toBeVisible();
  await p.keyboard.insertText('바로 입력');
  await expect.poll(()=>readFile(join(vault,'MI/노트/첫 글.md'),'utf8')).toContain('바로 입력');
  await nav(p).locator('[data-node="MI/노트/출발.md"]').hover();
  await nav(p).locator('[data-add-page="MI/노트/출발.md"]').click();
  const child=p.locator('dialog.mi-page-dialog[open] [name=title]');
  await child.fill('하위 합성');
  await child.press('Control+k');
  await expect(child).toBeFocused();
  await expect(palette(p)).toHaveCount(0);
  await child.press('Enter');
  await expect(title(p)).toHaveValue('하위 합성');
  await expect(p.locator('.mi-note .le:focus')).toBeVisible();
  await p.keyboard.insertText('하위 첫 글');
  await expect.poll(()=>readFile(join(vault,'MI/노트/출발/하위 합성.md'),'utf8')).toContain('하위 첫 글');
  await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:help'));
  for (const [key,description] of [['T','일지에서 오늘로'],['V','축 바꾸기 (월 보기)']])
    await expect(p.locator('.mi-shortcut-help li').filter({hasText:description}).locator('kbd')).toHaveText(key);
  for (const text of ['Alt+1','Alt+←','Ctrl+1','글을 편집하거나 선택한 경우에만 링크 삽입','마우스 뒤로']) await expect(p.locator('.mi-overlay .modal-content')).toContainText(text);
}));

test('E7 E8 · note, link, journal date, back, back, forward and undo',async({},info)=>run(info,'dark',async p=>{
  await nav(p).locator('[data-node="MI/노트/출발.md"]').click();
  await expect(title(p)).toHaveValue('출발');
  const leaf = await p.evaluateHandle(()=>window.app!.workspace.activeLeaf);
  await p.locator('.mi-note [data-link="검 출 력 목표"]').click({modifiers:['Control']});
  await expect(title(p)).toHaveValue('검 출 력 목표');
  await nav(p).locator('[data-date="'+today+'"]').click();
  await expect(journal(p)).toHaveAttribute('data-ref','day:'+today);
  for (const [key,name] of [['Left','검 출 력 목표'],['Left','출발'],['Right','검 출 력 목표']]) {
    await p.keyboard.press('Alt+Arrow'+key);
    await expect(title(p)).toHaveValue(name);
    expect(await p.evaluate(first=>first===window.app!.workspace.activeLeaf,leaf)).toBe(true);
  }
  await p.keyboard.press('Alt+ArrowRight');
  const j=journal(p);
  await expect(j).toHaveAttribute('data-ref','day:'+today);
  await j.locator('[data-jr-nav=next]').click();
  await expect(j).toHaveAttribute('data-ref','day:2026-12-16');
  await p.keyboard.press('Alt+ArrowLeft');
  await expect(j).toHaveAttribute('data-ref','day:'+today);
  if (!await j.locator('.jr-pane').isVisible()) await j.locator('[data-jr-todo]').click();
  const row=j.locator('.jr-pane [data-iss="T-0509"]');
  const tomorrow=async()=>{
    await row.locator('.today-text').click({button:'right'});
    await p.locator('.menu-item').filter({hasText:'내일로 미루기'}).click();
  };
  await tomorrow();
  await expect(row).toHaveAttribute('data-planned','2026-12-16');
  await expect(j.locator('.toast.show')).toContainText('내일');
  await tomorrow();
  await expect(p.locator('.mi-notices .notice')).toContainText('이미 내일');
  await row.locator('.today-check').click();
  await expect(j.locator('.toast.show')).toHaveCount(1);
  await expect(j.locator('.toast.show')).toContainText('완료했어요');
  const notices=p.locator('.mi-notices .notice:visible,.mi-root .toast.show:visible');
  await expect(notices).toHaveCount(2);
  await expect.poll(()=>notices.evaluateAll(nodes=>{
    if (nodes.length!==2) return false;
    const [a,b]=nodes.map(n=>n.getBoundingClientRect()).sort((a,b)=>a.top-b.top);
    const row=document.querySelector('.jr-pane [data-iss="T-0509"]')!.getBoundingClientRect();
    return a.bottom<=b.top && b.bottom<=document.querySelector('.status-bar')!.getBoundingClientRect().top &&
      [a,b].every(r=>r.bottom<=row.top || r.top>=row.bottom || r.right<=row.left || r.left>=row.right);
  })).toBe(true);
  await j.locator('.toast.show button').click();
  await expect(row.locator('.today-check')).toHaveAttribute('aria-label','T-0509 완료');
  await expect(j.locator('.toast.show')).toHaveCount(0);
}));
