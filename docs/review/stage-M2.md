# 3단계 · M2 1차 통합

2026-12-15 · 로컬 격리 Windows Obsidian 1.13.7, 합성 데이터. 지시서를 읽은 뒤 워커 3개를 Orca run_53fa1cd1e2e1에 배치했다. 이관 담당 포함 모든 작업자 실행 영수증은 gpt-6.3-astra다. 실행 중 다른 작업의 지시서 변경은 포함하지 않았다. run-wp.sh는 수정하지 않았다.

|단계|구현·시험·제한|실제 화면|
|---|---|---|
|WP-20|[표와 차트](stage-WP-20.md)|[다크·라이트 3밀도](../m2/WP-20-visual.md)|
|WP-21|[단 편집](stage-WP-21.md)|[양 테마](../m2/WP-21-visual.md)|
|WP-22|[HTML](stage-WP-22.md)|[양 테마](../m2/WP-22-visual.md)|
|WP-23|[평가](stage-WP-23.md)|[비교 화면](../m2/WP-23-visual.md)|

## 게이트와 회귀 시험
MI_PRODUCT_BROWSER_TEST=1 설정 후 tools/orchestra/gate.sh WP-20, WP-21, WP-22, WP-23을 순서대로 실행했다. 각각 빌드 및 118 통과, 실패 0, 제외 0이다. 같은 단위 시험을 중복 합산하지 않았다. 별도 lint 명령은 없다. 신규 JS 모듈도 네트워크 호출 검사 대상에 포함했다.

S1~14는 베타 개발 중 같은 경로의 시험과 배포 직전 회귀를 합산한 결과다. 전부 한 시점에 한 명령으로 돌린 결과로 해석하지 않는다.

|시나리오|실제 앱 확인|결과|
|---|---|---|
|S1|[격리 ZIP](release-0.2.0-beta.md) 신뢰·시작, 오늘 진입, 재실행|통과|
|S2·3|editor011 일지 키·접기·조합 이벤트·할일 분리·상위 연결|통과|
|S4|journal011 네 화면 상태·제목과 실제 파일 대조|통과|
|S5|workflow 하위 줄까지 날짜 이동·납기 보존·복귀|통과|
|S6·7|tree011 세 보기·키보드·순환 차단·다중 이동·복원·상세·페이지 트리|통과|
|S8·9|product011 그리드·묶음 저장·Step 카드와 노트·일지|통과|
|S10·11|product011 xlsx·HTML·TSV, 재반영, 담당자와 수신자 팩 분리|통과|
|S12·14|access011 팔레트·명령·설정·해제 후 네 문서와 TSV 바이트|통과|
|S13|editor011 서식·메뉴·원문 및 이미지·링크, 기존 표 편집 제어|통과|

기존 UX 12개 영역은 오늘, 줄 편집, 줄 서식, 줄 기타, 할일 올리기, 주간·월간, 할일 목록, 구조, 상세, 페이지 트리, 표시, Plan·Step이다. 위 시험과 journal011의 B10 및 WP-11 5건을 함께 검증했다. 저장 충돌·정상 재시작·중단 복구는 storage.spec.ts S16/S17로 확인했다. [구조](../../qa/screens/020-beta/workflow/01-structure.png) · [노트](../../qa/screens/020-beta/workflow/02-note.png) · [일지](../../qa/screens/020-beta/workflow/03-journal.png) · [복귀](../../qa/screens/020-beta/workflow/04-return.png) · [기본 보기](../../qa/screens/020-beta/access/native-0.png)

access011 초기 실행에서 illegal access 오류가 3건 관측돼 메타데이터 준비 대기와 오류 단언을 추가했다. 별도 재검증에서 통과했으나 원인 확정은 못 했다. 인수 기준을 낮춘 변경은 없다. CR-022·023 옵션은 기본으로 껐고, 파서 시험 편차는 CR-024로 분리했다. 물리 IME, 실사용 프로필, 회사 PC·실데이터, 실제 Office는 미실행이다.
