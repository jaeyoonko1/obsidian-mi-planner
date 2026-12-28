# WP-62 Task L · 두 번째 실앱 검사와 일관성 검사

## 두 번째 큐 65건

번호와 줄은 수정 전 q2.log의 실패 목록 순서와 위치다. A는 제품 결함, B는 바뀐 동작이나 표시 기준에 맞춘 검사 수정, C는 앱 외부 오류 또는 검사 시점 문제다. 3·22의 원인과 28·40의 C 판정은 잠정적이다. 8번은 두 가지 원인 중 제품 결함으로 집계했다.

공통 C 33건은 MI 비활성 상태에서도 기록된 Obsidian 렌더러 오류다. 원문 또는 Uncaught 접두형과 일치하고 스택에 plugin:mi-planner가 없을 때만 제외한다. 창마다 한 번만 수신하고 테스트별 obsidian-illegal-access 주석에 건수를 합산한다. 시안 페이지와 다른 오류는 제외하지 않는다. 38번 페이지 생성 창에서도 이번 실패 기록은 이 오류뿐이다.

| 번호 | 테스트 | 분류 | 근거와 조치 | 관련 파일 |
|---:|---|:---:|---|---|
| 1 | qa/access011.spec.ts:9 · S12 Ctrl K, Ctrl P, 표시 설정, S14 플러그인 해제 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 2 | qa/access011.spec.ts:136 · WP25-3 편집 중 찾기 · Control+k | B | 첫 호출은 성공. 두 번째 키의 닫기 동작을 확인하고 다시 열어 검색·포커스 검사를 계속한다. | qa/access011.spec.ts · qa/must-fix.spec.ts |
| 3 | qa/access011.spec.ts:213 · WP25-3 표 선택과 셀 입력 · Control+k | A | 노트 제목은 선택됐지만 본문에서 노트를 찾지 못했다. 캐시가 비었을 때 같은 경로의 색인 ID를 쓰고 노트 편집기를 기다린다. 실제 발생 조건은 재확인한다. | plugin/src/host.ts · qa/auroraHarness.ts |
| 4 | qa/access011.spec.ts:136 · WP25-3 편집 중 찾기 · Control+Space | B | 첫 호출은 성공. 두 번째 키의 닫기 동작을 확인하고 다시 열어 검색·포커스 검사를 계속한다. | qa/access011.spec.ts · qa/must-fix.spec.ts |
| 5 | qa/access011.spec.ts:213 · WP25-3 표 선택과 셀 입력 · Control+Space | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 6 | qa/access011.spec.ts:246 · WP25-3B 탭 0개에서 전역 찾기 · Control+Space | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 7 | qa/aurora-secondary.spec.ts:105 · Aurora secondary visual · dark normal | B | 저장소에 없는 통합 일지 HTML을 참조했다. 추적 중인 일·주·월 시안과 테마를 확인하고 실제 통합 보기와 짝지어 캡처한다. | qa/aurora-secondary.spec.ts |
| 8 | qa/aurora-secondary.spec.ts:105 · Aurora secondary visual · light normal | A | 주간 명암비 4.49. 추가로 정상 밀도에서 시안 파일 누락(B)도 발생했다. | theme/MI Aurora/theme.css · qa/aurora-secondary.spec.ts |
| 9 | qa/aurora-secondary.spec.ts:105 · Aurora secondary visual · light compact | A | 밝은 주간 선택 면에서 완료 행 글자 대비가 4.49였다. 세 너비에서 같은 오류다. | theme/MI Aurora/theme.css |
| 10 | qa/aurora-secondary.spec.ts:105 · Aurora secondary visual · light cozy | A | 밝은 주간 선택 면에서 완료 행 글자 대비가 4.49였다. 세 너비에서 같은 오류다. | theme/MI Aurora/theme.css |
| 11 | qa/aurora.spec.ts:42 · Aurora matrix dark compact | C | Obsidian 알림이 닫기 버튼의 포인터를 가로챘다. 알림이 사라지면 클릭하고 닫힘까지 검사한다. | qa/aurora.spec.ts |
| 12 | qa/aurora.spec.ts:42 · Aurora matrix light compact | A | 밝은 주간 선택 면에서 완료 행 글자 대비가 4.49였다. 세 너비에서 같은 오류다. | theme/MI Aurora/theme.css |
| 13 | qa/aurora.spec.ts:42 · Aurora matrix light normal | A | 밝은 주간 선택 면에서 완료 행 글자 대비가 4.49였다. 세 너비에서 같은 오류다. | theme/MI Aurora/theme.css |
| 14 | qa/aurora.spec.ts:42 · Aurora matrix light cozy | A | 밝은 주간 선택 면에서 완료 행 글자 대비가 4.49였다. 세 너비에서 같은 오류다. | theme/MI Aurora/theme.css |
| 15 | qa/aurora.spec.ts:296 · Aurora promotion · real issue, undo and journal | C | 승격은 일지부터 기록한다. 다시 실행할 때 이슈 생성 전 ENOENT만 미완료로 취급한다. 이슈와 일지 원문 비교를 유지했다. | qa/aurora.spec.ts |
| 16 | qa/aurora.spec.ts:425 · Aurora saved history · paragraph | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 17 | qa/aurora.spec.ts:440 · CR-028 · 계획 전체와 미완료, 취소와 날짜 변경 | A | 날짜 갱신 시 오늘 표시는 바뀌지만 일 보기 선택일이 남았다. 이전 오늘을 보던 경우만 새 날짜로 이동한다. | plugin/src/views/journal.ts |
| 18 | qa/aurora.spec.ts:470 · CR-029 · 그룹별 확장, 정확한 ID, 빈 결과, 조합과 Esc | B | 본문 검색으로 기록 3개까지 이슈 6개에 포함됐다. 이슈 그룹의 6·12·18·21개 및 키보드 선택을 확인한다. | qa/aurora.spec.ts |
| 19 | qa/data-safety.spec.ts:11 · 1 · 날짜 입력 확정 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 20 | qa/data-safety.spec.ts:60 · 2·6 · 연속 추가와 일지 빈 곳 | B | 양쪽 머리말의 따옴표는 같다. 편집기 바닥 좌표가 마지막 할 일 안에 닿았다. 실제 빈 영역과 입력 포커스, 무입력 원문, 새 줄 저장을 검사한다. | qa/data-safety.spec.ts |
| 21 | qa/data-safety.spec.ts:91 · 2 · 주간 빈 곳 클릭은 원문을 보존하고 입력하면 새 줄에 저장 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 22 | qa/issue-menu.spec.ts:110 · WP55 주간, 월간 칸과 날짜 창, 칸반 · 별표와 되돌리기 | A | 따옴표 외에 별표와 변경 시각도 남았다. 저장 계층의 바이트 복원은 통과했다. 일지 루트에 키가 도달했으나 네이티브 Scope가 비활성인 경우를 보완했다. 실앱 원인 확정 전이다. | plugin/src/host.ts · qa/issue-menu.spec.ts |
| 23 | qa/issue-navigation.spec.ts:95 · WP38 navigation visual light | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 24 | qa/issue-peek.spec.ts:16 · WP42 issue detail, edit priority, links, focus and dismissal | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 25 | qa/issue-peek.spec.ts:87 · WP42 split pane and kanban · light | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 26 | qa/issues.spec.ts:42 · WP38 filter roundtrip | B | 할 일의 띄어쓰기를 현재 상태명·접근성 이름에 맞췄다. | qa/issues.spec.ts |
| 27 | qa/kanban.spec.ts:161 · WP38 column mapping lanes WIP | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 28 | qa/kanban.spec.ts:238 · WP38 drag keyboard undo restart | C | 재시작으로 닫힌 페이지에서 실패 증거를 수집하다 원래 예외를 가렸다. 앞선 렌더러 오류 4건이 있으나 재실행으로 원인을 확인해야 한다. | qa/auroraHarness.ts · qa/harness.ts |
| 29 | qa/migrate.spec.ts:158 · 2C · MI_Planner 가져오기, 일지 이동, 재실행과 편집 보호 · light | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 30 | qa/must-fix.spec.ts:32 · 마우스 완료 뒤 연속 되돌리기와 찾기, 일반 노트의 기본 단축키 | B | 첫 호출은 성공. 두 번째 키의 닫기 동작을 확인하고 다시 열어 검색·포커스 검사를 계속한다. | qa/access011.spec.ts · qa/must-fix.spec.ts |
| 31 | qa/note-tree.spec.ts:328 · C4 · 실제 이관 결과에서 기준/기준.md를 한 행으로 열기 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 32 | qa/note-tree.spec.ts:512 · C7 · 탐색기 DOM 실패 시 드래그만 중단, 한 번 알리고 표시·열기·메뉴·동기화 유지 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 33 | qa/note-tree.spec.ts:606 · Visual QA · 노트 drop-in, 폴더 노트와 기본 탐색기 · light | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 34 | qa/note-tree.spec.ts:773 · WP25-4 전체 접기 복원 | B | 헤더 위에 포인터나 초점이 없으면 숨겨진다. 호버와 마우스가 벗어난 뒤 키보드 포커스를 각각 검사한다. | qa/note-tree.spec.ts |
| 35 | qa/note-tree.spec.ts:854 · WP25-5 아이콘 선택과 동기화 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 36 | qa/note-tree.spec.ts:910 · WP25-visual WP25-5 · MI Graphite · light | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 37 | qa/note-tree.spec.ts:982 · WP25-5 충돌 안내와 두 탭, 폴더 노트 전환, 이름 변경, 기본 탐색기 해제 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 38 | qa/page-menu.spec.ts:102 · page dialog · preview, cancel, note, HTML and editable table | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 39 | qa/page-menu.spec.ts:182 · page task · Alt+N, existing issue expansion, no duplicate on reopen | B | 할 일의 띄어쓰기를 현재 상태명·접근성 이름에 맞췄다. | qa/page-menu.spec.ts |
| 40 | qa/ppt-card.spec.ts:40 · WP-58 · 단독 PPT 링크, 추천, 첨부와 실패 안내 | C | 180초 종료 시 두 PPT 후보가 남았다. 실제 앱의 정지 지점은 미확정이다. 후보 표시·애니메이션 종료·클릭 위치 검사를 추가했다. | qa/ppt-card.spec.ts |
| 41 | qa/product011.spec.ts:89 · A3 A7 · Plan 세그먼트 순서와 양방향 전환 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 42 | qa/product011.spec.ts:102 · Visual QA · A3 공정·Step 코드 3해상도 × 3밀도 · dark | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 43 | qa/product011.spec.ts:382 · S11 · 담당자 ZIP 내보내기 → 별도 수신자 미리보기·보관·읽기 전용·개인 연결 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 44 | qa/product011.spec.ts:484 · S8 · 10행 연속 셋업 입력을 500ms 동안 모아 한 번 기록 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 45 | qa/recent-shelf.spec.ts:7 · WP47 fullscreen recent shelf · light | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 46 | qa/recent-shelf.spec.ts:7 · WP47 fullscreen recent shelf · dark | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 47 | qa/theme.spec.ts:7 · MI Graphite native tabs, navigation, Markdown light | C | 플러그인 없는 Graphite 탐색기에서 경로가 사라졌다. 가상 트리가 나타나기 전 폴더를 건너뛰던 검사를 고쳤다. | qa/theme.spec.ts |
| 48 | qa/tree011.spec.ts:179 · S6 · 키보드 형제·하위 추가, 제목 편집, 하위 포함 휴지통과 복원 | A | 제목 입력 후 버튼에 포커스가 남아 구조 키가 끊겼다. 확정·취소 후 트리로 복귀한다. | plugin/src/views/issueInline.ts · plugin/src/views/structure.ts |
| 49 | qa/tree011.spec.ts:235 · S6 · 분류 머리로 상태 변경, 묶기 편집, 자유 배치 파일 격리 | B | 할 일의 띄어쓰기를 현재 상태명·접근성 이름에 맞췄다. | qa/tree011.spec.ts |
| 50 | qa/tree011.spec.ts:494 · S4 · 구조 상태 버튼과 토스트 복원, 상세와 일지 동기화 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 51 | qa/wp20.spec.ts:52 · Excel grid, transfer, history and chart editing | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 52 | qa/wp20.spec.ts:197 · 1000 × 20 cell edit p95 | A | 1,000×20 셀 편집 p95 83ms. 화면 밖 행의 동기 레이아웃을 줄였다. 실앱 50ms 기준은 그대로다. | plugin/styles/excel.css |
| 53 | qa/wp20.spec.ts:289 · WP25-3 Markdown 표에서 찾기 취소 후 셀과 범위 유지 | B | 기존 닫기 복제본은 inert와 aria-hidden을 모두 갖췄지만 CSS로도 선택됐다. 활성 팔레트 입력만 찾는다. | qa/wp20.spec.ts |
| 54 | qa/wp21.spec.ts:62 · 시각 · dark | A | 밀도 비례 공용 높이가 26.9231px로 계산됐다. 노트 머리 버튼을 26·28·30px 토큰으로 복원했다. | plugin/styles/column.css |
| 55 | qa/wp21.spec.ts:62 · 시각 · light | A | 밀도 비례 공용 높이가 26.9231px로 계산됐다. 노트 머리 버튼을 26·28·30px 토큰으로 복원했다. | plugin/styles/column.css |
| 56 | qa/wp23.spec.ts:61 · WP-23 기능 | A | 닫는 템플릿과 새 평가 창에서 입력 23개를 잡았다. 퇴장 중 접근성 트리에서 제외하고 열린 시트만 검사한다. | plugin/src/ui/motion.ts · qa/wp23.spec.ts |
| 57 | qa/wp23.spec.ts:192 · WP-23 성능 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 58 | qa/wp23.spec.ts:249 · WP-23 시각 light | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 59 | qa/wp23.spec.ts:275 · WP-23 빈 화면·선택·대기·엑셀 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 60 | qa/wp24-boards.spec.ts:17 · CR-027 · 개인 A/B·부서 C에서 한 원본을 독립 배치하고 노트·일지 왕복과 재시작을 복원한다 | A | 보드 생성 창을 다시 열자 닫는 폼까지 두 개를 잡았다. 퇴장 중 접근성 숨김과 열린 창 선택을 적용했다. | plugin/src/ui/motion.ts · qa/wp24-boardHelpers.ts |
| 61 | qa/wp24-boards.spec.ts:357 · CR-027 Visual QA · 1440×900 dark에서 공동 검토와 보드별 위치를 대조한다 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 62 | qa/wp24-boards.spec.ts:391 · CR-027 · 다른 창의 보기 변경은 보드 쓰기 전에 멈추고 사용자가 재적용한다 | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 63 | qa/wp24-startup.spec.ts:11 · WP-24 startup · close trust settings with MI disabled | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 64 | qa/wp24-startup.spec.ts:29 · WP-24 startup · close trust settings without explicit foregrounding and with MI disabled | C | Obsidian 렌더러의 `illegal access` | qa/harness.ts · qa/rendererErrors.ts |
| 65 | qa/wp24-storage.spec.ts:17 · Step 선택 · 외부 Step, 본문, 같은 경로의 ID 교체, 쓰기 직전 변경 | A | 닫는 Step 창의 검색창도 접근성 선택에 걸렸다. 퇴장 중 접근성 숨김과 열린 창 선택을 적용했다. | plugin/src/ui/motion.ts · qa/wp24-storage.spec.ts |

