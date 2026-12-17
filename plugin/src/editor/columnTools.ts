// MI_Planner f04aa8c, web/js/note-columns.js:20-65,301-395,420-545 and web/js/note-table.js:21-36.
import { MAX_COLUMNS, MAX_ROWS } from '../core/markdown/columns';
import { resizePair } from '../core/markdown/columnLayout';

const ICONS = {
  left: "M7.5 3h6v10h-6z M3.5 6v4 M1.5 8h4",
  right: "M2.5 3h6v10h-6z M12.5 6v4 M10.5 8h4",
  row: "M2.5 2.5h11v6h-11z M8 10.5v4 M6 12.5h4",
  remove: "M3 4.5h10 M6.5 4.5V3h3v1.5 M4.5 4.5l.6 8.5h5.8l.6-8.5 M7 7v4 M9 7v4",
};
const KEY_HELP = [
  ["Alt+Shift+←", "현재 단의 왼쪽에 단 추가"],
  ["Alt+Shift+→", "현재 단의 오른쪽에 단 추가"],
  ["Alt+Shift+↓", "현재 행 아래에 새 행 추가"],
  ["Alt+Shift+Delete", "현재 단 삭제"],
  ["Ctrl+Z", "방금 한 단·행 변경 되돌리기 (그 뒤에 입력하면 일반 실행 취소)"],

  ['Ctrl+Shift+Z', '다시 실행'],
  ['Alt+← / →', '이전 단 / 다음 단으로 이동'],
  ['Ctrl+Alt+← / →', '현재 줄을 이전 단 / 다음 단 끝으로 이동'],
  ['경계선 ← / →', '너비 1% 조절 · Shift와 함께 5% 조절'],
  ['표', '표 안에서는 아래 키가 단·행 키보다 우선해요.'],
  ["방향키 / Shift+방향키", "칸 이동 / 범위 선택 (Ctrl+방향키는 표 끝까지, 마우스 드래그·Shift+클릭도 가능)"],
  ["Ctrl+K / Ctrl+Space", "찾기 팔레트"],
  ["Ctrl+A / Shift+Space / Ctrl+Alt+Space", "표 전체 / 행 / 열 선택"],
  ["Enter / Shift+Enter / Tab / Shift+Tab", "아래 / 위 / 오른쪽 / 왼쪽 칸으로 (마지막 칸에서 Tab은 행 추가)"],
  ["F2 · 더블클릭 · 그냥 입력", "칸 편집 (입력하면 내용을 바꿔 써요) · Esc 취소 · Alt+Enter 줄바꿈"],
  ["Delete", "선택한 칸 지우기"],
  ["Ctrl+C / X / V", "범위 복사·잘라내기·붙여넣기 (엑셀과 서식 포함 교환, Ctrl+Shift+V는 텍스트만)"],
  ["Ctrl+D / Ctrl+R", "아래로 / 오른쪽으로 채우기 (한 칸이면 위 / 왼쪽 칸 값 복사)"],
  ["Alt+Shift+↑ / ↓", "현재 행의 위 / 아래에 행 삽입 (여러 칸을 선택했으면 그 수만큼)"],
  ["Alt+Shift+← / →", "현재 열의 왼쪽 / 오른쪽에 열 삽입"],
  ["Alt+Shift+Delete", "선택한 행 삭제"],
  ["Alt+Shift+Backspace", "선택한 열 삭제"],
  ["Alt+Shift+H", "머리글 행 켜기 / 끄기"],
  ["Esc", "칸 선택에서 표 전체 선택 (Delete·Backspace로 표 삭제, Enter로 다시 편집)"],
  ["Ctrl+Z / Ctrl+Y", "표 편집 되돌리기 / 다시 실행 (칸 편집 중에는 그 칸의 입력만)"],
];

export function button(id: string, text: string, attrs = '') {
  return '<button type="button" class="chip" data-column-action="' + id + '" ' + attrs + '>' + text + '</button>';
}

