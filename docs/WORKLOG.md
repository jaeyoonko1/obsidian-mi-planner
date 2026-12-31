# 작업 기록

## 2027-01-01 · WP-90 · 0.8.26 6차 평가 지적 26개, 되돌리기와 초점

- 6차 평가의 지적 26개를 고쳤다. 결정은 O-84, O-85에 적었다.
- `views/structure.ts`, `host.ts`: 구조의 되돌리기와 다시 실행을 한 줄로 세워 처리한다. 앞의 것이 끝나기 전에 누른 것도 버리지 않는다. 0.8.25의 알려진 문제였다. `qa/structure-history.spec.ts`(간격 0, 60, 100, 300 ms).
- `host.ts` keepFocus: 화면이 닫히면 Obsidian이 옆 탭에 초점을 주어, 다음 키가 그 노트를 바꿨다. 휴지통으로 옮길 때, 되돌릴 때, 다시 실행할 때 초점을 지킨다. `qa/closed-page-keys.spec.ts`.
- `editor/columnEditor.ts`, `editor/LineEditor.ts` afterHistory: 되돌리기가 끝나기 전에 친 글자는 줄을 서서 기다리는데, 기다리는 글자가 남았는데도 다음 글자가 먼저 들어가 순서가 뒤바뀌었다(0.8.25에도 있었다). 기다리는 글자도 센다. `qa/typing-after-undo.spec.ts`(노트와 일지, 간격 0, 15, 40, 90 ms).
- `editor/LineEditor.ts`: 할 일을 저장하는 중에 푼 것은 저장이 끝난 뒤 그 할 일에 적용한다. 전에는 글줄이 앞줄에 붙고 이슈만 남았다. 저장이 끝나면 리본의 단추 이름도 바꾼다.
- `styles/office.css`: 어떤 창 높이에서는 PPT 쪽 목록의 스크롤 막대가 매 화면마다 생겼다 없어져 목록이 떨렸다. 막대 자리를 늘 비워 둔다.
- `editor/newNoteFocus.ts`: 늦게 열리는 새 노트에서 먼저 친 글과 커서 자리를 지킨다. 창 14개를 함께 돌려 28번 중 28번 통과했다(고치기 전에는 절반쯤 실패). 이 입력 칸을 화면 전체로 잘못 보아 한 글자를 붙들었다가 늦게 넣던 것도 고쳤다(이 버전을 만들며 생긴 문제). `qa/first-keys.spec.ts`(글자 간격 0, 25, 60, 110 ms, 노트 120개).
- `contract.ts` guardButtonInput: 편집기 안의 링크로 초점이 갈 때 고른 글을 풀지 않는다. 풀면 우클릭 메뉴가 편집 메뉴가 아니라 단 메뉴로 바뀌었다.
- `styles/panel.css`, `styles/editor-extra.css`: `:has()`가 든 규칙을 클래스로 바꿨다. 1,000×20 표의 칸 편집 중앙값이 0.8.25의 34 ms에서 24 ms가 됐다(0.8.23은 22~23 ms).
- `styles/today.css`: 할 일은 한 줄이 기본이다. 한 줄에 들지 않는 제목만 두 줄이 된다. 납기는 잘리지 않는다.
- `views/journal.ts`: 주 보기를 열 때만 커서를 넣는다. 다른 주로 넘길 때는 넣지 않는다.
- 시험을 바꾼 것과 이유: 할 일 범위 이름이 `나와 미지정`이 됨(journal011:133), 필터 창 제목이 단계마다 바뀜(issues:89), 칸반이 조건과 스크롤을 스스로 되살려 탭 상태에는 조건이 없음(issue-navigation:45, 되살아난 조건을 화면에서 확인), 찾기를 닫으면 찾은 자리에 남음(editor011:1261, 6차 지적 9), 두 줄이 된 제목은 한 줄 높이 비교에서 뺌(consistency, 한 줄은 그대로 검사), 한 주 일곱 날이 화면에 모두 들어오도록 바꾸면서 날마다의 최소 너비가 줄어듦(5차 지적. loop3-i:96은 일곱 날이 모두 보이는지도 검사하고, loop3-h:71은 170에서 125 px로 바꿈), 할 일이 저장된 뒤에 번호를 읽음(loop4-l:40, 저장 중에 푸는 경우를 더함), 범위 이름(loop4-l, loop5-r, loop5-p), 파일이 아직 써지지 않은 순간을 기다림(must-fix:105, structure-menu:143). 합격 기준은 낮추지 않았다.
- `editor/LineEditor.ts`, `editor/columnSession.ts`, `data/store.ts`의 `keepVersion`: 충돌에서 고르지 않은 글을 언제나 보관한다. 5분 안에 저장한 내 글은 보관을 건너뛰어, 일지의 `내 글로 저장`이 다른 창의 글을 흔적 없이 덮었다(0.8.25에도 있음). 일지도 바깥 글이 또 바뀌었으면 비교를 먼저 보여 준다. `qa/journal-conflict.spec.ts`, `test/editor-conflict-archive.test.ts`.
- `host.ts`의 `keepFocus`: 누른 단추가 꺼져 초점이 없을 때는 열린 창이 속한 화면을 기준으로 삼는다. 구조에서 이슈를 휴지통으로 옮기면 초점이 왼쪽 목록으로 가던 것을 고쳤다(이 버전을 만들며 생긴 문제, tree011:181).
- `editor/LineEditor.ts`의 `structuralEdit`: 이슈를 저장하는 동안에는 연결 풀기와 표시 바꾸기만 기다린다. 고른 글 지우기까지 기다렸다가 그사이 친 글을 함께 지우던 것을 고쳤다(이 버전을 만들며 생긴 문제). `qa/promote-clear.spec.ts`.
- 확인: 단위 시험 1,791개 중 1,788개 통과, 3개 건너뜀. 실제 앱 시험은 이 PC에서 관련 묶음 118개를 돌려 115개 통과, 나머지 3개 중 2개는 혼자 돌려 통과, 1개는 이 버전에서 만든 문제라 고침(저장 못 한 일지 초안이 파일과 다를 때 일지가 열리지 않던 것, `loop1-a:22`). 별도 컴퓨터(Linux)의 전체 실제 앱 시험 두 묶음에서 자료 손실이 없고 0.8.25에 없던 실패가 남지 않음. 되돌리기 직후 입력 128번, 새 하위 노트 120개, 줄을 비우고 다시 쓰기 144번 모두 맞음.
- 알려진 문제: HTML 페이지나 복사로 끌어 넣은 파일은 되돌린 뒤 다시 실행할 수 없다. 노트가 휴지통으로 옮겨지는 0.1초 안에 누른 되돌리기는 받지 않는다. 빈 날을 눌렀다가 떠나면 `눌러서 쓰기`가 다시 보이지 않는다(0.8.25도 같다).
- 미실행: 실제 한글 입력기, 실제 Excel로 저장한 파일, 네트워크 폴더로 하는 백업, 다른 프로그램이 연 파일을 되돌리는 경우.

## 2027-01-01 · WP-89 · 0.8.25 볼트 백업, 주간 보고, 처음 5분

- 백업(O-79): 설정에서 켜야만 돈다. 내용이 같은 파일은 한 번만 둔다. 파일 하나를 되돌리거나 볼트 전체를 새 폴더로 꺼낸다.
- 주간 보고(O-80): `core/weekReport.ts`, `views/reportFiles.ts`, `editor/weekNote.ts`. 보고는 보통 노트다. 일지는 읽기만 한다.
- 처음 5분: 실제로 한 일로만 다음 단계가 끝난다. 닫으면 다시 뜨지 않고 도움말과 Ctrl+K에서 연다.
- 칸 너비, 바로 여는 새 노트, 미분류, 칸반의 따라오는 카드, 아이콘 채도, 날짜와 상태 표기를 넣었다. 결정은 O-79~O-82에 적었다.
- `editor/weekNote.ts`: 보고를 고쳐도 앞선 되돌리기 안내가 남아, 눌러도 아무 일이 없었다. 고치기 전에 앞선 안내를 닫는다.
- 확인: 단위 시험 1,714개 중 1,710개 통과, 건너뜀 3. 실패 1개(excel20-paste, 시간 기준)는 따로 돌려 통과했다. 새 기능의 실제 Obsidian 시험은 백업, 채도, 칸 너비, 새 노트, 미분류, 칸반, 처음 5분을 모두 통과했다. 주간 보고와 조합 중 이름 변경은 동시에 4개씩 24번 되풀이해 모두 통과했다. 클라우드 Linux에서 실제 Obsidian 전체를 두 대로 나눠 돌리고(338개와 약 340개), 새 실패는 이슈 검색의 제목 열 하나였고 고쳐서 다시 통과했다. 이 PC에서는 관련 화면 132개를 돌려 128개 통과, 걸린 4개 중 3개는 다시 돌려 통과했다. 남은 1개(issue-detail:277)는 아래 알려진 문제다.
- 화면: 1440x900과 1040x800, 밝은 화면과 어두운 화면을 찍어 승인된 시안과 견줬다.
- 첫 전체 시험에서 찾아 고친 것: 좁은 창에서 표가 옆으로 넘침(`views/tableWidths.ts`), 만든 노트를 되돌린 직후 다시 실행이 거절됨(`host.ts`), 닫은 창이 메모리에 남음(`backup/service.ts`), 상위 이슈가 없으면 구조가 접혀 비어 보임(`views/structure.ts`), exFAT에서 파일 넣기(`util/fsLink.ts`). 결정은 O-83.
- 편집기: 엑셀 날짜 서식(이스케이프, 따옴표 단위, 로캘, 여러 구역), 한국어 날짜 말, 서식 기호가 든 글, 표 복사, 표가 섞인 범위의 HTML. `test/editor-0824.test.ts`, `test/editor-0825.test.ts`.
- 백업: `최신`이 밖에서 바뀌어도 멈추지 않고 볼트에서 다시 받는다. 파일 되돌리기는 보관본을 만든 뒤 이름을 한 번만 바꿔 덮어, 강제 종료해도 파일이 제자리에 있다. `test/vault-backup-tamper.test.ts`(무작위 변조와 중단).
- 시험을 바꾼 것과 이유: 새 노트가 제목 창 없이 열림(loop1-b, page-menu), HTML 단추가 새 노트 옆 메뉴로 감(access011, wp22), 설정에 백업 묶음이 생김(ux-surfaces, loop2-f), 납기 표기가 여러 화면에서 같아짐(kanban, loop2-d), 저장한 너비를 화면의 최소 너비로 덮지 않음(wp24-boards의 96은 72가 저장값), 빈 보호 태그는 보호가 아님(file-drop-types). 합격 기준은 낮추지 않았다.
- `host.ts` keepDockFocus: 노트 목록에서 되돌려 탭이 닫히면 커서가 옆 노트의 본문으로 가서, 다음 키가 그 노트를 바꿨다. 목록에 커서를 둔다. `qa/aurora.spec.ts`의 `undo in the tree keeps focus there`.
- 알려진 문제(0.8.26에서 고친다): 구조에서 되돌리기 직후 바로 누른 다시 실행을 받지 않는다. 이슈 상세에서 되돌린 직후 연 휴지통 확인 창이 화면을 새로 그릴 때 닫힌다. 둘 다 파일은 바뀌지 않는다. 클라우드 Linux에서 조합 중 이름 변경 시험이 남긴 `ㅎ`은 여러 시험 창이 한 화면의 초점을 뺏을 때 생기는 것으로, 창을 나누면 나오지 않는다.
- 미실행: 실제 한글 입력기, 네트워크 폴더와 exFAT으로 하는 백업, 경로가 너무 길어 보관본을 쓰지 못하는 경우.

## 2026-12-31 · WP-88 · 0.8.24 파일 넣기, 엑셀 서식, 구조에서 보기, 편집 유실

- `views/fileDrop.ts`, `data/dropStream.ts`, `data/dropNote.ts`: 어떤 파일이든 복사, 이동, 링크만 가운데 고른다. 큰 파일은 나눠 읽고, 이동은 복사본을 대조한 뒤에만 원본을 휴지통으로 보낸다(O-76).
- `core/markdown/excel/excel-table-block.js`: 엑셀로 되돌아가는 HTML에 글꼴, 색, 병합, 숫자 형식을 싣는다. 크기는 pt로 쓴다(px는 200% 화면에서 반으로 줄었다). 실제 Excel에서 열 너비와 날짜를 확인했다.
- `views/palette.ts`, `views/structure.ts`: Enter는 상세, Ctrl+Enter는 구조에서 보기. 본문 글로 찾은 이슈는 전처럼 그 글로 간다. 자유 배치를 없앴다(O-77). 상세에 에픽과 유형을 보인다(O-78).
- `util/node.ts`: 새 창의 요소는 `instanceof`로 가려지지 않아 `nodeType`으로 본다.
- `editor/LineEditor.ts`, `editor/pageFormat.ts`, `editor/lineEditor/typing.ts`: 수식이 숨은 줄에는 원문을 편 뒤 커서를 둔다. 접힌 줄을 걸친 입력은 펼치고 고른 것을 푼다. 주소 안의 서식 기호를 지킨다. 이어 쓴 주소는 링크를 풀었다가 띄어쓰기에서 다시 건다.
- `views/evaluation.ts`: 화면을 먼저 그리고 초안을 쓴다. 클라우드에서 칸 100개를 바꿀 때 115 ms가 63 ms가 됐다(Windows는 따로 재지 않음). 바꾼 뒤 약 0.03초 안에 강제로 끄면 그 변경은 초안에 없다.
- `host.ts`: 첨부한 HTML처럼 Obsidian이 못 여는 형식은 그 파일의 프로그램으로 연다.
- 확인: 단위 시험 1,546개 중 1,543개 통과, 실패 0, 건너뜀 3. 실제 Obsidian 전체 653개를 돌리고, 걸린 36개는 고친 최종 빌드에서 다시 돌렸다. 남은 것은 0.8.23에서도 실패하는 시험(visual 4, hover 2, 성능 측정, workflow:6, loop2-c:6)이다. 무작위 시험은 시작 화면 대기 시간 초과로 끝까지 돌지 못했다. 편집기, 파일, 새 창, 표, 이슈 연결 71개는 최종 빌드에서 다시 통과했다.
- 시험 조건을 바꾼 것: 상세의 이슈 링크 수를 세는 시험 2개는 O-78로 늘어난 상위 값 링크를 빼고 센다. 할 일 연속 추가 시험은 파일이 써질 때까지 기다린 뒤 같은 값을 본다.
- 고친 시험: 0.8.23에서 실패하던 편집 시험 9건을 `test/editor-0823.test.ts`로 넣었다. 합격 기준은 낮추지 않았다.
- 미실행: 실제 한글 입력기. 경로가 너무 길어 보관본을 쓰지 못하는 경우. 새 창을 닫을 때 Chromium이 내는 `illegal access`는 호출 위치가 없어 원인을 확인하지 못했다.

## 2026-12-31 · WP-87 · 0.8.23 접은 편집, 자료 보호, 보관 숨김 폴더

- `editor/lineEditor/folds.ts`: 접힌 줄의 편집 범위를 한곳에서 정한다(O-75). [계획](superpowers/plans/2026-12-31-folded-editing.md)
- `data/backup.ts`: `MI/보관`을 숨김 폴더로 옮긴다. 하루치가 모두 우리 보관본이면 폴더째 이름을 바꾼다. 사용자가 입력하거나 스크롤한 뒤 3초 동안은 기다린다. `data/workspace.ts`는 이 이동을 색인하지 않는다(폴더마다 볼트 전체를 다시 읽던 것이 느린 원인이었다).
- `data/localFlush.ts`: 이슈 칸의 초안을 0.5초 뒤 디스크로 내린다. 강제 종료 뒤에도 남는다.
- `data/encoding.ts`: 이름이나 자리를 바꿀 때 Obsidian이 고칠 파일이 UTF-8이 아니면 멈춘다.
- `host.ts`: 되돌리기 범위를 보이는 화면으로 정한다. 목록에서 한 이동, 아이콘 색, 여러 이슈 변경도 되돌린다.
- `host.ts`: 탭이 다른 창으로 옮겨지면 화면을 새 창에서 다시 만든다. `views/monthPanel.ts`: 날짜 창은 추가 중인 이슈의 저장을 기다린 뒤 닫는다.
- 확인: 단위 1,424건 중 1,421 통과, 3 건너뜀(엑셀 붙여넣기 속도 1건은 다른 시험과 함께 돌 때만 실패해 따로 돌려 통과). 실제 Obsidian 시험은 약 590건을 나눠 돌렸다. 실패한 것은 하나씩 다시 돌려, 제품 문제 6개(두 단 노트의 커서, 목차의 현재 위치, 하위 이슈 입력 칸이 넘침, 이슈 표 기본 폭, 월간 날짜 창 닫기, 평가 현황판에서 안내가 떠 있을 때 단축키)를 고치고 통과를 확인했다. 시스템 클립보드 시험 20건도 통과했다. 보관본 2만 개 옮기기는 101초, 바뀐 파일 0개다.
- 고친 시험: 날짜 표기, 숨김 보관 폴더, 되돌리기 안내 문구, 원자적 저장에 맞춘 충돌 재현, MI 밖 노트 추천. 합격 기준은 낮추지 않았다.
- 남은 실패: `editor011:100` 다크의 강조색 비교(제품 색은 의도한 값, 0.8.17부터). 무작위 시험 2만 번은 채우지 못했다(2,600번에서 나온 문제를 고치는 중).
- 미실행: 실제 한글 입력기(합성 이벤트로만 확인), 실제 PowerPoint. 새 창 시험에서는 창 초점을 시험 코드가 정했다.

## 2026-12-31 · WP-83 · 버그와 자료 유실 수정 (PPT, 가져오기, 표, 노트 형식)

`office/`, `import/`, `core/`에서 자료가 사라지거나 바뀌는 경로를 실패하는 시험으로 재현한 뒤 고쳤다.

- 가져오기와 표: 머리글보다 많은 칸이 열 추가·삭제·머리글 전환 때 지워지던 것, 오류나 캐시 없는 수식 셀이 기존 값을 덮던 것(그 열을 쓸 때만 해당 행을 확인 필요로 둔다), `TRUE`가 `FALSE`로 읽히던 것, 긴 숫자와 앞자리 0, 병합 셀 아래의 기존 메모, 같은 공정 안의 중복 Step 코드. 평가 붙여넣기는 여러 줄 칸과 잘못된 시각, 범위를 구분한다.
- 노트와 일지: 코드 블록이 딸린 할 일을 옮기면 코드가 잘리던 것, 코드 안에 코드 표시를 붙이면 뒷줄이 밖으로 나오던 것, 닫히지 않은 코드나 주석 뒤로 할 일을 옮겨 숨던 것, 여러 줄 주석 안의 찾아 바꾸기, 이슈 제목 변경 때 탭과 줄 끝 공백, 칸반·보드·저장 필터 파일의 모르는 속성.
- PPT 저장: 쓰다 만 파일, 원본과 수정본이 모두 실패했을 때의 편집 내용, 같은 이름으로 다시 만든 파일을 예전 탭이 덮던 것, 겹치는 수정본 이름, 저장이 끝나기 전에 앱을 닫는 경우.
- PPT 편집: 셀 병합과 행·열 삭제, 필드(쪽 번호)와 줄바꿈, 발표자 노트, 되돌리기, 그룹 해제, 애니메이션, 자르기, 빈 쪽이 섞인 PDF. 다른 PPT에서 붙인 슬라이드의 메모 작성자가 바뀌던 것.
- 한계: 원본과 수정본 어디에도 쓸 수 없는 상태에서 Obsidian을 닫으면 3초 뒤 창이 사라져 편집 내용을 지킬 수 없다.
- 확인: 단위 1,030건 중 1,024 통과, 3 건너뜀, 3 실패(시간 기준 두 시험과 그 묶음: Plan 9,549행 150 ms, `loop1-b` 타자 속도). 같은 날 앞선 실행에서는 1,027 통과, 실패 0이었다. 실제 Obsidian에서 고친 상황 네 가지(표의 넘친 칸, 코드 속 코드 표시 붙여넣기, 코드가 딸린 할 일 미루기와 되돌리기, 오류 셀 가져오기)를 조작하고 캡처를 봤다: `qa/bugfix83.spec.ts`, `qa/product011.spec.ts`. 가져오기, PPT, 저장, 평가, 일지, 칸반의 기존 시험도 돌렸다.
- 통과하지 못한 것: 시스템 클립보드 5건(PC 잠금, 0.8.21도 실패), `eval-080`의 주 보기 날짜 폭 2건(기준 1.15, 실제 1.21, 0.8.21도 같다). `wp20`의 1000×20 셀 편집 p95 50 ms는 PC 부하에 따라 갈린다(0.8.21 40~95 ms, 이 버전 52~88 ms). 중복 검사가 늘린 약 18 ms는 앱이 쓴 표에서 건너뛰게 해 줄였다. `wp20`의 앱 시작 대기는 다른 시험처럼 20초로 맞췄다.
- 미실행: 실제 PowerPoint와 Excel, 실제 한글 입력기.

## 2026-12-31 · WP-83 · 안 쓰는 코드와 스타일 정리

- `office/`와 `core/`에서 아무 데서도 부르지 않는 함수와 시험만 부르던 함수를 지웠다. 두세 벌이던 `relationshipId`, `isHtmlElement`, `parts`는 하나로 합쳤다. 시험은 제품이 실제로 쓰는 경로를 부르게 바꿨다. [계획](superpowers/plans/2026-12-31-ponytail-cleanup.md)
- 화면에 쓰이지 않는 예전 주간 보기와 PPT 스타일을 지웠다. `issue-inline.css`, `panel.css`, `interaction.css`에 남은 것은 이슈 상세가 합쳐진 뒤 지운다.
- 확인: 단위 908건 중 904 통과, 3 건너뜀, 1 실패. 실패는 Plan 9,549행 150 ms 시간 기준이다. 다른 작업이 도는 PC에서 따로 세 번 돌리면 한 번 통과한다. 해석 코드는 바뀌지 않았다. 지운 함수만 보던 시험 2건을 함께 지웠다(Node 1건, 화면 안 시험 1건).
- 실제 Obsidian에서 화면 10개를 1440과 1040px, 라이트와 다크로 정리 전후 두 번씩 찍어 비교했다. 남은 차이는 1px 선과 색 1단계로, 같은 버전을 두 번 찍을 때도 나오는 종류다.

## 2026-12-31 · WP-85 · 0.8.22 자료 유실 2차 수정, 이슈 상세, 구조 검색

- `data/store.ts`: 되살리기가 글자 중간에서 끊긴 파일, 속성만 바꾼 저장, 되돌리기도 다룬다. 앱이 꺼진 사이 고친 파일은 덮어쓰지 않는다. `data/document.ts`는 머리말 전체를 다시 쓰지 않는다(O-72).
- `editor/`: 커서, 초점, 되돌리기, 저장 규칙을 한곳으로 모았다. `editor/keys.ts`는 창의 현재 단축키 범위를 이어받아 다른 플러그인과 Obsidian의 키를 막지 않는다.
- `views/structure.ts`: 검색하는 동안은 따로 둔 접힘을 쓴다. 저장된 접힘은 바뀌지 않는다. `qa/structure-search.spec.ts`.
- `styles/journal.css`: 고른 요일의 폭은 다른 요일의 1.15배까지다.
- 확인: 단위 시험 1,017건 통과, 실패 0, 건너뜀 3. 실제 앱 시험 약 610건을 나눠 돌리고 실패는 하나씩 다시 돌렸다. 진짜 문제는 구조의 Ctrl+Enter 하나였고 고쳤다. 1,000×20 표의 칸 저장 p95는 35ms(0.8.21은 45ms), 칸에 글자 하나를 칠 때 p95는 9ms다. 화면이 잠겨 클립보드 시험은 하지 못했다. 무작위 시험의 R1은 방금 떠난 노트의 늦은 저장을 잘못 잡은 것이고, R5는 아직 가리는 중이다
- 미실행: 시스템 클립보드 시험(PC 잠금), 실제 전원 차단, 실제 한글 입력기, 실제 PowerPoint.

## 2026-12-31 · WP-84 · 0.8.21 자료 유실 긴급 수정

- `data/store.ts`: 숨은 JSON은 임시 파일에 쓰고 이름을 바꾼다. 빈 기록과 깨진 `recovery.json`은 보관하고 새로 시작한다. 시작할 때 `recoverInterrupted`가 저장 중 끊긴 글을 되살리거나 보관에 남긴다. UTF-8이 아닌 파일은 보관본을 만들기 전에 거절한다.
- `data/document.ts`: 바뀐 속성의 줄만 고치고, 다시 읽어 값이 맞는지 확인한다. 맞지 않으면 전처럼 머리말 전체를 쓴다.
- `core/noteTree.ts`: `보관`과 `휴지통`이라는 이름을 숨기지 않는다. 앱이 쓰는 `MI/보관`은 노트 폴더 밖에 있다.
- `data/folderNotes.ts` `setBranchColor`, `host.ts` `showInFolder`.
- 확인: `qa/file-safety.spec.ts`를 실제 앱에서 돌렸다. 저장 중 끊긴 상태의 파일을 놓고 앱을 켜서 되살아나는 것을 봤다. `qa/storage.spec.ts` S16/S17은 두 파일을 저장하는 도중 앱을 강제로 끝내고, 다시 켜면 둘째 파일까지 저장되는지 본다.
- 단위 916건 중 911 통과, 3 건너뜀. 타자 속도를 재는 `loop1-b` 한 건(묶음까지 2)은 PC가 바쁠 때 실패하고 따로 돌리면 통과한다. 관련 실제 앱 시험 70여 건은 다시 돌린 것까지 모두 통과했다. PC에 부하가 있어 앱 시작을 기다리는 시간을 20초로 늘렸다. 시작 시간은 0.8.20과 번갈아 재서 같은 범위(3.8~7.9초)다.
- 미실행: 실제 전원 차단, 실제 Windows 탐색기 창(PC 잠금), 실제 한글 입력기.

