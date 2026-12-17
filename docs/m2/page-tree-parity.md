# 0.2.1 페이지 트리와 노트 메뉴 대조

2026-12-15 · 읽기 전용 MI_Planner `f04aa8c`의 `web/js/` 기준. 플러그인 경로는 `plugin/src/` 기준이다. 범위는 노트·HTML·표와 이슈 연결이다. DOI·RCP는 M3이다. 본문 표의 개별 연산은 [WP-20](WP-20-parity.md), 단 편집은 [WP-21](WP-21-parity.md)에 별도로 대조했다.

- **U**는 `plugin/test/page-menu.test.ts`다. **P1~P6**은 `qa/page-menu.spec.ts`의 트리, 페이지 만들기, 이슈 생성·이동, 기존 이슈 확장, 본문 메뉴, 접기·이미지 시험 순이다.
- **C1~C8**은 공동 시험 `qa/note-tree.spec.ts`의 같은 번호다. **S13**은 `qa/editor011.spec.ts`의 노트 시험이다. 시험 열은 근거를 찾는 위치다. 공동 시험의 실행 결과는 [0.2.1 인수 보고서](../review/0.2.1.md)에 집계한다.
- **구현**은 해당 동작이 연결된 코드가 있다는 뜻이다. 한 행에 여러 동작이 있으면 시험이 그중 일부를 검증할 수 있다. **코드 확인**은 별도 실앱 조작을 하지 않은 경우다. 탐색기 열은 동일한 파일에서 Obsidian으로 조작할 때의 동작을 설명한다. 편집기 기능은 두 진입점이 같은 MI 뷰를 연다.

