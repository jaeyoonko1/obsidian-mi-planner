# 이슈 상세 두 단 화면 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 이슈 상세를 본문(왼쪽)과 속성(오른쪽) 두 단으로 바꾸고, 지금 있는 기능은 하나도 빼지 않는다.

**Architecture:** `renderIssue`의 마크업을 `머리 + .mi-issue-body(왼쪽 단, 오른쪽 단)`으로 바꾼다. 저장, 되돌리기, 충돌, 실시간 갱신 경로(`patch`, `run`, `IssueEdit`, `subscribe`)는 그대로 쓴다. 단 수는 CSS 컨테이너 쿼리가 정하고, 이슈 모드 전용 스타일은 모두 `#insp.mi-issue-mode` 아래에 둔다.

**Tech Stack:** TypeScript strict, 순수 DOM, CSS 컨테이너 쿼리, Playwright(실제 Obsidian, Chromium 150). 새 패키지 없음.

**Spec:** 사용자가 고른 시안 A안(Main, Side-dark)과 아래 수치. 시안의 내용은 모양 참고 자료다.

## Global Constraints

- 색과 치수는 `--mi-*` 토큰 또는 `calc(Npx * var(--mi-wide))`만 쓴다. hex 금지.
- UI 문구는 한국어 짧은 평서문, 식별자와 주석은 영어. 진짜 `button`·`input`만 쓴다. 아이콘 단추에는 `aria-label`.
- IME 조합 중(`isComposing`, keyCode 229) 단축키를 처리하지 않는다.
- 바꿀 수 있는 파일: `plugin/src/views/inspector.ts`, `plugin/src/views/panelPopover.ts`(아래 두 줄만), `plugin/styles/{panel,issue-inline,board-nav,interaction}.css`, `docs/ux.md` 3.8, `docs/{WORKLOG,CURRENT}.md`, 관련 시험. 다른 파일이 필요하면 멈추고 알린다.
- Step 모드와 노트 모드의 마크업과 모양은 그대로다. `row`, `top`, `relatedRows`를 바꾸면 이슈 모드용을 따로 둔다.
- 버전 번호를 올리지 않는다. 커밋, push, main, dist 금지(커밋은 조정자가 한다). 가상 데이터만 쓴다.

## Review Focus

- 표시 단추를 빠르게 두 번 누르면 켜졌다가 꺼진다. 대기열 앞에서 값을 읽어 정한다.
- 두 단에서 오른쪽 단만 스크롤하면 열린 팝오버가 단추를 따라간다.
- 창 폭을 720 아래로 줄여도 쓰던 메모와 하위 이슈 초안, 포커스가 남는다(노드를 옮기지 않는다).
- 하위 이슈의 좁은 칸(담당자 52, 납기 82)에서 편집을 열어도 입력칸이 잘리지 않고 줄 밖으로 넘치지 않는다.
- 이름이 긴 라벨, 사용자 정의 필드 이름, 제품명, 보드명이 288 폭을 밀어내지 않는다.

## 마크업 계약

구현과 시험이 함께 쓰는 이름이다. 기존 속성(`data-action`, `data-field`/`data-value`, `data-input`, `data-panel-open`, `data-panel-pop`, `data-inline-*`, `data-inspector-memo`, `data-board-locations`, `data-label-input`)은 그대로 둔다.

```
#insp.mi-native-inspector.mi-issue-mode          display()가 이슈 모드에만 붙인다
  .insp > fieldset.mi-detail-fields
    header.mi-detail-head
      .mi-issue-path [aria-label="상위 경로"]      back, 상위 이슈 단추와 ›, 빈칸, … 단추
        button[data-panel-open=more][aria-label="더 보기"] + [data-panel-pop=more]
          button[data-action=source] 파일 원문 / [data-action=undo] 되돌리기 Ctrl+Z / [data-action=trash] 원본 휴지통으로
      textarea.ititle[data-input=title]
      .itop                                        수준 단추 · span.mono 번호
    .mi-issue-body
      .mi-issue-main                               왼쪽 단
        section[data-section=memo|children|journal|notes]
      aside.mi-issue-rail[aria-label="속성"]       오른쪽 단
        .mi-issue-props                            상태 4칸, 속성 줄 .mi-prop.mi-panel-row, 사용자 정의 필드
        .mi-issue-links                            제품·Step, 보드
```

