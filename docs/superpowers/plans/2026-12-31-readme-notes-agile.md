# README 무게 바꾸기 (WP-83) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement your task. Steps use checkbox syntax. Codex writes the files and does not commit; Claude captures screenshots in the real app, reviews and commits.

**Goal:** README가 노트 편집과 이슈 관리(칸반·구조·일지)를 중심으로 소개하고, PowerPoint는 부가기능 한 항목으로 내려간다.

**Architecture:** `README.md`와 `README.en.md`를 같은 순서로 다시 배열한다. 따로 있던 기능 목록과 스크린샷 표는 각 기능 절에 합쳐 없앤다. 캡처 시험은 두 곳만 고치고 화면은 0.8.19 실제 앱으로 다시 찍는다.

**Tech Stack:** Markdown, 기존 Playwright 캡처 시험(`qa/readme-screens.spec.ts`).

**Spec:** 사용자 요청(2026-12-31): "ponytail로 코드랑 리드미 정리, PPT는 그냥 부가기능이고 메인은 노트 편집 편하게, 지라 같은 agile도 쓰고."

## Global Constraints

- 사용법 사실을 지우지 않는다. 같은 말을 두 번 하는 곳만 하나로 합친다.
- 설치는 첫 화면 바로 아래에 둔다(이전 사용자 요청).
- 새 기능을 지어내지 않는다. 문장은 지금 README나 `plugin/src`의 실제 문구·동작에 근거한다.
- 합성 DEMO 데이터만 쓴다. 절대경로, 회사 정보, 새 의존성 없음.
- 시험이 읽는 문구를 유지한다: `workspace-regressions`(README.md의 단축키 표기), `loop4-n`(두 README의 PPT 끌어 넣기 문구 3개), `loop1-c`(README.md에 `마감일`, `하기로 한 날`, `계획일`, `오늘 계획` 금지). 시험은 고치지 않는다.
- 한국어는 짧은 평서문. 영어판은 한국어 UI 문구를 굵게 쓰고 괄호에 영어 뜻을 단다.

## Review Focus

1. 외부에서 `#설치`, `#install`, `#faq`로 들어오는 링크가 계속 맞아야 한다.
2. 접힌 PPT 절 안의 그림과 번호 목록이 GitHub에서 제대로 렌더돼야 한다(`<summary>` 뒤 빈 줄).
3. 영어판에 빠져 있던 내용(AI 도구 연결, 단축키, 일반 표/Excel 표, 일지의 창)이 한국어판과 같아야 한다.
4. 옛 화면(예전 사이드바)이 하나도 남지 않아야 한다.
5. 그림에 툴팁이나 알림이 찍히지 않아야 한다.

---

### Task 1 (Codex): 두 README와 캡처 시험

**Files:** Modify `README.md`, `README.en.md`, `qa/readme-screens.spec.ts`

- [ ] **Step 1: 머리말.** 첫 문장: "Obsidian에서 노트를 편하게 쓰고, 쓰던 자리에서 이슈를 만들어 칸반·구조·일지로 관리합니다." 대표 그림은 `design/screens/04-노트-다크.png`. 링크 줄: 한국어 · English · 설치 · 노트 편집 · 이슈 관리 · 일지 · FAQ. PowerPoint는 첫 문장과 링크 줄에 없다.
- [ ] **Step 2: 절 순서.** `설치`(내용 그대로) → `처음 5분` → `노트 편집` → `이슈 관리` → `일지` → `제품 Plan` → `찾기와 단축키` → `부가기능` → `화면 설정` → `샘플 데이터` → `개인정보 보호` → `FAQ` → `로드맵` → `기여하기` → `라이선스`. 영어판: Install, Quick start, Edit notes, Manage issues, Journal, Product Plan, Search and shortcuts, Extras, Appearance, 이후 동일.
- [ ] **Step 3: 처음 5분.** 노트에서 시작한다: ① 노트를 만들고 `/`로 삽입 메뉴 ② `Alt+I`로 이슈 연결 또는 만들기 ③ 칸반에서 카드 옮기기 ④ 일지 줄에서 `Ctrl+Shift+Enter` ⑤ `Ctrl+K`로 다시 찾기. 지금 절의 구조와 Plan 조작 설명은 해당 절로 옮긴다.
- [ ] **Step 4: 노트 편집.** 번호 목록 5~7개: 하위 노트와 트리, `/` 메뉴와 서식, 줄 끌기, 일반 표와 Excel 표, 단, `[[` 링크와 `Ctrl+F`, 노트에서 이슈 연결. 목차·수식·언급한 곳은 `plugin/src`에서 확인되면 한 줄로 넣는다.
- [ ] **Step 5: 이슈 관리.** 하위 제목 `칸반`(08 그림), `구조`(02 그림), `이슈 검색`(09 그림, 고급 검색 예시와 연산자 표 포함). 바로 입력, 하위 이슈, 담당자, 라벨을 앞부분에 둔다. Jira 연동이 없다는 문장은 유지한다. 키보드 이동과 설정 복구는 접힌 채로 둔다.
- [ ] **Step 6: 일지.** 05, 07, 10, 11 그림을 2×2 표로 모으고 지금 사용법 5개를 유지한다. `제품 Plan`은 03 그림과 가져오기·연결 설명.
- [ ] **Step 7: 부가기능.** 하위 제목 `PowerPoint`는 한 줄 소개 뒤 `<details>` 안에 12 그림, 사용법 6개, 제한 사항을 그대로 둔다. `HTML과 파일 끌어 넣기`, `AI 도구 연결`, `새 버전 알림`도 여기 둔다. AI 서버 전송 경고는 접지 않는다.
- [ ] **Step 8: 기능 목록과 스크린샷 절 삭제.** 각 항목이 새 절에 있는지 하나씩 대조한 뒤 지운다. 옮긴 위치를 보고서에 표로 남긴다.
- [ ] **Step 9: 캡처 시험.** `02-구조-다크` 앞의 `openInspectorDock`과 `issued(p)` 기대를 빼고, 선택 행이 보이는지만 확인한다(제목이 잘리지 않고 오른쪽 패널 툴팁이 찍히지 않음). `04-노트-다크` 앞에서 오른쪽 패널을 접는다. 쓰지 않게 된 import를 지운다. 다른 조건은 그대로 둔다.

### Task 2 (Claude): 화면과 검증

- [ ] `MI_README_SCREENSHOTS=1`로 `readme-screens` 3건을 실행해 통과시키고, 바뀐 그림을 모두 눈으로 본다.
- [ ] README를 읽는 단위 시험 세 파일과 전체 단위 시험을 실행한다.
- [ ] 두 README의 상대 링크·그림·앵커가 모두 있는지 스크립트로 확인하고, 절 순서가 같은지 본다.
- [ ] GitHub 렌더러(`gh api markdown`)로 렌더한 HTML을 브라우저에서 보고 접힌 절을 열어 본다.
- [ ] `docs/WORKLOG.md`, `docs/CURRENT.md` 갱신 후 `[WP-83]` 커밋 하나. 푸시하지 않는다.