| 기능 | 원본 위치 | 플러그인 위치 | Obsidian 기본 파일 탐색기 | 시험 | 상태 |
|---|---|---|---|---|---|
| 사용자 최상위 트리 생성·표시·정렬 | tree.js 1–20,43–55, main.js 396–433 | views/navigator.ts, views/pageDialog.ts, core/noteTree.ts | 같은 폴더·파일, 정렬은 탐색기 설정 | P1 P2 C5 | 구현 |
| 시스템 루트가 비었을 때 만들기, 표시 이름만 변경 | tree.js 7–18,58–79, main.js 126–138 | views/navigator.ts, views/pageMenu.ts editTitle | 실제 경로 유지, 표시 이름은 MI 전용 | P1 | 구현 |
| 제목 안전 표시·들여쓰기·접힘 저장·선택 | tree.js 21–55,100–144,225–232 | views/navigator.ts, data/folderNotes.ts expanded | views/explorer.ts paint에서 본문 숨김·폴더 강조 | P1 C1 C6 | 구현 |
| 노트·HTML·표 구분, 자동 폴더와 이슈 번호 표시 | tree.js 19–20,120–132, main.js 31–37 | views/navigator.ts, views/pageDialog.ts tableBody, views/note.ts | Markdown 본문과 동일한 MI 편집기 사용 | P2 P3 | 구현 |
| 폴더 노트는 한 행, 본문과 하위 동시 보유 | tree.js 102–143, note.js 763–791 | core/noteTree.ts nodePath, views/navigator.ts | 본문 파일 숨김, 폴더 밑줄과 활성 상태 | C1 C4 C6 | 구현 |
| 이름은 열기, 화살표는 접고 펴기 | tree.js 117–143,179–181 | views/navigator.ts click, views/pageMenu.ts | 이름 클릭, Ctrl/Cmd 새 탭, 화살표 분리 | P1 C1 C6 | 구현 |
| 행별 더하기·새 하위 노트·하위 페이지 | tree.js 86–101,132,180 | views/navigator.ts, views/pageMenu.ts, data/folderNotes.ts newChild | file-menu에 새 하위 노트, 폴더 노트 만들기·열기 | P2 C6 C8 | 구현 |
| 키보드 한 행 포커스·상하·Home/End·좌우·Enter·Space | tree.js 234–271 | views/navigator.ts focusAt, key | Obsidian 기본 키보드 탐색 | qa/note-tree.spec.ts O-27 키보드 순회 및 선택 경로 복사 | 구현 |
| 위·아래·안쪽 드롭, 시각 표시 정리 | tree.js 273–323 | views/navigator.ts, core/noteTree.ts zone | views/explorer.ts drag로 노트 가운데 놓기, 형제 정렬은 MI에서 | C1 C5 C8 | 구현 |
| 자기 하위 이동 거부, 이름 충돌 방지·되돌리기 | tree.js 290–323, main.js 74–98 | data/folderNotes.ts moveEntry, data/store.ts | 동일 이동 함수와 링크 보존 | C2 C3 C8 | 구현 |
| 우클릭 메뉴의 위·아래·한 단계 바깥·앞 페이지 안, 끝 경계 | tree.js 145–188 | views/pageModel.ts pageFamily, views/pageMenu.ts | 기본 이동과 MI 안쪽 드롭 사용 | U P1 | 구현 |
| 행 이름 편집·Enter·Esc·포커스 이탈, 규칙 경고 | tree.js 193–223, main.js 99–138 | views/pageMenu.ts editTitle, views/note.ts | data/explorerNotes.ts syncName에서 양방향 이름 동기화 | P1 C6 | 구현 |
| 경로 복사 | tree.js 187–190 | views/pageMenu.ts | 기본 파일 경로 복사 | qa/note-tree.spec.ts O-27 키보드 순회에서 writeText 인수 확인 | 구현 |
| 시스템·일지·이슈·마지막 루트·이슈 포함 하위 삭제 보호 | tree.js 158–165,191–194, main.js 144–165 | views/pageModel.ts pageFamily, views/pageMenu.ts | MI 메뉴에서 보호, 기본 탐색기 자체 파일 권한 유지 | U P1 P3 | 구현 |
| 하위 개수 확인 후 휴지통·되돌리기 | tree.js 191–194, main.js 144–183 | views/pageMenu.ts, data/folderNotes.ts trashEntry, views/structure.ts offerUndo | Obsidian 휴지통 사용 | P1 | 구현 |
| 제목·종류 선택, 취소, Enter, 오류 및 중복 제출 방지 | main.js 396–433, pagedialog.js 54–61,191–246 | views/pageDialog.ts openSheet, views/structure.ts showDialog | 같은 파일을 연다 | U P2 P4 | 구현 |
| 이슈 페이지 생성·확장·이미 연결된 페이지 열기 | pagedialog.js 1–36,177–226,248–261 | views/inspector.ts, views/pageDialog.ts showIssuePage, actions.ts createIssuePage | mi_issue로 같은 이슈 상세 연결 | U P3 P4 | 구현 |
| Alt+N, 이슈 제목·계획일·선택/다중선택 필드 | pagedialog.js 37–88,248–261 | host.ts, views/pageDialog.ts, core/structure/definitions.ts | MI 화면의 명령, 일지와 이슈 파일 생성 | U P3 P4 | 구현 |
| 자동 규칙 우선순위·기본 위치·일지 월·폴더 지정 | pagedialog.js 90–135,170–176 | views/pageModel.ts placement, core/structure/definitions.ts noteFolder | 노트 루트 아래의 실제 경로 사용 | U P3 P4 | 구현 |
| 계층 선택기·직접 경로·생성 예정 폴더·현재 위치 미리보기 | pagedialog.js 16–24,107–200 | views/pageDialog.ts renderFolders, refresh | 확인 전에는 디스크 변경이 없다 | U P2 P3 | 구현 |
| 위치 변경 시 ID·이슈·일지 유지, 같은 위치 알림 | pagedialog.js 202–228 | views/pageDialog.ts submit, data/folderNotes.ts moveEntry | fileManager로 이동, 동일 문서 유지 | P3 | 구현 |
| 새 HTML과 표 페이지 생성 후 실제 편집기로 진입 | tree.js 19–20, main.js 355–389,396–433 | views/htmlPage.ts, views/pageDialog.ts tableBody, editor/excelEditor.ts | 격리 HTML과 mi-excel-table을 기존 노트 형식으로 연다 | P2 | 구현 |
| 본문 우클릭·잘라내기·복사·붙여넣기·일반 텍스트·전체 선택 | note-menu.js 38–67, contextmenu.js 88–98 | editor/pageEditorMenu.ts, editor/LineEditor.ts | 같은 편집기 메뉴 | P5 S13 | 구현 |
| 굵게·기울임·밑줄·취소선·형광펜·지우기 | note-menu.js 58–67, note-format.js 315–350 | editor/LineEditor.ts, editor/format.ts | 같은 편집기 메뉴 | S13 | 구현 |
| 본문·제목 1~3·글머리·번호·체크, 크기·글자색·형광펜 색 | note-menu.js 58–67, note-format.js 325–350 | editor/pageEditorMenu.ts, editor/pageFormat.ts | 같은 편집기 메뉴 | U P5 | 구현 |
| 주소 허용 목록·선택 복원·링크 생성·열기·주소 복사·해제 | note-menu.js 8–58 | editor/pageFormat.ts pageLink, editor/pageEditorMenu.ts, editor/links.ts | 기존 링크 처리 경로 사용 | U P5 S13 | 구현 |
| 표 삽입, 표 셀·읽기 전용 영역과 단 메뉴 분리 | note-menu.js 38–67, note.js 315–339 | editor/LineEditor.ts, editor/excelEditor.ts, editor/columnEditor.ts | 같은 표 편집기 | P5, qa/wp21.spec.ts | 구현 |
| 본문 저장·재시도·충돌·닫기, 링크와 단 편집 | note.js 29–39,68–135,717–790 | views/note.ts, editor/save.ts, editor/columnEditor.ts, editor/columnSession.ts | 같은 MI 뷰, 이동 전 watchNote로 저장 확인 | P5, qa/wp21.spec.ts | 구현 |
| 이미지 붙이기·로컬 드롭·폭 조정 | note.js 350–573 | editor/pageGestures.ts, editor/LineEditor.ts, editor/images.ts | 같은 본문과 MI 첨부 경로 | P6 S13 | 구현 |
| 제목 전체 접기·펼치기, 하위 줄 두 번 클릭, 접힘 유지 | note.js 149–313,340–347,644–659 | editor/pageGestures.ts, editor/fold.ts | 같은 편집기, 본문 바이트 보존 | P6, qa/wp21.spec.ts | 구현 |
| 이슈 상세·메모와 페이지 연결, 수정 시 동기화 | note.js 763–801 | views/note.ts, views/inspector.ts, editor/save.ts | 같은 이슈 파일 본문을 상세에서 편집 | P3 P4 | 구현 |