하위 이슈 줄: `.mi-inspector-inline-row.mi-child-row` 안에 차례로
`[data-inline-field=status]`(고리), `[data-action=issue]`(제목과 표시), `[data-inline-field=title]`(연필), `[data-inline-field=priority]`, `[data-inline-field=assignee]`, `[data-inline-field=due]`.
값이 없거나 우선순위가 보통이면 `.mi-quiet`를 붙이고, 줄에 호버하거나 포커스가 들어올 때만 보인다.

---

### Task 1: 두 단 상세와 동작

**Files:**
- Modify: `plugin/src/views/inspector.ts`, `plugin/src/views/panelPopover.ts`
- Modify: `plugin/styles/panel.css`, `issue-inline.css`, `board-nav.css`, `interaction.css`(`.mi-peek` 부분만)
- Test: 이 마크업에 기대는 기존 시험(`plugin/test/loop1-p.test.ts`, `qa/tree011`, `qa/migrate`, `qa/issue-*`, `qa/loop*`, `qa/data-safety`)

**Interfaces:**
- Produces: 위 마크업 계약.

- [ ] **Step 1: 머리.** 고정되고 스크롤되지 않는다. 여백 12 14 14 20, 아래 1px 선. 경로 12px 흐린 색, 단추 24 높이. 제목 20px 600 자간 -0.02em 최대 3줄. 아래 줄에 수준 아이콘과 이름 · 번호 12px. 상위가 없으면 "최상위". 닫기 단추(`.mi-peek-close`)는 `host.ts`가 만든 것을 그대로 두고, 이슈 모드에서만 CSS로 28×28로 맞추고 Esc 글자를 숨긴다. 머리 오른쪽에 그 자리를 비운다. 사이드바에는 닫기 단추가 없으므로 비우지 않는다.
- [ ] **Step 2: … 메뉴.** `bindPanelPopovers`를 그대로 쓴다. 항목을 누르면 여는 단추를 눌러 팝오버를 닫은 뒤 동작한다. 세 동작의 처리 코드는 지금 것을 쓴다. 기존 `.ifoot`과 `.mi-panel-help`는 이슈 모드에서 없앤다.
- [ ] **Step 3: `panelPopover.ts` 두 줄.** 여는 단추에 `data-panel-align="start"`가 있으면 팝오버 왼쪽을 단추 왼쪽에 맞춘다(수준에 쓴다). `scroll` 수신을 capture로 바꿔 안쪽 단의 스크롤도 따라간다. 기본 동작은 그대로다.
- [ ] **Step 4: 왼쪽 단.** 여백 16 20 20, 묶음 사이 20. 메모(14px, 1.65) → 하위 이슈 → 일지 → 노트. 묶음 제목 12px 600 흐린 색, 높이 26.
  - 하위 이슈 제목 옆 수는 `완료/전체`(없으면 0), `refreshInline`도 같은 형식으로 고친다. 제목 오른쪽에 기존 `하위 추가`(`data-action=child`)를 둔다. 목록 아래에 기존 `addRow(..., {})`를 둔다.
  - 하위 줄 높이 34, 열 폭 우선순위 36, 담당자 52, 납기 82, 오른쪽 정렬. 납기는 `12/17 · D-2` 꼴이고 `dueLabel`의 색 규칙을 따른다. 편집 중인 칸은 고정 폭을 풀고 제목이 줄어든다. 상태 고리는 기존 상태 편집을 연다.
  - 일지 줄: 날짜 칸 36 + 글, 높이 32, 달력 아이콘 없음. 노트 제목 오른쪽에 `페이지로 확장`(`issue-page`)과 `+ 노트`(`create-note`, `aria-label="노트 만들기"`).
- [ ] **Step 5: 오른쪽 단.** 폭 288, 여백 14 16, `--mi-bg-side` 배경, 왼쪽 1px 선.
  - 상태: 4칸 단추, 고리와 이름, 높이 28, 한 번 클릭. `data-field=status`, `aria-pressed`는 지금처럼 실시간 갱신된다.
  - 속성 줄 높이 32, 이름 칸 54 12px 흐린 색, 값 13px 500 왼쪽 정렬. 아이콘, 꺾쇠, 줄 구분선 없음. 순서: 할 날, 납기, 담당자, 요청자, 우선순위, 표시, 라벨, 사용자 정의 필드.
  - 날짜와 사람 값 단추는 줄의 남은 폭을 채운다(팝오버가 단 안에서 열린다). 단축키 글자 D, U, R은 줄에 호버하거나 포커스가 있을 때만 보인다. 수준의 L도 같다.
  - 표시: `중요`(star), `긴급`(urgent) 두 단추. `patch`에서 `name === "mark" && fromChip`이면 대기열 앞의 현재 값과 같을 때 `""`로 저장한다.
  - 1px 선 아래 제품·Step: 제목 줄에 `바꾸기`(`link-step`)와 `해제`(`clear-step`), 없으면 `연결…`. Step 카드(`data-action=step`)에 셋업 단계와 D-day. 찾지 못한 연결은 지금 문구를 그대로 쓴다.
  - 보드: 제목 옆 개수, 카드에 보드 이름과 `개인 · 상위 이름 아래` 또는 `최상위`, 지금 보드는 `지금 보는 보드`와 `aria-current`. 불러오기, 오류, 빈 상태 문구 유지.
