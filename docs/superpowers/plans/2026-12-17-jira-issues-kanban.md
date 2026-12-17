# WP-38 이슈 검색·칸반·바로 입력 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 오늘·할일·구조와 같은 이슈를 한 곳에서 검색하고, 같은 조건으로 칸반에서 옮기며, 이슈가 보이는 목록·표·열 안에서 바로 만들고 수정한다.

**Architecture:** 이슈 Markdown 한 개를 정본으로 유지한다. 순수 쿼리 엔진과 공용 필터 바를 두 화면이 공유하고, 저장 필터 및 칸반 설정·순서는 볼트의 별도 JSON에 둔다. 편집은 기존 Context와 Store를 거쳐 일지·별칭·실행 취소까지 한 작업으로 처리한다.

**Tech Stack:** TypeScript strict, 순수 DOM, esbuild, Obsidian Desktop, `node:test`, 기존 Playwright 격리 하네스. 기준 0.5.5 `ba175d0`.

**Spec:** 2026-12-17 오너 요청과 이 문서의 ‘인수 범위’가 WP-38 신규 명세다. 기존 계약은 [O-10~20·30~33·35·37~38](../../decisions.md), [UX §3.2·3.6·3.8·3.10·4·6](../../ux.md), [저장 §3~6](../../architecture.md), [인수 S4·S5 및 §12](../../spec.md), [WP-11~13·17](../../work-packages.md), [CR-027](../../change-requests/CR-027-structure-boards.md), [기존 시안](../../../design/mi-obsidian-mockup.html)과 [복수 구조 시안](../../../design/aurora/structure-boards.html)을 따른다. [출시 차이 목록](2026-12-17-jira-gap-list.md)은 별도 우선순위다.

## Global Constraints

- 루트 `PLAN.md`는 WP-24의 과거 검토·결과다. O-30과 현재 코드의 복수 보드를 유지한다. `docs/work-packages.md`에는 WP-38 절이 없다. 2026-12-17 오너가 구현과 배포를 요청했다(검색·칸반·바로 입력).
- 오너가 구현을 바로 요청했으므로 별도 시안 승인 없이 구현하고, 완성 화면 스크린샷으로 확인받는다(O-20 예외, 2026-12-17). 기존 화면은 같은 합성 데이터로 대조한다. UX를 없애거나 숨기지 않는다. 문서 충돌은 구현 착수 시 CURRENT에 기록하고 확인한다.
- 경로 기준은 저장소 루트다. 아래 Create는 후속 구현에서 만들 경로다. `plugin/src/core/**`는 DOM·Obsidian·I/O·전역 시계에 의존하지 않는다. 문자열 템플릿, 이스케이프, 이벤트 위임과 해제, 실제 button/input, 아이콘 aria-label, 키보드 포커스를 쓴다.
- 뷰는 `plugin/src/data/index.ts`가 제공하는 `ctx.data`와 Context 명령만 쓴다. 쓰기는 `plugin/src/data/store.ts` 한 경로다. 직접 Vault·adapter·파일·localStorage 접근 금지. 충돌 시 원문과 초안을 보존한다. 덮어쓰기 전 `MI/보관/<날짜>/`에 보관하며 삭제는 휴지통으로만 한다.
- 새 필드·파일·상태 키는 구현 전에 `docs/decisions.md`와 형식 문서에 기록하고 이관 시험을 붙인다. SQL DB·외부 API·인증·환경 변수·배포 설정·CI 변경은 없다. 내부 TypeScript 계약과 볼트 형식, 사용 설명은 바뀐다. 의존성 추가·네트워크·실데이터 사용 금지. O-37 범위를 넓히지 않는다.
- 한국어 UI, 영어 식별자·주석, 이유와 다음 행동이 담긴 오류. `--mi-*` 토큰만 사용한다. O-38 밀도와 줄 간격을 독립 적용하고 가상 행은 실제 토큰 높이를 읽는다. hover는 배경색만 바꾸며 링크만 pointer, 보조 버튼은 기존 opacity 규칙 유지. `plugin/src/ui/motion.ts`로 열기 140ms·닫기 100ms, 감소 설정·즉시 키 처리·재열기·포커스 복원 유지.
- `isComposing || keyCode === 229`와 조합 상태에서는 단축키·저장·이동을 실행하지 않는다. 후보 갱신은 허용하되 입력 노드와 선택 범위를 교체하지 않는다. 조합 종료 Enter와 blur가 한 작업을 두 번 저장하지 않아야 한다.
- 구현 검증은 격리 합성 볼트와 시험 중 루프백 CDP만 사용한다. 기능 시험과 1440×900 다크·라이트 Visual QA를 분리한다. 기존 기준·실패를 완화하지 않는다.

## Review Focus

1. 한글 조합 중 필터가 바뀌거나 외부 저장이 도착해도 입력과 커서는 남고 확정은 한 번이다(T6).
2. 같은 일지에 연결된 두 이슈를 일괄 변경하다 원문 하나가 바뀌면 다른 행까지 부분 저장되지 않는다(T3·T5).
3. 고급 OR·NOT 조건을 기본 모드로 바꾸거나 보드로 보내도 범위가 넓어지지 않는다(T2·T4).
4. 필터로 감춘 카드, 합친 상태 열, 다른 창의 순서 변경이 동시에 있어도 카드가 사라지거나 구조 순서가 변하지 않는다(T7·T8).
5. 오래된 볼트의 무담당·빈 날짜·끊긴 Step·순환 상위 링크와 서울 자정에서 누락·오분류가 없다(T1·T2).

---

## 인수 범위와 현재 동작

| 영역 | 0.5.5 근거와 설계 차이 |
|---|---|
| 이슈 | `plugin/src/core/model.ts`, `plugin/src/actions.ts`의 `prepareIssue`, `issueWrite`와 architecture §3.3. 기본 경로 `MI/이슈/T-0001.md`, 판별은 `mi_type: issue`와 `mi_id`. 본문은 메모다. 제목을 바꾸면 `aliases[0]`도 바꾸며 파일명과 나머지 별칭은 유지한다. `level`, `parent: "[[T-…]]"`, `mi_order`에서 자식·경로·형제 순서를 계산한다. 별도 children 배열은 없다. |
| 속성·연결 | `todo/doing/hold/done` = 할일/진행/보류/완료, `high/normal/low`, 단일 `mark` = 빈 값/star/urgent, `requester`, `planned`(계획일), `due`(납기), `step`, `f_*`. 일지 끝 `[[T-…]]`, 노트 `mi_issue`, Step ID → Plan → 제품이다. `planned`는 Plan ID가 아니다. Step.owner·요청자는 이슈 담당자가 아니다. `plugin/src/views/inspector.ts`는 하위·속성·메모·노트·일지와 Step 연결을 이미 편집한다. |
| 읽기·쓰기 | `plugin/src/data/index.ts` → `data/workspace.ts`의 upsert → `plugin/src/contract.ts`의 Issue. 원본의 created/updated는 현재 공개 Issue에 없고 fields에는 색인 시 `f_*`만 남는다. `actions.ts`의 writePatch는 제목·상태·표시·계획 변경을 일지에 반영한다. Store.commitQueued는 같은 경로 중복을 거부하고 expected 비교·보관·복구·undo를 담당한다. |
| 할일·빠른 찾기 | `plugin/src/views/tasks.ts`는 issue 수준만, 열림/오늘/7일 내 납기/지남/★ !/완료, 제목·번호·요청자·Step, 납기순, 200행 초과 가상화다. N은 오늘 quick-add로 간다. `today.ts`의 공용 행은 제목 클릭 편집·완료 토글·더블클릭 상세를 지원한다. `views/palette.ts`의 Ctrl+K/Ctrl+Space는 NFC·소문자·공백 낱말 AND, 정확 키 우선, 명령/이슈/Step/노트 최초 8/6/6/4건과 그룹별 더 보기, 빈 입력은 명령·최근이다. 이슈는 번호·제목·요청자 검색 후 상세 선택이다. 조건식·저장 필터·결과 표는 없다. |
| 구조의 중첩감 | `plugin/src/views/navigator.ts`의 구조 바로 아래에 전체 이슈·개인/부서·추가·보드가 있고, `views/structure/render.ts` 상단에서 범위·생성·불러오기·검색·미완료·열/정렬을 다시 다룬다. 그 안에 계층/분류/자유 배치가 있다. `views/structure.ts`, `views/structureBoards.ts`, `core/structure/{boards,tree,move,definitions}.ts`에서 default는 전체, 이름 있는 보드는 scope·issueIds·placements를 가진다. `state.json`의 structureBoards는 보드별 접힘·선택·스크롤·검색·열·정렬을 기억한다. 분류 그룹 이동은 필드를, 자유 배치는 배치만 바꾼다. 명명 보드의 배치는 원본과 독립이다. 부서는 로컬 구분이다. |