## 일관성 검사 6건

| 테스트 | 분류 | 원인 | 관련 파일 |
|---|---|---|---|
| consistency dark compact | A+B | 보드 반경 18개와 편집기 높이 3개 | plugin/styles/board-nav.css · qa/consistency.spec.ts |
| consistency dark normal | A+B | 보드 반경 18개와 편집기 높이 3개 | plugin/styles/board-nav.css · qa/consistency.spec.ts |
| consistency dark cozy | A+B | 보드 반경 18개와 편집기 높이 3개 | plugin/styles/board-nav.css · qa/consistency.spec.ts |
| consistency light compact | A+B | 보드 반경 18개와 편집기 높이 3개 | plugin/styles/board-nav.css · qa/consistency.spec.ts |
| consistency light normal | A+B | 보드 반경 18개와 편집기 높이 3개 | plugin/styles/board-nav.css · qa/consistency.spec.ts |
| consistency light cozy | A+B | 보드 반경 18개와 편집기 높이 3개 | plugin/styles/board-nav.css · qa/consistency.spec.ts |

### 각 조합의 21개 항목

반경은 새 허용값이 필요하지 않다. 보드 버튼의 밀도 비례 5px를 고정 6px인 `--mi-r-ctl`로 바꿨다. `--jr-u`는 적용하지 않는다. 기존 검사가 20개까지만 출력해 21번은 렌더 순서와 짝 버튼에서 추론했다. 다음 실행부터는 전체 목록을 출력한다. 수치는 수정 전 compact / normal / cozy 순이며 단위는 px다.

