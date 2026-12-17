# 작업 패키지 (Codex 지시 단위) — M0~M1

2026-12-15 · WP 하나 = Codex 세션 하나 = 커밋 하나(`[WP-xx] 설명`). 순서대로 진행하고, 의존이 끝난 WP만 시작한다.
모든 WP 공통 입력: `AGENTS.md`, `docs/spec.md`, `docs/architecture.md`, `docs/ux.md`, `design/mi-obsidian-mockup.html`, `<참고 저장소: MI_Planner>`(읽기 전용, 커밋 `f04aa8c`).

## 진행 순서

```
M0  WP-00 ─ WP-01 ─ WP-02 ─ WP-03 ─ WP-04 ─ WP-05
M1a                       └ WP-06 ─ WP-07 ─ WP-08 ─ WP-09 ─ WP-10 ─ WP-11
M1b                                         └ WP-12 ─ WP-13
M1c                         WP-02 ─ WP-14 ─ WP-15 ─ WP-16
M1d                                         WP-17 ─ WP-18 ─ WP-19
```

M1a·M1b·M1c는 WP-05 이후 병렬로 진행해도 된다(파일이 겹치지 않게 나눠 두었다). WP-13은 WP-12와 WP-14 뒤에 한다.

## 완료 정의 (모든 WP)

1. 인수 항목을 전부 자동 테스트로 확인했다(`npm test`, 해당 `qa/*.spec.ts`). 실행하지 못한 검증은 "미실행"으로 적는다.
2. UI가 있는 WP는 sample-vault로 실제 Obsidian을 띄워 1440×900 다크·라이트 스크린샷을 `qa/screens/WP-xx/`에 남기고, 시안의 같은 화면과 나란히 비교했다. 차이가 있으면 고쳤거나 이유를 적었다.
3. 새 런타임 의존성이 0이다. 외부 네트워크 요청이 0이다.
4. `docs/WORKLOG.md` 맨 위에 한 일·바뀐 파일·검증·남은 것을 적었다. 계약(파일 형식·키)이 바뀌었으면 `decisions.md`와 `architecture.md`도 고쳤다.

---

## M0 기반

### WP-00 저장소 뼈대 · 크기 S
- **목표**: 빌드·테스트·실행 루프를 만든다.
- **만들 것**: `plugin/`(manifest `id: mi-planner`, `isDesktopOnly: true`, `minAppVersion`은 쓰는 API 기준으로 정하고 이유를 기록), `package.json`(scripts: build, dev, test, qa), `tsconfig.json`, `esbuild.config.mjs`, `src/main.ts`(명령 `MI: 상태` → Notice로 버전 표시), `tools/gen-sample.mjs`(시안과 같은 합성 데이터로 `sample-vault/` 생성: 이슈 22, 일지 5일, 노트 4, 제품 3·Plan 4), `tools/launch-obsidian.mjs`(격리 프로필 + CDP 포트로 sample-vault 열기), `qa/smoke.spec.ts`.
- **실측 관문(O-22)**: `tools/gen-perf.mjs`로 1천행·9,549행 Plan을 만들고, 실제 Obsidian에서 파일 수정 → `metadataCache` `changed` 이벤트까지 걸린 시간을 30회 잰다. 결과와 선택(md 표 유지 또는 TSV 옆 파일)을 `decisions.md` O-22에 적는다.
- **인수**: `npm run build` 성공 · `npm test` 통과(빈 테스트 1개 이상) · `qa/smoke.spec.ts`가 Obsidian을 띄워 플러그인 로드와 `MI: 상태` 실행을 확인 · 외부 요청 0(네트워크 로그).

### WP-01 MI Graphite 테마와 토큰 · 크기 S
- **목표**: Obsidian 전체 룩을 시안에 맞춘다.
- **만들 것**: `theme/MI Graphite/{theme.css,manifest.json}`(architecture 10장 변수표, 다크·라이트, 밀도 클래스, `[data-task="*"]` ★·`[data-task="!"]` !), `plugin/styles/tokens.css`(`--mi-*` 파생), `ui/icons.ts`(lucide 이름 매핑: 수준·방식·화면).
- **인수**: 테마를 켠 sample-vault의 파일 탐색기·탭·일반 노트 스크린샷이 시안 셸(사이드바·탭 줄 색·높이)과 일치 · 다른 테마(기본 테마)에서도 MI 토큰이 깨지지 않음(대비 4.5:1 자동 검사).

