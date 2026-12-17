# WP-03 · WP-06 · WP-07 편집기 검토

## 구현과 통합

- `plugin/src/core/markdown/`에서 frontmatter, 원래 줄바꿈, 원문과 직렬화 비교값을 보관한다. 편집한 줄만 다시 쓴다. 펜스, 표, 인용, 주석, 깊은 제목과 Excel·다단 원문을 보존한다.
- `mountEditor(host, ctx, path): Promise<() => void>`는 오늘·주간·날짜·노트에서 재사용한다. `renderDay`는 `YYYY-MM-DD`, `renderNote`는 노트 또는 이슈 ID를 받는 `Render`다. 날짜 일지의 표준 경로는 `MI/일지/YYYY/YYYY-MM-DD.md`다.
- `flushEditor(host): Promise<boolean>`은 진행 중인 이미지 첨부와 편집 저장을 기다린다. 원문 표시, 파일 제목 변경, 같은 파일을 수정하는 다른 작업은 저장 결과를 확인한 뒤 실행할 수 있다. 뷰를 닫으면 저장을 시작하며, 열린 세션에서 회수할 미저장 초안은 파일별로 남긴다.
- 일지는 `commitJournal(ctx, path, before, after)`, 노트와 이슈 본문은 `data.commit`으로 쓴다. 이전 파일 전체 텍스트를 비교한다. 충돌 띠에서 내 초안과 바깥 파일을 확인할 수 있다. 내 것으로 저장할 때는 비교한 바깥 버전을 다시 검증한다.
- 할일 올리기는 필요한 표시를 적용하고 저장한 뒤, frontmatter를 제외한 물리 줄의 위치와 바이트를 확인하고 `promote(ctx, path, index)`를 호출한다. 빈 줄, 펜스 내부 줄과 주석 줄도 인덱스에 포함한다.
- `renderExcelCodeBlock(source, element)`는 Obsidian 코드 블록 등록에 사용한다. 스타일은 테마 토큰과 공통 뷰 스타일 다음에 `editor-extra.css`를 적용한다. 외부 Markdown 링크는 명시적인 열기 입력에서만 호스트의 `open-link` 액션으로 전달한다.
- 볼트 저장 형식, 공개 `Context`, DB, 환경 변수와 CI/CD 변경 필요 여부를 확인했다. 구현은 기존 계약을 사용한다.

## 이식 근거

MI_Planner `f04aa8c`의 로컬 객체를 읽고 아래 원본을 TypeScript 구현에 적용했다.

| 원본과 줄 범위 | 적용 |
| --- | --- |
| `web/js/mdblocks.js:16–153`, `web/js/mdconv.js:23–86, 603–663` | 블록 분할, 원문·간격 복구, 렌더 시 태그·링크 제한 |
| `web/js/lineeditor-core.js:4–181`, `web/js/lineeditor-selection.js:3–69` | 줄 표시·계층·블록 이동, DOM 선택과 줄 오프셋 매핑 |
| `web/js/lineeditor.js:136–224, 374–510`, `web/js/foldstore.js:9–29`, `web/js/memocore.js:43–83` | 저장 완료와 후속 변경, 선택·IME, 접힘 상태를 원문과 분리 |
| `web/js/lineeditor-format.js:8–229, 322–416`, `web/js/note-format-core.js:27–65` | 인라인 서식 토큰, 범위 서식 및 프리셋 |
| `web/js/memocore.js:5–38`, `web/js/note-paste.js:13–50, 109–175`, `web/js/paste-html.js:452–521, 598–795` | 이미지 폭 호환, 첨부 순서, HTML 서식과 목록 변환 |
| `web/js/wikilinks.js:33–69, 149–215` | 내부 링크 후보와 입력 자동완성 |
| `web/js/note-column-layout.js:8–64`, `web/js/excel-table-block.js:9–101, 126–153` | 구분선과 Excel JSON 읽기 전용 처리 |
| `design/mi-obsidian-mockup.html:165–215, 729–780, 915–928` | 편집기·띠·칩·날짜·노트 클래스와 배치 |

## 확인과 남은 검증

- 시안은 로컬 오프라인 Edge 1440×900에서 열었다. 오늘의 Enter·Tab·표시 전환과 원문 반영을 확인했고, 월간에서 날짜 일지로 이동하고 노트의 원문 전환을 눌렀다.
- `npm.cmd test`는 전체 89개 통과, 2개 건너뜀을 기록했다. 편집기 단위 테스트 44개는 모두 통과했다. `npm.cmd run build`도 통과했다.
- 오프라인 Edge에서 실제 편집기 번들을 합성 `Context`에 연결했다. Enter, 계층 계승, 표시, 굵게, 접힘, 링크 완성, 원문, 비교·바깥 것으로 복구, 합성 IME, HTML·Word 목록, 이미지 한 번 첨부와 폭 프리셋을 확인했다. 합성 1,000행에서 DOM 입력 핸들러 30회의 p95는 1.4~1.6ms였다. Obsidian 전체 입력 지연은 별도 측정 항목이다.
- 격리 Obsidian 1.13.7에서 1440×900으로 날짜·노트의 디스크 저장, 코드 펜스 뒤 물리 줄의 Ctrl+Shift+Enter 승격, 원문 표시, 동시 외부 수정 비교와 사용자가 선택한 덮어쓰기, 합성 PNG 첨부 1개와 폭 480 저장을 확인했다. 접힘이 상태 파일에 저장된 뒤에도 일지 바이트는 동일했다. 외부 요청은 0건이었다.
- 미실행 또는 추가 확인 대상은 실제 Windows 한글 IME와 Office 클립보드, 실제 앱 30개 이상 키보드 시나리오, 격리 프로세스 종료 후 복구, 1440×900 다크·라이트 스크린샷 대조, 원본 MI_Planner 전체 테스트 동등 이식이다.
- Excel 읽기 전용 화면은 글자와 병합 셀을 표시한다. 기존의 셀 서식·방향·차트까지 재현하려면 읽기 전용 렌더 검증이 추가로 필요하다. 표와 다단의 원문은 보존한다.
- `promote`는 파일과 인덱스를 받는다. 편집기에서 직전에 비교하지만, 검증 후 액션이 파일을 다시 읽기 직전에 다른 주체가 편집하면 인덱스 경쟁이 남는다. 원자적 보호에는 액션이 비교용 파일 버전이나 줄 식별자를 받아야 한다.
- 저장 요청이 Store에 도달하기 전 앱이 강제 종료되는 경우는 복구를 보장할 수 없다. Store의 영속 복구가 시작되기 전까지 닫은 편집기의 초안은 같은 세션에서 회수한다. 본문 뒤에 첨부 파일을 배치하기 전에 앱이 종료되면 첨부만 남을 수 있다.
