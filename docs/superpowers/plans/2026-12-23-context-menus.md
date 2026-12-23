# 우클릭 메뉴 (WP-55, 0.7.4) Implementation Plan

> **For agentic workers:** 이 저장소는 Codex 작업자가 묶음(A, B, C)을 하나씩 맡고, 커밋은 조정자가 한다. 작업자는 git 명령으로 상태를 바꾸지 않는다.

**Goal:** 원래 MI_Planner의 우클릭 메뉴 가운데 플러그인에 없는 것을 넣는다. 우클릭 밖의 새 기능은 넣지 않는다.

**Architecture:** Obsidian `Menu`를 쓰는 작은 도우미 `ui/menu.ts` 하나를 모든 새 메뉴가 함께 쓴다. 이슈가 보이는 화면은 모두 같은 `issueMenu`를 연다. 메뉴 항목은 새 저장 경로를 만들지 않고 지금 버튼과 단축키가 부르는 함수를 그대로 부른다.

**Spec:** 원본 `MI_Planner_new/web/js/`의 `taskactions.js`, `structure.js:1287-1335`, `lineeditor.js:835-876`, `note-format.js:449-487`, `note-menu.js`(읽기 전용).

## 비교 결과

| 원본 메뉴 | 플러그인 0.7.3 | 결정 |
|---|---|---|
| 노트 트리 | 같은 항목이 모두 있음 | 그대로 |
| 표, Excel 표, 단 나누기, 평가 현황판 | 같은 항목이 모두 있음 | 그대로 |
| 할 일 줄, 이슈 상세 | "오늘"에만 있음. 날짜 고르기, 하루 앞당기기/미루기, 별표·긴급 한 번에 켜기 없음 | A |
| 구조의 행 | 없음 | B |
| 노트 글 | 있음. 지금 켜진 서식 표시 없음 | C |
| 일지 글 | 잘라내기·복사·붙여넣기·모두 선택, 글자 크기, 글자색, 형광펜 색 없음 | C |
| 수준 칩 관리 | 계층 편집 창이 같은 일을 함 | 넣지 않음 |

## Global Constraints

- 저장소의 `AGENTS.md`를 지킨다. 런타임 의존성 0, 색은 `--mi-*` 토큰, UI 문구는 한국어, 식별자와 주석은 영어.
- 이미 있는 메뉴 항목을 빼지 않는다. 예외 하나: `표시` 하위 메뉴는 같은 일을 하는 `별표`, `긴급` 두 항목으로 바꾼다.
- 메뉴를 여는 일은 데이터를 바꾸지 않는다. 바꾸는 항목은 모두 한 번에 되돌릴 수 있다(`offerUndo`, Ctrl+Z).
- 글을 고치는 중(`input`, `textarea`, `select`, `[contenteditable]`, `[data-inline-editor]`)에 우클릭하면 이슈·구조 메뉴를 열지 않는다.
- Menu 키와 Shift+F10은 `contextmenu` 이벤트로 온다. 이벤트 대상이 행이 아니면 지금 고른 행의 메뉴를 그 행 아래에 연다.
- IME 조합 중에는 열지 않는다.
- 메뉴를 닫으면 초점은 열기 전 자리로 돌아간다.

## 공통 도우미 `plugin/src/ui/menu.ts` (이 내용 그대로. 이미 있으면 다시 만들지 않는다)