- [ ] **Step 6: 창과 단 수.** 창 폭 880, 최대 높이 84%, 좁으면 양쪽 24 여백, 모서리 12(`.mi-peek`이 이슈 모드일 때만. Step 창은 지금 폭과 모서리).
  - `mi-detail` 컨테이너 폭이 720 이상이면 두 단. 속성 2열은 한 단이면서 480 이상일 때. `--mi-wide` 1.25(2400px 이상) 구간은 900과 600, 1.6(3300px 이상) 구간은 1152와 768. 구간마다 규칙을 되풀이하지 말고 `.mi-detail-fields`에 표시용 변수를 두고 `@container style()`로 한 번만 쓴다.
  - 두 단에서는 왼쪽 단과 오른쪽 단이 따로 스크롤한다. 한 단에서는 `.mi-issue-body`가 스크롤한다.
  - 한 단 순서: 속성 → 왼쪽 단 → 제품·Step과 보드. `.mi-issue-rail`은 `display: contents`, `order`와 `reading-flow: flex-visual`로 Tab 순서를 맞춘다.
  - 사이드바 폭에서는 하위 줄의 연필, 우선순위, 담당자를 폭 0으로 두고 호버나 포커스 때 펼친다.
- [ ] **Step 7: 손맛.** 호버는 켜질 때 지연과 전환이 없다. 누름, 포커스 모양은 `interaction.css`의 기존 규칙을 쓴다.
- [ ] **Step 8: 기존 시험을 새 구조에 맞춘다.** 확인하던 기능은 빼지 않는다. `… → 되돌리기`처럼 경로만 바뀐 곳을 고친다. Run: `npm run build` 오류 0, `npm test` 실패 0.

### Task 2: 새 실제 앱 시험과 캡처

**Files:**
- Create: `qa/issue-detail.spec.ts`, `qa/issue-detail-screens.spec.ts`

**Interfaces:**
- Consumes: 마크업 계약, `qa/harness.ts`, `qa/issue-peek.spec.ts`의 여는 방법.

- [ ] **Step 1: 기능 시험.** 시험 이름과 확인할 것:
  - `두 단과 한 단은 상세 폭을 따른다`: 1440×900 창에서 왼쪽 단의 right ≤ 오른쪽 단의 left, 창 폭 880. 분할 탭에서 속성의 bottom ≤ 메모의 top. 3840×2160에서 창 폭 1408이고 두 단.
  - `Tab 순서가 보이는 순서와 같다`: 두 단과 한 단에서 Tab으로 모은 요소의 묶음 순서.
  - `표시는 다시 누르면 없어진다`: 한 번 누르면 파일에 `star`, 다시 누르면 비움. 연달아 두 번 눌러도 비움.
  - `더 보기에서 원문, 되돌리기, 휴지통`: 키보드로 열고 되돌리기가 파일을 되돌린다. 휴지통은 확인 창이 뜬다.
  - `하위 이슈 줄에서 바로 고친다`: 상태 고리, 담당자, 납기, 우선순위, 제목을 각각 고치면 파일이 바뀐다. 제목을 누르면 그 이슈로 간다. F2가 된다. 입력칸이 줄 안에 있다.
  - `단축키와 팝오버`: D, U, R, L이 열고 팝오버가 화면 안에 있다. 오른쪽 단을 스크롤해도 단추 옆에 있다.
  - `Step 상세는 그대로다`: `.mi-issue-mode`가 없고 `.stepper`, `.kv`, `.ifoot`이 있으며 창 폭 640.
  - `폭을 바꿔도 메모 초안과 포커스가 남는다`.