## 2026-12-31 · WP-85 · 이슈 상세 두 단 화면

- 한 일 — O-69에 따라 이슈 상세를 두 단으로 바꿨다. 폭 720 미만은 한 단이다. 문서에만 있던 `N` 단축키를 연결했다. 보고 있던 이슈가 지워지면 떠 있는 창을 닫고 목록으로 초점을 돌린다. 하위 이슈를 지우면 창이 남는다. 고정한 사이드바의 빈 안내는 그대로다. 초점이 창 밖에 있어도 `Esc`로 닫힌다. Step 상세와 노트 상세는 바꾸지 않았다.
- 시안 대조 뒤 수정 — 하위 이슈를 고치면 순서가 바뀌던 문제(처음은 `mi_order`, 다시 그릴 때는 색인에 들어온 순서를 썼다), 사용자 정의 필드 이름은 두 줄까지(폭 최대 96, 넘치면 말줄임과 `title`), 하위 담당자 칸 64, 다음 Lot 날짜 색. 시안처럼 같은 날짜의 일지 언급을 모두 보인다(전에는 하루에 첫 줄만). Step 상세의 일지는 그대로다.
- 0.8.20 위로 옮긴 뒤 수정 — 구조에서 연 상세에서 이슈를 지우면, 구조가 이웃 줄을 골라 창이 닫히지 않고 다른 이슈로 바뀌었다. `host.ts`의 `select()`는 보던 이슈가 사라지면 다음 선택과 관계없이 떠 있는 창을 닫는다. `workspace-regressions.test.ts` 1건과 구조에서 여는 실제 앱 시험 2건을 추가했다.
- 함께 고친 0.8.19 문제 — 사용자 정의 날짜를 고르고 칸을 떠나면 나던 거짓 충돌 창, 비운 필드를 다시 저장할 때의 거짓 충돌, 상세를 읽는 중 파일 이름이 바뀌면 남던 읽기 오류.
- 바뀐 파일 — `views/inspector.ts`, `views/panelPopover.ts`(왼쪽 맞춤, 안쪽 스크롤), `host.ts`(삭제 뒤 닫기, 창 밖 `Esc`, 초점 복귀), `actions.ts`(`IssueEdit` 저장값 비교), `styles/`의 panel·issue-inline·board-nav·interaction, `docs/ux.md` 3.8, `docs/decisions.md`.
- 바꾼 기존 시험 — `loop1-p.test.ts` 루트를 `aside`에서 `.mi-native-inspector`로(오른쪽 단이 `aside`가 됨). `issue-peek.spec.ts`는 원문 전에 더 보기를 열고 폭을 640에서 880으로(새 명세, 허용 오차 그대로). `tree011.spec.ts` "하위 3"을 `[data-inline-related-count]` "0/3"으로. `wp24-boards.spec.ts` 두 곳의 "보드별 위치"를 `[data-board-locations] .ih` "보드 2"로. 확인하던 내용은 모두 남겼다.
- 검증 — 단위 922건 중 919 통과, 0 실패, 3 건너뜀. 빌드 통과. 실제 Obsidian 1.13.7에서 새 시험 `issue-detail` 16건, `issue-detail-delete` 13건, `issue-detail-screens` 3건 모두 통과. 삭제 시험은 처음 11건을 만들었을 때 수정 전 11건 중 9건 실패. 캡처 31장(값이 다 찬 이슈, 1440·1920·3840, 밝게·어둡게, 분할, 사이드바, 긴 제목, 하위 30건, 라벨 10개, 긴 메모)을 시안과 비교했다.
- 회귀(시안 대조 뒤 수정 전) — 관련 기존 시험 152건 중 151건 통과. 첫 실행에서 15건이 실패했고 14건은 다시 돌려 통과했다. `issues.spec.ts:227`은 시작 5초 제한에 걸려 0.8.19와 새 코드에서 똑같이 실패한다. `issue-inline.spec.ts:196`도 같은 이유로 두 버전에서 간헐 실패한다(새 코드 5회 중 1회 통과, 0.8.19 2회 모두 실패). `loop2-d.spec.ts:12`는 번갈아 10회씩 돌려 새 코드 0회, 0.8.19 5회 실패했다. 기준은 바꾸지 않았다. 152건 중 82건은 마지막 두 수정(비운 필드, 이름 변경) 직전 코드에서 처음 돌렸다.
- 회귀(시안 대조 뒤 수정 후) — 상세와 관련된 기존 시험 45건을 최종 코드로 돌렸다. 44건 통과, `loop1-d.spec.ts:99` 1건은 시작 5초 제한으로 실패해 다시 돌려 통과했다.
- 미실행 — 실제 한글 입력기, 시스템 클립보드, 최소 지원 앱 버전, 관련 없는 나머지 QA 전체.
- 남은 것 — 추가 입력란은 저장하는 동안 잠겨, 그 순간에 친 글자가 사라진다(`issueInline.ts`, 모든 추가 입력란, 이번 변경과 무관). 되돌리기 직후 상세가 다시 그려지며 열린 창이 닫히는 틈이 있다(0.8.19에도 있음).

## 2026-12-31 · WP-82 · 0.8.20 평가 5회차 지적 수정

- 네 묶음: 편집과 저장(`editor/`, `data/store.ts`, `folderNotes.ts`), Plan과 주간 보고(`views/plan.ts`, `import/`, `core/weekReport.ts`), 속도와 PPT 수식(`host.ts`, `views/tasks.ts`, `office/edit/`), 이슈와 할 일 화면(`issues.ts`, `kanban.ts`, `structure.ts`, `tasks.ts`, `journal.css`).
- 화면 전환(일지와 할 일, 같은 PC에서 번갈아 5묶음, 중앙값): 0.8.13 144 ms, 0.8.19 128 ms, 이 버전의 속도 가지 119 ms. 가장 긴 프레임은 132, 98, 117 ms다.
- 확인: 단위 909건 중 906 통과, 3 건너뜀. 실제 앱 전체 시험을 셋으로 나눠 돌리고, 실패한 것은 다시 돌려 0.8.18과 비교했다. 이번 변경이 원인인 것은 고쳤다: 주 보기에서 고른 날이 넓지 않던 것, `중요·긴급만 보기`에서 새 할 일이 숨던 것, 할 일 제목의 말줄임. 1366과 1920px, 라이트와 다크 캡처를 봤다.
- 통과하지 못한 것: 시스템 클립보드 시험(PC 잠금), 기준 그림이 없는 `visual.spec.ts` 4건, `ppt-caret`와 `perf011`의 절대 시간 기준(다른 작업이 도는 PC, 0.8.18도 실패). `perf-plan`은 함께 돌 때 실패하고 따로 돌리면 통과한다. `hover.spec.ts`는 통과와 실패를 오간다.
- 미실행: 실제 한글 입력기, 실제 PowerPoint, 몇 시간 켜 둔 앱. 오래 켠 앱의 느려짐은 120번 반복에서 재현하지 못했다.

## 2026-12-31 · WP-83 · README를 노트 편집과 이슈 관리 중심으로

- 두 README를 설치, 처음 5분, 노트 편집, 이슈 관리(칸반·구조·검색), 일지, 제품 Plan, 부가기능 순서로 다시 썼다. PowerPoint는 부가기능의 접힌 항목이다. 따로 있던 기능 목록과 스크린샷 절은 각 절에 합쳤고, 설치 절은 그대로다. 영어판에 빠져 있던 단축키와 AI 도구 연결을 넣었다. [계획](superpowers/plans/2026-12-31-readme-notes-agile.md)
- 소스와 달랐던 설명을 고쳤다: 검색 메뉴 이름, 명령 접두사 `MI:`, `Alt+N`, 제품을 만들기 전의 내 이름, AI 연결 해제.
- 화면 10장을 0.8.19로 다시 찍었다. 어디에서도 쓰지 않는 예전 그림 3장(01, 06, 08-엑셀가져오기)을 지웠다. `qa/readme-screens.spec.ts`는 구조와 노트를 오른쪽 패널 없이 찍고, 촬영 직후 알림이 뜨지 않았는지도 확인한다.
- 확인: 단위 904건 중 901 통과, 3 건너뜀. 실제 Obsidian 캡처 시험 3건 통과. 상대 링크·앵커·그림 깨짐 0건, GitHub 렌더 결과를 브라우저로 봤다. 제품 코드는 바꾸지 않았다.
- 남은 것: [코드 정리 계획](superpowers/plans/2026-12-31-ponytail-cleanup.md)은 0.8.20과 이슈 상세가 main에 합쳐진 뒤 시작한다.

## 2026-12-31 · WP-81 · 0.8.19 구조 더블클릭, 이름 안내, 연말 납기

- `views/structure.ts` 빈칸 더블클릭으로 상세 열기, `views/pageModel.ts`·`pageMenu.ts`·`note.ts` 이름 오류 안내와 입력 유지, `core/journal/promote.ts` 가장 가까운 해.
- 단위 901 통과. 실제 앱: 구조 세 보기의 칸마다 더블클릭, 이름 변경 30여 가지(트리와 제목, 특수 글자, 연 노트, 새 노트, 링크 업데이트 창), 구조·페이지 메뉴·업데이트 시험.
- 미실행: 실제 한글 입력기, 전체 실제 앱 시험. 사용자의 `l1 관리` 이름 변경 실패는 하위 파일이 다른 프로그램에 잡혀 있을 때 같은 증상으로 재현했다. 그 PC의 실제 원인은 확인하지 못했다.
- `data/store.ts` `renameEntry`: 잠긴 이름 변경을 4초까지 다시 시도하고, 끝내 잠겨 있으면 잡고 있는 파일을 알린다.

## 2026-12-31 · WP-80 · Ctrl+K 최근 노트

- 빈 찾기 창에 명령 5개와 더 보기, 최근 노트, 이전에 고른 이슈와 Step을 차례로 표시한다. 현재 문서는 뺀다. 셸프의 열기·수정 시각과 시간 문구를 공유하고 본문 색인은 검색어를 입력할 때 시작한다.
- 수정한 곳은 `plugin/src/views/palette.ts`, `plugin/styles/find.css`, `plugin/src/core/commandOrder.ts`, `plugin/src/contract.ts`, `plugin/src/host.ts`, `plugin/src/data/workspace.ts`, `plugin/src/ui/recentShelf*.ts`, `plugin/test/`의 관련 시험 4개, `qa/loop4-u.spec.ts`, `qa/recent-notes.spec.ts`와 두 README다.
- `plugin/`에서 `npx tsc --noEmit`, `npm run build`, `npm test` 통과. 904건 중 901 통과, 3 건너뜀. 합성 문서 3천 개에서 20개 조회 중앙값은 단독 시험 0.87 ms, 전체 시험 1.01 ms다. 창 전체를 그리는 시간은 포함하지 않는다.
- 실제 Obsidian 합성 랩에서 트리 순서, 일지, 휴지통과 20개 보충, 이슈·Step 중복 없음, 5·10·20개, 키보드, 초점과 스크롤, 동작 줄이기, 검색과 같은 프로필 새로고침을 확인했다. 라이트·다크 1366·1440·1920·3840px 캡처는 `qa/screens/WP-80/`에 있다.
- 격리 볼트를 만드는 실제 앱 시험에서 최근 노트, 셸프, 찾기, 노트와 이슈 연결, 일지 41건이 통과했다. 미실행은 실제 한글 입력기와 전체 실제 앱 시험이다.

## 2026-12-31 · WP-78 · 0.8.17 평가 4회차 지적 수정, 명령 목록 정렬

- 네 묶음을 따로 만들고 실제 앱에서 확인한 뒤 합쳤다. 항목과 근거는 [계획](superpowers/plans/2026-12-31-beta-loop-4.md)에 있다.
- 명령 순서는 `core/commandOrder.ts` 한곳에서 정하고 `Ctrl+K`와 `/`가 함께 쓴다. 횟수와 마지막 시각만 기기에 최대 128개 저장하고(`app.saveLocalStorage`), 횟수가 커지면 반으로 줄인다.
- 메뉴가 초점을 가진 동안 Chromium은 글자를 메뉴로 보내면서 편집기의 옛 커서 자리에도 쓴다. `LineEditor.ts`가 문서의 `beforeinput`에서 막는다.
- 넓은 창의 비율은 `--mi-wide` 하나다. `tokens.css`의 길이 토큰이 모두 이것을 곱하고, PPT 화면은 1로 둔다. 1px 선은 그대로다. 글자 크기 단계는 배율을 뺀 크기에서 센다.
- 화면 전환 속도: 번갈아 잰 세 번에서 전체 시간이 뚜렷이 줄지 않았다. 원인이 분명한 것(글자 수 세기가 옛 편집기를 붙잡던 것, 구조의 불필요한 측정, 보이지 않는 손잡이 배치)만 넣고 나머지는 넣지 않았다.
- 확인: 단위 901건 중 898 통과, 3 건너뜀. 실제 Obsidian 시험 494건을 셋으로 나눠 돌리고 실패한 것은 고친 뒤 다시 돌려 통과했다. 통과하지 못한 10건은 시스템 클립보드를 쓰는 시험이다(PC 잠금). 라이트와 다크, 1366~3840px 화면을 캡처로 봤다. 미실행: 실제 한글 입력기, 실제 PowerPoint.

## 2026-12-31 · WP-79 · 0.8.16 노트에서 바로 이슈 연결·생성

- 제목 아래와 트리에서 이슈를 찾거나 만들어 연결한다(`views/noteIssue.ts`, `views/issuePicker.ts`). 한 이슈에 연결된 노트가 여럿이면 열 노트를 고른다. 노트를 휴지통에 넣어도 이슈는 남는다.
- `core/noteIssue.ts`와 `data/noteIssue.ts`에서 후보를 고르고 `mi_issue`만 바꾼다. `editor/lineEditor/issueSlash.ts`와 `LineEditor.ts`에서 `/이슈`와 줄을 할 일로 만들기를 처리한다.
- `editor/columnSession.ts`와 `data/store.ts`에서 줄에 넣은 번호와 새 이슈를 함께 되돌린다. 이후에 연결이 바뀌면 멈추고 알린다.
- 확인: 단위 874건 중 871 통과, 3 건너뜀. 실제 Obsidian(라이트·다크, 1440×900, 1920×1080, 3840×2160, 좁은 창): 새 시험 10건 통과. 기존 화면 시험에서 실패한 것은 다시 실행해 통과했고, PC가 잠겨 있어 이미지 클립보드 4건은 0.8.15와 똑같이 실패했다. 미실행: 실제 한글 IME(합성 이벤트로만 확인).

## 2026-12-31 · WP-77 · 0.8.15 되돌리기와 주간 칸 긴급 수정

- 범위 없이 부른 되돌리기는 보이는 파일(`host.ts`의 `openPaths`)을 넘긴다. `data/store.ts`의 `writing`이 노트와 일지에 쓴 글만 가려내고, 화면에 없는 파일의 글은 건너뛴다. 이슈, 옮기기, 삭제는 전과 같다.
- 고른 날의 최소 폭이 없는 토큰(`--mi-px-152`)을 가리켜 무시됐다. 토큰을 넣고, 스타일이 없는 px 토큰을 쓰면 실패하는 시험을 넣었다.
- 상세 창 양 끝에 초점을 돌려보내는 자리를 두어 `Tab`이 창 안에서 돈다(`host.ts`의 `showPeek`).
- 주간 보고의 `내 일`은 담당자가 빈 이슈를 넣는다. 할 일 패널의 `내 담당`과 같은 기준이다. 상태가 진행인 이슈만 `진행 중`에 넣는다.
- 확인: 단위 847개, 관련 실제 앱 테스트 약 150개. 앱 둘을 함께 돌릴 때 실패한 3개는 따로 돌려 통과했다. 이번 판에서는 전체 실제 앱 테스트를 다시 돌리지 않았다.

## 2026-12-31 · WP-76 · 0.8.14 평가 3회차 지적 수정

- 네 묶음을 따로 만들고 실제 앱에서 확인한 뒤 합쳤다. 항목과 근거는 [계획](superpowers/plans/2026-12-31-beta-loop-3.md)에 있다.
- 편집기 단축키가 죽던 원인: 실제 클릭에서는 `focusin`이 화면까지 올라오기 전에 편집기의 microtask가 먼저 돌아, 화면의 키 묶음이 편집기 위에 놓였다. `host.ts`의 화면이 capture 단계에서 먼저 넣는다.
- 보관본 이름 바꾸기(`data/backup.ts`의 `migrateBackups`)는 한가할 때 조금씩 돌고, 이미 있는 이름은 건드리지 않는다. 중간에 멈춰도 다음에 이어진다.
- 저장 전 글은 `app.saveLocalStorage`에 바로 적는다(`data/drafts.ts`, 모두 합쳐 512K 글자까지). 넘으면 알린다.
- 월간 날짜 창의 이슈 목록에서 `T`를 누른 직후의 `Ctrl+Z`가 일지 글만 찾던 것을 고쳤다. 목록에서 바꾼 것은 `listContext`로 기록한다.
- 확인: 단위 845개, 실제 앱 전체 테스트를 셋으로 나눠 돌리고 실패한 것은 고친 뒤 다시 돌려 통과했다. 통과하지 못한 6개는 시스템 클립보드를 쓰는 테스트다(PC 잠금). 미실행: 실제 한글 입력기, 실제 PowerPoint.

## 2026-12-31 · WP-75 · 0.8.13 평가 2회차의 나머지 지적 수정

- 다섯 묶음을 따로 만들고 실제 앱에서 확인한 뒤 합쳤다. 항목과 근거는 [계획](superpowers/plans/2026-12-31-beta-loop-2.md)에 있다.
- 합친 뒤 찾은 것: 편집할 수 있는 코드 블록이 `mi-excel-table`까지 잡아 표가 그려지지 않았다. `mi-`로 시작하는 블록을 모두 뺐다.
- 입력기를 켰다가 아무것도 치지 않으면 고른 글의 굵게가 없어졌다. 0.8.10부터 있던 문제이고, 화면의 글이 그대로면 다시 넣지 않는다.
- 예시 날짜는 넣는 날과의 차이만큼 옮긴다. 차이는 `sampleShift`에 적어 치울 때 같은 파일을 찾는다. 손대지 않은 예시는 보관본을 만들지 않는다.
- 글을 쓰던 날이 있는 주에서 이슈를 끌어 옮기면 `Ctrl+Z`가 그 날의 글만 찾았다. 화면에 되돌리기 알림이 있으면 그것을 먼저 쓴다.
- 확인: 단위 825개, 실제 앱 전체 테스트. 통과하지 못한 것은 시스템 클립보드를 쓰는 테스트뿐이다(PC 잠금). 미실행: 실제 한글 입력기, 실제 PowerPoint.

## 2026-12-31 · WP-74 · 0.8.12 자료 안전 긴급 수정

- `editor/columnEditor.ts`: 다른 창이 저장한 글을 받을 때 단의 구성이 그대로면 칸을 다시 끼우지 않는다. 다시 끼우면 커서가 첫 줄로 갔다. `editor/selection.ts`의 `followRows`가 위에 줄이 늘거나 줄어도 커서를 제 줄에 둔다.
- `core/markdown/serialize.ts`: 인용 안의 목록, 할 일, 번호, 제목, 겹친 인용 기호를 고친 뒤에도 그대로 쓴다. 원문에 역슬래시가 있던 줄은 유지한다.
- `views/journal.ts`, `views/journalDays.ts`: 보기를 이어서 바꾸거나 날짜를 오가면 쓰던 줄로 돌아온다. `editor/LineEditor.ts`는 포커스 없이 커서만 남은 편집기로 들어온 글도 저장한다.
- 시험: `plugin/test/loop1-b.test.ts`, `qa/loop2-a.spec.ts`.

## 2026-12-31 · WP-73 · 0.8.11 평가 1회차에서 나온 문제 수정

- 묶음: A 자료 안전(`data/drafts.ts`, `views/issueConflict.ts`, `data/backup.ts`), B 노트 편집기(`editor/lineEditor/`의 `caret.ts`, `typing.ts`, `bulletDrag.ts`), C 일지와 포커스, D 이슈·칸반·구조·Plan(`views/filterEscape.ts`), E 찾기와 이동(`ui/shortcutHelp.ts`, `ui/noticeLayout.ts`), P 화면 전환.
- 합친 뒤 나온 문제: 나란히 연 노트에서 다른 쪽을 눌러도 커서가 돌아가 글이 먼저 쪽에 들어가던 것(누르는 동안에는 포커스를 되살리지 않는다), 충돌 비교가 본문의 폭을 빼앗던 것, 줄 높이가 바뀔 때 노트 목록이 포커스를 잃던 것. 새 노트의 첫 글자가 대화상자를 연 단추로 가던 것. 노트를 고치고 바로 갔다 오면 저장 전 글과 충돌 안내가 뜨던 것(여는 편집기가 같은 파일의 닫는 저장을 기다린다, `editor/save.ts`의 `closedSave`).
- 화면 전환(이슈 320개, 5회씩): 50ms를 넘는 작업이 있는 전환이 110번 중 66번에서 20번, 가장 긴 작업이 253ms에서 84ms가 됐다. 50ms 목표는 못 채웠다. 남은 원인은 주간 일지와 노트 편집기의 배치 계산, Obsidian의 탭 갱신이다.
- 바뀐 동작에 맞춘 시험: 구조는 고른 뒤 이름 바꾸기, 칸반 카드의 끌기 커서, 이번 달만 펼친 일지 목록, 같은 탭에서 열리는 노트 링크.
- 실제 앱 시험: 전체를 셋으로 나눠 409개 통과, 15개 실패. 마지막 수정 뒤 노트와 일지 137개를 다시 돌려 모두 통과했다. 남은 실패는 시스템 클립보드(PC 잠금)와 0.8.10에서도 실패하는 access011의 굵게 두 개다.
- 미실행: 실제 한글 입력기, 시스템 클립보드를 쓰는 시험(PC 잠금).

## 2026-12-30 · WP-73 G · 베타 1 회귀 점검

- `plugin/src/views/`의 `tasks.ts`, `structure.ts`, `structureBoards.ts`에서 화면 전환 뒤 할 일 선택과 스크롤을 복원한다. `issueInline.ts`는 입력 중인 선택 항목을 보존하고 `inspector.ts`는 다음 라벨 편집에 직전 저장값을 쓴다. `navigator.ts`는 자동 스크롤 전의 놓기 위치를 적용하고 트리에서 놓은 뒤 되돌리기 키를 처리한다.
- `plugin/styles/month.css`에서 월간 표의 최소 높이를 보장하고 `navigator.css`에서 하위 페이지 추가 버튼의 색을 유지한다. `plugin/test/`에 회귀 시험을 추가했다. `qa/`의 journal011, migrate, hover, ppt-caret, ppt-safety는 선택 후 이름 변경, 월 접기, 카드 커서, 배율 입력과 보관 파일을 확인한다. office는 수식 뒤 초점과 시스템 클립보드 기록 여부를 먼저 검증한다.
- `plugin`에서 `npx tsc --noEmit`, `npm run build` 통과. `npm test` 최종 777 통과, 3 건너뜀. 중간에 시작 읽기 타이밍 시험이 한 번 실패했고 단독 및 전체 재실행은 통과했다. 합성 볼트에서 화면 전환, 추가와 라벨 저장, 구조 편집, 일지 날짜와 월간 크기, 두 테마 호버, 노트 이동과 되돌리기, PPT 선택과 보관·외부 변경 보호를 확인했다. 화면은 `qa/screens/WP-73/g-month-{dark,light}.png`에 있다.
- 미실행은 담당자가 실행할 격리 QA와 시스템 클립보드다. 수식 뒤 도형 세 개 붙여넣기는 Chromium 메모리 대역으로 검증했다. 실제 Office 붙여넣기 실패 원인과 최초 노트 이동 실패의 정확한 타이밍은 미확인이다.

## 2026-12-30 · WP-72 · PPT 편집기 다섯 묶음 통합

