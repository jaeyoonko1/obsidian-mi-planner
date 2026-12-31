# 노트에서 바로 이슈 연결·생성 Implementation Plan (WP-79)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. 구현은 Codex가 맡고 Claude가 합치고 검증한다. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 노트를 먼저 쓰고, 이슈 화면에 가지 않고 그 자리에서 이슈를 만들거나 연결한다.

**Architecture:** 순수 규칙(후보 순서, 속성 한 줄 바꾸기)은 `src/core/noteIssue.ts`, 저장은 `src/data/noteIssue.ts`가 한 commit으로 묶는다. 화면은 새 파일 `src/views/noteIssue.ts`(칩과 메뉴), `src/views/issuePicker.ts`(창), `styles/note-issue.css`에 두고 `note.ts`, `host.ts`, `pageMenu.ts`에는 연결하는 줄만 넣는다. 편집기는 `/이슈`와 할 일로 만들기만 바꾼다. 되돌리기 기록에 노트 경로를 달아 다른 화면의 Ctrl+Z가 건드리지 못하게 한다.

**Tech Stack:** TypeScript strict, 순수 DOM, Obsidian API, node:test, Playwright(실제 Obsidian). 새 패키지 없음.

**Spec:** 아래 "동작"이 전부다(2026-12-31 사용자 승인). 시안 원본은 `design/m2/wp79-note-issue.dc.html`이고 `data-props`의 scene(start, open, search, linked, slash)이 장면이다. 폭, 간격, 줄 높이, 문구는 시안을 따르고 색과 치수는 `--mi-*` 토큰으로 옮긴다.

## 동작

1. 노트 제목 아래 정보 줄의 `+ 이슈 연결` 칩(`Alt+I`). 연결되면 그 자리가 `상태 고리와 이름 | T-번호, 제목(노트 제목과 다를 때만), 할 날 또는 납기 | …`가 된다. 기존 `이슈 T-0000` 칩을 대신한다. 상태는 상태 메뉴, 번호는 상세, `…`는 메뉴(이슈 상세 열기 / 다른 이슈로 바꾸기 `Alt I` / 연결 해제).
2. 칩 바로 아래 폭 440px 창. 입력칸 하나로 찾고 만든다. 첫 줄은 항상 `새 이슈 <제목>`. 입력이 비면 제목은 노트 제목이고 그 줄이 선택된다(`Alt+I`, `Enter`로 끝). 입력하면 맞는 첫 이슈가, 없으면 새 이슈가 선택된다. 위아래, Enter, Esc. 바닥줄에 실행될 일과 버튼(`만들고 연결` / `연결`).
3. 입력이 비었을 때: 새 이슈, `이 글에 적은 이슈`(본문의 T-번호), `최근 이슈`. 줄: 상태 고리, 번호, 제목, 납기.
4. 새 이슈가 선택됐을 때만 바닥줄에 할 날 `오늘/내일/없음`(기본 오늘). `~금 @이름 ! #라벨`은 `quickFields`로 읽는다.
5. 본문 `/이슈`는 같은 목록을 커서 자리에 입력칸 없이 연다. 뒤에 친 글이 검색어다. 고르거나 만들면 그 자리에 `[[T-0000]]`이 들어간다. 대표 이슈는 그대로다. 새로 만든 이슈는 대표 이슈가 있으면 그 하위다(시안과 같음).
6. 노트 줄을 할 일로 만들면(`Ctrl+Shift+Enter`, 우클릭, 리본) 줄 끝에 ` [[T-0000]]`을 남긴다. 대표 이슈가 있으면 그 하위 이슈다. 여러 줄도 같다.
7. 노트 트리 우클릭과 명령 목록에 `이슈 연결`.
8. 이슈가 붙은 노트도 트리에서 지울 수 있다. 확인 창에 `연결된 이슈는 그대로 남아요.`를 적는다.
9. 이슈의 노트가 여럿이면 `showIssuePage`, 상세의 `노트 만들기`, 이슈 목록과 오늘의 노트 열기에서 고르게 한다.
10. 이슈가 없으면 칩이 `없어진 이슈 T-0000`이고, 누르면 창이 열린다. `…`에는 바꾸기와 해제만 있다.

