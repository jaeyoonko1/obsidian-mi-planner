# WP-20 · MI_Planner f04aa8c 기능 대조

원본 위치는 web/js 기준이며 별도 문서는 경로를 표시했다. 플러그인 모델은 plugin/src/core/markdown/excel, DOM은 plugin/src/editor/excel, TypeScript 연결은 plugin/src/editor에 있다. 각 이식 파일 맨 위에 원본 줄 범위가 있다. 시험 결과는 기능 단위다. 각 분기나 모든 서식 조합의 개별 검증률은 아니다.

|기능|원본 위치|플러그인 구현 위치|시험|상태|
|---|---|---|---|---|
|일반 표 구문·폭·셀 이스케이프·정렬 구분선·개행 보존|note-table-model.js 1–94|note-table-model.js|N|구현+시험|
|붙여넣으며 확장·머리글 생성·셀 수 기반 삭제 확인|note-table-model.js 95–164|note-table-model.js, note-table.js|N P M|구현+시험|
|일반 표 행열 삽입·삭제와 머리글 전환|note-table-model.js 165–234|note-table-model.js|N M|구현+시험|
|숫자·문자·공백 비교, 인용된 TSV의 탭·개행|note-table-model.js 235–306|note-table-model.js|N P T|구현+시험|
|서식 셀의 HTML, 표시 문자열, 리터럴|note-table-range.js 1–31|note-table-range.js, excel-inline.js|P M|구현+시험|
|직사각형 범위·단일 셀·표 전체, TSV·HTML·내부 복사|note-table-range.js 32–84|note-table-range.js|P M|구현+시험|
|범위 비우기·덮기·채우기·한 칸 반복|note-table-range.js 85–137|note-table-range.js|P M|구현+시험|
|오름·내림·원상복귀와 방향키·Tab 경계|note-table-range.js 138–171|note-table-range.js|P M|구현+시험|
|표 도구·단축키 도움말·선택 경계와 포커스|note-table.js 18–176,829–870|note-table.js, excel.css|M|구현+시험|
|일반 표 단위 이력·범위 복원·저장|note-table.js 177–261|note-table.js, excelEditor.ts|G M|구현+시험|
|구조 변경·마지막 칸 Tab·삭제 확인·취소·정렬 해제|note-table.js 262–379|note-table.js|M N|구현+시험|
|입력·취소·내부 서식 복사·잘라내기·범위 붙여넣기|note-table.js 380–513|note-table.js|P G M|구현+시험|
|서식 셀 표시·열 너비·마우스 선택·조합 입력 분리|note-table.js 514–724|note-table.js, LineEditor.ts|M G P|구현+시험|
|표 안쪽 키 우선·메뉴·버튼·단축키|note-table.js 725–931|note-table.js, excelEditor.ts|G M|구현+시험|
|블록 마운트·너비 재측정·이력·본문 이동·삭제|note-table.js 933–1079|excelEditor.ts, LineEditor.ts|G M X|구현+시험|
|새 표·본문 붙여넣기·고유 ID·서식 전환·즉시 취소|note-table.js 1080–1204|excelEditor.ts|G|구현+시험|
|병합 앵커·가려진 좌표·연쇄 범위 확장|note-excel.js 12–63|note-excel.js|G X T|구현+시험|
|글자 축소·회전·혼합 글꼴 측정·열 너비 자동 맞춤|note-excel.js 64–119,272–302|note-excel.js, excel-render.js|G R|구현+시험|
|활성 칸·Shift·선택 경계·범위 복원·지역 이력|note-excel.js 120–224|note-excel.js, excelEditor.ts|G|구현+시험|
|Alt+Shift 행열 조작·머리 고정 정렬·오류 거절|note-excel.js 225–271|note-excel.js|G X T|구현+시험|
|포인터 경계·가이드·열 너비 저장·불완전 너비 보완|note-excel.js 303–358|note-excel.js|G|구현+시험|
|F2·더블클릭·Esc·Alt+Enter·표시값 수정과 원시 값 무효화|note-excel.js 359–428|note-excel.js, LineEditor.ts|G X|구현+시험|
|우클릭·Shift+F10·드래그·키보드 범위|note-excel.js 429–484|note-excel.js, excelEditor.ts|G|구현+시험|
|TSV·내부 범위·잘라내기 후 내용만 삭제|note-excel.js 485–517|note-excel.js|G T|구현+시험|
|복사한 범위·Excel HTML·TSV 우선순위, 값만·실행 취소|note-excel.js 518–576|note-excel.js|G P T|구현+시험|
|Delete·Ctrl+D/R·구조키·이동·Enter/Tab·IME 방어|note-excel.js 577–639, note-table.js 731–785|note-excel.js, LineEditor.ts|G X|구현+시험|
|버전·ID·크기·스팬·스타일·원시 타입 및 격자 검증|excel-table-block.js 1–101|excel-table-block.js, excelBlock.ts|T R|구현+시험|
|붙여넣기 모델 생성·원문 보존·중복·미지원·표 복제 ID 교체|excel-table-block.js 102–188|excel-table-block.js|T X|구현+시험|
|순열 검증·원본 숫자 정렬·병합 분리 금지|excel-table-block.js 189–219|excel-table-block.js|T G|구현+시험|
|행열 ID·열 너비·병합 확장·마지막 행열 보호|excel-table-block.js 220–282|excel-table-block.js|T G X|구현+시험|
|셀 수정·범위 전체 병합 확인·내용만 지우기|excel-table-block.js 283–350|excel-table-block.js|T G X|구현+시험|
|v1 범위 직렬화·검증·값만·병합 호환 채우기|excel-table-block.js 351–403|excel-table-block.js|T G|구현+시험|
|Excel·TSV 사각형 덮기·경계 거부·주변 서식 보존|excel-table-block.js 404–472|excel-table-block.js|T G|구현+시험|
|유일한 펜스 읽기·직렬화·교체·혼합 줄 끝|excel-table-block.js 473–495|excel-table-block.js, excelEditor.ts|T X|구현+시험|
|차트 구문·종류·버전·크기·교체·중복 ID 보호|excel-chart-block.js 1–69|excel-chart-block.js|C G|구현+시험|
|참조 검증·헤더와 계열 순서·현재 행 순서·다른 단 연결|excel-chart-data.js 1–53|excel-chart-data.js, excelEditor.ts|C X|구현+시험|
|막대·선·산점도, 0·음수·결측·누락 참조·복원|excel-chart-data.js 22–53, docs/V012-EXCEL.md 283–290|excelChart.ts|C R G X|구현+시험|
|차트 만들기·유형과 범위 변경·다계열 렌더링|docs/V012-EXCEL.md 283–290, WP-20 추가 요구|excelChart.ts, excelEditor.ts|G|구현+시험|
|치수·테두리·대각선·색·스타일 허용 목록|paste-excel.js 1–96|paste-excel.js|P T R|구현+시험|
|채움 패턴·런 서식·위첨자·아래첨자|paste-excel.js 97–149|paste-excel.js, excel-render.js|P R|구현+시험|
|숫자 표시 형식·분리 기호·병합·열 폭·행 높이·숨김|paste-excel.js 150–227|paste-excel.js|P T|구현+시험|
|Excel 판별·문자 참조·HTML/CSS 우선순위·정렬·RTL·줄바꿈|docs/V012-EXCEL.md 5–185, paste-html.js 1–1207|paste-html.js, paste-doc.js|P G R|구현+시험|
|저장된 서식·넘침·회전·축소·테두리·위험 문자열 이스케이프|docs/V012-EXCEL.md 186–222, mdconv.js 105–352|excel-render.js, excel.css|P R G|구현+시험|
|본문·기존 범위·표시값·수식 결과 서식만 보존|docs/V012-EXCEL.md 223–282|excelEditor.ts, note-excel.js|P G T|구현+시험|

T, C, N, P, R은 각각 plugin/test/excel20-table.test.ts, excel20-chart.test.ts, excel20-note.test.ts, excel20-paste.test.ts, excel20-render.test.ts다. G, X, M은 qa/wp20.spec.ts의 Excel grid, Two columns, Markdown table 시험이다.

원본 문서 291행 이후의 홈 리본은 해당 커밋에서 구현 계획이다. 다른 출시본의 수식 재계산·조건 규칙 엔진은 이 커밋에 없다. 차트는 원본의 정의·데이터 모델을 사용하고 별도 편집 UI를 추가했다. 물리 Office와 IME 검증은 미실행이다.
