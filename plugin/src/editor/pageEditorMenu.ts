import type { Menu } from 'obsidian';
import { command, submenu } from '../ui/menu';
import { bindTopLayerMotion } from '../ui/motion';
import type { Context, Issue } from '../contract';
import { dateChoices } from '../core/dates';
import { COLORS, HIGHLIGHTS, SIZES } from '../core/markdown/sanitize';
import { linkIcon, plainText, styledChars, type Style } from '../core/markdown/inline';
import type { Row } from '../core/markdown/serialize';
import { lineIssue, type LineKind } from '../core/markdown/lines';
import { editable, samePoint, type EditorSelection } from './keys';
import { contentRange, selectAll, placeSelection, readSelection } from './selection';
import { canLaunch, localPath } from '../core/markdown/fileLink';
import { followLink } from './links';
import { pageBlock, pageLink, pageLinkIcon, pageStyle } from './pageFormat';
import type { JournalRowAction } from './lineEditor/rows';

export function pageLinkDialog(root: HTMLElement, prepare: (url:string) => () => void) {
  const doc = root.ownerDocument;
  const dialog = doc.createElement('dialog');
  dialog.className = 'mod mi-structure-dialog mi-page-dialog';
  dialog.setAttribute('aria-label','링크 걸기');
  dialog.innerHTML = '<form class="mi-structure-form"><div class="mh"><h2>링크 걸기</h2></div>' +
    '<div class="mb"><label class="mi-dialog-label">링크 주소<input name="url" required placeholder="https://"></label>' +
    '<p role="alert" class="red"></p></div><div class="mf"><span class="sp"></span>' +
    '<button type="button" class="btn">취소</button><button type="submit" class="btn pri">링크 걸기</button></div></form>';
  const input = dialog.querySelector('input')!;
  dialog.querySelector('button')!.onclick = () => dialog.close();
  input.onkeydown = e => { if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) e.preventDefault(); };
  dialog.querySelector('form')!.onsubmit = e => {
    e.preventDefault();
    try {
      const commit = prepare(input.value.trim());
      dialog.close();
      root.focus();
      commit();
    } catch (error) {
      dialog.querySelector('[role=alert]')!.textContent = error instanceof Error ? error.message : '주소를 확인하세요.';
      input.focus();
    }
  };
  bindTopLayerMotion(dialog);
  root.closest('.mi-root')!.append(dialog);
  dialog.showModal();
  input.focus();
}