### WP-02 코어 모델 · 크기 M
- **만들 것**: `core/ids.ts`(T/N 순번, P/PL/S Crockford 6자, 충돌 검사), `core/dates.ts`(Asia/Seoul, D-day, 주차), `core/hash.ts`(sha256·짧은 해시), `core/model.ts`(이슈·노트·Plan·Step 타입과 frontmatter ↔ 레코드 변환, enum 키↔표시 이름), `core/plan/table.ts`(Plan 표 파싱·직렬화, 모르는 열 보존, `\|`·`<br>` 이스케이프), `core/plan/risk.ts`(셋업률·주의·위험).
- **참고**: architecture 3.2~3.6, decisions O-10~O-14.
- **인수(단위)**: 표 왕복 동일 · 모르는 열 보존 · `|` 포함 셀 · 9,549행 파싱 < 150ms · ID 형식과 충돌 회피 · 위험 판정 표(D-3, 지남, 안정).

### WP-03 Markdown 문법 이식 · 크기 L
- **만들 것**: `core/markdown/{blocks,inline,lines,serialize,columns,excelBlock,sanitize}.ts`.
- **참고**: MI_Planner `web/js/mdblocks.js`, `mdconv.js`, `memocore.js`, `lineeditor-core.js`, `note-column-layout.js`, `excel-table-block.js`, `web/test/` 해당 테스트. architecture 4장.
- **바꿀 점**: 기본 형광펜은 `==`로 쓰기, 이미지는 `![[…|w]]`로 쓰기(옛 문법도 읽기), 연결 줄 `[[T-…]]` 인식.
- **인수(단위)**: MI_Planner 기존 테스트 전부 통과(경로만 바꿔서) · 손대지 않은 블록 바이트 동일(합성 문서 20종) · 표시 4종·깊이·번호 왕복 · 허용 밖 HTML 제거 · Excel 블록·두 단 구분선 바이트 보존.

### WP-04 Index · 크기 M
- **만들 것**: `data/index.ts`, `data/backlinks.ts`, `.mi/cache/index.json` 스냅샷, `tools/gen-perf.mjs`(5천 노트·1천 이슈·9,549 Step).
- **참고**: architecture 5장.
- **인수**: 단위(가짜 metadataCache 이벤트로 생성·변경·삭제·이름 바꾸기 반영) · 통합: perf 볼트 콜드 스타트에서 사이드바 데이터 준비 ≤1s, `search('bsp')` ≤10ms.

### WP-05 Store와 셸 · 크기 L
- **만들 것**: `data/store.ts`(파일별 큐·디바운스·`vault.process`·`processFrontMatter`·보관 복사·자기 이벤트 무시), `data/conflict.ts`, 되돌리기 기록, `util/around.ts`, `views/navigator.ts`(찾기 버튼, 화면 목록·개수, 제품 트리, 노트 트리 끌어서 정렬·순환 거부·`tree.json`/`mi_order`), `views/inspector.ts` 껍데기, 상태 표시줄, MI 파일 → MI 뷰 전환 패치(실패 시 "MI로 열기" 띠).
- **인수**: 단위(충돌 판정, 되돌리기 왕복, mi_order 재번호) · 통합: 일반 편집기로 MI 파일을 바깥에서 고쳤을 때 저장 안 한 변경이 없으면 다시 불러오고 있으면 띠가 뜸 · 트리 끌기 3종(위·아래·안) · 스크린샷: 사이드바가 시안과 일치.

---

## M1a 일지

### WP-06 줄 편집기 이식 · 크기 L
- **만들 것**: `editor/{LineEditor,keys,selection,fold}.ts`, `styles/editor.css`, `views/day.ts`(날짜 일지 = 편집기 하나).
- **참고**: MI_Planner `lineeditor.js`, `lineeditor-selection.js`, `foldstore.js`, `css/lineeditor.css`, DESIGN.md "공통 줄 편집기". ux.md 4장 편집기 키 표.
- **인수**: ux.md 4장 편집기 키 표의 모든 행을 CDP 키 입력으로 실행해 파일 결과를 검사(30개 이상의 시나리오) · IME 조합 중 Enter 무시(합성 `compositionstart` 이벤트) · 1,000줄 일지 입력 지연 ≤16ms · 접힘이 `.mi/state.json`에 저장되고 파일 바이트는 그대로 · 원문 전환.

