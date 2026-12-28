# 새 일지 (WP-62, 0.8.0) 구현 계획

> **For agentic workers:** 자기 Task만 한다. 다른 Task의 파일은 고치지 않는다. 커밋하지 않는다(조정자가 한다).

**Goal:** 일지 한 페이지(일/주/월), 왼쪽 메뉴, 찾기 창, 화면 이동을 새 시안의 모양과 움직임으로 만든다.

**Architecture:** 12월 23일에 만든 기능(한 탭, 하나의 날짜, 계속 살아 있는 편집기, 공용 도구 자리, 줄에서 할 일 만들기)은 그대로 쓰고 겉모양과 배치를 바꾼다. 움직임은 `src/ui/spring.ts` 하나, 동그라미는 `src/ui/ring.ts`와 `styles/ring.css` 하나, 제품 색은 `src/ui/tones.ts` 하나만 쓴다.

**Spec:** `docs/superpowers/specs/2026-12-27-journal-apple.md`(규칙), `docs/superpowers/mockups/journal-apple.dc.html`(모양, CSS 값, 움직임 코드). 모양은 시안, 규칙은 문서가 맞다. 프롬프트에 붙은 그림이 완성 모습이다. 예전 시안과 "일지 도구 줄(jr-bar)"은 버렸다.

## 공통 규칙

- AGENTS.md를 지킨다. 새 의존성 0, 외부 전송 0, 합성 데이터만, 절대경로 금지.
- 기존 기능과 단축키를 없애지 않는다. 시안에 없는 기존 기능은 펼친 서식 줄, ⋯ 메뉴, 우클릭, `/` 명령 중 한 곳에 남긴다. 뺄 수밖에 없으면 하지 말고 보고한다.
- 크기: 새 CSS는 시안의 px 값 N을 `calc(var(--jr-u) * N)`로 쓴다. `--jr-u: calc(var(--mi-fs) / 13 * var(--mi-wide, 1))`이고 `--mi-wide`는 창 폭 2400px부터 1.25, 3300px부터 1.6이다(둘 다 `tokens.css`에 있음, 이미 넣었다). 테두리 1px과 그림자는 그대로 둔다. `zoom`은 쓰지 않는다.
- 색: `--mi-*` 토큰만 쓴다. 시안의 `--bg`=`--mi-bg`, `--side`=`--mi-bg-side`, `--ink/ink2/ink3`=`--mi-text/text-2/muted`, `--line`=`--mi-line`, `--fill`=`--mi-bg-input`, `--hov`=`--mi-hover`, `--act`=`--mi-press`, `--acc`=`--mi-accent`, `--red`=`--mi-red`, `--amb`=`--mi-orange`, `--hl`=`--mi-hl`, `--c0..3`=`--mi-tone-0..6`. MI Aurora 테마의 회색 계열은 시안 값으로 이미 바꿨다. 라이트와 다크 모두 맞아야 한다.
- 동그라미는 `ring(status, tone)`만 쓴다. 크기는 `font-size`로 준다. 취소선은 쓰지 않고 완료한 글자는 `--mi-muted`다. 빨강은 지남과 긴급에만.
- 움직임은 `play/leave/picture`와 `M.*`만 쓴다. 새 시간과 곡선을 쓰지 않는다. `transform`과 `opacity`만 움직인다(예외: 찾기 창 높이 `M.size`, 주간 칸 너비 CSS `flex-grow 460ms cubic-bezier(.22,1,.36,1)`). 움직임이 입력을 막거나 늦추지 않는다. 다시 누르면 지금 위치에서 이어지고 복제본(`.mi-ghost`)이 남지 않는다. hover는 배경만 120ms.
- 한글 조합 중(`isComposing`, keyCode 229) Enter, 방향키, Esc, 단축키를 처리하지 않는다.
- 간결하게 쓴다. 쓰지 않게 된 코드와 CSS는 지운다.

## 화면 뼈대 (Task A가 만들고 모두 이 이름을 쓴다)