```ts
import { Menu, type MenuItem } from 'obsidian';

export function command(menu: Menu, title: string, run: () => void, state: { checked?: boolean; disabled?: boolean } = {}): void {
  menu.addItem(item => {
    item.setTitle(title).setDisabled(!!state.disabled).onClick(run);
    if (state.checked !== undefined) item.setChecked(state.checked);
  });
}

export function showMenu(menu: Menu, anchor: HTMLElement, event?: MouseEvent): void {
  const doc = anchor.ownerDocument;
  const rect = anchor.getBoundingClientRect();
  const focused = doc.activeElement as HTMLElement | null;
  anchor.setAttribute('aria-expanded', 'true');
  menu.onHide(() => {
    anchor.removeAttribute('aria-expanded');
    if (doc.activeElement !== doc.body) return;
    if (focused?.isConnected && focused !== doc.body) focused.focus({ preventScroll: true });
    else if (anchor.isConnected) anchor.focus({ preventScroll: true });
  });
  if (event?.button === 2) menu.showAtMouseEvent(event);
  else menu.showAtPosition({ x: rect.left, y: rect.bottom }, doc);
}

export function submenu(menu: Menu, title: string, anchor: HTMLElement, fill: (sub: Menu) => void, disabled = false): void {
  menu.addItem(item => {
    item.setTitle(title).setDisabled(disabled);
    // Some desktop builds expose this method without declaring it in the public types.
    const native = (item as MenuItem & { setSubmenu?(): Menu }).setSubmenu?.();
    const sub = native ?? new Menu();
    if (!native) item.setIcon('chevron-right').onClick(() => showMenu(sub, anchor));
    fill(sub);
  });
}
```

`views/todayMenu.ts`의 `command`, `showMenu`는 여기로 옮기고 `command`의 마지막 인자는 `{checked}`로 바꾼다. 부르는 곳(`todayTasks.ts`, `todayJournal.ts`)도 함께 고친다(묶음 A).

## Review Focus

- 여러 건을 고른 채 그 안의 한 줄을 우클릭: 한 건만 바뀌지 않고, 여러 건에 쓰는 항목만 보인다(이슈 검색, 구조).
- 메뉴가 열린 동안 다른 곳에서 그 이슈가 지워짐: 고르면 오류 알림만 뜨고 다른 이슈가 바뀌지 않는다.
- 완료한 이슈: `완료 취소`가 보이고 `내일로 미루기`는 꺼진다.
- 날짜가 없는 이슈에서 하루 미루기: 오늘 기준으로 내일이 된다.
- 다른 보드, 분류 기준, 자유 배치 보기에서 할 수 없는 이동은 꺼져 있다.

---

### 묶음 A: 이슈 메뉴를 모든 이슈 화면에

**Files:**
- Create: `plugin/src/ui/menu.ts`, `plugin/src/views/issueMenu.ts`, `plugin/test/issue-menu.test.ts`, `qa/issue-menu.spec.ts`
- Delete: `plugin/src/views/todayMenu.ts` (내용을 위 두 파일로 옮긴다)
- Modify: `plugin/src/core/dates.ts`, `views/today.ts`(`bindIssueList`), `views/todayTasks.ts`, `views/todayJournal.ts`, `views/month.ts`, `views/kanban.ts`, `views/issues.ts`, `views/inspector.ts`, `qa/today.spec.ts`

**Interfaces (Produces):**
- `core/dates.ts`: `dateChoices(kind: 'planned' | 'due', today: string): Array<[date: string, label: string]>`
- `views/issueMenu.ts`: `issueMenu(ctx, issue, row, actions, event?)`(지금 시그니처 유지), `bindIssueMenu(root: HTMLElement, ctx: Context, signal: AbortSignal, options?: { selector?: string; id?(el: HTMLElement): string; current?(): HTMLElement | null; choose?(id: string): void; close?(): void }): void`