- 0.8.9와 B가 있는 작업 폴더에 공통 조상 `3185a400`을 기준으로 A, D, E, C 순으로 파일별 세 방향 병합을 했다. 버전과 릴리스 문서는 유지했다.
- `plugin/src/office/`의 키 처리는 `view/PptxView.ts`에서 축소판, 입력, 도형별로 나눴다. `edit/formatCommands.ts`와 `edit/EditController.ts`에서 첨자, 서식 복사, 링크와 붙여넣기의 적용 범위와 이력을 통일했다. `ui/Ribbon.ts`와 `ui/tabs.ts`에서 커서 상태와 직접 입력을 연결했다. 다중 슬라이드 메뉴, 그리기, 그림 교체, 차트·발표와 Excel 붙여넣기를 합쳤다.
- `plugin/test/office/ppt-merge.test.ts`에 셀 편집 이력, 아래 첨자, 포커스별 복제·삭제, 새 텍스트 상자 입력·취소 시험을 넣었다. `plugin/styles/office.css`에서 미니 도구 여백이 드래그를 가로채던 문제와 링크 입력창에서 Enter가 본문에 들어가던 문제도 고쳤다.
- 검증은 `plugin`에서 `npx tsc`, `npm test` 690 통과·0 실패·3 건너뜀, `npm run build` 통과. PPT Chromium 내부 237건 통과. 격리 Obsidian 1.13.7에서 `qa/ppt-{keys,text,canvas,slides,paste}.spec.ts`의 시스템 클립보드 제외 17건은 수정 후 재검사까지 통과했다. GPU 프로세스 시작 오류로 시험에서만 `--in-process-gpu`를 사용했다. 클립보드 3건은 메모리 대역으로 통과했다.
- 통합 뒤 직접 눌러 보며 고친 것: 새 노트 마스터가 슬라이드 마스터와 테마 파일을 함께 써서 PowerPoint가 파일을 못 열던 문제(테마를 따로 둔다), 메뉴를 `Esc`로 닫으면 도형 선택까지 풀리던 문제, 다크 테마에서 새 텍스트 상자의 글자가 흐리게 보이던 문제, 입력 중 `F5`, 글꼴 목록에 다른 문자권 테마 글꼴이 섞이던 문제, 글꼴 칸과 표 칸의 겹친 테두리.
- 기능별로 저장한 합성 PPTX 28개를 이 PC의 PowerPoint 16.0에서 창 없이 열어 모두 열리는 것을 확인했다. 붙여넣기 파일은 메모리 대역 클립보드로 만들었다.
- [화면](../qa/screens/WP-72/)에 묶음별 원본과 통합본(`obsidian-*`)을 구분해 뒀다. 실제 Windows 클립보드, 물리 한글 자판과 PowerPoint·Excel 왕복은 미실행이다.

## 2026-12-30 · WP-71 · 0.8.9 Ctrl+휠 확대와 언급한 곳 위치

- `util/wheelZoom.ts`가 MI 화면의 Ctrl+휠을 Obsidian의 `window:zoom-in`·`window:zoom-out`으로 보낸다. HTML 페이지는 `htmlFrame.ts`가 전달한다. Obsidian에 원래 크기 단축키가 없어 `Ctrl+0`을 더했다. PPT 뷰어는 건드리지 않는다.
- 언급한 곳은 본문이 짧아도 화면 맨 아래에 붙고, 가리키거나 펼치기 전에는 흐리다.
- 검증: 단위 657 통과, 실제 Obsidian 138 통과. 클립보드를 쓰는 7개(editor011 WP25-7, office WP-48, ppt-caret, text-menu)는 PC 화면이 잠겨 클립보드가 비어 실패했고 확인하지 못했다.
- 미실행: 분리한 창, 터치패드 실기.

## 2026-12-30 · WP-70A · 0.8.8 PPT 편집기의 커서

- 원인: `.pptx-caret`이 토큰 범위 밖에 있어 두께가 0이었다. 움직임을 끄면 깜빡임도 꺼졌다. 한 번 클릭은 편집을 시작하지 않았다. `styles/tokens.css`, `styles/interaction.css`, `edit/ShapeEditor.ts`, `edit/EditController.ts`를 고쳤다.
- 검증: 단위 시험, 실제 옵시디언에서 `ppt-caret`(클립보드 단계 제외), `ppt-safety`, `ppt-keys`. 도형 502개 슬라이드에서 클릭부터 커서까지 34ms(다른 작업과 겹치면 124ms). 화면은 `qa/screens/WP-70A`.
- 미실행: PC가 잠겨 클립보드를 쓸 수 없어 `ppt-caret`의 복사 단계와 `office` 시험의 붙여넣기 이후. 실제 한글 입력기.

## 2026-12-30 · WP-69 · 0.8.7 이 노트를 언급한 곳

- 오너가 승인한 시안대로 노트 아래에 접힌 한 줄을 두었다. `data/backlinks.ts`의 `backlinks`와 `mentionText`가 Obsidian의 링크 정보로 찾고, `views/mentions.ts`가 그린다. 노트 파일에는 아무것도 쓰지 않는다.
- 언급한 노트와 일지는 찾기의 `reveal`로 그 문장을 보여 준다. 이슈는 그 줄까지 스크롤한다. MI 밖의 일반 Markdown은 파일만 연다.
- 검증: 단위 시험, `qa/mentions.spec.ts`(다크·라이트, 640·1440·1920·3840 폭).
- 미실행: 윈도우 배율 125%·150%, 분리한 창.

## 2026-12-29 · WP-68 · 0.8.6 외부에서 쓴 문서와 AI 도구 연결

- 번호가 겹친 노트와 이슈를 `data/workspace.ts`의 대기 목록에 두고 트리와 찾기에 남긴다. 선택 속성의 형식이 틀려도 노트를 색인한다. 태그는 `core/model.ts`의 `tagList`로 읽는다.
- 찾기가 이슈 본문, 일반 Markdown, 겹친 파일과 `#태그`를 찾는다. `data/agents.ts`가 볼트 루트의 두 파일만 쓴다. `actions.ts`의 `assignNumber`가 새 번호와 MI 노트 전환을 맡는다. [결정 O-60](decisions.md) · [화면 명세](ux.md)
- 합성 문서 6,000건에서 첫 본문 색인 중앙값 182.9 → 241.5ms, 입력 검색 중앙값 1.4 → 1.9ms(메모리 기반, `test/bench/second-brain.mjs`).
- 외부 프로그램이 편집 중인 노트를 바꾸면 쓰던 글을 남기고 "다른 곳에서 바뀌었어요"를 보여 준다. 실제 Obsidian에서 확인했다.
- Obsidian의 기본 Markdown 탭은 닫힐 때 CRLF를 LF로 바꾸고 BOM을 지운다. 플러그인과 관계없이 그렇다.
- 미실행: 실제 AI 도구와의 연결, 실제 디스크 6,000건 색인 시간, 윈도우 배율 125%·150%.

## 2026-12-29 · WP-67 · 0.8.5 조합 종료 누락, PPT 놓기 세 가지, 노트 목록

- `compositionend`가 오지 않으면 `composing`이 남아 키 처리와 `preventDefault`가 모두 빠졌다. 브라우저가 줄 안의 HTML을 직접 나눠 `Enter`가 깨지고 본문이 저장되지 않았다. `LineEditor.ts`의 `settle()`이 화면에 있는 글을 받아들이고 상태를 푼다. 조합이 아닌 키, 조합이 아닌 입력, 포커스 이동에서 부른다. 조합 중의 `insertParagraph`도 브라우저에 맡기지 않는다.
- 합성 조합 입력(CDP `Input.imeSetComposition`)으로 0.8.4에서 재현하고 `test/eval-080.test.ts`에 시험을 넣었다. 사용자가 겪은 경우와 같은지는 실제 입력기로 확인하지 못했다.
- PPT 놓기 세 가지, 아이콘 색 상속과 이동, 현재 노트 표시와 경로 펼치기를 넣었다. [결정 O-59](decisions.md) · [화면 명세](ux.md)
- 옛 동작을 기대하던 `editor011` S2·S3와 `note-tree` 전체 접기 시험을 지금 동작에 맞췄다.
- 미실행: 실제 한글 입력기, 실제 탐색기에서 손으로 끌기, DRM 파일의 PowerPoint 복사, 윈도우 배율 125%·150%. `editor011` WP25-7 네 건은 이 PC에서 시스템 클립보드를 읽지 못해 실패한다.

## 2026-12-28 · WP-66 · 0.8.4 일지 재평가에서 나온 문제 수정

- 표 원문과 평가 메모를 취소할 때 자동 저장된 값도 되돌린다. Excel 표·두 단·Plan 표와 평가 값의 취소 경로도 확인했다. 할 일 목록과 날짜의 실행 기록을 구분했다. 작업 이름과 다시 실행을 알리고 다른 날에 함께 바꾼 제목 수와 되돌리기를 표시한다.
- 펼친 부모 아래에 새 줄을 넣는다. 빈 줄 입력으로 불릿·할 일·번호 줄을 만들고 연결된 줄에서는 이슈를 연다. 월 단축키, 주간 열 너비와 날짜를 누른 직후의 입력, 복원 탭 이름·아이콘, 툴팁·알림 위치와 표 간격을 수정했다.
- 변경 파일은 `plugin/src/actions.ts`, `plugin/src/contract.ts`, `plugin/src/host.ts`, `plugin/src/core/journal/sync.ts`, `plugin/src/core/markdown/lines.ts`, `plugin/src/data/`, `plugin/src/editor/`, `plugin/src/ui/notice.ts`, 일지·할 일·팔레트·평가·구조 뷰와 `plugin/styles/`의 편집기·일지·알림 스타일이다. `plugin/test/eval-080.test.ts` 등 단위·Chromium 검사, `qa/eval-080.spec.ts`, `qa/journal-apple.spec.ts`와 [화면 명세](ux.md), [O-58](decisions.md)을 갱신했다.
- `plugin/`에서 `npx tsc --noEmit`과 `npm run build`가 통과했다. `MI_PRODUCT_BROWSER_TEST=1`로 `npm test` 최종 632건 통과, 실패·건너뜀 0건. 첫 검사에서 빠진 일지 모의 함수를 보완했다. 창 크기 변경 시 탐색기 포커스 검사가 간헐적으로 실패해 수정 전 `f84c06ff`에서도 재현했다. 탐색기는 변경하지 않았다. `npx playwright test eval-080 --list`로 5건을 수집했다.
- 실제 Obsidian 1.13.7에서 `eval-080` 5건을 세 번씩 돌려 통과했다. 이때 앱이 준비되기 전에 누른 `Ctrl+K`가 날짜 단추에 포커스가 있으면 버려지는 문제를 찾아 `host.ts`에서 고쳤다. 화면에 보이는 날을 되돌릴 때는 알림을 띄우지 않는다. 이슈 링크가 있는 줄에는 글을 덮는 단추를 넣지 않는다. 화면은 `qa/screens/WP-66/`에 있다.
- Obsidian은 `keymap.pushScope`를 전역 `activeWindow`의 창에 등록한다. 설정 창이 닫히는 동안 일지에 포커스가 오면 단축키가 닫힌 창에 등록됐다. `util/keyScope.ts`의 `pushScope`가 화면이 있는 창에 등록하고, 여섯 곳이 모두 이 함수를 쓴다.
- 노트 목록이나 기본 탐색기에서 누른 되돌리기는 일지로 한정하지 않고 작업 공간 전체를 대상으로 한다. 포커스가 없으면 마지막으로 누른 창 영역을 기준으로 한다(`host.ts`의 `pressedPane`).
- 실제 앱 시험 173건 중 실패한 것은 고치고 다시 돌려 통과했다. `note-tree` C6(폴더 노트 이름 변경 뒤 링크)은 시험 세 묶음을 함께 돌릴 때 두 번 실패했고 단독으로는 8번 모두 통과했다. 원인은 확인하지 못했다.
- 미실행: 실제 한글 입력기, 팝아웃 창, 윈도우 배율 125%·150%.

## 2026-12-28 · WP-65 · 고급 애니메이션

- 첫 설치 때 사용 여부를 고른다. 이미 설치했고 답이 없으면 작업을 막지 않는 질문을 한 번 표시한다. 저장한 선택은 열린 MI 창과 새 창에 적용한다.
- 변경 파일은 `plugin/src/main.ts`, `plugin/src/host.ts`, `plugin/src/settings.ts`, `plugin/src/setup/wizard.ts`, 창·일지·Office 코드와 스타일, Aurora 테마, `plugin/test/motion-setting.test.ts`, `qa/harness.ts`, `qa/auroraHarness.ts`, `qa/motion-setting.spec.ts`다. [파일별 검토표](review/WP-65-motion.md) · [화면 명세](ux.md) · [결정 O-57](decisions.md)
- 검증은 `plugin/`에서 `npx tsc --noEmit`, `npm run build`, `MI_PRODUCT_BROWSER_TEST=1`을 지정한 `npm test`가 통과했다. 609건 통과, 실패·건너뜀 0건. `npx playwright test motion-setting --list`에서 실제 앱 검사 3건을 확인했다.
- 미실행은 실제 Obsidian, 팝아웃, 그래픽 장치별 성능 측정, 1440×900 다크·라이트 화면 비교다. 감독자가 실제 앱 검사를 실행한다. 버전 변경, 커밋과 푸시는 하지 않았다.

## 2026-12-28 · WP-65 · 0.8.3 고급 애니메이션 설정과 성능

- 설정 `advancedMotion`은 창마다 `body.mi-motion-off`를 붙인다. 재생은 `ui/spring.ts` 한곳에서 멈춘다. 애니메이션 목록과 바꾼 이유는 [WP-65 검토](review/WP-65-motion.md)에 있다. [결정 O-57](decisions.md)
- 화면을 열 때 멈춘 주된 원인은 애니메이션이 아니라 스타일 계산이었다. 비싼 것은 `@container style()`(요소마다 다시 평가), `::selection`, `:hover`를 긴 목록 뒤에 검사하던 규칙이다. 테마 표시는 `util/themeClass.ts`가 `html.mi-aurora` 클래스로 옮긴다. 칸반은 열마다 40장을 넘으면 보이는 카드만 그린다.
- 측정(격리 Obsidian 1.13.7, 이슈 341개, 1920, 세 번의 중간값, 가장 긴 멈춤): 칸반 열기 283 → 142ms, 이슈 125 → 75ms, 월 넘기기 133 → 100ms, 주 넘기기 58 → 17ms, 찾기 창 닫기 100 → 58ms. 구조는 다섯 번 반복해 약 110ms로 0.8.2의 92ms보다 줄지 않았다. 몇 항목은 한 화면(8ms) 단위로 오르내린다.

## 2026-12-28 · WP-64 · 0.8.2 하이라이트 지연과 줄 높이

- 하이라이트의 `background-color` 전환과 찾기 목록 막대의 160ms 이동을 없앴다. 배경색 전환은 합성만으로 처리되지 않아 매 프레임 다시 그린다. 노트 트리의 숨은 버튼은 `opacity: 0` 대신 투명한 글자색을 써서 합성 층을 줄였다. 노트와 메뉴는 선택을 먼저 그린 뒤 연다(`navigator.ts`의 `choose`).
- `listLine`, `journalLine`(18~48, 기본 24)을 `--mi-list-line`, `--mi-journal-line`으로 넘긴다. 일지 값은 16px 글자 기준 비율이라 주간과 옆 날짜도 같은 비율로 바뀐다. [결정 O-56](decisions.md)
- 측정(격리 Obsidian 1.13.7, 노트 130개, 1920): 하이라이트가 다 칠해질 때까지 노트 목록 113 → 0ms, `Ctrl+Space` 65~98 → 0ms. 노트를 누른 뒤 선택 표시 22~59 → 6~9ms. CPU를 4배 느리게 하면 최대 446 → 44ms. 0.8.1과 같은 PC, 같은 스크립트로 쟀다.

## 2026-12-28 · WP-63 · 0.8.1 HTML 끌어 넣기와 전체 보기

- 끌어 넣기는 `views/fileDrop.ts`(창)와 `data/treeDrop.ts`(복사, 대조, 휴지통, 되돌리기)에 있다. 자리는 기존 노트 끌기 계산을 쓴다. HTML은 `views/htmlFrame.ts`(이중 sandbox, 저장소 대체, 단축키 전달), `views/htmlPage.ts`(보기, 수정, F11), `data/html.ts`(저장값과 인코딩)로 나눴다. [계획](superpowers/plans/2026-12-28-html-drop-view.md) · [결정 O-55](decisions.md)
- Windows에서는 렌더러의 `shell.trashItem`이 실패한다. `electron.remote`로 메인 프로세스에서 부른다.
- Obsidian의 `vault.read()`는 BOM을 떼고 `process()`는 붙여서 준다. 저장 비교는 BOM을 빼고 하고 파일의 BOM은 남긴다.
- 검증: 타입 검사와 단위·Chromium 596건 통과. 격리 Obsidian 1.13.7에서 `tree-drop`, `html-view`, `ppt-drop`과 영향받는 기존 시험 43건 통과. 합성 파일로 실제 휴지통 이동과 되돌리기를 확인했다. 탐색기에서 손으로 끄는 동작, 팝아웃 창, 300MB 파일, 네트워크 드라이브는 미실행이다.

## 2026-12-28 · WP-62 · 0.8.0 일지 한 화면

- 일지는 `views/journal.ts`(막대, 보기 전환), `journalDays.ts`(일·주), `month.ts`, `todayTasks.ts`가 맡는다. 움직임은 `ui/spring.ts`, `ui/pageMotion.ts`, `views/journalMotion.ts`에 있다. [설계](superpowers/specs/2026-12-27-journal-apple.md) · [계획](superpowers/plans/2026-12-27-journal-apple.md) · [결정 O-54](decisions.md)
- 재평가에서 나온 기록 손실 세 건을 고쳤다. 되돌리기 범위, 연결된 줄의 글, 지난 날의 연결이다.
- 화면 시험 실패를 분류한 근거는 [WP-62 Task L](review/WP-62-task-L.md)에 있다.
- 검증: 타입 검사와 단위·Chromium 562건 통과(3건 건너뜀). 격리 Obsidian 1.13.7에서 전체 화면 시험을 두 묶음으로 돌리고 실패를 고친 뒤 해당 시험만 다시 통과시켰다. 최종 빌드에서는 일지, 노트 트리, 데이터 안전, 업데이트 71건 중 70건 통과, 1건은 파일 이름을 바꾸는 순간의 시험 경합으로 4회 재실행 모두 통과. 이미지 클립보드 시험은 이 PC에서 0.7.8도 실패해 확인하지 못했다. 물리 한글 IME, Windows 배율 150%, 회사 PC는 미실행.

## 2026-12-23 · WP-61 · 0.7.8 Ctrl+K 노트 우선과 본문 찾기