```
.view.mi-jr[data-view=day|week|month][data-todo=open|closed]
  header.jr-top                      52, 아래 1px 선. grid 1fr auto 1fr
    .jr-left   [data-jr-left] 왼쪽 메뉴 접기(ctx.action('left')), [data-jr-todo] 할 일 목록(열리면 파랑)
    .jr-seg    i.jr-thumb + button[data-jr-view]×3 (72×28, 손잡이가 M.move로 미끄러짐)
    .jr-right  .jr-tools > (.jr-idle | .jr-slot[data-owner=days] | .jr-slot[data-owner=month]) , [data-jr-more] ⋯
  .jr-body (flex)
    aside.jr-pane 296 (좁으면 264)   .jr-list-head 76 + .jr-list
    main.jr-main (relative, overflow hidden)
      header.jr-head 76              h1 28/700 + span(연한 부분) ; .jr-ctl: .jr-strip | .jr-month-tools | [data-jr-weekend] | .jr-nav
      .jr-days.jr-sheet  .jr-month.jr-sheet  pre.jr-raw
```

편집기 하나가 `.jr-slot` 안에 `.jr-ribbon` 하나를 갖는다. 보이는 `.jr-ribbon`이 없으면 `.jr-idle`(같은 네 단추, 되돌리기만 켜짐)이 보여 자리가 바뀌지 않는다.

폭은 `.mi-jr` 컨테이너 기준: 1040u 미만이면 할 일 목록이 겹쳐 뜨는 판, 본문 720u 미만이면 주간을 세로로 쌓고 일의 지난 기록이 아래로, 560u 미만이면 날짜 줄과 펼친 서식을 숨긴다(서식은 ⋯에 남는다).

---

### Task A: 껍데기, 날짜 화면, 화면 이동
**Files:** `src/views/journal.ts`, `journalDays.ts`, 새 `journalMotion.ts`, 새 `journalDayTasks.ts`, `styles/journal.css`, `test/journal-view.test.ts`(+순수 함수 시험)
**Interfaces:** Consumes `mountJournalList`(B), `mountMonth`(C), `idleBar(): string`과 `JournalBar`(D, `src/editor/ribbonMarkup.ts`). Produces 위 뼈대, `mi-journal-*` 이벤트(기존 그대로).

- [ ] 뼈대와 `journal.css`를 시안의 `.bar .seg .ch .strip .day .page .past .week .wd .dh .dt` 값으로 만든다. h1: 일 "12월 23일" + 연한 "수요일", 주 "12월 21일 – 27일", 월 "12월" + 연한 "2026년". h1의 title은 주차 또는 `month.summary()`.
- [ ] 일: `.jr-days`가 스크롤하는 grid(2fr 1fr, 사이 56). 고른 날 `.jr-day`는 첫 열(글 최대 860), 그 앞의 기록 있는 날 3개는 둘째 열(14px, 제목 단추를 누르면 그날로). 편집기 DOM은 옮기지 말고 `grid-column`과 `hidden`으로만 배치한다. 지난 날도 그 자리에서 쓸 수 있다.
- [ ] 주: 7칸 flex. 쓰는 날 2.35, 빈 날 .62, 나머지 1. 쓰는 날만 바탕과 15px, 나머지 13.5px. 칸마다 세로 스크롤. 날짜 숫자를 누르면 그날 일 보기, 칸을 누르면 그 칸이 쓰는 날이 되고 빈 곳을 누르면 끝줄에 커서. 다른 칸의 글을 누르면 누른 글자에 커서가 그대로 있어야 한다.
- [ ] 칸 아래 그날 하기로 한 일(`.jr-day-tasks`, 시안 `.dt`): `planned`가 그날이고 그 일지 줄에 연결되지 않은 이슈. `ring`, 중요 ★, 긴급 !. 동그라미로 완료, 제목으로 상세, 끌어서 다른 날로(`bindCalendarDrop` 재사용, 납기는 그대로). 일 보기에서는 숨긴다(왼쪽 목록과 겹침).
- [ ] 날짜 줄(일 보기): 이번 주 7일, 기록 있으면 점, 고른 날 바탕이 `M.move`로 미끄러짐. 공휴일 이름은 데이터가 없으면 만들지 않는다.
- [ ] `journalMotion.ts`: `before(kind, dir, date)` / `after()`를 시안 스크립트의 `before/after/box/now0`대로. 이전/다음은 두 장이 붙어 한 폭(`M.page`), 일·주·월은 그 날짜 칸을 중심으로 확대·축소(배율 2.4/1.6/1.35, `M.zoom`, 나타남 260ms 지연 50ms, 사라짐 `M.fade`), h1은 18px. 연달아 누르면 이어지고 떠나는 장은 최대 2장. View Transition은 지운다.
- [ ] 저장 확인(`flush`)과 이동 순서, 하나의 날짜, 커서와 되돌리기 유지, 원본 보기, 노트 탭으로 열기, 주말, 단축키 목록(⋯)은 지금처럼 동작한다. 화살표 ←→는 글을 쓰지 않을 때 이전/다음, T는 오늘, N은 새 할 일. `[data-jr-weekend]` "주말 숨기기/주말 보기"는 주와 월에 보이고 `calendarWeekends`를 바꾼 뒤 `days.show`와 `month.weekends()`.
- [ ] `src/ui/tones.ts`의 `loadTones`를 처음과 제품 변경 때 부르고 끝나면 목록, 월, 칸 아래 일을 다시 그린다.