| 순서 | 보기 | 요소 | 분류 | 기록된 값 | 검사 기준 |
|---:|---|---|:---:|---|---|
| 1 | today | button 개인 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 2 | today | button 부서 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 3 | today | button.le-f | B | 15.3828125 / 16 / 16.609375 | 회전 전 너비 1em과 높이 1.5em |
| 4 | today | button.wl | B | 19.9921875 / 20.796875 / 21.6015625 | 한 줄 × 1.3em, 최소 태그 높이 |
| 5 | tasks | button 개인 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 6 | tasks | button 부서 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 7 | week | button 개인 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 8 | week | button 부서 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 9 | week | button.wl | B | 56.2265625 / 58.5 / 60.75 | 세 줄 × 1.3em, 최소 태그 높이 |
| 10 | month | button 개인 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 11 | month | button 부서 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 12 | structure | button 개인 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 13 | structure | button 부서 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 14 | issues | button 개인 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 15 | issues | button 부서 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 16 | kanban | button 개인 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 17 | kanban | button 부서 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 18 | evaluation | button 개인 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 19 | evaluation | button 부서 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 20 | note | button 개인 | A | 4.80769 / 5 / 5.19231 | 반경 6 |
| 21 | note | button 부서 | A | 미출력, 같은 반경으로 추정 | 반경 6 |

