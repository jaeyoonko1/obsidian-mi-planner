# WP-23 기능 대조표

원본 MI_Planner f04aa8c. JS는 web/js, SQL은 migrations, Python은 app 기준이다. 대상 모델은 plugin/src/core/eval, 화면은 plugin/src/views/eval, 공통 접점은 plugin/src/views/evaluation.ts이다. 시험은 plugin/test/eval23*.test.ts와 qa/wp23.spec.ts이다. 31행을 모델 단위 또는 실제 화면 동선별로 검증했다. 상태는 행 단위이고 각 입력 조합을 모두 별도로 시험했다는 뜻은 아니다.

기능 | 원본 위치 | 플러그인 구현 위치 | 시험 | 상태
---|---|---|---|---
기본 마스터·스냅숏·설비·Lot·웨이퍼·칸·이력 키와 JSON 보존|006_evaluations.sql 1–99|evalData.ts|저장 계약|구현+시험
생성 재시도와 지문, 설비·Lot 상태와 메모|007_evaluation_requests.sql 1–5, 011_eval_entity_status.sql 1–6|evalData.ts|생성|구현+시험
목록 정렬·수량·상태·빈 화면·열기|evaluations.js 245–285|evaluations.js|목록|구현+시험
템플릿 선택·미리보기·평가명·이전/다음·오류|evaluations.js 87–244|evaluations.js|생성|구현+시험
설비사 탭, Lot 두 열·쉼표, 중복·빈값 검증|evaluation-input.js 1–52|evaluation-input.js|input|구현+시험
조합 체크·제외 수·방향키·전부 제외 금지|evaluations.js 22–86,142–225|evaluations.js|생성|구현+시험
단계 수·설비와 Lot 진척·남은 행·셀 표시·상대 시각|eval-board-model.js 1–101|eval-board-model.js|board|구현+시험
단계 색·범례·진행률·최장 대기·심각/경고·새로고침|eval-board.js 37–155|eval-board.js|격자|구현+시험
보기·값·남은 것·경고 토글과 기억|eval-board.js 156–200,486–492,997–1010|eval-board.js|보기|구현+시험
설비별 격자·고정 헤더·웨이퍼와 Lot 선택·상태|eval-board.js 201–259|eval-board.js|격자|구현+시험
Lot별 분포·경고, 단계별 목록·120개 확장·태그|eval-board.js 260–356|eval-board.js|보기|구현+시험
방향키·Page·Home/End·Ctrl+Shift·Space·Enter·Esc·E/L|eval-board.js 357–485|eval-board.js|키보드|구현+시험
드래그·Ctrl·Shift·행/열/Lot/전체·제외 건너뜀|eval-board.js 409–458,541–659, eval-select-model.js 1–64|eval-board.js|select|구현+시험
분포·위치·다음 단계·일괄 이동·토스트 복원|eval-select-model.js 65–105, eval-board.js 660–747|eval-board.js|select|구현+시험
MOS 열 추론·시간·웨이퍼 범위·중복·역행·미리보기·맵·일괄 복원|eval-board.js 707–728, mos-paste-model.js 1–338, mos-paste.js 1–340|eval-mos-paste.js|MOS|구현+시험
상태 집계·이름 중복·대상·되돌림|eval-entity-model.js 1–92|eval-entity-model.js|entity|구현+시험
상태 배지·수정 팝업·저장·오류·초점·닫기|eval-entity.js 1–282|eval-entity.js|속성|구현+시험
설비사·메모·평가 상태·일괄 상태·제외 및 재포함|eval-board.js 748–863, repositories/evaluations.py 390–516|evalData.ts|속성|구현+시험
우클릭·Shift+F10, 셀·헤더·배지·범위·단계·상태|eval-menu.js 1–112|eval-menu.js|메뉴|구현+시험
셀·다중 패널·범위 버튼·혼합 상태·단계 분포|eval-panel.js 1–182,342–537|eval-panel.js|패널|구현+시험
OK/NG·수치·체크·문자·메모·저장 큐·히스토리|eval-panel.js 183–341|eval-panel.js|값|구현+시험
KST·임계 초과·2배 초과·최장·누적·이력 체류시간|eval-wait-model.js 1–89|eval-wait-model.js|wait|구현+시험
경고 시간 입력·검증·Enter·Esc·저장·재계산|eval-board.js 864–957|eval-board.js|경고|구현+시험
선택·스크롤·초점 복원·빈 결과·연결 셀·평가 메모|eval-board.js 958–1089, repositories/evaluations.py 98–135|eval-board.js, evaluation.ts|오늘|구현+시험
키 생성·경고 변환·단계/필드 추가·검증·스냅숏|eval-template-model.js 1–113|eval-template-model.js|template|구현+시험
단계 사용량·삭제 확인·팔레트·순서·키보드·값 종류|eval-templates.js 15–253|eval-templates.js|템플릿|구현+시험
복제·삭제·마스터 보호·미리보기·저장·평가에서 새 마스터|eval-templates.js 254–471|eval-templates.js|템플릿|구현+시험
밀린 단계·전체/심각·빈 화면·상위 8·좁은 폭 5·바로가기|today.js 28–84, repositories/evaluations.py 178–209|plugin/src/views/today.ts, evalToday.ts|오늘|구현+시험
요약·칸 목록·설비별 단계, 폭·고정·필터·메모|eval_export.py 1–100|evalExport.ts|엑셀|구현+시험
스타일·밀도·다크·라이트·반응형|web/css/evaluations.css 1–490|plugin/styles/eval.css|시각|구현+시험
50×200 첫 표시와 100칸 갱신|eval-board.js 208–259,660–706|eval-board.js|성능|구현+시험

## 시험명과 근거

- board, entity, select, template, wait, input, MOS는 eval23-eval_*.test.ts, eval23-evaluation_input.test.ts, eval23-mos.test.ts에서 원본 단언을 실행했다.
- 저장 계약, 생성, 값, 속성, 엑셀은 eval23-storage.test.ts의 생성 재시도·손상 검출, 일괄 작업 원자성, 템플릿 보호, XLSX 검증을 포함한다.
- 목록·생성·격자·보기·키보드·패널·값·경고·오늘·메뉴·속성·템플릿·MOS는 실제 Obsidian의 WP-23 기능과 WP-23 빈 화면·선택·대기·엑셀 시험에 대응한다. 성능과 시각은 각각 독립된 시험이다.
- 대조표의 화면과 모델 경로는 각각 plugin/src/views/eval/ 및 plugin/src/core/eval/ 기준이다. evaluation.ts는 plugin/src/views/에 있다. 원본 파일의 경로와 정확한 범위 및 검증 한계는 [인수 기록](../review/WP-23.md)에 적었다.