- 본문 색인과 묶음 순서는 `editor/paletteSearch.ts`, 화면은 `views/palette.ts`에 있다. 메모리의 접은 글로 거르고 보일 후보만 `findBody`로 확인한다. 바뀐 경로는 `host.ts`의 구독에서 버린다. [결정 O-53](decisions.md)
- 검증: 빌드와 단위·Chromium 495건 통과. 격리 Obsidian 1.13.7에서 `palette-search`(라이트·다크), `must-fix`, `issue-navigation`, `motion`, `update`, `aurora`의 CR-029 통과. 노트 5000개에서 첫 색인 1.4~1.9초, 입력에서 결과까지 p95 약 11ms. 화면은 `qa/screens/WP-61`.
- 남은 것: `aurora` 2건은 Obsidian 콘솔의 `illegal access` 때문에 실패한다. `access011`도 한 번 같은 이유로 실패했고 다시 실행하니 통과했다. 단어 중간에 서식 기호가 하나짜리(`*`, `` ` ``)로 끼면 본문에서 찾지 못한다.
- 미실행: 물리 한글 IME, 회사 PC.

## 2026-12-23 · WP-60 · 0.7.7 보호된 PPT를 슬라이드 복사로 옮기기

- `office/source/powerpoint.ts`의 `SaveCopyAs`를 슬라이드 복사·붙여넣기와 `SaveAs`로 바꿨다. 단계에 복사와 붙여넣기를 더했다. [결정 O-52](decisions.md)
- 검증: 빌드와 단위·Chromium 484건 통과. 실제 PowerPoint로 디자인 둘, 단색 배경, 표, 그림, 수식이 있는 합성 문서를 복사해 6장 모두 원본과 픽셀이 같음. 이미 열린 원본도 닫지 않고 복사됨. 끝난 뒤 클립보드가 비고 PowerPoint가 남지 않음. 실제 옵시디언에서 끌어 놓기부터 복사본 저장과 미리보기까지, `ppt-card`와 `update` 회귀 통과.
- 남은 것: 슬라이드별 그림·그라데이션 배경은 옮기지 않는다.
- 미실행: 실제 DRM 문서, 회사 PC.

## 2026-12-23 · WP-59 · 0.7.6 PPT 끌어 놓기에서 링크와 복사본 고르기

- 창은 `views/pptDrop.ts`, 흐름은 `editor/pptDrop.ts`, 파일 링크는 `core/markdown/fileLink.ts`, PowerPoint 실행은 `office/source/powerpoint.ts`에 있다. 경로는 환경 변수로만 넘긴다. [결정 O-51](decisions.md)
- 노트가 폴더 노트로 바뀌며 편집기가 다시 만들어져도 같은 탭과 단에 이어서 넣는다.
- 검증: 빌드와 단위·Chromium 484건 통과. 격리 Obsidian 1.13.7에서 `ppt-drop`(브라우저 드래그 신호로 원본 경로 확인, 취소·링크·복사본·일지·실패 안내)과 회귀(`update`·`ppt-tree`·`ppt-card`·`office`·`page-menu`·`journal011`·`web-link`·`editor011`) 통과. `MI_OFFICE_LIVE=1`로 실제 PowerPoint 복사와, Obsidian에는 암호문으로 보이고 PowerPoint에는 정상으로 열리는 상황을 흉내 낸 전체 과정 통과. 라이트·다크 화면은 `qa/screens/WP-59`.
- 남은 것: 여러 파일 중 하나가 실패하면 먼저 만든 복사본은 남는다. 복사가 실패해도 노트는 폴더 노트로 바뀐 채다. Obsidian 기본 편집기의 끌어 놓기는 바꾸지 않았다.
- 미실행: 실제 DRM 문서, 탐색기에서 사람이 끌어 놓기, 물리 한글 IME, 회사 PC.

## 2026-12-23 · WP-57·58 · 0.7.5 PPT 위치 선택과 슬라이드 미리보기

- 트리와 만들기: 페이지 창의 종류에 PPT를 넣고 노트 트리에 `.pptx` 행을 보인다(`core/noteTree.ts`, `data/folderNotes.ts`, `data/store.ts`, `views/pageDialog.ts`, `views/pageMenu.ts`, `views/navigator.ts`, `office/source/`). 기본 탐색기의 폴더 메뉴에도 ‘새 프레젠테이션’이 있다. [결정 O-50](decisions.md)
- 미리보기: 링크만 있는 줄을 카드로 그린다(`office/register.ts`, `core/markdown/lines.ts`, `editor/links.ts`). pptx 끌어 놓기와 붙여넣기는 `editor/paste.ts`, `editor/pageGestures.ts`에 있다.
- 편집기 결함: Obsidian 전역 단축키가 Ctrl+D·F·B·I를 먼저 가져가던 것을 보기의 `Scope`로 막았다. 입력 중인 글이 XML에 없는 채로 서식을 적용해 실패하던 것을, 먼저 확정하고 선택을 복원하도록 바꿨다(`office/view/PptxView.ts`의 `run`, `office/edit/textSelection.ts`).
- 검증: 빌드와 단위·Chromium 475건 통과. 격리 Obsidian 1.13.7에서 `ppt-tree`(라이트·다크), `ppt-card`, `ppt-keys`, `ppt-safety`, `office`, `note-tree`, `page-menu` 통과. 회귀로 `editor011`, `data-safety`, `toc-slash`, `update`도 통과했다. PPT를 옮긴 직후 트리가 초점을 뒤늦게 가져가 Ctrl+S가 PPT에 닿지 않던 것을 고쳤다(`views/navigator.ts`). `page-menu`의 페이지 만들기 창 시험은 닫히는 중인 창까지 잡아 실패하던 것이라 열린 창만 보게 고쳤다. `ppt-tree`는 Obsidian 자체 오류 `illegal access`를 세지 않는다. 화면은 `qa/screens/WP-57`, `qa/screens/WP-58`에서 라이트·다크로 확인했다.
- 남은 것: 여러 PPT를 한꺼번에 붙여넣다 하나가 실패하면 본문은 그대로지만 먼저 복사된 파일은 `MI/첨부`에 남는다. 트리에 없는 파일이 섞인 폴더는 트리에서 휴지통으로 옮기지 못한다.
- 미실행: 물리 한글 IME, 실제 보호 문서, 탐색기에서 실제 마우스로 끌어 놓기(합성 이벤트로 시험), 고친 파일을 PowerPoint로 다시 열기, 회사 PC.

## 2026-12-23 · WP-55 · 0.7.4 우클릭 메뉴

- 기존 MI Planner의 우클릭 메뉴(`taskactions.js`, `structure.js` 1287–1335, `lineeditor.js`, `note-menu.js`, `note-format.js` 외)를 모두 비교해 [계획](superpowers/plans/2026-12-23-context-menus.md)에 적은 항목만 넣었다. [결정 O-49](decisions.md)
- 이슈: `views/todayMenu.ts`를 `views/issueMenu.ts`로 옮기고 할 일, 주간, 월간, 칸반, 이슈 검색, 상세에 붙였다. 날짜 선택지는 `core/dates.ts`의 `dateChoices`다.
- 구조: `views/structure/menu.ts`에 행, 여러 건, 묶음 머리글 메뉴를 넣었다. `위에 추가`를 위해 추가 위치에 `before`를 더했다.
- 노트와 일지: 글, 이미지, 단 메뉴를 Obsidian `Menu`로 바꾸고 옛 팝업과 스타일을 지웠다(`editor/LineEditor.ts`, `pageEditorMenu.ts`, `columnEditor.ts`, `columnTools.ts`). 켜기·끄기 항목은 문구 대신 체크로 상태를 보인다.
- 공통 `ui/menu.ts`: Escape가 메뉴만 닫도록 했다. 전에는 구조의 여러 건 선택까지 풀렸고, 항목을 고른 직후 다시 연 메뉴가 가끔 닫히지 않았다.
- 검증: 빌드와 단위·Chromium 461건 통과, 3건 건너뜀. 격리 Obsidian 1.13.7에서 `issue-menu`, `structure-menu`, `text-menu`, `web-link`, `update` 14건 통과. 회귀로 `today`, `kanban`, `issues`, `page-menu`, `data-safety`, `tree011`, `month`, `issue-peek`, `issue-inline`, `editor011`, `consistency`, `hover`, `access011`, `wp20`, `wp21`, `wp23`을 실행했다. `today`·`kanban`·`month`·`issue-peek`·`issue-inline`·`data-safety`·`consistency`·`hover`는 글 메뉴를 바꾸기 전 빌드에서 실행했다.
- 남은 실패: 여러 시험이 Obsidian 자체 오류 `illegal access` 기록으로 실패한다. `page-menu`의 페이지 만들기 창, `tree011`의 S6 키보드 추가, `wp20`의 1000행 입력 속도, `wp21`의 시각 두 건은 0.7.3에서도 같은 자리에서 실패한다. `issues`의 가상 목록 시험과 `wp20`의 찾기 취소 시험은 한 번 실패했고 다시 실행했을 때 통과했다.
- 미실행: 물리 한글 IME, 회사 PC.

## 2026-12-23 · WP-56 · README 설치와 PowerPoint 안내

- 한·영 README 설치 순서를 바꾸고 PowerPoint 사용법을 추가했다. 설치 스크립트와 편집기 코드를 대조했다. `qa/readme-screens.spec.ts`에 라이트 분할 화면 캡처를 추가했다.
- 검증: README 앵커·로컬 링크·기존 그림·명령, 합성 덱 4장 ZIP·XML 확인. `npm test` 459 통과, 3 건너뜀.
- 0.7.4 위에서 다시 확인: 설치 시험 `install-test` 15건 통과, 격리 Obsidian 1.13.7에서 `README PowerPoint · light` 캡처 통과(`design/screens/12-PPT-라이트.png`). 처음 실패는 작업 샌드박스의 GPU 제한이었다.
- 미실행: 새 PC에서 사람이 README만 보고 설치하기, 회사 PC.

## 2026-12-23 · WP-53·54 · 0.7.3 내용 소실과 오저장 수정

- 0.7.2 비판 평가에서 재현된 문제를 [계획](superpowers/plans/2026-12-23-data-safety.md)에 따라 고쳤다. [결정 O-48](decisions.md)
- PPT: 고른 도형에 바로 입력할 때 문단 요소가 지워져 원래 글자가 모두 사라지던 것이 표와 도형 공통 원인이었다(`office/edit/EditController.ts`). 저장 직전에 화면 글자와 XML 글자를 대조한다(`textEdit.ts`). 닫기, 파일 전환, 플러그인 끄기, 앱 종료 때 자동 저장한다(`register.ts`, `view/PptxView.ts`).
- 이슈와 일지: 날짜 칸 저장 시점(`views/panelPopover.ts`), 일지 빈 곳 클릭과 월간 연필(`editor/LineEditor.ts`), 구조의 새 이슈 취소, 빠른 추가의 숨은 요청자와 제품 제거, Plan 단축키 안내, 주간 일지 여백.
- 글자 더블클릭이 접기로만 동작하던 것을 단어 선택으로 바꿨다(`editor/pageGestures.ts`). 접기는 화살표와 글자 밖 더블클릭으로 유지한다. 0.6.9부터 실패하던 `page-menu`의 제목 접기 시험은 버튼이 보기 탭으로 옮겨진 것이 원인이라 시험을 고쳤다.
- 접힌 제목에서 Enter를 누르면 접힘이 풀리던 것을, 묶음 다음에 같은 단계의 제목을 만들도록 바꿨다(`editor/keys.ts`의 `enter`).
- 검증: 빌드와 단위·Chromium 462건 통과. 격리 Obsidian 1.13.7에서 새 시험 `data-safety` 11건, `ppt-safety` 7건과 회귀(`office`·`month`·`update`·`must-fix`·`today`·`issue-peek`·`product011`·`editor011`·`journal011`·`tree011`·`kanban`·`issues`·`issue-inline`·`toc-slash`·`page-menu`·`plan-isolated`)를 실행했다. 합성 파일로 평가 때의 재현 순서도 다시 밟아 저장된 XML을 확인했고, 별도 창으로 뗀 PPT에서도 확인했다.
- 간헐 실패: 여러 시험이 Obsidian 자체 오류인 `illegal access`가 기록되면 실패한다. 0.7.2 빌드에서도 같다. `tree011`의 S6 키보드 추가와 `page-menu`의 페이지 만들기 창은 0.7.2에서도 같은 자리에서 실패한다.
- 미실행: 물리 한글 IME, 실제 보호 문서, 고친 파일을 PowerPoint로 다시 열기, 회사 PC.

## 2026-12-23 · WP-49 · 0.7.2 월간 일지

- 회귀 수정으로 `plugin/src/editor/keys.ts`에서 비모달 날짜 창의 찾기 단축키를 허용하고 `plugin/styles/month.css`에서 줄 높이와 다른 달 칸의 호버를 바로잡았다. `plugin/test/product-browser.test.ts`에 단축키 검사를 추가했다. 빌드와 단위·Chromium 265건 통과.
- 월간 일지에서 요일을 가로·세로로 바꾸고 마지막 방향을 기억한다. 날짜별 일지와 이슈를 한 칸에 표시하고, 날짜 창에서 일지 편집과 이슈 추가를 함께 처리한다. [구현 계획](superpowers/plans/2026-12-22-month-journal.md) · [결정 O-46](decisions.md)
- `plugin/src/views/month.ts`에서 파일이 없는 날의 읽기를 생략하고 대기 중인 읽기가 없으면 즉시 표시한다. 칸 높이는 기존 ResizeObserver로 측정하고, 줄 수가 바뀌어도 내용이 모두 들어가는 칸은 다시 그리지 않는다.
- `plugin/src/editor/excel/`의 `column-resize.js`, `note-table.js`, `note-excel.js`와 `plugin/src/ui/recentShelf.ts`에서 열 너비를 조절하는 동안만 호버와 최근 노트 셸프를 억제한다. `plugin/styles/interaction.css`의 body 하위 탐색을 없애고 `calendar-extra.css`와 `month.css`의 오른쪽 패널 판정을 형제로 한정했다.
- 빌드와 단위·Chromium 264건 통과. 오프라인 합성 화면에서 빈 달의 일지 읽기 35회 → 0회, 캐시된 일지 즉시 표시, 오른쪽 패널 접기 전후 여백, 두 종류 표의 종료·취소 처리를 확인했다.
- 0.7.1의 상태 표시줄 여백과 월간 일지의 아래 여백이 겹쳐 Graphite에서 40px이 77px로 늘던 것을 합쳐서 40px로 맞췄다(`styles/month.css`, `qa/month.spec.ts`). 검증(0.7.1 위, 격리 Obsidian 1.13.7): 빌드, 단위·Chromium 444건 통과. `month` 15건, `update` 2건, `editor011`의 WP25-6 8건 통과. `today`·`must-fix`·`access011`·`aurora*`·`consistency`·`hover`·`journal011`·`motion`·`wp24-ui`·`issue-inline` 95건 중 91건이 통과하고 `access011` 1건과 `today` 3건은 `illegal access`로 실패했다가 재실행에서 통과했다. 이 회귀 95건과 WP25-6은 아래 여백을 고치기 전 빌드로 돌렸고, 고친 뒤에는 단위·`month`·`update`와 실패한 4건을 포함한 `today`·`access011` 일부를 다시 돌렸다. `illegal access`는 0.6.10에서도 났고 원인은 고치지 않았다. `excel20-paste`의 4초 시간 제한은 처음 전체 실행 다섯 번 중 네 번 넘었고, 단독 실행과 이후 전체 실행 두 번은 통과했다. 원인은 확인하지 않았다. 6천 문서 p95는 두 번 재서 달 이동 55·73ms(목표 100ms 달성), 방향 전환 19·18ms(목표 16ms 미달)다. 0.7.0 위에서는 102ms와 43ms였다. 따로 원인을 가리지 않았다.
- 방향 전환은 스크립트보다 앱 전체의 스타일 재계산에 시간이 든다. 남은 원인은 Obsidian과 테마의 `:has()` 규칙과 큰 화면 트리다. 1440×900 [화면](../qa/screens/WP-49/)을 두 방향, 라이트·다크로 시안과 비교했다. 물리 한글 IME는 미실행이다.

## 2026-12-23 · WP-51·52 · 0.7.1 오늘 화면과 필수 수정

- [계획](superpowers/plans/2026-12-22-today-redesign.md)에 따라 `core/today.ts`, `views/today.ts`·`todayTasks.ts`·`todayJournal.ts`·`todayMenu.ts`, `styles/today.css`로 화면을 새로 만들었다. 일지는 기존 LineEditor를 쓴다. 파일 형식 변경은 없다.
- 필수 4건: 포커스가 body로 빠진 뒤의 Ctrl+Z·Ctrl+K(`host.ts`, `editor/keys.ts`), 예시는 고를 때만 추가하고 치우는 명령 제공(`setup/wizard.ts`, `setup/sampleFiles.ts`), 찾기 창 폭과 상태 표시줄 가림(`util/statusInset.ts`), 첫 색인 중 멈춘 읽기 재시도(`data/coldIndex.ts`).
- 실제 앱에서 찾아 고친 것: 저장이 끝나기 전 되돌리기가 사라지던 것(`actions.ts`의 `afterActions`), 파일을 고칠 때마다 오늘 목록의 순서가 바뀌던 것, 테마가 늦게 적용되면 화면 아래에 빈 띠가 남던 것, 완료한 행이 사라질 때 열린 상세 창이 다음 이슈로 바뀌던 것.
- 1440px 창에서 양쪽 사이드바를 열면 탭 폭이 796px이다. 두 단을 유지하도록 좁은 배치 기준을 740px로 했다.
- 시험 하네스가 설정 창을 2초만 기다려, 여러 앱을 동시에 띄우면 늦게 열린 설정 창이 활성 창으로 남고 찾기 창이 거기에 붙었다. 대기를 10초로 늘렸다.
- 검증: 빌드, 단위 437건 통과. 격리 Obsidian 1.13.7에서 새 시험 `today` 6건과 `must-fix` 8건, `update` 2건 통과. 회귀 약 190건(`issue-inline`·`journal011`·`issue-peek`·`aurora`·`consistency`·`hover`·`motion`·`kanban`·`tree011`·`access011`·`editor011` 등)은 재실행을 포함해 아래를 빼고 한 번 이상 통과했다.
- 남은 실패: `tree011`의 S6, `wp24-ui`의 월간 조합키는 같은 PC의 0.7.0 빌드에서도 같은 자리에서 실패한다. `page-menu`의 제목 접기는 0.6.9부터 실패한다. `theme`의 Graphite 라이트와 `wp24-boards`의 재시작은 0.7.0과 이번 빌드 모두 간헐적으로 실패한다. 설정 창 종료 시의 `illegal access`는 MI를 끈 `wp24-startup`에서도 났다.
- 미실행: 물리 한글 IME, 회사 PC, 실제 사용 중인 볼트.

## 2026-12-22 · WP-48 · 0.7.0 통합, 실제 Office 왕복과 표시 보정

- [G](../tools/orchestra/briefs/WP-48-G.md)는 표 스타일, 꺾인 연결선, 화살촉, 그림자, 도형 글자, 차트 서식 표시를 고쳤다. [H](../tools/orchestra/briefs/WP-48-H.md)는 실제 Office 1차 왕복에서 나온 결함(표 색, 슬라이드 패키지 형식, Excel 범위의 표 변환, 붙여넣은 차트 위치, 자리표시자 크기, 숨은 탭의 도구 막대)을 고쳤다.
- 실제 PowerPoint 16.0·Excel 왕복은 `MI_OFFICE_LIVE=1`로 `qa/office-live.spec.ts`를 실행한다. 도형·표·슬라이드·Excel 범위·Excel 차트를 붙여 저장한 파일을 PowerPoint가 복구 창 없이 열었고, 복사한 도형과 슬라이드를 PowerPoint가 받았다.
- 같은 PC 부하(CPU 50~70%)에서 5장 파일의 첫 화면은 중앙값 91~157ms, PowerPoint 자동화로 연 시간은 230ms다. 한가할 때 앞서 잰 값은 82ms와 135ms다. 두 값은 재는 방법이 달라 참고용이다. 50장 4.4MB는 94~117ms, 슬라이드 전환 p95 43ms, 입력 p95 13ms다.
- 검증: 빌드, 단위 421건 통과. 격리 Obsidian 1.13.7에서 `office`와 기존 회귀(`editor011`, `note-tree`, `issue-peek`, `math`, `toc-slash`, `recent-shelf`, `web-link`, `update`)는 재실행을 포함해 모두 한 번 이상 통과했다. `recent-shelf`와 `issue-peek`에서 설정 창 종료 시의 `illegal access`가 간헐적으로 나며, 0.6.10의 `issue-peek`에서도 재현됐다. 원인은 고치지 않았다.
- 남은 표시 차이는 그라데이션 중간 색과 차트 세로축 최댓값이다. 물리 한글 IME, 실제 보호 문서, 다른 Obsidian 버전은 미실행이다.

## 2026-12-22 · WP-48 D · 수식과 클립보드 통합

- [D 작업 지시](../tools/orchestra/briefs/WP-48-D.md)와 [통합 계획](superpowers/plans/2026-12-22-ppt-editor.md)에 따라 수식 표시·입력·재편집, 인라인 글자 보존, 정렬 기호, Office 개체·슬라이드 복사와 붙여넣기, HTML 표, 문서별 권한 검사를 연결했다.
- 변경 범위는 `plugin/src/office/`의 clipboard·math·edit·ooxml·pptx·render·source·ui·view, `plugin/styles/office.css`, `plugin/test/office-math.test.ts`로 옮긴 수식 시험, `plugin/test/office-browser.test.ts`, `plugin/test/office/browser.ts`, `plugin/test/office/duplicateSlide.test.ts`, `qa/office.spec.ts`다. 외부 API·DB·설정·배포 변경은 없다.
- 복사 표식은 마지막으로 쓴 형식과 바이트가 모두 같은지 비교한다. 시스템 쓰기가 실패하고 캐시도 금지된 문서는 원본을 지우지 않고 내부로만 복사한다. 여러 장을 그림으로 바꾸면 순서대로 한 PNG에 담는다. 슬라이드 잘라내기로 끊길 수 있는 링크는 같은 실행 취소에 포함했다.
- `plugin`에서 `npx tsc`, `npm test` 408 통과·실패 0·기존 Plan/Excel 선택 시험 2건 생략. 대상 시험 52건, 미사용 식별자 검사, PPT 뷰 번들·QA 구문 검사 통과. 오프라인 Chromium의 가짜 소스와 클립보드로 다섯 fixture를 저장·재열기하고 원본·대상 테마, ID와 관계, 노트·링크, 권한, 인라인 수식과 실행 취소를 검사했다. [결과](../qa/results/office/)의 PPTX 9개와 ZIP 5개는 CRC·XML·관계·content type을 별도로 확인했다.
- [1440×900 Chromium 화면](../qa/screens/WP-48/)은 라이트·다크 수식 창과 기본 화면이다. 기존 시안에는 PPT 화면이 없다. 실제 Office·Obsidian과 물리 IME는 지시에 따라 미실행이다. `qa/office.spec.ts`의 실제 Electron 왕복과 PowerPoint 복구 창·정렬 확인은 E에서 Claude가 맡는다. 별도 Markdown 내보내기와 다른 이름으로 저장 메뉴는 기반 뷰에 없다. 커밋과 배포는 하지 않았다.

## 2026-12-22 · WP-48 F · PPT 열기, 저장과 화면

- [F 요청](../tools/orchestra/briefs/WP-48-F.md)에 따라 `plugin/src/office/`의 `source/documents.ts`, `pptx/parse.ts`, `view/PptxView.ts`, `render/DeckViewer.ts`, `ui/Ribbon.ts`와 `plugin/styles/office.css`를 변경했다. `onLoadFile` 시작부터 첫 슬라이드를 맞춘 뒤 다음 프레임까지 잰다. 리본, 썸네일, 눈금자와 속성 창은 자리를 확보하고 첫 표시 후 붙인다. 24px 여백, 기본으로 꺼진 cm 눈금자, 리본 더 보기와 하단 조작부를 확인했다.
- Obsidian이 DOM보다 먼저 처리하던 Ctrl+S를 PPT 뷰 Scope에서 받아 편집을 확정한 뒤 저장한다. `ooxml/zip.ts`는 기존 표 기반 CRC32를 재사용한다. `plugin/src/views/explorer.ts`는 숨은 탐색기의 강제 레이아웃을 줄였다. `office/register.ts`는 Live Preview의 기본 첨부 블록에도 삽입 카드를 연결한다. 파일 형식, 설정, 배포와 외부 API 변경은 없다.
- `plugin/test/office-browser.test.ts`와 `qa/office.spec.ts`를 보강했다. `npx tsc` 통과, `npm test` 376 통과, 2 건너뜀(Excel HTML, 대형 Plan), 실패 0. 격리 Obsidian 1.13.7에서 office 1건과 note-tree 탐색기 2건 통과, 외부 요청 0건. 기본 GPU 프로세스 오류로 시험에서만 `--in-process-gpu`를 사용했다. [라이트](../qa/screens/WP-48/office-light.png)와 [다크](../qa/screens/WP-48/office-dark.png)를 1440×900에서 확인했다.
- 최종 7회 중앙값은 5장 136.9ms, 50장 117.6ms였다. 5장은 읽기 대기 포함 71.3ms, ZIP 0.2ms, 파싱 3.9ms, DOM 0.8ms, 레이아웃 대기 포함 32.5ms, 다음 프레임 19.7ms, 표시 후 리본 1.8ms다. 24회씩 키 입력부터 렌더 후까지 측정한 p95는 전환 44.6ms, 글자 12.5ms였다. 부하에 따라 전환은 50ms를 넘기도 했다.
- 5장 70ms 목표 미달. 다음은 실제 배포 환경에서 볼트 읽기와 탭 전환 대기를 분리 계측하는 일이다. 구버전 Obsidian, 물리 IME, Office 왕복, 커밋과 배포는 미실행이다.

## 2026-12-22 · WP-50 · 0.6.10 웹 링크

- `plugin/src/{editor/links,host,main,settings}.ts`에서 웹 링크와 릴리스 주소를 재검증해 Electron으로 연다. `electron.d.ts`, esbuild 설정, 링크 단위 시험, `qa/{web-link,update}.spec.ts`, 버전 파일과 배포 도구를 갱신했다.
- 빌드, 단위·Chromium 260건, 격리 Obsidian 1.13.7에서 웹 뷰어를 켠 채 `web-link` 1건(Ctrl+클릭, 우클릭), `update` 2건 통과. `page-menu`는 5건 통과, 1건(제목 접기 ‘모두 펼치기’ 버튼 찾기)은 0.6.9에서도 같이 실패한다. 실제 브라우저 실행은 기록용 함수로 대신해 미실행이다.

## 2026-12-21 · WP-47 · 0.6.9 전체화면 최근 노트

- [확정 요청](../tools/orchestra/briefs/WP-47.md)을 [초기 계획](superpowers/plans/2026-12-21-recent-shelf-plan.md)보다 우선했다. 화면 아래 6px에 200ms 머물면 최근 노트·일지·이슈를 3D 카드로 연다. 전체화면 자동 표시, 5~15장, 마지막 필터를 플러그인 데이터에 저장한다. 창 모드에서도 명령으로 열 수 있다.
- 변경 범위는 `plugin/src/ui/recentShelf*.ts`, `contract.ts`, `data/workspace.ts`, `host.ts`, `views/palette.ts`, `main.ts`, `settings.ts`, `plugin/styles/{tokens,recent-shelf}.css`, 단위·실앱 검사, 버전 파일 3개, 릴리스 도구 3개와 문서다. 새 저장소와 런타임 의존성은 없다.
- 빌드·TypeScript 미사용 검사·도구 구문 검사 통과. 브라우저 포함 단위 258/258, 합성 6천 문서 `recentFiles(8)` 60회 p95 2.14ms. 격리 Obsidian 1.13.7에서 셸프 2/2, ZIP 업데이트 표시 1/1, hover·consistency·motion 재검사 포함 15/15 통과. 시험 전용 `--in-process-gpu` 사용. 첫 회귀 5건은 설정 창 종료 후 `illegal access`, 창 유지 시 팔레트 포커스 3건 실패. 두 실행에서 실패한 항목을 포함한 기본 동작 재검사 8/8 통과.
- [라이트·다크 캡처](../qa/screens/WP-47/)를 1440×900과 1280×720에서 확인했다. 시안의 유리 패널과 헤더를 유지하고 카드 배치와 하단 제목·위치를 바꿨다. 물리 IME·트랙패드, Git 쓰기 업데이트와 배포는 미실행이다. 커밋은 Claude가 맡는다.

## 2026-12-18 · WP-43 · 노트 LaTeX 수식

- `core/markdown/{math,inline}.ts`, `LineEditor.ts`, `lineEditor/math.ts`, `keys.ts`, `selection.ts`, `paste.ts`, `math.css`에 내장 MathJax 미리보기·원문 편집·오류 표시를 추가했다. 메뉴 연결용 `insertMathBlock(model, selection)`을 제공한다.
- `editor-math.test.ts` 포함 단위·Chromium 247건, 빌드, 격리 Obsidian `qa/math.spec.ts` 다크·라이트 2건 통과. 저장 원문 일치와 외부 요청 0건 확인. [화면](../qa/screens/WP-43/)은 1440×900으로 시안과 비교했다.
- 실앱은 GPU 오류로 소프트웨어 렌더링을 사용했고 설정 창을 열어 뒀다. 물리 IME와 다른 워커의 메뉴 통합은 미실행이다.
## 2026-12-18 · WP-43 · 0.6.5 노트 목차와 / 명령

- [계획](superpowers/plans/2026-12-18-toc-slash-menu.md)에 따라 여러 단의 제목을 한 레일과 본문 목차에 표시하고 접힌 제목으로 이동하도록 했다. 읽기 보기에서는 Obsidian의 제목 캐시를 쓴다. [O-43](decisions.md)에 펜스와 설정 형식을 기록했다.
- 기존 링크 후보와 리본·문단·링크 대화상자를 재사용해 명령 17개를 연결했다. 저장이 밀려도 입력을 계속할 수 있고, 실행 취소 한 번으로 명령 직전의 질의를 복원한다. 호스트의 편집 외부 찾기 단축키는 그대로다.
- 변경 범위는 `plugin/src/core/tocSlash.ts`, `plugin/src/editor/`의 LineEditor·columnEditor·lineEditor·links·noteToc·pageEditorMenu·pageGestures·readonlyBlocks·ribbon·save, `plugin/src/main.ts`, `plugin/src/settings.ts`, `plugin/styles/{tokens,toc-slash}.css`다. 단위 시험 2개 파일, `qa/toc-slash.spec.ts`, `qa/update.spec.ts`, 버전 파일 3개, orchestra 검사 2개와 패키징·릴리스 문서를 갱신했다.
- 검증은 `plugin`에서 `MI_PRODUCT_BROWSER_TEST=1`로 `npm test` 247건 통과, 실패·건너뜀 0건. `npm run build`와 도구 3개 구문 검사 통과. `npm run qa -- toc-slash.spec.ts --list`로 2건을 확인했다.
- 합성 데이터와 모의 저장소를 사용한 Edge에서 레일 숨김·폭·접힘 해제, 목차 삽입·갱신·삭제, 취소·재실행, 조합 이벤트, 한글 필터, 키보드와 마우스 명령, 최근 순서를 확인했다. 1440×900 캡처는 `qa/screens/WP-43/edge-light.png`, `qa/screens/WP-43/edge-dark.png`다.
- 미실행은 격리 Obsidian 기능·화면 QA, 물리 한글 IME, 설치·업데이트·배포다. 실앱 읽기 보기와 저장 후 설정 복원은 후속 확인 대상이다. 사용자 지시로 커밋하지 않았다.
## 2026-12-18 · WP-45 · 0.6.7 Home/End 키

- 사용자 보고: Home/End가 안 먹는다. 편집기 본문 Home/End는 원래 동작했고, 키보드로 움직이는 Structure·Plan·칸반에 Home/End 처리가 없어 커서가 그대로였다.

- `plugin/src/views/structure.ts`에서 첫·끝 행 이동과 Shift 범위 선택, `plan.ts`에서 행·표 양 끝 이동, `kanban.ts`에서 같은 칸의 첫·끝 카드 이동을 추가했다. `plugin/src/editor/LineEditor.ts`는 Ctrl(+Shift)+Home/End로 보이는 편집 가능 행의 처음·끝에 커서를 놓거나 선택을 확장한다.
- `qa/tree011.spec.ts`, `qa/plan-isolated.spec.ts`, `qa/kanban.spec.ts`, `qa/editor011.spec.ts`에 WP45 시험을 추가하고 목록 4건을 확인했다.
- `plugin/`에서 `npm run build` 통과. 최초 단위 시험에서 Plan 파싱 시간 제한을 넘겼으나 단독 시험과 `npm test` 재실행 통과(239건 통과, 실패 0건, Chromium 2건 건너뜀).
- 격리 Obsidian 1.13.7: WP45 4건 통과. 회귀 editor011·kanban·plan-isolated·tree011·access011 실행, 남은 실패 2건(WP25-6 HTML 원본과 더 보기, tree011 S6 키보드 형제·하위 추가)은 0.6.6 빌드에서도 실패. 찾기 시각 검사 등 일부는 양쪽에서 번갈아 실패하는 불안정 시험이다. 화면 캡처는 UI 변경이 없어 생략.

## 2026-12-18 · WP-44 · 0.6.6 Aurora 노트 흰 배경

- 사용자 요청: MI Aurora 라이트에서 노트 배경이 회색(앱 배경 --bg #f3f5f9가 비침). `theme/MI Aurora/theme.css`에서 라이트 테마의 MI 노트 leaf(`mi-note`)와 기본 Markdown leaf만 `--panel`(흰색)로 칠한다. 다크와 다른 MI 화면은 그대로. 테마 manifest 0.3.1.
- 검증: `npm test`, `npm run build` 통과. 새 실앱 검사 `qa/aurora-note-bg.spec.ts` 라이트·다크 통과(수정 전 라이트 243으로 실패 확인), `qa/update.spec.ts` 통과. 스크린샷 `qa/screens/WP-44/`.
- 기존 실패: theme.spec Graphite 2건(파일 탐색기 항목 못 찾음). Graphite 파일은 손대지 않았다.

## 2026-12-18 · WP-42 · 0.6.5 탭 안 이슈 상세

- `plugin/src/host.ts`에서 시작·선택 시 오른쪽 상세 자동 열기를 제거했다. 이슈와 Step은 현재 탭에 기존 inspector를 띄운다. 탭 변경·닫기, 포커스 복귀와 사용자가 연 사이드 뷰 동기화를 처리했다. `contract.ts`, `editor/links.ts`, `views/{inspector,note,palette,today}.ts`, `plugin/styles/interaction.css`와 버전·배포 도구·릴리스 노트를 갱신했다.
- `qa/issue-peek.spec.ts`를 추가하고 기존 QA에서 고정 상세가 필요한 경우에만 직접 열었다. `npm test` 241건 통과, `npm run build` 통과. 격리 Obsidian 1.13.7에서 WP-42 4건 통과, 관련 회귀 45건 통과·2건 실패(재실행 후 항목별 마지막 결과). 라이트·다크 단일·분할 화면 1440×900 4장을 `qa/screens/WP-42/`에 저장하고 시안과 비교했다.
- 구조 B8의 p95는 열기 431ms·선택 129.1ms·화살표 84.1ms로 기준 150·100·16ms를 초과했다. WP-24 보드 재시작 후 연결 노트 본문도 열리지 않았다. 두 실패 모두 변경 전 0.6.4에서도 재현했다. 기본 GPU 프로세스가 종료돼 시험에서만 GPU를 앱 프로세스 안에서 실행했다. Git 커밋을 만드는 업데이트 통합 시험과 실제 한글 IME 입력은 미실행이다.

## 2026-12-18 · WP-41 · 0.6.4 노트 드래그 성능

- `dragFlag.ts`, `main.ts`, `interaction.css`, `navigator.ts`에서 창별 드래그 상태를 관리하고 행·구역이 바뀔 때만 강조를 갱신한다. `folderNotes.ts`는 이웃 사이에 안전한 순서 값을 넣을 수 있으면 옮긴 항목만 갱신한다. 버전·업데이트 검사·패키징·릴리스 노트도 갱신했다.
- `data-wp04-05.test.ts`에 노트·폴더 쓰기와 동순위 재정렬 3건 추가. `npm test` 238건 통과, 실패 0건. `npx tsc --noEmit`과 `npm run build` 통과. 합성 검사에서 창 종료 시 정리와 형제 150개 사이 이동 시 노트·트리 쓰기 2건을 확인했다.
- 사용자 지시로 Git 쓰기 시험 1건 제외, 브라우저 시험 2건과 Playwright 미실행. 실제 Obsidian의 드래그·드롭 지연과 화면 비교는 미검증이다.

## 2026-12-18 · WP-40 · 0.6.3 Structure 코드 열과 접힘 화살표

- 이름 칸의 `button.no`(이슈 코드)를 없애고 열 8 `코드`(기본 꺼짐, 64px)로 옮겼다. 접힌 이슈의 `.tw`는 늘 보이고 펼친 이슈는 기존처럼 hover/focus에서만 보인다. 사용자 정의 열 배치에서 상태 칸이 block으로 바뀌어 글자가 밀리던 기존 문제도 flex로 고쳤다.
- 바뀐 파일: `structureBoards.ts`, `structure.ts`, `structure/render.ts`, CSS 4개, `test/boards.test.ts`, `.no`에 의존하던 qa 7개, 버전 파일.
- 검증: `npm test` 236 통과, tsc·build 통과. 실제 Obsidian `hover aurora migrate tree011 wp24-boards issue-inline issue-navigation` 56건 중 51 통과. 실패 5건은 기존 렌더러 `illegal access` 3건과 0.6.2에서도 실패하는 `aurora calendar mini home`, `tree011 S6 키보드 형제` 2건이다. 스크린샷 `release/screens/0.6.3/`(라이트·다크, 코드 끔·켬).
- 미실행: readme-screens(추적 이미지를 덮어씀).

## 2026-12-17 · WP-38 · 0.6.1 README 갱신

- `README.md`와 `README.en.md`에 한 줄 소개, 칸반 대표 화면, 기능 요약, 2열 × 3행 갤러리, 고급 검색 예시 3개와 지원 문법을 같은 순서로 배치했다. 설치 절부터 두 README의 끝까지 기존 문구와 일치하며 `docs/assets/install/`의 그림을 유지했다.
- `qa/readme-screens.spec.ts`에서 빈 탭 영역을 찾아 포인터를 두고 알림과 툴팁이 사라진 뒤 촬영한다. [캡처 7장](../design/screens/)은 1440×900 합성 DEMO 볼트 화면이며, 칸반과 검색을 추가하고 기존 5장을 다시 촬영했다. 이슈 검색은 양쪽 패널을 접고 90%로 표시해 모든 열을 담았다. 7장 모두 직접 열어 주요 화면 영역의 잘림, 툴팁, 의도하지 않은 호버 표시를 확인했다.
- `node --test tools/release/install-test.mjs` 15건, `plugin/`의 `npm test` 234건(Chromium 포함), 격리 Obsidian 1.13.7의 `MI_README_SCREENSHOTS=1 npx playwright test readme-screens` 2건이 통과했다. 재촬영 중 기존 간헐적 렌더러 `illegal access`는 동일 조건 재실행에서 재현되지 않았다. 캡처는 시험 프로세스에서만 GPU 옵션을 사용했고 외부 요청 시도는 0건이었다. 양쪽 README의 동일 쿼리 3개는 플러그인 파서로 확인했다.
- Git 쓰기를 수행하는 업데이트 통합 시험 1건은 미실행이다. 문서와 캡처 테스트 범위에서 API, 저장 형식, 설정, 배포 및 CI 변경 필요 여부를 확인했다.

## 2026-12-17 · WP-38 · 이슈 검색·칸반 화면 다듬기

- 이슈 검색 하단, 칸반 열, 상세 하위 이슈의 `+ 이슈 만들기`를 누르거나 `N`을 누르면 제목 입력이 열린다. 선택 속성 칩, 연속 Enter 저장, Esc·빈 입력 blur 접기, 조합 중 저장 차단을 확인했다.
- 칸반 카드를 약 64px 높이로 줄이고 값이 있는 메타만 표시했다. 손잡이는 호버·포커스 때 보이며, 열 이름 옆에 건수와 WIP 제한을 표시한다. 표시 수와 전체 수는 열 툴팁에 있다. 칸반 탭 너비, 필터 버튼, 검색 표 빈 셀, 상세 담당자·라벨을 조정했다.
- `plugin/src/host.ts`와 `plugin/src/util/host.css`에서 단축키·탭을, `plugin/src/views/`와 `plugin/styles/`에서 입력 행·필터·칸반·상세를 조정했다. `qa/`의 관련 기대값과 `docs/ux.md`의 표시·입력 규칙을 갱신했다. API, 저장 형식, 설정, 배포 매니페스트와 CI 영향 여부를 확인했다. 변경은 화면과 입력 동작에 한정된다.
- `npm run build`와 `npm test`를 실행했다. Chromium 포함 단위 시험 234건 통과. Git 쓰기를 수행하는 업데이트 시험 1건은 제외했다.
- 격리 Obsidian 1.13.7의 `issues kanban issue-inline issue-navigation consistency hover motion` 41건은 개별 재검사를 포함해 모두 통과했다. 일괄 실행은 36/41이었다. 드래그 시험은 접이식 입력을 먼저 열고 카드 높이에 상대적인 위치에 드롭하도록 고쳐 통과했다. 팔레트를 쓰는 4건은 설정 창을 닫고 재검사했다. 탐색 시험은 간헐적인 `illegal access` 뒤 재시도로 통과했다. 앱은 시험 전용 GPU 옵션과 로컬 프록시로 실행했고 외부 요청은 0건이었다.
- `qa/screens/WP-38/`의 `issues`, `kanban`, `inline`, `navigation` 다크·라이트 PNG 8장을 1440×900으로 다시 촬영하고 직접 열어 확인했다. 기존 시안의 표와 상세 위계를 대조했다.
- 미실행은 물리 한글 IME와 Git 업데이트 쓰기 검증이다. 소스와 캡처는 작업 트리에 있고, 준비된 0.6.0 배포 파일은 직전 통합 빌드 기준이다.

## 2026-12-17 · WP-38 · 0.6.0 이슈 검색·칸반·바로 입력 통합

### 변경과 복귀

- [통합 계획 Task 10](superpowers/plans/2026-12-17-jira-issues-kanban.md)의 W1 조회·저장, W2 공통 필터, W3 보드, W4 입력·탐색 계약을 대조했다. 실제 색인과 Store를 사용한다. 잘못된 링크를 구분하는 선택 속성 `FilterHost.invalidRef`를 추가했다. 저장 필터는 호스트 UUID를 쓴다.
- `plugin/src/views/issueFilters.ts`, `issues.ts`, `kanban.ts`, `plugin/src/host.ts`, `plugin/src/main.ts`에서 잘못된 식·조합 중 입력·빈 내 이름을 검사한다. 조건 전달과 필터 복사·덮어쓰기를 막고 이름 변경과 서울 날짜 전환 때 결과와 선택을 재평가한다. 외부 변경으로 입력 중인 레인이 사라질 때 저장 또는 Esc까지 교체를 보류한다.
- `plugin/src/views/inspector.ts`, `issueInline.ts`에서 이전 타입 우회 코드를 걷고 최신 색인으로 라벨을 변경한다. `plugin/styles/`의 issues, kanban, issue-filters, issue-inline, tokens와 관련 뷰에서 글꼴·호버·기본 버튼·입력 행·열 너비를 조정했다.
- `qa/`의 issues, kanban, issue-inline, issue-navigation, consistency, hover, motion, update 및 wp38-perf 시험을 보강했다. 한·영 README, UX·범위·WP·결정 O-39/40·릴리스 노트·현재 상태와 플러그인 manifest·package·lock, `tools/release/package.mjs`, `tools/orchestra/`의 pilot-check·update-check를 0.6.0에 맞췄다. 외부 API·DB 마이그레이션·환경 변수·배포 매니페스트·CI·의존성 변경은 없다.
- 합성 볼트의 숨김 폴더 포함 복사본을 0.5.5 → 0.6.0 → 0.5.5 → 0.6.0 순으로 열었다. 구버전에서 제목을 실제 수정한 뒤 별칭·본문·미지 키·담당자·라벨·일지 연결, 필터와 칸반 순서 원문, 오늘·구조 재진입을 확인했다. 복귀 시 두 JSON을 보존한다. 버전 복귀만으로 상태 변경이 취소되지 않으므로 필요하면 undo 또는 보관 원본을 파일별로 대조한다.

### 1만 이슈 실앱 성능

격리 Obsidian 1.13.7, 1440×900, 소프트웨어 렌더링. 색인이 준비된 동일 합성 볼트에서 매회 검색과 칸반 탭을 새로 열었다. 앱 시작·볼트 색인 시간은 제외했다. 동작별 30회, 오름차순 15번째와 29번째 값이며 단위는 ms다.

| 동작 | p50 | p95 |
| --- | ---: | ---: |
| 검색 탭 첫 열기 | 368.2 | 433.6 |
| 웜 검색, 5천 건 일치 | 127.8 | 183.6 |
| 1만 건 제목 정렬 | 99.7 | 134.5 |
| 검색에서 칸반 전환 | 306.6 | 389.9 |
| 카드 한 장 이동·저장·표시 | 712.3 | 867.4 |

보드 전환 p95가 처음 717.4ms였다. CDP CPU 프로파일에서 열별 카드 높이 측정과 DOM 쓰기가 반복돼 레이아웃 계산이 늘어나는 것을 확인했다. 공통 측정 요소를 두고 모든 열의 범위를 먼저 읽은 뒤 달라진 카드만 그리며 빈 조건의 중복 정렬을 생략했다. 전환 p95는 389.9ms로 줄었으나 300ms를 넘는다. 정렬은 헤더 변경 뒤 실제 행 교체까지 측정했다. 최대 표 행 26개, 카드 40개(기존 64개), 보드 하위 요소 1,230개(기존 1,830개). 검색·정렬 중 이슈 파일 읽기 0회, 이동 30회에 Store 커밋 30회. 첫 키·마지막 키와 화면 높이 기반 행 상한도 확인했다.

### 검증 내역

저장소 루트에서 빌드·단위·배포 명령을 실행했고 아래 Playwright 인자는 `plugin/`에서 `npx playwright test` 뒤에 붙였다. 외부 연결을 차단하고 격리 프로필과 루프백 CDP를 사용했다. 초기 캐시 권한 오류로 수집 전 중단, 실행 파일 탐색 실패 2건(23건 미실행), GPU 종료 3건(22건 미실행) 후 작업 트리 임시 캐시, 로컬 실행 파일, `--in-process-gpu --disable-gpu`로 실행했다. 설정 창 유지가 필요한 경우 `MI_QA_KEEP_SETTINGS=1`을 사용했고 팔레트와 알림 검사는 기본 창 닫기 동작으로 분리했다.

- `npm --prefix plugin run build` 성공(strict tsc와 번들). 별도 lint 스크립트 없음. `npm --prefix plugin test` 첫 실행 232 통과·2 생략, `MI_PRODUCT_BROWSER_TEST=1`로 234 통과·0 실패(최종 재검사 동일). 모든 실행은 `NODE_OPTIONS=--test-skip-pattern=^Update.fast-forwards`로 Git 쓰기 시험 1건을 수집 대상에서 제외했다.
- `issues kanban issue-inline issue-navigation` 초기 22 통과·4 실패. 상세 패널의 최신 라벨을 읽도록 수정하고 YAML 인용 여부와 제목 input 값을 검증하도록 시험을 고쳤다. 팔레트는 설정 창 영향이 있었다. 기본 창 동작 재실행 20 통과·6 실패는 모두 기존 렌더러 `illegal access`. 별도 `-g visual` 8 통과·0 실패.
- `wp24-boards wp24-storage journal011 access011 storage` 25 통과·4 실패. 렌더러 3건과 노트 편집기 표시 대기 1건이다. `issue-inline issue-navigation issues wp24-storage consistency` 중 실패 관련 6건 재검사 4 통과·2 실패. `issue-navigation wp24-storage access011` 중 5건 재검사 4 통과·1 실패(S12 렌더러). Step 및 노트 검사는 재실행 통과했다.
- `consistency motion` 중 신규 표본 1 통과·1 실패 후 글꼴 수정. `consistency hover motion` 8 통과·5 실패 후 호버 커서와 창 조건을 교정했다. `hover motion` 재검사 5 통과·2 실패(렌더러), 최종 `consistency` 6 통과·0 실패.
- `kanban -g "invalid drafts"` 수정 전 1 실패. `kanban -g "invalid drafts|lane draft"` 독립 검토 후 보강한 두 재현은 수정 전 2 실패, 수정 후 2 통과. `wp38-perf` 첫 측정은 가상 범위 밖의 카드 선택으로 1 실패, 보류 열의 표시 카드로 고친 뒤 3회 각 1 통과. 임시 진단 `wp38-profile` 1 통과, 호환성 `wp38-roundtrip` 1 통과.
- `node tools/release/github-assets.mjs` 성공, `node --test tools/release/install-test.mjs` 15 통과·0 실패(최종 재검사 동일). `node tools/build-release.mjs`는 작업 트리에 기존 040 이미지가 없어 두 번 중단됐다. `aurora.spec.ts -g "Aurora matrix (dark|light) normal"` 2 통과로 합성 오늘·노트 이미지 4장을 생성한 뒤 ZIP 빌드 성공. `release/github/0.6.0/` 자산 10개와 `release/MI-Planner-0.6.0.zip`을 생성하고 개별 자산 7개와 ZIP 두 개의 SHA-256을 대조했다.

- 최종 분리 실행 `issues kanban issue-inline issue-navigation --grep-invert "palette and restore"` 26 통과·0 실패, `kanban -g "damaged query"` 1 통과·0 실패, `issue-navigation update.spec.ts access011 motion -g "palette and restore|ZIP 설치|S12 Ctrl|palette motion dark"` 4 통과·0 실패. 재검사에서 같은 항목을 중복 계산하지 않으면 WP-38 28/28, 기존 회귀 29/29, 일관성·호버·모션 13/13, ZIP 업데이트 1/1이 각각 한 번 이상 통과했다. 설정 창 종료 시 렌더러 오류 자체는 남는다.
- 시각 검토 — `qa/screens/WP-38/{issues,kanban,inline,navigation}-{dark,light}.png` 8장 모두 1440×900이다. 합성 화면을 직접 열어 기존 시안의 목록·구조와 0.5.x 규칙을 대조했다. 한 글꼴, 기본 모드의 필터 저장과 고급 모드의 적용 버튼, 행 호버와 키보드 초점, 제목·메타 대비를 확인했다. 검색 표는 가로 스크롤을 유지한다. 칸반의 네 번째 열과 하단 입력이 잘리던 부분을 고쳐 기본 네 열이 양쪽 패널 사이에 보인다.
- 미실행 — Git 쓰기가 필요한 업데이트 단위·실앱 시험, 기존 중첩 iframe 6건, 물리 한글 IME와 최저 지원 버전. 실제 회사 데이터·외부 네트워크·새 패키지·Git 쓰기·게시 없이 진행했다. QA용 GPU 플래그는 검증 후 제거했다.

## 2026-12-17 · WP-37 · 0.5.5 한글 조합 중 링크 추천과 찾기

- 한 일 — `[[` 뒤 조합 글자를 검색에만 반영하고(compositionupdate) 확정 후 다시 계산한다. IME가 커서를 옮겨도 후보를 유지하고, 조합 중 클릭으로 링크가 삽입되지 않게 했다. Ctrl+F는 찾기 막대 안의 입력만 조합 중에 처리한다. Plan·Structure 검색은 입력칸을 다시 그릴 수 있어 범위에서 뺐다.
- 변경 — plugin/src/editor/LineEditor.ts, plugin/src/editor/findBar.ts, qa/editor011.spec.ts, 버전 파일, docs.
- 검증 — npm run build, npm test 205 통과. 실제 Obsidian editor011 WP36·WP33·WP25-8 6개 통과(Visual QA 1건은 기존 간헐 `illegal access`로 1회 실패 후 재실행 통과).
- 미실행 — 물리 한글 IME 키보드 입력.

## 2026-12-17 · WP-34 · 0.5.4 로컬 배포 준비

- 한 일 — 팝업 모션과 줄 간격을 통합한 플러그인 0.5.4의 GitHub 자산 10개와 파일럿 ZIP을 만들었다. 테마 변경은 없다. 파일럿에 필요한 기존 이미지 4장은 기본 작업 트리의 같은 경로에서 qa/screens/040/으로 복사했다.
- 버전 조정 — WP-36이 0.5.3으로 배포되어 이전 버전 매핑을 유지하고 WP-34를 0.5.4로 올렸다. 병합으로 중복된 이력을 정리하고 WP-36 기록에서 누락된 릴리스 노트를 복원했다. 두 ZIP과 배포 폴더의 main.js가 기존 WP-34 준비본과 일치하는지 확인하고 해당 0.5.3 로컬 출력만 삭제했다.
- 변경 — plugin/manifest.json, plugin/package.json, plugin/package-lock.json, tools/release/package.mjs, tools/orchestra/{pilot,update}-check.mjs, qa/update.spec.ts의 버전 기준을 갱신했다. docs/{CURRENT,WORKLOG,decisions,RELEASE-NOTES}.md를 정리하고 O-38을 부여했다. [README 화면](../design/screens/) 02·03·04·05·07을 다시 촬영해 툴팁이나 호버가 내용을 가리지 않는지 확인했다.
- 검증 — npm run build 성공. npm test 기본 204건 통과·2건 건너뜀, MI_PRODUCT_BROWSER_TEST=1에서 206건 통과. 두 실행 모두 임시 Git 저장소에 쓰는 Update fast-forwards dist 시험 1건은 실행 대상에서 제외했다. 설치 15/15, github-assets.mjs와 build-release.mjs 성공. 배포 파일 7개와 오프라인·파일럿 ZIP의 SHA-256을 대조했다.
- 0.5.4 격리 Obsidian — 소프트웨어 렌더링으로 일관성 6건, 호버 2건, 메뉴 모션 1건, ZIP 업데이트 확인 1건 통과. 설정 창을 유지하면 팔레트 입력란을 찾지 못한 3건은 기본 창 종료 방식으로 재검사해 통과했다. 작업 트리 이름 motion이 전체 경로와 일치해 최초 실행을 중단하고 네 파일명을 지정했다. [다크·라이트 화면](../qa/screens/WP-34/)
- 이전 준비 시 격리 Obsidian 1.13.7 — 기본 GPU에서 앱이 종료돼 소프트웨어 렌더링으로 검사했다. README 1/2, 일관성·호버·모션 7/12에서 렌더러 오류가 발생했다. MI_QA_KEEP_SETTINGS=1로 라이트 README·일관성 전체·라이트 호버를, 기본 설정 창 종료 방식으로 라이트 모션을 재검사했다. 최종 README 2/2, 일관성 6/6, 호버 2/2, 모션 4/4 통과. 간헐적인 illegal access는 남아 있다.
- 미실행·남은 것 — Git 쓰기가 필요한 단위 시험 1건과 실앱 업데이트 시험 1건, 전체 실앱 회귀, 외부 배포는 미실행이다. 커밋·푸시와 dist 게시는 조정자가 맡는다.

## 2026-12-17 · WP-36 · 0.5.3 Git 업데이트 오류 수정

Update.cmd와 앱이 dist만 fetch한 뒤 fast-forward하도록 수정했다. 버전 파일과 한·영 및 배포 README를 갱신했다. 복수 branch.dist.merge로 Windows 오류 재현 후 수정 확인. 빌드 통과, 플러그인 205건 통과·2건 건너뜀, 릴리스 19건 통과(Node 24에서 디렉터리 지정 실패 후 테스트 파일 지정). 실제 Obsidian 미실행. 기존 설치는 최초 1회 수동 갱신이 필요할 수 있다.

## 2026-12-17 · WP-34 · 밀도와 줄 간격 분리

- 한 일 — 설정 → MI-Planner → 밀도 바로 아래에 줄 간격(촘촘·보통·넓게)을 추가했다. `data.json`의 `lineSpacing` 값은 `compact`·`normal`·`cozy`다. 새 사용자와 값이 없는 기존 사용자, 알 수 없는 값은 촘촘으로 읽는다. 기존 밀도, 글꼴, 컨트롤 크기와 트리 가로 여백을 유지했다. 새 단축키나 명령은 없다.
- 변경 — `plugin/src/settings.ts`, `plugin/src/host.ts`, `plugin/src/views/plan.ts`, `plugin/styles/tokens.css`, `plugin/styles/views.css`, `plugin/styles/panel.css`, `plugin/styles/secondary.css`, `qa/consistency.spec.ts`, `docs/WORKLOG.md`, `docs/decisions.md`, `docs/CURRENT.md`. 플러그인 설정 외 API·DB·파일 형식·환경 변수·배포·CI 변경 없음.

### 실앱 측정

격리 Obsidian 1.13.7, MI Aurora 다크, 합성 볼트, 1440×900. `qa/auroraHarness.ts`의 `desktop`·`nav`·`openNote`로 이동한 뒤 두 프레임을 기다렸다. 아래 값은 **텍스트 line-height / 연속 행의 위쪽 좌표 차이**(CSS px, 소수 둘째 자리까지 표시)다. 각 칸은 같은 밀도의 변경 전 → 새 기본값이다. 제목·그룹 경계·줄바꿈·인라인 버튼이 없는 동일 종류의 한 줄을 비교했다.

| 대상 | 촘촘 밀도 (12.5px) | 보통 밀도 (13px) | 여유 밀도 (13.5px) |
|---|---|---|---|
| 노트 본문·글머리표 | 18.75/28 → 17.5/22 | 19.5/32 → 18.2/24 | 20.25/36 → 18.9/26 |
| 오늘 일지 | 18.75/28 → 17.5/22 | 19.5/32 → 18.2/24 | 20.25/36 → 18.9/26 |
| 할일 목록 | 18.75/32 → 17.5/28 | 19.5/36 → 18.2/30 | 20.25/40 → 18.9/32 |
| 구조 | 18.75/32 → 17.5/26 | 19.5/36 → 18.2/28 | 20.25/40 → 18.9/30 |
| Plan 코드 | 17.31/32 → 16.15/26 | 18/36 → 16.8/28 | 18.69/40 → 17.45/30 |
| 사이드바 트리 | 18.75/32 → 17.5/24 | 19.5/36 → 18.2/26 | 20.25/40 → 18.9/28 |
| 상세 필드 라벨 | 17.31/32 → 16.15/28 | 18/36 → 16.8/30 | 18.69/40 → 17.45/32 |

줄 간격별 실측 피치(px). 각 칸은 **노트·일지 / 할일·상세 / 트리 / 구조·Plan** 순서다. 줄 높이 배율은 촘촘 1.4, 보통·넓게 1.5다. Plan 코드와 상세 라벨은 본문보다 한 단계 작은 글자를 쓴다.

| 밀도 | 줄 간격 촘촘 | 보통 | 넓게 |
|---|---|---|---|
| 촘촘 | 22 / 28 / 24 / 26 | 26 / 30 / 30 / 30 | 28 / 32 / 32 / 32 |
| 보통 | 24 / 30 / 26 / 28 | 28 / 32 / 32 / 32 | 32 / 36 / 36 / 36 |
| 여유 | 26 / 32 / 28 / 30 | 30 / 34 / 34 / 34 | 36 / 40 / 40 / 40 |

보통 밀도·촘촘 간격에서 두 줄로 감긴 노트는 42.19px, 인라인 ID 버튼이 있는 첫 문단은 25.8px였다. 오늘·주간의 제목과 메타 정보는 두 줄을 보존한다. 오늘 할일은 밀도 순서대로 32.34·33.59·34.85px였다. 촘촘 밀도에서 상세 일부는 컨트롤과 경계선 때문에 28.07px였다. 일지의 글머리표·체크·별·느낌표 중심과 첫 줄 중심의 차이는 0px였다.

### 검증과 남은 것

- `plugin/`에서 `npm run build` 성공. `MI_PRODUCT_BROWSER_TEST=1`로 `npm test` 201/201. 설정 기본값과 밀도·저장값 18조합 왕복 확인. 실앱 설정 버튼으로 세 값을 저장해 파일과 열린 Plan 행 갱신을 확인했다. 트리 호버 면은 좌우 4px 안쪽, 높이는 행과 동일했다.
- `npx playwright test consistency hover aurora theme` 최초 30/43. 기존 중첩 iframe 시간 초과 6건, 렌더러 `illegal access` 4건, 색인 알림이 호버를 가린 1건, Graphite 폴더 표시 대기 2건. 개별 재검사 포함 **37/43**. 일관성 6/6, 호버 2/2, Aurora 본편 22/22, 표 4/4, 보조 화면 1/7, Graphite 2/2. 테스트용 소프트웨어 렌더링을 사용했다.
- 재검사 — 신뢰 설정 창을 유지해 일관성·호버·Aurora 3건을 확인했다. CR-029는 창 유지 시 검색 입력칸 대기에서 실패해 기본 창 종료 방식으로 다시 통과했다. Graphite는 플러그인 없이 하위 폴더가 생성되기 전 검사가 클릭을 건너뛰었다. 폴더 표시 대기 진단 2/2, 원본 검사도 CDP `slowMo: 120`으로 2/2. 기본 속도에서는 재현된다. `aurora-secondary.spec.ts`의 HTML 노트 중첩 iframe 6건은 미해결이다.
- 시각 검사 — [화면 12장](../qa/screens/WP-34/)에 보통 밀도, 다크·라이트, 오늘·노트, 간격 3종을 저장했다. 시안과 나란히 비교해 줄바꿈과 첫 줄 정렬을 확인했다. `qa/screens/`는 Git 무시 경로다.
- 미실행 — 요청 외 전체 회귀, 실사용 볼트, 배포. 커밋은 조정자가 맡는다.

## 2026-12-17 · WP-34 · 찾기 팔레트와 팝업 모션

- 한 일 — Ctrl+Space와 Ctrl+K는 같은 찾기 팔레트를 연다. 위쪽 중앙에서 98% → 100%로 140ms 동안 나타나고 닫을 때 99%로 100ms 동안 사라진다. 배경은 불투명도만 바뀐다. Esc·Enter 처리와 포커스 복귀는 모션을 기다리지 않는다. 다시 열면 이전 정리를 취소하고 종료 이벤트가 누락되면 150ms에 정리한다. 모션 감소 설정에서는 즉시 표시·해제한다.
- 변경 — `plugin/src/ui/motion.ts`, `plugin/styles/interaction.css`와 리본·패널·구조 레이아웃 선택자, `plugin/src/views/`의 팔레트·페이지 메뉴·노트 아이콘·인스펙터·월간·할일·평가 화면, `plugin/src/editor/`의 본문 찾기·줄/단 편집·리본·표 메뉴 및 대화상자, `plugin/src/import/dialog.ts`, `qa/motion.spec.ts`. 링크 자동완성과 업데이트 안내는 제외했다. API·저장 형식·설정·배포·CI 변경 없음.
- 검증 — `plugin/`에서 `npm run build`와 `MI_PRODUCT_BROWSER_TEST=1` 조건의 `npm test` 201/201 통과. Node에 DOM이 없어 리본의 종료 이벤트를 취소한 뒤 150ms 정리와 재열기를 실앱에서 시험했다. 격리 Obsidian 1.13.7의 소프트웨어 렌더링에서 모션 4건, 호버 2건, 일관성 6건 통과. 편집 중 Ctrl+Space 선택 복원, 본문 찾기, 인스펙터, 리본 삽입, 평가 기능 각 1건 통과. 외부 요청 시도 0건.
- 실행 조건 — `motion`이 워크트리 경로에도 들어가므로 Playwright에는 각 `.spec.ts` 파일명을 지정했다. 호버·일관성은 `MI_QA_KEEP_SETTINGS=1`에서 8/8. 설정 창 유지 시 팔레트 포커스 검사가 실패해 모션은 기본 설정 창 닫기로 실행했다. 마지막 3/4에서 즉시 재열기·Enter 동작 단언 후 기존 렌더러 `illegal access`로 실패했고 같은 조건의 단독 재검사로 통과했다. 브라우저 단위의 대형 Plan 셀 대기 시간 초과도 단독 및 전체 재검사에서 통과했다.
- 화면 — [다크](../qa/screens/WP-34/palette-dark.png)·[라이트](../qa/screens/WP-34/palette-light.png) 1440×900. [다크 비교](../qa/screens/WP-34/pair-dark.png)·[라이트 비교](../qa/screens/WP-34/pair-light.png)에서 시안과 같은 상단 중앙 정렬과 검색 입력·결과·키 안내를 확인했다. 기존 Obsidian 제목과 닫기 버튼은 유지했다.
- 미실행·남은 것 — 전체 실앱 회귀, 기본 GPU 및 물리 한글 IME는 미실행. 운영체제 소유 메뉴는 기존 동작을 유지한다. 커밋과 통합은 조정자가 맡는다.

## 2026-12-17 · WP-35 · 0.5.2 업데이트 알림

- 한 일 — Git 설치면 60초 뒤·12시간마다 `git fetch origin dist`로 새 버전을 확인해 상태 표시줄에 작게 표시하고, 클릭하면 `git pull --ff-only` 후 플러그인을 다시 불러온다. 설정 `버전` 행과 자동 확인 토글, 명령 `MI: 업데이트 확인`.
- 검증 — `npm test` 통과, 실제 Obsidian `update.spec.ts`·`git-dist.spec.ts`·`hover.spec.ts`·`consistency.spec.ts` 통과(dark 1건은 기존 renderer 'illegal access' 무작위 실패로 재실행 통과).
- 남은 일 — 0.5.1 이하 사용자는 이번 한 번은 update.cmd나 git pull로 받아야 한다.

## 2026-12-17 · WP-33 · 링크 추천 순서 변경 (Task 1)

- 한 일 — `[[` 후보를 노트 → 일지 → Task 순으로 정렬한다. 같은 종류에서는 최근순, 일치 품질, 이름순을 적용한다. 한 번 순회하며 최대 8개를 유지한다.
- 변경 — `plugin/src/editor/links.ts`, `plugin/test/editor-links.test.ts`, `plugin/manifest.json`·`plugin/package.json`(0.5.1), `docs/CURRENT.md`, `docs/WORKLOG.md`.
- 검증 — 수정 전 `npm test`에서 추가한 2개만 실패했다. 수정 후 `MI_PRODUCT_BROWSER_TEST=1`로 203개 전부 통과하고 `npx tsc --noEmit` 오류 0건. 합성 데이터로 빈 검색과 노트가 일치하지 않을 때의 일지 우선순위도 확인했다.
- 미실행·남은 일 — 실제 Obsidian 확인과 스크린샷, 배포는 Task 2에서 진행한다. 커밋은 담당자가 맡는다.

## 2026-12-17 · WP-32 · Git 설치와 업데이트

- 한 일 — 0.5.0 빌드에서 배포 파일 9개를 만들고 한영 설치 안내를 Git 중심으로 바꿨다. ZIP·PowerShell·수동 설치와 기존 그림은 접힌 안내에 유지했다. 플러그인은 레이아웃 준비 후 번들 테마만 비동기로 설치한다. 선택한 테마는 유지하고 교체 전 파일은 보관한다.
- 변경 — `tools/release/dist-tree.mjs`, `dist-tree.test.mjs`, `update.cmd`, `Update-Pilot.cmd`, `package.mjs`와 `plugin/src/main.ts`, `settings.ts`, `core/themes.ts`, `setup/themes.ts`, `plugin/test/themes.test.ts`, `qa/git-dist.spec.ts`, `README.md`, `README.en.md`, `docs/RELEASE-PROCESS.md`, 결정·현재 상태·작업 기록. Windows의 대소문자 충돌 때문에 기존 ZIP 실행기 원본을 분리했다. ZIP 안의 이름은 `Update.cmd` 그대로다. API·DB·환경 변수·CI 변경 없음.
- 검증 — 빌드 성공. 단위 199 통과·2 건너뜀, `MI_PRODUCT_BROWSER_TEST=1` 재실행 201/201. dist 생성 2/2, 설치 15/15, 기존 ZIP self-test 통과. 한영 README 상대 링크와 앵커 각각 23개 확인. 임시 워크트리의 .git 파일과 임시 저장소의 .git 디렉터리가 유지됐다. 버전 불일치 시 기존 출력도 유지됐다.
- Git — 임시 bare 저장소에서 빈 합성 볼트로 dist 브랜치를 복제하고 파일 9개를 대조했다. 합성 버전 0.5.0 → 0.5.1은 `pull --ff-only`, 0.5.1 → 0.5.2는 `update.cmd`로 확인했다. 설정 파일 유지, Git 미설치·로컬 변경 충돌 시 실패 안내와 종료 코드 1을 확인했다.
- 실앱 — 기본 기동은 레이아웃 대기 중 종료됐다. 시험에만 `--disable-gpu --in-process-gpu`를 추가한 격리 Obsidian 1.13.7에서 새 Aurora 복사, Graphite 교체·백업, 다시 켤 때 동일 버전 CSS 보존과 선택 유지 확인. 외부 요청 0건.
- 미실행·남은 것 — 회사망, 원격 dist 게시와 공개 릴리스, 전체 실앱 회귀 및 시각 검사는 미실행. 작업 저장소의 커밋과 push는 배포 담당자에게 인계한다.

## 2026-12-17 · WP-30 · 0.5.0 UI 정리와 로컬 배포 준비

- 한 일 — 승인된 UI 변경을 0.5.0으로 패키징했다. Aurora 검증 대상에 추가하고 이전 버전을 0.4.5로 지정했다. README 두 언어판이 공유하는 사진 5장을 격리된 Obsidian 1.13.7에서 DEMO-* 합성 볼트로 다시 찍었다. 기존 1440×900 크기와 파일명을 유지했다.
- 변경 — `plugin/manifest.json`, `plugin/package.json`, `plugin/package-lock.json`, `tools/release/package.mjs`, `tools/orchestra/pilot-check.mjs`, `tools/orchestra/update-check.mjs`, `qa/readme-screens.spec.ts`, `design/screens/`의 02·03·04·05·07, `docs/RELEASE-NOTES.md`, `docs/WORKLOG.md`, `docs/CURRENT.md`. API·DB·볼트 형식·환경 설정·CI 변경 없음.
- 검증 — 플러그인 빌드 성공, 단위 197 통과·2 건너뜀, 설치 15 통과. `node tools/release/github-assets.mjs`로 만든 자산 7개와 오프라인 ZIP의 SHA-256 일치. `node tools/build-release.mjs`로 만든 일반 ZIP은 `node tools/verify-release.mjs release/MI-Planner-0.5.0.zip` 통과. 두 orchestra 스크립트의 구문 검사 통과.
- 실앱 — 기본 임시 폴더 쓰기 거부와 GPU 프로세스 종료로 시험에만 저장소 내 임시 폴더와 `--disable-gpu --in-process-gpu`를 사용했다. `npx playwright test consistency hover` 8개 통과. `MI_README_SCREENSHOTS=1`로 `npx playwright test readme-screens` 2개 통과. 외부 요청 0건. 별도로 로컬 시안과 캡처 5장을 나란히 비교했다.
- 미실행·남은 것 — 전체 회귀와 9개 조합 시각 검사는 재실행하지 않았다. 기존 `aurora-secondary.spec.ts` 중첩 iframe 시간 초과 6건과 editor011/settings의 간헐적 렌더러 `illegal access`는 미해결이다. 커밋·푸시·공개 배포는 조정자에게 인계한다.

## 2026-12-17 · WP-31 · Windows 오프라인 설치 ZIP

- 한 일 — GitHub 릴리스용 기존 자산 7개와 checksums.txt에 별도 ZIP과 ZIP용 SHA-256 파일을 추가했다. 설치 소스는 명시한 경로 또는 URL, 압축을 푼 스크립트 폴더, GitHub 순으로 선택한다. 임시 ZIP 경로에서는 압축 해제를 안내한다. 온라인 설치는 시스템 프록시의 기본 자격 증명을 사용하고 다운로드 실패 시 브라우저로 ZIP을 받는 방법을 한영으로 표시한다.
- 변경 — install.cmd, install.ps1, tools/release/github-assets.mjs, tools/release/install-test.mjs, README.md, README.en.md, docs/WORKLOG.md, docs/CURRENT.md. 기존 설치 화면 이미지는 유지했다.
- 검증 — plugin에서 npm run build 성공, npm test 197 통과·실패 0·건너뜀 2. node tools/release/github-assets.mjs로 0.4.5 자산 생성, ZIP 9개 항목과 자산 7개 및 ZIP의 해시 일치. node --test tools/release/install-test.mjs 15/15 통과. Windows PowerShell 5.1에서 압축 해제 후 오프라인 설치, TEMP와 TMP가 다른 임시 ZIP 경로 차단, 루프백 403 시 한영 안내·종료 코드 1·볼트 무변경을 확인했다. 별도 루프백 온라인 설치도 성공했다. 두 README의 상대 링크와 앵커 각각 23개를 확인했다.
- 미실행·남은 것 — 단위 검사에서 제외된 Chromium 2건, 회사 PC의 인증 프록시, 탐색기에서 ZIP 내부 더블클릭과 SmartScreen, 실제 Obsidian 활성화, 공개 릴리스 업로드와 브라우저 다운로드는 미실행이다. 공개 릴리스에 ZIP을 올린 뒤 Assets 화면을 다시 캡처할 수 있다.

## 2026-12-17 · WP-29 · 초보자용 Windows 설치 안내

- 한 일 — 한영 README에 네 단계와 접힌 그림·문제 해결·다른 설치 방법을 정리했다. 설치 안내는 한국어와 영어를 한 줄씩 표시하고 볼트 이름을 경로 앞에 둔다. 다운로드 폴더에서 실행 시 기존 볼트 목록 선택 동작을 확인했다.
- 변경 — README.md, README.ko.md, install.cmd, install.ps1, tools/release/install-test.mjs, docs/assets/install/ PNG 7장, docs/WORKLOG.md, docs/CURRENT.md. node tools/release/github-assets.mjs로 release/github/0.4.5/를 다시 만들었다.
- 검증 — node --test tools/release/install-test.mjs 12/12, plugin에서 npm test 197 통과·실패 0·건너뜀 2. 배포용 PowerShell을 로컬에서 파이프로 실행해 잘못된 번호의 설치 차단과 정상 번호의 설치를 확인했다. SHA-256 7개 일치, README별 상대 경로 19개와 문서 내 링크 4개 정상.
- 화면 — Edge에서 공개 릴리스 Assets, conhost에서 가상 볼트 2개와 로컬 배포 파일로 실제 설치, Obsidian 1.13.7 격리 프로필에서 한영 설정을 캡처했다. Windows 사용자 조회 오류(uv_os_get_passwd ENOMEM)로 임시 런타임 복사본의 CLI 파이프 사용자 이름만 가상 값으로 대체하고 --in-process-gpu로 실행했다. 화면 7장 모두 직접 열어 개인 정보가 없음을 확인했다.
- 미실행·남은 것 — 브라우저 다운로드 경고와 SmartScreen 재현, 회사 PC 설치, 기본 단위 검사에서 제외된 Chromium 2건, 변경된 파일의 공개 배포와 공개 경로를 통한 설치. 공개 v0.4.5의 기존 설치 파일은 유지했다.

## 2026-12-17 · WP-26 · 0.4.3 성능·정리

- Codex 3갈래 병렬(perf gpt-6.3-astra high, clean gpt-6.3-astra medium, split gpt-6.2-sol high), 각 워크트리에서 작업 후 `wp/26-perf-cleanup`에 병합. 충돌 없음.
- 검증 — build, tsc 미사용 검사 0건, 단위 185/185, bench `{"bundleBytes":917360,"warmIndexMs":13.51,"coldIndexMs":27.28}`, verify-release 통과. editor011 실앱: 새 빌드 35/38, 0.4.2 기준 36/38. 실패는 양쪽 모두 `illegal access` 콘솔 검사뿐이다.

## 2026-12-17 · WP-25 F 병합 2차 · 0.4.2 로컬 ZIP

- 통합 — D 병합 커밋 `f1f2872`에 F `6a45a19`를 합친 작업 파일에서 `docs/CURRENT.md`, 이 기록, `qa/editor011.spec.ts`의 충돌을 해결했다. D 시험 전체와 F의 링크 추천 시험을 양쪽 원본과 대조했다. [계획](plans/WP-25.md) 7·8절과 O-33 단축키·O-34 아이콘을 유지했다. F의 `plugin/src/contract.ts`, `plugin/src/data/workspace.ts`, `plugin/src/editor/links.ts`, `plugin/test/editor-links.test.ts`, [UX](ux.md)를 반영했다. 편집 중과 중앙 탭 0개에서 Ctrl+K·Ctrl+Space·Ctrl+F의 분리, 전체 결과의 동명 노트별 아이콘과 경로를 확인했다.
- 판정 — CR-029는 `qa/auroraHarness.ts`가 이미 소스 manifest를 읽어 첫 통과했다. 같은 버전을 0.4.0으로 고정한 `qa/wp24-boardHelpers.ts`도 manifest와 대조하게 했다. WP-21의 서식 띠 0개는 리본을 펼친 시험 조건 때문이었다. `LineEditor.ts`는 리본을 접어야 서식 띠를 표시한다. 기존 접기 후 12개 검사와 S13 모두 통과했다.
- 추가 회귀 — `qa/wp21.spec.ts`에서 숨은 단 배치 버튼 클릭으로 180초 시간 초과가 두 번 발생했다. Ctrl+Alt+/ 도구로 바꾸고 단축키 안내 25개와 열 선택 키를 확인한다. 저장 도중 빈 JSON을 읽은 두 건은 너비 값까지 한 번에 재검사한다. 이후 단 추가와 취소 뒤에 우클릭 메뉴의 잘라내기 버튼이 다음 클릭을 막았다. 열린 메뉴가 1개 남는 실패를 재현하고 `plugin/src/editor/columnEditor.ts`에서 해당 메뉴를 닫아 조작·이력·삭제 검사를 통과했다. `qa/aurora.spec.ts`의 Step 실행 취소는 파일 변경 후에도 대화상자가 포커스를 점유할 수 있어 닫힘까지 확인한다. 원문 전체 비교를 유지했다.
- 성능 — WP-20의 1,000행×20열 편집 p95가 96ms, 재시도 88ms였다. 격리 비교에서 0.4.1은 51ms, 변경 전 후보는 113ms, 후보에서 찾기 강조 규칙만 제외하면 60ms였다. `plugin/styles/find.css`의 모든 하위 요소에 걸린 강조 규칙을 편집기에서 상속하도록 바꿨다. 별도 실험은 66ms, 수정 빌드의 재검사는 47ms로 기준 50ms를 충족했다. 측정 편차가 남는다. WP-21 1,000줄 입력 p95는 6.8ms였다. 최종 단위 시험에서 6천 문서 추천 계산 60회 p95 8.36ms·최대 14.91ms였다.
- 검증 — 충돌 표시 0개. `npm --prefix plugin run build`와 `MI_PRODUCT_BROWSER_TEST=1`로 `npm --prefix plugin test` 183/183 통과. 별도 lint 스크립트 없음. 격리 Obsidian 1.13.7 시험 앱에만 기존 GPU 우회 옵션을 적용했다. 실앱 7개 파일의 첫 실행 92건 통과, 자동 재시도 17건 추가 통과, 수정·개별 재검사로 11건 추가 통과. 기능 90/91, 화면 30/30이다. WP25-* 52/52는 전체에 포함된다.

| 실앱 시험 | 첫 통과 | 재검사 포함 |
| --- | ---: | ---: |
| note-tree | 27 | 28/28 |
| access011 | 6 | 10/11 |
| editor011 | 31 | 38/38 |
| aurora | 15 | 22/22 |
| wp20 | 6 | 7/7 |
| wp21 | 7 | 9/9 |
| wp24-boards | 0 | 6/6 |
| 합계 | 92 | 120/121 |

- 재시도 — [4D](review/WP-24-startup.md)의 `qa/access011.spec.ts:9`는 최초·재시도 모두 `illegal access` 3회로 실패했다. 예외 검사를 유지했다. 같은 문구가 나온 다른 시험은 재검사 통과했다. C7 폴더 조회 중 ENOENT도 재시도 통과했다. 최종 빌드에서 범위·단축키, 현재 찾기, 전체 바꾸기, 링크 추천 2건과 WP-21 선택 서식 6건을 다시 검사했다. 전체 바꾸기만 같은 예외로 재시도해 통과했다. 관측된 외부 요청 시도는 0건이다.
- 화면 — [WP-25](../qa/screens/WP-25/) 1440×900 다크·라이트 28장. 시안의 노트 화면과 대조해 추천 목록, 아이콘, 이미지 경계선, 팔레트와 찾기 결과를 확인했다. Aurora·Graphite 양쪽에서 강조 변경 전후 현재 일치와 다른 일치의 색 구분이 유지됐다. 오른쪽 위 찾기 막대가 리본·상세 일부를 덮는 기존 배치는 유지된다. 다른 WP의 재촬영분은 로컬 `qa/.tmp/f25-run/screens/`에 분리했다.
- 배포 — `plugin/manifest.json`, `plugin/package.json`, `tools/release/package.mjs`, `tools/orchestra/pilot-check.mjs`, `tools/orchestra/update-check.mjs`와 [설치 안내](../README.md#설치와-복귀)·[릴리스 노트](RELEASE-NOTES.md)를 갱신했다. `node tools/build-release.mjs` 2회 동일한 [ZIP](../release/MI-Planner-0.4.2.zip) SHA-256 `1c39c911c4059df0322082a7e9a9eda6d687d86d81757eeb38eab76f08ecc613`. `verify-release.mjs`로 0.4.1과 0.4.2를 검증했다. [0.4.1 → 0.4.2 → 0.4.1 파일 검사](review/update-0.4.2.json)에서 플러그인 3개 교체, 테마 2개 비교, 백업 1개, 합성 사용자 파일 2개 보존, 기존 파일 26개 복원을 확인했다. 외부 API·DB·저장 형식·환경 변수·배포 매니페스트·CI 변경 없음.
- 미실행·다음 — ZIP을 연속 기동하는 실앱 왕복, 물리 Windows 한글 IME·OS 키 선점, 실제 리프 0개, 다른 앱 붙여넣기와 회사 설치는 미실행이다. 파일별 수정 후 관련 시험만 다시 실행했다. 요청대로 Git 인덱스·커밋·태그·원격을 변경하지 않았다. 조정자의 병합 확정이 남았다.

## 2026-12-16 · WP-25 D 병합 1차 · 본문 찾기와 바꾸기

- 한 일 — `wp/25-editing-fixes`의 B·C·E와 `wp/25d-find-replace`만 통합했다. `plugin/src/host.ts`와 `plugin/src/editor/LineEditor.ts`에서 팔레트와 본문 찾기의 키 처리, 아이콘·전체 접기·이미지 명령과 활성 조건을 보존했다. `plugin/test/data-wp04-05.test.ts`와 `plugin/test/editor-markdown.test.ts`의 양쪽 시험을 합쳤다. O-33·O-34 번호 충돌은 없었다.
- 통합 회귀 — `qa/access011.spec.ts`에서 편집 중과 탭 0개에 Ctrl+K·Ctrl+Space·Ctrl+F를 연속 확인한다. HTML 원본에서 Ctrl+K로 팔레트가 열리지 않는 실패를 두 번 재현했다. `plugin/src/editor/findBar.ts`의 추가 Scope를 찾기 막대에만 적용하고 HTML 원본은 뷰의 공통 Scope를 사용하게 했다. Ctrl+K·Ctrl+Space와 수정한 HTML 본문 Ctrl+F를 다시 확인했다. 탭 0개 Ctrl+F는 [계획 6절](plans/WP-25.md)의 초기 제외 조건보다 [오너의 D 지시](../tools/orchestra/briefs/WP-25-impl-D-resume.md)를 우선해 전체 노트를 연다.
- 아이콘 — `qa/editor011.spec.ts`의 동명 노트에서 지정 아이콘 누락을 재현했다. 전체 검색 그룹에 노트 ID별 아이콘과 변경 구독·해제를 연결했다. 기본 파일과 청록색 현미경을 각각 검사했다. 시안과 나란히 본 1440×900 [Aurora 다크](../qa/screens/WP-25/find-groups-aurora-dark.png)·[라이트](../qa/screens/WP-25/find-groups-aurora-light.png), [Graphite 다크](../qa/screens/WP-25/find-groups-graphite-dark.png)·[라이트](../qa/screens/WP-25/find-groups-graphite-light.png)에서 아이콘·경로·건수를 구분했다. 우측 막대가 리본과 상세 일부를 덮는 기존 배치는 유지했다. 다른 재촬영본은 로컬 `qa/.tmp/d-merge-screens/`에 보관했다.
- 기존 실패 확인 — B의 `8b97252`에서 두 시험을 이미 수정했다. CR-029가 사용하는 `qa/auroraHarness.ts`는 `plugin/manifest.json`에서 버전을 읽고 비활성 시에는 null을 기대한다. 공통 조상·HEAD·D 모두 `LineEditor.ts`에서 리본을 펼치면 서식 띠를 숨긴다. D의 이전 WP-21 시험은 리본을 펼친 채 12개를 기대했다. 현재 `qa/wp21.spec.ts`는 먼저 리본을 접고 기존 12개 단언을 유지한다. 이번 `editor011` S13에서 리본 접힘과 12개 버튼을 확인했다.
- 검증 — 충돌 표시 0개, `npm --prefix plugin run build` 통과, `MI_PRODUCT_BROWSER_TEST=1`로 `npm --prefix plugin test` 177/177 통과. 격리 Obsidian 1.13.7에서 WP25-6과 나머지를 나눠 실행했다. 기본 기동에서 GPU 종료를 확인한 뒤 시험 앱에만 `--in-process-gpu --disable-gpu`를 적용했다. 외부 요청 시도 0건.
- 실앱 — 최초 WP25-6 7/9, 나머지 59/64. 수정 및 재시도 후 note-tree 28/28, editor011 34/34, access011 10/11로 합계 72/73이다. WP25-6은 이 중 9건으로, 최초 HTML·긴 문서의 `illegal access`는 재시도 통과했고 Scope 수정 후 재검사에서는 8건 첫 통과·긴 문서 1건 재시도 통과였다. 빈 탭 Ctrl+K, S13 이미지, Aurora 라이트 화면도 재시도 통과했다. [설정 창 종료 예외](review/WP-24-startup.md)는 `qa/access011.spec.ts:9` 한 시험에서 최초·재시도 모두 `illegal access` 3회로 실패했다. 예외 검사는 유지했다.
- 미실행·다음 — 1차 지시에 따라 별도 aurora(CR-029)·wp20·wp21·wp24-boards, F 병합, 버전 변경·ZIP·업데이트와 복귀, Git 스테이징·커밋은 미실행이다. API·저장 형식·환경 설정·배포·CI 변경은 없다. `docs/CURRENT.md`에 다음 병합 순서와 미검증 범위를 남겼다.

## 2026-12-16 · WP-25 C 병합 · 작업 파일 통합, 실앱 1건 실패

- 한 일 — 중단 전 해결한 파일을 HEAD와 MERGE_HEAD 양쪽에 대조했다. `plugin/src/views/palette.ts`의 찾기·포커스 복원과 노트 아이콘 표시·구독 해제를 함께 유지했다. `docs/`의 CURRENT·WORKLOG·decisions·ux를 통합하고 architecture·spec·plans/WP-25의 아이콘 참조를 O-34로 맞췄다. O-33은 단축키다. 병합에 따른 추가 API·DB·설정·배포·CI 변경은 없다.
- 검증 — docs·plugin/src 충돌 표시 0개, `npm --prefix plugin run build` 통과, `npm --prefix plugin test` 165 통과·2 건너뜀. 격리 Obsidian에서 재시험 포함 note-tree 28/28, editor011 22/22, access011 9/10. GPU 오류 확인 후 시험 프로세스에만 `--in-process-gpu --disable-gpu`를 사용했다. 설정 창 유지 시 가려진 찾기·알림 등 실패 20건 중 19건은 기본 창 동작으로 통과했다.
- 남은 실패 — `qa/access011.spec.ts:9` S12/S14는 원문 보존 확인 후 예외 목록에 `illegal access`가 남았다. 추적 실행에서 설정 창을 닫을 때 3건을 기록했다. 기존 하네스 방식으로 닫아도 재현돼 시험 변경은 되돌렸다. [MI 비활성 대조 기록](review/WP-24-startup.md)과 증상이 같으며 발생 주체는 미확인이다.
- 화면과 미실행 — 재검사 화면은 로컬 `qa/.tmp/merge-resume-screens/`에 보관하고 기존 화면을 복원했다. 시안과 수동 재비교, Git 스테이징·커밋은 미실행이다.

## 2026-12-16 · WP-25 D · 6절 본문 찾기와 바꾸기

- 한 일 — 노트의 모든 단과 포커스된 일지에서 Ctrl+F로 미저장 본문을 찾는다. Ctrl+Shift+F 또는 범위 버튼으로 전체 노트를 검색한다. 오너 지시로 [6절](plans/WP-25.md)의 탭 0개 제외 조건을 변경했다. 빈 작업 영역의 Ctrl+F는 전체 노트를 열고 기본 Markdown과 다른 입력은 기존 키를 유지한다. 대소문자, 한글 정규화, 순환 이동, 선택·스크롤 복귀, 동명 노트 경로와 더 보기를 지원한다.
- 저장 — 하나·모두 바꾸기는 일반 본문만 대상으로 한다. 전체 노트 일괄 치환은 노트별 경로·건수·보호 제외 수를 확인받는다. 열린 모델과 저장 원문을 다시 대조하고 Store로 보관·저장한다. 실패 시 중단하고 성공한 노트만 적용본을 대조해 개별 복원한다. 일지는 연결 행과 이슈를 보존한다. 링크·서식 경계의 ID와 빈 줄을 포함한 HTML 보호 누락은 추가 시험 2건이 실패한 뒤 수정했다.
- 바뀐 파일 — `plugin/src/core/markdown/{bodyFind.ts,inline.ts,excel/note-table-model.d.ts}`, `plugin/src/editor/{findBar,findDocuments,LineEditor,columnEditor,columnSession,selection,keys}.ts`, `plugin/src/{actions,host,views/htmlPage,views/palette}.ts`, `plugin/styles/find.css`, `plugin/test/{column21,data-wp04-05,editor-markdown,journal-actions}.test.ts`, `qa/{access011,editor011}.spec.ts`, 화면 12장과 이 기록·현재 상태. API·DB·볼트 형식·설정·배포·CI 변경 없음. 기존 키 판정은 유지하고 `isFindKey`만 추가했다.
- 검증 — 중단 전 막대 부재로 실패한 화면 시험 3건과 모델·저장 모듈 부재 기록을 확인했다. 최종 `npm --prefix plugin run build`와 `MI_PRODUCT_BROWSER_TEST=1` 환경의 `npm --prefix plugin test` 167건 통과, 건너뜀 0건. 6천 합성 노트 단위 시험에서 요청 전 본문 읽기 0회, 이전 검색 취소와 경로별 재읽기를 확인했다. 격리 Obsidian 1.13.7에서 `editor011.spec.ts access011.spec.ts -g WP25-6` 9건, 기존 A4·S2·S13 2건·WP-21 외부 동기화 총 5건 통과. 시험 앱에만 `--in-process-gpu --disable-gpu`를 적용했다. 통과한 실행에서 외부 요청 시도 0건.
- 기존 회귀 차이 — 원본 `aurora.spec.ts -g CR-029`는 `auroraHarness.ts:106`에서 `- "0.4.0", + "0.4.1"`로 중단됐다. `wp21.spec.ts:279`는 리본이 펼쳐진 상태에서 `.ftb:visible button`이 `Expected: 12`, `Received: 0`이었다. 임시 사본에서 버전 기대값만 0.4.1로 맞춘 CR-029와 리본을 접고 단·표 도구로 일반 표를 추가한 WP-21은 같은 단언으로 2건 통과했다. 원본 시험·공유 하네스는 유지했다.
- 화면 — [현재 찾기](../qa/screens/WP-25/find-local-aurora-dark.png) · [전체 결과](../qa/screens/WP-25/find-groups-graphite-light.png) · [치환 확인](../qa/screens/WP-25/find-confirm-aurora-light.png). `qa/screens/WP-25/find-*.png`에 Aurora·Graphite 다크·라이트 1440×900 각 3장. 기본·Aurora 시안과 나란히 비교해 입력 포커스, 강조 구분, 동명 경로 줄바꿈과 확인 버튼을 확인했다. 우측 상단 막대가 리본·상세 일부를 덮는다. Visual QA 3건 통과 후 Aurora 다크는 렌더러 검사에서 `illegal access`가 발생해 `MI_QA_KEEP_SETTINGS=1`로 해당 1건을 재검증해 통과했다. 기존 회귀 임시 사본에서도 설정 창 유지 시 `TimeoutError: locator.fill: Timeout 5000ms exceeded.`가 발생했고 닫을 때 간헐적으로 같은 렌더러 오류가 발생했다.
- 미실행·남은 일 — 물리 Windows 한글 IME 후보 확정, 기본 GPU 경로, 6천 노트 실앱 메모리·입력 지연 측정은 미실행이다. 조합 검사는 합성 이벤트로 했다. 통합 시 공통 키와 명령 등록, 원본 회귀 시험의 버전·리본 전제, [설정 창 오류](review/WP-24-startup.md)를 확인한다. 커밋·버전 변경·ZIP 배포는 하지 않았다.

## 2026-12-16 · WP-25 C · 4·5절 전체 접기와 노트별 아이콘

- 한 일 — 노트 헤더와 명령에서 전체 폴더·폴더 노트를 접고 펼친다. 제품·일지·보드, 선택과 편집기를 유지한다. 아이콘은 6개 그룹 48개 모양, 12색, 검색·미리보기·기본값을 지원한다. 트리·복수 탭·제목·상세·팔레트·기본 탐색기를 ID별로 갱신한다. O-34 선택 키만 추가했다. Markdown·첨부·외부 API·DB·설정·배포·CI 변경 없음.
- 바뀐 파일 — `plugin/src/` 아래 `contract.ts`, `core/noteTree.ts`, `data/workspace.ts`, `data/store.ts`, `data/explorerNotes.ts`, `host.ts`, `ui/icons.ts`, `util/dom.ts`, `views/`의 navigator·note·pageMenu·palette·inspector·explorer, `plugin/styles/`의 tokens·panel·explorer, `plugin/test/data-wp04-05.test.ts`, `plugin/test/product-browser.test.ts`, `qa/note-tree.spec.ts`, 화면 8장, README와 현재 상태·결정·아키텍처·UX·사양·이 기록.
- 실패 재현 — 기준판에서 대상 함수와 두 버튼 부재, 초기화 후 키 잔존, 동일 키 충돌 미거부를 확인했다. 일지 조작이 실패한 접기를 다시 저장하는 경우, 충돌 후 옛 아이콘 표시, 같은 경로의 ID 교체, 최초 파일 생성 경쟁, 보관 도중 삭제, 표·HTML에서 색만 바꿀 때의 모양 변경도 실패 시험으로 확인하고 수정했다.
- 검증 — `npm --prefix plugin run build` 통과. `npm --prefix plugin test` 161 통과·2 건너뜀, `MI_PRODUCT_BROWSER_TEST=1` 163 통과·0 실패. 별도 lint 스크립트 없음. 격리 Obsidian 1.13.7 최종 13/13(WP25-4 2건, WP25-5 기능 3건, Visual 4건, C6·C7·O-27·페이지 메뉴). 선행 트리·페이지 회귀 18건 통과. WP25-4가 쓰기 중 JSON을 읽어 `SyntaxError: Unexpected end of JSON input`이 발생해 저장 완료 뒤 검사하도록 수정했다. WP25-1 재검사에서 노트·일지 모두 행 분리 0회와 스크롤 3970 유지를 확인했다. 312개 노트 가상화, 플러그인 재시작 두 번, 실패 원복, 동명 노트 두 ID, 두 탭, 폴더 전환·이름 변경, 해제, 노트와 첨부 SHA-256 불변을 확인했다.
- 환경·호환 — 최초 기동 오류는 `Error: page.waitForFunction: Target page, context or browser has been closed`였다. 시험 프로세스에만 `--in-process-gpu --disable-gpu`를 적용했다. CR-029는 기존 하네스의 버전 단언(기대 0.4.0, 실제 0.4.1)에서 중단됐다. 기대 버전만 바꾼 임시 복사본에서 같은 검색 시험 통과. SHA-256을 확인한 0.4.0 ZIP의 플러그인으로 합성 MI 폴더 사본을 열어 개별 펼침을 저장하고 후보판에서 다시 열었다. 세 번의 앱 기동에서 접힘·아이콘 키·본문 보존을 확인했다. 외부 요청 시도 0건.
- Visual QA — 1440×900에서 Aurora 시안과 대조했다. 펼친 트리와 선택기, 접은 트리와 적용 탭에서 헤더 생성 버튼 3개와 제목·리본을 유지했다. 접기 버튼은 항상 표시한다. 다크·라이트 각각 Aurora 아이콘 최저 대비 6.78·5.46, Graphite 6.22·5.62, 그룹명 최저 6.02. [Aurora 다크](../qa/screens/WP-25/icons-dark.png) · [라이트](../qa/screens/WP-25/icons-light.png) · [접기 다크](../qa/screens/WP-25/collapsed-dark.png) · [라이트](../qa/screens/WP-25/collapsed-light.png) · [Graphite 다크](../qa/screens/WP-25/icons-graphite-dark.png) · [라이트](../qa/screens/WP-25/icons-graphite-light.png) · [접기 다크](../qa/screens/WP-25/collapsed-graphite-dark.png) · [라이트](../qa/screens/WP-25/collapsed-graphite-light.png).
- 미실행·남은 것 — 별도 OS 프로세스의 동시 최초 생성, 물리 IME, 다른 Obsidian 버전, 병렬 작업 통합과 전체 배포 왕복은 미실행이다. 탭 색은 호스트 DOM에 의존한다. 6절 전체 검색 그룹 헤더는 통합 시 연결한다. 버전 변경·ZIP 생성·커밋은 하지 않았다.

## 2026-12-16 · WP-25 F · `[[` 부분 일치와 최근 순

- 원인 — `626c247`의 `plugin/src/editor/LineEditor.ts:369–380`이 호출하는 `plugin/src/editor/links.ts:15–31`은 연속 부분 문자열만 찾고 접두사·가나다순 8개로 잘랐다. 구현 전 단위 4건과 격리 앱의 빈 검색어 순서 검사에서 실패를 확인했다.
- 한 일 — 색인 갱신 시 제목·별칭·경로 또는 이슈 번호를 정규화하고 중복 제목 수를 기록한다. 추천은 공백으로 나눈 모든 단어가 일치하는 후보 중 최근 열림과 파일 수정 시각의 최댓값으로 8개를 고른다. 빈 입력에도 같은 순서를 쓴다. 동률이면 제목 시작·단어 시작·중간 일치 순이다. 일지 미리보기와 날짜 이동을 연결했다. 검토에서 발견한 대소문자만 다른 제목의 오연결을 재현하고 경로로 구분했다. 조합 처리와 후보 선택 UI는 유지했다.
- 바뀐 파일 — `plugin/src/contract.ts`, `plugin/src/data/workspace.ts`, `plugin/src/editor/links.ts`, `plugin/test/editor-links.test.ts`, `qa/editor011.spec.ts`, `docs/plans/WP-25.md` 8절, `docs/ux.md`, `docs/CURRENT.md`, 이 기록과 아래 화면 2장. 외부 API·DB·저장 형식·설정·배포·CI 변경 없음.
- 검증 — `npm --prefix plugin run build` 통과. `MI_PRODUCT_BROWSER_TEST=1`로 `npm --prefix plugin test` 최종 166/167, 링크 6건 통과. 기존 Chromium Plan 시험에서 `locator.click: Timeout 30000ms exceeded.`가 발생해 `plugin`에서 `node --test --test-name-pattern="Chromium drives" dist/test/product-browser.test.cjs`로 해당 1건 재실행 통과. 앞선 실행의 9,549행 파서 제한 초과는 단독·최종 실행 모두 통과했다. 별도 lint 스크립트 없음.
- 성능 — 6천 합성 노트에서 빈 검색어·부분 일치·역순 단어·별칭 60회. 중복 제목 집계를 입력 시점에서 색인 갱신으로 옮겼다. 최종 `node --test --test-name-pattern=6000 dist/test/editor-links.test.cjs` 단독 p95 7.00ms·최대 10.96ms, 병렬 단위 실행 p95 7.21ms·최대 16.16ms로 16ms 목표를 일부 초과했다. 추천 계산만 측정했으며 DOM 렌더링은 제외했다.
- 실앱 — 격리 Obsidian 1.13.7에서 WP25-8 기능 2건과 S13 회귀 2건 통과. 별도 화면 검사 다크 통과, 라이트는 화면 단언 후 `Renderer error editor illegal access` 3회로 실패해 동일 조건 단독 재실행 통과. [기존 호스트 오류](review/WP-24-startup.md)와 같은 문구이며 원인은 미확정이다. 외부 요청 0건. 기본 기동 시 `Error: page.waitForFunction: Target page, context or browser has been closed`가 발생해 시험 프로세스에만 `--in-process-gpu --disable-gpu` 적용.
- 화면 — [다크](../qa/screens/WP-25/links-dark.png) · [라이트](../qa/screens/WP-25/links-light.png) 1440×900. 시안에서 링크를 Ctrl+클릭해 노트 이동을 확인했다. 시안에 추천 팝업은 없어 편집 화면과 나란히 놓고 입력 줄 가림·잘림 여부와 첫 후보 강조를 별도 확인했다.
- 미실행·남은 위험 — 실제 Windows 한글 IME와 6천 문서 실앱 입력부터 화면 표시까지의 지연은 미실행이다. 합성 조합 이벤트는 통과했다. 시작 전 열림 시각은 Obsidian이 제공하는 최근 목록 순서로 추정한다. 초성 검색은 범위 밖이다. 버전·ZIP·커밋은 변경하지 않았다.

## 2026-12-16 · WP-25 E · 이미지 잘라내기·복사·붙여넣기와 이동

- 한 일 — 노트·일지의 선택 이미지를 Ctrl+X/C로 위키 임베드와 가능한 PNG로 기록한다. PNG가 거부되면 텍스트로 재시도하고 기록 성공 후에만 2절 삭제를 실행한다. Ctrl+V는 같은 첨부와 폭을 재사용한다. 같은 편집기 안에서 끌 때 줄 경계에 선을 표시하고 Esc로 취소한다. 잘라내기·붙여넣기·이동은 직전 입력과 이력을 분리한다.
- 바뀐 파일 — `plugin/src/editor/LineEditor.ts`, `plugin/src/editor/images.ts`, `plugin/styles/editor-extra.css`, `plugin/test/editor-markdown.test.ts`, `qa/editor011.spec.ts`, `docs/plans/WP-25.md` 7절, `docs/ux.md`, `docs/CURRENT.md`, 이 기록과 아래 화면 2장. API·DB·저장 형식·설정·배포·CI 변경 없음. 커밋과 통합은 조정자가 맡는다.
- 실패 재현 — 기준판 Ctrl+X 이후 이미지 1개 잔존, 끌기 표시선 없음. 단위 시험은 `No matching export in "src/editor/images.ts" for import "moveImageRow"`로 시작했다. 구현 중 Esc 후 표시선 잔존과 일지의 할일 앞에 붙여넣을 때 체크박스 소실을 재현해 수정했다.
- 검증 — `npm --prefix plugin run build` 통과. `npm --prefix plugin test` 159 통과·2 건너뜀, `MI_PRODUCT_BROWSER_TEST=1`로 161 통과. 별도 lint 스크립트 없음. 격리 Obsidian 1.13.7 `editor011.spec.ts` WP25-2 회귀 7/7, WP25-7 최종 8/8. 노트·일지의 Ctrl+Z와 Ctrl+Shift+Z, 노트→일지 붙여넣기, 첨부 목록·SHA-256 불변, 실제 클립보드의 위키 텍스트·PNG, PNG 거부, 양쪽 쓰기 거부, 텍스트 범위와 합성 IME를 확인했다. 외부 요청 0건.
- 시험 환경 — 기본 기동은 `Error: page.waitForFunction: Target page, context or browser has been closed`, `GPU process isn't usable. Goodbye.`로 종료됐다. 시험 프로세스에만 `--in-process-gpu --disable-gpu`를 적용했다. 설정 창 유지 시 첫 합산 14/15. Obsidian이 시험용 writeText를 다시 바꿔 쓰기 거부 조건이 풀렸다. 격리 시험에서만 거부 조건을 고정해 단독 2/2를 확인했다. 설정 창을 닫은 시험에서는 실패 안내도 확인했다.
- 화면 — [다크](../qa/screens/WP-25/image-move-dark.png) · [라이트](../qa/screens/WP-25/image-move-light.png). 1440×900 화면을 시안과 나란히 비교해 줄 경계 표시선, 선택 테두리와 크기 조절 손잡이를 확인했다.
- 미실행·남은 위험 — 물리 Windows 한글 IME와 다른 앱에서 PNG 붙여넣기는 미실행. 드래그는 같은 편집기 안에서만 지원하며 다단의 단 사이와 다른 노트로 끌기는 지원하지 않는다. 버전·ZIP은 그대로다.

## 2026-12-16 · WP-25 B · 편집 중과 빈 작업 영역에서 찾기

- 한 일 — 노트·일지·다단·제목·HTML 원본·표에서 Ctrl+K와 Ctrl+Space가 같은 팔레트를 연다. Esc는 선택 방향·스크롤·표 범위를 복원하고 셀 입력은 기존 blur 확정을 거친다. 결과를 실행하면 이전 위치로 돌아가지 않는다. 빈 화면의 Obsidian 링크 명령 선점을 확인해 빈 화면에만 우선 Scope를 두었다. 탭을 만들지 않고 취소할 수 있고 선택한 노트만 열린다. [O-33](decisions.md)에 승인 내용을 기록했다.
- 바뀐 파일 — `plugin/src/host.ts`, `plugin/src/views/palette.ts`, `plugin/src/editor/`의 `keys.ts`, `LineEditor.ts`, `columnEditor.ts`, `columnTools.ts`, `excelEditor.ts`, `excel/bridge.d.ts`, `excel/note-excel.js`, `excel/note-table.js`. 단위 시험은 `plugin/test/editor-keys.test.ts`, 실앱 시험은 `qa/access011.spec.ts`, `qa/auroraHarness.ts`, `qa/wp20.spec.ts`, `qa/wp21.spec.ts`. README·UX·결정·현재 상태와 이 기록을 갱신했다. API·저장 형식·DB·설정·배포·CI·버전 변경 없음.
- 실패 재현 — 기준 커밋 `af78210`에서 Ctrl+K는 본문에서 팔레트 0개, Ctrl+Space는 굵게 제거 또는 Excel 열 전체 선택이었다. 빈 셸에서 명령 ID 호출은 성공하고 두 키는 실패했다. 독립 검토 후 Markdown 표 범위 축소와 BODY에서 Esc 직후 Ctrl+K 재호출 누락도 재현하고 수정했다.
- 검증 — `npm --prefix plugin run build` 통과. `npm --prefix plugin test` 157 통과·2 건너뜀, `MI_PRODUCT_BROWSER_TEST=1`로 159 통과. 합성 볼트 Obsidian 1.13.7에서 WP25-3·3B, 기존 access011, Aurora 표, WP-20·21 표, WP-24 월간 총 22건 중 16건 첫 통과·6건 재시도 통과. 외부 요청 0건. 시험 프로세스에서만 `--in-process-gpu --disable-gpu`를 사용했다. [다크](../qa/screens/WP-25/palette-dark.png)·[라이트](../qa/screens/WP-25/palette-light.png) 1440×900을 시안과 별도 비교해 입력·결과·키 안내 표시를 확인했다.
- 회귀 시험 조정 — 0.4.1 ZIP에서도 이전 시험의 차트 대화상자·서식 띠·표 추가 대기가 실패했다. 현재 리본·우클릭·행 추가 단축키·차트 버튼 Enter로 진입하고 기존 결과 검사는 유지했다. Aurora의 버전 검사는 소스 manifest와 대조한다. 재시도 원인은 설정 창 종료 시 [호스트 오류](review/WP-24-startup.md) `illegal access`와 노트가 준비되기 전 접근이었다. WP-20은 메타데이터 색인 준비를 기다리도록 보완하고 전체 7건을 재실행했다. 6건 첫 통과·다크 화면 1건 재시도 통과, 1000행×20열 셀 편집 p95 40ms(기준 50ms 이하).
- 미실행·남은 일 — 물리 Windows 한글 IME와 OS 키 선점, 실제 리프 0개는 미실행이다. 호스트가 마지막 `empty` 리프 하나를 유지해 빈 목록은 단위 시험으로 확인했다. 원본 저장소의 `.git/index.lock` 생성 권한이 없어 별도 로컬 복사본에서 커밋을 준비했다. 0.4.1 ZIP은 그대로다.

## 2026-12-16 · WP-25 1·2절 · 0.4.1 로컬 배포

- 한 일 — 노트·일지 자동 저장 때 좌측 탐색기가 깜빡이던 문제 수정과 이미지 임베드 삭제·실행 취소를 0.4.1로 패키징했다. [ZIP](../release/MI-Planner-0.4.1.zip) · [SHA-256](../release/MI-Planner-0.4.1.zip.sha256)
- 바뀐 파일 — 아래 WP-25 구현·QA에 플러그인 버전 2곳, `tools/release/package.mjs`, `tools/orchestra`의 업데이트 검증 도구 2개, 릴리스 노트·현재 상태·설치 안내를 포함했다. ZIP은 0.4.0의 Aurora 기본 테마와 소개 화면을 사용한다. API·DB·볼트 형식·환경 변수·CI 변경 필요 여부를 확인했다. 로컬 패키징 구성을 갱신했다.
- 검증 — `npm --prefix plugin run build` 통과. `npm --prefix plugin test` 기본 155 통과·2 건너뜀, `MI_PRODUCT_BROWSER_TEST=1`로 157 통과·0 실패. `build-release.mjs` 재실행 시 동일 ZIP·체크섬을 확인했고 `verify-release.mjs`로 0.4.1과 0.4.0을 검증했다. [업데이트·복귀 파일 검사](review/update-0.4.1.json)는 플러그인 3개 교체, Aurora 테마 2개 비교, 합성 사용자 파일 2개 보존, 이전 파일 26개 복원을 확인했다.
- 기존 QA 근거 — WP25-1, WP25-2와 노트 트리·편집기 회귀 결과는 아래 구현 기록을 참고한다. [다크](../qa/screens/WP-25/image-dark.png) · [라이트](../qa/screens/WP-25/image-light.png)
- 미실행·남은 일 — 0.4.0 → 0.4.1 → 0.4.0의 실앱 확인은 미실행이다. `pilot-check.mjs` 첫 시도에서 루프백 CDP의 HTTP 응답이 없었고, 재시도에서도 시작 버전 0.4.0이 `GPU process isn't usable` 오류를 내며 작업 영역 준비 단계에서 멈췄다. [실앱 시도 기록](../qa/screens/pilot/d73f42391a/upgrade/install.json) · `.git/index.lock` 생성이 권한 제한으로 거부되어 커밋과 태그가 남았다. 다음 작업은 WP-25 3절 이후다.

## 2026-12-16 · WP-25 A · 본문 저장 시 탐색 유지와 이미지 한 건 삭제

- 한 일 — 400ms 자동 저장을 유지했다. 저장 경로를 프레임별로 모아 표시값이 같은 노트와 기존 일지는 탐색 트리를 건드리지 않는다. 구조 변경은 ID·경로·날짜로 행을 대조하고 선택·접힘·포커스와 첫 가시 행의 위치를 유지한다. 이미지 선택 후 Backspace·Delete·우클릭·명령으로 본문 임베드 한 건만 지운다. 앞선 입력과 삭제를 따로 저장하고 다른 단으로 이동하거나 대상이 바뀌면 선택을 무효화한다. 첨부 파일은 유지한다.
- 바뀐 파일 — `plugin/src/host.ts`, `plugin/src/views/navigator.ts`, `plugin/src/core/noteTree.ts`, `plugin/src/editor/LineEditor.ts`, `plugin/src/editor/images.ts`, `plugin/styles/editor-extra.css`, `plugin/test/editor-markdown.test.ts`, `qa/note-tree.spec.ts`, `qa/editor011.spec.ts`, 이 기록과 아래 화면 2장. API·저장 형식·DB·설정·배포·CI 변경 없음. 계획서와 3절 이후 기능은 변경하지 않았다.
- 실패 재현 — 기준판에서 노트·일지 첫 저장 후 각각 기존 탐색 DOM 분리 1회, 행 참조 불일치. 이미지 키 삭제 후 1개가 남고 일지 메뉴가 없었다. 단위 시험은 `No matching export in "src/editor/images.ts" for import "removeImageRow"`로 시작했다. 검토에서 다른 단으로 이동해도 남는 선택과 잘리는 선택 테두리도 각각 실패 확인 후 수정했다.
- 검증 — `npm --prefix plugin run build` 통과. `npm --prefix plugin test` 155 통과·0 실패·2 건너뜀, `MI_PRODUCT_BROWSER_TEST=1`로 157 통과·0 실패. 별도 lint 스크립트 없음. 격리 Obsidian 1.13.7에서 `note-tree.spec.ts` 19/19, `editor011.spec.ts` 전체 13/14(기존 7/7). WP25-1 단독 1/1. 317개 노트 환경에서 노트와 일지 모두 DOM 분리 0회, 같은 행·스크롤 3970 유지. 같은 프레임의 생성·배지·이슈 완료·본문 변경과 이름 변경·삭제·드롭·늦은 Step 집계를 확인했다. WP25-2 단독은 설정 창 유지 시 두 차례 모두 7/7. 단일·다단·일지에서 직전 입력, 취소·다시 실행, 재열기, 첨부 목록·SHA-256 불변 확인. 외부 요청 시도 0건.
- 시험 환경과 차이 — 기본 기동은 `Error: page.waitForFunction: Target page, context or browser has been closed` 및 `FATAL:content\browser\gpu\gpu_data_manager_impl_private.cc:416] GPU process isn't usable. Goodbye.`로 중단됐다. 시험 프로세스에만 `--in-process-gpu --disable-gpu`를 적용했다. 설정 창을 유지한 초기 회귀에서는 알림·모달을 찾지 못해 기존 회귀는 창을 닫고 검사했다. S13은 0.4.0 ZIP에서도 펼친 리본 상태로 서식 띠를 기다려 실패했다. 기존 Aurora 동작대로 리본을 접은 뒤 같은 단언을 실행했다.
- 화면 — [다크](../qa/screens/WP-25/image-dark.png) · [라이트](../qa/screens/WP-25/image-light.png). 1440×900으로 시안과 나란히 비교했다. 이미지 테두리가 프레임 안쪽에 표시되고 크기 손잡이와 왼쪽 선택 행이 보인다.
- 미실행·남은 위험 — 기본 GPU 경로와 물리 한글 IME는 미실행. 설정 창을 닫을 때 발생 이력이 있는 [`illegal access`](review/WP-24-startup.md)가 전체 실행 중 단일 Backspace에서, 같은 조건의 WP25-2 재실행에서는 누락 이미지와 다크 화면에서 발생했다(5 통과·2 실패). 각각 기능 단언 후 렌더러 오류 0건 검사에서 실패했다. `MI_QA_KEEP_SETTINGS=1` 검증과 구분한다. 원인은 미확정이며 오류 검사를 그대로 유지했다.

## 2026-12-16 · WP-24 · 복수 Structure와 저장 안전성

Orca 작업 8건을 기존 실행에서 통합했다. CR-027~029 승인과 화면·저장·성능·복귀 검사는 [WP-24 검토](review/WP-24.md)와 [0.4.0 결과](review/0.4.0.md)에 기록한다.

## 2026-12-15 · 0.3.0 배포 후 검증

두 ZIP과 로컬 태그를 재확인했다. qa/aurora.spec.ts에서 입력한 문서 전체와 생성된 파일을 취소·재실행 후 대조했다. 격리 Obsidian 1.13.7에서 [추가 11건](review/qa-history-0.3.0.json) 모두 통과, 변경 명령 38개를 확인했다. [최종 보고서](review/0.3.0.md)에 반영했다. 배포물·제품 소스와 기존 태그 변경 없음. 성능 재측정과 물리 키보드 시험은 이번에 실행하지 않았다. CR-025·026은 대기 상태다.

## 2026-12-15 · WP-19 · 0.3.0 MI Aurora

O-20·O-29. MI_Planner f04aa8c web/css/theme.css 3–56행과 design/aurora/mi-aurora-mockup.html을 기준으로 앱과 테마, 리본, 상세 패널, 달력 편집, 구조 렌더링, 설치·복귀를 갱신했다. [인수표](review/0.3.0.md) · [클릭 수](review/0.3.0-parity.md) · [화면 대조](review/0.3.0-visual.md). 기존 데이터 형식과 원격 저장소는 그대로 둔다.

## 2026-12-15 · WP-05 · 0.2.1 폴더 노트와 페이지 트리

O-27·O-28. MI 탐색과 기본 탐색기에서 노트의 본문·하위, 순서와 이동을 공유한다. core/noteTree.ts, data/folderNotes.ts, store.ts와 workspace.ts, explorer.ts 및 페이지 메뉴·편집기, host.ts, 설정, 설명서·배포 검사를 갱신했다. MI_Planner f04aa8c web/js/tree.js 8–330, pagedialog.js 16–261, note-menu.js 8–71, note.js 73–801 중 페이지·트리 관련 구간을 대조했다. 행별 근거와 추가 참조는 [대조표](m2/page-tree-parity.md)에 기록했다. 합성 앱·단위·복귀 결과와 미실행 범위는 [0.2.1](review/0.2.1.md)에 기록했다. 단위 130건 및 배포 후보의 트리·메뉴 실앱 25건 통과. 격리 시험 실행기의 제한 포트 재배정 후 저장·왕복 3건 통과. 실볼트·물리 IME 미실행. 메모리 여유와 이전 빌드의 간헐적 렌더러 오류를 추적한다.

## 2026-12-15 · WP-20 WP-21 WP-22 WP-23 · 0.2.0-beta

MI/평가/평가-<id>.md 메모와 평가 저장 연동을 포함한 베타를 통합했다. 이전 실행기에서 베타 판독이 실패해 Update-Pilot.ps1에서 Pilot.Common.ps1도 .NET SHA256으로 확인하고 백업·교체했다. 0.1.2 → 베타 → 복귀 실앱 확인. 중간 측정과 배포본, 초과 표본과 재측정은 [최종 보고](review/FINAL-0.2.0-beta.md)에 분리했다. CR-022·023·024 대기. 원격 전송 없음.

## 2026-12-15 · WP-23 · WP-20 WP-21 WP-22 통합
평가 현황판, 오늘 연동과 선택 이관. MI_Planner f04aa8c web/js/eval-board.js 1–1089, today.js 28–84, 모델·편집기·테스트·SQL의 전체 원본 줄 범위는 docs/review/WP-23.md 이식 근거와 docs/m2/WP-23-parity.md 참조. 합성 7개 테이블, 실앱, 성능 통과. CR-023 판정 대기. 물리 Office 미실행.

## 2026-12-15 · WP-22
HTML 격리, 페이지 상태·초안, 선택 이관. MI_Planner f04aa8c web/js/htmlpage.js 1–111 및 app/html_page.py 1–끝. 실앱 양 테마·외부 차단·충돌 시험 통과, CR-022 대기. docs/review/stage-WP-22.md 참조.

## 2026-12-15 · WP-21
단 편집, 너비, 줄 이동, 묶음 저장과 원문 전환. MI_Planner f04aa8c web/js/note-column-layout.js 1–202, note-columns.js 13–664, note-table.js 21–36, web/test/run_note_columns.mjs 1–106. 실앱 9건 및 S13 재검증, 물리 IME 미실행. docs/review/stage-WP-21.md 참조.

## 2026-12-15 · WP-20
표와 차트 모델·줄 편집기·실앱 시험. 원본 MI_Planner f04aa8c web/js/note-table.js, note-table-model.js, note-table-range.js, note-excel.js, excel-table-block.js, excel-chart-block.js, excel-chart-data.js, paste-excel.js 등 이식 줄 범위는 docs/m2/WP-20-parity.md 44행과 각 모듈 머리말에 기록했다. 실앱 6건, 물리 장비 미실행. docs/review/stage-WP-20.md 참조.

## 2026-12-15 · WP-19 후속 0.1.2
최상위 비노트 보관 누락, 동명 폴더 본문 유실, files 폴더 오인식을 수정했다. 설정 안내, O-26, 가상 표 최적화, 이관 시험 및 설치·복귀 결과는 docs/review/stage-0.1.2.md 참조.

## 2026-12-15 · 1단계
설계 변경 보존, .tmp-*/ 제외, 상태 이력 분리. 경로·제외 검사 완료. 코드 검증은 2단계에서 수행한다.

## 2026-12-15 · 0.1.1 통합 검증
- 기반 WP-00 WP-01 WP-02 WP-03 WP-04 WP-05 · 배포한 0.1.0 위에서 O-24·O-25 적용, 자동 설명서·스키마와 사용자 수정 보존.
- 편집·일지 WP-06 WP-07 WP-08 WP-09 WP-10 WP-11 · 반복 저장 문구, 완료 체크, 담당 Step과 일지·할일 키 수정.
- 구조·제품 WP-12 WP-13 WP-14 WP-15 WP-16 · 이동·상세·분류, 코드 폭·순서·가상 스크롤·가져오기 검증.
- 통합 WP-17 WP-18 WP-19 · 검색·표시·실행기 분리, 실제 앱 18조합 234쌍과 성능 30회. 판정은 docs/review/0.1.1.md에 기록.
- 기존 0.1.0 ZIP 유지. 회사 배포·실데이터 연결·원격 push 없음.

## 2026-12-15 · WP-00 (Codex) · 0.1.1 재검증

- 한 일 — 기존 WP-00 구현을 현재 0.1.1 작업 트리에서 재검증했다. 원래 WP-00의 `minAppVersion` 0.9.7 근거는 `Plugin.addCommand`, `Plugin.manifest`, `Vault.getName`, `Notice`의 타입 선언이다. 현재 매니페스트의 1.7.2는 후속 작업의 값이다.
- 바뀐 파일 — `docs/WORKLOG.md`, `docs/CURRENT.md`. 코드, API 명세, DB, 설정, 배포·CI 변경은 없었다.
- 실행한 명령과 결과 — `plugin/`에서 `npm run build` 종료 0. `npm test` 두 번 모두 91개 중 통과 88, 실패 1, 건너뜀 2. 실패는 후속 WP-02의 9,549행 파싱 150ms 제한이다. `node --test dist/test/sample.test.cjs`는 WP-00 테스트 4개 모두 통과했다.
- 실제 앱 QA — `npx --no-install playwright test qa/smoke.spec.ts qa/perf-plan.spec.ts`는 두 시도 모두 통과 0, 실패 2. 첫 시도에서 양쪽 모두 `Error: page.waitForFunction: Target page, context or browser has been closed`를 반환했다. 별도 격리 기동에서 CDP가 열린 직후 아래 오류로 프로세스가 종료됐다. GPU 비활성화 옵션을 시험했으나 두 QA 모두 CDP 연결 또는 레이아웃 대기에서 실패해 해당 옵션을 제거했다. 종료 전 집계는 시험별 프록시 0건, 렌더러 0건이다.

  ```text
  FATAL:content\browser\gpu\gpu_data_manager_impl_private.cc:416] GPU process isn't usable. Goodbye.
  ```

- 미실행 — 실제 앱의 상태 명령·Notice와 전체 시험 구간의 외부 요청 0건 확인, `qa/screens/WP-00/smoke.png` 재촬영, O-22 재실측(각 0/30회). 기존 실측에 따른 TSV 판정은 `docs/decisions.md`에 기록돼 있다.
- 남은 것 — 정상 기동하는 Windows 세션에서 두 앱 QA와 150ms 단위 테스트를 확인한다. 시안과 정식 샘플의 이슈는 21개이며 격리 smoke만 `T-0516`을 추가해 22개다. 두 수량 요구의 우선 기준을 확인해야 한다.

## 2026-12-15 · 0.1.0 로컬 파일럿
- WP-00 WP-01 WP-02 WP-03 WP-04 WP-05 · 로컬 실행, 테마, 모델, 문법, 색인, 저장
- WP-06 WP-07 WP-08 WP-09 WP-10 WP-11 · 편집기, 이슈 동기화와 일지
- WP-12 WP-13 WP-14 WP-15 WP-16 · 구조·상세와 제품 데이터
- WP-17 WP-18 WP-19 · 찾기, 설치, 통합 검증과 사용자 문서
- Orca run_ba500705f18e. 설계 Astra, 구현 Sol, 통합 후 배포, Opus 검토 ctx_7dc841684d2c. 격리 합성본 사용과 이번 작업 종료는 Opus 승인. M1 정식 인수는 보류.
- [검증 결과 및 미실행](review/release-0.1.0.md). 병렬 작업은 파일을 분리해 동일 후보 브랜치에서 통합했다. WP별 완전 인수와 단계 승인은 기록하지 않았다.
- MI_Planner의 web/js/mdblocks.js 16–153, lineeditor-core.js 4–181, lineeditor.js 136–224 및 374–510과 [추가 원본·줄 범위](review/editor.md)를 참고했다. 엑셀 규칙은 app/plan_import.py 14–40, 49–87, 112–187 참고.

## 2026-12-15 · WP-00 (Codex) · 시도 3

- 한 일 — 시도 3에서 `node --test`의 리포터를 TAP으로 지정했다. 기존 4개 테스트가 검사하는 항목은 이슈 frontmatter와 부모 링크, Plan의 Step ID와 순서, 일지 서식과 연결, 노트·첨부와 플러그인 활성화 설정이다.
- 바뀐 파일 — `plugin/esbuild.config.mjs`, `docs/WORKLOG.md`, `docs/CURRENT.md`. API·DB·환경 변수·배포·CI 및 플러그인 문서의 변경 필요성을 확인했다. 수정 범위는 테스트 출력과 작업 기록이다.
- 실행한 명령과 결과 — `plugin/`에서 `npm install --offline --no-audit --no-fund`와 `npm run build` 종료 0. `npm test`는 TAP으로 `# tests 4`, `# pass 4`, `# fail 0`을 출력했다. `npx playwright test qa/smoke.spec.ts qa/perf-plan.spec.ts`는 통과 0·실패 2. 두 시험 모두 Obsidian 1.13.7 초기화 중 CDP 연결 전에 아래 오류로 끝났다.

  ```text
  Error: Obsidian startup failed: Uncaught Exception SystemError [ERR_SYSTEM_ERROR]: A system error occurred: uv_os_get_passwd returned ENOMEM (not enough memory)
      at Object.userInfo (node:os:306:11)
  ```

- 검문 — `bash tools/orchestra/gate.sh WP-00`가 테스트 4개 통과와 합성 이슈 21개를 확인했다. 종료 1. 실패 항목은 O-22 결과와 스크린샷 2건이다.
- 미실행 — 플러그인 로드·상태 Notice·외부 요청 수 확인, `qa/screens/WP-00/smoke.png` 촬영, O-22 실측(1,000행 0/30회, 9,549행 0/30회).
- 남은 것 — 별도 Node 프로세스의 `os.userInfo()`에서도 동일 오류가 재현됐다. Windows 사용자 프로필 조회가 가능한 세션에서 두 QA를 재실행해야 한다. 저장 형식은 실측 후 결정한다. 시안의 초기 이슈 21개와 원래 요구 수량 22개의 차이는 그대로 남아 있다.

## 2026-12-15 · WP-00 (Codex) · 초기 구현

- 한 일 — `plugin/`과 상태 명령, 빌드·감시·단위 테스트, 합성 볼트 생성기, 루프백 CDP 격리 실행기, smoke·성능 시험을 구현했다. `minAppVersion`은 0.9.7로 정했다. 설치한 Obsidian 타입 선언에서 `Plugin.addCommand`, `Plugin.manifest`, `Vault.getName`, `Notice`가 모두 `@since 0.9.7`이다. 실제 앱의 이 최저 버전에서 실행한 결과는 없다.
- 바뀐 파일 — `plugin/`, `sample-vault/`, `tools/{gen-sample,gen-perf,launch-obsidian,sample-data,vault-fixture}.mjs`, `tools/fixtures/w03-edge-compare.png`, `qa/{obsidian.ts,smoke.spec.ts,perf-plan.spec.ts,package.json}`, `.gitignore`, `docs/{CURRENT,WORKLOG}.md`. 외부 API·DB·배포·CI 변경은 없다.
- 검증 — `Test-Path -PathType Container plugin`이 True. `plugin/`에서 `npm run build` 종료 0, `npm test` 통과 4·실패 0. 런타임 의존성 0개. `node tools/gen-sample.mjs` 실행 후 파일을 세어 이슈 21·일지 5·노트 4·제품 3·Plan 4를 확인했다. `node tools/gen-perf.mjs` 실행 후 노트 5,000·이슈 1,000개, Plan 데이터 행 1,000·9,549개를 확인했다.
- 실제 앱 — `plugin/`에서 `npx playwright test qa/smoke.spec.ts qa/perf-plan.spec.ts`를 두 번 실행했다. 두 실행 모두 통과 0·실패 2. 설치된 Obsidian이 프로필을 초기화하다가 CDP 연결 전에 오류를 냈다. 마지막 실행의 오류 원문은 다음과 같다.

  ```text
  Error: Obsidian startup failed: Uncaught Exception SystemError [ERR_SYSTEM_ERROR]: A system error occurred: uv_os_get_passwd returned ENOMEM (not enough memory)
  ```

- 미실행 — 앱 내부 플러그인 로드와 Notice 확인, 외부 요청 수 확인, 스크린샷 촬영, O-22 실측(각 0/30회). 같은 환경의 독립 Node 프로세스에서도 `os.userInfo()`가 같은 ENOMEM을 반환했다.
- 남은 것 — 사용자 프로필을 읽을 수 있는 Windows 세션에서 두 QA를 다시 실행해 `qa/screens/WP-00/smoke.png`와 O-22 결과를 남긴다. 실측 전까지 저장 형식 판정은 보류한다. 샘플은 시안에 있는 이슈 21개를 보존했다. 22번째 이슈는 원본 기준 확정이 필요하다.

## 2026-12-15 · WP-00 (Codex) · 샘플 기준 확인
- 한 일: 샘플 이슈 개수와 시안 일치 조건이 충돌해 저장소 규칙에 따라 구현 전 중단했다.
- 바뀐 파일: `docs/CURRENT.md`, `docs/WORKLOG.md`.
- 실행한 명령과 결과: PowerShell `Select-String`으로 초기 이슈 선언을 세어 21개를 확인했다(WP-00 요구 22개). `rg`로 이후 이슈 생성 경로가 사용자 조작임을 확인했다.
- 미실행: 빌드, 단위 테스트, 실제 Obsidian smoke 및 O-22 측정. 스크린샷과 측정값은 없다.
- 남은 것: 샘플 기준 확정 후 WP-00 구현 및 검증.

## 2026-12-15 · 설계 v1.0 (Claude)
- 한 일: MI-Studio(GPT) 산출물 진단, 2라운드 인터뷰로 M1 범위 확정, 사양서 v1.0·결정·아키텍처·화면 명세·작업 패키지·에이전트 규칙 작성, Obsidian 프레임 시안 v1 제작.
- 바뀐 파일: `AGENTS.md`, `README.md`, `docs/{spec,decisions,architecture,ux,work-packages,CURRENT,WORKLOG}.md`, `docs/archive/spec-v0.1.md`, `design/mi-obsidian-mockup.html`, `design/screens/*.png`.
- 검증: 시안을 Chrome 1440×900에서 Playwright로 열어 콘솔 오류 0건을 확인했다. 줄 편집 키, 할일 올리기, 목록 체크 ↔ 일지 동기화, 구조 키보드 이동·Alt+←·되돌리기·끌어 놓기, 그리드 셀 편집·셋업 단계, 팔레트, 엑셀 가져오기 반영, 서식 띠를 자동으로 실행했다. 다크·라이트·여유 밀도 스크린샷도 확인했다.
- 미실행: 실제 Obsidian에서의 동작(구현 전), 물리 한글 IME.
- 남은 것: 시안 승인, Q-1~Q-5.