## Global Constraints

- 속성은 기존 `mi_issue`만 쓴다. 노트 하나에 대표 이슈 하나, 이슈 하나에 노트 여럿.
- 이슈 파일, 일지 줄, 번호 기록, 노트 쓰기는 commit 한 번. 본문 flush 뒤에 읽고, 읽은 글과 다르면 쓰지 않는다. 노트의 다른 속성과 본문 바이트(BOM, CRLF, 따옴표, 주석)는 그대로다. `{fields}` 쓰기는 YAML을 다시 쓰므로 노트에는 쓰지 않는다.
- 알림의 `되돌리기` 한 번으로 만들기와 연결이 함께 돌아간다. 뒤에 바뀐 파일은 덮어쓰지 않는다.
- 연결, 해제, 바꾸기, 칩에서 한 상태 변경, 줄 할 일 만들기, `/이슈`는 다른 노트, 일지, 목록, 칸반의 Ctrl+Z로 되돌아가지 않는다.
- `isComposing`이나 keyCode 229인 Enter는 고르기가 아니다.
- 창을 닫으면 커서와 스크롤이 원래 자리다. 강조는 즉시 바뀐다. 움직임은 `ui/motion.ts`, `ui/spring.ts`만 쓴다(transform, opacity, 고급 애니메이션 설정 준수).
- 색과 치수는 토큰만. 버튼과 입력은 진짜 요소. 한국어 문구, 영어 식별자. 런타임 의존성 0. 가상 데이터만.
- 다른 작업이 `src/data/**`, `src/editor/**`, `views/note.ts`, `palette.ts`, `inspector.ts`, `issues.ts`, `navigator.ts`, `host.ts`, `styles/**`를 고치는 중이다. 이 파일들은 최소한만 고친다.

## Review Focus

1. 칩으로 연결한 직후 노트에서 치던 글: 저장 충돌 없이 남고, 노트의 Ctrl+Z 기록도 지워지지 않아야 한다 (Task 1, 3).
2. 줄을 할 일로 만든 뒤 노트에서 Ctrl+Z: 링크만 지워지고 이슈가 남으면 안 된다. 둘이 함께 돌아가고 그 전 입력도 계속 되돌릴 수 있어야 한다 (Task 3).
3. 속성이 없거나 CRLF, BOM, `mi_issue` 뒤 주석이 있는 노트 (Task 1).
4. 창이 열린 사이 다른 곳에서 이슈가 지워지거나 노트의 연결이 바뀜: 덮어쓰지 않고 이유를 알린다 (Task 1).
5. `/이슈`를 Esc로 닫고 계속 씀: 글자마다 창이 다시 뜨거나 Enter가 이슈를 만들면 안 된다 (Task 3).

---

### Task 1: 자료와 되돌리기

**Files:**
- Create: `plugin/src/core/noteIssue.ts`, `plugin/src/data/noteIssue.ts`, `plugin/test/note-issue.test.ts`
- Modify: `plugin/src/contract.ts`, `plugin/src/data/store.ts`, `plugin/src/actions.ts`, `plugin/src/data/folderNotes.ts`(`saveOpenNotes` export), `plugin/src/views/pageModel.ts`, `plugin/src/views/pageDialog.ts`, `plugin/test/page-menu.test.ts`