// MI_Planner f04aa8c web/js/note-menu.js:8–67, contextmenu.js:88–98.
export function pageEditorMenu(ctx: Context, root: HTMLElement, menu: Menu, event: MouseEvent, journal: boolean,
  selection: EditorSelection, actions: {
    rows: () => Row[];
    enabled: () => boolean;
    promote?: () => Promise<void>;
    journalRows?: (action: JournalRowAction, first: number, last: number) => Promise<void>;
    editorOptions: (menu: Menu) => void;
    /** The line is becoming a task and its issue is still being saved. */
    pending: boolean;
    unlink: () => void;
    move: (direction: 'up' | 'down') => void;
    patch: (issue:Issue, fields:Partial<Issue>) => Promise<void>;
    checkpoint: () => void;
    changed: (range: EditorSelection) => void;
    format: (op: string | Partial<Style>, range: EditorSelection) => void;
    paste: () => Promise<void>;
  }) {
  const doc = root.ownerDocument;
  const view = doc.defaultView!;
  const rows = actions.rows();
  const { start, end } = selection;
  const selected = !samePoint(start, end);
  const link = (event.target as Element).closest<HTMLElement>('.wl[data-link]');
  const last = end.index > start.index && !end.offset ? end.index - 1 : end.index;
  const entries = rows.slice(start.index, last + 1);
  const snapshots = entries.map(row => editable(row) ? { text: row.text, kind: row.kind, mark: row.mark, link: row.link } : null);
  const stale = () => !actions.enabled() || !root.isConnected || actions.rows() !== rows || entries.some((row,i) => {
    if (rows[start.index + i] !== row) return true;
    const expected = snapshots[i];
    return editable(row) && expected && (row.text !== expected.text || row.kind !== expected.kind ||
      row.mark !== expected.mark || row.link !== expected.link);
  });
  const bounds = (index: number, length: number) => ({
    from: index === start.index ? start.offset : 0,
    to: index === end.index ? end.offset : length,
  });
  const editableOnly = entries.length > 0 && entries.every(editable);
  const styles = editableOnly ? entries.flatMap((row,i) => {
    const chars = styledChars(row.text);
    const { from, to } = bounds(start.index + i, chars.length);
    return (selected ? chars.slice(from, to) : chars).map(char => char.style);
  }) : [];
  const isStyle = <K extends keyof Style>(prop: K, value: Style[K]) =>
    styles.length > 0 && styles.every(style => style[prop] === value);
  let ran = false;
  function restoreSelection() {
    if (!ran && doc.activeElement === root && !stale()) placeSelection(root,rows,selection);
  }
  function guarded(run: () => void | Promise<void>) {
    return async () => {
      ran = true;
      root.focus({preventScroll:true});
      try {
        if (stale()) throw Error('본문이 바뀌었어요. 다시 선택하세요.');
        placeSelection(root,rows,selection);
        await run();
      }
      catch (error) { ctx.notify(error instanceof Error ? error.message : '선택한 글을 다시 확인하세요.'); }
    };
  }
  function action(parent: Menu, label: string | DocumentFragment, run: () => void | Promise<void>, disabled = false,
    checked?: boolean) {
    command(parent,label,guarded(run),{disabled,checked});
  }
  function modify(fn: (row: Extract<Row, {type:'line'}>, from: number, to: number, index: number) => void) {
    if (!entries.every(editable)) throw Error('표와 읽기 전용 블록을 제외하고 선택하세요.');
    if (entries.length > 1) {
      const visible = new Set([...root.querySelectorAll<HTMLElement>('.le-l[data-row]')].map(el => Number(el.dataset.row)));
      if (entries.some(row => !visible.has(row.id))) throw Error('접힌 줄을 펼치고 다시 선택하세요.');
    }
    const next = entries.map((row,i) => {
      const draft = { ...row };
      const { from, to } = bounds(start.index + i, plainText(row.text).length);
      fn(draft,from,to,i);
      return draft;
    });
    actions.checkpoint();
    next.forEach((draft,i) => Object.assign(entries[i],draft));
    actions.changed(selection);
  }
  const style = (value: Partial<Style>) => modify((row,from,to) => {
    if (!selected || from < to) row.text = pageStyle(row.text,from,to,value);
  });
  async function plainPaste() {
    actions.checkpoint();
    if (doc.execCommand('pasteAndMatchStyle')) return;
    let value: string;
    try { value = await view.navigator.clipboard.readText(); }
    catch {
      throw Error('클립보드를 읽지 못했어요. Ctrl+Shift+V로 붙여넣으세요.');
    }
    const current = readSelection(root,rows);
    if (stale() || doc.activeElement !== root || !current || !samePoint(start,current.start) || !samePoint(end,current.end)) {
      throw Error('붙여넣을 위치가 바뀌었어요. 다시 선택하세요.');
    }
    if (!value) return;
    const data = new view.DataTransfer();
    data.setData('text/plain',value);
    root.dispatchEvent(new view.ClipboardEvent('paste',{ bubbles: true, cancelable: true, clipboardData: data }));
  }
  const keyed = (text: string, keys: string) => {
    const label = doc.createDocumentFragment();
    const title = doc.createElement('span');
    title.textContent = text;
    const shortcut = doc.createElement('kbd');
    shortcut.textContent = keys;
    shortcut.setAttribute('aria-hidden','true');
    label.append(title,' ',shortcut);
    return label;
  };
  const first = entries[0];
  const inText = event.target === root ? event.button !== 2 : (event.target as Element).closest(journal ? '.le-l' : '.le-t');
  const change = inText && editable(first) && editable(rows[last]) && actions.journalRows;
  const issue = inText && entries.length === 1 && editable(first) && lineIssue(first);
  const task = journal && change && editable(first) && first.link && issue && ctx.data.issues.get(issue);
  if (task) {
    const done = task.status === 'done';
    action(menu,done ? '완료 취소' : '완료',()=>actions.patch(task,{status:done?'todo':'done'}));
    for (const field of ['planned','due'] as const) {
      submenu(menu,field==='planned'?'할 날':'납기',root,sub=>{
        for (const [date,label] of dateChoices(field,ctx.today)) {
          const title = date ? label+' · '+Number(date.slice(5,7))+'/'+Number(date.slice(8)) : label;
          action(sub,title,()=>date===task[field] ? undefined : actions.patch(task,{[field]:date}),false,task[field]===date);
        }
      });
    }
    action(menu,'상세 열기',()=>{ ctx.select({issue:task.id}); return ctx.open('inspector',task.id); });
  } else if (issue) {
    action(menu,issue + ' 열기',() => { ctx.select({issue}); return ctx.open('inspector',issue); });
    menu.addSeparator();
  } else if (inText && actions.promote && !actions.pending) {
    action(menu,keyed(journal ? '할 일로 만들기' : '할 일로 추가','Ctrl+Shift+Enter'),actions.promote);
    menu.addSeparator();
  }
  if (change) {
    command(menu,'다음 날로 옮기기',() => {
      ran = true;
      if (!actions.enabled() || !root.isConnected) return ctx.notify('일지를 다시 열고 옮길 줄을 선택하세요.');
      void change('move',start.index,last);
    });
    if (task || actions.pending) action(menu,'할 일 풀기',actions.unlink);
    else action(menu,'복제',() => change('duplicate',start.index,last));
    action(menu,keyed('위로 옮기기','Alt+↑'),() => actions.move('up'));
    action(menu,keyed('아래로 옮기기','Alt+↓'),() => actions.move('down'));
    menu.addSeparator();
  }
  let edit = menu, styleMenu = menu;
  if (journal && selected) action(menu,'복사',()=>{
    if (!doc.execCommand('copy')) throw Error('복사하지 못했어요. Ctrl+C로 다시 시도하세요.');
  });
  if (journal) {
    submenu(menu,'편집',root,sub=>{ edit = sub; });
    submenu(menu,'서식',root,sub=>{ styleMenu = sub; });
    if (task && change) action(edit,'복제',() => change('duplicate',start.index,last));
  }
  for (const [label, op] of [['잘라내기','cut'],['복사','copy']]) action(edit,label,() => {
    if (op === 'cut') actions.checkpoint();
    if (!doc.execCommand(op)) throw Error('클립보드에 접근하지 못했어요. 키보드 단축키로 다시 시도하세요.');
  }, !selected);
  action(edit,'붙여넣기',() => { actions.checkpoint(); return actions.paste(); });
  action(edit,'텍스트로 붙여넣기',plainPaste);
  action(edit,'모두 선택', () => selectAll(root,true));
  if (!journal) menu.addSeparator();
  const canFormat = entries.some(editable);
  const format = (parent: Menu, op: string, label: string, state?: { checked: boolean; value: Partial<Style> }) => {
    action(parent,label,() => { actions.checkpoint(); actions.format(state?.value ?? op,selection); },!canFormat,state?.checked);
  };
  for (const [op,label] of [['bold','굵게'],['italic','기울임'],['underline','밑줄'],['strike','취소선']] as const) {
    const checked = isStyle(op,true);
    format(styleMenu,op,label,{ checked, value: { [op]: !checked } });
  }
  const highlighted = isStyle('highlight',HIGHLIGHTS[0]);
  format(styleMenu,'highlight','형광펜',{ checked: highlighted, value: { highlight: highlighted ? '' : HIGHLIGHTS[0] } });
  if (!journal) submenu(menu,'문단 모양',root,block => {
    const kinds: Array<[LineKind|'check',string]> = [['p','본문'],['h1','제목 1'],['h2','제목 2'],['h3','제목 3'],
      ['b','글머리 목록'],['n','번호 목록'],['check','체크 목록']];
    for (const [kind,label] of kinds) {
      const checked = editableOnly && entries.every(row => kind === 'check' ? row.kind === 'b' && !!row.mark :
        row.kind === kind && (kind !== 'b' || !row.mark));
      action(block,label,() => modify((row,_from,_to,i) => pageBlock(row,kind,i+1)),!editableOnly,checked);
    }
  });
  styleMenu.addSeparator();
  submenu(styleMenu,'글자 크기',root,size => {
    for (const px of SIZES) action(size,px + 'px', () => style({ size: px === 13 ? 0 : px }),!editableOnly,
      styles.length > 0 && styles.every(style => (style.size || 13) === px));
    size.addSeparator();
    format(size,'larger','글자 키우기');
    format(size,'smaller','글자 줄이기');
  });
  for (const prop of ['color','highlight'] as const) {
    const palette = prop === 'color' ? COLORS : HIGHLIGHTS;
    const names = prop === 'color' ? ['검정','진한 빨강','진한 주황','진한 초록','진한 파랑','보라','회색','빨강','주황','초록','파랑'] :
      ['노랑','연두','하늘','분홍','주황'];
    submenu(styleMenu,prop === 'color' ? '글자색' : '형광펜 색',root,colors => {
      action(colors,'없음',() => style({ [prop]: '' }),!editableOnly,isStyle(prop,''));
      palette.forEach((color,i) => {
        const title = doc.createDocumentFragment();
        const swatch = doc.createElement('span');
        swatch.className = 'mi-menu-swatch';
        swatch.setAttribute('aria-hidden','true');
        swatch.style.color = color;
        title.append(swatch,names[i]);
        action(colors,title,() => style({ [prop]: color }),!editableOnly,isStyle(prop,color));
      });
    });
  }
  styleMenu.addSeparator();
  format(styleMenu,'clear','서식 지우기');
  if (journal) {
    actions.editorOptions(edit);
    if (change) {
      menu.addSeparator();
      menu.addItem(item => item.setTitle('줄 삭제').setIcon('trash-2').setWarning(true)
        .onClick(guarded(() => change('delete',start.index,last))));
    }
    return restoreSelection;
  }
  menu.addSeparator();
  if (link) {
    const target = link.dataset.link!;
    const local = localPath(target);
    action(menu,local ? (canLaunch(local) ? '기본 앱에서 열기' : '탐색기에서 보기') : '링크 열기', () => followLink(ctx,target));
    action(menu,'링크 주소 복사', () => void doc.defaultView!.navigator.clipboard.writeText(target)
      .catch(() => ctx.notify('주소를 복사하지 못했어요. 클립보드 권한을 확인하세요.')));
    const edit = (change: (text: string, from: number, to: number) => string) => () => {
      if (!link.isConnected) throw Error('링크가 바뀌었어요. 다시 선택하세요.');
      const text = link.closest('.le-t')!;
      const offset = contentRange(text,link).toString().length;
      const index = rows.findIndex(item => item.id === Number(link.closest<HTMLElement>('[data-row]')?.dataset.row));
      const row = rows[index];
      if (!editable(row)) throw Error('링크를 다시 선택하세요.');
      const next = change(row.text, offset, offset + (link.textContent?.length ?? 0));
      if (plainText(next) === plainText(row.text)) {
        actions.checkpoint();
        row.text = next;
        return actions.changed(selection);
      }
      // The words changed length, so an old selection would point at other letters.
      actions.checkpoint();
      row.text = next;
      actions.changed({ start: { index, offset }, end: { index, offset } });
    };
    if (link.matches('.md-link')) action(menu,'아이콘으로 표시',
      edit((text,from,to) => pageLinkIcon(text,from,to).text),false,link.textContent === linkIcon);
    action(menu,'링크 해제',edit((text,from,to) => pageLink(text,from,to,null)));
  } else {
    action(menu,'링크 걸기…', () => {
      const first = rows[start.index];
      if (!editable(first)) return;
      const original = first.text;
      pageLinkDialog(root,url => {
        if (stale() || first.text !== original) throw Error('본문이 바뀌었어요. 취소하고 다시 선택하세요.');
        const text = pageLink(first.text,start.offset,end.offset,url);
        return () => { actions.checkpoint(); first.text = text; actions.changed(selection); };
      });
    }, !selected || start.index !== end.index);
  }
  action(menu,'표 삽입', () => {
    actions.checkpoint();
    root.closest('.mi-editor')!.querySelector<HTMLButtonElement>('[data-xl=plain]')!.click();
  });
  actions.editorOptions(menu);
  return restoreSelection;
}