- [ ] **A1. `dateChoices` 시험을 먼저 쓴다.** 오늘이 `2026-12-23`(수)일 때 `planned`는 `[['','없음'],['2026-12-23','오늘'],['2026-12-24','내일'],['2026-12-28','다음 주 월']]`, `due`는 내일 다음에 `['2026-12-26','3일 후']`가 더 있다. 오늘이 일요일이면 `다음 주 월`은 내일과 같은 날이고, 중복 날짜는 앞의 것만 남긴다. 실패를 확인하고 구현한다.
- [ ] **A2. 메뉴 항목 순서.** 줄(/)은 구분선이다.
  `완료`|`완료 취소`, `별표`(체크), `긴급`(체크), `내일로 미루기` / `상태 ›`, `담당자 ›`, `우선순위 ›`, `하기로 한 날 ›`, `마감일 ›` / `이름 바꾸기`, `상세` / `휴지통으로 옮기기`.
  `별표`와 `긴급`은 `mark`를 `star`, `urgent`로 켜고, 이미 켜져 있으면 `''`로 끈다.
  날짜 하위 메뉴: `dateChoices`(라벨은 `오늘 · 12/23`처럼 날짜를 붙이고 지금 값에 체크) / `하루 앞당기기`, `하루 미루기`(값이 없으면 오늘 기준) / `직접 입력`(`actions.edit(field)`).
  상세 화면 안에서는 `상세`를 뺀다.
- [ ] **A3. `bindIssueMenu`.** `selector` 기본값은 `[data-iss]`. 완료는 `toggleIssue`, 나머지는 `ctx.patchIssue`와 `offerUndo`, 삭제는 `ctx.trashIssue`와 `offerUndo`를 부른다. 메뉴를 고르는 순간 `ctx.data.issues.get(id)`를 다시 읽고, 없으면 `이슈가 없어졌어요. 목록을 확인하세요.`를 알린다.
  `edit(field)`는 그 행에 보이는 `[data-inline-field=field]`가 있으면 그것을 눌러 제자리에서 고친다(`data-inline-dblclick`인 제목은 지금 F2가 여는 방식으로 연다). 없으면 `showDialog`에 입력 칸 하나를 띄운다. 제목은 빈 값을 받지 않고, 날짜는 Enter나 `적용`에서만 저장한다.
- [ ] **A4. 붙일 곳.** `bindIssueList`(할 일, 주간 옆 목록, 월간 날짜 창), 월간 날짜 칸의 이슈 줄, 칸반 카드(`[data-kb-card]`), 이슈 검색 행(`tr[data-issue]`), 이슈 상세 패널 전체(입력 칸과 메모 제외, 하위 이슈 줄은 그 하위 이슈의 메뉴). "오늘"은 지금 `actions`를 그대로 쓰고 새 항목만 받는다. 상세 패널에서 휴지통으로 옮기면 패널을 닫는다. 주간 일지·월간 날짜 창에 열린 일지가 있으면 `상세`는 지금 클릭과 같은 저장 순서를 따른다.
- [ ] **A5. 이슈 검색의 여러 건.** 우클릭한 행이 고른 행 2건 이상에 들어 있으면 메뉴는 `N건 일괄 변경…`(지금 `일괄 변경` 창)과 `선택 해제`만 보인다.
- [ ] **A6. `qa/issue-menu.spec.ts`.** 할 일, 주간, 월간 칸, 월간 날짜 창, 칸반, 이슈 검색, 상세에서 각각 우클릭해 `별표`를 켜고 이슈 파일의 `mark: star`를 확인한 뒤 되돌린다. 할 일에서는 `마감일 › 내일`, `하기로 한 날 › 하루 미루기`, 이름 바꾸기, 휴지통과 되돌리기, Shift+F10, 완료 항목의 꺼진 `내일로 미루기`를 확인한다. 이슈 검색에서는 2건을 고르고 A5를 확인한다. 제목을 고치는 중 우클릭하면 이슈 메뉴가 없다.

### 묶음 B: 구조의 행 메뉴

**Files:**
- Create: `plugin/src/views/structure/menu.ts`, `qa/structure-menu.spec.ts`
- Modify: `plugin/src/views/structure.ts`

**Interfaces (Consumes):** `ui/menu.ts`의 `command`, `showMenu`, `submenu`.

