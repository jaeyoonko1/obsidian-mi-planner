import { renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Page, CDPSession, Locator } from '../../plugin/node_modules/@playwright/test/index.js';
import { folder, note, plan, read, restore, trash, type Files } from './fixtures';
import type { Operation, Screen } from './operations';

export async function until(check: () => boolean | Promise<boolean>, limit = 4000) {
  const end = Date.now()+limit;
  while (!await check()) {
    if (Date.now() >= end) return false;
    await new Promise(resolve=>setTimeout(resolve,Math.min(40,end-Date.now())));
  }
  return true;
}

export type Probe = {
  expected?: Files; file?: string; accepted?: string;
  external?: string; refused?: boolean; checkpoint?: string;
  departed?: {path:string;text:string};
};
export const moved = [note('renamed'),dirname(folder)+'/F84-moved.md',note('inner'),note('newTree')];
const modal = '.mi-peek:visible,.mi-palette:visible,.menu:visible,dialog[open],.modal:visible,[data-day-panel]:visible';
const nav = '.workspace-leaf-content[data-type=mi-nav]:visible ';
const root = '.mod-root .workspace-leaf-content:visible ';
const board = ['issues','kanban','tree','class','free'];
const targets: Partial<Record<Screen,string>> = {
  tasks:'#tq', plan:'.mi-plan .grr[data-step] .c-ppid', issues:'tr[data-issue=T-9841] [data-issue-detail]',
  detail:'.mi-peek [data-input=title]', kanban:'[data-kb-card=T-9841] [data-kb-grip]',
  finder:'.mi-palette input', month:'[data-day-panel] .le .le-t',
  day:'.jr-sheet:not(.mi-ghost) .jr-day.selected .le .le-t', week:'.jr-days:not(.mi-ghost) .jr-day.selected .le .le-t',
  table:'.mi-note :is(.note-table-cell,.le:not(:has(.note-table-cell)) .le-t)', excel:'.mi-note :is(td[data-excel-row],.le:not(:has(td[data-excel-row])) .le-t)', ppt:'.mi-note .le-t',
  tree:'.mi-structure .str[data-issue=T-9841] .lvi',class:'.mi-structure .str[data-issue=T-9841] .lvi',
  free:'.mi-structure .str[data-issue=T-9841] .lvi',
};

