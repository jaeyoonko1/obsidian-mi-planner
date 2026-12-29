# WP-70B · PowerPoint와 MI-Planner PPT 편집기 차이

2026-12-30 기준. Windows용 PowerPoint 한국어 16.0 build 20625와 MI 작업본 `6db0ac60`을 비교했다. 반복해서 보고서를 고치는 작업을 기준으로 순위를 매겼다.

## 1. 한눈에 보는 차이 10개

**커서 문제는 WP-70A에서 고침(G-01).** 글자와 표 셀을 한 번 누르면 커서가 생기고 계속 깜빡인다. 다음 작업은 숫자와 서식을 의도한 범위에만 적용하는 일부터 시작한다.

|순위|차이|업무에 미치는 영향과 첫 조치|
|---:|---|---|
|1|G-42 · 산점도의 계열별 X값|서로 다른 X값을 가진 계열이 같은 X축 위치에 찍힐 수 있다. 합성 자료로 먼저 대조하고 틀린 미리보기와 PDF 출력을 막는다.|
|2|G-21 · 글자·단락 서식 범위|셀 안에 커서만 둔 채 굵게를 누르면 표 전체가 바뀔 수 있다. 선택 글자, 다음 입력, 셀 범위, 개체를 구분한다.|
|3|G-25 · Ctrl+Shift+C/V|서식을 옮기려다 클립보드를 덮거나 개체를 붙일 수 있다. 일반 복사보다 먼저 구분한다.|
|4|G-37 · 표에서 Tab|셀 편집이 끝나고 다음 칸으로 가지 않는다. 병합 셀 건너뛰기와 마지막 행 추가를 함께 고친다.|
|5|G-03 · Ctrl·Alt 끌기|복제하려다 선택이 풀리거나 원본이 움직인다. Alt는 누르기만 해도 복제가 시작된다.|
|6|G-16 · 여러 장 선택|다른 보고서에 필요한 몇 장을 한꺼번에 골라 복사하기 어렵다. 연속·불연속 선택부터 지원한다.|
|7|G-15 · 표 열 너비와 행 높이|긴 항목명 옆 숫자 열만 좁힐 수 없다. 경계 끌기와 재열기 확인이 필요하다.|
|8|G-30 · 입력 중 붙여넣기|단위의 위첨자와 강조가 일반 텍스트로 들어간다. 커서 위치에 서식을 유지하는 선택지를 준다.|
|9|G-19·20 · 입력 중 우클릭|글자와 표에서 메뉴가 보이지 않았다. 입력 위치와 선택을 유지한 채 메뉴를 연다.|
|10|G-24 · 글꼴·크기|정해진 11개 글꼴과 크기 목록으로는 한글 양식에 맞추기 어렵다. 문서 글꼴 표시와 크기 직접 입력부터 넣는다.|

### 판단 범위

- PowerPoint 기준은 제공된 Microsoft 지원 문서 발췌 `powerpoint-shortcuts.md:1-16`과 일반적인 데스크톱 동작이다. PC가 잠겨 직접 조작하지 못했다. 설정·버전별로 달라질 부분은 **PowerPoint에서 확인 필요**로 표시했다.
- MI는 제공된 실앱 캡처와 `ui.txt`, 현재 코드, 시험의 검증 항목을 대조했다. `shape` 묶음의 비활성 표시는 판단에서 뺐다. 표 탭은 표를 선택했을 때만 센다. 정지 화면으로 깜빡임을 판정하지 않았다.
- `파일명:줄`은 기본적으로 `plugin/src/office/` 아래 같은 이름의 파일이다. `office.css`는 `plugin/styles/office.css`다. `qa/`는 저장소 기준이다. 화면과 `ui.txt`는 제공된 `compare/mi/` 기준이다. 고칠 파일은 주된 수정 후보이며 경로는 8절에 모았다.
- **버그 의심**은 화면에서 이상을 봤거나 코드상 재현 조건이 보이는 경우다. 실기 재현 여부를 구분했다. **추정**은 실행 결과를 확인하지 못한 해석이다. 빈도와 크기는 모두 추정이다. 매일은 보고서 작업일마다, 자주는 주 몇 차례, 가끔은 특정 작업 때, 드묾은 예외 상황을 뜻한다. S는 기존 명령 연결, M은 상태·조작 변경, L은 여러 계층이나 파일 왕복 검증이 필요한 작업이다.
- 문서 검토만 했다. 시험과 새 화면 촬영은 미실행이다. `qa/ppt-keys.spec.ts:28-49`는 선택 영역 서식과 편집 종료 후 복제·찾기를 다룬다. `qa/office.spec.ts:191-209`는 합성 클립보드를 쓴다. 실제 Office 왕복은 `qa/office-live.spec.ts:8-11`의 별도 시험이다.

## 2. Windows 단축키 전수 대조

**충돌 열 읽는 법.** ‘선점 대응’은 Obsidian보다 먼저 처리하도록 PPT 뷰에 등록한 키다. ‘가능’은 다른 명령과 경쟁할 여지가 있다. ‘미상’은 설치 환경의 키 배정을 확인하지 못했다. ‘낮음’은 해당 문맥에서 별도 충돌 단서를 찾지 못했다. 개인 설정은 읽지 않았다. ‘내부’는 MI 자체의 다른 동작이다. ‘제외 권장’은 이번 PPT 전용 키 배정에서 뺀다는 뜻이다.

`PptxView.ts:119-135`에서 직접 등록한 키는 F2와 Ctrl+S/D/F/B/I/U다. 나머지는 이벤트가 해당 영역에 도착해야 동작한다. 특히 `PptxView.ts:1162-1242`는 일부 조합에서 Shift·Alt를 검사하지 않는다. `DeckViewer.ts:691-736`도 수정 키와 상관없이 키 값을 읽는다. 아래의 ‘될 수 있음’은 이 조건에서의 코드 추정이다.

### 파일·슬라이드·확대

|PowerPoint 키|기능|MI 지금|근거 파일:줄|Obsidian 충돌|
|---|---|---|---|---|
|Ctrl+N|새 문서|PPT 전용 키 없음. 새 프레젠테이션 명령은 있다. 전역 배정 제외 권장|register.ts:122-123, DeckViewer.ts:728-730|가능 · 새 노트. 뷰에 오면 노트 표시 전환 가능|
|Ctrl+O|열기|PPT 전용 없음. 앱에서 파일을 연다. 제외 권장|PptxView.ts:158-159,1225-1236|가능 · 빠른 전환|
|Ctrl+S|저장|됨. 입력을 확정하고 저장한다|PptxView.ts:126-130,1264-1270|선점 대응|
|Ctrl+Shift+S|다른 이름으로 저장|없음. 내보내기 금지 시 차단 코드만 있다|PptxView.ts:1203-1215|미상 · 선택 창과 문맥 구분|
|Ctrl+P|인쇄|없음. 인쇄 함수에 연결된 UI가 없다|deckPdf.ts:73-117, tabs.ts:923-940|가능 · 명령 팔레트. 전역 배정 제외 권장|
|Ctrl+Q|종료|PPT 전용 없음. 제외 권장|PptxView.ts:1225-1242|가능 · 앱 종료|
|Ctrl+M|새 슬라이드|없음. 홈의 새 슬라이드로 가능|PptxView.ts:1225-1236, tabs.ts:477-482|미상|
|Ctrl+Shift+D / Ctrl+D|슬라이드 복제|개체 선택이 없을 때 Ctrl+D. Shift도 같은 분기로 갈 수 있어 개체 선택 시 개체가 복제된다|PptxView.ts:1223-1231|D 선점 대응. Shift 조합 미상|
|PageDown / PageUp|다음 / 이전|뷰와 쇼에서 됨. 입력 중에는 뷰로 전달하지 않는다|DeckViewer.ts:702-711, EditController.ts:189-192, slideshow.ts:36-46|낮음|
|Ctrl+↑ / ↓|축소판 한 칸 이동|없음. 뷰에서 이전·다음 장을 열 수 있다|ShapeEditor.ts:818, DeckViewer.ts:699-711|내부 · 탐색|
|Ctrl+Shift+↑ / ↓|축소판 맨 앞 / 뒤로|없음. 역시 장 탐색 가능|DeckViewer.ts:310-314,699-711|내부 · 탐색|
|Ctrl+A|현재 영역 전체 선택|입력 중 브라우저 선택. 뷰는 개체 전체. 축소판 전체 선택 없음|PptxView.ts:1223-1234, DeckViewer.ts:310-314|낮음 · 포커스 주의|
|Ctrl++ / Ctrl+-|확대 / 축소|뷰의 +, =, - 처리로 도착하면 됨. Ctrl 전용 등록 없음|DeckViewer.ts:718-724|가능 · 앱 배율|
|Ctrl+Alt+O|창에 맞춤|없음. 뷰에서 0|DeckViewer.ts:725-727|미상|
|Ctrl+휠|확대 / 축소|됨. 1.1배씩 5~600%|DeckViewer.ts:738-744|낮음|

