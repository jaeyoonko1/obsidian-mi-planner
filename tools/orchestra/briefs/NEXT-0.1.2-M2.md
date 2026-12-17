# 후속 지시서 — 0.1.2 마감 + M2 1차 (Claude 작성, 2026-12-15)

먼저 이 저장소의 `AGENTS.md`와 `tools/orchestra/ORCA-PROMPT.md`의 0장(절대 규칙)을 다시 읽는다. 이 지시서는 그 규칙 위에 얹는다. 이 지시서와 설계 문서가 다르면 설계 문서가 이긴다. 변경이 필요하면 CR을 낸다.

**목표:** 사용자가 베타 테스트를 시작하기 전에 0.1.2(M1 인수 마감 + MI_Planner 가져오기)를 배포한다. 이어서 M2 1차(노트 Excel 표 편집, 두 단 편집, HTML 페이지, 평가 현황판)를 0.2.0-beta로 배포한다. 단계마다 멈추지 않고 배포까지 간다.

---

## 0. 절대 규칙 (재확인)

1. **`gpt-6.2-astra`만 금지다.** 하위 작업·재시도 포함. 구현은 `gpt-6.2-sol`, 총괄·검토는 다른 모델(예: `gpt-6.3-astra`)을 써도 된다. `tools/orchestra/run-wp.sh`의 6.2-astra 차단을 지우거나 우회하지 않는다.
2. **덜하기 금지.** 아래 "만들 것"과 각 항목의 MI_Planner 원본 기능 중 하나라도 빼거나 줄이거나 "다음 버전"으로 미루려면 먼저 CR을 낸다. CR 판정 전에는 설계안대로 구현하고, 막히면 다른 항목으로 넘어간다. 인수 기준·표본 수·성능 상한을 낮추는 것도 CR 대상이다.
3. **CR 절차.** `docs/change-requests/CR-nnn-<제목>.md`에 무엇을, 왜, 대안, 영향을 적고 `docs/CURRENT.md` "막힌 것"에 링크한다. Claude 판정 전에는 승인으로 기록하지 않는다.
4. **원본 보호.** `<참고 저장소: MI_Planner>`는 읽기 전용이다. 실제 회사 데이터는 쓰지 않는다. 시험은 합성 데이터로만 한다.
5. **기존 배포본 보존.** `release/MI-Planner-0.1.0.zip`과 `0.1.1.zip`, 태그 v0.1.0·v0.1.1은 건드리지 않는다.
6. 새 런타임 의존성과 외부 네트워크를 쓰지 않는다. 기존 설계 결정(O-01~O-26)을 지킨다.

---

## 1단계 — 정리 (먼저, 짧게)

1. **Claude 변경분 커밋.** 작업 트리에 있는 다음 변경을 내용 수정 없이 `[CLAUDE] 설계 반영: CR-001 판정(O-26), O-24·O-25, 가져오기 스크립트, ORCA-PROMPT` 하나로 커밋한다.
   - `docs/decisions.md`, `docs/spec.md`, `docs/change-requests/CR-001-cold-start.md`, `docs/CURRENT.md`, `docs/WORKLOG.md`
   - `tools/migrate/`, `tools/orchestra/ORCA-PROMPT.md`, `tools/orchestra/briefs/`
2. `.tmp-migrate/`, `.tmp-migrate2/`를 지우고 `.gitignore`에 `.tmp-*/`를 더한다.
3. **`docs/CURRENT.md` 정리.** "아래는 통합 전 이력" 아래의 낡은 WP-00 상태를 `docs/archive/CURRENT-history.md`로 옮긴다. 맨 위에는 지금 상태만 남긴다.

## 2단계 — 0.1.2: M1 인수 마감

### A. CR-001 반영 (O-26)

- `qa/perf011.spec.ts`에 단언을 더한다: **플러그인 onload → MI 사이드바 첫 렌더 p95 ≤ 1000ms**, 30회.
- 앱 시작부터 잰 전체 시간은 참고값으로 계속 기록한다.
- `docs/spec.md` 8장 성능표 기준으로 9개 항목을 다시 판정해 `docs/review/0.1.2.md`에 적는다.
- 1초를 넘으면 원인(구간별 시간)을 찾아 고친다. 기준은 낮추지 않는다.

### B. 단위 테스트 불일치

- `docs/CURRENT.md`에는 "통과 88, 실패 1(WP-02의 9,549행 파싱 150ms)"으로 적혀 있다. `docs/review/0.1.1.md`에는 "93 통과, 실패 0"으로 적혀 있다. 어느 쪽이 맞는지 같은 커밋에서 다시 돌려 확정한다.
- 실패가 있으면 파서를 고쳐 150ms 안에 들게 한다. 시험 PC 편차가 원인이면 30회 중앙값과 p95를 모두 기록하고 CR을 낸다. 상한은 그대로 둔다.

