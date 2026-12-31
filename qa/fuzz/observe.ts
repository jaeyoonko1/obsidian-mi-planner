import type { Page } from '../../plugin/node_modules/@playwright/test/index.js';
import type { Operation } from './operations';
import { readDocument } from '../../plugin/src/core/markdown/serialize';
import { foldEnd } from '../../plugin/src/editor/fold';

export function observe(p: Page) {
  return p.evaluate(()=>{
    const visible=(e:Element)=>!!e.getClientRects().length && getComputedStyle(e).visibility!=='hidden' && !e.closest('[hidden],.mi-ghost');
    const active=document.activeElement as HTMLElement;
    const modal=Array.from(document.querySelectorAll('dialog[open],.mi-peek:not(.mi-closing),.mi-palette,.modal')).find(visible);
    const editors=Array.from(document.querySelectorAll('.mod-root .mi-note .le,.jr-day.selected .le,[data-day-panel] .le')).filter(visible);
    // Escape leaves focus on the pane. The first editor may be a different copy of the same note.
    const editor=active.closest('.le') ?? editors.find(el=>el.closest('.mi-root')===active) ??
      editors.find(el=>el.closest('.workspace-leaf.mod-active')) ?? editors[0];
    // Find reads the mounted editor's full Markdown, including hidden folds, markup and other columns.
    type Finder={focused(doc:Document,target:Element):{path:string;text():string}|undefined};
    type Host={finder:Finder;saving:number;data:{drafts:{states:Iterable<{path:string;state:string}>}}};
    const host=(window as Window & {app?:{plugins:{plugins:Record<string,{host:Host}>}}}).app?.plugins.plugins['mi-planner'].host;
    const live=editor && host?.finder.focused(document,editor);
    const cell=active.matches('textarea.note-excel-field') && active.closest<HTMLElement>('td[data-excel-row]');
    const rows=editor ? Array.from(editor.querySelectorAll<HTMLElement>('.le-l')) : [];
    const selected=(node:Node|null)=>{
      const row=(node instanceof Element?node:node?.parentElement)?.closest<HTMLElement>('.le-l');
      return row ? rows.indexOf(row) : -1;
    };
    const sel=getSelection();
    const start=selected(sel?.anchorNode??null), end=selected(sel?.focusNode??null);
    const text=(row:HTMLElement)=>row.querySelector('.le-image-name')?.textContent ??
      row.querySelector('.le-t')?.textContent?.replace(/\u200b/g,'') ??
      row.getAttribute('data-src') ?? row.innerText;
    const title=document.querySelector<HTMLInputElement>('.mod-root .mod-active [data-note-title]');
    const focusBox=active.getBoundingClientRect();
    const focus=visible(active) && focusBox.bottom>0 && focusBox.right>0 && focusBox.top<innerHeight && focusBox.left<innerWidth;
    const warning=Array.from(document.querySelectorAll('.notice,.le-conflict,.mi-undo-toast,[role=alert],.mi-status,.mi-save-state'))
      .filter(visible).map(e=>e.textContent).join(' ');
    return {
      source:live ? {path:live.path,text:live.text()} : undefined,
      excelEdit:cell ? {row:cell.dataset.excelRow,column:cell.dataset.excelColumn,value:(active as HTMLTextAreaElement).value} : undefined,
      edge:rows.findIndex(row=>!row.hasAttribute('data-row') && row.matches('.k-p') && row.querySelector('.le-t')?.textContent===''),
      closed:rows.flatMap((row,i)=>row.querySelector('.le-f.closed')?[i]:[]),
      saving:!!live && (host!.saving>0 || [...host!.data.drafts.states].some(d=>d.path===live.path && ['pending','saving'].includes(d.state))),
      lines:rows.map(text), start, end, focus, title:title?.value, day:editor?.closest<HTMLElement>('[data-day]')?.dataset.day, editor:editors.indexOf(editor),
      editing:!!active.closest('.le'), field:active.matches('input,textarea,[contenteditable=true]'),
      resume:!!live && !!editor.closest('.mi-note') && !modal && (active===editor.closest('.mi-root') ||
        active===document.body && !!editor.closest('.workspace-leaf.mod-active')),
      issueField:active.matches('.mi-peek [data-input=title]'), planField:!!active.closest('.mi-plan .c-ppid'),
      modal:!!modal, overlay:!!document.querySelector('dialog[open],.menu,.modal,.mi-peek:not(.mi-closing)'), owned:!modal||modal.contains(active), active:active.tagName+'.'+active.className, input:active instanceof HTMLInputElement||active instanceof HTMLTextAreaElement?active.value:undefined, label:active.getAttribute('aria-label'),
      warning:/저장 안 됨|저장하지|저장할 수 없|저장 못|저장되지|저장 실패|충돌|다른 곳|바뀌|바꿨|삭제됐|없어요|안 돼|실패|제외|누락|다시 시도|초안/.test(warning),
      notice:warning.slice(-320),
      values:editor?Array.from(editor.querySelectorAll<HTMLTextAreaElement>('.note-table-cell:not(.note-excel-field),td[data-excel-row]')).map(e=>e.querySelector<HTMLTextAreaElement>('textarea')?.value??e.value??e.innerText):[],
      peer:editors.map(e=>Array.from(e.querySelectorAll<HTMLElement>('.le-l')).map(text).join('\n')),
      plan:Array.from(document.querySelectorAll<HTMLElement>('.mi-plan .grr[data-step] .c-ppid')).filter(visible).map(e=>e.querySelector<HTMLInputElement>('input')?.value??e.innerText),
      issue:Array.from(document.querySelectorAll<HTMLTextAreaElement>('.mi-peek [data-input=title]')).find(visible)?.value,
    };
  });
}
export type View = Awaited<ReturnType<typeof observe>>;