**Interfaces (Produces):**
```ts
// core/noteIssue.ts, obsidian import 없음
export function setNoteIssue(text: string, id: string): string; // id '' = 줄 삭제
export function issueIdsIn(text: string): string[];             // 본문(속성 제외)의 T-번호, 나온 순서, 중복 없음
export interface IssueChoice { kind: 'new' | 'issue'; title: string; issue?: Issue; group?: string; disabled?: boolean; error?: string }
export function issueChoices(input: { issues: ReadonlyMap<string, Issue>; recent: readonly string[]; mentioned: readonly string[];
  query: string; title: string; exclude?: string }): { choices: IssueChoice[]; active: number };
// actions.ts
export function noteContext(ctx: Context, path: string): Context; // listContext와 같은 방식. commit detail에 {note:path}
export type NoteDay = 'today' | 'tomorrow' | 'none';
// data/noteIssue.ts
export function linkNoteIssue(ctx: Context, noteId: string, issueId: string, seen: string): Promise<void>; // issueId '' = 해제, seen = 화면이 알던 연결
export function createNoteIssue(ctx: Context, noteId: string, fields: Partial<Issue>, seen: string): Promise<Issue>;
export function prepareChildIssues(ctx: Context, path: string, items: Partial<Issue>[]): Promise<{ issues: Issue[]; writes: Write[] }>; // commit하지 않음
export function issueNotes(data: Data, issueId: string): Note[]; // order, id 순
// contract.ts
HistoryDetail { listAction?; otherTitles?; note?: string }
HistoryScope = string | { list: true } | { open: string[]; note?: string } | { note: string }
```

- `setNoteIssue`: 속성 블록의 최상위 `mi_issue:` 줄만 바꾼다. 없으면 닫는 `---` 바로 앞에 `mi_issue: "T-0001"`을 그 파일의 줄바꿈으로 넣는다. 속성 블록이 없거나, 키가 둘이거나, 값이 여러 줄이면 `노트 속성을 확인한 뒤 다시 연결하세요.`로 거절한다. 값 뒤 주석은 남긴다.
- `issueChoices`: 첫 항목은 늘 `new`. 빈 입력: 새 이슈, `이 글에 적은 이슈`(최대 3), `최근 이슈`(위와 겹치지 않게 최대 4), active 0. 입력 있음: 번호+제목에서 공백 무시, NFC, 소문자로 찾아 최대 5개, group `있는 이슈`, 완료 안 된 것 먼저, `matchQuality`, 최근 순. 맞는 것이 있으면 active 1, 없으면 0. `exclude`(지금 연결된 이슈)는 뺀다. 빈 제목이면 new는 disabled.
- 저장 두 함수: `saveOpenNotes` → `afterActions` 안에서 노트 읽기 → 번호 확인 → 지금 `mi_issue`가 `seen`과 다르면 `다른 곳에서 연결이 바뀌었어요. 다시 확인하세요.` → 이슈가 없으면 `이슈가 없어졌어요. 다시 고르세요.` → commit 한 번(라벨 `T-0001 연결`, `T-0001 만들고 연결`, `T-0001 연결 해제`), detail `{note:path}`.
- `prepareChildIssues`: 노트의 대표 이슈가 있고 존재하면 `parent`와 `childLevel(ctx.levels(), parent)`를 넣는다. 여러 개일 때 번호와 일지 줄이 차례로 쌓인다(`rows.ts`의 `promoteRows`가 쓰는 staged data 방식을 옮겨 쓴다).
- Store: `HistoryEntry.note`가 있는 항목은 `{note:p}`, 또는 `{open, note:p}`이고 `p === entry.note`일 때만 되돌린다. `string`과 `{list}`는 건너뛴다. 건너뛴 항목의 파일은 지금처럼 `later`에 들어가 앞선 항목이 덮어쓰지 못한다. `{note:p}`는 `entry.note === p`인 항목만 고른다. note 항목에는 새 일지 파일 때문에 막는 `string` 전용 검사를 적용하지 않는다.
- `pageFamily`: linked 막기를 없애고 `linked: boolean`을 돌려준다.
- `showIssuePage`: 노트가 여럿이면 고르는 창을 연다. `relocate`일 때는 고른 노트를 받는다(지금은 우클릭한 노트가 아니라 첫 노트를 옮긴다). `openSheet`의 재확인도 노트 번호로 한다. 시그니처: `showIssuePage(ctx, issue?, relocate = false, doc = document, note?: Note)`. 고르는 창은 `chooseIssueNote(ctx, issue, doc): boolean`(노트 2개 이상이면 열고 true)로 export하고 `showDialog`와 `.page-folders` 목록 스타일을 쓴다. 제목 `어느 노트를 열까요?`

