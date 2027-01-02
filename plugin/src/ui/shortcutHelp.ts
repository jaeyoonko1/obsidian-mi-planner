import type { App } from 'obsidian';

export const historyCommands = {ArrowLeft:'app:go-back', ArrowRight:'app:go-forward'} as const;

export function navigateHistory(app: App, event: KeyboardEvent, visit?: (key:keyof typeof historyCommands)=>boolean): boolean {
  if (event.defaultPrevented || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.isComposing || event.keyCode === 229 || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return false;
  const {commands} = app as App & {commands?:{executeCommandById(id:string):boolean}};
  if (!event.repeat && !visit?.(event.key) && !commands?.executeCommandById(historyCommands[event.key])) return false;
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
  'Ctrl+Enter':'완료',
};

/** One row for each action, with every key that does it. */
function editorRows() {
  const rows = new Map<string,string[]>();
  for (const [key,label] of editorKeys) {
    const name = context[key] ?? label;
    rows.set(name,[...rows.get(name) ?? [],key]);
  }
  return [...rows].map(([name,keys]) => keys.join(' / ')+' · '+name);
}

export const shortcutHelp:Record<string,string[]> = {
  '찾기와 이동': [
    'Ctrl+K / Ctrl+Space · MI 화면에서 찾기 팔레트', '/ · MI 화면에서 입력 밖의 찾기 팔레트',
    'Ctrl+K · 설정을 켜면 노트와 일지에서 고른 글에 링크 넣기',
    'Enter / Ctrl+Enter · 이슈 검색 결과를 상세로 열기 / 구조에서 보기',
    'Ctrl+K · MI 폴더의 일반 노트, PDF, 이미지, HTML, 캔버스에서 찾기',
    'Alt+← / Alt+→ · 이전 / 다음 화면 (마우스 뒤로 / 앞으로와 같아요)',
    'Ctrl+P · PDF 등 모든 탭에서 명령 팔레트 → MI: 찾기 팔레트',
    '설정 → 단축키 · MI: 찾기 팔레트에 원하는 키를 지정하세요.',
    '명령 정렬 · Ctrl+K에서 고른 순서가 노트와 일지의 / 메뉴에도 적용돼요.',
    'Ctrl+F · 본문 찾기', 'F3 / Shift+F3 · 다음 / 이전 결과',
    'Enter / Shift+Enter · 찾기에서 다음 / 이전 결과',
    '방향키 · 항목 이동',
    'Home / End · 처음 / 끝', 'Ctrl+클릭 · 링크 열기',
    'Ctrl+마우스 휠 · 화면 확대 / 축소', 'Ctrl+0 · 원래 크기',
    'Ctrl+Shift+. · 편집 밖에서 밀도 바꾸기', 'Enter · 열기 / 선택', 'Esc · 취소 / 닫기',
    'Delete · 휴지통으로 옮기기', 'Ctrl+Z · 되돌리기', 'Ctrl+Shift+Z / Ctrl+Y · 다시 실행',
    '[ / ] · 왼쪽 사이드바 / 오른쪽 상세', '? · 단축키 도움말',
    '고급 애니메이션 · 설정의 화면에서 켜거나 끌 수 있어요.',
  ],
  '일지': [
    'Alt+1 · 일 보기', 'Alt+2 / Alt+3 · 주 / 월 보기',
    'PageUp / PageDown, ← / → · 이전 / 다음 기간', 'Esc 다음 T · 일지에서 오늘로',
    'F6 · 글에서 할 일 목록으로', 'Esc · 목록에서 글로 돌아가기',
    'Alt+PageUp / Alt+PageDown · 입력 중 이전 / 다음 기간', 'Alt+Home · 입력 중 오늘',
    'V · 축 바꾸기 (월 보기)', 'F2 · 날짜 편집',
  ],
  '할 일과 이슈': [
    'T · 선택한 행을 내일로 (일지 목록, 할 일, 이슈 검색, 칸반, 구조)',
    'N · 입력 밖에서 할 일 또는 이슈 추가', 'Alt+N · 이슈와 노트 만들기', 'Shift+F10 · 할 일 메뉴',
    'J / K · 행 이동', 'X / Space · 완료 전환', '/ · 할 일 목록 찾기', 'Shift+Enter · 할 일 노트',
  ],
  '구조': [
    'Alt+← / Alt+→ · 내어쓰기 / 들여쓰기', '방향키 · 펼치기와 접기',
    'Enter / F2 · 칸 편집', 'Ctrl+Enter · 아래 추가', 'Shift+Enter · 하위 추가',
    'Ctrl+Z · 칸 편집 중에는 그 칸을, 행을 옮긴 직후에는 배치를 되돌리기',
  ],
  '칸반': ['Space · 이동 시작', 'Enter · 이동 확정'],
  'Plan': ['Enter / F2 · 칸 편집', 'Space · 그룹 접기'],
  '노트 트리': ['Ctrl+클릭 · 새 탭', 'Space · 열기', 'F2 · 제목 편집'],
  '최근 노트': ['Ctrl+Enter · 새 탭', 'Tab / Shift+Tab · 다음 / 이전 버튼'],
  'HTML': ['F11 · 전체 화면', 'Ctrl+S · 저장'],
  '노트와 일지 본문': [
    'Alt+I · 이슈 연결', '/이슈 · 이 줄에서 이슈 찾기와 만들기',
    'Ctrl+Home / Ctrl+End · 처음 / 끝', '/ · 삽입 메뉴', 'Alt+1 · 노트 본문에서 줄 표시 순환',
    'Tab · 추천 선택',
    ...editorRows(),
  ],
  '단': [
    'Alt+← / Alt+→ · 단 사이 이동', 'Alt+Shift+← / Alt+Shift+→ · 왼쪽 / 오른쪽에 단 추가',
    'Alt+Shift+↓ · 새 행 추가', 'Alt+Shift+Delete · 현재 단 삭제',
    'Ctrl+Alt+← / Ctrl+Alt+→ · 현재 줄을 이전 / 다음 단 끝으로 이동',
    '경계선 ← / → · 너비 1% 조절 (Shift와 함께 5%)', 'Ctrl+Z · 배치 되돌리기',
  ],
  '표': [
    'Tab / Shift+Tab · 오른쪽 / 왼쪽 칸 (끝에서 행 추가)', 'Enter / Shift+Enter · 아래 / 위 칸',
    'Shift+방향키 · 범위 선택', 'Ctrl+방향키 · 끝까지 이동', 'Alt+Shift+H · 머리글 행 전환',
    'Esc · 표 전체 선택 (Delete나 Backspace로 삭제, Enter로 다시 편집)', 'Delete · 선택한 칸 지우기',
    'Alt+Shift+← / Alt+Shift+→ · 왼쪽 / 오른쪽에 열 삽입',
    'Alt+Shift+↑ / Alt+Shift+↓ · 선택한 수만큼 위 / 아래 행 삽입',
    'Alt+Shift+Delete · 행 삭제', 'Alt+Shift+Backspace · 열 삭제',
    'Ctrl+A · 전체 선택', 'Shift+Space / Ctrl+Alt+Space · 행 / 열 선택',
    'Alt+Enter · 칸 안에서 줄바꿈 (더블클릭으로 편집, 바로 입력하면 교체)',
    'Ctrl+C / Ctrl+X / Ctrl+V · 복사 / 잘라내기 / 붙여넣기 (엑셀 서식 포함)',
    'Ctrl+Shift+V · 텍스트만 붙여넣기', 'Ctrl+D · 아래로 채우기', 'Ctrl+R · 오른쪽으로 채우기',
  ],
  'PPT 편집기': [
    'Ctrl+K · PPT에서 글을 편집하거나 선택한 경우에만 링크 삽입',
    'Ctrl+Space · 서식 지우기', 'Shift+F3 · 대소문자 변경', 'Alt+← / Alt+→ · 회전',
    'Ctrl+0 · 창에 맞춤', 'F2 · 글 편집', 'Ctrl+S · 저장', 'Ctrl+Shift+V · 서식 붙여넣기',
    'Ctrl+D · 복제', 'Ctrl+R · 오른쪽 정렬', 'Ctrl+- · 축소',
    'Ctrl+Shift+. / Ctrl+Shift+, · 글자 크게 / 작게',
    'Esc · 글 편집 종료 · 입력한 글은 남아요. Ctrl+Z로 되돌려요.',
    'Ctrl+Shift+S · 다른 이름으로 저장', 'Ctrl+H · 바꾸기',
    'Ctrl+M · 새 슬라이드', 'Ctrl+Shift+D · 슬라이드 복제', 'F5 / Shift+F5 · 처음 / 현재 슬라이드부터 발표',
    'Ctrl+Alt+V · 선택하여 붙여넣기', 'Ctrl+G / Ctrl+Shift+G · 그룹 / 해제',
    'Ctrl+Shift+[ / Ctrl+Shift+] · 뒤로 / 앞으로 배치', 'Alt+F10 · 선택 창', 'Alt+F9 · 안내선',
    'Ctrl+L / Ctrl+E / Ctrl+J · 왼쪽 / 가운데 / 양쪽 정렬',
    'Ctrl+Shift+C · 서식 복사', 'Ctrl+[ / Ctrl+] · 글자 크기',
    'Ctrl+= / Ctrl+Shift+= · 아래 첨자 / 위 첨자', 'Alt+= · 수식',
    'Ctrl+Alt+O · 창에 맞춤', 'Ctrl++ · 확대',
  ],
};

const sections: Record<string,string> = {
  today:'일지', day:'일지', week:'일지', month:'일지', tasks:'할 일과 이슈', issues:'할 일과 이슈',
  inspector:'할 일과 이슈', structure:'구조', kanban:'칸반', plan:'Plan', nav:'노트 트리',
  note:'노트와 일지 본문', 'html-file':'HTML', 'office-pptx':'PPT 편집기',
};
const advice = new Set(['설정 → 단축키','명령 정렬','고급 애니메이션']);

export function renderHelp(root:HTMLElement, screen = '') {
  const input = root.createEl('input',{attr:{type:'search','aria-label':'단축키 찾기',placeholder:'키 또는 기능 찾기'}});
  const first = sections[screen];
  const entries = Object.entries(shortcutHelp);
  entries.sort(([a],[b])=>Number(b===first)-Number(a===first));
  const groups = entries.map(([section,rows])=>{
    const group = root.createEl('section');
    group.createEl('h3',{text:section});
    const list = group.createEl('ul');
    const items = rows.map(text=>{
      const item = list.createEl('li');
      const split = text.indexOf(' · ');
      const keys = text.slice(0,split);
      if (advice.has(keys)) item.textContent = text;
      else {
        item.createEl('span',{text:text.slice(split+3)});
        item.createEl('kbd',{text:keys});
      }
      return item;
    });
    return {section,group,items};
  });
  const empty = root.createEl('p',{text:'맞는 단축키가 없어요. 다른 키나 기능을 입력하세요.',attr:{role:'status'}});
  empty.hidden = true;
  const fold = (text:string)=>text.toLowerCase().replace(/\s+/g,'');
  input.oninput = ()=>{
    const query = fold(input.value);
    for (const {group,section,items} of groups) {
      items.forEach((item,i)=>item.hidden = !fold(section+' '+shortcutHelp[section][i]).includes(query));
      group.hidden = items.every(item=>item.hidden);
    }
    empty.hidden = groups.some(({group})=>!group.hidden);
    root.scrollTop = 0;
  };
  return input;
}