**화면 구성 제안** — 왼쪽 ‘찾기 → 오늘 → 할일 → 주간 일지 → 월간 일지’ 다음에 ‘이슈’ 구역을 둔다. 그 안에 **이슈 검색 / 칸반 / 구조**를 동급으로 놓는다. 기존 구조 바로 아래에 끼워 넣던 `.mi-board-nav` 전체(전체 이슈·개인/부서·추가·보드별 건수·로컬 안내·오류)를 동급 세 항목 바로 다음의 항상 보이는 **저장한 구조** 구역으로 옮긴다. ‘구조’는 마지막 구조를 복원하고 ‘전체 이슈’는 `board:default`를 연다. 이름 있는 구조는 `board:<id>`, 추가는 `board-new:<scope>`를 유지한다. 구조 내부의 전체/범위/추가/이름 변경/불러오기와 세 보기·편집·복사·이동·삭제·취소를 그대로 둔다. 평가 현황판·제품/Step·노트/일지 트리·설정·카운트·기존 명령은 순서와 동작을 유지한다. 검색·칸반 진입 시 마지막 구조를 변경하거나 그 멤버로 제한하지 않는다.

**신규 화면** — 검색은 ‘이슈 검색 · n건 | 칸반에서 보기’ 아래에 기본/고급·필터 저장·불러오기·초기화, 조건 칩, 정렬 표, 선택 시 일괄 변경 막대와 하단 추가 행을 둔다. 칸반은 ‘칸반 | 검색에서 보기 | 열 설정’, 같은 필터 바, 빠른 조건·스윔레인, 열별 건수·WIP·카드·추가 행 순이다. 상세는 기존 오른쪽 패널이다. 빈 볼트에서는 첫 이슈 입력, 결과가 없으면 조건 해제와 추가, 읽기 실패면 재시도와 마지막 정상 결과를 제공한다.

**범위 해석** — 이슈를 나열하는 모든 편집 화면이 대상이다. 노트·일지 본문, 외부 팩의 Step 표, 평가 데이터, 명령 팔레트 후보 자체를 이슈 표로 바꾸지 않는다. 이슈 본문 전문 검색, 서버 JQL 호환, 계정·권한, Jira 연동, 사용자 정의 워크플로, 다중 칸반 관리는 후속이다.

## 병렬 작업과 고정 계약

동일 기준의 별도 작업 트리 네 개를 쓴다. W1은 T1~3(데이터와 쿼리), W2는 T4~5(필터 UI와 검색), W3는 T7~8(칸반), W4는 T6·T9(바로 입력과 셸)를 소유한다. 세 명이면 W2가 T6을 맡고 W4의 T9는 통합 담당이 맡는다. 공통 `contract.ts`는 W1만 편집하며 Kind 두 값도 함께 선언한다. `host.ts`는 W4만 편집한다. W1의 Kind 확장으로 인한 Record<Kind, …> 연결은 T9에서 닫는다. W2·W3는 아래 선언으로 임시 로컬 대역을 쓸 수 있다. 대역은 전달·커밋하지 않는다. 단독 작업 중에는 순수 시험부터 진행하고 실제 뷰 QA는 W1 계약 → W4 공용 입력 → W2 필터 → 양쪽 뷰와 셸을 합친 빌드에서 실행한다. 통합 담당만 T10의 공용 문서·회귀 파일을 쓴다. 각 Commit 줄은 작업별 인계 제목이다. 최종 이력은 WP당 한 커밋이다.

### W1 공개 인터페이스

`plugin/src/core/query/index.ts`가 다음을 내보낸다. `Issue`는 `plugin/src/contract.ts`에서 type import한다. 기존 호출부 호환을 위해 Issue에 `assignee?: string; labels?: string[]; created?: string; updated?: string`을 추가한다. 색인에서는 기본값을 채운다.

```ts
export type Status = Issue['status']
export type Priority = Issue['priority']
export type Mark = Issue['mark']
export type DateField = 'due' | 'created' | 'updated'
export type Facet = 'project' | 'product' | 'status' | 'assignee' | 'requester' | 'priority' | 'labels' | 'mark'
export type Field = Facet | DateField | 'key' | 'title' | 'text'
export type Sort = { field: Exclude<Field, 'text' | 'labels'>; dir: 'asc' | 'desc' }
export type Range = { from?: string; to?: string }
export type Basic = Partial<Record<Facet, readonly string[]>> &
  Partial<Record<DateField, Range>> & { text?: string }
export type Value = { literal: string } | { fn: 'currentUser' | 'now' | 'startOfWeek' }
export type Expr =
  | { kind: 'and' | 'or'; left: Expr; right: Expr }
  | { kind: 'not'; child: Expr }
  | { kind: 'test'; field: Field; op: '=' | '!=' | 'IN' | '~' | '<' | '>' | '<=' | '>='; values: readonly Value[] }
export type Query = { where: Expr | null; order: readonly Sort[] }
export type Problem = { offset: number; length: number; message: string }
export type Result<T> = { ok: true; value: T } | { ok: false; error: Problem }
export type Env = { me: string; nowMs: number }
export type StepRef = { productId: string; productName: string; planId: string; planName: string; stepName: string }
export type Row = { issue: Issue; projectId: string; projectName: string; ref?: StepRef }
export type SavedFilter = { id: string; name: string; query: string }
export type FilterFile = { v: 1; filters: readonly SavedFilter[] }
export type Snapshot<T> = { value: T; raw: string | null }
export declare function makeRows(issues: readonly Issue[], steps: ReadonlyMap<string, StepRef>): Row[]
export declare function parseQuery(source: string): Result<Query>
export declare function formatQuery(query: Query): string
export declare function fromBasic(basic: Basic, order?: readonly Sort[]): Result<Query>
export declare function toBasic(query: Query): Basic | null
export declare function runQuery(rows: readonly Row[], query: Query, env: Env): Row[]
export declare function parseFilters(raw: string | null): Result<FilterFile>
export declare function serializeFilters(file: FilterFile): Result<string>
```