export function toolbar(helpId: string) {
  return '<div class="col-bar" role="toolbar" aria-label="단 배치">' +
    button('right', '단 추가') + button('row', '행 추가') + button('fit', '맞춤') + button('scroll', '스크롤') +
    button('help', '단·표 단축키', 'aria-expanded="false" aria-controls="' + helpId + '"') +
    '<span role="status" class="meta"></span>' + button('retry', '다시 저장', 'hidden') +
    '</div><dl class="col-help" id="' + helpId + '" hidden>' +
    KEY_HELP.map(([keys, label]) => '<dt><kbd>' + keys + '</kbd></dt><dd>' + label + '</dd>').join('') +
    '</dl><div class="col-stack"></div><div class="col-toast" role="status" hidden></div>';
}

export function tools(count: number, rows: number, menu = false, undoable = false) {
  const commands: [keyof typeof ICONS, string, string, string][] = [
    ['left', '왼쪽에 단 추가', '←', count >= MAX_COLUMNS ? '한 행에 단은 4개까지' : ''],
    ['right', '오른쪽에 단 추가', '→', count >= MAX_COLUMNS ? '한 행에 단은 4개까지' : ''],
    ['row', '아래에 행 추가', '↓', rows >= MAX_ROWS ? '행은 6개까지' : ''],
    ['remove', count === 1 && rows > 1 ? '이 행 삭제' : '이 단 삭제', 'Delete',
      count === 1 && rows === 1 ? '마지막 단은 삭제할 수 없어요' : ''],
  ];
  const actions = commands.map(([id, label, key, disabled]) => {
    const icon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="' + ICONS[id] + '"/></svg>';
    const hint = 'Alt+Shift+' + key;
    return button(id, menu ? label + '<kbd>' + hint + '</kbd>' : icon, 'aria-label="' + label + '" title="' +
      (disabled || label + ' · ' + hint) + '"' + (disabled ? ' disabled' : ''));
  });
  if (menu) actions.splice(3, 0, button('undo', '단·행 변경 되돌리기<kbd>Ctrl+Z</kbd>',
    undoable ? '' : 'disabled title="되돌릴 변경이 없어요"'));
  return actions.join('');
}

export function confirmPanel(row: boolean, previous: boolean) {
  const name = row ? '행' : '단';
  return '<div role="alertdialog" class="col-confirm" aria-label="' + name + ' 삭제 확인">이 ' + name +
    '에 내용이 있어요. 어떻게 할까요?<div role="group">' +
    button('merge', (previous ? '앞 ' : '뒤 ') + name + '에 합치기', 'aria-pressed="true"') +
    button('drop', '내용까지 삭제', 'aria-pressed="false"') + '</div><div>' +
    button('confirm', '삭제') + button('cancel', '취소') + '</div></div>';
}

export function slider(el: HTMLButtonElement, widths: number[], index: number) {
  const left = widths[index];
  const right = widths[index + 1];
  const min = Math.min(10, Math.floor((left + right) / 2));
  el.setAttribute('aria-valuenow', String(left));
  el.setAttribute('aria-valuemin', String(min));
  el.setAttribute('aria-valuemax', String(left + right - min));
  el.setAttribute('aria-valuetext', left + '% · ' + right + '%');
}

export function divider(grid: HTMLElement, label: string, index: number, sizes: () => number[],
  preview: (widths: number[]) => void, apply: (widths: number[]) => void) {
  const el = grid.ownerDocument.createElement('button');
  el.className = 'col-divider';
  el.type = 'button';
  el.setAttribute('role', 'separator');
  el.setAttribute('aria-orientation', 'vertical');
  el.setAttribute('aria-label', label);
  el.title = '드래그 또는 좌우 방향키로 너비 조절';
  el.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const widths = sizes();
    apply(resizePair(widths, index, widths[index] + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 5 : 1)));
  });
  el.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    el.focus();
    const total = [...grid.querySelectorAll(':scope > .col-cell')].reduce((sum, cell) => sum + cell.getBoundingClientRect().width, 0);
    if (!total) return;
    const original = sizes();
    const abort = new AbortController();
    const bind = { signal: abort.signal };
    let next = original;
    el.setPointerCapture(event.pointerId);
    el.addEventListener('pointermove', e => {
      next = resizePair(original, index, original[index] + (e.clientX - event.clientX) * 100 / total);
      preview(next);
    }, bind);
    const finish = (e: PointerEvent) => {
      abort.abort();
      if (e.type === 'pointerup' && next[index] !== original[index]) apply(next);
      else preview(original);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(type, finish, bind);
  });
  return el;
}
