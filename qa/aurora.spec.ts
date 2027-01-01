import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo, Locator } from '../plugin/node_modules/@playwright/test/index.js';
import { openJournal, openInspectorDock, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
import { repo } from '../tools/vault-fixtures.mjs';
import { ribbonCommands } from '../plugin/src/core/ribbon';

import { audit, desktop, main,ribbon,openNote,command,tab,readNote,note,changed,focusText,nav,issued,tick,shots,issue,setup } from './auroraHarness';

test('Aurora detail · D U R, date and requester persistence', async({},info)=>{
  await desktop(info,async(p,root)=>{
    await nav(p).locator('[data-nav=structure]').click();
    // The row center can hit the status toggle and refresh the inspector mid-edit.
    await main(p).locator('.str[data-issue="T-0509"] .lvi').click();
    await openInspectorDock(p);
    const panel=issued(p);
    const read=()=>readFile(join(root,issue),'utf8');
    await expect(panel).toContainText('T-0509');
    for(const [name,key,value] of [['planned','d','2026-12-16'],['due','u','2026-12-18'],['requester','r','합성 의뢰인']]){
      const trigger=panel.locator('[data-panel-open='+name+']');
      const pop=panel.locator('[data-panel-pop='+name+']');
      await trigger.click();
      await expect(pop).toBeVisible();
      await p.keyboard.press('Escape');
      await expect(pop).toBeHidden();
      await panel.focus();
      await p.keyboard.press(key);
      await expect(pop).toBeVisible();
      if(name==='requester'){
        const input=pop.locator('input');
        await expect(input).toBeFocused();
        await p.keyboard.insertText(value);
        await input.press('Enter');
      }else await pop.locator('[data-value="'+value+'"]').first().click();
      await expect.poll(read).toMatch(new RegExp(name+': ["\']?'+value));
      await expect(trigger).toHaveAttribute('aria-label', new RegExp(value + '$'));
      await expect(pop).toBeHidden();
    }
  });
});

for(const theme of ['dark','light'])for(const density of ['compact','normal','cozy']){
  test('Aurora matrix '+theme+' '+density, async({},info)=>{
    await desktop(info, async p=>{
      const evidence=[];
      const record=async(name:string)=>{
        await tick(p);
        const data=await audit(p,name);
        evidence.push(data);
        expect.soft(data.density).toBe(density);
        expect.soft(data.theme).toBe(theme);
        if(data.issues.length) console.log('DEFECT',data.width,name,data.issues.join(' | '));
        expect.soft(data.issues,name+' '+data.width).toEqual([]);
        if(data.width===1440&&density==='normal'&&['today','note'].includes(name)){
          const filename=name+'-'+theme+'.png';
          const reference=await readFile(join(repo,'design/aurora/screens',filename));
          const actual=await p.screenshot({path:join(shots,filename),scale:'css',animations:'disabled'});
          const pair=await p.evaluate(async sources=>{
            const canvas=document.createElement('canvas');
            canvas.width=2*innerWidth;
            canvas.height=innerHeight;
            for(const [index,src] of sources.entries()){
              const img=new Image();
              img.src='data:image/png;base64,'+src;
              await img.decode();
              if(img.width!==innerWidth||img.height!==innerHeight)throw Error('시안과 실행 화면 크기가 다릅니다.');
              canvas.getContext('2d')!.drawImage(img,index*innerWidth,0);
            }
            return canvas.toDataURL().split(',')[1];
          },[reference,actual].map(buffer=>buffer.toString('base64')));
          await writeFile(join(shots,'pair-'+filename),Buffer.from(pair,'base64'));
        }
      };
      for (const width of [1440,1280,1024]){
        await p.setViewportSize({width,height:900});
        for(const key of ['today','tasks','week','month','structure','evaluation']){
          if (key === 'today' || key === 'week' || key === 'month') await openJournal(p, key === 'today' ? 'day' : key);
          else {
            await nav(p).locator('[data-nav='+key+']').click();
            await expect(p.locator('.mod-root [data-type="mi-'+key+'"]:visible').first()).toBeVisible();
          }
          if(key==='today'){
            await main(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le-t').first().click();
            await expect(main(p).locator('.jr-tools').locator('.jr-ribbon:visible [data-jr-format]')).toBeEnabled();
            await p.keyboard.press('Escape');
            const list = main(p).locator('[data-jr-todo][aria-expanded=false]');
            if (await list.isVisible()) await list.click();
            await main(p).locator('.today-task[data-iss="T-0509"]').click();
            const stage = main(p).locator('.today-step .mi-ring[data-stage]').first();
          await expect(stage).toHaveAttribute('data-stage',/^[0-5]$/);
          expect(await stage.evaluate(el=>parseFloat(getComputedStyle(el).getPropertyValue('--mi-stage-progress'))))
            .toBeCloseTo(Number(await stage.getAttribute('data-stage')) / 6 * 100, 3);
          }
          await record(key);
        }
        const product=nav(p).locator('[data-toggle][aria-expanded=false]').filter({hasText:'DEMO-HBM12'});
        if(await product.count())await product.first().click();
        await nav(p).getByText('R12A',{exact:true}).first().click();
        await expect(main(p).locator('.mi-plan-code').first()).toBeVisible();
        await record('plan');
        await openNote(p);
        if(width>=1180) {
          await main(p).locator('[data-note-action=detail]').first().click();
          await expect(p.locator('.notice:visible')).toHaveCount(0);
          await p.locator('.mi-peek-close').click();
          await expect(p.locator('.mi-peek-close')).toBeHidden();
        }
        await tab(p,'home');
        await record('note');
        for(const rp of ['insert','view']){await tab(p,rp);await record(rp);}
        await main(p).locator('.note-excel-grid td').first().click();
        await expect.soft(ribbon(p).locator('button[data-rp=table]')).toHaveAttribute('aria-selected','true');
        await record('table');
        await main(p).locator('.le-t').first().click();
        await expect(ribbon(p).locator('button[data-rp=table]')).toBeHidden();
      }
      await writeFile(join(shots,theme+'-'+density+'.json'),JSON.stringify(evidence,null,2)+'\n');
    },theme,density);
  });
}

test('Aurora home · clicks, selection, saved format, undo redo',async({},info)=>{
  await desktop(info,async(p,root)=>{
    await openNote(p);
    const installed=await p.evaluate(()=>Object.keys(window.app!.commands.commands));
    expect(Object.keys(ribbonCommands).filter(k=>!installed.includes('mi-planner:ribbon-'+k))).toEqual([]);
    await focusText(p);
    const read=()=>readNote(root);
    const apply=async(id:keyof typeof ribbonCommands,pattern?:RegExp,value?:string)=>{
      const before=await read();
      await command(p,id,value);
      const after=await changed(p,root,before);
      if(pattern)expect(after).toMatch(pattern);
      return before;
    };
    await p.keyboard.press('Shift+Home');
    const before=await apply('bold',/\*\*DEMO-HBM12/);
    await expect(ribbon(p).locator('[data-cmd=bold]')).toHaveAttribute('aria-pressed','true');
    await command(p,'undo');
    await expect.poll(read).toBe(before);
    await command(p,'redo');
    await expect.poll(read).toMatch(/\*\*DEMO-HBM12/);
    await focusText(p);
    const beforePaint=await read();
    await command(p,'paint');
    await focusText(p,'동일 시편');
    await expect.poll(read).toContain('**대상');
    await savedRoundTrip(p,root,beforePaint,'paint');
    await focusText(p);
    await p.keyboard.press('Shift+Home');
    for(const id of ['italic','underline','strike','red','orange','green','blue','purple','default'] as const)await apply(id);
    await focusText(p);
    await apply('size',undefined,'18');
    await apply('smaller');
    await apply('larger');
    await apply('color',/#e5484d/,'#e5484d');
    await command(p,'highlight');
    const pop=ribbon(p).locator('.mi-ribbon-pop:visible');
    await expect(pop).toBeVisible();
    await p.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await command(p,'highlight');
    const highlight=await pop.locator('[data-value]').nth(1).getAttribute('data-value');
    await main(p).locator('.le-t').first().click();
    await expect(pop).not.toBeVisible();
    await focusText(p);
    await apply('highlight',undefined,highlight!);
    const styled=await apply('clear');
    await p.locator('.mi-undo-toast button:visible').last().click();
    await expect.poll(read).toBe(styled);
    await focusText(p);
    await apply('clear');
    for(const id of ['h1','h2','h3','body','bullet','indent','outdent','check','star','urgent'] as const){
      await focusText(p);
      await apply(id);
    }
    await focusText(p);
    await apply('date',/2026-12-15/);
    await apply('time',/09:10/);
    await p.keyboard.press('Shift+Home');
    await apply('link',/\[\[DEMO-HBM12/);
    await command(p,'fold');
    await expect(ribbon(p).locator('[data-cmd=fold]:visible')).toHaveAttribute('aria-pressed','true');
    await command(p,'fold');
  });
});
test('Aurora settings · controls, hotkeys, collapse, IME guard',async({},info)=>{
  await desktop(info,async(p,root)=>{
    await openNote(p);
    const line=await focusText(p);
    await command(p,'shortcuts');
    await expect(ribbon(p).locator('[data-cmd=shortcuts]')).toHaveAttribute('aria-checked','false');
    await command(p,'shortcuts');
    await expect(ribbon(p).locator('[data-cmd=shortcuts]')).toHaveAttribute('aria-checked','true');
    await command(p,'tools');
    await expect(ribbon(p).locator('.mi-ribbon-pop')).toBeVisible();
    await p.keyboard.press('Escape');
    await command(p,'collapse');
    await expect(ribbon(p)).toHaveClass(/\bmin\b/);
    await line.click();
    await p.keyboard.press('End');
    await p.keyboard.press('Shift+Home');
    await expect(main(p).getByRole('toolbar',{name:'줄 서식'}).first()).toBeVisible();
    await p.keyboard.press('Control+F1');
    await expect(ribbon(p)).not.toHaveClass(/\bmin\b/);
    await line.evaluate(el=>{
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      for(const key of ['b','F1'])el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,ctrlKey:true,isComposing:true,keyCode:229}));
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'한'}));
    });
    await expect(ribbon(p)).not.toHaveClass(/\bmin\b/);
    await expect(ribbon(p).locator('[data-cmd=bold]')).toHaveAttribute('aria-pressed','false');
    await expect.poll(()=>readNote(root)).toContain('\n한\n');
    await p.keyboard.press('Control+z');
    await expect.poll(()=>readNote(root)).toContain('DEMO-HBM12 R12A');
    await tab(p,'view');
    for(const id of ['normal','cozy','compact','light','dark','system','wide','fold'] as const){
      await command(p,id);
      await expect(ribbon(p).locator('[data-cmd='+id+']:visible')).toHaveAttribute('aria-pressed','true');
      if(id==='light'||id==='dark')await expect(p.locator('body')).toHaveClass(new RegExp('theme-'+id));
    }
    await command(p,'fold');
    await tab(p,'home');
    await focusText(p);
    await p.keyboard.press('Control+F1');
    await expect.poll(async()=>{
      const raw=await readFile(join(root,'MI/.mi/state.json'),'utf8');
      return raw.length>0 && JSON.parse(raw)['ribbon-collapsed'];
    }).toBe(true);
  });
});