`plugin/src/data/issueQuery.ts`는 W1이 구현하고 `plugin/src/data/index.ts`에서 다시 내보낸다. 오류는 거부된 Promise로 전달한다. 쓰기 본문은 검증한 JSON과 원문 expected를 쓴다. `plugin/src/actions.ts`는 아래 일괄 변경 함수를 내보낸다.

```ts
// data/index.ts
export declare function loadRows(data: Data): Promise<Row[]>
export declare function loadFilters(data: Data): Promise<Snapshot<FilterFile>>
export declare function saveFilters(data: Data, base: Snapshot<FilterFile>, next: FilterFile): Promise<Snapshot<FilterFile>>
// actions.ts
export type Change = Partial<Pick<Issue, 'status' | 'assignee' | 'priority' | 'due' | 'labels' | 'mark'>>
export type Target = { id: string; path: string; text: string }
export declare function changeIssues(ctx: Context, targets: readonly Target[], change: Change,
  extra?: readonly Write[]): Promise<void>
```

`loadRows`는 Step 맵을 갱신할 때 Plan마다 한 번 `data.steps(plan.id)`를 호출한다. Step.kind=mi만 조인한다. 변경 구독은 뷰당 하나다. 이슈 변경은 해당 행과 하위 프로젝트 경로를 다시 계산하고 Plan·TSV·전체 재색인 때만 Step 맵을 무효화한다. 오래된 Promise 결과는 버린다. Plan 읽기 실패는 재시도 상태로, 정상 조회에서 참조가 끊긴 이슈는 미연결로 표시한다. 같은 Step ID가 중복되면 임의 연결을 금지한다. 프로젝트는 원본 계층의 자기 포함 가장 가까운 `level=project`, 제품은 연결된 Step의 Plan.productId다. 프로젝트·제품 선택은 ID를 저장하고 이름도 검색한다. 보드 배치나 제목에서 관계를 추측하지 않는다.

### W2·W3·W4 접점

```ts
// W2: plugin/src/views/issueFilters.ts
export type FilterHost = { initial: Query; rows: () => readonly Row[]; apply: (q: Query) => void }
export declare function mountFilters(el: HTMLElement, ctx: Context, host: FilterHost, signal: AbortSignal):
  { set(q: Query): void; refresh(): void }
export declare function queryRef(q: Query): string
export declare function readQueryRef(ref: string): Result<Query>
// W2: plugin/src/views/issues.ts
export declare const renderIssues: Render
// W3: plugin/src/views/kanban.ts
export declare const renderKanban: Render
// W4: plugin/src/views/issueInline.ts
export type InlineField = 'title' | 'status' | 'assignee' | 'due' | 'priority'
export type InlineOptions = {
  defaults: () => Partial<Issue>
  create: (values: Partial<Issue>) => Promise<Issue>
  saved: (id: string) => void
}
export declare function addRow(label: string): string
export declare function editCell(issue: Issue, field: InlineField): string
export declare function bindInline(root: HTMLElement, ctx: Context, options: InlineOptions, signal: AbortSignal):
  { focusAdd(): void; busy(): boolean }
```

W2의 `set`은 정렬 변경을 폼에 반영하고 apply를 재호출하지 않는다. `refresh`는 후보·저장 목록만 갱신한다. 화면 전환은 `ctx.open('kanban' | 'issues', queryRef(q))`, ref는 `q:` + encodeURIComponent(formatQuery(q)), 빈 ref는 전체다. 잘못된 ref는 오류와 재입력 상태로 두며 전체 일괄 선택은 막는다. 같은 화면 재열기에도 새 ref를 반영한다. W4의 위임 루트는 목록·열 단위로 유지하고 행 HTML만 갱신한다. addRow는 입력칸과 추가 버튼, editCell은 이슈 ID와 필드를 가진 버튼을 반환한다. 기본 생성 콜백은 `values => ctx.createIssue(values)`다.

## Tasks

### 검증 명령 규칙

아래는 **후속 구현용** PowerShell 명령이다. 저장소 루트에서 기존 개발 의존성이 준비된 작업 트리를 사용한다. 각 RED는 먼저 실패한 단언 또는 아직 없는 모듈을 확인하고 환경 오류와 구분한다. GREEN은 같은 명령의 실패 0건을 뜻한다. 기존 `npm test`는 파일 선택 없이 전부 번들하므로 단일 파일 확인에는 아래 함수를 세션에서만 쓴다.

```powershell
function Invoke-Wp38Unit([string]$Name) {
  Push-Location plugin
  try {
    & .\node_modules\.bin\esbuild.cmd "test/$Name.test.ts" --bundle --platform=node --format=cjs --target=node20 "--outfile=dist/test/$Name.test.cjs"
    if ($LASTEXITCODE -ne 0) { throw "Bundle failed for $Name" }
    node --test "dist/test/$Name.test.cjs"
    if ($LASTEXITCODE -ne 0) { throw "Tests failed for $Name" }
  } finally { Pop-Location }
}
```

### Task 1: W1 — 호환 필드와 조회 행

**Files:**
- Modify: `docs/decisions.md`, `docs/architecture.md`, `plugin/src/contract.ts`, `plugin/src/core/model.ts`, `plugin/src/core/vaultGuide.ts`, `plugin/src/data/workspace.ts`, `plugin/src/data/index.ts`, `plugin/src/actions.ts`.
- Create: `plugin/src/core/query/index.ts`, `plugin/src/core/query/rows.ts`, `plugin/src/data/issueQuery.ts`.
- Test: `plugin/test/wp38-migration.test.ts`, `plugin/test/guide.test.ts`.

**Interfaces:** W1의 Issue·Row·StepRef·makeRows·loadRows, 기존 `issueFromFrontmatter`, `issueToFrontmatter`, `createWorkspaceData`. Kind에 `'issues' | 'kanban'`을 추가한다.