Tests (`note-issue.test.ts`, 실제 Store와 기존 테스트의 가짜 볼트 사용):
- [ ] `setNoteIssue`: 넣기, 바꾸기, 지우기에서 다른 바이트가 같다(LF, CRLF, BOM, 따옴표 없는 값, 뒤 주석). 넣고 지우면 원문과 같다. 중복 키와 여러 줄 값은 throw.
- [ ] `issueChoices`: 위 순서, active, exclude, 완료 뒤로, 빈 제목 disabled.
- [ ] 만들고 연결: commit 1회, 이슈·일지·번호·노트가 함께 바뀜. `captureUndo().run()` 1회로 네 파일이 원래 바이트.
- [ ] 연결 뒤 `undo('MI/노트/다른.md')`, `undo(<그날 일지>)`, `undo({list:true})`, `undo({open:[노트, 일지]})`가 모두 파일을 바꾸지 않는다. `undo({open:[], note:노트})`와 `undo({note:노트})`는 되돌린다. 칩 상태 변경(`noteContext().patchIssue`)도 같다.
- [ ] 연결 뒤 노트가 밖에서 바뀌면 되돌리기는 Conflict이고 바깥 글이 남는다.
- [ ] `seen` 불일치, 없는 이슈, flush 실패는 아무 파일도 바꾸지 않는다.
- [ ] `prepareChildIssues` 2개: 번호가 연속, 부모와 수준이 맞고 일지에 두 줄. 부모가 없으면 최상위.
- [ ] `pageFamily`: 이슈가 붙은 폴더의 `blocked`가 '' 이고 `linked`가 true(기존 단언 교체).

### Task 2: 칩과 창

**Files:**
- Create: `plugin/src/views/noteIssue.ts`, `plugin/src/views/issuePicker.ts`, `plugin/styles/note-issue.css`, `plugin/test/note-issue-view.test.ts`, `qa/note-issue.spec.ts`
- Modify(연결하는 줄만): `views/note.ts`, `views/pageMenu.ts`, `views/inspector.ts`, `views/tasks.ts`, `views/todayTasks.ts`, `host.ts`, `ui/shortcutHelp.ts`, CSS를 모으는 곳, `qa/page-menu.spec.ts`와 `qa/aurora.spec.ts`의 `[data-page-issue]`

