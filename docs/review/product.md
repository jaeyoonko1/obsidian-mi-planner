
# WP-14~16 제품 기능 검증

## 구현

- `plugin/src/views/plan.ts`는 볼트의 Plan·Step 데이터를 사용한다. 셋업률, Lot 위험, 필터, 검색, 공정 묶음, 가상 스크롤, 셀 편집과 되돌리기를 지원한다. 행을 고르면 `Context.select({ step, plan })`을 호출한다. 셀 변경은 기존 Store의 500ms 묶음 저장을 사용한다.
- `plugin/src/import/`는 XLSX, Excel HTML, TSV로 미리보기를 만든다. 머리글과 열을 지정하고 제품·Plan·공정 값을 이어받는다. 기존 Step ID와 지정하지 않은 담당·셋업·Lot·메모를 유지한다. 기타 열은 가져오기 메모에 보존하고 누락된 행에는 표시를 남긴다. 반영은 Plan과 필요할 때 제품·TSV를 묶어 Store 커밋 한 번으로 처리한다. 기존 Markdown 표를 읽고, 가져오기 변경을 반영할 때 표를 TSV로 옮기면서 Plan 메모를 보존한다.
- `plugin/src/pack/`는 담당자 확인, 파일 버전 갱신, 파일별 SHA-256 검증, 로컬 변경 경고와 백업을 거쳐 제품 팩을 내보내고 반영한다. ZIP 쓰기는 STORE와 CRC32를 사용하고 읽기는 중앙 디렉터리 검증과 `DecompressionStream`을 사용한다. 외부 패키지가 필요 없다.
- 통합 진입점은 `renderPlan`, `openImport`, `openPack`이다. 색·밀도와 모달 CSS는 `plugin/styles/product-extra.css`에 있다. API, DB, 설정, 환경 변수, 배포, CI 변경 필요 여부를 확인했다. 변경은 없다.

## 검증 결과

- `plugin`에서 `node_modules/.bin/tsc --noEmit` 통과.
- `plugin`에서 `$env:MI_PRODUCT_BROWSER_TEST='1'; npm test` 91개 통과, 실패·건너뜀 0개. 이번 작업에서 추가한 테스트는 13개다.
- Node 테스트는 열 별칭과 머리글, 제품 변경 시 Plan 이어받기 초기화, 재가져오기 5개 분류, 기존 ID와 미지정 열 유지, 날짜·TSV, 10회 연속 편집의 실제 Plan writer TSV 쓰기 1회, STORE·DEFLATE·CRC32, 위험 경로와 ZIP 이름 충돌, SHA-256 불일치, CRLF·BOM을 포함한 팩 바이트 왕복과 로컬 충돌 분류를 확인했다.
- 네트워크를 차단한 Chromium에서 합성 XLSX 5종과 Excel HTML 2종을 파싱했다. 9,549행 그리드에서 마지막 행까지 이동하고 DOM에 유지된 행이 70개 미만임을 확인했다. 더블클릭·F2·Tab·Esc·Ctrl+Z·화살표·1~6 키·공정 접기·필터·검색·읽기 전용·내보내기 담당 제한과 Excel 반영 전 쓰기 0회, 반영 커밋 1회를 확인했다.
- 같은 Chromium에서 15프레임에 걸친 스크롤의 최대 프레임 간격은 20.4ms였다. 100행 Plan 두 개를 번갈아 12회 전환했을 때 렌더 최대는 14.6ms였다. 화면과 키 입력은 Chromium에서 실행했고 볼트 및 Obsidian 연결은 테스트 대역을 사용했다.
- 저장소 시안을 Chromium에서 직접 열어 Plan 묶음 접기와 열기, Step 선택, 주의 필터, Excel 모달을 조작했다.
- O-22 형식 결정 근거는 별도 Obsidian 격리 실측에 있다. 1,000행 중앙값과 p95는 164.3ms·188.2ms, 9,549행은 4,374.85ms·5,163.2ms다. 해당 실측은 이 작업의 가상 스크롤 계측과 별개다. [실측 자료](plan-control.json)

## 남은 검증

- 실제 Obsidian에서의 60fps, 2×100 전환, Plan 및 Step 카드 연동, 팩 저장 대화상자와 원본 보관, 가져오기 반영 후 되돌리기는 통합 QA에서 확인할 항목이다.
- 실제 Obsidian의 1440×900 다크·라이트 시각 대조는 미실행이며, 이 작업에서 생성한 스크린샷은 없다. 실제 Excel·Windows IME 입력은 미실행이다.
- 가져오기 열 별칭과 줄 이어받기는 읽기 전용 참고 저장소 `MI_Planner`의 `app/plan_import.py` 14~40행, 49~87행, 112~187행 규칙을 참고했다.