### WP-07 서식·붙여넣기·이미지·읽기 전용 블록 · 크기 M
- **만들 것**: `editor/{format,paste,images,links,readonlyBlocks}.ts`, 서식 띠, 링크 팝오버, `[[` 자동완성, `registerMarkdownCodeBlockProcessor('mi-excel-table')`.
- **참고**: `lineeditor-format.js`, `note-format*.js`, `note-paste.js`, `paste-html.js`, `wikilinks.js`, `excel-table-block.js`(읽기만).
- **인수**: 서식 8종 왕복 · 선택 없으면 줄 전체 적용 · 여러 줄 HTML 붙여넣기 → 목록·들여쓰기 복원·이슈 번호 복제 안 함 · 이미지 붙여넣기 → `MI/첨부/`에 1개만 생성, 크기 프리셋 저장 · Excel 표·두 단 읽기 전용 렌더, 저장 후 바이트 동일 · Ctrl+클릭으로 링크 열기.

### WP-08 할일 올리기와 이슈↔줄 동기화 · 크기 M
- **만들 것**: `core/journal/{link,promote,sync}.ts`, Store 쪽 동기화 실행기.
- **참고**: architecture 3.4 표 두 개, MI_Planner SPEC 318·322행.
- **인수(단위+통합)**: Ctrl+Shift+Enter 토큰 분리(`@`·`~오늘/내일/모레/M/D`·`!`·`제품:`·`에픽:`) · 같은 줄 두 번째는 아무것도 안 생김 · 들여쓴 할일은 부모 연결 · 상태·표시·제목·계획일 변경 표의 모든 행 · 계획일을 바꾸면 하위 줄 포함 이동 · 납기는 일지 불변 · 이슈 휴지통 → 줄의 링크만 제거.

### WP-09 오늘 · 크기 M
- **만들 것**: `views/today.ts`, `styles/today.css`, 공통 이슈 행 컴포넌트(`ui/issueRow.ts`), 빠른 추가.
- **인수**: 시안 오늘 화면과 스크린샷 대조(다크·라이트·밀도 3단) · 세 탭 개수와 정렬 · 한 번 클릭 제목 수정·더블클릭 상세 · 체크 → 일지 줄·구조 상태 동기화 · 빠른 추가 → 이슈 + 오늘 일지 줄 · 내 담당 Step 정렬·클릭 이동.

### WP-10 주간·월간 · 크기 M
- **만들 것**: `views/week.ts`, `views/month.ts`.
- **인수**: 7일 편집기 동시 편집·저장 · 주말 토글 · 계획/납기/날짜 없음 · 끌어서 계획일 변경(줄 이동, 납기 불변, 되돌리기 1회로 원복) · 월간 격자(열=주차·행=요일) · 칸 클릭 이동 · 스크린샷 대조.

### WP-11 할일 목록 · 크기 S
- **만들 것**: `views/tasks.ts`.
- **인수**: 필터 6종 개수 · 찾기 · J/K/X/Enter · 호버 메모 미리보기 · 200행 넘으면 가상 스크롤.

---

## M1b 구조

### WP-12 구조 3보기 · 크기 L
- **만들 것**: `core/structure/{levels,tree,move,classify,undo}.ts`, `views/structure.ts`, `styles/structure.css`, 계층 편집 창, `ui/vscroll.ts`.
- **참고**: MI_Planner `structmodel.js`, `structmove.js`, `structselect.js`, `structundo.js`, `structdelete.js`, `structissue.js`, `structure.js`, `levels.js`, `leveldialog.js`, DESIGN.md "계층 편집"·"구조".
- **인수**: ux.md 4장 구조 키 표 전부 · 끌기 3구역·순환 거부 · 분류 기준에서 묶음 머리로 끌면 필드 변경 · 자유 배치는 `boards/*.json`만 변경 · 복사(새 번호, 원본 불변) · 휴지통·되돌리기 · 하위 이슈만 필터와 해제 시 접힘 복원 · ⤴ 역순 표시 · 1,000행 첫 렌더 ≤150ms · 920/700px 열 숨김 · 스크린샷 대조.