### C. MI_Planner 가져오기 연결

`tools/migrate/mi_planner_to_obsidian.py`는 Claude가 만들었다. 출력 형식은 고치지 말고, 고쳐야 하면 CR을 낸다. 버그 수정은 해도 되며, 무엇을 고쳤는지 WORKLOG에 적는다.

1. **합성 원본 픽스처**를 만든다: `qa/fixtures/mi_planner_src/`. 다음을 모두 포함한다.
   - SQLite: 수준 4단, 사용자 정의 필드(choice·multi·date·person), 부모-자식 3단, 상태 4종, 표시 star·urgent.
   - 일지: 월 파일 2개, `→ 할일 #n` 링크(없는 번호 1개 포함), 들여쓴 줄, 이미지 2개(`{width=…}` 포함).
   - 노트: 3단 트리, 제목 중복, 표·보드·HTML 페이지 각 1개, `.trash` 1개.
2. **QA 시험**을 만든다: `qa/migrate.spec.ts`. 순서는 다음과 같다.
   1. 픽스처를 빈 임시 볼트로 가져온다.
   2. 격리 Obsidian에서 연다.
   3. 이슈 수·계층·필드 값·일지 링크 클릭 이동·노트 트리 순서·이미지 표시를 단언한다.
   4. 두 번째 실행이 "새로 0"인지 확인한다.
   5. Obsidian에서 이슈 하나를 고친 뒤 다시 실행했을 때 "다름(건너뜀) 1"이 나오고 파일이 그대로인지 확인한다.
3. **명령 추가.** 플러그인 설정에 "MI_Planner에서 가져오기" 안내를 둔다. 그 안에 README로 가는 링크와, 명령줄을 복사하는 버튼을 넣는다. 플러그인 안에서 Python을 실행하지는 않는다.

### D. 0.1.2 배포

`ORCA-PROMPT.md` 7장 절차를 그대로 따른다: zip, 격리 설치 검증, SHA-256, 태그 v0.1.2, 릴리스 노트, `docs/review/release-0.1.2.md`.

- `README.md` 맨 위에 "MI_Planner에서 옮기기" 절을 더한다. 번호별 사용법을 쓰고, 합성 데이터로 가져온 실제 실행 스크린샷을 넣는다.
- `docs/review/stage-0.1.2.md`를 남기고 3단계로 넘어간다.

---

## 3단계 — M2 1차 (0.2.0-beta)

### 공통 원칙 (모든 M2 WP)

- **기준은 MI_Planner 동작이다.** 각 WP에 적힌 MI_Planner 원본 파일(읽기 전용)의 기능을 하나도 빠짐없이 표로 뽑는다: `docs/m2/WP-2x-parity.md`. 열은 기능 / 원본 위치 / 플러그인 구현 위치 / 시험 / 상태. 모든 행이 "구현+시험"이 되어야 인수다. 빼려면 CR을 낸다.
- **설계 먼저.** 구현 전에 `docs/m2/WP-2x-design.md` 한 장을 쓴다.
  - 저장 형식: Markdown 원본 유지. 기존 `excelBlock`·`columns` 문법과 호환되어야 하고, 보기 전용 0.1.x 파일이 그대로 열려야 한다.
  - 화면, 키보드, 되돌리기, 성능 상한.
  - 그 뒤 바로 구현한다. 설계가 `docs/spec.md`·`docs/ux.md`와 다르면 CR을 낸다.
- **화면은 MI Graphite 토큰(`--mi-*`)과 밀도 3단을 쓴다.** 라이트·다크 둘 다 만든다. 시안이 없는 화면은 먼저 `design/m2/<화면>.html` 정적 시안을 만든다. 그 시안과 실제 실행 스크린샷을 나란히 `docs/m2/WP-2x-visual.md`에 둔다.
- **되돌리기.** 모든 편집은 Ctrl+Z / Ctrl+Shift+Z로 되돌릴 수 있어야 한다.
- **쓰기 경로.** 파일 쓰기는 기존 Store 경로(`vault.process`, O-21의 묶음 쓰기)만 쓴다.
- **완료 정의.** 각 WP는 `docs/work-packages.md`의 완료 정의를 따르고, 거기에 parity 표 100%를 더한다. 끝나면 `docs/review/WP-2x.md`를 쓴다. `docs/work-packages.md`에 M2 절을 더해 WP-20~23을 기록한다.