export class Driver {
  screen?: Screen;
  split = false;
  readonly fresh = new Set<string>();
  constructor(readonly p: Page, readonly cdp: CDPSession, readonly vault: string, readonly base: Files, readonly date: string) {}
  target(s: Screen, where = 'first') {
    const all = this.p.locator((targets[s] ?? '.mod-root .mi-note .le .le-t')+':visible');
    return where === 'last' ? all.last() : all.first();
  }
  async dismiss() {
    const p = this.p;
    const palette=p.locator('.mi-palette:visible input').first();
    if (await palette.isVisible()) await palette.click();
    for (let i=0;i<3 && await p.locator(modal).count();i++) await p.keyboard.press('Escape');
    const close=p.locator('.mi-peek:visible:not(.mi-closing)').getByRole('button',{name:'닫기',exact:true}).first();
    if (await close.isVisible()) await close.click();
    const journal=p.locator('.jr-day[data-day="'+this.date+'"]:visible,[data-day-panel]:visible').getByRole('button',{name:'바깥 글 쓰기'});
    if (await journal.first().isVisible()) await journal.first().click();
    const outside=p.locator('.mi-note:visible').filter({has:p.locator('[data-note-title]')}).getByRole('button',{name:'바깥 글 쓰기'});
    for (const button of await outside.all()) {
      if (await button.isVisible() && await button.evaluate(e=>e.closest('.mi-note')?.querySelector<HTMLInputElement>('[data-note-title]')?.value.startsWith('F84-')))
        await button.click();
    }
    if (this.split || await p.locator('.mod-root .workspace-tab-header.is-active').count()>1) {
      const headers=p.locator('.mod-root .workspace-tab-header.is-active');
      while (await headers.count()>1) {
        const count=await headers.count();
        await headers.last().locator('.workspace-tab-header-inner-close-button').click();
        await p.waitForFunction(count=>document.querySelectorAll('.mod-root .workspace-tab-header.is-active').length<count,count);
      }
      this.split=false;
    }
    this.screen = undefined;
  }
  async nav(id:string) {
    await this.p.locator(nav+'[data-nav='+id+']').click();
  }
  async openNote(name: string) {
    const p = this.p;
    const dir = p.locator(nav+'[data-node="'+folder+'"]');
    if (await dir.getAttribute('aria-expanded')==='false') await dir.locator('.tw').click();
    await p.locator(nav+'[data-node="'+note(name)+'"]').click();
    await p.waitForFunction(name=>Array.from(document.querySelectorAll<HTMLInputElement>('[data-note-title]'))
      .some(e=>e.offsetWidth && e.value==='F84-'+name && e.closest('.mi-note')?.querySelector('.le')),name);
    if (this.fresh.delete(note(name))) {
      const discard=p.locator('.mi-note:visible [data-column-action=outside]:visible').first();
      if (await discard.isVisible()) {
        await discard.click();
        await discard.waitFor({state:'hidden'});
      }
    }
  }
  async open(s: Screen) {
    const p = this.p, k=p.keyboard;
    await this.dismiss();
    if (s==='plan') {
      const product = p.locator(nav+'[data-toggle=P-FZAA84]');
      if (await product.getAttribute('aria-expanded')==='false') await product.click();
      await p.locator(nav+'button[data-plan=PL-FZAA84]').click();
    } else if (s==='tasks') {
      await this.nav(s);
    } else if (s==='finder') {
      await k.press('Control+k');
    } else if (['day','week','month'].includes(s)) {
      await this.nav('today');
      const conflict=p.locator('.jr-day[data-day="'+this.date+'"]:visible').getByRole('button',{name:'바깥 글 쓰기'}).first();
      if (await conflict.isVisible()) {
        await conflict.click();
        await conflict.waitFor({state:'hidden'});
      }
      const mode=p.locator(root+'[data-jr-view='+s+']').first();
      await mode.click();
      if (s!=='month' && !await p.locator('.jr-day.selected[data-day="'+this.date+'"]:visible').count()) {
        const today=p.locator('.mi-jr:visible').getByRole('button',{name:'오늘',exact:true}).first();
        if(await today.isVisible()) await today.click();
      }
      if (s==='month') await p.locator('.jr-month:not(.mi-ghost) [data-day="'+this.date+'"] [data-day-open]:visible').first().click();
    } else if (s==='issues'||s==='detail'||s==='kanban') {
      const id = s==='kanban'?'kanban':'issues';
      await this.nav(id);
      const detail=p.locator('.mi-peek:visible:not(.mi-closing)').getByRole('button',{name:'닫기',exact:true}).first();
      if (await detail.isVisible()) await detail.click();
      const filter = p.locator(root+'.mi-'+id+' .mi-filter-basic input').first();
      if (await filter.inputValue()!=='T-9841') {
        await filter.click();
        await k.press('Control+a');
        await k.insertText('T-9841');
      }
      if (s==='detail') await this.target('issues').click();
    } else if (s==='tree'||s==='class'||s==='free') {
      await this.nav('structure');
      const mode=p.locator(root+'[data-mode='+s+']');
      // The indexing notice can cover the toolbar. Use the button's native keyboard activation.
      if (await mode.getAttribute('aria-pressed')!=='true') await mode.press('Enter');
      await p.locator(root+'[data-mode='+s+'][aria-pressed=true]').waitFor();
      const search=p.locator(root+'[data-board-search]');
      if (!await this.target(s).isVisible() || await p.locator(root+'.mi-structure .st').evaluate(el=>el.scrollTop>0)) {
        await search.fill('T-9841');
        if (!await this.target(s).isVisible()) await p.locator(root+'[data-action=expand]').press('Enter');
      }
    } else {
      await this.openNote(s);
      if (s==='split') {
        await this.target(s).click();
        await p.evaluate(()=> (window as any).app.commands.executeCommandById('workspace:split-vertical'));
        this.split = true;
        await p.locator('.mod-root .mi-note:visible .le:visible').nth(1).waitFor();
      }
      if (s==='fold') {
        const toggle = p.locator('.mi-note:visible .le-callout .le-f').first();
        if (await toggle.isVisible()) { await toggle.click(); await toggle.click(); }
      }
    }
    const target = this.target(s);
    await target.waitFor();
    if (await p.locator('.ftb:visible').count()) await k.press('ArrowRight');
    if (s==='tasks') await target.focus();
    else if (s!=='issues') await target.click();
    else await p.locator('.mi-issues:visible .mi-filter-basic input').first().click();
    this.screen = s;
  }
  async reload(reset=false) {
    this.screen = undefined;
    const state=join(this.vault,'MI/.mi/state.json');
    if (!await until(()=>{
      const stat=statSync(state,{throwIfNoEntry:false});
      if (!stat) return !reset;
      if (!stat.size || Date.now()-stat.mtimeMs<250) return false;
      if (!reset) return true;
      const stateText=read(this.vault,'MI/.mi/state.json');
      return !!stateText && /"kind"\s*:\s*"issues"/.test(stateText);
    })) throw new Error('Workspace state did not settle before reload');
    let dialogError:unknown;
    const acceptUnload = (dialog: import('../../plugin/node_modules/@playwright/test/index.js').Dialog) =>
      (dialog.type()==='beforeunload'?dialog.accept():dialog.dismiss()).catch(error=>{
        // Another CDP client (the lab host) may already have handled this dialog.
        if(!String(error).includes('No dialog is showing')) dialogError=error;
      });
    this.p.on('dialog',acceptUnload);
    try { await this.p.reload({waitUntil:'domcontentloaded'}); }
    finally { this.p.off('dialog',acceptUnload); }
    await this.p.locator(nav+'[data-nav=today]').waitFor({timeout:30000});
    if(dialogError) throw dialogError;
    if (reset) await this.dismiss();
  }
  async pointer(target: Locator, op: string, size: number) {
    const p=this.p;
    if (await p.locator('.ftb:visible').count()) await p.keyboard.press('ArrowRight');
    if (op==='hover') return target.hover();
    if (op==='double') return target.dblclick();
    if (op==='menu') {
      await target.click({button:'right'});
      const item = p.locator('.menu:visible .menu-item:not(.is-disabled)').filter({hasText:/굵게|기울임|선택 해제|전체 선택|상세 보기/}).first();
      if (await item.isVisible()) await item.click();
      else await p.keyboard.press('Escape');
      return;
    }
    if (op==='drag') {
      await target.hover();
      await target.waitFor();
      const box=await target.boundingBox();
      if (!box) throw new Error('Drag target disappeared');
      await p.mouse.down();
      try { await p.mouse.move(box.x+box.width/2+size*7,box.y+box.height/2,{steps:3}); }
      finally { await p.mouse.up(); }
      return;
    }
    await target.click();
  }
  async perform(a: Operation, marker: string): Promise<Probe> {
    const {op,screen:s,keys,target,size}=a, p=this.p, k=p.keyboard;
    if (op==='open'||this.screen!==s) await this.open(s);
    if (op==='open') return {};
    if (op==='linkedDetail') {
      await p.locator('.mi-note:visible [data-note-action=detail]').first().click();
      await p.locator('.mi-peek:visible').waitFor();
      await k.press('Shift+Tab');
      await k.type(keys);
      return {expected:{[note('plain')]:this.base[note('plain')]},checkpoint:'linked'};
    }
    const t=this.target(s,target);
    if (['click','double','drag','menu','hover'].includes(op)) {
      // End scrolls synchronously, but the virtual rows are recycled next frame.
      // Re-enter the view when the fixture has scrolled away, even if its old DOM still exists.
      const scrolled=['tree','class','free'].includes(s) &&
        await p.locator('.mi-structure .st:visible').first().evaluate(el=>el.scrollTop>0);
      if (scrolled || !await t.isVisible()) await this.open(s);
      await this.pointer(t,op,size);
      // Dismissing a native context menu with Escape can close Finder itself.
      if (s==='issues' || board.includes(s) && op==='double' ||
          s==='finder' && op==='menu' && !await t.isVisible()) this.screen=undefined;
    } else if (op==='key') {
      await k.press(keys);
      if (keys==='Control+f') await k.press('Escape');
      if (['Alt+1','Alt+2'].includes(keys) || keys==='Escape' && ['month','detail','finder'].includes(s)) this.screen=undefined;
    } else if (op==='letter'||op==='burst') {
      await k.type(keys);
      if (op==='burst') await k.press('Backspace');
    } else if (op==='korean') await k.insertText(keys);
    else if (op==='compose'||op==='composeSwitch') {
      const text=op==='compose'?keys:'한';
      await this.cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
      if (op==='composeSwitch') {
        // compositionend commits in a microtask. Retain the departing model through blur.
        const departure=await p.evaluateHandle(()=>{
          const el=document.activeElement?.closest('.le');
          return el && (window as any).app.plugins.plugins['mi-planner'].host.finder.focused(document,el);
        });
        try {
          await this.nav(s==='plain'?'today':'issues'); this.screen=undefined;
          await this.cdp.send('Input.insertText',{text});
          const departed=await departure.evaluate(editor=>editor && {path:editor.path,text:editor.text()});
          return {departed};
        } finally { await departure.dispose(); }
      }
      await this.cdp.send('Input.insertText',{text});
    } else if (op==='paste') {
      await p.evaluate(text=>{
        const data=new DataTransfer();
        data.setData('text/plain',text);
        document.activeElement?.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
      },keys);
    } else if (op==='convert') {
      await this.target(s).click();
      await k.press('Control+End');
      await k.press('Enter');
      await k.type('![[F84.png]]');
      await p.locator('.mi-note:visible .le-image').last().waitFor();
      await k.press('Delete');
      return {};
    } else if (op==='planEdit'||op==='planUndo') {
      await t.dblclick();
      // A preceding key may finish undo/redo during the double click. The bytes to
      // restore are those at the start of this edit, before the first typed key.
      const before=read(this.vault,plan)!;
      await k.type(marker);
      await k.press('Enter');
      if (!await until(()=>!!read(this.vault,plan)?.includes('\t'+marker+'\t'))) return {accepted:marker,refused:true};
      if (op==='planEdit') return {accepted:marker};
      await k.press('Control+z');
      if (await until(()=>read(this.vault,plan)===before) && before===this.base[plan]) {
        await this.nav('today');
        await p.locator(root+'.mi-jr').first().waitFor();
        await this.open('plan');
        await t.click();
        await k.press('Control+z');
        await until(async()=>read(this.vault,plan)!==before||await p.locator('.notice:visible').filter({hasText:/되돌릴 변경이 없/}).count()>0);
      }
      return {expected:{[plan]:before},checkpoint:'undo'};
    } else if (op==='splitEdit') {
      await this.target(s).click(); await k.press('End'); await k.press('Enter'); await k.insertText(marker);
      await this.target(s,'last').click(); await k.press('Home'); await k.press('ArrowRight'); await k.press('Delete');
      return {accepted:marker};
    } else if (op==='toast') {
      await t.click();await k.press('Home');await k.press('Shift+End');await k.press('Control+b');
      await this.nav('issues');this.screen=undefined;
      const undo=p.locator('.mi-undo-toast:visible button').last();
      if(await undo.isVisible()) await undo.click();
    } else if (['outside','rename','move','delete'].includes(op)) {
      const file=note('race');
      restore(this.vault,{[file]:this.base[file]});
      await this.openNote('race');
      await this.target('plain').click(); await k.press('End');
      await k.insertText(marker);
      const accepted=(await this.target('plain').innerText()).includes(marker);
      let external:string|undefined;
      if (op==='outside') {
        external='external'+marker.slice(1);
        restore(this.vault,{[file]:this.base[file]+'\n'+external});
      } else if (op==='delete') trash(this.vault,file);
      else {
        const destination=moved[op==='rename'?0:1];
        trash(this.vault,destination);
        renameSync(join(this.vault,file),join(this.vault,destination));
      }
      this.screen=undefined;
      return {file,accepted:accepted?marker:undefined,refused:!accepted,external,checkpoint:op};
    } else if (op==='redraw') {
      const file=note(s), external='external'+marker.slice(1);
      await t.click();
      await k.down('Shift');
      try {
        restore(this.vault,{[file]:this.base[file].replace('F84 alpha',external)});
        await p.locator('.mi-note:visible .le-t').filter({hasText:external}).first().waitFor();
        await k.insertText(marker);
      } finally { await k.up('Shift'); }
      const accepted=(await p.locator('.mi-note:visible .le').first().innerText()).includes(marker);
      return {file,external,accepted:accepted?marker:undefined,checkpoint:'redraw'};
    } else if (op==='history') {
      // Use a clean note and two separate transactions. Check each boundary,
      // including undo past the first transaction and redo back to the end.
      const file=note(s), original=read(this.vault,file)!;
      await k.press('Control+End');
      await k.insertText(marker);
      if (!await until(()=>!!read(this.vault,file)?.includes(marker))) return {accepted:marker,refused:true};
      const first=read(this.vault,file)!;
      await k.press('Enter');
      if (!await until(()=>!!read(this.vault,file)?.includes(marker+'\n'))) return {refused:true};
      const last=read(this.vault,file)!;
      for (const [key,expected] of [['Control+z',first],['Control+z',original],['Control+z',original],
          ['Control+Shift+z',first],['Control+Shift+z',last]]) {
        await k.press(key);
        if (!await until(()=>read(this.vault,file)===expected)) return {expected:{[file]:expected},checkpoint:key};
      }
      return {expected:{[file]:last},checkpoint:'history'};
    } else if (op==='tab') {
      await k.press('Control+t');await p.locator('.mod-root [data-type=empty]:visible').first().waitFor();
      await k.press('Control+w');this.screen=undefined;
    } else if (op==='roundtrip'||op==='close'||op==='reload') {
      await t.click();await k.press('Control+End');
      const file=note(s), original=read(this.vault,file)!;
      await k.insertText(marker);
      const accepted=(await this.target(s,'last').innerText()).includes(marker);
      if (op==='roundtrip') {
        if (!await until(()=>!!read(this.vault,file)?.includes(marker))) return {accepted:marker,refused:true};
        const edited=read(this.vault,file)!;
        await k.press('Control+z');
        if (!await until(()=>read(this.vault,file)===original)) return {expected:{[file]:original},checkpoint:'undo'};
        await k.press('Control+Shift+z');
        await until(()=>read(this.vault,file)===edited);
        return {expected:{[file]:edited},checkpoint:'redo'};
      }
      if (op==='reload') await this.reload();
      else { await k.press('Control+w'); this.screen=undefined; }
      return {accepted:accepted?marker:undefined,checkpoint:op,refused:!accepted};
    } else throw new Error('Unknown operation '+op);
    return {};
  }
}
