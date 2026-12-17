# 0.1.1 · WP-14 제품 Plan 검토

2026-12-15 · Windows Obsidian 1.13.7, MI Graphite, 격리 프로필, 합성 볼트. `qa/product011.spec.ts` 10건 통과(1.6분). 시각 검사를 전체 행으로 강화하고 명령 호출 타입을 확인한 뒤 해당 3건을 다시 실행해 모두 통과했다(46.1초). 모든 실행에서 프록시·렌더러 외부 요청은 각각 0건이었다. 증거 경로는 `qa/screens/WP-14/product011/` 기준이다.

## 수정 및 실제 앱 증거

| 항목 | 테스트명 | 확인 및 결과 | 스크린샷 |
|---|---|---|---|
| 시안 | Visual QA · Plan 시안과 Step 카드, 가져오기 | 격리 앱의 브라우저 프레임에서 로컬 시안 R12A → 300010 → 엑셀 가져오기를 클릭했다. 촘촘 모드 1440×900 다크·라이트와 비교했다. | `reference-dark.png`, `reference-light.png` |
| A3 | Visual QA · A3 공정·Step 코드 3해상도 × 3밀도 · dark / light (2건) | 코드 열에서 줄임표와 과도한 여백을 제거하고 800px 이하에서 기존 시안 규칙이 방식 글자·설비 열·팩 메타를 숨기도록 했다. 공정 7개와 Step 15개를 스크롤 전후에 측정했다. 18조합 × 22코드 = 396개, 잘림 0, 숨김 규칙 불일치 0. | `{dark,light}-{compact,normal,cozy}-{1440,1280,1024}.png` 18장 |
| A7 | A3 A7 · Plan 세그먼트 순서와 양방향 전환 | 숫자 인식 정렬로 R12A → R12B 순서를 고정했다. R12B의 RVL_05와 복귀한 R12A의 RVL_04를 확인했다. | `dark-compact-1440.png` |
| B9 S8 | S8 · 그리드 키·셀 저장·단계 1~6·되돌리기·접기·필터 | Obsidian 파일 이름 변경과 충돌하던 F2를 그리드 Scope에서 처리했다. 방향키 4개, Tab·Shift+Tab과 숨긴 열 건너뛰기, Enter·F2·더블클릭·직접 입력, 저장 후 아래·오른쪽 이동, Esc, 1~6, 단계 점, Ctrl+Z, 토스트 되돌리기, 묶음 클릭·Space, 필터 4종, 검색 5종·빈 결과를 확인했다. 저장 후 카드 단계와 디스크 원문도 대조했다. | `step-card.png` |
| B9 S8 | S8 · 10행 연속 셋업 입력을 500ms 동안 모아 한 번 기록 | 실제 그리드에 연속 키 이벤트 10건을 보냈다. 전체 TSV가 열 행의 단계만 변경된 예상 파일과 일치했고 원본 백업 1개가 생성됐다. 쓰기 횟수의 근거는 Store의 쓰기 전 백업 수다. | 파일 비교 |
| B9 S9 | S9 · Step 카드 셋업·Lot·연결 이슈·노트·일지 한 번 클릭 | 합성 기준일 12월 15일, 300010의 여섯 단계·설비·PPID·담당·D-2와 연결 4/1/1건을 확인했다. 단계 변경·복원, 이슈·노트·일지 클릭, 돌아가기와 표 복귀를 확인했다. | `step-card.png` |
| B9 S10, B10 §12 Plan·Step | S10 · xlsx 시트·머리글·열 지정·5분류·보존·재가져오기·한 번 되돌리기 | 숨김 제외 2시트, R12A·3행 자동 탐지, 별칭 7개, 위 줄의 제품·Plan·공정 이어받기, 열 변경, 새로 1·바뀜 1·같음 1·파일에 없음 19·확인 필요 2를 확인했다. 원본과 이슈 파일을 대조해 반영 전 불변, 기존 ID·담당·셋업·Lot·연결 보존, 다른 Plan 불변과 누락 표시를 확인했다. 같은 파일 재입력은 일치 3건, 반영 비활성, Ctrl+Z 한 번으로 원복했다. | `import-preview.png` |
| B9 S10, B10 §12 Plan·Step | S10 · HTML·TSV 붙여넣기와 담당·셋업 보호, 오류·취소 | 자동 지정에서 담당·셋업을 제외하고 직접 지정은 유지했다. HTML·TSV 합성 ClipboardEvent, 잘못된 머리글 뒤 반영 차단, 취소, 반영과 토스트 되돌리기를 확인했다. 가져오기 창의 빈 여백을 제거하고 폭 780px을 검증했다. | `import-preview.png` |
| B9 S11 | S11 · 담당자 ZIP 내보내기 → 별도 수신자 미리보기·보관·읽기 전용·개인 연결 | 별도 볼트 2개에서 v12 → v13 ZIP 다운로드와 5파일 왕복을 검증했다. 손상 해시 차단, 내 쪽이 바뀜 3·같음 2, 확인 전 반영 금지, 기존 원본 3개 보관, 수신자 내보내기 차단과 F2·점·숫자키 수정 거부, 개인 이슈·노트 생성과 Step 연결 후 제품 파일 불변을 확인했다. | `pack-export.png`, `pack-preview.png`, `pack-readonly.png` |

## 재현

```powershell
npm.cmd --prefix plugin run build
npm.cmd --prefix plugin test
Push-Location plugin
node node_modules/typescript/bin/tsc --noEmit --strict --allowJs --maxNodeModuleJsDepth 1 --target ES2022 --module ESNext --moduleResolution Bundler --types node --skipLibCheck ../qa/product011.spec.ts
$run = "product011-" + [guid]::NewGuid().ToString("N")
node node_modules/@playwright/test/cli.js test product011.spec.ts --output="../qa/.tmp/$run"
Pop-Location
```

빌드와 QA TypeScript 엄격 검사 통과. 단위 91건 중 89건 통과, 실패 0건. 기존 별도 Chromium 실행 옵션이 필요한 2건은 미실행이다. 이 작업은 실제 격리 Obsidian만 사용했다. 별도 lint 스크립트는 없다.

## 범위와 한계

- 변경은 `plugin/src/views/plan.ts`, `plugin/styles/product-extra.css`, `plugin/src/import/importModal.ts`, `qa/product011.spec.ts`와 이 기록이다. 팩 로직은 실제 왕복에 통과해 변경하지 않았다. API·DB·파일 형식·설정·환경 변수·배포·CI 변경은 없다.
- 2×100 전환과 9,549행 스크롤 30회 성능은 B8 담당 범위로 여기서는 미실행이다. 최종 dist 통합 재실행과 배포는 총괄 담당이다. OS 저장 대화상자는 CDP로 격리 출력 경로를 지정했고 Office 자체와 물리 한글 IME는 조작하지 않았다.
- 동시 QA 중 다른 임시 폴더가 사라져 Playwright 탐색이 한 차례 중단됐다. 같은 검사를 독립 출력 폴더에서 다시 실행했다. 초기 F2 충돌과 모달 여백을 수정하고 제품 트리가 표시된 후 접힘 상태를 확인하도록 했다.
