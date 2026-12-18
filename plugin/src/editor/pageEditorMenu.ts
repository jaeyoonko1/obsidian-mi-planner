import { bindTopLayerMotion, hideWithMotion } from '../ui/motion';
import type { Context } from '../contract';
import { COLORS, HIGHLIGHTS, SIZES } from '../core/markdown/sanitize';
import { plainText } from '../core/markdown/inline';
import type { Row } from '../core/markdown/serialize';
import type { LineKind } from '../core/markdown/lines';
import { editable, samePoint, type EditorSelection } from './keys';
import { placeSelection } from './selection';
import { followLink } from './links';
import { pageBlock, pageLink, pageStyle } from './pageFormat';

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
export function pageEditorMenu(ctx: Context, root: HTMLElement, menu: HTMLElement, event: MouseEvent, rows: Row[],
  selection: EditorSelection, changed: (range: EditorSelection) => void, enabled: () => boolean) {
  const doc = root.ownerDocument;
  const { start, end } = selection;
  const selected = !samePoint(start, end);
  const link = (event.target as Element).closest<HTMLElement>('.wl[data-link]');
  const last = end.index > start.index && !end.offset ? end.index - 1 : end.index;
  const entries = rows.slice(start.index, last + 1);
  const stale = () => !enabled() || !root.isConnected || entries.some((row,i) => rows[start.index + i] !== row);
  const group = doc.createElement('div');
  group.className = 'page-text-actions';
  menu.prepend(group);
  function button(parent: Element, label: string, run: () => unknown, disabled = false) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.disabled = disabled;
    b.onclick = () => {
      hideWithMotion(menu);
      if (stale()) return;
      root.focus();
      placeSelection(root,rows,selection);
      try { run(); }
      catch (error) { ctx.notify(error instanceof Error ? error.message : '선택한 글을 다시 확인하세요.'); }
    };
    parent.append(b);
    return b;
  }
  function options(label: string) {
    const details = doc.createElement('details');
    const summary = doc.createElement('summary');
    summary.textContent = label;
    details.append(summary);
    group.append(details);
    return details;
  }
  function modify(fn: (row: Extract<Row, {type:'line'}>, from: number, to: number, index: number) => void) {
    if (!entries.every(editable)) throw Error('표와 읽기 전용 블록을 제외하고 선택하세요.');
    if (entries.length > 1) {
      const visible = new Set([...root.querySelectorAll<HTMLElement>('.le-l[data-row]')].map(el => Number(el.dataset.row)));
      if (entries.some(row => !visible.has(row.id))) throw Error('접힌 줄을 펼치고 다시 선택하세요.');
    }
    const next = entries.map((row,i) => {
      const draft = { ...row };
      fn(draft, i === 0 ? start.offset : 0, i + start.index === end.index ? end.offset : plainText(row.text).length,i);
      return draft;
    });
    next.forEach((draft,i) => Object.assign(entries[i],draft));
    changed(selection);
  }
  for (const [label, command] of [['잘라내기','cut'],['복사','copy'],['붙여넣기','paste'],['텍스트로 붙여넣기','pasteAndMatchStyle']]) {
    button(group, label, () => {
      if (!doc.execCommand(command)) ctx.notify('클립보드에 접근하지 못했어요. 키보드 단축키로 다시 시도하세요.');
    }, !selected && (command === 'cut' || command === 'copy'));
  }
  button(group,'모두 선택', () => {
    const texts = root.querySelectorAll('.le-l .le-t');
    if (texts.length) doc.getSelection()?.setBaseAndExtent(texts[0],0,texts[texts.length-1],texts[texts.length-1].childNodes.length);
  });
  if (link) {
    const target = link.dataset.link!;
    button(group,'링크 열기', () => followLink(ctx,target));
    button(group,'링크 주소 복사', () => void doc.defaultView!.navigator.clipboard.writeText(target)
      .catch(() => ctx.notify('주소를 복사하지 못했어요. 클립보드 권한을 확인하세요.')));
    button(group,'링크 해제', () => {
      const text = link.closest('.le-t')!;
      const range = doc.createRange();
      range.selectNodeContents(text);
      range.setEndBefore(link);
      const offset = range.toString().length;
      const row = rows.find(item => item.id === Number(link.closest<HTMLElement>('[data-row]')?.dataset.row));
      if (!editable(row)) throw Error('링크를 다시 선택하세요.');
      row.text = pageLink(row.text, offset, offset + (link.textContent?.length ?? 0), null);
      changed(selection);
    });
  } else {
    button(group,'링크 걸기…', () => {
      const first = rows[start.index];
      if (!editable(first)) return;
      const original = first.text;
      pageLinkDialog(root,url => {
        if (stale() || first.text !== original) throw Error('본문이 바뀌었어요. 취소하고 다시 선택하세요.');
        const text = pageLink(first.text,start.offset,end.offset,url);
        return () => { first.text = text; changed(selection); };
      });
    }, !selected || start.index !== end.index);
  }
  button(group,'표 삽입', () => root.closest('.mi-editor')!.querySelector<HTMLButtonElement>('[data-xl=plain]')!.click());
  const block = options('문단 모양');
  const kinds: Array<[LineKind|'check',string]> = [['p','본문'],['h1','제목 1'],['h2','제목 2'],['h3','제목 3'],
    ['b','글머리 목록'],['n','번호 목록'],['check','체크 목록']];
  for (const [kind,label] of kinds) button(block,label,() => modify((row,_from,_to,i) => pageBlock(row,kind,i+1)));
  const size = options('글자 크기');
  for (const px of SIZES) button(size,px + 'px', () => modify((row,from,to) => {
    row.text = pageStyle(row.text,from,to,{ size: px === 13 ? 0 : px });
  }));
  for (const prop of ['color','highlight'] as const) {
    const palette = prop === 'color' ? COLORS : HIGHLIGHTS;
    const names = prop === 'color' ? ['검정','진한 빨강','진한 주황','진한 초록','진한 파랑','보라','회색','빨강','주황','초록','파랑'] :
      ['노랑','연두','하늘','분홍','주황'];
    const group = options(prop === 'color' ? '글자색' : '형광펜 색');
    ['', ...palette].forEach((color,i) => {
      const b = button(group,i ? names[i-1] : '없음', () => modify((row,from,to) => {
        row.text = pageStyle(row.text,from,to,{ [prop]:color });
      }));
      if (color) b.style.setProperty('--mi-swatch',color);
    });
  }
}