**Interfaces:**
- Consumes: Task 1 전부.
- Produces:
```ts
// issuePicker.ts
export function pickerRows(choices: IssueChoice[], active: number, idPrefix: string, today: string, tone:(issue:Issue)=>number): string; // [data-option], role=option
export function pickerFoot(choice: IssueChoice | undefined, day: NoteDay, mode: 'link' | 'insert', nextId: string): string; // [data-day], [data-commit]
export function openIssuePicker(ctx: Context, noteId: string, anchor: HTMLElement): void;
// noteIssue.ts
export function mountNoteIssue(ctx: Context, host: HTMLElement, noteId: string, path: () => string, signal: AbortSignal): void;
```
- `pickerRows`와 `pickerFoot`는 `/이슈`(Task 3)도 쓴다. mode `insert`의 문구: `이 줄에 T-0000 넣기`, `글에 넣기`, `만들고 넣기`. `link`: `이 노트에 T-0000 연결`, `연결`, `만들고 연결`. 새 이슈는 `T-0000 · 할 날`. 제목이 비면 `제목을 치면 만들거나 찾아요`.
- 창은 `popover=auto`, `role=dialog`, 입력칸은 `role=combobox`와 `aria-activedescendant`. 창 폭 `min(440px, 창 폭 - 여백)`, 아래에 자리가 없으면 위로. 두 번 눌러도 한 번만 저장한다. 실패하면 창을 닫지 않고 바닥줄에 이유를 보인다(role=alert).
- 끝나면 `undoToast(ctx, 'T-0000 만들고 연결했어요.' | 'T-0000에 연결했어요.' | 'T-0000 연결을 해제했어요.' | 상태 변경 문구, entry.run)`. commit 직후의 `captureUndo()`가 그 라벨일 때만 되돌리기를 단다.
- 칩은 `ctx.data.subscribe`로 노트나 연결된 이슈가 바뀔 때만 다시 그린다. 포커스가 칩 안에 있으면 같은 단추로 돌려준다. 편집기는 다시 만들지 않는다.
- 상태 메뉴와 `…` 메뉴는 `ui/menu.ts`의 `showMenu`. 상태는 `ISSUE_STATUS_LABELS` 네 가지이고 `IssueEdit(noteContext(ctx,path), issue).save`.
- `Alt+I`는 `host.ts`의 Alt+N 옆에 같은 조건으로. 활성 노트 탭의 칩에서 창을 연다. 노트가 아니면 `노트를 열고 이슈를 연결하세요.` 열려 있으면 닫는다. 명령 `이슈 연결`(`Alt I`).
- `host.ts`의 undo: 활성 탭이 노트이고 `scope`가 없으면 `{open:this.openPaths(), note:<노트 경로>}`.
- 트리 메뉴는 `note`가 있을 때 `이슈 연결`(연결돼 있으면 `다른 이슈로 바꾸기`), 창은 그 줄에 붙는다. HTML 노트는 여기서만 연결한다.
- 지우기 확인 창: `family.linked`면 `<p>연결된 이슈는 그대로 남아요.</p>`.
- 단축키 도움말에 `Alt+I · 이슈 연결`, `/이슈 · 이 줄에서 이슈 찾기와 만들기`.

Tests: jsdom이 없으므로 기존 `*-browser.test.ts` 방식으로 `pickerRows`/`pickerFoot` 문구와 escape, `qa/note-issue.spec.ts`에 실제 화면:
- [ ] Alt+I, Enter로 만들고 연결, 파일 네 개 확인, 알림 되돌리기 한 번으로 원래 바이트
- [ ] 찾기, 화살표, Esc, 커서와 스크롤 복원, 조합 중 Enter 무시(합성 이벤트)
- [ ] 치던 글이 저장 전일 때 연결: 글과 연결이 모두 남고 충돌 없음
- [ ] 상태 메뉴, 상세, 바꾸기, 해제, 없어진 이슈
- [ ] 다른 노트, 오늘, 칸반에서 Ctrl+Z를 눌러도 연결이 남음
- [ ] 트리 우클릭 연결, 이슈가 붙은 노트 휴지통, 노트 여럿 고르기
- [ ] 라이트/다크, 좁은 창(탭 폭 380px), 1920x1080, 3840x2160에서 창이 화면 안이고 가로 넘침 없음. 스크린샷 `qa/screens/WP-79/`

### Task 3: 편집기

**Files:**
- Modify: `editor/columnSession.ts`, `editor/columnEditor.ts`, `editor/LineEditor.ts`, `editor/lineEditor/rows.ts`, `core/tocSlash.ts`(필요할 때만)
- Create: `editor/lineEditor/issueSlash.ts`, `plugin/test/note-issue-editor.test.ts`, `qa/note-issue-editor.spec.ts`