### Task B: 할 일 목록
**Files:** `src/views/journalList.ts`, `todayTasks.ts`, `src/core/today.ts`, `styles/today.css`, `test/today.test.ts`, `test/journal-actions.test.ts`
**Interfaces:** Produces `mountJournalList(options): JournalList`(새 계약). Consumes `ring`, `issueTone`, `play`, `M`.

- [ ] 일·주·월에서 같은 목록: 지남(빨강 제목), 오늘(끝에 "새 할 일" 입력), 이번 주, 다음 주, 나중에. `todayGroups`를 이 다섯 묶음으로 바꾸고 `periodGroups`와 기간별 코드를 지운다. 경계 시험: 일요일, 월요일, 연말, 계획일과 납기가 다른 일, 둘 다 없는 일(나중에).
- [ ] 오늘 끝낸 일은 오늘 묶음 아래에 회색으로 남는다. 지남은 5개, 나머지 묶음은 지금 규칙대로 줄이고 "n개 더 보기".
- [ ] 줄: 36 높이, 14px, `ring`(18), 오른쪽 날짜 12.5(`5일 지남` 빨강, `내일까지`, `월요일`, `12/30`). hover에 지금 있는 하루 미루기(→)와 ⋯. 요청자·보류 같은 덧글은 제목 툴팁과 상세로 옮기지 말고 제목 뒤 회색 글로 두되 자리가 모자라면 먼저 줄어든다.
- [ ] 머리: "할 일" 20/700, 오른쪽 +, 담당 범위 메뉴(내 담당/전체 등 기존)는 머리의 조용한 단추로 유지. "내 셋업"과 정체 목록은 아래에 같은 줄 모양으로 유지.
- [ ] 완료·추가·미루기: 동그라미 `M.pop`, 체크 선 220ms, 줄들이 새 자리로 `M.move`(FLIP, `transform`만), 새 줄은 위에서 10px. 키보드 조작, 인라인 편집, 되돌리기, 0.9초 유지 규칙은 그대로.

### Task C: 월
**Files:** `src/views/month.ts`, `monthPanel.ts`, `src/core/journal/month.ts`, `styles/month.css`, `test/month.test.ts`
**Interfaces:** Produces `mountMonth(options): JournalMonth`(새 계약: `ribbons`, `weekends()`, `summary()`).