## 검증과 재실행

- `plugin`에서 `npx tsc --noEmit` 통과. `MI_PRODUCT_BROWSER_TEST=1`로 `npm test` 565건 통과, 건너뜀 없음. 공용 모니터의 창별 중복 제거와 주석 집계도 모의 페이지로 확인했다.
- 밝은 Aurora 주간 선택 면의 대비는 4.493에서 5.059로 개선했다. 검사한 과거 날짜 표면에서 Aurora 어두움 4.990, Graphite 밝음 5.602, 어두움 5.950 이상이었다.
- 로컬 Edge 합성 표 30회에서 편집 p95가 28.4ms에서 18.4ms로 줄었다. 실앱 기준은 50ms 이하 그대로다. 원문 복원은 CRLF와 비표준 공백이 있는 표본으로 검증했다.
- 직접 수정한 30개 spec 252건, 공용 코드 관련 항목까지 포함한 35개 spec 281건을 `--list`로 수집했다. Obsidian 실행과 실앱 라이트·다크 스크린샷 비교는 미실행이다.
- 우선 3번 노트 열기, 22번 메뉴 직후 실행 취소, 28번 재시작의 최초 예외, 40번 PPT 후보 클릭, 52번 편집 속도와 일관성 검사 21번째 항목을 확인한다.