### 복사·개체

|PowerPoint 키|기능|MI 지금|근거 파일:줄|Obsidian 충돌|
|---|---|---|---|---|
|Ctrl+X / C / V|잘라내기 / 복사 / 붙여넣기|개체 또는 현재 장에서 됨. 입력 중 X/C는 기본 편집, V는 텍스트 우선. 권한 적용|PptxView.ts:1172-1201,1223-1230,1043-1072|낮음 · 기본 편집과 분기|
|Ctrl+D / Ctrl+끌기|개체 복제|D는 됨. 끌기는 Alt로 복제. Ctrl은 선택 전환·흡착 해제|PptxView.ts:1230, ShapeEditor.ts:313-325,366-375,571|D 선점 대응. 끌기는 내부|
|Ctrl+Shift+C / V|서식 복사 / 붙여넣기|**다름**. 뷰에서 일반 C/V로 갈 수 있다. 서식 탭에는 별도 명령이 있다|PptxView.ts:1184-1187,1228, formatCommands.ts:413-459|내부 · 일반 복사. 호스트 선점 미상|
|Ctrl+Alt+V|선택하여 붙여넣기|먼저 선택하는 창 없음. 일반 붙여넣기 후 옵션이 뜰 수 있다|PptxView.ts:1184-1186,1080-1098|내부 · 일반 V|
|Alt+Shift+C / V|애니메이션 복사 / 붙여넣기|없음. 제외 권장|PptxView.ts:1162-1171, animationTab.ts:115-159|미상|
|Tab / Shift+Tab|다음 / 이전 개체|뷰에서 쌓인 순서로 순환. 입력 중에는 단락 수준|ShapeEditor.ts:780-791, EditController.ts:207-217|내부 · 포커스 이동과 경쟁|
|Ctrl+Alt+5|첫 도형으로 이동|없음. 뷰에서 선택 없이 Tab으로 첫 개체. 전용 키 제외 권장|ShapeEditor.ts:782-791|미상|
|Ctrl+Shift+[ / ]|뒤로 / 앞으로|키 없음. 순서 메뉴와 선택 창 버튼이 있다|commands.ts:99-103, SelectionPane.ts:87-103|가능 · 앱 탭 전환|
|Ctrl+G / Ctrl+Shift+G|그룹 / 해제|키 없음. 서식과 우클릭 지원|PptxView.ts:989-1001,1225-1236|가능 · 그래프 등 앱 명령|
|Ctrl+Shift+J|다시 그룹|없음. Ctrl 조합도 소문자 j로 오면 다음 장 가능|commands.ts:244,307, DeckViewer.ts:702-706|미상|
|Alt+← / →|15° 회전|없음. 회전 손잡이+Shift가 15°|ShapeEditor.ts:693,818, dragMath.ts:37|가능 · 뒤로 / 앞으로 탐색|
|Enter / F2|선택 도형 글자 편집|단일 선택에서 편집 요청. 편집할 본문이 있어야 함|ShapeEditor.ts:793-799, PptxView.ts:559-585|F2 선점 대응 · 뷰 포커스 한정|
|Esc|도형으로 돌아가기|됨. 편집을 확정한다. 한 번 더 누르면 선택 해제|EditController.ts:193-200, ShapeEditor.ts:775-778|낮음|
|Ctrl+K|링크|키 없음. 홈 링크 버튼. 뷰에서 k가 이전 장으로 갈 수 있다|PptxView.ts:923-929, DeckViewer.ts:707-711|가능 · 앱 링크, MI 찾기와 중복¹|
|Ctrl+Alt+M|검토 메모|없음. 발표자 노트는 별도|DeckViewer.ts:507-515, PptxView.ts:1225-1236|미상|
|Alt+=|수식|됨. 입력 위치 또는 별도 상자에 삽입|PptxView.ts:1163-1169, equation.ts:90-121|낮음|

### 글자·단락·표

