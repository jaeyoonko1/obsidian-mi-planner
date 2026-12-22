# "오늘" 화면 재설계와 필수 수정 4건 Implementation Plan

> **For agentic workers:** 구현은 Codex가 한다. A(WP-51)와 B(WP-52)는 서로 다른 워크트리에서 동시에 진행하고 Claude가 합친다.

**Goal:** 승인된 시안대로 "오늘" 화면을 바꾸고, 0.6.9 평가에서 나온 필수 문제 4건을 고쳐 함께 배포한다.

**Architecture:** 할 일을 나누고 정렬하는 규칙은 `core/today.ts` 순수 함수로 두고, `views/today.ts`는 행을 키로 비교해 바뀐 것만 갱신한다. 일지는 지금의 LineEditor를 그대로 쓰고 겉모습(제목 줄, "가" 버튼, "…" 메뉴)만 바꾼다. 파일 형식은 바꾸지 않는다.

**Spec:** `docs/superpowers/mockups/today.html` (시각·동작 명세. 검은 "시안" 띠와 가짜 Obsidian 틀은 제외)

## Global Constraints
- 새 패키지 0, 네트워크 0, 파일 형식 변경 0. `src/core/**`는 obsidian import 금지.
- 색·치수는 `--mi-*` 토큰만. 기본 테마·MI Aurora·MI Graphite, 라이트·다크 모두에서 읽혀야 한다(글자 4.5:1, 조작 요소 경계와 포커스 3:1).
- 호버는 조용한 둥근 채움만. 글로우·확대·이동·테두리 변화 없음.
- 문구는 짧은 한국어 평서문. IME 조합 중에는 단축키 무시.
- 실제 데이터 금지, 합성 데이터만.

## 사용자가 승인한 달라지는 점
1. 할 일은 왼쪽, 일지는 오른쪽.
2. 서식 도구는 "가" 버튼 안. "서식 도구 항상 보기"로 늘 켤 수 있다.
3. 상태·담당자·우선순위는 행이 아니라 우클릭 메뉴나 상세 창에서 바꾼다.
그 밖의 기존 기능은 하나도 줄이지 않는다.

## Task A1: 분류 규칙 `plugin/src/core/today.ts`
`export type TodayBucket = 'late'|'today'|'soon'|'later'`
`export function todayBucket(issue: Pick<Issue,'due'|'planned'|'mark'>, today: string): TodayBucket`
`export function todayGroups(issues: Issue[], today: string, me: string, scope: {all: boolean; marked: boolean}): Record<TodayBucket, Issue[]>`
- `planned`가 오늘보다 뒤면 그 날짜로, 아니면 `due`로 나눈다. 할 날을 내일로 미룬 일은 납기가 지났어도 'soon'에 간다(납기 지남 표시는 남는다).
- due < 오늘 = late. planned ≤ 오늘(지난 계획 포함) 또는 due = 오늘 = today. 앞으로 3일 이내 = soon. 그 뒤와 날짜 없는 일 = later.
- level이 'issue'이고 status가 done이 아닌 것만. all=false면 담당자가 나이거나 비어 있는 것. me가 비면 모두. marked면 mark가 있는 것만.
- 시험: 경계(오늘-1, 오늘, +3, +4), 날짜 없음, 연말 넘김, 미룬 지난 납기, 담당자 빈 값, me 빈 값.

## Task A2: 목록 (`views/today.ts`, 새 `styles/today.css`)
지남, 오늘(끝에 "새 할 일" 입력 줄), 3일 안에, "이후 N개 보기", 밀린 평가, 내 셋업 순서. 행 = 완료 동그라미, 제목, 중요/긴급 표시, 보조 글자, 오른쪽 날짜 하나.

## Task A3: 일지 겉모습
날짜 제목, "가", "…" 메뉴(서식 도구 항상 보기, 원본 보기, 단축키).

## Task A4: 실제 앱 시험 `qa/today.spec.ts`와 기존 시험 갱신

## Task B: 필수 수정 4건 (WP-52)
B1 마우스 완료·주간 드래그 직후 Ctrl+Z와 Ctrl+K. B2 첫 실행 예시 데이터는 고를 때만. B3 기본·Graphite 테마의 찾기 창 넘침과 상태 표시줄 가림. B4 노트가 많을 때 첫 색인 중 설정 창을 닫아도 끝까지 진행.

## Review Focus
- 제목을 고치는 중 다른 파일 변경으로 목록이 다시 그려질 때: 입력과 한글 조합이 유지된다.
- 완료 직후 행이 사라질 때: 포커스가 다음 행에 남고 Ctrl+Z가 바로 듣는다.
- 할 일이 수백 개일 때: 화면 전환과 입력이 느려지지 않는다.
- 좁은 창(390px)과 분할 탭: 창 폭이 아니라 탭 폭으로 배치가 바뀐다.
- 일지 저장 실패나 충돌이 났을 때: 할 일 추가가 일지를 덮어쓰지 않는다.