## 저장 방식과 검증 경계

- O-10·O-11에 따라 이슈 메모는 이슈 파일에 남고 확장한 페이지는 `mi_issue`로 그 파일을 가리킨다. 이슈 번호와 메모를 복제하지 않는다. 일지 배치 옵션은 날짜별 일지 파일을 옮기지 않고 `MI/노트/일지/연도/연도-월` 아래에 페이지를 둔다.
- O-27에 따라 노트도 최상위에서 다른 노트의 부모나 자식이 될 수 있다. 드롭 가운데는 30~70%다. 원본의 최상위 트리 한정 규칙보다 이 결정을 우선한다.
- HTML은 `mi_page: html`, 표는 M2의 `mi-excel-table` 블록을 사용한다. 스크립트나 외부 리소스를 링크 시험에서 열지 않는다. 원본 note.js 791행에서 연결하는 PowerPoint 가져오기는 spec 12장의 M3 범위다.
- 실앱 시험은 격리 합성 볼트와 로컬 렌더러를 사용한다. 주소 복사 시 운영체제 클립보드와 실제 한글 IME는 미실행이다.
- 2026-12-15 담당 범위 검증에서 P1~P6 모두 통과했다. 이동 직후 트리가 새로 그려지는 동안 이름 변경이 누락되는 문제를 수정하고 P1을 별도로 4회 연속 확인했다. S13 2건과 WP-21의 ‘조작 · 저장’, ‘저장 · 독립 접힘’ 2건도 통과했다. 이들 시험에서 외부 요청 시도는 없었다.