**Interfaces:**
- Consumes: `prepareChildIssues`, `issueChoices`, `issueIdsIn`, `pickerRows`, `pickerFoot`, `HistoryScope {note}`.
- `ColumnSession.commit(id, label, writes, replay?, detail?)`: 첫 write는 노트의 단, 나머지는 같은 Store commit에 함께 간다. 나머지가 있으면 history 프레임에 `store: true` 표시.
- `ColumnSession.replay(undo)`: 맨 위 프레임이 `store`면 본문만 되돌리지 않고 `data.undo({note:path})`(다시 실행은 `redo`)로 이슈까지 함께 되돌린 뒤, 읽은 글이 그 프레임과 같을 때만 기록을 옮긴다. 다르면 아무것도 옮기지 않는다.
- `ColumnSession.refresh`: 속성만 바뀌고 본문이 같으면 `header`와 `expected`만 받아들이고 기록, 초안, 치던 글, 커서를 그대로 둔다(false 반환). 알림의 되돌리기로 본문이 `store` 프레임 직전과 같아졌으면 기록을 지우지 않고 그 프레임을 옮긴다.
- 노트 줄 할 일 만들기: 줄마다 `noteTask` → `prepareChildIssues` → 줄 끝에 ` [[T-번호]]` → commit 한 번, 라벨 `T-0001 할 일로 만들기`(여러 줄은 `n개 할 일로 만들기`, `host.ts`의 기존 알림이 받는다), detail `{note:path}`. 일지 경로는 그대로 둔다. 이미 링크가 있는 줄은 지금처럼 상세를 연다.
- `/이슈`: `slashQuery` 결과가 `이슈` 또는 `이슈 <검색어>`이면 목록 대신 `issueChoices`와 `pickerFoot(mode 'insert')`. 명령 목록의 `이슈 링크`를 고르면 `/이슈 `로 바꾼다(PPT와 같은 방식). 고르면 `/이슈…` 글을 링크로 바꾼다. 있는 이슈는 평소 편집으로, 새 이슈는 위 commit 한 번으로. Esc로 닫으면 커서가 그 줄의 그 `/`를 벗어날 때까지 다시 열지 않는다.
- 이슈 페이지와 일지의 편집기에서는 `/이슈`의 새 만들기도 되게 하되 대표 이슈 부모는 노트에서만 넣는다. 지금 `/`가 노트에서만 열리면 그대로 노트만.

Tests:
- [ ] ColumnSession: 속성만 바뀐 refresh 뒤 past, live, drafts 유지. store 프레임 undo → 이슈 파일과 링크가 함께 사라지고 그 전 편집도 이어서 undo. redo도 같다. 되돌릴 수 없을 때 기록이 그대로.
- [ ] 두 단 노트의 둘째 단, CRLF, 체크 줄에서 할 일 만들기: 그 줄 끝만 바뀐다.
- [ ] `/이슈 외곽`에서 첫 맞는 이슈 선택, 맞는 것이 없으면 새 이슈. 조합 중 Enter 무시. Esc 뒤 이어 쓰고 Enter는 줄바꿈.
- [ ] 실제 화면(`qa/note-issue-editor.spec.ts`): Ctrl+Shift+Enter, `/이슈` 만들기와 고르기, Ctrl+Z 한 번, 다른 노트의 Ctrl+Z.

### Task 4: 합치기, 시험, 문서, 배포

- [ ] Task 2와 3을 합친다. `npm run build`, `npm test`.
- [ ] 실제 Obsidian: 새 spec 둘과 회귀(page-menu, issue-menu, issues, note-tree, note-files, mentions, must-fix, data-safety, journal-promote, editor011, loop1~4, aurora, product011).
- [ ] 화면을 시안과 비교하고 고친다.
- [ ] README(한/영), RELEASE-NOTES, WORKLOG, CURRENT, decisions(O-66: 노트 줄에 번호를 남김, 이슈 붙은 노트를 지울 수 있음, 되돌리기 범위), ux.md, architecture.md.
- [ ] 보고하고 순서를 받은 뒤 최신 main 위로 올리고 다시 시험, 버전 +1, main·dist·GitHub release.
