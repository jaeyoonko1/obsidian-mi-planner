# WP-20 · 노트에서 Excel 표와 연결 차트 편집

기준은 MI_Planner f04aa8c와 0.1.x가 읽는 Markdown이다. 기존 LineEditor는 RawRow의 표시 문자열만 그리고 표 전체를 잠근다. 각 mountEditor에서 검증된 표·차트만 별도 편집 영역으로 연결한다. 표 밖의 본문과 지원하지 않는 펜스는 그대로 보존한다.

- 저장은 mi-excel-table v1 JSON을 사용한다. 표·행·열 ID, 표시 값, 원시 값, 서식, 병합, 치수를 유지한다. 구버전 표시 전용 셀은 변경할 때만 누락된 value를 null로 보완한다. 중복 ID, 손상, 확장 필드는 원문을 보호한다. 1,000행, 60열, 4 MiB 한도 안에서 총 20,000셀을 허용한다. mi-excel-chart v1에는 유형과 표·행·열 ID 참조만 쓴다.
- 화면은 MI Graphite 세 밀도와 양 테마를 따른다. 본문 표 삽입, Excel HTML·TSV 붙여넣기, 일반 표 변환, 표 안 범위 선택, 셀 편집, 열 경계 끌기, 메뉴, 차트 생성·유형 및 대상 변경을 제공한다. 차트 X는 첫 열, Y는 나머지 열을 기본으로 한다. 머리글 사용을 선택한다. 숫자 원본이 없는 값은 임의로 숫자로 바꾸지 않는다.
- 클릭·끌기·Shift+방향키로 선택한다. Enter·Tab과 Shift로 양방향 이동하고 F2·더블클릭으로 편집한다. Alt+Enter는 줄바꿈, Esc는 취소다. Ctrl+C/X/V, Ctrl+D/R, Delete, Alt+Shift+방향키·Delete·Backspace, 우클릭·Shift+F10을 지원한다. 조합 중엔 키를 처리하지 않는다. 안쪽 입력은 상위 편집기가 가로채지 않는다.
- 변경은 RawRow와 block.src를 함께 갱신하고 EditorSave.edit → O-21 Store에 전달한다. Ctrl+Z와 Ctrl+Shift+Z는 편집 단위 이력과 기존 문서 이력을 사용한다. 단일 셀 확정은 검증된 모델에서 해당 행만 갱신한다. 실제 Obsidian의 1,000×20 표에서 30회 편집 반영 p95 ≤ 50ms를 단언한다.
- 검증은 npm.cmd --prefix plugin test, npm.cmd --prefix plugin run build, npm.cmd --prefix plugin run qa -- wp20.spec.ts --output=../qa/.tmp/wp20-test 이다. 1440×900 화면을 시안과 별도로 대조한다. API, DB, 환경, 배포 설정 변경은 없다. 되돌릴 때는 이전 플러그인으로 복귀한다. 1만 셀을 넘는 표와 차트는 구버전에서 원문으로 보인다. 외부 연결과 수식 실행은 포함하지 않는다.