test('Aurora insertion · image, link, step and columns',async({},info)=>{
  await desktop(info,async(p,root)=>{
    await openNote(p);
    await focusText(p);
    await p.keyboard.press('Shift+Home');
    await tab(p,'insert');
    await command(p,'link');
    await expect.poll(()=>readNote(root)).toContain('[[DEMO-HBM12 R12A');
    await tab(p,'home');
    await command(p,'undo');
    await expect.poll(()=>readNote(root)).not.toContain('[[DEMO-HBM12 R12A');
    await focusText(p);
    await tab(p,'insert');
    const beforeImage=await readNote(root);
    const chooser=p.waitForEvent('filechooser');
    await command(p,'image');
    await (await chooser).setFiles(join(repo,'sample-vault/MI/첨부/w03-edge-compare.png'));
    await expect.poll(()=>readNote(root)).toContain('![[MI/첨부/');
    await savedRoundTrip(p,root,beforeImage,'image');
    const beforeStep=await readNote(root);
    await focusText(p);
    await tab(p,'insert');
    await command(p,'step');
    const choice=p.locator('.mi-ribbon-dialog [data-step]:not([data-step="S-28JT97"])').first();
    const key=await choice.getAttribute('data-step');
    await choice.click();
    // The file can change while the modal still owns focus and blocks workspace undo.
    await expect(p.locator('.mi-ribbon-dialog[open]')).toHaveCount(0);
    await expect.poll(()=>readNote(root)).toMatch(new RegExp('mi_step: ["\']?'+key));
    const afterStep=await readNote(root);
    await globalHistory(p,'undo');
    await expect.poll(()=>readNote(root)).toBe(beforeStep);
    await globalHistory(p,'redo');
    await expect.poll(()=>readNote(root)).toBe(afterStep);
    console.log('ROUNDTRIP step');
    await focusText(p);
    await tab(p,'insert');
    const beforeColumns=await readNote(root);
    const count=async()=>((await readNote(root)).match(/<!-- column -->/g)||[]).length;
    const n=await count();
    await command(p,'columns');
    await expect.poll(count).toBe(n+1);
    await savedRoundTrip(p,root,beforeColumns,'columns');
  });
});