- [ ] **B1. 고르기.** 우클릭한 행이 선택에 없으면 그 행 하나만 고른다. 선택에 있으면 선택을 유지한다. 옆의 상세를 새로 띄우지 않는다.
- [ ] **B2. 한 건 메뉴.**
  `상세 열기`, `접기`|`펼치기`(하위가 있고 분류 기준 보기가 아닐 때만), `하위 이슈만 보기`|`하위 이슈 필터 해제`, `이름 바꾸기` / `같은 위치에 추가`, `하위 이슈 추가`, `위에 추가`(자유 배치이거나 보드일 때만) / `복사`, `이동 ›` / `‘…’ 되돌리기`(`data.captureUndo?.()`의 `label`, 없으면 항목 없음), `이 보드에서 제외`(보드일 때만), `휴지통으로 옮기기…`.
  `이동 ›`: `위로`, `아래로`, `앞 이슈 안으로`, `한 단계 바깥으로` / `다른 위치로…`(지금 이동 창). 앞의 네 항목은 옮길 곳이 없거나 분류 기준 보기이면 꺼진다. 정렬(`view.sort`)이 켜져 있으면 `위로`와 `아래로`는 꺼진다.
- [ ] **B3. 여러 건 메뉴.** `N건 복사`, `N건 이동…`, 되돌리기, `N건 이 보드에서 제외`, `N건 휴지통으로 옮기기…`.
- [ ] **B4. 묶음 머리글**(분류 기준 보기의 `[data-group]`): `접기`|`펼치기`, `이 묶음에 이슈 추가`(그 묶음의 입력 줄에 초점, 접혀 있으면 먼저 편다).
- [ ] **B5. 구현 규칙.** 지금 `move`, `add`, `edit`, `focusBranch`, `setFolded`, `requestMove`, `requestDelete`, `history`와 `copy`·`exclude` 동작을 부른다. `copy`와 `exclude`가 클릭 처리 안에만 있으면 같은 파일의 함수로 빼서 둘이 함께 쓴다. `위에 추가`는 `add`와 `addMember`의 위치에 `"before"`를 더하고 `moveBoard`의 `before`로 넘긴다. 메뉴를 고른 때의 `busy`와 이슈 존재를 다시 확인한다.
- [ ] **B6. `qa/structure-menu.spec.ts`.** 이슈 계층에서 하위 추가, `앞 이슈 안으로`, `한 단계 바깥으로`, `위로`를 파일의 `parent`와 `mi_order`로 확인하고 Ctrl+Z로 되돌린다. 이름 바꾸기, 접기/펼치기, 하위 이슈만 보기, 휴지통 확인 창. Ctrl+클릭으로 2건을 고르고 여러 건 메뉴. 분류 기준 보기에서 이동 네 항목이 꺼짐. 자유 배치에서 `위에 추가`. 맨 위 행의 `위로`가 꺼짐. 제목을 고치는 중 우클릭하면 구조 메뉴가 없다.

### 묶음 C: 노트와 일지의 글 메뉴

**Files:**
- Modify: `plugin/src/editor/LineEditor.ts`(`contextmenu` 처리만), `plugin/src/editor/pageEditorMenu.ts`, `qa/editor011.spec.ts`(S13만 필요한 만큼)
- Create: `qa/text-menu.spec.ts`