- [ ] **1. 계약 기록.** 결정 번호는 착수 시 다음 빈 번호부터 배정한다. §3.3에 선택 필드 `assignee?: string | null`, `labels?: string[] | null`을 제안한다. 공개 Issue의 선택 속성은 null을 정규화한 뒤의 타입이다. §3.7에는 T3·T7의 두 JSON을 명시한다. O-30의 default와 이름 있는 보드 형식도 나란히 적는다. 기존 §3.7의 placements 예시만으로 명명 보드를 해석하지 않는다.
- [ ] **2. 실패 시험 작성.** `legacy_roundtrip_preserves_body_alias_custom`은 구형 이슈의 무기록 열기, 빈 담당자·빈 배열, 메모·두 번째 별칭·f_*·미지 키 보존을 확인한다. `cold_warm_rows_equal`은 캐시 유무에 관계없이 네 필드가 같아야 한다. `native_project_and_step_product`는 다른 자유 배치·동명 프로젝트·부모 순환·끊긴 Step에도 행 수가 같고 해당 ID만 연결됨을 단언한다.
- [ ] **3. RED.** `Invoke-Wp38Unit wp38-migration`에서 새 필드 누락을 확인한다.
- [ ] **4. 구현.** 모델과 schema 안내, upsert, issueFields의 허용 목록, 생성·패치·복사 왕복을 맞춘다. 누락/null은 읽기에서만 빈 값으로, 라벨은 trim·NFC·대소문자 무시 중복 제거 후 최초 표기 유지. 같은 이름의 기존 비표준 값은 원문을 보존하고 해당 필드 수정 전에 경고한다. 이슈 전체를 색인에서 누락시키지 않는다. created/updated는 원문 ISO 시각을 노출하고 누락을 파일 mtime으로 채우지 않는다. 새 편집은 updated를 갱신한다. 최초 열기에 전수 변환하지 않는다.
- [ ] **5. 행 생성.** 원본 parent 경로를 방문 집합과 결과 캐시로 계산한다. 순환 또는 없는 부모는 미연결 처리한다. ID 맵을 만들고 행마다 파일을 읽지 않는다. 스키마 설명서와 구버전 복귀 후 재열기를 확인한다.
- [ ] **6. GREEN.** `Invoke-Wp38Unit wp38-migration`, `Invoke-Wp38Unit guide`에서 누락·예기치 않은 쓰기 0건.
- [ ] **Commit:** `[WP-38] 이슈 담당자와 라벨을 호환 색인에 연결`

### Task 2: W1 — 기본 필터와 고급 쿼리

**Files:**
- Create: `plugin/src/core/query/parser.ts`, `plugin/src/core/query/evaluate.ts`, `plugin/src/core/query/basic.ts`.
- Modify: `plugin/src/core/query/index.ts`.
- Test: `plugin/test/wp38-query.test.ts`.

**Interfaces:** W1의 Basic·Query·Expr·Result·Env와 parseQuery/formatQuery/fromBasic/toBasic/runQuery. 입력 배열과 이슈를 변경하지 않는다.

- [ ] **1. 실패 시험 작성.** 합성 A=T-0001(todo, 담당 가, 납기 12/17, 라벨 검토·대기), B=T-0002(doing, 담당 나, 12/18, 검토), C=T-0003(done, 미지정)로 고정한다. `precedence_and_functions`에서 `status = todo OR status IN (doing, hold) AND NOT assignee = currentUser()`는 me=나일 때 A만, 괄호로 첫 OR를 묶고 me=가일 때 B만 남긴다. `labels_membership`에서 `labels != "검토"`는 C만, `labels IN ("대기","검토")`는 A,B다.
- [ ] **2. 경계 시험 추가.** `seoul_bounds`는 `2026-12-16T15:00:00Z`가 서울 17일, startOfWeek()가 14일이고 created·updated의 양 끝 포함과 now() 직전/직후가 구분됨을 확인한다. `parse_print_basic_roundtrip`은 따옴표·역슬래시·한글·빈 값·복수 정렬을 왕복하고 OR/NOT을 toBasic으로 보내면 null이어야 한다. `reject_bad_queries`는 미완성 IN, 잘못된 날짜·함수·필드·상태·정렬, 과도한 중첩과 뒤따르는 쓰레기 토큰에서 정확한 offset과 한국어 오류를 단언한다.
아래 단언은 위 A·B·C를 담은 `rows`와 서울 17일 기준으로 실행한다.

```ts
test('precedence_and_functions', () => {
  const q = parseQuery('status = todo OR status IN (doing, hold) AND NOT assignee = currentUser()')
  assert.ok(q.ok)
  const env = { me: '나', nowMs: Date.parse('2026-12-16T15:00:00Z') }
  assert.deepEqual(runQuery(rows, q.value, env).map(r => r.issue.id), ['T-0001'])
  assert.equal(toBasic(q.value), null)
  assert.deepEqual(parseQuery(formatQuery(q.value)), q)
})
```

- [ ] **3. RED.** `Invoke-Wp38Unit wp38-query`에서 파서 또는 결과 ID 단언 실패 확인.
- [ ] **4. 구문 구현.** 토큰 위치를 보존하는 스캐너와 재귀 하강 파서를 쓴다. `query := [or] [ORDER BY sort (, sort)*] EOF`, 우선순위 괄호 > NOT > AND > OR, 단일 후행 ORDER BY, 기본 ASC. 키워드·필드·함수명은 대소문자 무시. 문자열은 작은/큰따옴표와 이스케이프, 단순 키·날짜는 무따옴표를 허용한다. IN은 비어 있지 않은 괄호 목록이다. 최대 4096 UTF-16 단위·괄호/NOT 깊이 32를 넘으면 위치 오류로 중단한다. eval·동적 코드·사용자 정규식은 쓰지 않는다.
- [ ] **5. 값 규칙 구현.** `= != IN`은 정규화한 일치, 배열은 하나라도 일치, !=는 그 부정이다. 미지정은 빈 문자열로 명시 검색한다. `~`는 문자열의 리터럴 부분 일치다. text는 키·제목·담당자·요청자·라벨·프로젝트·제품·Plan·Step 번호/이름을 합쳐 찾는다. 상태·우선순위·표시는 코드와 한국어 표시명을 받는다. currentUser()는 assignee/requester에만 ctx.me를 주입한다. 빈 내 이름은 안내하고 미지정에 매치하지 않는다.
- [ ] **6. 날짜·정렬 구현.** `< > <= >=`는 세 날짜 필드에 적용한다. `plugin/src/core/dates.ts`의 isDateKey/todayInSeoul/isoWeek를 사용한다. due는 서울 날짜, created/updated는 시간대가 있는 ISO 시각끼리 비교하고 날짜 리터럴은 서울 달력일로 비교한다. now()는 주입한 순간, startOfWeek()는 서울 월요일 0시다. 날짜 없음·오류는 범위에서 제외한다. 정렬은 다중 키, 날짜·키 숫자·우선순위(low→normal→high)·상태(todo→doing→hold→done)·나머지 한국어 문자열 순, 빈 값은 양방향 끝, 최종 키 숫자 오름차순이다.
- [ ] **7. 변환 구현.** 같은 필드 선택은 IN, 다른 필드는 AND, 기간은 양 끝 포함, 자유어는 text ~, 공백 쿼리는 전체다. 역변환으로 같은 뜻을 보장할 수 없으면 null이다. `stable_ties_empty_last`와 `basic_advanced_same_ids`에서 정렬·빈 배열·문자열 주입·대소문자/NFC를 확인한다.
- [ ] **8. GREEN.** `Invoke-Wp38Unit wp38-query`에서 결과 ID와 순서·오류 위치가 모두 일치한다.
- [ ] **Commit:** `[WP-38] 기본 필터와 고급 이슈 조건식 통합`

### Task 3: W1 — 저장 필터와 한 번에 취소되는 쓰기

**Files:**
- Create: `plugin/src/core/query/saved.ts`.
- Modify: `plugin/src/core/query/index.ts`, `plugin/src/data/issueQuery.ts`, `plugin/src/data/index.ts`, `plugin/src/actions.ts`.
- Test: `plugin/test/wp38-writes.test.ts`, `plugin/test/wp38-migration.test.ts`.