for(const kind of ['html','child'] as const)test('Aurora create '+kind,async({},info)=>{
  await desktop(info,async(p,root)=>{
    await openNote(p);
    await focusText(p);
    await tab(p,'insert');
    await command(p,kind);
    const title='합성 '+kind;
    const input=p.locator('.modal input[aria-label="노트 제목"]:visible');
    await input.fill(title);
    await input.press('Enter');
    const folder=kind==='child'?note.slice(0,-3):note.slice(0,note.lastIndexOf('/'));
    const file=join(root,folder,title+'.md');
    await expect.poll(()=>readFile(file,'utf8').catch(()=>'')).toContain(kind==='html'?'mi_page: "html"':'mi_type: "note"');
    if(kind==='child')expect(await readFile(join(root,folder,'TSV Reveal 설비사 간 검출력 비교.md'),'utf8')).toContain('## 배경');
    const snapshot=await readFile(file,'utf8');
    const readCreated=()=>readFile(file,'utf8').catch((err:NodeJS.ErrnoException)=>{
      if(err.code==='ENOENT')return null;
      throw err;
    });
    await globalHistory(p,'undo');
    await expect.poll(readCreated).toBeNull();
    await globalHistory(p,'redo');
    await expect.poll(readCreated).toBe(snapshot);
    console.log('ROUNDTRIP',kind);
  });
});
for(const kind of ['html','child'] as const)test('undo in the tree keeps focus there · '+kind,async({},info)=>{
  await desktop(info,async(p,root)=>{
    await openNote(p);
    const parent=join(root,note),before=await readFile(parent,'utf8');
    await focusText(p);
    await tab(p,'insert');
    await command(p,kind);
    const title='합성 '+kind;
    const input=p.locator('.modal input[aria-label="노트 제목"]:visible');
    await input.fill(title);
    await input.press('Enter');
    const file=join(root,kind==='child'?note.slice(0,-3):note.slice(0,note.lastIndexOf('/')),title+'.md');
    const created=()=>readFile(file,'utf8').catch(()=>null);
    await expect.poll(created).not.toBeNull();
    const snapshot=await created();
    const row=p.locator('[data-type=mi-nav] [data-node]:visible').first();
    await row.focus();
    for(let i=0;i<2;i++){
      await p.keyboard.press('Control+z');
      await expect.poll(created).toBeNull();
      await p.waitForTimeout(1500);
      expect(await p.evaluate(()=>!!document.activeElement?.closest('[data-type=mi-nav]'))).toBe(true);
      await p.keyboard.press('Control+Shift+z');
      await expect.poll(created).toBe(snapshot);
    }
    await p.keyboard.press('Control+z');
    await expect.poll(created).toBeNull();
    await p.waitForTimeout(1500);
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('q');
    await p.waitForTimeout(1500);
    // A note with a subnote lives in its own folder, and stays there after the undo.
    const inside=join(root,note.slice(0,-3),note.slice(note.lastIndexOf('/')+1));
    expect(await readFile(kind==='child'?inside:parent,'utf8')).toBe(before);
  });
});
test('Aurora promotion · real issue, undo and journal',async({},info)=>{
  await desktop(info,async(p,root)=>{
    const read=()=>readFile(join(root,'MI/일지/2026/2026-12-15.md'),'utf8');
    const original=await read();
    await focusText(p,'정TD 문의');
    await main(p).locator('.jr-tools [data-cmd=promote]:visible').click();
    await expect.poll(read).toMatch(/정TD 문의[^\n]+\[\[T-\d+\]\]/);
    const id=(await read()).split('\n').find(s=>s.includes('정TD 문의'))?.match(/T-\d+/)?.[0];
    expect(id).toBeTruthy();
    const file=join(root,'MI/이슈/'+id+'.md');
    // The journal precedes the issue in the promotion transaction and its redo.
    const readIssue=()=>readFile(file,'utf8').catch((error:NodeJS.ErrnoException)=>{
      if(error.code==='ENOENT') return null;
      throw error;
    });
    await expect(p.locator('.mi-undo-toast button').last()).toBeVisible();
    const snapshot=await readFile(file,'utf8');
    const linked=await read();
    expect(snapshot).toContain('정TD 문의');
    await p.locator('.mi-undo-toast button').last().click();
    await expect.poll(read).toBe(original);
    await expect.poll(readIssue).toBeNull();
    await globalHistory(p,'redo');
    await expect.poll(read).toBe(linked);
    await expect.poll(readIssue).toBe(snapshot);
    console.log('ROUNDTRIP promote');
  });
});
test('Aurora clipboard · selected text cut copy paste and saved content',async({},info)=>{
  await desktop(info,async(p,root)=>{
    await openNote(p);
    const original=await readNote(root);
    await focusText(p);
    await p.keyboard.press('Shift+Home');
    // Keep synthetic clipboard contents inside this renderer.
    await p.evaluate(()=>{
      const transfer=new DataTransfer();
      const exec=document.execCommand.bind(document);
      document.execCommand=(cmd,...args)=>{
        if(!['cut','copy','paste'].includes(cmd))return exec(cmd,...args);
        const el=document.getSelection()?.anchorNode?.parentElement;
        if(!el)return false;
        return !el.dispatchEvent(new ClipboardEvent(cmd,{bubbles:true,cancelable:true,clipboardData:transfer}));
      };
    });
    await command(p,'copy');
    expect(await readNote(root)).toBe(original);
    await command(p,'cut');
    await expect.poll(()=>readNote(root)).not.toContain('DEMO-HBM12 R12A');
    const cut=await readNote(root);
    await command(p,'paste');
    await expect.poll(()=>readNote(root)).toContain('DEMO-HBM12 R12A');
    expect((await readNote(root)).split('DEMO-HBM12 R12A').length).toBe(original.split('DEMO-HBM12 R12A').length);
    const pasted=await readNote(root);
    for (const [op,want] of [['undo',cut],['undo',original],['redo',cut],['redo',pasted]] as const) {
      await command(p,op);
      await expect.poll(()=>readNote(root)).toBe(want);
    }
    console.log('ROUNDTRIP cut paste');
  });
});

