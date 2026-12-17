# 0.1.2 MI_Planner 가져오기 검증

2026-12-15 · NEXT-0.1.2-M2 2C 1·2 · Windows, Python 3.12.9, Obsidian 1.13.7, MI-Planner 0.1.2

**격리 앱 검증 2개 모두 통과.** 조정자가 제공한 `plugin/dist/main.js` 갱신 후에도 두 테마에서 재검증했다. 최종 실행 전후 SHA-256은 `0C5FF8D00E82674C75B49B8EEDF1EE0565A0E38E54A9A4F219F7F4BBC0CD125D`로 같았다. 공용 작업 트리 기준 커밋은 `b6ffbd6`이었다. 플러그인 소스나 배포본은 이 작업에서 수정하지 않았다.

## 재현과 수정

`tools/migrate/mi_planner_to_obsidian.py`의 `build_notes`에서 최상위 페이지와 하위 페이지의 처리가 달랐다.

- 최상위 표가 노트에 섞여 보관 수가 2개였다. 이제 최상위도 페이지 종류를 확인하고 하위와 같은 보관 경로를 쓴다. 표·보드·HTML 3개의 본문과 메타데이터를 원본과 대조했다.
- 같은 제목의 최상위 페이지가 `MI/노트/기준/기준.md`를 함께 사용해 뒤의 본문이 누락됐다. 기존 하위 폴더 이름 중복 처리 규칙을 최상위에도 적용했다. 두 본문과 출처가 각각 보존된다.
- 원본의 예약 첨부 폴더 `vault/files`가 최상위 노트 폴더로 등록되는 문제를 고쳤다. 11월 이미지의 상위 폴더 탐색과 12월 페이지의 같은 이름 이미지가 각각 올바른 파일을 쓰는지 확인했다.

출력 형식, DB 스키마, API, 환경 설정, 배포 규칙 변경은 없다. 수정 전 미리보기에서 경로 중복과 보관 누락을 재현했다. 수정 후 같은 입력에서는 경고 없이 아래 결과를 얻었다.

## 검증 근거

`qa/migrate.spec.ts`는 테마별로 빈 볼트를 만든다. 합성 원본만 이관한 다음 플러그인과 테마를 복사하고 `qa/harness.ts`의 `withIsolatedVault`로 연다. 날짜는 2026-12-15로 고정했다. 각 실행에서 렌더러와 차단 프록시가 관찰한 외부 요청 시도는 모두 0건이었다.

| 단계 | 새로 | 같음 | 다름(건너뜀) | 덮어씀 | 추가 확인 |
|---|---:|---:|---:|---:|---|
| 미리보기 | 26 | 0 | 0 | 0 | 대상 디렉터리가 비어 있음 |
| 첫 적용 | 26 | 0 | 0 | 0 | 실제 파일 26개, DB·첨부·보관 페이지 SHA-256 일치 |
| 앱에서 확인 후 재적용 | 0 | 26 | 0 | 0 | 경고 없음 |
| 상세에서 T-0041 우선순위를 높음에서 낮음으로 변경 후 재적용 | 0 | 25 | 1 | 0 | 건너뛴 경로는 `MI/이슈/T-0041.md` 하나이며 저장 후와 재적용 후 바이트가 동일 |

- 구조에서 이슈 5개, 4수준, 깊이 0·1·2·3·3, 형제 순서 41 → 22, 상태 4종, 하위 완료 1/2를 확인했다. 구조 표의 가까운 상위 2단계와 이슈 상세의 전체 상위 3단계를 따로 확인했다.
- 두 월 파일이 날짜 3개로 나뉜다. 11월 30일과 12월 15일의 링크를 클릭해 각각 T-0022와 T-0041의 상세 번호와 제목을 확인했다. 12월 14일의 없는 번호 #999는 원문을 유지하고 이슈 버튼이 생기지 않았다.
- 중요·긴급 표시, 단일 선택 시험, 다중 선택 왼쪽·오른쪽, 검토일 2026-12-18, 검토자 가, 메모를 화면에서 확인했다. 들여쓰기 1·2단, PNG 디코딩 결과 500×170 및 480×170, 지정 폭 320px의 실제 표시 너비도 검사했다.
- 노트 6개와 폴더 4개의 전체 경로 순서와 화면 제목 순서를 비교했다. 최상위와 하위 중복 제목, 연결 노트의 `mi_issue`, 휴지통 제외를 확인했다. 실행 전후 원본의 모든 파일 경로와 SHA-256이 일치했다.

