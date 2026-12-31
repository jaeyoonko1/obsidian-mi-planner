import type { App } from 'obsidian';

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

const context:Record<string,string> = {
  'Ctrl+1':'일지 줄 표시 순환',
  'Ctrl+Enter':'완료 · 구조에서 아래 추가 · 최근 노트에서 새 탭',
  'Ctrl+Shift+.':'본문과 PPT에서 글자 크게 · 편집 밖에서 밀도 바꾸기',
  'Ctrl+Shift+,':'본문과 PPT에서 글자 작게',
  'Ctrl+-':'취소선 · PPT에서 축소',
  'Alt+Shift+H':'형광펜 · 표에서 머리글 행 전환',
  'Tab':'들여쓰기 · 표에서 오른쪽 칸 (끝에서 행 추가) · 추천 선택 · 최근 노트에서 다음 버튼',
  'Shift+Tab':'내어쓰기 · 표에서 왼쪽 칸 · 최근 노트에서 이전 버튼',
};

export const shortcutHelp:Record<string,string[]> = {
  '찾기와 이동': [
    'Ctrl+K · 찾기 팔레트 · PPT에서 글을 편집하거나 선택한 경우에만 링크 삽입',
    'Ctrl+Space · 찾기 팔레트 · PPT에서 서식 지우기',
    '/ · 찾기 팔레트 · 할 일에서 목록 찾기 · 본문에서 삽입 메뉴',
    'Ctrl+F · 본문 찾기', 'F3 / Shift+F3 · 다음 / 이전 결과 · PPT에서 Shift와 함께 대소문자 변경',
    'Alt+← / Alt+→ · 마우스 뒤로 / 앞으로처럼 이동 · 단 사이 이동 · 구조에서 내어쓰기 / 들여쓰기 · PPT에서 회전',
    '방향키 · 항목 이동 · 구조에서 펼치기와 접기 · 표에서 Shift와 함께 범위 선택, Ctrl과 함께 끝까지 이동',
    'Home / End · 처음 / 끝', 'Ctrl+클릭 · 링크 열기 · 노트 트리에서 새 탭',
    'Ctrl+마우스 휠 · 화면 확대 / 축소', 'Ctrl+0 · 원래 크기 · PPT에서 맞춤',
    'Enter · 열기 / 선택 · 찾기에서 다음 결과 · 구조와 Plan에서 편집 · 표에서 아래 칸 · 칸반에서 이동 확정',
    'Shift+Enter · 이전 결과 · 할 일에서 노트 · 구조에서 하위 추가 · 표에서 위 칸',
    'Esc · 취소 / 닫기 · 표에서 전체 선택 후 Delete나 Backspace로 삭제, Enter로 다시 편집',
    'Space · 완료 전환 · 트리에서 열기 · 칸반에서 이동 시작 · Plan에서 그룹 접기',
    'F2 · 제목, 날짜, 칸 또는 PPT 글 편집', 'Delete · 휴지통 · 표에서 선택한 칸 지우기',
    'Ctrl+Z · 되돌리기 (편집 중에는 해당 칸, 단이나 행을 바꾼 직후에는 배치)',
    'Ctrl+Shift+Z / Ctrl+Y · 다시 실행',
    '[ / ] · 왼쪽 사이드바 / 오른쪽 상세', '? · 단축키 도움말',
    '고급 애니메이션 · 설정의 화면에서 켜거나 끌 수 있어요.',
  ],
  '일지와 이슈': [
    'Alt+1 · 일 보기 · 노트 본문에서 줄 표시 순환', 'Alt+2 / Alt+3 · 주 / 월 보기',
    'PageUp / PageDown, ← / → · 이전 / 다음 기간', 'T · 일지에서 오늘로 · 일지 목록·할 일·이슈 검색·칸반·구조의 선택 행에서 내일로', 'F6 · 일지 글에서 할 일 목록으로 · Esc로 글로 돌아가기',
    'Alt+PageUp / Alt+PageDown · 입력 중 이전 / 다음 기간', 'Alt+Home · 입력 중 오늘',
    'V · 축 바꾸기 (월 보기)', 'N · 입력 밖에서 할 일 또는 이슈 추가',
    'Alt+N · 이슈와 노트 만들기', 'Shift+F10 · 할 일 메뉴',
    'J / K · 행 이동', 'X · 완료 전환',
  ],
  '노트와 일지 본문': [
    'Alt+I · 이슈 연결', '/이슈 · 이 줄에서 이슈 찾기와 만들기',
    'Ctrl+Home / Ctrl+End · 처음 / 끝', 'F11 · HTML 전체 화면',
    'Ctrl+S · HTML 또는 PPT 저장',
    ...editorKeys.map(([key,label])=>key+' · '+(context[key] ?? label)),
  ],
  '단과 표': [
    'Alt+Shift+← / Alt+Shift+→ · 왼쪽 / 오른쪽에 단 추가 · 표에서는 열 삽입',
    'Alt+Shift+↑ / Alt+Shift+↓ · 표에서 선택한 수만큼 위 / 아래 행 삽입 · 단에서 아래 화살표로 새 행 추가',
    'Alt+Shift+Delete · 현재 단 삭제 · 표에서 행 삭제', 'Alt+Shift+Backspace · 열 삭제',
    'Ctrl+Alt+← / Ctrl+Alt+→ · 현재 줄을 이전 / 다음 단 끝으로 이동',
    '경계선 ← / → · 너비 1% 조절 · Shift와 함께 5% 조절',
    'Ctrl+A · 전체 선택', 'Shift+Space / Ctrl+Alt+Space · 행 / 열 선택',
    'Alt+Enter · 칸 안에서 줄바꿈 · 더블클릭으로 편집, 바로 입력하면 교체',
    'Ctrl+C / Ctrl+X / Ctrl+V · 복사 / 잘라내기 / 붙여넣기 (엑셀 서식 포함)',
    'Ctrl+Shift+V · 텍스트만 붙여넣기 · PPT에서 서식 붙여넣기',
    'Ctrl+D · 아래로 채우기 · PPT에서 복제', 'Ctrl+R · 오른쪽으로 채우기 · PPT에서 오른쪽 정렬',
  ],
  'PPT 편집기': [
    'Esc · 글 편집 종료 · 입력한 글은 남아요. Ctrl+Z로 되돌려요.',
    'Ctrl+Shift+S · 다른 이름으로 저장', 'Ctrl+H · 바꾸기',
    'Ctrl+M · 새 슬라이드', 'Ctrl+Shift+D · 슬라이드 복제', 'F5 / Shift+F5 · 처음 / 현재 슬라이드부터 발표',
    'Ctrl+Alt+V · 선택하여 붙여넣기', 'Ctrl+G / Ctrl+Shift+G · 그룹 / 해제',
    'Ctrl+Shift+[ / Ctrl+Shift+] · 뒤로 / 앞으로 배치', 'Alt+F10 · 선택 창', 'Alt+F9 · 안내선',
    'Ctrl+L / Ctrl+E / Ctrl+J · 왼쪽 / 가운데 / 양쪽 정렬',
    'Ctrl+Shift+C · 서식 복사', 'Ctrl+[ / Ctrl+] · 글자 크기',
    'Ctrl+= / Ctrl+Shift+= · 아래 첨자 / 위 첨자', 'Alt+= · 수식',
    'Ctrl+Alt+O · 맞춤', 'Ctrl++ · 확대',
  ],
};

export function renderHelp(root:HTMLElement) {
  const input = root.createEl('input',{attr:{type:'search','aria-label':'단축키 찾기',placeholder:'키 또는 기능 찾기'}});
  const groups = Object.entries(shortcutHelp).map(([section,rows])=>{
    const group = root.createEl('section');
    group.createEl('h3',{text:section});
    const list = group.createEl('ul');
    const items = rows.map(text=>list.createEl('li',{text}));
    return {section,group,items};
  });
  const empty = root.createEl('p',{text:'맞는 단축키가 없어요. 다른 키나 기능을 입력하세요.',attr:{role:'status'}});
  empty.hidden = true;
  const fold = (text:string)=>text.toLowerCase().replace(/\s+/g,'');
  input.oninput = ()=>{
    const query = fold(input.value);
    for (const {group,section,items} of groups) {
      for (const item of items) item.hidden = !fold(section+' '+item.textContent).includes(query);
      group.hidden = items.every(item=>item.hidden);
    }
    empty.hidden = groups.some(({group})=>!group.hidden);
    root.scrollTop = 0;
  };
  return input;
}