test('Aurora calendar · fixed toolbar, month save, zoom, issue memo',async({},info)=>{
  await desktop(info,async(p,root)=>{
    const view=main(p);
    await openJournal(p, 'week');
    const week=view.locator('.jr-day[data-day="2026-12-15"]');
    await expect(view.locator('.jr-top .jr-tools').locator('.jr-ribbon:visible [data-jr-format]')).toBeEnabled();
    await week.locator('.le-t').first().click();
    await expect(view.locator('.jr-top .jr-tools').locator('.jr-ribbon:visible [data-jr-format]')).toBeEnabled();
    await openJournal(p, 'month');
    const date=view.locator('[data-day="2026-12-14"] [data-day-open]');
    await date.press('F2');
    const panel=view.locator('[data-day-panel]');
    await expect(view.locator('.jr-top [data-owner=month] .jr-ribbon')).toBeVisible();
    await panel.locator('.le-t').filter({hasText:'MT-03'}).first().click();
    await p.keyboard.press('End');
    await p.keyboard.insertText(' 칸편집');
    await panel.getByRole('button',{name:'닫기',exact:true}).click();
    await expect(panel).toBeHidden();
    await expect.poll(()=>readFile(join(root,'MI/일지/2026/2026-12-14.md'),'utf8')).toContain('칸편집');
    await date.dblclick();
    await expect(view.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le')).toContainText('칸편집');
    await expect(view.locator('.jr-top .jr-tools')).toBeVisible();
    await nav(p).locator('[data-nav=structure]').click();
    await expect(main(p).locator('.mi-structure')).toBeVisible();
    await main(p).locator('[data-issue="T-0509"]').first().click();
    await openInspectorDock(p);
    const memo=issued(p).locator('[data-inspector-memo]');
    await memo.locator('.le').click();
    await expect(memo.locator('.mi-ribbon:not(.mi-ribbon-mini)')).toBeVisible();
  });
});

// Page creation and Step metadata belong to the workspace history, not the text cursor.
async function globalHistory(p: Page, op:'undo'|'redo') {
  await nav(p).locator('[data-nav=today]').focus();
  await p.keyboard.press(op==='undo'?'Control+z':'Control+Shift+z');
}

// Exercise each command in its own undo/redo round trip. Compare the complete
// Markdown including frontmatter, neighboring columns and embedded Excel data.
async function savedRoundTrip(p: Page, root: string, before: string, id: keyof typeof ribbonCommands) {
  const read = () => readNote(root);
  await expect.poll(async () => {
    const saved = await read();
    return saved.length > 0 && saved !== before;
  }, {message: id+' did not persist'}).toBe(true);
  const after = await read();
  if (id === 'size' || id === 'color' || id === 'highlight') {
    const target = after.split('\n').find(line => line.includes('DEMO-HBM12 R12A'));
    const format = id === 'size' ? /font-size:18px/ : id === 'color' ? /color:#e5484d/ : /^==.*==$/;
    expect(target, 'format at selected text').toMatch(format);
    const neighbor = (s:string) => s.slice(s.indexOf('<!-- column -->'));
    expect(neighbor(after)).toBe(neighbor(before));
    expect(neighbor(after)).not.toMatch(format);
  }
  await tab(p,'home');
  await command(p,'undo');
  await expect.poll(read,{message:id+' undo'}).toBe(before);
  // Restoring a column rebuilds its editor and can restore the Insert tab.
  await tab(p,'home');
  await command(p,'redo');
  await expect.poll(read,{message:id+' redo'}).toBe(after);
  console.log('ROUNDTRIP',id);
}

const groups = {
  font:['bold','italic','underline','strike','clear'],
  color:['red','orange','green','blue','purple','default'],
  size:['size','smaller','larger','color','highlight'],
  paragraph:['h1','h2','h3','body','bullet','indent','outdent'],
  task:['check','star','urgent','date','time','link'],
} as const;

for (const [group,ids] of Object.entries(groups)) {
  test('Aurora saved history · '+group,async({},info)=>{
    await desktop(info,async(p,root)=>{
      await openNote(p);
      for (const id of ids) {
        await focusText(p);
        // Without a selection these set the style of the next typed text.
        if (['link','bold','italic','underline','strike'].includes(id)) await p.keyboard.press('Shift+Home');
        const before=await readNote(root);
        const choice=id==='size'?'18':id==='color'?'#e5484d':id==='highlight'?'#fff176':undefined;
        await command(p,id,choice);
        await savedRoundTrip(p,root,before,id);
      }
    });
  });
}

test('CR-028 · 계획 전체와 미완료, 취소와 날짜 변경', async ({},info)=>{
  await desktop(info,async p=>{
    const day = main(p);
    const planned = day.locator('.today-task[data-planned="2026-12-15"]');
    const verify = async (total:number, left:number) => {
      const summary = '이월 '+(total ? 1 : 2)+' · 오늘 '+left;
      await expect(day.locator('[data-a=scope]')).toHaveAttribute('title', summary);
      await expect(day.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .tchip')).toHaveCount(total);
      await expect(day.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le-l:has(.tchip).m-done')).toHaveCount(total-left);
      const date = total ? '2026-12-15' : '2027-02-01';
      await expect(day.locator('.today-task:not(.done)[data-planned="'+date+'"]')).toHaveCount(left);
      await expect(nav(p).locator('[data-nav=today]')).toHaveAccessibleName('일지 · '+summary);
      await expect(p.locator('.mi-status')).toContainText(summary);
    };
    await verify(5,4);
    const toggle=day.locator('.today-task[data-iss="T-0509"] [data-a=toggle]');
    await toggle.click();
    await verify(5,3);
    await day.locator('.toast button').click();
    await verify(5,4);
    for (let count=3; count>=0; count--){
      const row = planned.and(day.locator('.today-task:not(.done)')).first();
      const id = await row.getAttribute('data-iss');
      await row.getByRole('button',{name:id+' 완료',exact:true}).click();
      await verify(5,count);
    }
    await p.clock.setFixedTime(new Date('2027-02-01T00:00:01+09:00'));
    await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await expect(day.locator('.jr-head h1')).toContainText('2월 1일');
    await verify(0,0);
  });
});

test('CR-029 · 그룹별 확장, 정확한 ID, 빈 결과, 조합과 Esc',async({},info)=>{
  await desktop(info,async p=>{
    const trigger = nav(p).locator('[data-action=palette]');
    await trigger.click();
    const search = p.locator('.mi-palette .pal input');
    const options = p.locator('#mi-palette-list [role=option]');
    const more = options.filter({hasText:'이슈 더 보기'});
    const hits = options.filter({has:p.locator('.mi-ring')}).filter({has:p.locator('.tt',{hasText:/^T-05\d\d/})});
    await search.fill('T-05');
    await expect(hits).toHaveCount(6);
    await expect(p.locator('#mi-palette-list [role=status]')).toHaveCount(0);
    const firstIssueIndex = await hits.first().evaluate(el => Number((el as HTMLElement).dataset.result));
    const moreIndex = await more.evaluate(el => Number((el as HTMLElement).dataset.result));
    expect(moreIndex - firstIssueIndex).toBe(6);
    for(let i=0;i<moreIndex;i++)await search.press('ArrowDown');
    await expect(more).toHaveAttribute('aria-selected','true');
    await search.dispatchEvent('keydown',{key:'Enter',isComposing:true,bubbles:true});
    await expect(hits).toHaveCount(6);
    await search.press('Enter');
    await expect(hits).toHaveCount(12);
    await expect(hits.nth(6)).toHaveAttribute('aria-selected','true');
    await more.click();
    await expect(hits).toHaveCount(18);
    await more.click();
    await expect(hits).toHaveCount(21);
    await expect(more).toHaveCount(0);
    await search.fill(' t-0520 ');
    await expect(options.first()).toContainText('T-0520');
    await search.fill('  설비사   검출력  ');
    await expect(options.first()).toContainText('검출력');
    await search.fill('없는단어99099');
    await expect(p.locator('.pal .empty')).toContainText('결과가 없습니다');
    await search.fill('T-05');
    await expect(hits).toHaveCount(6);
    await search.press('Escape');
    await expect(search).toHaveCount(0);
    await expect(trigger).toBeFocused();
  },'light','normal');
});
