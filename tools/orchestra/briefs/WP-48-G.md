# WP-48 G · 화면 표시를 PowerPoint와 맞추기
공통 규칙: AGENTS.md와 docs/superpowers/plans/2026-12-22-ppt-editor.md의 Global Constraints를 지킨다. TDD, `cd plugin && npx tsc && npm test`로 확인. git 커밋·브랜치·push, 패키지 설치, Office·Obsidian 실행 금지. GPL·AGPL 코드를 찾거나 읽지 않는다. docs의 CURRENT·WORKLOG는 고치지 않는다. 최종 보고 20줄 이내.
다른 작업자(H)가 clipboard/, edit/, view/를 고친다. 이 작업은 render/, pptx/, ooxml의 읽기 쪽만 고친다.

실제 PowerPoint 내보내기와 비교해 찾은 차이다. 원본 파일은 `plugin/test/fixtures/office/basic.pptx`(2번: 도형·연결선·그룹, 4번: 표)와 `source.pptx`(새 fixture, 1번: 도형·꺾인 연결선·회전 그룹·표, 2번: 차트).
1. 자리표시자가 아닌 도형의 글자에 글머리표가 붙고 색이 검정이다. 자리표시자가 아니면 마스터 bodyStyle이 아니라 presentation defaultTextStyle(과 마스터 otherStyle)을 상속하고, 색은 p:style/fontRef(예: lt1)를 따른다.
2. bentConnector·curvedConnector가 직선으로 그려진다. adj 값, flip, 회전까지 반영한 꺾은선·곡선으로 그리고, 화살촉(headEnd/tailEnd 종류와 크기), 선 두께, 점선을 표시한다. 두께가 lnRef에서 오는 경우도 본다.
3. 그림자(outerShdw, p:style effectRef 포함)와 일부 도형 외곽선(lnRef)이 빠진다.
4. 표 스타일이 전혀 안 보인다. tableStyles.xml의 스타일을 firstRow·lastRow·firstCol·lastCol·bandRow·bandCol과 테마 색(tint 포함)으로 적용한다. 파일에 정의가 없는 PowerPoint 기본 스타일 {5C22544A-7EE6-4342-B048-85BDC9FD1C3A}(중간 스타일 2 - 강조 1)는 공개된 OOXML 정의대로 내장한다. 글자 크기 기본값도 PowerPoint(18pt)와 맞춘다.
5. 차트 글자가 작고, 축 숫자 서식(numFmt·sourceLinked의 0.0% 등)이 빠지고, 이름 없는 계열이 "Series 1"로 나온다("계열 1"이어야 한다).
성능 목표(첫 슬라이드 파싱·DOM 합계 10ms 이하)를 유지한다. 각 항목마다 시험을 넣고, Chromium으로 두 fixture의 모든 슬라이드를 1280×720 PNG로 `qa/results/office-render/`에 남긴다.