|PowerPoint 키|기능|MI 지금|근거 파일:줄|Obsidian 충돌|
|---|---|---|---|---|
|Shift+←/→/↑/↓|글자·줄 선택|입력 중 contenteditable 기본 동작 예상. 개체에서는 10씩 이동|EditController.ts:127-131,188-218, ShapeEditor.ts:820|낮음|
|Ctrl+Shift+←/→/↑/↓|단어·단락 선택|입력 중 기본 동작 예상. 한글 경계 미확인|EditController.ts:188-218|미상|
|Home / End|줄 처음 / 끝|입력 중 기본 동작. 뷰에서는 첫 장 / 끝 장|qa/ppt-keys.spec.ts:33-36, DeckViewer.ts:712-717|낮음|
|Ctrl+Home / End|본문 처음 / 끝|입력 중 기본 동작 예상. 뷰에서는 첫 장 / 끝 장|qa/ppt-safety.spec.ts:57-59, DeckViewer.ts:712-717|낮음|
|Ctrl+←/→/↑/↓|단어·단락 이동|입력 중 기본 동작 예상. 개체 미세 이동은 안 됨|EditController.ts:188-218, ShapeEditor.ts:818|낮음 · 입력 중|
|Ctrl+Backspace / Delete|단어 삭제|입력 중 기본 동작 예상. 개체 선택 시 수정 키 검사 전에 개체를 지운다|EditController.ts:188-218, ShapeEditor.ts:800-804|내부 · 삭제 범위 주의|
|Ctrl+Enter|다음 틀, 마지막이면 새 장|다름. 입력을 확정하고 뷰로 복귀|EditController.ts:201-206|가능 · 앱 편집 명령|
|Alt+Shift+← / →|단락 내어쓰기 / 들여쓰기|없음. 입력 중 Tab 계열로 일부 대체|EditController.ts:188-217|가능 · 탐색 키 확인|
|Tab / Shift+Tab|단락 수준 변경|도형에서 확정 후 수준을 올리거나 내린다. 줄 첫머리 조건이 없다|EditController.ts:207-217, formatCommands.ts:110-124|내부 · 셀 이동과 충돌|
|Alt+Shift+↑ / ↓|단락 위 / 아래 이동|없음. 입력 밖에서는 장이 바뀔 수 있다|EditController.ts:188-218, DeckViewer.ts:702-711|내부 · 장 탐색|
|Ctrl+L / E / R / J|왼쪽 / 가운데 / 오른쪽 / 양쪽 맞춤|키 없음. 홈 단락에 네 버튼이 있다. j는 다음 장 가능|tabs.ts:263-266, DeckViewer.ts:702-706|가능 · 특히 Ctrl+E 보기 전환, J 내부|
|Ctrl+T / Ctrl+Shift+F|글꼴 창|없음. Shift+F 조합은 Ctrl까지 누르면 뷰에서 찾기로 갈 수 있다|PptxView.ts:1223-1241, tabs.ts:181-203|가능 · 새 탭 / 전체 검색|
|Ctrl+Shift+> / < 또는 Ctrl+] / [|글자 키우기 / 줄이기|둘 다 없음. 목록에서 크기 선택|tabs.ts:121,191-203, PptxView.ts:1216-1236|가능 · 대괄호 배정 확인|
|Shift+F3|대소문자 전환|없음. 제외 권장|EditController.ts:188-218|미상|
|Ctrl+B / I / U|굵게 / 기울임 / 밑줄|됨. 선택 범위가 없을 때 적용 범위 주의(G-21)|PptxView.ts:132-135,1216-1222, formatCommands.ts:53-75|선점 대응|
|Ctrl+= / Ctrl+Shift++|아래 / 위 첨자|없음. 뷰에서는 =, +가 확대가 될 수 있다|DeckViewer.ts:718-721, format.ts:114-135|가능 · 앱 배율 및 내부 확대|
|Ctrl+Space|글자 서식 지우기|PPT 명령 없음|PptxView.ts:1216-1236, plugin/src/editor/keys.ts:15-20|가능 · MI 찾기¹, 입력기|
|Ctrl+F|찾기|뷰에서 됨. 입력 중에는 전용 찾기 분기 전에 반환|PptxView.ts:132-135,1223-1236,899-920|선점 대응 · 입력 중 미상|
|Ctrl+H / Shift+F4|바꾸기 / 다시 찾기|전용 키 없음. 찾기 창에서 모두 바꾸기 가능|modals.ts:222-244, PptxView.ts:905-914|미상|
|줄 처음 `*`, `-`, `>`, `<>`, `-->`, `=>` 뒤 Space|자동 글머리|자동 변환 없음. 글머리 버튼 사용|EditController.ts:161-166,188-218, tabs.ts:225-241|낮음 · 입력기 조합 주의|
|`1.` 뒤 Space|자동 번호|자동 변환 없음. 번호 버튼 사용|tabs.ts:244-246, EditController.ts:161-166|낮음|
|표 Tab / Shift+Tab|다음 / 이전 셀|**다름**. 확정 후 도형 단락 명령으로 넘어가 표에서 종료|EditController.ts:207-217, formatCommands.ts:117-120|내부 · 수준 변경|
|마지막 셀 Tab|새 행|없음. 표 탭에서 아래에 행 삽입|tabs.ts:760-775, EditController.ts:207-217|내부 · 수준 변경|
|표 Ctrl+Tab|탭 문자 삽입|없음. 전달되면 같은 Tab 분기|EditController.ts:207-217|가능 · 앱 탭 전환|
|표 ↑ / ↓|위 / 아래 행 이동|전용 이동 없음. 셀 본문 안에서 기본 커서 이동 예상|EditController.ts:188-218, tableCommands.ts:65-82|낮음|
|추가 비교 Ctrl+Z / Ctrl+Y|실행 취소 / 다시 실행|입력 중 브라우저에 맡긴다. 편집 밖은 문서 이력. Ctrl+Shift+Z도 다시 실행|PptxView.ts:1223-1227,1244-1252, EditController.ts:227-245|가능 · 포커스별 이력|

### 보기·발표·선택 창·리본

|PowerPoint 키|기능|MI 지금|근거 파일:줄|Obsidian 충돌|
|---|---|---|---|---|
|F5 / Shift+F5|처음부터 / 현재부터 쇼|키 없음. 보기 탭에 두 버튼|tabs.ts:839-855, PptxView.ts:714-720|미상|
|Alt+F5|발표자 보기|없음. 단일 쇼 화면|Presenter.ts:32-38,101-114|미상|
|Ctrl+F1|리본 접기|키 없음. 우측 접기 버튼|Ribbon.ts:186-206|미상|
|Alt+F9 / Shift+F9 / Alt+Shift+F9|안내선 / 눈금 / 눈금자|키 없음. 안내선 관리와 눈금자는 보기 탭. 격자 토글 없음|tabs.ts:892-921, PptxView.ts:810-814|미상|
|F6|창 영역 순환|전용 키 없음. 뷰의 Tab은 개체를 순환|ShapeEditor.ts:782-791, DeckViewer.ts:691-736|가능 · 앱 포커스|
|Ctrl+Shift+Tab|개요 보기|없음. 전달 시 이전 개체나 단락 수준 변경 가능. 제외 권장|ShapeEditor.ts:782-789, EditController.ts:207-217|가능 · 이전 탭|
|Alt+F10|선택 창|키 없음. 보기 → 선택 영역|tabs.ts:884-891, PptxView.ts:805-809|미상|
|선택 창 F2|이름 변경|행 이름 더블클릭. F2는 뷰에서 글자 편집|SelectionPane.ts:72-76,114-137, PptxView.ts:121-125|내부 · 포커스별 분기 필요|
|선택 창 Ctrl+Shift+F / B|앞 / 뒤로|전용 키 없음. 위·아래 버튼. F는 찾기로 갈 수 있다|SelectionPane.ts:87-103, PptxView.ts:1235|가능 · 전체 검색|
|선택 창 Ctrl+Shift+S|숨기기|키 없음. 눈 버튼. 별도 배정 제외 권장|SelectionPane.ts:60-70, PptxView.ts:1204-1214|내부 · 다른 이름 저장과 중복|
|Alt, Alt+H/N/G/K/A/S/R/W …|리본 키 팁과 탭 선택|키 팁 없음. 탭 클릭. Alt+N은 뷰에서 노트 토글 가능. 전체 키 체계 이식 제외 권장|Ribbon.ts:173-189, DeckViewer.ts:728-730|가능 · Windows 앱 메뉴|
|Shift+F10|상황 메뉴|직접 처리 없음. 기본 contextmenu 이벤트 발생 여부와 위치는 실기 확인 필요|ShapeEditor.ts:229-241, DeckViewer.ts:315-319|가능 · 기본 상황 메뉴|
|추가 비교 쇼 중 →/↓/PageDown/Space/Enter/N, ←/↑/PageUp/Backspace/P, Home/End, Esc|다음, 이전, 처음·끝, 종료|됨. 수정 키가 있으면 넘긴다|slideshow.ts:36-67, Presenter.ts:277-302|낮음 · 쇼에서 캡처|

¹ MI의 Ctrl+K와 Ctrl+Space는 `plugin/src/editor/keys.ts:15-20`에 있다. `plugin/src/host.ts:500-526`은 활성 뷰와 포커스를 검사한다. PPT 안에서 항상 검색이 열린다고 단정할 수 없다. 전역 키를 바꾸지 않고 PPT 캔버스·셀·본문·축소판·선택 창별로 검증한다.

## 3. 마우스와 직접 조작

|번호|PowerPoint|MI 지금|불편과 이유|빈도 추정|크기|고칠 파일|근거|
|---|---|---|---|---|---|---|---|
|G-01|글자·셀을 눌러 깜빡이는 입력 위치 확인|**고침 · WP-70A**. 한 번 클릭, 화면 배율과 분리한 커서, 1.06초 반복. Esc로 개체 복귀|낮음 · 기존 불편 해소|매일|S|추가 수정 없음. CaretPainter.ts 유지|office.css:289-325, qa/ppt-caret.spec.ts:44-47,72-97,113-125|
|G-02|글자는 드래그해 범위를 잡고 테두리로 이동|이미 편집 중이면 본문 선택. 첫 누름에서 2px 이상 끌면 이동으로 전환할 수 있다. 셀은 범위 선택|높음 · 단어를 잡다가 상자가 움직일 수 있다. 첫 드래그 차이는 PowerPoint에서 확인 필요|매일|M|ShapeEditor.ts|ShapeEditor.ts:274-287,464-480, dragMath.ts:33|
|G-03|Ctrl+끌기로 복제, Ctrl+Shift로 축 제한 복제. Alt는 맞춤을 잠시 무시|Ctrl은 선택 토글과 흡착 해제. Alt는 포인터를 누를 때 복제. **버그 의심** · 움직이지 않고 떼도 복제 취소 경로가 없다|높음 · 원본 이동·중복 위험. 선택된 도형에서 Alt 클릭 후 개수 확인 필요|매일|M|ShapeEditor.ts, dragMath.ts|ShapeEditor.ts:313-325,366-375,518-520,571|
|G-04|Shift로 수평·수직 이동|이동 중 Shift는 한 축 제한. 처음부터 누르면 선택 토글도 작동한다. 제한 뒤 양축에 흡착을 계산한다|중간 · 선택이 풀리거나 고정 축이 조금 밀릴 수 있다. 후자는 추정|매일|M|ShapeEditor.ts|ShapeEditor.ts:305-325,566-588|
|G-05|Shift·Ctrl 클릭과 둘러싸기로 다중 선택|추가 선택과 배경에서 끌기 가능. 사각형에 일부만 걸쳐도 선택한다|중간 · 밀집된 도형에서 이웃까지 이동할 수 있다. 포함 판정은 PowerPoint에서 확인 필요|자주|S|ShapeEditor.ts, dragMath.ts|ShapeEditor.ts:167,725-731, dragMath.ts:104-106|
|G-06|크기·회전 손잡이와 일부 도형의 노란 조절점|8방향 손잡이와 단일 개체 회전점. 여러 개는 공통 외곽선. 모서리 반경·화살촉 조절점 없음|중간 · 둥근 모서리와 화살표 비례를 맞추기 어렵다|자주|L|SelectionOverlay.ts, ShapeEditor.ts|SelectionOverlay.ts:92-162, dragMath.ts:22-32, picture-2-서식.png|
|G-07|그림은 비율 잠금 상태에 따라 모서리로 비례 확대. Ctrl로 중심 기준, Shift로 비율 제어|Shift+모서리로 비율 계산. Ctrl은 흡착 해제. 일반 그림 전용 비율 잠금과 중심 확대 없음. 비율 계산 뒤 양축을 따로 흡착|높음 · 비교 사진이 늘어나 보일 수 있다. 잠금·Shift 조합은 PowerPoint에서 확인 필요|매일|M|ShapeEditor.ts, dragMath.ts|ShapeEditor.ts:614-665, renderSlide.ts:420|
|G-08|가장자리·중심·같은 간격을 안내하고 정렬 기준 선택|슬라이드·다른 개체·사용자 안내선에 흡착한다. 회전 개체 제한. 단일은 장, 복수는 서로 맞춘다. 배분 명령은 있다|중간 · 같은 간격 안내와 기준 전환이 없어 반복 배치가 느리다|매일|M|ShapeEditor.ts, commands.ts|ShapeEditor.ts:571-588,736-757, commands.ts:152-162,207-222|
|G-09|회전점, Shift 15° 단위, Alt+좌우|단일 회전점과 Shift 15°, 수치·좌우 회전·대칭 가능. 여러 개의 공통 회전점과 키 없음|중간 · 묶지 않고 한 번에 돌리기 어렵다|가끔|M|ShapeEditor.ts, SelectionOverlay.ts|SelectionOverlay.ts:147-151, ShapeEditor.ts:688-700, tabs.ts:688-727|
|G-10|화살표 이동, Ctrl+화살표 미세 조정|화살표는 슬라이드 좌표 1, Shift는 10. Ctrl은 넘긴다. ↑↓는 장 이동 가능|높음 · 선을 맞추다가 장이 바뀐다. 이동량은 PowerPoint에서 확인 필요|매일|S|ShapeEditor.ts, DeckViewer.ts|ShapeEditor.ts:818-839, DeckViewer.ts:691-711|
|G-11|확대, 맞춤, 스크롤 막대로 화면 이동|Ctrl+휠과 0, ± 지원. 확대 시 스크롤 가능하지만 막대는 숨긴다. 손으로 잡아 이동하는 처리 없음|중간 · 확대 후 현재 위치와 남은 영역을 알기 어렵다|자주|M|DeckViewer.ts, office.css|DeckViewer.ts:718-744, office.css:188-200|
|G-12|텍스트 상자를 클릭하거나 끌어 위치와 폭 지정|삽입 즉시 중앙에 폭 40%, 높이 12% 상자를 만들고 선택한다|높음 · 짧은 주석마다 이동·크기 조절이 붙는다|매일|M|insertCommands.ts, ShapeEditor.ts|insertCommands.ts:15-19,37-46,56-59, tabs.ts:595-602|
|G-13|도형 선택 후 원하는 자리에 끌어 그린다|12개 프리셋과 선. 도형은 중앙에 25%×22%, 선은 폭 30%로 생성|높음 · 흐름도에서 처음부터 위치를 잡을 수 없다|자주|M|insertCommands.ts, ShapeEditor.ts|tabs.ts:106-119,423-439, insertCommands.ts:49-64|
|G-14|직선·꺾은선·곡선의 양 끝을 도형에 연결하고 이동 시 추적|기존 꺾은선·곡선·화살촉은 그린다. 새 선은 직선이다. 연결점 지정·재연결·연동 이동 경로가 없다|높음 · 도형을 옮긴 뒤 화살표가 잘못된 대상을 가리킬 수 있다|자주|L|ShapeEditor.ts, insert.ts, connector.ts|connector.ts:22-48,69-84, insert.ts:172-201, ShapeEditor.ts:591-597|
|G-15|표 전체 크기와 열·행 경계를 각각 끈다|외곽 프레임 조절과 셀 드래그 선택만 있다. 열 폭과 행 높이는 별도로 읽는다. 내부 경계 쓰기 없음|높음 · 숫자 열만 맞추기 어렵다. 외곽 변경 후 내부 치수 일치는 재열기 확인 필요|매일|L|ShapeEditor.ts, tableCommands.ts, table.ts|ShapeEditor.ts:465-474,534-537, renderSlide.ts:427-447, tableCommands.ts:142-223|
|G-16|축소판 Ctrl·Shift 다중 선택 후 이동·복사·삭제|한 장은 삽입선에 끌어 재정렬 가능. 클릭하면 뷰로 복귀한다. 내보낼 장은 현재 경로 한 개. 여러 장 가져오기는 가능|높음 · 세 장을 다른 파일로 옮길 때 선택과 복사를 반복한다|매일|L|DeckViewer.ts, copy.ts, slideCommands.ts|DeckViewer.ts:310-320,384-424, copy.ts:46-55, qa/office.spec.ts:191-203|
|G-17|빈 곳·축소판 우클릭으로 레이아웃, 배경, 숨기기 등 접근|빈 곳은 붙여넣기·새 장·삭제. 축소판은 여기에 복사·잘라내기·복제·위아래 이동·삽입 링크 복사 추가|중간 · 기존 장의 레이아웃 변경과 숨기기를 바로 찾지 못한다|자주|M|PptxView.ts|menu-slide-empty.png, menu-thumb.png, PptxView.ts:615-674,1003-1024|
|G-18|도형·그림별로 서식, 크기, 자르기·그림 변경 등 제공|둘 다 잘라내기·복사·복제·삭제·맨 앞·맨 뒤. 복수·그룹이면 그룹·해제 추가. 자르기는 미니 도구에 있다|중간 · 그림을 바꾸거나 도형을 조정할 때 다른 위치를 찾는다|매일|S|PptxView.ts|menu-shape.png, menu-picture.png, PptxView.ts:960-1002|
|G-19|선택 글자에서 우클릭해 복사·붙여넣기·글꼴·단락 접근|**버그 의심 · 화면 확인**. 입력 중 메뉴가 비었다. 편집 중 도형 메뉴 처리기가 일찍 반환한다|높음 · 글자 범위를 다시 잡아야 할 수 있다|매일|M|PptxView.ts, ShapeEditor.ts|menu-editing-text.png, ui.txt:12, ShapeEditor.ts:229-240, PptxView.ts:341-344|
|G-20|셀 우클릭으로 삽입·삭제·병합·분할|**버그 의심 · 화면 확인**. 셀 커서가 있는 장면에서 메뉴가 비었다. 개체 메뉴에도 셀 명령이 없다. 모든 표 상태로 일반화하지 않는다|높음 · 한 칸을 고칠 때마다 상단 표 탭으로 이동한다|매일|M|PptxView.ts, ShapeEditor.ts|menu-table.png, ui.txt:36, PptxView.ts:960-1002, ContextToolbar.ts:114-135|

## 4. 텍스트 편집

|번호|PowerPoint|MI 지금|불편과 이유|빈도 추정|크기|고칠 파일|근거|
|---|---|---|---|---|---|---|---|
|G-21|선택 글자, 커서의 입력 서식, 현재 단락과 선택 셀을 구분|**버그 의심 · 코드**. 범위 선택 시 글자 단위 적용. 커서만 있으면 선택 범위가 없다고 보고 도형 본문 또는 표의 모든 셀에 적용할 수 있다. 단락도 같은 경로|높음 · 셀 하나의 강조가 전체 표로 번질 수 있다|매일|L|textSelection.ts, formatCommands.ts|textSelection.ts:26-28, formatCommands.ts:30-40,53-100, PptxView.ts:738-761|
|G-22|커서 위치의 글꼴·크기·강조와 해당 단락 정렬 표시|개체의 모든 글자를 집계한다. 굵게는 전부 굵어야 켜진다. 정렬은 첫 값, 글머리는 하나라도 있으면 켠다|높음 · 섞인 본문의 굵은 단어를 다시 눌러도 예상과 다른 값이 될 수 있다|매일|M|formatCommands.ts, textSelection.ts|formatCommands.ts:180-220, tabs.ts:148-165|
|G-23|직전 서식이나 현재 입력 서식을 이어 쓴다|저장 시 원래 글자 묶음을 복제하고 없으면 첫 묶음이나 끝 서식을 쓴다. 새 입력 전용 서식 상태는 보이지 않는다|높음 · 색·첨자가 바뀌는 경계에서 다음 글자의 서식이 불확실하다. 경계별 결과는 추정|매일|M|textEdit.ts, EditController.ts|textEdit.ts:38-58,105-123, EditController.ts:127-158|
|G-24|설치 글꼴과 테마 글꼴 선택, 크기 직접 입력과 증감|고정 글꼴 11개, 크기 20개. 목록에 없는 글꼴은 빈칸으로 보인다. 한글 전용 글꼴 선택지가 없고 현재 크기를 반올림한다. 크기 키 없음|높음 · 원본 양식의 글꼴과 10.5pt 같은 크기를 재지정하기 어렵다|매일|M|tabs.ts, Ribbon.ts|tabs.ts:121-135,181-203, Ribbon.ts:304-318, table-0-홈.png|
|G-25|Ctrl+Shift+C/V로 서식을 복사하고 반복 적용|**버그 의심 · 키 분기**. 개체 선택 상태에서 일반 C/V와 섞인다. 서식 탭 명령은 공통 글자 속성과 첫 도형의 단색 채움·윤곽색 위주다|높음 · 복사해 둔 내용을 잃거나 서식 대신 개체가 추가된다|매일|M|PptxView.ts, formatCommands.ts|PptxView.ts:1184-1187,1225-1236, formatCommands.ts:413-459|
|G-26|기호·번호 뒤 Space로 목록을 시작하고 Enter로 이어 쓴다|글머리·번호 버튼은 있다. 자동 시작, 빈 항목 Enter로 종료하는 전용 규칙 없음. 기존 번호 표시는 지원|중간 · 결과 요약을 적다가 리본으로 이동한다. 자동 시작은 PowerPoint 설정에 좌우된다|매일|M|EditController.ts, textEdit.ts|tabs.ts:225-247, EditController.ts:161-218, text.ts:239-316|
|G-27|Tab과 Alt+Shift+화살표로 수준·순서 변경|Tab은 입력을 닫고 해당 도형 단락의 수준만 바꾼다. 위아래 단락 이동 키와 네 방향 조합 없음|높음 · 항목 재정렬 후 다시 진입해야 한다|자주|M|EditController.ts, formatCommands.ts|EditController.ts:207-217, PptxView.ts:310-319, formatCommands.ts:110-124|
|G-28|단락 맞춤 키, 줄 간격 수치, 앞뒤 간격 조정|네 맞춤 버튼, 줄 간격 1·1.15·1.5·2배와 상하 정렬. 앞뒤 간격은 읽지만 편집 UI 없음|높음 · 한 줄을 줄이려고 숨은 메뉴를 반복해서 연다|매일|M|PptxView.ts, tabs.ts, format.ts|tabs.ts:263-294, text.ts:156-158|
|G-29|넘치면 글자를 줄이거나 상자를 늘리는 자동 맞춤 선택|기존 normAutofit의 축소율과 줄 간격 감소값은 읽는다. 새 입력에 따라 다시 맞추는 설정과 계산 경로는 찾지 못했다|높음 · 긴 한글 문장과 수치가 넘칠 위험. 실제 잘림은 추정|자주|L|text.ts, renderSlide.ts, textEdit.ts|text.ts:47-72, renderSlide.ts:275-295, tabs.ts:225-295|
|G-30|본문에 원본 서식·대상 서식·텍스트를 골라 붙인다|입력 중 텍스트가 있으면 즉시 일반 텍스트 삽입. 개체로 붙일 때만 후속 옵션으로 간다|높음 · 문장 일부의 단위·색·굵기를 다시 지정한다|매일|L|PptxView.ts, system.ts, paste.ts|system.ts:53-64,95-99, PptxView.ts:1043-1052,1063-1073|
|G-31|입력 중 Ctrl+Z와 리본에서 최근 입력을 되돌린다|입력 중 Ctrl+Z는 브라우저에 맡긴다. 확정할 때 문서 이력 한 건을 기록한다. 리본 활성 여부는 문서 이력 기준|높음 · 같은 순간 키와 버튼의 취소 단위가 다를 수 있다. 묶음 단위는 MI와 PowerPoint에서 확인 필요|매일|M|EditController.ts, History.ts, PptxView.ts|EditController.ts:188-218,227-245, PptxView.ts:824-827,1223-1227,1244-1252|
|G-32|언어 설정에 따라 맞춤법 표시·검토|본문 편집에서 spellcheck를 끈다|낮음 · 오자를 수동 검토한다. 외부 전송 방식은 제외 권장|가끔|S|EditController.ts|EditController.ts:127-131|
|G-33|한글 조합 중 확정 키와 편집 명령을 구분|조합 이벤트, isComposing, 229 방어가 있다. 실제 한글 입력기에서 조합 직후 저장·이동·취소는 미확인|중간 · 끝 글자 중복·유실 여부를 먼저 확인한다. 결함으로 확정하지 않는다|매일|M|EditController.ts, PptxView.ts|EditController.ts:145-146,180-193, PptxView.ts:121-129,1162-1164|
|G-34|찾기·다음 찾기·한 건 또는 전체 바꾸기|대소문자 옵션, 결과 목록, 모두 바꾸기 가능. 표·그룹 포함, 마스터 제외. 결과는 도형 선택. 입력 중 Ctrl+F와 한 건 바꾸기 제약|중간 · 여러 장에서 같은 표기 중 일부만 교정하기 어렵다|자주|M|PptxView.ts, modals.ts, findReplace.ts|findReplace.ts:157-181, modals.ts:222-244, PptxView.ts:899-920,1223-1236|
|G-35|Ctrl+Enter로 다음 자리 표시자, 마지막이면 새 장|입력 확정 후 뷰로 돌아간다|중간 · 양식을 연속 채우려면 다음 틀을 직접 찾는다|자주|M|EditController.ts, slideCommands.ts|EditController.ts:201-205, PptxView.ts:305, slideOps.ts:113-126|
|G-36|위·아래 첨자, 서식 지우기, 링크 키|기존 첨자는 표시한다. 편집 키와 첨자 버튼은 없다. 링크는 홈에서 URL 입력|중간 · 단위와 지수 표기가 번거롭다. 붙여넣기 후 특히 불편하다|자주|M|format.ts, tabs.ts, PptxView.ts|renderSlide.ts:368, format.ts:114-135, tabs.ts:204-223, PptxView.ts:923-930|

## 5. 보고서 개체와 문서 작업

|번호|PowerPoint|MI 지금|불편과 이유|빈도 추정|크기|고칠 파일|근거|
|---|---|---|---|---|---|---|---|
|G-37|표에서 Tab·Shift+Tab, 위아래 이동과 마지막 셀의 새 행|**버그 의심 · 코드**. Tab이 편집을 확정한 뒤 표를 받지 않는 도형 명령으로 간다. 셀 간 이동과 행 추가 없음|높음 · 연속 수치 입력을 매번 마우스로 이어 간다|매일|M|EditController.ts, tableCommands.ts|EditController.ts:207-217, formatCommands.ts:117-120, tableCommands.ts:142-155|
|G-38|표 격자 삽입, 스타일·테두리·셀 여백·행열 균등 분배|삽입 창은 1~12행, 1~10열 슬라이더다. 이후 행·열 추가와 삭제, 병합·분할·채움 가능. 테두리는 렌더링 위주|높음 · 기존 표준 양식과 경계선·행 높이를 통일하기 어렵다|자주|L|modals.ts, tabs.ts, tableCommands.ts, table.ts|modals.ts:82-107, table-5-표.png, renderSlide.ts:445-477|
|G-39|Excel 범위를 원본 서식·그림 등으로 가져온다|Office 데이터와 HTML 표 경로가 다르다. HTML은 병합·채움·정렬·굵기·글자색을 옮기지만 14pt와 새 표 틀을 사용한다|높음 · 열 폭, 테두리, 소수점 표기 모양을 대조해야 한다. 범위별 실제 손실은 미확인|매일|L|html.ts, paste.ts, table.ts|system.ts:95-99, paste.ts:15-52,59-68, qa/office-live.spec.ts:31-32|
|G-40|그림 교체로 기존 배치 유지. 자르기와 보정·압축 제공|보관함에서 선택하거나 붙인다. 새 그림은 장의 절반 이내로 축소해 중앙 배치. 자르기·초기화 가능. 교체·보정·압축 UI 없음|높음 · 같은 위치에 새 결과 이미지를 매번 맞춰야 한다|매일|M|PptxView.ts, insertCommands.ts, CropController.ts|modals.ts:16-28, insertCommands.ts:75-93, tabs.ts:666-685, picture-2-서식.png|
|G-41|Office 벡터 그림을 보고 확대한다|브라우저가 표시하지 못하는 EMF·WMF 등은 대체 표시를 쓴다|높음 · 원본 그래프가 빠진 채 공유될 위험. 형식별 지원은 PowerPoint에서 확인 필요|가끔|L|renderSlide.ts, png.ts|renderSlide.ts:377-398, deckPdf.ts:39-45|
|G-42|XY 산점도는 계열마다 각 점의 X·Y 쌍을 사용한다|**버그 의심 · 코드**. X 캐시를 공통 categories의 빈 인덱스에만 채운 뒤 모든 계열이 같은 xs[i]를 쓴다. 숫자 해석 실패 시 선 그래프로 간다|높음 · 서로 다른 측정 위치가 같아 보일 수 있다. 미리보기·PDF를 먼저 대조한다|자주|L|chart.ts, renderChart.ts|chart.ts:155-175,192-195, renderChart.ts:638-658|
|G-43|차트 삽입, 데이터·계열·축·추세선 편집|캐시로 막대·꺾은선·영역·원·도넛·산점도 등을 그린다. 방사형은 선 그리기 경로다. 차트 생성·데이터 편집 UI 없음|높음 · 수치 교체와 축 범위 변경은 원본 도구에 돌아가야 한다|자주|L|chart.ts, renderChart.ts, tabs.ts|chart.ts:10-15, renderChart.ts:63-90, tabs.ts:587-625, none-1-삽입.png|
|G-44|Alt+=, 수식 구조와 기호를 본문에서 편집|Alt+=, LaTeX 입력 창과 미리보기, 기존 수식 수정, 인라인·별도 OMML 삽입 지원|중간 · 시각적으로 분수 내부를 직접 고치기 어렵다. 복잡한 식의 왕복은 미확인|가끔|M|equation.ts, latex.ts|equation.ts:38-78,90-121, qa/office.spec.ts:184-190|
|G-45|도형의 채움·선·화살촉·그림자·투명도 등 편집|단색·윤곽·7개 두께·3개 선 패턴과 모양 변경. 기존 그라데이션·그림자 표시는 보이지만 같은 효과 작성 UI가 없다|중간 · 강조 박스의 원본 효과를 새로 만들기 어렵다|자주|M|tabs.ts, format.ts|tabs.ts:380-419,630-659, editing.png|
|G-46|그룹·해제·다시 그룹과 앞뒤 이동 키|그룹·해제·한 단계 및 맨 앞뒤 명령은 있다. 키와 다시 그룹 없음|높음 · 그림과 설명을 묶고 푸는 작업이 메뉴 왕복이 된다|매일|M|PptxView.ts, commands.ts|commands.ts:99-103,244-307, PptxView.ts:989-1001,1225-1236|
|G-47|Ctrl+M, 복제, 축소판 이동 키와 숨기기|새 장·복제·삭제·한 칸 이동과 드래그 가능. Ctrl+M과 전용 재배치 키 없음. 숨김은 아이콘으로 읽는다|높음 · 반복 장표 추가와 발표 분량 조정이 느리다|매일|M|PptxView.ts, DeckViewer.ts, slideCommands.ts|slideCommands.ts:22-50,82-101, DeckViewer.ts:445-446, menu-thumb.png|
|G-48|레이아웃 미리보기, 현재 장에 다시 적용, 초기화|현재 레이아웃을 기본으로 새 장 생성. 이름·내부 경로 목록에서 다른 레이아웃으로 추가 가능. 기존 장 변경·초기화 없음|높음 · 잘못 고른 양식을 복구하려면 새 장에 옮겨야 한다|자주|L|modals.ts, slideCommands.ts, slideOps.ts|modals.ts:42-65, PptxView.ts:938-949, slideCommands.ts:22-34|
|G-49|템플릿으로 새 문서 생성, 마스터·테마·공통 글꼴 편집|POTX에서 별도 PPTX 생성, 레이아웃·마스터 상속과 배경색 변경 지원. 마스터·테마 편집 UI 없음|높음 · 여러 장의 공통 서식을 한 번에 고치기 어렵다|자주|L|parse.ts, slideOps.ts, tabs.ts|documents.ts:18-31, parse.ts:164-193, tabs.ts:733-753, qa/office.spec.ts:223-227|
|G-50|다른 문서에서 여러 장·개체를 복사하고 원본 또는 대상 테마 선택|Office 형식으로 가져와 원본 우선 적용. 사후에 대상 테마·그림·텍스트로 전환. 대상 테마는 현재 레이아웃으로 연결한다. 자료와 권한에 따라 결과가 다르다|높음 · 다른 비율·테마의 틀과 줄바꿈을 사후 확인해야 한다. 원본 보존 실패를 단정하지 않는다|매일|L|importSlides.ts, importShapes.ts, paste.ts|PptxView.ts:1066-1118, importSlides.ts:75-125, paste.ts:57-72|
|G-51|전환 전용 탭과 여러 효과·시간 설정|애니메이션 탭에 전환 8종과 없음, 속도·방향. 쇼에서 장 전환 재생. 전체 적용 UI 없음|낮음 · 동일 전환을 반복 적용해야 한다|드묾|M|animationTab.ts, slideshow.ts|animationTab.ts:37-55, Presenter.ts:188-201, none-4-애니메이션.png|
|G-52|개체 효과·시작·순서·시간축과 쇼 미리보기|페이드·닦아내기·날아오기, 시작·삭제·제한적 재정렬 지원. 쇼는 장 전환 중심이며 개체별 클릭 단계 재생 경로를 찾지 못했다|중간 · 순차 공개할 내용이 한꺼번에 보일 수 있다. 실기 확인 필요|가끔|L|Presenter.ts, animationTab.ts, animationCommands.ts|animationTab.ts:115-159,179-187, Presenter.ts:171-201,285-302|
|G-53|F5·Shift+F5, 발표자 화면, 발표 중 링크 이동|보기 버튼과 단일 전체 화면 쇼, 숨김 건너뛰기·리모컨 키 지원. 쇼에서 링크를 끈다. 시작 키와 발표자 전용 화면 없음|높음 · 즉시 발표와 부록 링크 이동이 막힌다|자주|M|PptxView.ts, Presenter.ts|tabs.ts:839-855, Presenter.ts:32-38,177-178, slideshow.ts:25-53|
|G-54|발표자 노트를 쓰고 발표할 때 참고|n 또는 보기에서 기존 노트를 읽는다. 일반 div로 그려 편집할 수 없다|중간 · 설명과 예상 질문을 같은 파일에 남기기 어렵다|자주|M|DeckViewer.ts, parse.ts|DeckViewer.ts:507-515,728-730, parse.ts:263-264|
|G-55|검토 메모와 답글, Ctrl+Alt+M|검토 메모 명령·목록 없음. 발표자 노트와 별개|중간 · 검토 요청을 개체 옆에 남기기 어렵다|가끔|L|tabs.ts, parse.ts|tabs.ts:524-559,835-940, ui.txt:2-8|
|G-56|슬라이드 날짜·번호·바닥글, 노트·유인물 머리글 설정|일괄 설정 UI 없음. 새 장 생성 시 날짜·바닥글·장 번호 틀을 복제하지 않는다. 마스터 자리 표시자도 그림 목록에서 제외|중간 · 양식 번호와 날짜 누락 가능성. 파일별 확인 필요|자주|L|slideOps.ts, parse.ts, tabs.ts|slideOps.ts:113-126, parse.ts:179-193,214-233|
|G-57|PDF·이미지 출력 범위와 품질 선택|현재 장 PNG, 숨김 제외 전체 PDF. 2배로 렌더링한다. PDF는 장마다 이미지다|높음 · PDF 글자 검색·복사가 어렵고 일부 장만 내보내기 어렵다|자주|L|documents.ts, deckPdf.ts, pdf.ts|documents.ts:34-53, deckPdf.ts:19-52, tabs.ts:923-940|
|G-58|Ctrl+P, 장 범위·유인물·노트 인쇄|printDeck 함수는 있으나 앱 내 호출부와 인쇄 버튼은 찾지 못했다. PDF를 거쳐야 한다|중간 · 검토용 여러 장 모아찍기에 단계가 늘어난다|가끔|M|deckPdf.ts, tabs.ts|deckPdf.ts:66-117, tabs.ts:923-940, ui.txt:8|
|G-59|다른 이름으로 저장해 보고서 버전을 분리|Ctrl+S와 닫기 저장, 실패 시 조건부 수정본 저장. 일반적인 다른 이름 저장 UI 없음|높음 · 기존 파일에서 분기할 때 원본을 먼저 복제해야 한다|자주|M|PptxView.ts, documents.ts|PptxView.ts:1203-1215,1264-1287,1305-1319|
|G-60|보호 정책에 따라 허용된 열람·복사·출력만 제공|권한별로 명령을 제한한다. 보호 문서의 리본이 없는 시험 사례가 있다. 보호 형식별 일치는 PowerPoint에서 확인 필요|중간 · 비활성 이유가 보이지 않으면 기능 누락으로 오인한다. 권한 제한은 유지한다|가끔|S|PptxView.ts|PptxView.ts:260-284,1172-1205, qa/office.spec.ts:219-222|

**먼저 재현할 두 사례.** G-42는 X값이 각각 [1, 2]와 [1, 4]인 두 계열에 서로 다른 Y값을 넣는다. 두 번째 계열의 끝점은 X=4여야 한다. 원본, MI, MI에서 만든 PDF를 대조한다. G-21은 두 셀의 서식이 다른 표에서 두 번째 셀에 커서만 놓고 Ctrl+B 후 한 글자를 입력한다. 다른 셀·기존 글자·새 글자를 따로 비교한다. 저장과 재열기 후에도 확인한다. 두 사례 모두 아직 실행하지 않았다.

## 6. 화면 구성과 조작감

|번호|PowerPoint|MI 지금|불편과 이유|빈도 추정|크기|고칠 파일|근거|
|---|---|---|---|---|---|---|---|
|G-61|홈에서 글꼴과 단락을 함께 쓰고 선택 대상별 탭을 연다|홈·삽입·서식·디자인·애니메이션·보기와 상황별 표 탭. 홈에서 실행 취소·클립보드·슬라이드·글꼴 순으로 폭을 쓴다. 뒤쪽 묶음은 통째로 더 보기로 간다|높음 · 1440에서도 단락이 가려진다. 입력 시 단락과 글꼴을 먼저 보일 필요가 있다|매일|M|Ribbon.ts, tabs.ts|table-0-홈.png, ui.txt:29-35, tabs.ts:524-559, Ribbon.ts:154-170|
|G-62|그림 선택 시 그림 전용 도구를 우선 제공|그림 선택 때도 글꼴·도형 변경 등 일반 명령이 활성화된다. **버그 의심** · 일부는 실행 대상이 없어 보인다|중간 · 누를 수 있는 동작과 실제 가능한 동작을 구분하기 어렵다|매일|S|tabs.ts, ContextToolbar.ts|ui.txt:21-23, picture-2-서식.png, tabs.ts:148-165,636-644, formatCommands.ts:30-42|
|G-63|주요 도구 설명에 단축키, Alt로 키 팁 확인|버튼 설명은 대부분 명령명이다. 수식은 Alt+=를 안내한다. 리본 키 팁 체계 없음|중간 · 지원하는 키도 발견하기 어렵다|매일|S|Ribbon.ts, tabs.ts, i18n.ts|Ribbon.ts:255-259,275-280, tabs.ts:204-207,602, ui.txt:3|
|G-64|글자 범위를 선택하면 미니 서식 도구를 쓸 수 있다|개체 위에는 굵게·기울임·채움·윤곽·자르기·표 메뉴 등이 조건별로 뜬다. 입력 중 숨긴다|높음 · 글자를 고치는 순간 가까운 버튼이 사라진다. 표시 설정은 PowerPoint에서 확인 필요|매일|M|ContextToolbar.ts|ContextToolbar.ts:70-121, menu-shape.png, menu-editing-text.png|
|G-65|서식 창에서 채움·선·효과·크기·텍스트 옵션을 조정|선택 영역에 이름·위치·크기·회전 편집과 내부 경로·XML을 표시한다. 길이는 px와 EMU 중심|중간 · cm 기준 양식을 맞추려면 환산해야 하고 효과를 찾기 어렵다|자주|M|InspectorPane.ts|InspectorPane.ts:121-182, PptxView.ts:450-475|
|G-66|상태 표시줄에서 보기 전환과 배율 슬라이더 사용|장 번호·저장 상태·선택 수 또는 치수·좌표, 쇼·노트·배율 버튼. 배율 숫자를 누르면 맞춤. 오른쪽 앱 상태와 공간을 나눈다|중간 · 좁으면 선택 정보가 잘리고 배율 직접 조절이 느리다|매일|M|DeckViewer.ts, office.css|DeckViewer.ts:175-200, PptxView.ts:594-611, office.css:1155-1163, narrow.png|
|G-67|테두리·삽입점·리본 포커스로 키가 작동할 대상을 구분|축소판, 표 외곽, 셀, 본문에 비슷한 강조색이 겹친다. 편집 중 점선과 커서는 있다. 축소판 클릭 후 포커스는 뷰다|높음 · Ctrl+A·Delete·Tab이 어디에 적용되는지 읽기 어렵다|매일|M|office.css, SelectionOverlay.ts, DeckViewer.ts|table-0-홈.png, office.css:128-129,273-282, DeckViewer.ts:310-314|
|G-68|빈 레이아웃은 비어 있고 제목·내용 틀은 입력을 안내한다|새 레이아웃의 틀은 비어 있다. 선택 창과 노트에는 빈 상태 문구가 있다. 틀 전용 안내는 코드상 불분명하다|중간 · 첫 입력 위치를 찾기 어려울 수 있다. 빈 틀 첫 화면은 추정|자주|S|renderSlide.ts, i18n.ts|slideOps.ts:97-126, renderSlide.ts:202, SelectionPane.ts:48-52, DeckViewer.ts:507-515|
|G-69|축소판 구역 너비를 조정해 본문 공간 확보|캡처에서 왼쪽 탐색과 168px 축소판이 남는다. 1440×900에서 약 69%, 1000×700에서 34%. 보기의 표시·내보내기도 더 보기로 이동|높음 · 작은 표를 읽으려고 먼저 패널을 닫아야 한다. 폭을 줄이거나 접는 조작을 가까이 둔다|자주|M|DeckViewer.ts, Ribbon.ts, office.css|editing.png, narrow.png, office.css:103-112, Ribbon.ts:154-170|
|G-70|어두운 앱 테마에서도 문서 색을 구분한다. 설치본의 캔버스 전환은 PowerPoint에서 확인 필요|슬라이드는 자체 색과 light 색상 체계를 유지한다. 밝은 합성 슬라이드의 양쪽 테마 흰 배경을 확인하는 시험이 있다|낮음 · 색 보존은 유지한다. 어두운 도형 위 커서와 손잡이 대비는 실기 미확인|자주|S|office.css|office.css:212-217, qa/office.spec.ts:111-121, qa/ppt-caret.spec.ts:88-95|
|G-71|선택 창에서 키로 이름·순서·숨김 변경|이름 더블클릭, 눈 버튼, 위·아래 버튼과 Ctrl·Shift 추가 선택은 된다. 전용 키가 없다|중간 · 겹친 개체를 정리할 때 손이 자주 마우스로 간다|자주|M|SelectionPane.ts|SelectionPane.ts:60-103,114-137|
|G-72|수정 키 조합은 각 명령으로 구분한다|**버그 의심 · 코드**. 뷰가 수정 키를 거르지 않고 j/k/n, +/−, 방향키를 처리한다. Ctrl+K/J·Ctrl+방향키도 도착하면 장 이동 가능|높음 · 링크·정렬을 시도하다 편집 위치를 잃는다|매일|S|DeckViewer.ts, PptxView.ts|DeckViewer.ts:691-736, PptxView.ts:1223-1242|

### 실제로 몇 번 누르는가

대상은 이미 선택되어 있고 홈 탭이 열려 있다고 가정했다. 버튼·탭·메뉴 항목을 각각 한 번으로 센다. 키 조합은 한 번이다. 드래그와 파일 선택은 따로 적었다. MI는 캡처와 코드에서 경로를 센 추정치다. PowerPoint는 펼친 기본 리본 기준이며 설치본의 실제 배치는 PowerPoint에서 확인 필요다.

|작업|PowerPoint|MI 1440×900|차이를 줄이는 방법|
|---|---|---|---|
|가운데 맞춤|Ctrl+E 1회 또는 홈 1회|더 보기 → 가운데 2회|G-28·61. 네 맞춤 키를 연결하고 단락을 앞에 둔다|
|서식 복사 후 적용|키 2회와 대상 선택|서식 → 복사 → 대상 선택 → 붙여넣기. 대상 선택 외 3회|G-25. 문자 범위와 도형을 구분한다|
|표 아래 행 추가|마지막 셀 Tab 1회|표 → 아래에 삽입 2회. 표 탭이 열렸으면 1회|G-37. 입력을 유지한다|
|텍스트 상자 만들기|삽입 → 텍스트 상자 2회와 위치 지정|삽입 → 텍스트 상자 2회 뒤 이동·폭 조절|G-12. 첫 끌기로 위치·폭을 정한다|
|그림 자르기 시작|그림 서식 → 자르기 2회|미니 도구 1회 또는 서식 → 자르기 2회|G-40·64. 가까운 버튼을 유지한다|
|현재 장 발표|Shift+F5 1회|하단 발표 1회 또는 보기 → 현재부터 2회|G-53. 키도 연결한다|
|선택 창 열기|Alt+F10 1회|보기 → 선택 영역 2회. 좁으면 더 보기까지 3회|G-69·71. 키와 너비 조절을 지원한다|

근거는 `table-0-홈.png`, `table-5-표.png`, `picture-2-서식.png`, `editing.png`, `narrow.png`, `tabs.ts:554-559,835-891`, `DeckViewer.ts:189-193`이다.

## 7. MI가 더 나은 점

- 축소판에서 삽입 링크를 복사해 노트와 보고서의 특정 장을 연결한다. 같은 설명을 두 곳에 적을 필요가 줄어든다. `menu-thumb.png`, `PptxView.ts:651-685`.
- 그림 자르기를 개체 바로 위에서 시작한다. 선택한 개체의 치수·좌표도 아래에 바로 보인다. `picture-2-서식.png`, `PptxView.ts:594-611`.
- 파일 구조를 조사할 때 선택한 개체의 XML과 저장 단위를 바로 볼 수 있다. 서식이 깨진 이유를 찾는 데 유용하다. `InspectorPane.ts:140-182`.

## 8. 구현 묶음 제안

**1차 우선순위 20개**는 G-42 → G-21 → G-25 → G-37 → G-03 → G-16 → G-15 → G-30 → G-19 → G-20 → G-24 → G-22 → G-07 → G-39 → G-72 → G-28 → G-47 → G-40 → G-14 → G-50 순이다. G-19와 G-20은 한눈에 표에서 하나로 묶었다. 수치 오독·의도하지 않은 변경, 반복 횟수, 대체 경로 유무 순으로 판단했다. G-01은 고쳤으므로 회귀만 확인한다.

아래는 병렬 작업 시 파일 소유권 제안이다. 각 행에서 먼저 할 번호는 1차 범위다. G-28은 맞춤 키, G-47은 Ctrl+M과 축소판 이동 키부터 연결한다. 뒤의 번호는 후속 후보이며 한 번에 전부 구현하지 않는다. 파일 경로는 `plugin/src/office/` 기준이다. `qa/`와 `plugin/styles/`는 저장소 기준이다. 여러 파일이 필요한 항목은 주 담당이 한 곳이며 다른 담당의 변경을 합친 뒤 검증한다.

|묶음|먼저 할 번호|후속 후보|단독 소유 파일|합친 뒤 확인할 결과|
|---|---|---|---|---|
|A · 키와 우클릭 명령|G-25, G-19, G-20, G-28, G-47|G-17, G-18, G-34, G-46, G-53, G-59, G-60|view/PptxView.ts, edit/commands.ts, edit/findReplace.ts, ui/modals.ts, source/documents.ts, qa/ppt-keys.spec.ts|서식 복사로 일반 클립보드가 바뀌지 않는다. 글자·셀 메뉴가 선택을 유지한다. 키는 활성 PPT에서만 동작한다.|
|B · 입력과 셀 이동|G-21, G-37, G-22|G-23, G-26, G-27, G-29, G-31, G-32, G-33, G-35, G-36|edit/EditController.ts, edit/textSelection.ts, edit/textEdit.ts, edit/formatCommands.ts, edit/History.ts, ooxml/format.ts, pptx/text.ts, qa/ppt-caret.spec.ts|다른 셀의 서식이 유지된다. 병합 셀을 건너뛰고 마지막 Tab은 행을 한 번만 추가한다. 한글 입력·취소·저장 후 커서를 확인한다.|
|C · 캔버스와 표 경계|G-03, G-15, G-07, G-40, G-14|G-02, G-04, G-05, G-06, G-08, G-09, G-10, G-12, G-13, G-38, G-45|edit/ShapeEditor.ts, edit/SelectionOverlay.ts, edit/dragMath.ts, edit/insertCommands.ts, edit/CropController.ts, edit/tableCommands.ts, edit/geometryWrite.ts, ooxml/table.ts, ooxml/insert.ts, render/connector.ts|누르기만 하면 복제되지 않는다. 복제·취소 한 번으로 원상 복구된다. 그림 비율·열 폭·연결점이 재열기 후 유지된다.|
|D · 축소판과 리본|G-16, G-24, G-72|G-11, G-48, G-54, G-61, G-62, G-63, G-64, G-65, G-66, G-67, G-68, G-69, G-70, G-71|render/DeckViewer.ts, edit/slideCommands.ts, clipboard/copy.ts, ui/Ribbon.ts, ui/tabs.ts, ui/SelectionPane.ts, ui/InspectorPane.ts, ui/ContextToolbar.ts, i18n.ts, plugin/styles/office.css|연속·비연속 선택을 원래 순서대로 복사한다. Ctrl+K/J로 장이 바뀌지 않는다. 두 화면 폭과 양쪽 테마에서 단락과 포커스를 확인한다.|
|E · 차트와 문서 간 복사|G-42, G-30, G-39, G-50|G-41, G-43, G-44, G-49, G-51, G-52, G-55, G-56, G-57, G-58|pptx/chart.ts, render/renderChart.ts, render/renderSlide.ts, pptx/parse.ts, clipboard/system.ts, clipboard/html.ts, clipboard/paste.ts, clipboard/importSlides.ts, clipboard/importShapes.ts, ooxml/slideOps.ts, export/deckPdf.ts, export/pdf.ts, export/png.ts, ui/equation.ts, math/latex.ts, ui/animationTab.ts, edit/animationCommands.ts, render/Presenter.ts, render/slideshow.ts, qa/office.spec.ts, qa/office-live.spec.ts|계열별 점과 원본·PDF가 일치한다. 원본·대상 테마, HTML 표, 서식 있는 문장을 각각 왕복한다.|

### 병렬 개발 순서와 확인

1. A는 키와 메뉴의 진입점만 맡는다. B는 서식 대상과 다음 입력 상태를 반환한다. C는 편집 중 우클릭 전달과 셀 경계 판정을 맡는다. D는 선택한 장 목록과 포커스 영역을 제공한다. E는 붙여넣을 데이터 형식과 계열별 좌표를 맡는다. 이 경계를 먼저 맞춘다.
2. G-42의 합성 자료 대조와 G-21의 서식 범위 검사를 먼저 한다. G-28과 G-25는 G-21을 확인한 뒤 연결한다. G-37과 G-15는 병합 셀에서 함께 검증한다. G-16과 G-50은 서로 다른 비율의 두 문서로 확인한다. A만 공용 뷰에 연결하고 D만 리본을 바꾼다.
3. 후속 검증은 단위 시험 후 `qa/ppt-keys.spec.ts`, `qa/ppt-caret.spec.ts`, `qa/ppt-safety.spec.ts`, `qa/office.spec.ts`에서 변경 경로만 고른다. 실제 Office 왕복과 Windows 한글 입력은 잠금 해제 후 별도로 확인한다. 1440×900과 1000×700에서 기능과 시각 검증을 분리한다.
4. 합성 문서로 원본 보존, 실행 취소, 재열기, 복사·내보내기 제한을 확인한다. 기존 Alt 복제와 Ctrl 흡착 해제는 키 변경 전에 대체 조작을 명시한다. 기존 제스처를 없애는 변경은 별도 승인 대상이다. 문제가 생기면 해당 묶음만 되돌린다.