**Interfaces:** W1의 FilterFile·Snapshot·parseFilters/serializeFilters/loadFilters/saveFilters/changeIssues. `Data.read`, `Data.commit(label, writes)`, `Data.undo/redo`를 재사용한다.

- [ ] **1. 실패 시험 작성.** `missing_filters_no_write`, `filter_v1_restart_and_conflict`에서 미존재는 빈 v1·0회 쓰기, 저장·이름 변경·삭제·재시작·undo, 같은 이름과 잘못된 쿼리·미래 버전·손상 JSON 거부, 다른 창의 원문 보존을 검증한다. `two_targets_one_journal`은 한 일지의 두 링크가 바뀌며 경로당 Write 1개·commit 1회·undo 1회·redo 1회다.
- [ ] **2. RED.** `Invoke-Wp38Unit wp38-writes`에서 새 저장·일괄 API 부재를 확인한다.
- [ ] **3. 필터 저장 구현.** `MI/.mi/issue-filters.json`에 `{"v":1,"filters":[{"id":"…","name":"이번 주","query":"due >= startOfWeek() ORDER BY due ASC"}]}`를 저장한다. ID는 생성 시 호스트 UUID, 이름은 trim·NFC·대소문자 무시 유일, 쿼리는 함수가 남은 정규 문자열이다. 파일명에 사용자 값을 쓰지 않는다. 원문 또는 최초 null을 expected로 전달한다. 손상·상위 버전은 읽기 오류로 보존하고 덮어쓰기를 막는다.
- [ ] **4. 일괄 적용 구현.** `serial` 안에서 ID 중복·빈 대상·경로·원문 mi_id·바뀔 값과 현재 색인의 일치를 검사한다. T5/T8이 편집 시작 때 확보한 원문을 issueWrite에 넘긴다. 기존 patch·issueFields·rewriteLinks를 공유하고 바뀐 상태/표시만 일지 목록을 한 번 읽어 문서별로 합친다. no-op은 쓰지 않는다. extra는 칸반의 고정 JSON 경로 하나만 허용한다. 작업 전체를 한 commit으로 제출하며 `patchIssue` 반복 호출은 금지한다.
- [ ] **5. 실패 주입.** `stale_second_target_keeps_both`와 `rank_write_failure_rolls_back_issue_and_journal`에서 중간 파일 변경·후반 쓰기 오류에 원본과 타인 변경이 보존되고 성공 알림이 없는지 확인한다. 복구 불확실 시 자동 재시도 없이 최신 결과와 보관본을 확인시킨다.
- [ ] **6. GREEN.** `Invoke-Wp38Unit wp38-writes`, `Invoke-Wp38Unit wp38-migration`, `Invoke-Wp38Unit data-wp04-05`.
- [ ] **Commit:** `[WP-38] 저장 필터와 일괄 편집을 Store 작업으로 보호`

### Task 4: W2 — 검색과 칸반이 공유하는 필터 바

**Files:**
- Create: `plugin/src/views/issueFilters.ts`, `plugin/styles/issue-filters.css`.
- Test: `qa/issues.spec.ts` (T5와 공유).

**Interfaces:** W2 mountFilters/queryRef/readQueryRef와 W1의 모든 변환·저장 함수. env는 매 적용마다 `{me:ctx.me, nowMs:Date.now()}`로 한 번 만든다.

- [ ] **1. RED.** `WP38 filter roundtrip`에서 기본 프로젝트·제품·상태·담당자·요청자·우선순위·라벨·표시 다중 선택, 납기·생성·수정 각각 시작/끝, 텍스트를 조합한다. 고급 전환 후 같은 ID·정렬, OR/NOT 입력 후 원문 유지, 잘못된 IN은 마지막 정상 표를 유지해야 한다. `npm --prefix plugin run qa -- issues.spec.ts -g "filter roundtrip"`으로 신규 화면 미등록 실패를 확인한다.
- [ ] **2. 구현.** 모드 전환·조건별 제거·전체 초기화·미지정·기간 검증·고급 입력 예시·오류 위치 선택을 제공한다. 고급에서 기본으로 표현 불가 시 ‘기본으로 바꾸면 일부 조건이 사라져요. 고급에서 계속 편집하세요.’를 표시하고 원문과 결과를 유지한다. 무효 입력 중 저장·일괄 변경·화면 전환을 막는다. 기본 입력은 조합 후 갱신, 고급은 적용 버튼 또는 확정 Enter로 실행한다.
- [ ] **3. 저장 UI.** 새 이름 저장·불러오기·현재 필터 갱신·다른 이름 저장·이름 변경·삭제 확인을 두 뷰에 제공한다. 적용 중인 복사본은 원본 필터 삭제로 지우지 않는다. 구독/다시 활성화 시 목록을 재조회하고 충돌 시 초안과 ‘다시 불러오기’를 남긴다.
- [ ] **4. GREEN.** `WP38 saved filters reload`에서 두 화면·재시작·삭제 취소·외부 변경·특수문자 이름의 안전한 렌더를 검증한다. 통합 빌드 후 `npm --prefix plugin run qa -- issues.spec.ts -g "filter roundtrip|saved filters"`.
- [ ] **Commit:** `[WP-38] 검색과 칸반에서 조건과 저장 필터 공유`

### Task 5: W2 — 이슈 검색 표와 일괄 변경

**Files:**
- Create: `plugin/src/views/issues.ts`, `plugin/styles/issues.css`.
- Test: `qa/issues.spec.ts`.

**Interfaces:** renderIssues, W1 loadRows/runQuery/changeIssues, W2 mountFilters, W4 addRow/editCell/bindInline, `ctx.select({issue:id})`.

- [ ] **1. RED.** `WP38 issues sort and bulk`는 모든 수준과 미소속 이슈를 한 번씩 표시하고, 납기 헤더 두 번 클릭 시 ASC→DESC 및 ORDER BY가 일치하며 선택한 두 건만 바뀌어야 한다. `npm --prefix plugin run qa -- issues.spec.ts -g "sort and bulk"`.
- [ ] **2. 표 구현.** 선택·키·제목·상태·담당자·요청자·우선순위·표시·라벨·프로젝트·제품·납기·생성·수정 열을 둔다. Sort에 있는 헤더는 실제 버튼과 aria-sort, 좁은 화면은 가로 스크롤을 쓴다. 200행 초과 시 가상화하고 선택·편집은 ID로 보존한다. 이슈 키/Enter는 상세, 셀은 직접 편집, 하단에는 고정 입력을 둔다. 필터 밖으로 이동한 항목은 번호와 ‘상세 열기’를 알린다.
- [ ] **3. 일괄 편집 구현.** 개별·현재 결과 전체 선택은 가상 창 밖도 포함한다. 필터 변경은 선택 해제, 정렬은 유지한다. 선택 건수·대상 ID와 원문을 변경 시작 시 고정한다. 상태·담당자·우선순위·납기·표시·라벨 교체에서 ‘유지’와 ‘비우기’를 구분한다. 변경 요약·건수 확인 후 한 번만 제출하고 취소·충돌 시 선택과 초안을 유지한다. 삭제는 범위 밖이다.
- [ ] **4. GREEN.** `WP38 bulk conflict and undo`에서 같은 일지·선택 밖 불변·외부 수정·undo/redo, `WP38 search board parity`에서 OR와 정렬의 왕복, `WP38 issues visual`에서 다크·라이트를 확인한다. `npm --prefix plugin run qa -- issues.spec.ts`의 기능과 시각 결과를 분리 기록한다.
- [ ] **Commit:** `[WP-38] 이슈 검색 표에 바로 입력과 일괄 변경 추가`