- [ ] 격자를 시안 `.month .mh .mc .mi2 .more` 모양으로: 가로줄만, 세로줄과 바탕 없음, 오늘은 파란 원, 지난 날은 옅은 숫자, 다른 달은 .8. 주 번호는 없애지 말고 월요일 칸 숫자의 title에 둔다.
- [ ] 칸 내용: 기록 첫 줄(회색) 하나, 그다음 할 일. 글머리와 깃발 대신 `ring`(11). 납기만 그날인 일은 제목 뒤에 작은 "마감"(회색, 지났으면 빨강 제목). 넘치면 "n개 더". 칸 높이로 개수를 정하는 지금 방식 유지. 완료는 회색, 동그라미 .55.
- [ ] `tools`에는 요일 가로·세로 바꾸기 아이콘 단추 하나(V, 마지막 선택 기억). 세로일 때 머리는 "12/21 – 12/27". 연필·+ 단추는 hover 때만, 숫자 오른쪽.
- [ ] 칸을 한 번 누르면 날짜 창, 두 번 누르거나 창의 펼치기 단추는 일 보기. 창(400 너비, 14 둥글기)은 열리자마자 편집기가 있고 아래에 그날 할 일(시안 `.dt`와 같은 줄, 인라인 추가 유지). 리본은 `ribbons` 자리에 놓는다. 누른 칸 쪽에서 `scale(.82)`로 커지고(`M.open`), 다른 날을 누르면 창이 그 자리로 미끄러지며(`M.move`) 내용이 바뀐다. 저장이 안 되면 옮기지 않는다. 닫기 `M.out`.
- [ ] 방향키, F2, N, V, T, PageUp/Down, 끌어 옮기기, 우클릭 메뉴 유지.

### Task D: 서식 도구와 글줄
**Files:** `src/editor/ribbon.ts`, `ribbonMarkup.ts`, `ribbonIcons.ts`, `LineEditor.ts`, `lineEditor/rows.ts`, `pageEditorMenu.ts`, `styles/journal-bar.css`, `styles/editor-extra.css`, `test/ribbon.test.ts`, `test/journal-promote.test.ts`
**Interfaces:** Produces `idleBar(): string`(시안의 네 단추, 되돌리기 `data-jr-undo`만 켜짐), `.jr-ribbon`. `JournalBar.compact`는 없어졌다.

- [ ] `.jr-ribbon` = [펼친 서식 줄 `.jr-fmt`][가][할 일로 만들기][표][되돌리기]. 32×30 단추, 아이콘 17. "가"를 누르면 같은 줄 왼쪽으로 굵게·기울임·밑줄·취소선·형광펜·글자색·내어쓰기·들여쓰기와 "모든 도구"(⋯, 지금의 `all` 메뉴)가 펼쳐진다. 상태는 `ctx.data.remember('journalFormat', …)`로 기억하고 모든 리본이 함께 바뀐다. 펼칠 때 `play` 8px, 180ms 대신 `M.fade`. 단추를 눌러도 글 선택이 풀리지 않는다. 노트의 리본은 그대로다.
- [ ] 표 안에 커서가 있으면 표 단추가 표 도구 메뉴를 연다(파랑). 자리가 바뀌지 않는다.
- [ ] 일지 글줄(`.mi-jr .le`)을 시안 `.ln .bu .tx .tg` 모양으로: 점 .34em, 2단계는 속 빈 점, 줄 간격 위아래 .24em, 형광펜 둥글기 3, 굵게 650. 연결된 일은 네모 대신 `ring`(상태와 제품 색), 완료 줄은 회색, 이슈 번호는 hover에만. 연결 안 된 표시 줄(☐★!☑)은 지금 뜻을 유지하고 모양만 맞춘다. 표는 가로줄만, 머리 회색. 글자 크기는 `.le`의 `font-size`(em)로만 정해 칸마다 달라질 수 있게 한다. 일지 밖 노트의 모양은 바꾸지 않는다.
- [ ] 연결된 일의 동그라미를 누르면 완료, 이슈가 밖에서 바뀌면 동그라미도 바뀐다.
- [ ] 우클릭: 맨 위 "할 일로 만들기"(Ctrl+Shift+Enter) 또는 "할 일 열기", 그 아래 "다음 날로 옮기기", "복제", 끝에 "줄 삭제"(빨강)를 더한다. 하위 줄은 함께 간다. 옮기기는 두 일지를 한 번에 저장하고(`ctx.data.commit`, `actions.ts`의 기존 방식) 연결된 일의 계획일도 하루 뒤로(납기는 그대로), 되돌리기 한 번으로 모두 돌아온다. 기존 항목은 모두 남는다. Ctrl+1의 표시 바꾸기와 "할 일로" 줄 단추도 유지한다.

