# WP-48 H · 실제 Office 왕복에서 나온 클립보드 결함
공통 규칙: AGENTS.md와 docs/superpowers/plans/2026-12-22-ppt-editor.md의 Global Constraints를 지킨다. TDD, `cd plugin && npx tsc && npm test`로 확인. git 커밋·브랜치·push, 패키지 설치, Office·Obsidian 실행 금지. GPL·AGPL 코드를 찾거나 읽지 않는다. docs의 CURRENT·WORKLOG는 고치지 않는다. 최종 보고 20줄 이내.
다른 작업자(G)가 render/와 pptx/의 표시 코드를 고친다. 이 작업은 clipboard/, edit/, view/, ui/만 고친다.

실제 PowerPoint 16.0.20625·Excel에서 확인한 사실이다.
1. `writeSlidesPackage` 결과를 PowerPoint가 거부한다. 원인은 확정됐다: presentation 파트의 content type이 `application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml`이어야 한다. 이것만 바꾸면 받아들인다(ppt/ 경로 그대로 가능). 읽을 때는 두 형식을 모두 받고, 문서로 저장할 때는 원래 pptx 형식을 유지한다.
2. PowerPoint 표는 `Art::Table ClipFormat`(TABLE_FORMAT, fixture clip-table.zip)으로 온다. HTML보다 먼저 읽어 a:tbl을 graphicFrame으로 그대로 넣는다(tableStyleId 유지, 대상 tableStyles.xml에 정의가 없으면 PowerPoint가 기본 정의로 처리). 우선순위는 SLIDES > GVML > TABLE > HTML. 크기는 gridCol·tr 합으로 정한다. 원본 서식 유지 때 테마 색 처리도 확인한다.
3. HTML 표 색이 CSS 색 이름이면 `srgbClr val="WHITE"`로 저장되어 PowerPoint가 파일을 손상으로 거부한다. 색 이름, #rgb, rgb(), windowtext, 투명을 6자리 16진수나 없음으로 바꾼다. 저장 직전에 우리가 만든 XML의 srgbClr이 6자리 16진수인지 시험한다.
4. Excel 범위를 붙이면 표가 아니라 그림으로 들어간다. 실제 Electron에서는 HTML과 이미지가 함께 온다. 실제 Excel HTML은 fixture excel-range.html이다(병합 제목, 배경, 굵기, 퍼센트, 정렬). Windows의 `clipboard.readHTML()`은 조각만 돌려줄 수 있고 그때는 <style>이 없어 클래스 서식이 사라지므로, `readBuffer('HTML Format')`의 전체 CF_HTML을 먼저 읽는다. 진짜 편집 가능한 표가 되어야 한다.
5. Excel 차트가 (0,0)에 붙어 제목을 가린다. 원본이 슬라이드가 아닌 개체는 현재 보이는 슬라이드 가운데에 놓는다.
6. 슬라이드의 자리표시자(제목 등)를 개체로 복사해 다른 앱에 붙이면 글자 크기가 줄어든다. 복사할 때 레이아웃·마스터에서 상속한 위치, 크기, 글자 크기·색·글꼴·정렬을 도형에 펼쳐 넣는다.
7. PPT 탭을 바꾸면 이전 탭의 떠 있는 서식 도구 막대가 화면에 남아 여러 개가 겹친다. 탭이 숨거나 닫히거나 선택이 없으면 사라져야 한다. 도구 막대는 해당 뷰 안에 붙이고 뷰와 함께 숨긴다.
