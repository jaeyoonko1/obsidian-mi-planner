import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { setup } from './auroraHarness';
import { closeTrustSettings, expect, journal, settleJournal, test, withIsolatedVault } from './harness';
import { repo } from '../tools/vault-fixtures.mjs';

const today = '2026-12-15';
const tomorrow = '2026-12-16';
const file = (vault:string,date=today) => join(vault,'MI/일지/2026',date+'.md');
const day = (p:Page,key=today) => journal(p).locator('.jr-days:not(.mi-ghost) .jr-day[data-day="'+key+'"]');
const source = '---\nmi_type: journal\nmi_id: jr/'+today+'\n---\n'+
  '- 부모\n  - 자식\n- 합성 [[T-0509]]\n\n| 제목 | 값 |\n| --- | --- |\n| A | 42 |\n\n마지막\n';

async function run(info:TestInfo, exercise:(p:Page,vault:string)=>Promise<void>, restore=false, mode='light') {
  let vault='';
  await withIsolatedVault('MI-Eval080',info,async dir=>{
    vault=dir;
    await setup(dir,mode,'compact');
    await writeFile(file(dir),source);
    if (!restore) return;
    const html='MI/노트/합성.html';
    await writeFile(join(dir,html),'<p>합성</p>');
    const leaf=(id:string,type:string,state={})=>({id,type:'leaf',state:{type,state,icon:'lucide-ghost',title:type}});
    await writeFile(join(dir,'.obsidian/workspace.json'),JSON.stringify({
      main:{id:'root',type:'split',direction:'vertical',children:[{id:'tabs',type:'tabs',currentTab:0,children:[
        leaf('active','mi-today',{ref:'day:'+today}),leaf('sleep','mi-today',{ref:'week:'+today}),
        leaf('html','mi-html-file',{file:html}),leaf('month','mi-month'),
      ]}]},active:'active',
    }));
  },async p=>{
    await p.setViewportSize({width:1440,height:900});
    await p.clock.setFixedTime(new Date(today+'T09:10:00+09:00'));
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(p);
    await expect(day(p).locator('.le')).toBeVisible();
    await settleJournal(p);
    await exercise(p,vault);
  });
}

test('1·4·7·8 표 취소와 줄 삽입, 입력 변환, 연결 이슈 열기',async({},info)=>run(info,async(p,vault)=>{
  const editor=day(p);
  const read=()=>readFile(file(vault),'utf8');
  const cell=editor.locator('td textarea').first();
  await cell.click();
  await p.keyboard.press('Control+a');
  await p.keyboard.insertText('다른 값');
  await expect.poll(read).toContain('다른 값');
  await p.keyboard.press('Escape');
  await expect(cell).toHaveValue('A');
  await expect.poll(read).toBe(source);

  const linked=editor.locator('.le-l').filter({hasText:'합성'});
  await linked.locator('.le-t').click({button:'right'});
  const menu=p.locator('.menu:visible .menu-item');
  await expect(menu.first()).toHaveText('T-0509 열기');
  await expect(menu.filter({hasText:'할 일로 만들기'})).toHaveCount(0);
  await p.keyboard.press('Escape');
  await linked.hover();
  await expect(linked.locator('.le-promote')).toHaveCount(0);
  await linked.locator('.le-t').click();
  await p.keyboard.press('Control+Shift+Enter');
  await expect(p.locator('.mi-peek:visible')).toContainText('T-0509');
  await p.locator('.mi-peek-close').click();

  const lines=editor.locator('.le-t');
  await lines.first().click();
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('사이');
  await expect(lines.nth(1)).toHaveText('사이');
  await expect(lines.nth(2)).toHaveText('자식');
  await expect.poll(read).toContain('- 부모\n  - 사이\n  - 자식');
  await lines.last().click();
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.type('- [ ] ');
  await expect(editor.locator('.le-l').last()).toHaveClass(/m-todo/);
  await p.keyboard.press('Control+z');
  await expect.poll(()=>lines.last().textContent()).toBe('- [ ] ');
}));