### Task 6: W4 — 공용 입력과 기존 이슈 화면

**Files:**
- Create: `plugin/src/views/issueInline.ts`, `plugin/styles/issue-inline.css`.
- Modify: `plugin/src/views/today.ts`, `plugin/src/views/tasks.ts`, `plugin/src/views/week.ts`, `plugin/src/views/month.ts`, `plugin/src/views/structure.ts`, `plugin/src/views/structure/render.ts`, `plugin/src/views/inspector.ts`.
- Test: `qa/issue-inline.spec.ts`, `qa/wp24-boards.spec.ts`(기존 회귀 실행).

**Interfaces:** W4의 InlineOptions/addRow/editCell/bindInline, 기존 `ctx.createIssue`, `ctx.patchIssue(id, change, {path,text})`, `changeBoard`, `addMember`, `groupPatch`. 스냅샷은 `ctx.data.read` 결과와 ID·경로·편집 시작 값을 비교한다.

- [ ] **1. RED.** `WP38 inline matrix`는 아래 화면 각각에서 빈 목록과 기존 목록 하단에 바로 입력하고, 제목·상태 4개·담당자·납기·우선순위를 모달 없이 수정하고 재열어 확인한다. `npm --prefix plugin run qa -- issue-inline.spec.ts -g "inline matrix"`에서 입력 행 누락을 확인한다.
- [ ] **2. 공용 동작 구현.** 매번 켜야 하는 편집 모드는 없다. 목록은 하단 입력을 기본 노출한다. 이슈 검색·칸반·상세 하위 이슈는 `+ 이슈 만들기` 행을 기본 노출하고 클릭 또는 N으로 제목 입력과 선택 속성 칩을 연다. 빈 제목/개행은 저장하지 않는다. Enter로 한 건 추가 후 다음 입력에 포커스, Esc로 초안을 취소한다. 접이식 행은 빈 제목으로 영역을 벗어나면 접힌다. 새 행은 blur로 생성하지 않는다. 기존 값은 클릭/F2 편집, Enter/Tab/영역 밖 이동으로 한 번 확정, Esc로 복구한다. 저장 중 중복 실행을 막고 실패 시 초안·재시도·최신 값 확인을 남긴다. 중첩 button 없이 완료 토글·더블클릭 상세·키 선택을 보존한다.
- [ ] **3. 목록 연결.** 아래 표를 적용한다. 셀 이벤트는 기존 행 클릭·드래그로 전파하지 않는다. 목록·열 스크롤과 별개로 입력을 유지하고 재렌더 중 활성 입력은 교체하지 않는다.

| 화면 | 바로 입력의 기본값과 유지할 동작 |
|---|---|
| 할일 | `level=issue`, 오늘 탭은 planned=오늘, 완료 탭은 done, 나머지는 todo. 기존 N·상단 빠른 추가·J/K/X/Enter·슬래시·600ms 미리보기·가상화 유지. |
| 오늘·주간 | 오늘 계획은 planned=오늘, 납기 탭은 due=오늘, 표시 탭은 star. 주간 계획/납기는 선택 날짜(없으면 표시 주의 오늘 또는 월요일)를 각각 planned/due에만 적용하고 미계획은 빈 값. 월·주 이동과 기존 날짜 드롭 유지. |
| 월간 | 날짜별 이슈 요약 옆에 이슈 추가와 펼친 목록의 하단 행을 둔다. planned=해당 날짜. 기존 날짜 열기·일지 미니 편집·상위 3건·초과 건수·드롭을 유지한다. 날짜 버튼 안에 입력을 중첩하지 않는다. |
| 구조 | 전체 계층 하단은 루트, 하위 추가는 해당 parent·childLevel, 분류 묶음 하단은 groupPatch, 자유 배치는 배치만 변경한다. 이름 있는 구조는 addMember의 기존 기본 제목·빈 due 하드코딩을 보완하고 입력 필드를 직렬화한다. 새 원본·ids.json·issueIds·placements는 같은 changeBoard에서 저장한다. 명명 보드의 하위 위치를 원본 parent로 복사하지 않는다. |
| 상세 | 하위 목록은 parent와 childLevel, Step의 연결 이슈 목록은 step을 유지한다. 기존 하위 추가·Step 추가·돌아가기·원문·메모 저장을 유지한다. 담당자와 다중 라벨의 추가·제거도 상세에서 지원한다. |
| 검색·칸반 | 검색은 기본 issue/todo, 칸반은 T8의 목적 상태·레인. 검색식을 역산해 임의의 필드를 쓰지 않는다. 결과 밖이면 저장된 번호와 상세 열기를 제공한다. |

- [ ] **4. 회귀 방어.** `WP38 IME blur conflict`에서 조합 중 Enter/229·Tab·화살표·Ctrl+K는 저장/이동 0회, 확정 후 1회, Esc는 파일 0개, 충돌 후 초안 유지, 긴 목록에서 포커스 복원을 확인한다. `WP38 named structure creation`은 재시작 후 담당자·납기·우선순위·원본 parent 및 단일 undo를 검증한다. 기존 구조 제목 재적용과 구버전 보드 복원도 확인한다.
- [ ] **5. GREEN.** `npm --prefix plugin run qa -- issue-inline.spec.ts wp24-boards.spec.ts journal011.spec.ts`. 물리 한글 IME는 별도 수동 확인하며 합성 이벤트와 구분한다.
- [ ] **Commit:** `[WP-38] 이슈 목록과 구조에서 바로 추가하고 셀 편집`

### Task 7: W3 — 칸반 형식과 순서 규칙

**Files:**
- Create: `plugin/src/core/kanban.ts`.
- Test: `plugin/test/wp38-kanban.test.ts`.

**Interfaces:** W1의 Status·Row·Result. T1이 기록할 v1의 정확한 자료형과 순수 함수는 다음과 같다.

```ts
export type Lane = 'none' | 'assignee' | 'product' | 'priority'
export type Column = { id: string; name: string; statuses: readonly Status[]; wip: number | null }
export type BoardFile = { v: 1; columns: readonly Column[]; lane: Lane; rank: readonly string[] }
export declare function parseKanban(raw: string | null): Result<BoardFile>
export declare function serializeKanban(board: BoardFile): Result<string>
export declare function rankedIds(rank: readonly string[], ids: readonly string[]): string[]
export declare function moveRank(rank: readonly string[], id: string, anchor: string | null,
  side: 'before' | 'after'): string[]
export declare function targetStatus(column: Column, current?: Status): Status
```