- [ ] **C1. 일지에도 편집 항목.** `pageEditorMenu`에 `journal: boolean`을 받아 일지에서는 잘라내기, 복사, 붙여넣기, 텍스트로 붙여넣기, 모두 선택, `글자 크기 ›`, `글자색 ›`, `형광펜 색 ›`만 넣는다. 링크, 문단 모양, 표 삽입은 원본처럼 노트에만 둔다. 일지의 이슈 줄에서 색과 크기를 바꿔도 이슈 연결이 그대로다.
- [ ] **C2. 지금 상태 표시.** 굵게, 기울임, 밑줄, 취소선, 형광펜과 문단 모양, 글자 크기, 글자색, 형광펜 색에서 지금 값에 체크를 보인다(`aria-checked`, `role="menuitemcheckbox"` 또는 `menuitemradio`). 선택한 글자가 모두 그 서식일 때만 켜진 것으로 본다.
- [ ] **C3. 순서와 구분.** 편집(잘라내기…) / 서식 / 크기·색 / `서식 지우기` / 링크·표(노트) / 켜기·끄기 두 개. 구분선은 지금 토큰만 쓴다. 항목은 빼지 않는다.
- [ ] **C4. `qa/text-menu.spec.ts`.** 일지에서 글자를 골라 `글자색 › 파랑`, `글자 크기 › 16px`을 누르고 파일 내용을 확인한 뒤 Ctrl+Z로 되돌린다. 이슈가 연결된 일지 줄에서 같은 일을 하고 연결이 남는지 본다. 노트에서 굵은 글자를 고르면 `굵게`에 체크가 있고, 섞인 선택이면 없다. 복사 뒤 붙여넣기가 된다.

### 마무리 (조정자)

- [ ] 빌드, 단위 시험, 새 spec 3개와 `today`, `kanban`, `issues`, `tree011`, `month`, `page-menu`, `editor011`, `issue-peek`, `data-safety`, `update`를 실제 Obsidian에서 돌린다.
- [ ] 화면마다 메뉴 캡처를 보고 순서, 글자, 모서리, 호버가 같은지 확인한다.
- [ ] 버전 0.7.4, 릴리스 노트, WORKLOG, CURRENT, `decisions.md` O-49, `ux.md`.

### 묶음 D: 글 메뉴를 다른 메뉴와 같은 모양으로

첫 구현을 실제 화면에서 보니 글 메뉴만 따로 만든 팝업이라 스크롤 막대가 생기고, 하위 항목이 펼침 삼각형이며, 글꼴 크기와 폭이 이슈·구조 메뉴와 달랐다.

**Files:** `plugin/src/editor/LineEditor.ts`, `pageEditorMenu.ts`, `columnEditor.ts`, `columnTools.ts`, 더는 쓰지 않는 `.le-context`·`.page-text-actions` 스타일, 글 메뉴를 여는 기존 spec(`editor011`, `page-menu`, `text-menu`, `wp20`, `wp21`, `wp23`, `web-link`, `access011` 가운데 실제로 `.le-context`를 쓰는 것), `docs`는 제외.

- [ ] **D1.** 글 메뉴와 이미지 메뉴를 Obsidian `Menu`와 `ui/menu.ts`(`command`, `submenu`, `showMenu`)로 만든다. 동작, 저장 전 `checkpoint`, 선택 되살리기, 바뀐 본문 검사는 지금 코드를 그대로 쓴다. 메뉴를 열고 닫아도 글 선택과 초점이 남는다.
- [ ] **D2.** `문단 모양 ›`, `글자 크기 ›`, `글자색 ›`, `형광펜 색 ›`은 하위 메뉴다. 체크는 `setChecked`로 보인다. 색 항목은 이름 앞에 작은 색 견본을 둔다(`setTitle`에 `DocumentFragment`). 빠른 색 네 개(빨강, 주황, 초록, 파랑)는 `글자색 ›` 안에 이미 있으므로 첫 단계에서 뺀다. `글자 키우기`, `글자 줄이기`는 `글자 크기 ›` 안에 둔다.
- [ ] **D3.** 단 편집기의 항목(왼쪽·오른쪽에 단 추가, 아래에 행 추가, 되돌리기, 단·행 삭제)은 같은 메뉴의 마지막 묶음으로 들어간다. 글 밖(읽기 전용 줄, 빈 곳)에서는 단 항목만 보인다. 못 하는 항목은 꺼진다.
- [ ] **D4.** 기존 spec의 확인은 줄이지 말고 메뉴를 찾는 방법만 바꾼다. `text-menu.spec.ts`에 단이 있는 노트에서 글 항목과 단 항목이 한 메뉴에 있는지, Escape 뒤 선택이 남는지를 더한다.