### WP-20 노트 Excel 표 편집 · L

- **원본:** `web/js/note-table.js`, `note-table-model.js`, `note-table-range.js`, `note-excel.js`, `excel-table-block.js`, `excel-chart-block.js`, `excel-chart-data.js`, `paste-excel.js`, `docs/V012-EXCEL.md`.
- **최소 범위** (spec 12장): 범위 선택(마우스·Shift+화살표), 행·열 삽입·삭제, 정렬, 열 너비 끌기, 자동 맞춤, 잘라내기·복사·붙여넣기(Excel에서 붙여넣기 포함), Enter·Tab 이동, F2 편집.
- 원본에 있는 그 밖의 기능(차트 블록 등)도 parity 표에 넣어 모두 구현한다.
- **성능:** 1,000행×20열 표에서 셀 편집 반영 p95 ≤ 50ms, 저장은 O-21 묶음 쓰기를 따른다.

### WP-21 두 단 나누기 편집 · M

- **원본:** `note-columns.js`, `note-column-layout.js`.
- `<!-- column -->`·`<!-- row -->` 단을 만들고 지우고 너비를 조절한다. 단 사이에서 줄을 옮기고, 키보드로 단 사이를 이동한다.
- 줄 편집기(WP-06)의 모든 기능이 각 단 안에서 그대로 동작해야 한다.

### WP-22 HTML 페이지 · M

- **원본:** `htmlpage.js`.
- 샌드박스 iframe을 쓴다: 스크립트는 원본 옵션 그대로, 외부 요청은 차단한다.
- 노트 트리에 HTML 페이지 종류를 더하고, 보기·원본 편집 전환을 넣는다.
- **가져오기 확장:** 이 WP가 끝나면 `tools/migrate`에서 `type: html` 페이지와(WP-20 완료 후) `type: table` 페이지를 보관 대신 실제 노트로 옮기도록 확장한다. 이것은 출력 형식 추가이므로 CR을 하나 내고 바로 구현하되, 판정 전에는 기본값을 꺼 둔다(`--pages-v2`).

### WP-23 평가 현황판 · L

- **원본:** `eval-board.js`, `eval-board-model.js`, `eval-entity*.js`, `eval-menu.js`, `eval-panel.js`, `eval-select-model.js`, `eval-template*.js`, `eval-wait-model.js`, `evaluation-input.js`, `evaluations.js`. 오늘 화면에 걸린 부분(`today.js`)도 포함한다.
- 기능: 설비 × Lot·웨이퍼 단계 격자, 대기 시간(검사 대기 > Review 대기 순서로 눈에 띄게), 일괄 변경, 템플릿, Excel 내보내기, 오늘 화면 연동.
- **저장 형식은 설계 문서에서 정한다.** 후보는 TSV 분리 저장(O-22 방식 재사용)이다. 원본 DB 스키마를 parity 표에 대응시킨다.
- **가져오기:** 기존 MI_Planner 평가 데이터를 옮기는 기능을 `tools/migrate`에 `--evals` 옵션으로 더한다(기본은 꺼 둠, CR 필요).
- **성능:** 설비 50 × Lot 200 격자에서 첫 표시 p95 ≤ 300ms, 일괄 변경 100칸 ≤ 200ms.

### 0.2.0-beta 배포

- 2단계 D와 같은 절차로 배포한다. 태그는 v0.2.0-beta.
- 릴리스 노트 맨 위에 "베타: M2 1차 기능, 0.1.2에서 업데이트 가능, 되돌리기 방법"을 적는다.
- **0.1.2 → 0.2.0-beta 업데이트와 복귀**를 격리 환경에서 시험한다. 0.1.x 볼트가 깨지지 않아야 한다.

---

## 4. 보고 (멈추지 않는다)

- 단계가 끝날 때마다 `docs/review/stage-*.md`를 남긴다. 내용: 한 일, 테스트(실행/미실행 구분), 스크린샷, 설계와 다른 점, 열린 CR, 남은 위험.
- 마지막에 `docs/review/FINAL-0.2.0-beta.md`를 쓴다. 각 WP의 parity 표 요약(행 수/완료 수), 성능표, 열린 CR 목록, 사용자가 직접 확인할 것(물리 한글 IME, 회사 PC, 실사용 프로필)을 담는다.
- **중단 조건은 다음 셋뿐이다.** 그 밖에는 CR을 남기고 다음 항목으로 진행한다.
  - `gpt-6.2-astra` 외에는 실행할 방법이 없을 때.
  - 원본(`MI_Planner`)이나 배포본을 수정해야만 진행할 수 있을 때.
  - 같은 gate 실패가 3회 반복될 때.