### WP-13 상세 패널 · 크기 M
- **만들 것**: `views/inspector.ts` 이슈 모드·Step 모드·돌아가기, 사용자 정의 필드 칩, 노트 만들기(위치 규칙 미리보기 → 생성 → `mi_issue` 연결).
- **참고**: MI_Planner `inspector.js`, `inspector-fields.js`, `chips.js`, `pagedialog.js`. ux.md 3.8.
- **인수**: 칩 변경 즉시 저장·되돌리기 · 제목 입력이 일지 줄·구조·목록에 반영 · ↑↓ 이동 시 120ms 뒤 갱신 · Step 모드의 연결 이슈·노트·일지 언급 개수가 데이터와 일치 · 스크린샷 대조.

---

## M1c 제품

### WP-14 Plan 그리드와 Step 카드 · 크기 L
- **만들 것**: `views/plan.ts`(`TextFileView`), `styles/grid.css`, 셋업 요약, 필터·찾기, 셀 편집, 묶음 접기, 남의 팩 읽기 전용, 사이드바 제품 트리 연결, 오늘의 "내 담당 Step" 데이터 공급.
- **참고**: ux.md 3.7·4장 그리드 키 표, architecture 3.6.
- **인수**: 그리드 키 표 전부 · 메모리 모델 + 500ms 묶음 쓰기(O-21): `1`을 10행 연속으로 눌러도 파일 쓰기는 1회 · 셀 변경이 Plan 파일 한 번 쓰기 · 되돌리기 · 읽기 전용 팩에서 편집 시도 → 토스트, 파일 불변 · 9,549행 합성 Plan 60fps 스크롤(가상 스크롤 프로파일) · 2×100 전환 ≤100ms · 스크린샷 대조.

### WP-15 엑셀 가져오기 · 크기 L
- **만들 것**: `import/{zip,xlsx,clipboard,headers,mapping,importModal}.ts`, 합성 테스트 파일 생성기 `tools/make-sample-xlsx.mjs`.
- **참고**: architecture 9장, MI_Planner `app/plan_import.py`(별칭·규칙), `web/js/plans.js`, `paste-excel.js`.
- **인수(단위)**: 합성 xlsx 5종(숨김 시트·숨김 행·sharedStrings·inlineStr·날짜 일련번호)과 Excel HTML 붙여넣기 2종 파싱 · 머리글 자동 탐지 · 위 줄 이어받기 · 재가져오기 결과 분류(새로·바뀜·같음·파일에 없음·확인 필요) · 셋업·담당은 열 지정 없으면 불변 · 반영 전 파일 쓰기 0 · 반영 1회 = 되돌리기 1회 · 모달 스크린샷 대조.

### WP-16 제품 팩 · 크기 M
- **만들 것**: `pack/{pack,packModal}.ts`, zip 쓰기(STORE + CRC32 또는 `CompressionStream`).
- **참고**: architecture 3.8.
- **인수**: 내보내기 → 가져오기 왕복으로 파일 바이트 동일 · 담당자가 아니면 내보내기 불가 · 위험 경로(`..`, 절대경로, `.obsidian`) 거부 · sha256 불일치 거부 · "내 쪽이 바뀜" 경고 · 덮어쓰기 전 보관 · 남의 팩 Plan은 읽기 전용, 내 이슈의 `step` 연결은 가능.

---

## M1d 마감

### WP-17 찾기 팔레트와 명령 · 크기 S
- **만들 것**: `views/palette.ts`, 모든 동작의 `addCommand` 등록(ux.md 4장), 단축키 충돌 검사기.
- **인수**: 1.6만 항목 검색 ≤100ms · 묶음·키보드 이동 · Step 연결 모드 · Obsidian 명령 팔레트에 `MI: …`가 모두 있음 · 충돌 검사기가 Obsidian 기본 단축키와 겹치는 항목을 보고.