### 디렉터 재실행 명령

저장소 루트에서 PowerShell로 실행한다.

```powershell
Set-Location plugin
$specs = @(
  'access011.spec.ts'
  'aurora-secondary.spec.ts'
  'aurora.spec.ts'
  'consistency.spec.ts'
  'data-safety.spec.ts'
  'editor011.spec.ts'
  'issue-menu.spec.ts'
  'issue-navigation.spec.ts'
  'issue-peek.spec.ts'
  'issues.spec.ts'
  'journal-unified.spec.ts'
  'journal011.spec.ts'
  'kanban.spec.ts'
  'migrate.spec.ts'
  'must-fix.spec.ts'
  'note-tree.spec.ts'
  'page-menu.spec.ts'
  'ppt-card.spec.ts'
  'ppt-tree.spec.ts'
  'product011.spec.ts'
  'recent-shelf.spec.ts'
  'settings012.spec.ts'
  'storage.spec.ts'
  'text-menu.spec.ts'
  'theme.spec.ts'
  'today.spec.ts'
  'tree011.spec.ts'
  'visual.spec.ts'
  'workflow.spec.ts'
  'wp20.spec.ts'
  'wp21.spec.ts'
  'wp23.spec.ts'
  'wp24-boards.spec.ts'
  'wp24-startup.spec.ts'
  'wp24-storage.spec.ts'
)
npx playwright test @specs
```
