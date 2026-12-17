# MI Planner for Obsidian 0.3.0 재검토 및 후속 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal** — 개인·부서 Structure에서 같은 이슈를 편집하고 노트와 일지를 거쳐 재시작해도 원본, 연결, 각 보드의 배치가 보존되는지 증명한다.

**Architecture** — 이슈 Markdown 한 개를 정본으로 유지한다. 각 Structure는 이슈 ID를 참조하고 포함 목록과 배치만 소유한다. 노트와 일지는 제품·Plan·Step 없이도 쓸 수 있으며, 제품 정보는 필요할 때 연결한다.

**Tech Stack** — Windows Obsidian 1.13.7, TypeScript strict, DOM, Vault API, node:test, Playwright. 기존 개발 의존성만 사용한다.

**Spec** — [결정 O-20·26·27·28·29](docs/decisions.md), [저장 계약](docs/architecture.md#L221), [WP-12](docs/work-packages.md#L95), [Aurora A~G](tools/orchestra/briefs/UI-0.3.0-aurora.md), [기준 시안](design/aurora/mi-aurora-mockup.html), 오너의 복수 Structure 요구.

## WP-24 · 2026-12-16 실행 결과

복수 Structure, 오늘 집계, 검색 확장을 오너가 승인했다. 적용한 결정은 O-30·31·32다. 기준 0.3.0과 구별하기 위해 로컬 평가판을 0.4.0으로 정했다. 아래 최초 검토와 체크리스트는 당시의 미구현 상태를 보존한다. 최신 판정은 [단계 보고](docs/review/stage-WP-24.md), [인수 대조표](docs/review/WP-24.md), [배포 결과](docs/review/0.4.0.md)를 따른다.

- [x] 1. Step 저장 전 원문과 ID 재확인, 외부 변경 방어, Structure → 노트 → 일지 왕복
- [x] 2. 개인·부서 복수 보드, 배치·선택·접힘·보기 복원, 외부 변경 시 초안과 재적용, 구버전 복귀
- [x] 3. 월간 조합 이벤트·포커스·드롭·충돌 회귀 시험
- [x] 4A~C. 오늘 전체·남음, 상세 저장 알림, 검색 확장과 재시도
- [x] 4D. MI 비활성 대조군 포함 27회. 설정 창 종료 오류의 원인 확정은 남음
- [ ] 4E. 70개 명령의 동작 매핑과 실앱 저장 검사, 468개 화면 조건 기록. CR-025, 실물 키보드 및 Windows 실제 배율별 검토는 미완료
- [ ] 5. 필수 블러 유지. 색인 완료 후 화면을 여는 조건과 기존 지연 상한을 유지한다. CR-026 판정 대기
- [x] 0.3.0 → 0.4.0 → 0.3.0 복귀 및 파일 검증. 회사 설치·원격 공개 보류

## 최초 검토 결론 · 0.3.0

**격리 합성 시연은 가능하다. 실제 업무 파일럿은 보류한다.** 가장 큰 기능 누락은 복수 Structure다. 현재 구현에서는 개인용 두 개와 부서용 한 개를 만들어 같은 이슈를 각기 다른 위치에 둘 수 없다. 다음 작업은 저장 충돌 재현과 복수 보드의 왕복 시험부터 시작한다.

**design-premium 판정은 부분 충족이다.** 구조 표의 밀도, 제목 한 번 클릭 편집, 노트의 리본과 본문 위계는 유지할 가치가 있다. 오늘 계획의 집계 의미, 저장 직후 알림, 검색 결과의 범위, 월간 키보드 동작은 사용자가 실제 결과를 오해하거나 다음 동작을 놓칠 수 있다. [아래 12항목 검토](#premium-review)와 3·4절의 시험을 다음 구현 범위에 포함한다.

| 우선순위 | 재검토 결과 | 근거와 판정 |
|---|---|---|
| P0 기능 누락 | 구조에 계층·분류·자유 배치 세 보기가 있다. 자유 배치 읽기와 쓰기는 모두 `default.json`에 고정되고 접힘은 공통 키 `structureView`에 저장된다. | [경로 상수](plugin/src/core/structure/definitions.ts#L20), [상태](plugin/src/views/structure.ts#L367), [쓰기](plugin/src/views/structure.ts#L648), [읽기](plugin/src/views/structure.ts#L670). [트리 생성](plugin/src/core/structure/tree.ts#L11)은 배치가 없는 이슈도 포함한다. 파일명만 바꾸면 새 보드에 모든 이슈가 나타난다. |
| P0 저장 위험 | 노트의 Step 선택창이 열려 있는 동안 외부에서 같은 필드를 바꾸고 색인 갱신이 늦으면, 최신 파일을 그대로 쓰기 전제값으로 삼아 상대방 변경을 덮을 가능성이 있다. | [연결 처리](plugin/src/editor/ribbonInsert.ts#L56), [색인 갱신](plugin/src/data/workspace.ts#L174), [저장 검사](plugin/src/data/store.ts#L214). **재현 전 가설**이다. 기존 검사는 읽은 뒤의 변경을 막는다. 읽기 전에 바뀐 필드와 사용자가 본 값을 비교하는 시험이 필요하다. |
| P0 성능 미달 | 기본 블러 켬에서 새 볼트 30회 중 **16회**가 1초를 넘었다. p95 1,234.2ms다. 끔도 9회 초과, p95 1,442.9ms다. | [원자료](docs/review/perf-0.3.0.json) B8032on/off 재집계. 블러만 원인으로 지목할 근거가 없다. |
| P1 편집 조작 | 월간 ‘편집’은 날짜 버튼 안의 span이고 F2·Esc는 조합 키 229를 별도로 걸러내지 않는다. 주말 토글로 셀을 다시 만들면 닫기 동작이 이전 셀에 포커스를 요청한다. | [월간 편집](plugin/src/views/month.ts#L57), [셀 생성](plugin/src/views/month.ts#L123), [기존 시험](qa/aurora.spec.ts#L402). 코드상 확인한 누락이다. 물리 IME 오류나 본문 유실은 확인되지 않았다. |
| P1 인수 근거 부족 | 리본 70개 클릭, 저장·취소·재실행 보강 38개, 별도 표 시험이 있다. 공통 보강 함수는 잘못된 서식을 적용해도 같은 바이트로 다시 실행되면 통과할 수 있다. 보조 화면 270건은 주로 가로 넘침 검사다. | [이력 비교](qa/aurora.spec.ts#L440), [표 시험](qa/aurora-table.spec.ts), [보조 화면 검사](qa/aurora-secondary.spec.ts#L132). 나머지 32개를 미구현으로 계산하지 않는다. |

**검토 범위** — 2026-12-16 기준 로컬 태그 `v0.3.0`은 `f759e66`, HEAD는 `d485fdc`다. 차이는 QA와 문서 5개다. ZIP SHA-256은 `dfcecf7bb7ca0dbd3a60b5c910fb5d0a5cae9b8cfd261b5faa3716e56664e3df`로 [배포 보고서](docs/review/0.3.0.md)와 일치한다. 추가 검토에서는 배포 해시와 같은 `main.js`·`styles.css`로 격리 앱을 실행했다. 성능 재측정, 제품 수정, 새 배포는 하지 않았다.

<a id="premium-review"></a>

## design-premium 추가 검토

**화면 기준** — [Aurora 시안](design/aurora/mi-aurora-mockup.html)을 Edge 1440×900에서 열어 삽입·보기·접기·오늘을 조작했다. 기존 격리 앱의 [노트 다크](qa/screens/030/pair-note-dark.png), [오늘 라이트](qa/screens/030/pair-today-light.png), [구조 다크](qa/screens/030/secondary/structure-dark-pair.png)를 시안과 나란히 검토했다. [주간](qa/screens/030/secondary/week-light-actual.png), [월간](qa/screens/030/secondary/month-dark-actual.png), [찾기](qa/screens/030/secondary/palette-light-actual.png), [구조 복귀](qa/screens/030/workflow/04-return.png)는 실제 캡처를 확인했다. 34쌍 전체 재심사는 남아 있다.

**기능 기준** — Windows Obsidian 1.13.7, MI 0.3.0, Aurora, 합성 Vault, 시험 시각 2026-12-15 09:10 고정. 명령 실행과 화면 인수는 별도로 판정한다. 아래 통과는 관찰한 경로에 한한다.

| # | 기준 | 판정 | 근거와 다음 조치 |
|---|---|---|---|
| 1 | 업무 우선순위 | 통과 | 오늘의 일지와 납기, 구조의 선택 행과 ‘이슈 추가’가 첫 화면에 보인다. 2절에서도 주 행동을 유지한다. |
| 2 | 클릭 전 정보 | 문제 | 오늘 상단·탭은 계획 5, 사이드바·상태줄은 4다. 완료 1건을 포함하는 범위가 표시되지 않는다. 4A에서 구분한다. |
| 3 | 탐색 구조 | 문제 | 왼쪽 탐색과 오른쪽 상세는 명확하다. 같은 이슈를 다른 Structure에서 보는 진입점이 없다. 2절에서 보드와 보기 모드를 구분한다. |
| 4 | 조작 비용 | 문제 | 제목 편집은 한 번이다. 날짜·요청자·수준 칩은 한 번씩 늘었다. [조작 대조표](docs/review/0.3.0-parity.md)의 단축키와 한 번 클릭 편집을 지킨다. |
| 5 | 찾기·선택 | 문제 | 실앱에서 `T-0509` 정확 검색과 빈 결과 안내는 정상이다. `T-05`에 해당하는 이슈 21개 중 6개만 표시되고 더 있다는 설명이 없다. 4C에서 다룬다. |
| 6 | 상태 예측 | 문제 | 저장 알림 문장이 8줄로 쪼개져 연결 정보 위를 덮는다. 4B에서 알림 영역을 검사한다. |
| 7 | 안전·복구 | 미검증 | 기존 [왕복·중단 시험](qa/storage.spec.ts#L158)과 주간 이동 취소 근거가 있다. 외부 Step 변경과 여러 보드에서 취소할 때의 원본 보존은 1·2절에서 확인한다. |
| 8 | 위계·밀도 | 통과 | 구조의 보통 밀도 행은 30px다. 번호·종류·제목·상태·납기가 분리되고 선택 줄에는 왼쪽 표시가 있다. 노트는 제목·서식·본문·결과표 순으로 읽힌다. 행을 일괄 확대하지 않는다. |
| 9 | 시각 일관성 | 문제 | 남색 바탕, 청록 강조, 선 아이콘, 세그먼트는 일관적이다. [월간 편집기](plugin/styles/secondary.css#L335)의 고정 치수와 상세 알림은 별도 보완한다. |
| 10 | 키보드·접근성 | 문제 | 월간 F2에 조합 키 229만 전달해도 편집기가 열린다. 셀 재생성 뒤 닫으면 포커스가 BODY로 간다. 3절에서 회귀 시험을 고정한다. |
| 11 | 대응 폭·성능 | 문제 | 보통 밀도에서 창 폭 1440/1280/1024px 순으로 선택 행 실측 폭은 748/588/632px였다. 상태·요청자·납기는 유지됐다. [열 숨김](plugin/styles/views.css#L314)은 컨테이너 기준이다. 고배율은 미확인이고 5절 성능은 미달이다. |
| 12 | 실사용 완결성 | 미검증 | [README](README.md) 첫 화면에 실앱 예시와 사용법이 있다. 격리 앱 시작 중 예외가 재현됐다. 4D 검증과 회사 PC·물리 IME·운영 승인을 따로 관리한다. |

### 실제 업무 동선과 조작 수

클릭 수는 해당 화면과 선택 대상이 준비된 상태에서 센다. 입력·저장 대기·화면 전환 시간은 제외했다. 목표 열은 승인 후 검증할 값이다.

| 작업 | 0.3.0 근거 | 후속 목표 | 미확인 범위 |
|---|---|---|---|
| 구조 제목 → 그 자리 편집 | [기존 시험](qa/workflow.spec.ts#L33) 1클릭 | 1클릭 유지 | 보드 전환 중 편집 |
| 상세 → 빠른 날짜 선택 | 0.2.1 1클릭 → 현재 2클릭. 이번 실행에서 값 버튼과 날짜 칩 확인 | 2클릭 이내 또는 상세 포커스에서 D/U → 칩 선택 | 실물 IME, 키보드만으로 복귀 |
| 상세 → 연결된 노트 열기 | [연결 목록](qa/screens/030/workflow/04-return.png)에서 대상 확인, 이번 클릭 수 미측정 | 목록에서 1클릭 | 복수 보드의 원래 선택·스크롤 복귀 |
| 보이는 보드 A → B | 현재 전환 불가 | 같은 범위 1클릭, 개인↔부서 전환 후 목록에서 선택 시 2클릭 이내 | 구현 전 |
| 오늘 남은 일과 전체 확인 | 0클릭에 서로 다른 숫자 표시 | 0클릭에 전체·남음 구분 | 완료 전환·자정 갱신 |

**설계 방향** — 상세 패널과 탐색 위치를 유지한다. 2절의 개인·부서 전환은 구조 머리줄 오른쪽, 보드 목록은 왼쪽 구조 아래에 둔다. ‘+ Structure’는 보드 목록의 보조 동작으로 두고, 본문의 주 버튼은 ‘이슈 추가’로 유지한다. 화면을 중복하는 카드와 별도 상단 메뉴는 추가하지 않는다. 오늘은 고정 리본을 유지한 채 첫 기록과 첫 납기 항목이 함께 보이는지 검사한다. 좁은 화면에서도 기존 명령과 단축키를 보존한다. 승인된 Aurora 토큰을 우선한다.

## Global Constraints

- 합성 Vault와 격리 프로필만 사용한다. 외부 통신 0, 런타임 의존성 0, 외부 플러그인 0. 실사용 Vault, 원본 프로젝트, main, 기존 ZIP·태그는 보존한다.
- 계획 승인 후 기존 Orca 담당·작업·worktree부터 확인한다. `gpt-6.2-astra` 금지. `run-wp.sh` 차단을 우회하지 않는다. 새 WP는 아직 미지정이고 [gate.sh](tools/orchestra/gate.sh)는 WP-00~23만 허용한다. 기존 번호를 임의로 재사용하지 않는다.
- 설계 추가·축소·이연·기준 변경은 [ORCA 4장](tools/orchestra/ORCA-PROMPT.md#L41)에 따라 CR과 Claude 판정, 결정 번호가 필요하다. 판정 전 기존 계약을 유지한다. 아래 보드 확장 형식은 승인용 제안이다.
- 기존 `Data.read`, `Data.commit(label, writes)`, `Data.state`, `Data.remember`를 재사용한다. 뷰의 직접 파일 쓰기, 자동 덮어쓰기, 영구 삭제를 금지한다. 외부 API·DB·서버·운영 설정 변경은 없다.
- 아래 명령은 승인 후 격리 작업본의 `plugin/`에서 실행한다. `qa/workflow.spec.ts` 등은 스크린샷 경로를 직접 지정하므로 기존 증거 폴더를 덮지 않는다. 매 변경 후 `npm.cmd run build`와 `npm.cmd test`가 성공해야 한다. WP별 검증 후 지정 파일과 WORKLOG·CURRENT만 선별해 WP당 한 커밋으로 남긴다.

## Review Focus

1. 두 사람이 같은 Step을 바꿀 때 늦게 도착한 색인이 상대방 값을 무효화하지 않아야 한다. → 1
2. 두 보드에 놓인 같은 이슈를 옮기거나 보드에서 제외해도 원본·다른 보드·일지 링크가 유지돼야 한다. → 2
3. 월간 셀이 다시 그려지거나 IME 조합 중 Esc를 눌러도 입력과 포커스가 살아 있어야 한다. → 3
4. 서식이 엉뚱한 열에 적용되거나 보조 창의 글자가 가려지면 시험이 실패해야 한다. → 4
5. 콜드 스타트와 입력이 느린 회차, 렌더러 예외 및 긴 프레임이 평균이나 재시험으로 사라지지 않아야 한다. → 5

---

## 1. 저장 충돌과 재시작을 같은 동선에서 검증

**대상** — `plugin/src/editor/ribbonInsert.ts`, `plugin/test/ribbon.test.ts`, `qa/aurora.spec.ts`, `qa/workflow.spec.ts`, `qa/storage.spec.ts`. `plugin/src/data/markdown.ts`와 `plugin/src/core/model.ts`의 파서 및 기존 Store의 쓰기 전제값 검사를 재사용한다.

- [ ] `Step 선택 중 외부 변경` 시험에서 노트 A의 선택창을 연다. 색인에는 S1을 유지하고 파일만 S2로 갱신한 뒤 S3을 고른다. 임의 대기 대신 시험용 Data 대역으로 순서를 고정한다. 기대값은 `commit 호출 0`, `mi_step === S2`, 외부 본문 바이트 보존, 재열기 안내다.
- [ ] 대조군으로 본문만 외부 수정한 경우, 같은 경로에 다른 노트 ID가 들어온 경우, 읽은 뒤 쓰기 직전 변경을 각각 시험한다. 첫 경우만 새 본문과 S3을 함께 보존한다. 재현되지 않으면 실패 가정을 폐기하고 회귀 시험만 남긴다.
- [ ] 재현 시 `ribbonInsert.ts`에 `assertNoteTarget(text: string | null, id: string, step: string): void`를 둔다. 편집기 flush 후 읽은 본문을 `splitDocument`와 `noteFromFrontmatter`로 해석한다. ID와 기존 Step을 확인하고 동일한 원문을 `expected`로 넘긴다. 충돌 시 선택값과 초안을 보존한다.
- [ ] `T-0509` 제목 한 번 클릭 수정 → 연결 노트 작성 → 일지 이동 → 구조 복귀 → 재시작을 하나로 잇는다. 이슈 ID, 본문, 일지 링크 1개, 선택 행을 확인한다. 저장 중단 후 명시적 재생을 두 번 요청해 중복이 없음을 검사한다.
- [ ] `npm.cmd run qa -- workflow.spec.ts storage.spec.ts aurora.spec.ts -g "S4 S7|S16/S17|Aurora insertion|Step 선택"` 실행. 기존 정상 왕복과 신규 충돌 사례 모두 통과한 증거를 저장한다.

## 2. 복수 Structure를 독립적으로 저장하고 복원

**대상** — `plugin/src/core/structure/{definitions,tree,move}.ts`, `plugin/src/contract.ts`, `plugin/src/data/workspace.ts`, `plugin/src/views/{structure,navigator}.ts`, `plugin/styles/structure-extra.css`, `plugin/test/structure-core.test.ts`, `qa/tree011.spec.ts`, `qa/workflow.spec.ts`. 새 시안 후보는 `design/aurora/structure-boards.html`이다.

- [ ] **먼저 설계 판정**. 개인/부서 전환, 각각의 목록과 추가 버튼, 이슈 불러오기, 보드에서 제외와 원본 휴지통 구분을 같은 Aurora 토큰으로 시안화한다. ‘부서’는 합성 로컬 구분으로 명시한다. 실제 공유 권한이나 서버 동기화를 제공한다고 표시하지 않는다.
- [ ] CR에 저장 형식을 제안한다. 기존 `default.json`은 전체 이슈 보기로 유지한다. 신규 `boards/<id>.json`은 기존 `name, placements`에 `scope: 'personal' | 'department'`, `issueIds: string[]`를 추가한다. 이름 변경과 무관한 ID를 쓰고 파일명에 표시명을 넣지 않는다. 목록은 데이터 계층에서 보드 파일을 열거하고, 마지막 보드와 접힘·선택·열·필터는 상태 파일에 보드 ID별로 둔다. 필드 정의와 이슈 값은 공유한다.
- [ ] 승인 후 `Data.listBoardIds(): Promise<string[]>`를 데이터 계층에 추가한다. `boardPath(id: string): string`, `issuesForBoard(issues: Iterable<Issue>, board: Board): Issue[]`를 순수 함수로 시험한다. 멤버 목록 없음은 기존 전체 보기, 빈 배열은 0행이다. 다른 보드의 부모는 현 보드에서 최상위로 표시한다. 경로 이탈, 중복 ID, 순환 이동은 거부한다.
- [ ] `docs/architecture.md`에 승인된 형식과 구버전 읽기 규칙을 반영한다. 합성 구버전 보드와 상태 파일 복사본으로 dry run → 변환 → 재실행 → 백업 복원을 검증한다. 기존 ID·배치·접힘 유지, 두 번째 변환 변경 0건, 복원 후 원본 해시 일치를 요구한다.
- [ ] 개인 A·B와 부서 C를 만들고 A·C에만 같은 이슈를 불러온다. 기존 단일 보드에서 이 시험이 실패함을 기록한다. ID별 경로와 상태를 연결하고 늦게 도착한 A 읽기 결과가 현재 C를 교체하지 않도록 요청 순서를 검사한다.
- [ ] A에서 가운데·위·아래 드롭 후 C의 배치와 이슈 원본 해시가 같은지 검사한다. 제목·상태·중요도는 한 번 클릭해 수정하고 A와 C에 반영되는지 확인한다. 아이콘·색·사용자 필드, 키보드 이동, 취소·재실행, 보드 제외 후 원본 보존을 확인한다. 보드 파일 충돌 시 새 배치를 덮어쓰지 않는다.
- [ ] C에서 노트와 일지를 열고 재시작한다. 선택한 C, 각 보드의 접힘·열·필터, 공통 이슈와 연결 노트가 복원돼야 한다. 제품·Step 없는 이슈도 같은 시험을 통과해야 한다.
- [ ] `npm.cmd run qa -- tree011.spec.ts workflow.spec.ts note-tree.spec.ts` 실행. 기존 3보기와 MI·기본 탐색기 동작 유지, 1,000행 첫 렌더 ≤150ms, 920/700px 열 규칙까지 확인한다. 기존 파일은 읽기만 해도 바뀌는 일이 없어야 한다.

## 3. 월간 일지 편집과 한글 입력

**대상** — `plugin/src/views/month.ts`, `plugin/styles/secondary.css`, `plugin/src/editor/LineEditor.ts`, `qa/aurora.spec.ts`.

**재현 완료** — 라이트·보통, 12/14 셀의 편집 표시는 `SPAN`, tabIndex −1, 높이 20px였다. 합성 F2에 keyCode 229와 isComposing=false를 전달하니 편집기가 열렸다. 주말 토글 → 닫기 후 활성 요소는 BODY였다. [기존 셀을 저장한 콜백](plugin/src/views/month.ts#L57)과 [그리드 재작성](plugin/src/views/month.ts#L123)을 함께 확인했다. 실물 IME의 조합 손실 여부는 미확인이다.

- [ ] `월간 조합키와 셀 재생성` 시험에서 날짜 열기와 편집을 별도 버튼으로 찾고 각각 Tab·Enter로 실행한다. `isComposing=true`와 `keyCode=229` 단독 조건에서 F2·Esc가 편집 상태를 바꾸지 않아야 한다.
- [ ] 평일 편집 중 주말 표시를 바꿔 그리드를 다시 그린다. 닫으면 같은 날짜의 새 셀로 포커스가 돌아가야 한다. 주말 셀을 숨길 때는 저장 성공 후 주말 버튼으로 복귀하고, 충돌하면 편집기와 입력을 유지한다.
- [ ] `renderMonth`에서 날짜와 편집 버튼을 형제로 배치한다. 이벤트 위임과 드롭의 `data-day` 규칙을 유지한다. 기존 `flushEditor(host): Promise<boolean>` 결과를 기다리고 포커스는 날짜 키로 다시 찾는다. 치수는 기존 토큰을 사용한다.
- [ ] `npm.cmd run qa -- aurora.spec.ts editor011.spec.ts journal011.spec.ts -g "calendar|월간|IME|일지"` 실행. F2, 닫기, 날짜 확대, 조합 확정, 주간 이동 후 파일과 화면을 비교한다. 실물 한글 키보드는 별도 미검증으로 남긴다.

## 4. 리본 결과와 시안 대조를 강화

### 4A. 오늘 계획의 전체·남음 구분 · P1 · 작업량 작음

[오늘 탭](plugin/src/views/today.ts#L203)은 완료 포함, [상태줄](plugin/src/views/statusbar.ts#L5)과 [왼쪽 탐색](plugin/src/views/navigator.ts#L35)은 미완료를 센다. [UX 3장](docs/ux.md#L34)도 오늘 계획에 완료를 포함한다. 시안에도 같은 혼동이 있어 라벨 변경은 CR 대상이다.

- [ ] `plugin/src/views/statusbar.ts`의 공통 집계에서 전체와 미완료를 분리해 오늘과 탐색이 함께 사용하도록 제안한다. 상단 ‘계획 5’, 탭 ‘오늘 계획 5’, 상태줄 ‘오늘 남음 4’, 탐색 숫자에 ‘미완료 4건’ 접근성 이름을 제안한다. 숫자만 일괄 통일하면 미완료 정보가 사라진다.
- [ ] `qa/aurora.spec.ts`에서 완료 전환 시 전체 5 유지·남음 4→3, 취소 시 4 복원, 날짜 변경·0건·재시작을 검증한다. 지남과 임박 집계가 바뀌지 않아야 한다.

### 4B. 되돌리기 알림의 가독성 · P1 · 작업량 작음

다크·촘촘 1440×900, 300px 상세에서 납기 변경으로 재현했다. [상세 저장](plugin/src/views/inspector.ts#L403) → [상세 내부에 알림 추가](plugin/src/views/structure.ts#L64) → [고정 위치와 자동 너비](plugin/styles/views.css#L303) 순이다. 알림 150×168px 안에서 버튼 91px, 문구 19px로 8줄이었다. 실행 중 너비만 `max-content`로 바꾸면 236×42px에 한 줄이 됐고 원복하면 8줄로 돌아왔다. 이 조작은 시험 창에만 적용했다.

- [ ] 먼저 `qa/aurora.spec.ts`에서 알림이 떠 있는 동안 문구 줄 수·버튼 영역·패널 경계·클릭 가능 여부를 검사한다. 같은 조건의 짧은 저장 문구는 한 줄, 긴 이동 안내는 자연스러운 줄바꿈과 버튼 전체 노출이 목표다.
- [ ] `plugin/styles/aurora.css`의 상세 알림에 내용 기준 너비와 패널 안쪽 최대 폭을 함께 적용한다. 버튼은 줄이지 않는다. 1024/1280/1440px에서 각각 확인하고 기존 5초 표시, 다음 쓰기 시 이전 취소 만료, 키보드 실행과 원본 복원을 유지한다.

### 4C. 검색 결과 범위 안내 · P1 · 작업량 중간

[팔레트](plugin/src/views/palette.ts#L70)는 명령 8개, 이슈 6개, Step 6개, 노트 4개에 도달하면 그룹별 탐색을 멈춘다. 부분 일치가 많으면 목록을 끝까지 내려도 나머지를 볼 수 없다.

- [ ] 승인용 시안에 그룹별 ‘더 보기’를 제안한다. 한 건 더 탐색해 뒤에 결과가 있음을 확인한 경우만 표시한다. 실제 총수를 계산하지 않았다면 추정 총수를 쓰지 않는다. 정확한 ID는 먼저 노출한다.
- [ ] `qa/aurora.spec.ts`와 `qa/perf011.spec.ts`에서 부분 일치 21건의 끝 항목까지 키보드로 도달, 정확 검색, 한글·공백 복합어, 검색 결과 없음·색인 중·오류 상태 구별, Esc 원위치 복귀와 기존 대량 검색 기준을 검사한다.

### 4D. 앱 시작 예외와 상세 편집 결과 분리 · P0 조사 · 작업량 미정

최초 `Aurora detail|Aurora settings|Aurora calendar` 중 설정·달력은 통과했다. 상세는 날짜·납기·요청자 파일 검사를 마친 뒤 [오류 배열 검사](qa/auroraHarness.ts#L72)에서 실패했다. 상세만 3회 추가 실행해 1회 실패, 2회 통과했다. **상세 총 4회 중 2회 실패**이며 실패한 각 회차에 `illegal access` 4건이 있었다. 기록된 외부 요청은 0건이다.

추가 실패 회차의 Playwright 추적에서 설정 창 닫기 시작 3,476ms, 예외 3,564~3,566ms, 첫 구조 클릭 시작 3,650ms였다. 이 회차의 예외는 상세 조작보다 빨랐다. 설정 창·호스트·플러그인 중 원인 주체는 미확정이다. [초기 실패 화면](qa/.tmp/premium-fb9e2c22083d40a78a0856530d26d3d7/aurora-Aurora-detail-·-D-U-R-date-and-requester-persistence/failure.png)은 로컬 임시 증거이며 정리 시 사라질 수 있다.

- [ ] `qa/harness.ts`와 `qa/auroraHarness.ts`에서 신뢰 전부터 창별 pageerror·오류 스택·창 종료·첫 그리기·첫 사용자 입력을 같은 시간축에 남긴다. 동일 프로필 조건으로 자동 설정 창 닫기 유무를 비교한 뒤 플러그인 비활성 대조군을 분리한다.
- [ ] `npm.cmd run qa -- aurora.spec.ts -g "Aurora detail" --repeat-each=3 --trace=retain-on-failure`로 재현한다. 첫 실패를 보존한다. 원인 확인 전 오류 무시·대기시간 연장·재시도 성공으로 종결하지 않는다.

### 4E. 화면과 명령 공통 인수

**대상** — `plugin/src/core/ribbon.ts`, `plugin/test/ribbon.test.ts`, `qa/aurora.spec.ts`, `qa/aurora-table.spec.ts`, `qa/aurora-secondary.spec.ts`, `qa/auroraHarness.ts`, [조작 대조표](docs/review/0.3.0-parity.md), [화면 34쌍](docs/review/0.3.0-visual.md).

- [ ] 명령 ID 70개에 각각 기대 결과를 연결한다. 문서 변경은 선택 범위·저장값·취소·다시 실행, 파일 생성은 경로와 링크, 보기와 팝오버는 화면 상태와 업무 파일 불변을 검증한다. 표·차트는 기존 별도 시험에 연결한다. 누락·중복 ID는 0개여야 한다.
- [ ] 선택이 없으면 현재 줄 전체, 선택이 있으면 선택 구간에만 적용되는지 검사한다. 커서 이동 후 토글의 `aria-pressed`, 단축키 툴팁, 명령 팔레트 등록을 대조한다. 표 포커스를 뺄 때 문맥 탭이 사라지고 접힌 리본에서는 선택 띠가 표시돼야 한다.
- [ ] `savedRoundTrip`에 `assertAfter: (before: string, after: string) => void`를 전달한다. 18pt 적용, 선택한 색, 두 단 중 대상 열, 다른 열 불변을 먼저 확인한다. 잘못된 열을 바꾸는 음성 대조군에서 실패해야 한다. Step 등 작업공간 이력과 편집기 리본 이력은 포커스별로 구별한다.
- [ ] 주요 198건과 보조 270건에 같은 검사기를 적용한다. 실제 열린 모달·팔레트·편집기를 검사 루트로 정한다. 1024/1280/1440px × 다크·라이트 × 밀도 3단에서 잘림·겹침 0, 본문·보조·메타 대비 ≥4.5:1. 반투명·그라데이션으로 자동 계산이 불확실하면 실제 캡처에서 배경을 대조하고 미판정으로 구별한다.
- [ ] 100/125/150% Windows 배율에서 긴 한글 제목과 요청자, 열림·닫힘, 저장 중·충돌·비활성 상태를 표본 검사한다. 포커스 경계 대비 3:1을 검토 목표로 삼고, Tab 순서와 팝오버 종료 후 원위치, 동작 축소 설정을 확인한다. 창 폭과 실제 패널 폭은 따로 기록한다.
- [ ] `npm.cmd run qa -- aurora.spec.ts aurora-table.spec.ts aurora-secondary.spec.ts` 실행. 720/900px 경계, 접힘 재시작, 상세 D·U·R·L, 축소 동작 설정, Graphite 복귀를 확인한다. 오류 발생 시 화면·행동·스택·회차를 남긴다. 이전 `illegal access`의 원인은 미확정이다.
- [ ] 동일한 탭·선택·시간으로 1440×900 실제 캡처와 시안을 짝지어 차이를 기록한다. 오늘 고정 리본은 B.1대로 유지한다. [CR-025](docs/change-requests/CR-025-aurora-visual.md) 판정 전 E.3은 보류한다. 승인되지 않은 차이가 0건일 때만 통과한다.

## 5. 성능 병목을 측정하고 같은 빌드로 다시 판정

**대상** — `qa/perf011.spec.ts`, `plugin/src/main.ts`, `plugin/src/data/workspace.ts`, `plugin/src/host.ts`, `plugin/src/views/navigator.ts`. 병목 확인 전 제품 최적화는 확정하지 않는다.

| 최종 빌드의 기존 측정 | 블러 끔 | 블러 켬 | 해석 |
|---|---:|---:|---|
| 오늘 입력 1차 p95 | 58.4ms | 170.9ms | 16ms 초과 각각 5/30, 8/30. 증가 112.5ms |
| 오늘 입력 재시험 p95 | 17.6ms | 12.5ms | 16ms 초과 각각 2/30, 1/30. 첫 실패를 유지한다 |
| 구조 스크롤 1차 / 재시험 p95 | 19.03 / 10.19ms | 10.10 / 10.08ms | 10프레임씩 평균한 표본이다. 개별 프레임 지연은 별도 확인한다 |

- [ ] `qa/perf011.spec.ts:21–37`에서 플러그인 3파일과 Aurora 테마 2파일을 함께 고정하고 해시를 기록한다. 실제 리본·사이드바의 계산된 블러 상태도 기록한다. 입력·스크롤과 콜드 시험은 각각 독립 실행한다.
- [ ] `onload → layout ready → createData → ensureSideLeaf → 실제 구조 버튼 표시` 시점을 기록한다. [초기 색인 순회](plugin/src/data/workspace.ts#L158)와 후속 reconcile, 렌더 횟수, 긴 작업을 분리한다. 중복 순회가 입증되면 중복 처리만 줄인다. 빈 껍데기를 먼저 그리거나 색인 완성 전 편집을 허용해 수치를 맞추지 않는다.
- [ ] 기존 10프레임 평균과 개별 300프레임 간격을 함께 보관한다. 입력 중에는 키 이벤트, 본문 반영, 다음 프레임을 기록한다. 원인 추적용 프로파일과 최종 판정용 실행은 분리한다.
- [ ] 격리 PC에서 아래 명령을 실행한다. 새 볼트 6,000문서, 오늘 1,000줄, 구조 1,000행, 각 조건 30회다. 별도 앱 시험을 동시에 돌리지 않는다.

```powershell
$previousBlur = $env:MI_QA_BLUR
try {
  foreach ($suite in @('B8 cold', 'Aurora F')) {
    foreach ($mode in @('off', 'on')) {
      $env:MI_QA_BLUR = $mode
      $output = '../qa/.tmp/' + [guid]::NewGuid().ToString('N')
      npm.cmd run qa -- perf011.spec.ts -g $suite --output $output
      Write-Output "$suite $mode exit=$LASTEXITCODE $output"
    }
  }
} finally {
  $env:MI_QA_BLUR = $previousBlur
}
```

- [ ] 각 종료 코드와 원표본을 확인한다. 하나라도 비정상 종료·누락이면 전체 통과로 계산하지 않는다. 각 30개를 오름차순 정렬한 29번째 값으로 p95를 계산한다. O-26 ≤1,000ms, 입력 ≤16ms 및 켬−끔 ≤8ms, 구조 60fps 기준을 모두 적용한다. 필수 사이드바·리본 블러를 유지한다. [CR-026](docs/change-requests/CR-026-aurora-perf.md)은 아직 대기다.

## 마지막 판정과 복귀

- [ ] 기존 0.2.1 → 0.3.0 → 0.2.1 격리 복귀 근거는 재사용한다. 후속 후보가 생기면 별도 합성 복사본에서 0.3.0 → 후보 → 0.3.0을 검증한다. 시작 전 플러그인·테마·설정·보드·업무 파일 해시를 남기고 후보에서 작성한 내용도 별도 보존한다. 복귀 시 이전 버전이 읽지 못하는 신규 보드를 삭제하지 않는다.
- [ ] 후보 SHA별 최초 실패, 재시험, 미실행, 원본 보존, 복원 결과를 분리한다. [CR-022~024](docs/CURRENT.md)는 이관과 파서 판정으로 유지한다. 오너 승인 없이 실데이터 연결, 회사 PC 설치, 외부 배포, 원격 push를 진행하지 않는다.

**권고 순서** — 1번 저장 안전성과 4D 시작 예외를 먼저 재현하고, 2번 복수 Structure와 5번 성능의 첫 측정 조건을 고정한다. 3번 월간 입력과 4B 알림은 기존 동작을 지키는 보완이다. 2번 저장 계약·화면, 4A 문구, 4C 검색 확장은 설계 판정을 거친다. 부서 서버 선택은 로컬 보드 검증과 독립적이다. 이번 변경은 검토 계획에 한정한다.
