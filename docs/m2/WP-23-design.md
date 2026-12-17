# WP-23 평가 현황판

M1에는 평가 기록과 일지의 연결이 없다. MI_Planner f04aa8c의 단계 격자·목록·템플릿·오늘 동선을 Obsidian의 평가 뷰에 연결한다. 표준 Markdown 및 기존 excelBlock·columns는 변경하지 않는다.

## 저장과 복귀

MI/평가/evaluations.json은 UTF-8 JSON이다. 006·007·011의 일곱 테이블을 같은 이름의 배열로 보존한다. 키·외래키는 정수, 불리언은 0/1, stages·fields·field_values는 JSON을 한 번 해석한다. 가져온 page_path는 원본 연결 정보다. 보관된 페이지의 index.md는 경로 검증 후 읽기 전용으로 표시한다. 새 평가를 만들 때만 MI/평가/평가-<id>.md 메모를 JSON과 같은 트랜잭션에서 생성하고 page_path로 연결한다. 기존 메모를 덮어쓰거나 임의 경로에 쓰지 않는다. 보기 전환은 평가 id, 오늘의 셀 이동은 id?cell=번호를 쓴다. TSV는 후보였으나 메모 줄바꿈, 중첩 값, 템플릿과 로그의 원자적 복구를 위해 색인 대상이 아닌 JSON 한 파일로 정한다.

```json
{
 "version":1,
 "eval_templates":[{"id":1,"name":"합성 평가","is_master":1,"stages":[{"key":"inspection_wait","label":"검사대기","color":"#8f9bb5","warn_hours":4},{"key":"closed","label":"정리완료","color":"#39e58c","warn_hours":null}],"fields":[]}],
 "evaluations":[{"id":1,"name":"시험","page_path":null,"stages":[{"key":"inspection_wait","label":"검사대기","color":"#8f9bb5","warn_hours":4},{"key":"closed","label":"정리완료","color":"#39e58c","warn_hours":null}],"fields":[],"status":"active","start_date":null,"due_date":null,"request_id":null,"request_fingerprint":null}],
 "eval_equipment":[{"id":1,"evaluation_id":1,"name":"EQ-A","vendor":null,"sort":0,"status":"active","note":null}],
 "eval_lots":[{"id":1,"evaluation_id":1,"lot_no":"LOT-A","sort":0,"status":"active","note":null}],
 "eval_wafers":[{"id":1,"evaluation_id":1,"lot_id":1,"wafer_no":"01","sort":0}],
 "eval_cells":[{"id":1,"evaluation_id":1,"equipment_id":1,"wafer_id":1,"stage_key":"inspection_wait","field_values":{},"excluded":0,"note":null}],
 "eval_stage_log":[{"id":1,"cell_id":1,"from_stage":null,"to_stage":"inspection_wait","at":"2026-12-15T00:00:00+09:00"}]
}
```

평가 화면이 열린 동안 메모리에 유지하고 마지막 변경 후 500ms에 Data.commit(expected 원문)으로 묶어 쓴다. 닫기·되돌리기는 먼저 저장한다. 충돌하면 덮어쓰지 않고 복구 경로를 알린다. Ctrl+Z / Ctrl+Shift+Z와 토스트 되돌리기를 제공한다. 0.1.x 복귀 시 기존 문서는 그대로이고 JSON은 보관한다. 한 파일 크기와 여러 탭의 쓰기 충돌에 주의한다.

## 화면과 검증

1. 평가 목록에서 생성 마법사와 템플릿 편집을 연다. MI Graphite 3단 밀도, 밝은·어두운 모드. 진행 요약, 검사대기와 리뷰대기, 설비·Lot·단계 보기, 선택 패널 순으로 읽는다.
2. 방향키, Home/End, PageUp/Down, Shift 확장, Ctrl+A, Enter, Space, Esc, E/L, Shift+F10을 지원한다. IME 조합은 건너뛴다. 단계 로그의 최신 진입 시각으로 대기를 계산한다. 오늘의 밀린 단계에서 해당 칸으로 이동한다.
3. 순수 모델과 Store 어댑터, XLSX 3개 시트, 뷰, 오늘을 차례로 연결한다. npm.cmd --prefix plugin test 및 npm.cmd --prefix plugin run build 후 qa/wp23.spec.ts를 격리 실행한다. 실제 50설비 × 200 Lot의 첫 표시 p95 300ms, 100칸 변경 p95 200ms를 각 30회 판정한다. 다크·라이트·촘촘을 1440×900으로 비교한다.

공용 Kind·호스트·명령·탐색기, --evals와 해당 CR 및 전역 문서는 통합 담당자 소관이다. API, DB 마이그레이션, 환경 변수, 배포 및 CI 변경은 없다.