### WP-18 설치 zip과 첫 실행 · 크기 M
- **만들 것**: `tools/build-release.mjs`(→ `release/MI-Planner-<ver>.zip`: 사전 구성 `MI-Vault/`, `Start.cmd`, `Update.cmd`, `README.html`), `setup/wizard.ts`, 설정 탭.
- **사전 조사(먼저)**: 볼트 열기 방법을 실제 PC에서 확인한다. ① `obsidian://open?path=<볼트 경로>`가 등록 안 된 폴더도 여는지 ② 안 되면 Obsidian이 꺼진 상태에서 `%APPDATA%\obsidian\obsidian.json`에 볼트를 추가하는 방식. 결과를 decisions에 기록한다.
- **인수**: 깨끗한 Windows 사용자 계정에서 zip 풀기 → Start → 신뢰 → 마법사 → 오늘까지 클릭 ≤3(녹화) · `Update.cmd`가 플러그인만 바꾸고 `_rollback/`에 이전 판 보관 · 볼트 파일 불변 · 외부 요청 0.

### WP-19 성능·Visual QA·README · 크기 M
- **만들 것**: `qa/perf.spec.ts`(spec 8장 표 전부, 30회 p95), `qa/visual.spec.ts`(화면 × 테마 × 밀도 × 폭 1440/1280/1024 캡처, 시안과 나란히 이미지 생성), README 맨 위에 실제 실행 스크린샷(합성 데이터)과 번호별 사용법.
- **검토**: `<참고 저장소: MI-Studio>`의 `검증/RESULT.md`가 가리키는 CDP 인수 스크립트(`verification/mi-obsidian/studio-*.py`, 저장소 위치는 먼저 확인)에서 쓸 만한 부분이 있는지 보고, 재사용 여부만 기록한다(O-15).
- **인수**: 성능표 전 항목 통과 또는 미달 항목과 원인 · 시각 차이 목록이 0이거나 승인된 차이만 남음 · README 스크린샷이 시안이 아닌 실제 실행 화면.

---

## Codex 지시문 틀

```
작업: WP-xx <제목>
저장소: 이 저장소 (먼저 AGENTS.md를 읽는다)
읽을 것: docs/work-packages.md의 WP-xx 절, 그 절이 가리키는 docs/* 절, design/mi-obsidian-mockup.html의 해당 화면
참고(읽기 전용): <참고 저장소: MI_Planner> @ f04aa8c 의 <파일 목록>
범위: WP-xx "만들 것"만. 범위 밖 문제는 docs/CURRENT.md에 적고 넘어간다.
완료 조건: WP-xx "인수" 전부 + 완료 정의 1~4.
보고: 바뀐 파일, 테스트 결과(실행/미실행 구분), 스크린샷 경로, 시안과 다른 점과 이유, 남은 위험.
금지: 새 런타임 의존성, 외부 네트워크, 실제 회사 데이터, MI_Planner 저장소 수정, 범위 밖 리팩터링.
```

## 크기 합계

S 5개 · M 9개 · L 6개. M0 → M1a → M1b·M1c(병렬) → M1d 순으로 진행한다. 각 단계가 끝날 때 사용자가 실제 화면을 확인한다.

## M2 1차 · NEXT-0.1.2-M2

공통 완료 정의 및 원본 기능 대조표 전 행 구현+시험 적용. Store 쓰기, 취소·재실행, 3밀도·양 테마와 실화면을 검증한다.

- WP-20 Excel 편집과 차트 · 1000×20 편집 p95 50ms 이내
- WP-21 두 단 편집과 줄 이동 · 기존 줄 편집 유지
- WP-22 HTML 보기와 원본 수정 · 격리 및 선택 이관
- WP-23 평가 현황판과 오늘 · 50×200 첫 표시 300ms, 100칸 변경 200ms 이내

## WP-38 · 이슈 검색·칸반·바로 입력

[통합 계획](superpowers/plans/2026-12-17-jira-issues-kanban.md) · [O-39·40](decisions.md) · [UX §3.15](ux.md) · [저장 §3.3·3.7](architecture.md)

같은 원본의 검색·정렬·일괄 변경과 칸반 이동, 기존 목록·구조·상세의 바로 입력을 통합한다. 격리 실앱에서 `issues`, `kanban`, `issue-inline`, `issue-navigation`과 기존 저장·일지·접근성·시각 회귀를 확인한다. `qa/wp38-perf.spec.ts`로 합성 이슈 1만 건의 동작별 시간을 측정한다.
