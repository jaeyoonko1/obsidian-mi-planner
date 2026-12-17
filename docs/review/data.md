# WP-04/05 데이터 통합 기록

## 인터페이스

- `plugin/src/data/index.ts`에서 `createData(app, plugin)`은 `contract.ts`의 `Data`를 반환한다. 메타데이터를 기준으로 네이티브 frontmatter를 화면 레코드에 투영한다. 캐시 스냅샷으로 시작하고 생성·편집·이름 변경·휴지통 이벤트를 반영한다. 보관·숨김·첨부 경로는 인덱스에서 제외한다.
- `commit`의 `expected`는 원문 문자열, SHA-256 전체 값 또는 새 파일을 뜻하는 `null`을 받는다. 실제 쓰기에서는 읽어 둔 원문을 `vault.process` 또는 숨김 경로의 `adapter.process` 안에서 비교한다. 기대값을 생략한 속성 수정은 `processFrontMatter`를 사용한다. `Conflict`에 `path`, `expected`, `actual`을 제공한다.
- 쓰기는 한 큐에서 순서대로 실행한다. 덮어쓰기와 휴지통 이동 전 `MI/보관/<날짜>/<작업 ID>/<원래 경로>`에 원문을 복사한다. 여러 파일 쓰기의 일부가 실패하면 이미 반영한 파일을 비교 후 복원한다. 성공한 묶음을 최대 50건까지 undo/redo 할 수 있다.
- `MI/.mi/`의 설정, 보드, 캐시와 복구 기록은 Vault adapter로 접근한다. 복구 기록에 저장 의도와 적용 전 원문을 남긴다. 성공한 작업 항목은 정리하고, 충돌이나 실패 항목은 다음 실행에서 비교할 수 있도록 보존한다. 이동은 Obsidian의 `renameFile`을 사용한다. 첨부는 `MI/첨부/`에 저장한다.
- `issueBacklinks`는 Obsidian의 해결된 링크를 역조회한다. `stepBacklinks`는 이슈·노트와 서울 날짜 기준 최근 60일 일지에서 Step을 찾는다. `searchIndex`는 인덱스된 이슈·노트·Plan을 검색한다. `steps`가 필요한 시점에 표를 읽는다.

## O-22 판정과 적용

별도 WP-00 격리 대조 시험에서 Obsidian 1.13.7로 Plan 두 파일을 각각 30회 재색인했다. 1,000행은 중앙값 164.30ms·p95 188.20ms, 9,549행은 중앙값 4,374.85ms·p95 5,163.20ms였다. 100ms 기준을 초과해 architecture 3.6b의 TSV 형식을 적용한다. [시험](../../qa/plan-isolated.spec.ts) · [실측 원본](plan-control.json)

- 기존 Markdown 표는 읽을 수 있다. 첫 Step 편집 저장에서 `<Plan>.steps.tsv`와 `steps_file`을 하나의 저장 묶음에 적용한다. Plan Markdown의 메모를 보존한다. 이후 편집은 500ms 동안 모아 TSV를 한 번 저장한다.
- `tools/gen-perf.mjs`의 전체 성능용 fixture는 TSV를 생성한다. O-22 대조 시험이 가져가는 `planFixture`는 기존 Markdown fixture를 유지한다. 1,000행과 9,549행 모두 헤더, 행 수, `steps_file`을 확인했다.

## 검증과 남은 작업

- Node v24.22.3과 메모리 esbuild 번들로 전체 현재 단위 테스트 20건 통과. WP-02 9건, 저장소 7건, 샘플 4건. 저장소 범위의 strict TypeScript 검사와 esbuild 번들 통과.
- Vault가 숨김 폴더를 반환하지 않는 fixture에서 상태 재조회, 외부 키 보존, 보드 undo/redo를 확인했다. 추가로 인덱스 이벤트, 원문 충돌, 복구 초안, 그룹 롤백·undo/redo, 500ms Plan 쓰기, Markdown→TSV 전환, TSV undo 및 첨부를 검증했다.
- 합성 6,000개 메타데이터 인덱스 22.45ms, BSP 검색 1.29ms. 실제 Obsidian에서 전체 볼트 콜드 스타트, 저장소 API 통합, 수동 충돌·복구, UI·스크린샷 검증은 미실행. 실제 에디터와 충돌하는 휴지통 이동은 앱 API상 비교 직후 이동까지 단일 CAS로 묶기 어렵다. 복구 기록은 자동 재적용 없이 보존한다.
- 전체 프로젝트 타입 검사에서 다른 작업 경로의 `editor/LineEditor` 미존재 및 `views/structure.ts`의 `stringifyYaml` 두 번째 인수 오류를 확인했다. 제품 팩 import/export의 TSV 동봉과 산출물 검증은 해당 모듈 통합에서 확인해야 한다.