export function matchesSource(view:View,path:string,body:string|undefined) {
  if(view.source?.path!==path) return true;
  return body!==undefined && shownSource(view)?.text===body;
}

export function shownSource(view:View) {
  if(!view.source || !view.excelEdit) return view.source;
  const {path,text}=view.source, edit=view.excelEdit;
  // Find exposes the committed model until blur. An Excel preview changes only its active cell.
  const block=/^`{3}mi-excel-table(\r?\n)([\s\S]+?)\r?\n`{3}/m.exec(text);
  if(!block || !edit.column || !edit.row) return;
  try {
    type Cell={displayText:string;value:unknown};
    const table=JSON.parse(block[2]) as {columns:string[];rows:{id:string;cells:(Cell|null)[]}[]};
    const row=table.rows.find(r=>r.id===edit.row), index=table.columns.indexOf(edit.column);
    if(!row || row.cells[index]===undefined) return;
    const cell=row.cells[index];
    if((cell?.displayText??'')===edit.value) return view.source;
    row.cells[index]={...cell,displayText:edit.value,value:null};
    return {path,text:text.replace(block[2],()=>JSON.stringify(table,null,2).replaceAll('\n',block[1]))};
  } catch(error) { if(error instanceof SyntaxError) return; throw error; }
}

export function contentChanged(before:View,after:View) {
  return before.lines.join('\n')!==after.lines.join('\n') || JSON.stringify(before.values)!==JSON.stringify(after.values) ||
    before.issue!==after.issue || JSON.stringify(before.plan)!==JSON.stringify(after.plan) ||
    before.source?.text!==after.source?.text;
}

export function routedInput(before:View,after:View,disk:string|undefined) {
  if (!before.owned) return false;
  if (!contentChanged(before,after)) return true;
  // note.ts resumes the pane's own saved caret on a writing key after Escape.
  if (before.editing || before.resume && after.editing) return before.editor===after.editor && before.source?.path===after.source?.path &&
    before.issue===after.issue && JSON.stringify(before.plan)===JSON.stringify(after.plan);
  if (before.issueField) return !contentChanged({...before,issue:after.issue},after);
  if (before.planField) return !contentChanged({...before,plan:after.plan},after);
  if (before.field) return false;
  // A focused detail shell can finish loading during paste, but may not alter the stored title.
  if (!before.modal || before.active!==after.active || before.issue!==undefined || after.issue===undefined) return false;
  const title=/^title:[ \t]*(.*)$/m.exec(disk??'')?.[1]?.trim();
  return (title===after.issue || title===JSON.stringify(after.issue)) && !contentChanged({...before,issue:after.issue},after);
}