- [ ] **1. RED.** `kanban_v1_missing_and_invalid`은 파일 부재 시 네 상태 순서, lane=none, rank=[], wip=null, 0회 쓰기를 확인한다. 중복·빠진 상태, 빈 열·이름, 중복 열 ID·rank ID, 음수/소수/0 WIP, 미래 버전·깨진 JSON은 덮어쓰기 없이 거부한다. `Invoke-Wp38Unit wp38-kanban`.
- [ ] **2. 형식 구현.** `MI/.mi/kanban.json` 하나에 볼트 공용 배치만 둔다. `boards/*.json`에 넣으면 기존 listBoardIds가 Structure로 인식한다. `mi_order`는 형제 정렬이고 placements는 구조별 배치이므로 모두 불변이다. 상태는 전체 열에서 정확히 한 번씩, 열마다 하나 이상이다. 합친 열에서 현재 상태가 포함되면 유지하고 그 외에는 첫 상태를 쓴다. 생성과 이동 전 목적 상태를 표시한다.
- [ ] **3. 순서 구현.** 전체 ID 순열을 먼저 구성하고 그 후에 필터·열·레인으로 투영한다. 새 ID는 키 숫자순으로 끝에, 없는 ID는 화면에서만 제외하고 파일에서는 보존한다. 드래그한 ID만 빼고 보이는 기준 카드 앞/뒤로 삽입한다. 빈 열은 전체 끝, 열 하단은 마지막 보이는 카드 뒤, 자기 자신은 no-op이다. 숨은 카드끼리의 상대 순서를 바꾸지 않는다. 순서만 바꾸면 이슈 파일과 updated는 불변이다.
- [ ] **4. GREEN.** `hidden_rank_anchor`는 [A,H,B,C]에서 C를 B 앞에 놓으면 [A,H,C,B], 다시 필터를 풀어도 H가 남는지 검사한다. `mapped_column_preserves_status`, `missing_id_restore`, `roundtrip_v1`으로 합친 열·휴지통 복귀·재시작을 확인한다. `Invoke-Wp38Unit wp38-kanban`.

```ts
test('hidden_rank_anchor', () => {
  const ids = ['T-0001', 'T-0004', 'T-0002', 'T-0003']
  assert.deepEqual(moveRank(ids, 'T-0003', 'T-0002', 'before'),
    ['T-0001', 'T-0004', 'T-0003', 'T-0002'])
  assert.equal(ids[3], 'T-0003')
})
```
- [ ] **Commit:** `[WP-38] 칸반의 상태 매핑과 독립 순서 정의`

### Task 8: W3 — 칸반 뷰와 조작

**Files:**
- Create: `plugin/src/views/kanban.ts`, `plugin/styles/kanban.css`.
- Test: `qa/kanban.spec.ts`.

**Interfaces:** renderKanban, T7의 BoardFile, W1 loadRows/runQuery/changeIssues, W2 mountFilters/queryRef, W4 bindInline. `ctx.data.read`와 `ctx.data.commit`으로 T7 파일을 읽고 설정·순서만 변경한다.

- [ ] **1. RED.** `WP38 kanban parity`는 검색과 보드의 ID 집합 및 건수가 같은지 확인한다. 카드는 키·제목을 기본으로 표시하고, 표시·담당자·납기와 높음·낮음 우선순위는 값이 있을 때 나타난다. `npm --prefix plugin run qa -- kanban.spec.ts -g "kanban parity"`.
- [ ] **2. 열·레인 구현.** 열 이름·순서·상태 매핑·첫 상태·WIP를 한 설정에서 검증 후 저장한다. 없음/담당자/제품/우선순위 레인에 미지정·미연결도 한 번씩 표시한다. WIP는 기본 쿼리를 통과한 열 전체에서 레인 합산, 빠른 필터 적용 전으로 센다. 제목 옆에 표시 수 또는 ‘5 / 4’ 형식의 전체 수와 제한을 표시한다. 표시 수와 전체 수는 툴팁에서 함께 제공한다. 초과는 경고색으로 알리며 생성을 차단하지 않는다.
- [ ] **3. 필터 구현.** ‘내 담당’, ‘미완료’, ‘납기 지남’(미완료이며 due < 서울 오늘), ‘중요·긴급’을 원본 괄호 식에 AND로 결합한다. 끄면 원식을 복원한다. 검색으로 보낼 때 활성 조건을 포함한다. ORDER BY가 있으면 열 안에서도 그 순서를 적용한다. ‘수동 순서’는 정렬만 해제하고 쿼리 바에 반영한다. 정렬 중에는 열 간 상태 변경은 허용하고 수동 재배치는 전환 방법을 안내한다.
- [ ] **4. 이동 구현.** 전용 핸들에서만 드래그한다. 같은 레인 내 열 이동·앞뒤 삽입을 지원한다. 다른 레인으로 끌면 담당자·제품을 암묵적으로 변경하지 않고 셀/Step에서 변경하도록 안내한다. 드래그 시작 원문과 JSON expected를 고정하고 상태+순서는 changeIssues의 extra로 한 commit, 순서만은 JSON 한 번으로 저장한다. 순서만 저장할 때에도 드롭 직전 원본의 ID·상태와 기준 카드가 여전히 유효한지 재확인한다. 충돌 시 최신 보드와 이동 초안을 표시하고 자동 재실행하지 않는다. 편집·undo·창 재활성화 후 재조회한다.
- [ ] **5. 입력·키보드 구현.** 빈 열 포함 열 하단에 항상 추가 행을 둔다. 레인별 추가 시 담당자·우선순위는 해당 값, 제품은 해당 제품의 Step 선택을 행 안에서 제공하고 임의 Step을 정하지 않는다. 화살표 탐색, Enter 상세, F2 제목, Space로 이동 시작, 방향키로 열·위치 선택, Enter 확정, Esc 취소를 제공한다. 이동 결과와 WIP를 aria-live로 알리고 같은 카드 또는 인접 위치에 포커스를 복원한다.
- [ ] **6. GREEN.** `WP38 column mapping lanes WIP`는 4→3열·레인 4종·빠른 필터 해제·합계·초과 경고를, `WP38 drag keyboard undo restart`는 빈 열 추가·같은 열 순서·열 이동·정렬 전환·Esc·일지·undo·재시작을, `WP38 stale rank`는 외부 순서 변경 후 원본과 구조 보존을 검증한다. `npm --prefix plugin run qa -- kanban.spec.ts`.
- [ ] **Commit:** `[WP-38] 칸반에 열 설정과 키보드 이동 및 바로 입력 추가`

### Task 9: W4 — 탐색과 두 뷰 등록

**Files:**
- Modify: `plugin/src/host.ts`, `plugin/src/views/navigator.ts`, `plugin/styles/board-nav.css`.
- Test: `qa/issue-navigation.spec.ts`.

**Interfaces:** T1의 Kind, W2/W3의 Render, NativeHost의 views/commands/open 및 기존 lastView·structureBoards. 별도 시작 화면 설정이나 새 전역 단축키는 추가하지 않는다.

