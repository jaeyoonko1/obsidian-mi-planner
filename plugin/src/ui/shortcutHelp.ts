import type { App } from 'obsidian';
import { KEY_HELP } from '../editor/columnTools';

export const historyCommands = {ArrowLeft:'app:go-back', ArrowRight:'app:go-forward'} as const;

export function navigateHistory(app: App, event: KeyboardEvent): boolean {
  if (event.defaultPrevented || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.isComposing || event.keyCode === 229 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return false;
  const {commands} = app as App & {commands?:{executeCommandById(id:string):boolean}};
  if (!commands || (!event.repeat && !commands.executeCommandById(historyCommands[event.key]))) return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

export const editorKeys = [
  ['Ctrl+1','줄 표시 순환','cycle'], ['Ctrl+Enter','완료','done'], ['Ctrl+Shift+Enter','할 일로 만들기','promote'],
  ['Ctrl+.','글머리표','bullet'], ['Alt+↑','줄 위로','up'], ['Alt+↓','줄 아래로','down'],
  ['Ctrl+;','날짜','date'], ['Ctrl+Shift+;','시각','time'], ['Alt+Shift+D','날짜','date'], ['Alt+Shift+T','시각','time'],
  ['Ctrl+B','굵게','bold'], ['Ctrl+I','기울임','italic'], ['Ctrl+U','밑줄','underline'],
  ['Ctrl+-','취소선','strike'], ['Ctrl+Shift+X','취소선','strike'],
  ['Ctrl+Alt+H','형광펜','highlight'], ['Alt+Shift+H','형광펜','highlight'],
  ['Ctrl+Alt+S','중요','star'], ['Alt+Shift+S','중요','star'], ['Alt+8','중요','star'],
  ['Ctrl+Alt+Shift+1','긴급','urgent'], ['Ctrl+Shift+N','서식 지우기','clear'], ['Ctrl+\\','서식 지우기','clear'],
  ['Ctrl+Shift+.','글자 크게','larger'], ['Ctrl+Shift+,','글자 작게','smaller'],
  ['Ctrl+Alt+0','본문','p'], ['Ctrl+Alt+1','제목 1','h1'], ['Ctrl+Alt+2','제목 2','h2'], ['Ctrl+Alt+3','제목 3','h3'],
  ['Tab','들여쓰기','indent'], ['Shift+Tab','내어쓰기','outdent'],
] as const;

export const shortcutHelp:Record<string,string[]> = {
  '찾기와 이동': [
    '마우스 뒤로 / 앞으로 버튼 또는 Alt+← / Alt+→ · 같은 탭에서 이동 (화면별 단축키 우선)',
    '팔레트 ↑↓ · 이동, Enter · 열기, Esc · 닫기',
    'Ctrl+F · 본문 찾기, F3 / Shift+F3 · 다음 / 이전 결과, 찾기 칸에서는 Enter / Shift+Enter',
    'Ctrl+마우스 휠 · 화면 확대 / 축소, Ctrl+0 · 원래 크기',
    '노트 트리 방향키 / Home / End · 이동, Enter / Space · 열기, Ctrl+클릭 · 새 탭',
    '최근 노트 ←→ / Home / End · 이동, Enter · 열기, Ctrl+Enter · 새 탭, Tab / Shift+Tab · 버튼 이동, Esc · 닫기',
  ],
  '일지': [
    'Alt+1 / Alt+2 / Alt+3 · 일 / 주 / 월 보기',
    'PageUp / PageDown, ← / → · 이전 / 다음 기간, T · 오늘',
    '입력 중 Alt+PageUp / Alt+PageDown · 이전 / 다음 기간, Alt+Home · 오늘',
    '월 보기 V · 축 바꾸기, 방향키 · 날짜 이동, F2 · 편집, Enter · 하루 열기, N · 추가, Esc · 닫기',
    '할 일 행 Home / End · 처음 / 끝, Space · 완료 전환, T · 내일로, Delete · 휴지통, Shift+F10 · 메뉴',
  ],
  '할 일과 이슈': [
    '할 일 목록 / · 찾기, J / K 또는 ↓ / ↑ · 행 이동, X · 완료 전환',
    'Enter · 상세, Shift+Enter · 노트, F2 · 제목 수정, Esc · 취소',
    '구조 방향키 · 선택과 펼치기, Home / End · 처음 / 끝, Shift와 함께 범위 선택',
    '구조 F2 / Enter · 제목 수정, Ctrl+Enter · 아래 추가, Shift+Enter · 하위 추가, Alt+← / → · 선택한 행 내어쓰기 / 들여쓰기, Delete · 휴지통',
    '칸반 방향키 / Home / End · 이동, Enter · 상세, F2 · 제목, Space · 이동 시작, Enter · 확정, Esc · 취소',
    'Plan 방향키 / Tab / Shift+Tab · 칸 이동, Home / End · 행 양끝, Ctrl과 함께 표 양끝, Space · 그룹 접기, Enter / F2 · 편집, Esc · 취소',
  ],
  '노트와 일지 본문': [
    '노트 Alt+1 · 줄 표시 순환, Ctrl+Home / Ctrl+End · 처음 / 끝, Ctrl+클릭 · 링크 열기',
    '추천 ↑↓ · 이동, Enter / Tab · 선택, Esc · 닫기',
    'HTML F11 · 전체 화면, Esc · 종료, Ctrl+S · 저장',
    ...editorKeys.map(([key,label])=>key+' · '+label),
  ],
  'PPT 편집기': [
    'Ctrl+K · 글 편집 중 또는 개체 선택 시 링크, 선택이 없으면 MI 찾기, Ctrl+Space · 서식 지우기',
    'Ctrl+S / Ctrl+Shift+S · 저장 / 다른 이름으로 저장, Ctrl+F / Ctrl+H · 찾기 / 바꾸기',
    'Ctrl+M · 새 슬라이드, Ctrl+Shift+D · 슬라이드 복제, F5 / Shift+F5 · 처음 / 현재 슬라이드부터 발표',
    'Ctrl+A · 모두 선택, Ctrl+C / X / V · 복사 / 잘라내기 / 붙여넣기, Ctrl+Alt+V · 선택하여 붙여넣기',
    'Ctrl+D · 복제, Ctrl+G / Ctrl+Shift+G · 그룹 / 해제, F2 · 글 편집, Alt+← / → · 개체 회전',
    'Ctrl+Shift+[ / ] · 뒤로 / 앞으로 배치, Alt+F10 · 선택 창, Alt+F9 · 안내선',
    'Ctrl+B / I / U · 굵게 / 기울임 / 밑줄, Ctrl+L / E / R / J · 왼쪽 / 가운데 / 오른쪽 / 양쪽 정렬',
    'Ctrl+Shift+C / V · 서식 복사 / 붙여넣기, Ctrl+[ / ] 또는 Ctrl+Shift+, / . · 글자 크기',
    'Ctrl+= / Ctrl+Shift+= · 아래 첨자 / 위 첨자, Shift+F3 · 대소문자, Alt+= · 수식',
    'Ctrl+0 / Ctrl+Alt+O · 맞춤, Ctrl++ / Ctrl+- · 확대 / 축소',
  ],
  '단과 표': KEY_HELP.map(([keys,label])=>keys+' · '+label),
};
