# WP-21 · 원본 기능 대조

읽기 전용 MI_Planner f04aa8c web/js 기준. L은 note-column-layout.js, C는 note-columns.js다. 원본 모델 시험은 web/test/run_note_columns.mjs에서 가져온다. 구현 위치는 plugin/src/core/markdown, plugin/src/editor, plugin/styles 아래다. 시험은 plugin/test/column21.test.ts 및 qa/wp21.spec.ts에 대응한다.

| 기능 | 원본 위치 | 플러그인 구현 위치 | 시험 | 상태 |
|---|---|---|---|---|
| 구분선 분리·결합, 빈 단·개행·코드·주석 보존 | L 1–52 | columns.ts, columnLayout.ts 13–25 | 원본 모델 | 구현+시험 |
| 행 묶기·위치·4단과 6행 제한·재파싱 방어 | L 54–72 | columnLayout.ts 27–36 | 원본 모델, 제한 | 구현+시험 |
| 마지막 단 추가, 좌우 삽입, 아래 행 삽입 | L 74–102 | columnLayout.ts 38–65 | 원본 모델, 조작 | 구현+시험 |
| 공백 병합, 대상 선택, 삭제·행 제거·마지막 보호 | L 103–149 | columnLayout.ts 67–111 | 원본 모델, 삭제 | 구현+시험 |
| 모드·비율 검증, 균등 분배, 1행·여러 행 메타 | L 150–174 | columnLayout.ts 112–136 | 원본 모델 | 구현+시험 |
| 경계 최솟값·합계, 삽입 시 분할·삭제 시 상속 | L 175–202 | columnLayout.ts 138–165 | 원본 모델, 너비 | 구현+시험 |
| 미저장 초안 보존·창 닫기 경고·재진입 | C 13–18,69–116 | columnSession.ts, columnEditor.ts beforeunload | 충돌 | 구현+시험 |
| 단별 도구·아이콘·레이블·커서 유지 | C 20–65,440–463 | columnTools.ts tools, columnEditor.ts arrange | 조작 | 구현+시험 |
| 충돌 시 복사 후 최신 본문, 실패 재시도·저장 상태 | C 80–96,117–124 | columnEditor.ts message, retry, columnSession.ts commit | 충돌 | 구현+시험 |
| 변경 없는 단 원본·통합 본문·직렬 저장·표 갱신 | C 125–167,581–597 | columnSession.ts commit, apply, columnEditor.ts makeCell, excelEditor.ts mount | 저장, 원문, 동기화 | 구현+시험 |
| 배치 별도 저장·중복 방지·오류 재시도 | C 168–181 | columnSession.ts persist | 너비 | 구현+시험 |
| 구조 이력 20개·포커스 복원·입력 뒤 편집 우선 | C 183–225 | columnSession.ts replay, columnEditor.ts history | 이력 | 구현+시험 |
| 단·행 추가·새 단 포커스·한도와 열린 블록 오류 | C 227–265 | columnEditor.ts structure, focus | 조작, 제한, 단 동기화 | 구현+시험 |
| 삭제·병합·상속·토스트 취소 | C 266–300 | columnEditor.ts structure, history | 삭제 | 구현+시험 |
| 빈 단 즉시 삭제, 내용 확인·선택 칩·Esc·취소 | C 301–354 | columnTools.ts confirmPanel, columnEditor.ts closePanel | 삭제 | 구현+시험 |
| 활성 서식·상단 도구·맞춤·스크롤·단과 표 키 안내 | C 355–396 | columnTools.ts toolbar, columnEditor.ts activate, paint | 조작, 너비 | 구현+시험 |
| Alt+Shift 단축키와 Ctrl+Z·IME 및 표 우선 | C 397–419 | columnEditor.ts keydown, columnTools.ts toolbar | 조작, 이력 | 구현+시험 |
| 우클릭 삽입·삭제·되돌리기, 비활성 사유 | C 420–439 | columnEditor.ts contextmenu, columnTools.ts tools | 조작 | 구현+시험 |
| 행별 비율·좁은 화면 쌓기·다단만 모드 표시 | C 465–496,581–597 | columnEditor.ts paintRow, column.css | 너비, 시각 | 구현+시험 |
| 경계 ARIA·키 1/5·드래그·취소 복원 | C 497–545 | columnTools.ts divider, slider | 너비 | 구현+시험 |
| 독립 편집기·접힘 범위·선택 서식·기존 단 유지 | C 546–597 | columnEditor.ts makeCell, arrange | 저장, 조작 | 구현+시험 |
| 외부 동기화·개정 충돌·초점과 표 셀 복원 | C 598–655 | columnSession.ts refresh, columnEditor.ts scheduleSync | 동기화, 충돌, 단 동기화 | 구현+시험 |
| busy·포함 여부·focus·flush·destroy | C 627–664 | columnEditor.ts run, flush, focus, cellIndex, cleanup | 저장, 동기화 | 구현+시험 |
| 단 사이 줄 이동·키 이동·원문·다시 실행 | 지시서 WP-21 | columnLayout.ts moveLine, columnEditor.ts move, setMode, history | 이동, 이력 | 구현+시험 |

총 24행 중 24행을 구현하고 위 시험으로 확인했다. 단축키 도움말의 표 항목은 같은 커밋의 web/js/note-table.js 21–36행을 사용한다. 닫기 경고는 beforeunload 분기와 단위 시험의 미저장 초안 복구를 대조했다. 창을 강제 종료하는 시험은 하지 않았다. 클립보드 복사 시험은 격리 렌더러에서 기록 대상을 대체했다. 별도 통합 회귀 시험은 [검토 기록](../review/WP-21.md)을 참조한다.