- [ ] **1. RED.** `WP38 navigation preserves boards`에서 세 동급 항목과 별도 저장한 구조 구역, 기존 보드 직접 열기, 현재 탭·보드 활성 표시가 독립이어야 한다. `npm --prefix plugin run qa -- issue-navigation.spec.ts`.
- [ ] **2. 구현.** 위 화면 구성대로 재배치한다. `mi-issues`, `mi-kanban`을 일반 중앙 뷰로 등록하고 명령 ID `issues`, `kanban`과 제목 ‘이슈 검색 열기’, ‘칸반 열기’를 NativeHost.commands에 추가한다. Ctrl+K와 Obsidian 명령에서 같은 동작을 호출한다. 탭 재사용·lastView 복원·정리 시 구독 해제를 확인한다. 저장한 구조 선택 표시는 현재 중앙 뷰와 구별한다.
- [ ] **3. GREEN.** `WP38 palette and restore`는 Ctrl+K/Ctrl+Space·Esc·기존 Step 전용 선택과 새 뷰 재열기, 개인 A/B·부서 C의 선택·접힘·스크롤·열·정렬 복원을 단언한다. `npm --prefix plugin run qa -- issue-navigation.spec.ts access011.spec.ts wp24-boards.spec.ts`.
- [ ] **Commit:** `[WP-38] 이슈 검색과 칸반을 구조와 같은 단계에 배치`

### Task 10: 통합 담당 — 회귀·시각 검증과 인계

**Files:**
- Modify: `qa/consistency.spec.ts`, `qa/hover.spec.ts`, `qa/motion.spec.ts`, `docs/ux.md`, `docs/spec.md`, `docs/work-packages.md`, `README.md`, `README.en.md`, `docs/WORKLOG.md`, `docs/CURRENT.md`.
- Create: `qa/wp38-perf.spec.ts`, `qa/screens/WP-38/` 아래 검증 이미지.
- Test: `qa/auroraHarness.ts`의 desktop, `qa/harness.ts`의 격리 프로필과 기존 회귀.

**Interfaces:** 통합된 실제 Render·Data·Store. 로컬 대역이 남아 있으면 결과를 인수하지 않는다.

- [ ] **1. RED.** `WP38 new surfaces` 표본에 검색 헤더·행·보드 카드·필터 팝오버·입력 행을 넣고 기존 화면 표본과 단언은 그대로 둔다. `WP38 10k issues`는 격리 볼트에서 합성 이슈 10,000건을 만들고 알려진 필터 결과 수·첫/마지막 키·가상 표 DOM 행 상한(화면 높이/행 높이 올림 + 앞뒤 각 6행)·입력 중 파일 읽기 횟수를 확인한다. 필터를 누를 때 이슈 파일 10,000개를 다시 읽으면 실패다.
- [ ] **2. 통합.** 위 소유권 순서로 합친다. `plugin/esbuild.config.mjs`가 styles 아래 CSS와 test 아래 *.test.ts를 자동 수집한다. 새 빌드 도구를 넣지 않는다. 긴 표는 토큰 높이 기반 창, 긴 열은 화면 주변 카드만 렌더하고 가상 창 밖 선택·키 이동·드롭 위치를 ID로 복구한다.
- [ ] **3. 단위와 빌드.** 각 T의 대상 단위 시험 후 `npm --prefix plugin test`, `npm --prefix plugin run build`를 실행한다. 기대값은 단위 실패 0·strict tsc와 번들 종료 코드 0이다. 별도 lint 스크립트는 없다. Git 쓰기가 금지된 환경에서는 Git 통합 시험을 포함하는 전체 명령을 실행하지 않고 위 단일 파일 함수로 허용된 대상만 검사한 뒤 미실행 범위를 적는다.
- [ ] **4. 실앱 기능.** `npm --prefix plugin run qa -- issues.spec.ts kanban.spec.ts issue-inline.spec.ts issue-navigation.spec.ts -g "WP38" --grep-invert "visual"` 후 `npm --prefix plugin run qa -- wp24-boards.spec.ts wp24-storage.spec.ts journal011.spec.ts access011.spec.ts storage.spec.ts`. 같은 이슈의 편집·일지·상세·다른 구조·재시작·undo가 일치해야 한다. 기본 Markdown 단축키가 그대로인지 확인한다. QA에서 읽은 이슈 Markdown·일지·보드 JSON 원문도 UI 결과와 대조한다.
- [ ] **5. 시각 QA.** `npm --prefix plugin run qa -- consistency.spec.ts hover.spec.ts motion.spec.ts`에서 다크/라이트, 밀도 3종·줄 간격 3종, 배경 외 hover 변화 없음, 감소 모션·닫기 재열기를 확인한다. `npm --prefix plugin run qa -- issues.spec.ts kanban.spec.ts issue-inline.spec.ts issue-navigation.spec.ts -g "visual"`로 각 spec의 `WP38 … visual`을 실행한다. `qa/screens/WP-38/{issues,kanban,inline,navigation}-{dark,light}.png` 8장을 1440×900으로 저장한다. 같은 합성 자료의 승인 시안과 나란히 비교하고 초점·대비·가림·스크롤·열 경계 차이를 따로 기록한다.
- [ ] **6. 성능.** `npm --prefix plugin run qa -- wp38-perf.spec.ts`. 첫 열기와 웜 검색·정렬·보드 전환·한 카드 이동을 분리해 같은 장비에서 각 30회 p50/p95, 렌더 노드 수·저장 횟수를 남긴다. 기존 WP-12의 1천 행 첫 렌더 ≤150ms, WP-17의 1.6만 항목 검색 ≤100ms는 해당 기존 동선에서 유지한다. 1만 이슈 새 화면은 측정 결과를 제시하고 근거 없는 합격선을 만들지 않는다.
- [ ] **7. 인계.** 사용 설명에 기본/고급 예시와 지원 연산자·미지원 범위·WIP 경고·보드 저장 위치·키보드·복구를 기록한다. WORKLOG 맨 위에 변경 경로·검증·미실행·위험을 적고 결정 기록과 CURRENT의 상태·다음 작업을 맞춘다. 기존 WP-34의 iframe 시간 초과·렌더러 오류와 새 회귀를 구별한다.
- [ ] **최종 Commit:** `[WP-38] 이슈 검색과 칸반 및 목록 바로 입력 통합` 하나만 남긴다. 배포·push는 이 계획에 포함하지 않는다.

## 복귀와 남은 위험

- 구현 전후에 숨김 폴더 포함 합성 볼트를 복제해 0.5.5 → WP-38 → 0.5.5 → WP-38 왕복을 시험한다. 이전 플러그인 파일로 복귀하고 새 JSON은 그대로 둔다. 구버전은 새 뷰를 복원하지 못할 수 있어 오늘·구조 재진입을 확인한다. 미지 키 보존은 구버전에서 실제로 제목을 편집한 뒤 검증한다.
- 이슈 본문·별칭·일지·기존 보드·필터·순서를 재대조한다. 정상적인 상태 변경은 버전 복귀만으로 취소되지 않는다. 필요하면 같은 세션의 undo 또는 `MI/보관/<날짜>/` 원본과 복구 기록을 비교해 해당 작업 파일만 복구한다. 최신 외부 변경을 일괄 덮어쓰지 않는다.
- 위험이 큰 구간은 다중 파일 충돌, 숨김 JSON의 외부 수정 알림 누락, 대량 보관 I/O, 조합 중 가상 행 교체다. 저장 직전 expected, 재활성화 재조회, 단일 경로 병합, 입력 노드 고정으로 방어한다. 실패·미실행 항목과 실제 IME·최저 앱 버전 확인 여부는 출시 판단에 별도 표시한다.