export function range(before: View, after: View, a: Operation): [number,number]|undefined {
  if (a.op==='convert') return [before.lines.length,before.lines.length];
  if (!before.editing || before.editor!==after.editor || before.title!==after.title ||
      !['letter','korean','compose','paste','burst','key'].includes(a.op) ||
      /Control\+(Shift\+)?[zy]|Alt\+|Escape/.test(a.keys) || before.values.length) return;
  let lo=Math.min(before.start,before.end),hi=Math.max(before.start,before.end);
  if (lo<0) return [before.lines.length,before.lines.length];
  if (a.keys==='Backspace') lo=Math.max(0,lo-1);
  if (a.keys==='Delete') hi=Math.min(before.lines.length-1,hi+1);
  return [lo,hi];
}

const normalize=(s:string)=>s.replace(/\r/g,'').replace(/\u200b/g,'').replace(/\\([*_[\]#>\-])/g,'$1').replace(/\*\*|__|~~|==/g,'').replace(/\*([^*\n]+)\*/g,'$1');
export function matches(v: View, disk: string|undefined, a: Operation) {
  if (disk===undefined) return false;
  if (a.screen==='plan') return v.plan.every((value,i)=>disk.split('\n')[i+1]?.split('\t')[7]===value);
  if (a.screen==='detail') {
    const title=/^title:[ \t]*(.*)$/m.exec(disk)?.[1]?.trim();
    return v.issue===undefined || title===v.issue || title===JSON.stringify(v.issue);
  }
  const body=normalize(disk.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'').replace(/!\[\[([^\]]+)\]\]/g,'$1'));
  if (v.values.length && a.screen==='excel') {
    const raw=disk.match(/`{3}mi-excel-table\s+([\s\S]+?)\s*`{3}/)?.[1];
    if (!raw) return false;
    try {
      const table=JSON.parse(raw) as {rows:{cells:({displayText:string}|null)[]}[]};
      const cells=table.rows.flatMap(r=>r.cells.map(c=>c===null?'':c.displayText));
      return cells.length===v.values.length && cells.every((c,i)=>v.values[i]===c);
    } catch(e) { if (e instanceof SyntaxError) return false; throw e; }
  }
  if (v.values.length) return v.values.every(value=>body.includes(value));
  if (!v.lines.length) return true;
  if (['plain','split','picture','day','week','month'].includes(a.screen) && !/[!#>*_\[\]\t`]|^- /m.test(body) && !disk.includes('![[')) {
    if(v.closed?.length) {
      if(v.source?.text!==disk) return false;
      const {rows}=readDocument(disk);
      const visible:string[]=[];
      for(let i=0;i<rows.length;) {
        const row=rows[i];
        if(row.type!=='line') return false;
        visible.push(normalize(row.text));
        i=v.closed.includes(visible.length-1)?foldEnd(rows,i):i+1;
      }
      return visible.join('\n').replace(/\n$/,'')===normalize(v.lines.join('\n')).replace(/\n$/,'');
    }
    return body.replace(/^ +/gm,'').replace(/\n$/,'')===normalize(v.lines.join('\n')).replace(/\n$/,'');
  }
  let pos=0;
  return v.lines.every(line=>{
    const token=normalize(line).replace(/^Markdown 블록[^\n]*\n/,'').trim();
    const i=body.indexOf(token,pos);
    if (i<0) return false;
    pos=i+token.length;
    return true;
  });
}

export function warned(view:View,path:string) {
  const named=view.notice.includes(path.split('/').pop()!);
  return view.warning && (named || !/저장 안 됨 · F84-|저장하지 못한 초안이 있어요/.test(view.notice) ||
    /내 글로 저장|바깥 글 쓰기|충돌|다시 시도|삭제됐|다른 곳/.test(view.notice));
}