### Task E: 찾기 창과 본문 찾기
**Files:** `src/views/palette.ts`, `src/editor/paletteSearch.ts`, `src/editor/findBar.ts`, `src/ui/motion.ts`, 새 `src/ui/flash.ts`, `styles/find.css`, 팔레트 CSS가 있는 파일, 관련 시험
- [ ] Ctrl+K, Ctrl+Space는 모든 화면에서 같은 창. 시안 `.pal .pq .pl .pr .hl` 모양(640, 위 17%, 반투명, 입력 21px, 줄 40). 위에서 14px·95% → 제자리 `M.open`, 닫기 `M.out` 97%. 결과가 바뀌면 높이가 `M.size`로 이어지고 선택 막대가 160ms로 미끄러진다. 방향키마다 목록을 다시 그리지 않는다. 첫 프레임부터 글자를 받는다. 0.7.8의 순서(노트 먼저), 본문 찾기, 더 보기, 최근, 명령, Step 연결은 그대로다. 노트 다음에 "기록"(일지 본문)을 더한다. 기록에서 Enter는 그날 일 보기로 가고, 이동이 멈춘 뒤 찾은 글자가 한 번 튄다(`flash`).
- [ ] Ctrl+F: 본문 오른쪽 위에서 막대(372×48, 반투명)가 -72px에서 미끄러져 내려온다. 본문은 밀리지 않는다. 바꾸기, 전체 노트 찾기, 옵션은 막대 아래로 펼쳐지는 판에 그대로 둔다. 찾은 글자는 CSS Highlight, 지금 것은 노란 조각이 132%에서 `M.pop`. Esc로 닫으면 커서가 원래 줄로.
- [ ] `openWithMotion/closeWithMotion`의 이름과 뜻은 유지하고 속을 `play/leave`와 `M.open/M.out`으로 바꾼다. 옛 keyframes 중 쓰지 않는 것을 지운다. `interaction.css`도 이 Task다.

### Task F: 왼쪽 메뉴와 화면 이동
**Files:** `src/views/navigator.ts`, `src/host.ts`, 새 `src/ui/pageMotion.ts`, 새 `styles/navigator.css`(다른 CSS에 흩어진 왼쪽 메뉴 규칙을 옮김), `styles/board-nav.css`, `theme/MI Aurora/theme.css`의 창 틀 부분, 관련 시험
- [ ] 시안 `.side .find .nv` 모양: 줄 32, 13~14px, 아이콘 16 파랑, 고른 줄은 `--mi-press`와 600, 묶음 제목 12 회색, 숫자는 오른쪽 회색(지남만 빨강). 항목과 순서: 찾기(Ctrl K), 일지, 할 일 / 이슈: 검색, 칸반, 구조, 평가 현황판 / 저장한 구조 / 제품 / 노트 / 맨 아래 설정. 기존 항목·단추·트리·가상 목록(`--mi-nav`는 px 글자 그대로)·끌기·우클릭을 모두 유지한다. 묶음 제목의 도구 단추는 hover나 초점 때만 보인다.
- [ ] 제품 줄은 파이 동그라미(시안 `.pie`, `data-tone`은 `productTone(정렬한 제품 id, id)`)와 퍼센트. 막대는 지운다.
- [ ] 일지, 할 일, 이슈, 칸반, 구조, 노트 사이를 `host.open`으로 옮길 때: 들어오는 화면은 메뉴 순서 방향으로 24px에서 제자리(`M.page`, 투명도 함께), 떠나는 화면은 `picture`로 `M.fade`. 떠나는 그림은 보이는 부분만, DOM 3000개가 넘으면 그림 없이 들어오는 움직임만. 같은 화면이면 움직이지 않는다. 입력은 바로 새 화면이 받는다.
- [ ] 4K 배율(`--mi-wide`)을 왼쪽 메뉴에도 적용한다. 가상 목록 줄 높이는 창 폭에 맞춰 px로 다시 계산한다.

## 합친 뒤 (조정자)
실제 Obsidian에서 시안과 나란히 비교(FHD, 4K 100%/150%, 1366, 라이트·다크), 프레임 시간, 연타 뒤 `.mi-ghost` 0개, 가짜 조합 입력, 기존 QA. 그다음 새 평가자의 재평가, 배포.