- [ ] **Step 2: 캡처.** 라이트와 다크로 1440×900, 1920×1080, 3840×2160, 분할 탭, 사이드바 336. 라이트 1440에서 긴 제목 3줄, 하위 0개와 30개, 긴 메모, 라벨 10개, 모두 빈 이슈, 사용자 정의 필드 5개. 저장 위치 `qa/screens/issue-detail/`. 각 장에서 가로 넘침이 없는지도 확인한다.

### Task 3: 문서와 마무리

- [ ] **Step 1:** `docs/ux.md` 3.8 이슈 모드 문단을 새 배치와 동작으로 바꾼다. Step 모드 문단은 그대로 둔다.
- [ ] **Step 2:** 관련 실제 앱 시험(`issue-detail`, `issue-peek`, `issue-inline`, `issue-menu`, `data-safety`, `loop1-d`, `loop2-d`, `loop3-i`, `tree011`, `product011`, `consistency`)을 돌리고, 실패한 것만 다시 돌린다.
- [ ] **Step 3:** 캡처를 시안과 눈으로 비교해 고친다.
- [ ] **Step 4:** `docs/WORKLOG.md`, `docs/CURRENT.md`에 적고 로컬에 커밋 하나로 남긴다.

## 알고 두는 것

- 닫기 단추는 `host.ts`에서 패널의 마지막에 붙으므로 Tab으로는 마지막에 온다. `host.ts`를 고치지 않는 한 그대로다. Esc로 닫는 것은 어디서나 된다.
- 시안의 번호 복사는 요청에 없어 넣지 않는다.

## 추가 지시 (2026-12-31, 조정자)

- `N`은 이미 있는 단축키다(ux.md 3.15와 키 표). 코드를 확인하니 상세에서는 연결이 빠져 있어 지금은 동작하지 않는다(`bindInline`이 돌려주는 `focusAdd`를 쓰지 않음). 문서대로 이슈 모드에서 `N`(한글 자판은 `KeyN`)이 `focusAdd()`를 부르게 하고, 추가 행 단추 옆에 `N`을 보인다. 입력칸, 메모, 팝오버, 확인 창, 조합 중, 보조 키와 함께 누를 때는 처리하지 않는다. Step 모드는 그대로다.
- `하위 추가`(만들고 바로 이동)와 `+ 이슈 만들기`(이어서 입력)는 `title`로 차이를 알린다. 예: `새 하위 이슈를 만들고 그 이슈로 가기`, `제목을 이어서 입력해 하위 이슈 만들기`.

## 검증 규칙 (사용자, 2026-12-31)

- 구현 후 반드시 실제 프로그램을 실행한다.
- 변경된 기능을 사용자 관점에서 직접 조작한다.
- UI 변경 시 스크린샷을 촬영하고 시각적으로 검토한다.
- 정상 상황과 예외 상황을 모두 테스트한다.
- 기존 기능의 회귀 오류를 확인한다.
- 발견한 문제는 수정 후 재검증한다.
- 테스트 통과를 위해 기존 합격 기준을 임의로 완화하지 않는다.
- 검증할 수 없는 항목은 명확히 보고한다.
- 완료 보고에는 실제 검증 결과와 증거를 포함한다.

기존 시험의 선택자를 바꾼 곳은 파일, 바꾼 것, 이유를 목록으로 남긴다. 확인하던 내용은 줄이지 않는다.
이 브랜치에서는 `AGENTS.md`를 고치지 않는다.

## 삭제 뒤 빈 창 (2026-12-31, 조정자)

0.8.17부터 상세에서 이슈를 지우면 "선택한 항목이 없어요"라는 빈 창이 화면을 덮고, 초점이 창 밖이면 Esc로도 닫히지 않는다.

- 보고 있던 이슈가 지워지면(… 메뉴, 상세 우클릭, 다른 곳에서 삭제) 떠 있는 창이 닫힌다. 초점은 창을 연 목록으로 간다. 연 행이 없어졌으면 가까운 행이나 목록 자체로 간다.
- 하위 이슈를 지우면 창은 그대로 있고 목록과 수만 줄어든다.
- 사이드바에 고정한 상세는 지금처럼 빈 안내를 보인다.
- 되돌리기 알림은 창이 닫혀도 남아 동작한다.
- 떠 있는 창은 초점이 밖으로 나가도 Esc로 닫힌다. `host.ts`는 최소한으로 고친다.
- 시험은 고치기 전에 실패하고 고친 뒤에 통과해야 한다.