| 1440×900 | 다크 | 라이트 |
|---|---|---|
| 구조 | [계층과 표시](../../qa/screens/migrate/structure-dark.png) | [계층과 표시](../../qa/screens/migrate/structure-light.png) |
| 일지 | [이미지와 이슈 상세](../../qa/screens/migrate/journal-dark.png) | [이미지와 이슈 상세](../../qa/screens/migrate/journal-light.png) |

## 실행 명령과 결과

저장소 루트의 PowerShell에서 실행했다. QA가 내부에서 실행하는 명령은 `python -X utf8 tools/migrate/mi_planner_to_obsidian.py --src qa/fixtures/mi_planner_src --vault <임시볼트>`이며, 미리보기 후 세 번은 각각 `--apply`를 붙인다.

```powershell
npm --prefix plugin run qa -- migrate.spec.ts --output=../qa/.tmp/migration012-test
npm --prefix plugin test
git diff --check -- tools/migrate/mi_planner_to_obsidian.py
ruff check --no-cache --output-format=concise tools/migrate/mi_planner_to_obsidian.py
git show HEAD:tools/migrate/mi_planner_to_obsidian.py | ruff check --no-cache --output-format=concise --stdin-filename tools/migrate/mi_planner_to_obsidian.py -
```

- Playwright 다크·라이트 2/2 통과. 기본 단위 테스트 91 통과, 실패 0, 미실행 2건은 `MI_PRODUCT_BROWSER_TEST=1`이 필요한 Chromium Excel·Plan 시험이다. SQLite `integrity_check`와 `foreign_key_check`, 변경분 공백 검사 통과.
- Ruff는 기존 `hashlib` 미사용(F401)과 `alt` 미사용(F841)을 보고했다. 변경 전과 같은 두 건이며 이관 동작 버그로 한정한 작업 범위에 따라 유지했다.
- 단독 TypeScript 검사에서 기존 하네스가 상대 경로로 참조하는 Playwright `index.mjs`의 선언을 찾지 못했다. 임시 출력 폴더에서 설치된 패키지의 공식 선언에 연결해 아래 strict 검사를 통과했다.

```powershell
$decl = 'qa/.tmp/migration012-test/playwright.d.ts'
Set-Content -Encoding utf8 -LiteralPath $decl -Value "declare module '*@playwright/test/index.mjs' { export * from '@playwright/test' }"
plugin/node_modules/.bin/tsc.cmd --noEmit --strict --target ES2022 --module ESNext --moduleResolution Bundler --lib ES2022,DOM,DOM.Iterable --skipLibCheck --allowJs --typeRoots plugin/node_modules/@types qa/migrate.spec.ts --baseUrl plugin/node_modules $decl
```

## 합성 원본과 범위

`qa/fixtures/mi_planner_src`의 SQLite는 MI_Planner `f04aa8c`의 아래 SQL만 읽어 빈 DB에서 실행한 다음 합성 행을 넣었다. 실제 DB와 볼트는 읽지 않았다. 시험에는 별도 원본 저장소가 필요 없다.

- `migrations/001_init.sql` 1–23, `002_task_fields.sql` 1–34, `003_task_mark.sql` 1–3, `005_structure_free.sql` 1–18, `012_structure_trash.sql` 1–10, `013_issue_levels.sql` 1–21, `014_issue_level_unify.sql` 1–33.
- 경로·문법 참고 범위는 `app/journal.py` 72–74, `app/journal_links.py` 24–33, `app/vault.py` 23–26, 58–65, 141–156이다. PNG는 저장소의 합성 차트와 `tools/sample-chart.mjs`를 사용했다.
- 실데이터, 평소 프로필, `--overwrite`, 설정 화면의 명령 복사, ZIP 설치 및 전체 게이트는 이 검증 범위에 포함하지 않았다. 기본 적용은 편집된 파일을 건너뛰며 보관용 DB 사본에도 원본 내용이 담긴다.