test('2 목록 완료와 다시 실행은 화면 밖 날짜의 글을 건드리지 않는다',async({},info)=>run(info,async(p,vault)=>{
  const j=journal(p);
  await j.locator('[data-jr-nav=next]').click();
  // The day opens with the caret in its first line.
  await expect(day(p,tomorrow).locator('.le')).toBeFocused();
  await p.keyboard.insertText('다른 날의 기록');
  await j.locator('[data-jr-nav=today]').click();
  await expect(j).toHaveAttribute('data-ref','day:'+today);
  await settleJournal(p);
  const read=()=>readFile(file(vault,tomorrow),'utf8');
  const snapshot=await read();
  expect(snapshot).toContain('다른 날의 기록');
  if (!await j.locator('.jr-pane').isVisible()) await j.locator('[data-jr-todo]').click();
  const row=j.locator('.jr-pane [data-iss="T-0509"]');
  const circle=row.locator('.today-check');
  await circle.click();
  await expect(j.locator('.toast.show')).toContainText('완료');
  await row.focus();
  await p.keyboard.press('Control+z');
  const notice=p.locator('.mi-notices .notice').filter({hasText:'할 일 완료를 되돌렸어요'});
  await expect(notice).toBeVisible();
  await expect(circle).toHaveAccessibleName('T-0509 완료');
  await row.focus();
  await p.keyboard.press('Control+z');
  await expect(p.locator('.mi-notices')).toContainText('여기서 되돌릴 변경이 없어요.');
  expect(await read()).toBe(snapshot);
  await notice.getByRole('button',{name:'다시 실행'}).click();
  await expect.poll(()=>readFile(join(vault,'MI/이슈/T-0509.md'),'utf8')).toMatch(/status: ["']?done/);
  expect(await read()).toBe(snapshot);
}));

for(const mode of ['light','dark']) test('5·6·10 월 단축키와 주 날짜 바로 입력 '+mode,async({},info)=>run(info,async(p,vault)=>{
  const j=journal(p);
  await j.locator('[data-jr-view=month]').click();
  await expect(j).toHaveAttribute('data-view','month');
  await settleJournal(p);
  const date=j.locator('.mog [data-day="'+today+'"] [data-day-open]');
  for(const key of ['Control+k','/','Shift+/']){
    await date.focus();
    await p.keyboard.press(key);
    const opened=key==='Shift+/' ? p.getByText('MI 단축키',{exact:true}).last() : p.locator('.mi-palette input[type=search]');
    await expect(opened).toBeVisible();
    await p.keyboard.press('Escape');
    await expect(opened).toBeHidden();
  }
  await date.focus();
  await p.keyboard.press('Alt+1');
  await expect(j).toHaveAttribute('data-view','day');
  await settleJournal(p);
  const dir=join(repo,'qa/screens/WP-66');
  await mkdir(dir,{recursive:true});
  await p.screenshot({path:join(dir,mode+'-day.png')});
  await j.locator('[data-jr-view=week]').click();
  await expect(j).toHaveAttribute('data-view','week');
  await settleJournal(p);
  const widths=await j.locator('.jr-days .jr-day:visible').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().width));
  expect(widths).toHaveLength(7);
  expect(Math.max(...widths)/Math.min(...widths)).toBeLessThanOrEqual(1.15);
  await p.screenshot({path:join(dir,mode+'-week.png')});
  await day(p,tomorrow).locator('[data-jr-open]').click();
  await p.keyboard.insertText('바로 입력');
  await expect(day(p,tomorrow).locator('.le-t').first()).toHaveText('바로 입력');
  await expect.poll(async()=>{
    try { return await readFile(file(vault,tomorrow),'utf8'); }
    catch(error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''; throw error; }
  }).toContain('바로 입력');
},false,mode));

test('9 저장된 작업 공간의 미선택 탭은 열기 전에 이름과 아이콘을 표시한다',async({},info)=>run(info,async p=>{
  await expect.poll(()=>p.evaluate(()=>{
    const workspace=window.app!.workspace;
    return ['mi-today','mi-html-file','mi-month'].map(type=>{
      const leaf=workspace.getLeavesOfType(type).find(item=>item.isDeferred);
      const header=(leaf as any)?.tabHeaderEl as HTMLElement | undefined;
      return [header?.querySelector('.workspace-tab-header-inner-title')?.textContent,
        leaf?.view.getIcon(),!!header?.querySelector('.workspace-tab-header-inner-icon svg:not(.lucide-ghost)')];
    });
  })).toEqual([['일지','calendar',true],['합성','code',true],['일지','calendar',true]]);
},true));
