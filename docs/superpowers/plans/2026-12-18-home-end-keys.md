# WP-45 Home/End 키 (0.6.5 후보)

사용자 보고: "홈 엔드 버튼이 안 먹는다. 기능 추가." 어디서인지는 안 적었다.

## 조사 결과
- 노트/일지 편집기(LineEditor, contenteditable)는 Home/End를 막지 않는다(qa/access011, aurora가 이미 Home·End·Shift+Home 사용). Ctrl+Home/Ctrl+End는 검사가 없다.
- 표(note-table.js)는 이미 Home/End를 처리한다.
- 키보드로 행/칸을 움직이는 목록 세 곳에는 Home/End가 없다. 포커스된 스크롤 영역이라 브라우저 기본 동작으로 화면만 움직이고 커서는 그대로라 "안 먹는다"로 보인다.
  - Structure 트리 (views/structure.ts `host` keydown, 약 1035행): ArrowUp/Down만.
  - Plan 표 (views/plan.ts 약 835행): 화살표·Tab만.
  - 칸반 (views/kanban.ts 약 667행): 화살표만.

## 할 일
1. Structure: Home/End(Ctrl 유무 무관) → `contiguous` 첫/마지막 행에 `go()`. Shift+Home/End는 범위 선택이 이미 있으면 같은 방식으로 넓히고, 없으면 그냥 이동.
2. Plan: Home/End → 현재 행의 첫/마지막 열. Ctrl+Home/Ctrl+End → 첫 행 첫 열 / 마지막 행 마지막 열. 편집 중(input)에는 건드리지 않는다(텍스트 커서용). 숨은 tool 열 건너뛰기는 `move()`와 같게.
3. 칸반: Home/End → 현재 칸(cell)의 첫/마지막 카드에 `focus()`. Ctrl 조합은 손대지 않는다.
4. 편집기: 실제 Obsidian에서 Ctrl+Home/Ctrl+End가 문서 처음/끝(첫 줄 offset 0, 마지막 편집 가능 줄 끝)으로 가는지 확인. 안 가면 onKey에서 `placeSelection`으로 처리(Shift면 선택 확장, `withFocus` 재사용). 
5. IME 조합 중(isComposing, keyCode 229)에는 아무것도 안 한다. 입력칸·버튼 텍스트 편집 중인 Home/End는 브라우저 기본 그대로.

## 검증
- `npm test`, `npm run build`(tsc).
- 실제 Obsidian: 기존 spec에 테스트 추가 — tree011(Structure Home/End), plan-isolated(Plan Home/End/Ctrl+Home/End), kanban(Home/End), editor011(Ctrl+Home/End, Shift+Home 선택).
- 기존 실패(aurora "calendar · mini home", tree011 "S6 키보드 형제", renderer illegal access)는 기존 문제로 둔다.
