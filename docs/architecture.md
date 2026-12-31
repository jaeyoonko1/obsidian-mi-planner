# 아키텍처와 데이터 계약 — MI-Planner for Obsidian

2026-12-15 · 구현 기준. 이 문서의 파일 형식은 **계약**이다. 바꾸려면 `decisions.md`에 새 결정을 추가하고 마이그레이션을 함께 만든다.

## 1. 전체 구조

```
Obsidian 데스크톱 (Electron, 볼트 = 폴더)
 ├─ MI Graphite 테마 (.obsidian/themes/MI Graphite/theme.css)
 └─ mi-planner 플러그인 (.obsidian/plugins/mi-planner/)
      ├─ core      순수 로직: 모델, Markdown 문법, 구조 연산, Plan 표, 동기화 규칙  ← node:test로 시험
      ├─ data      Index(읽기: metadataCache 기반)  ·  Store(쓰기: 큐·충돌·되돌리기)
      ├─ editor    MI_Planner 줄 편집기 이식 (DOM, 키, 서식, 붙여넣기, 이미지, 링크)
      ├─ views     탐색(왼쪽) · 오늘 · 할일 · 주간 · 월간 · 날짜 · 구조 · Plan · 노트 · 상세(오른쪽) · 팔레트
      ├─ import    xlsx·붙여넣기 읽기, 머리글 탐지, 열 지정, 미리보기·반영
      ├─ pack      제품 팩 zip 내보내기·가져오기
      └─ setup     처음 5분 안내, 설정 탭
 볼트 파일 (MI/…)  ← 원본. 플러그인 상태는 MI/.mi/ 와 플러그인 data.json
```

원칙
1. **읽기는 Index, 쓰기는 Store**만 거친다. 뷰는 파일을 직접 읽거나 쓰지 않는다.
2. 시작할 때 파일 전체를 읽지 않는다. `metadataCache`의 frontmatter만 쓰고, 본문은 화면을 열 때 읽는다.
3. `core/`는 `obsidian` 모듈을 import하지 않는다(Node에서 테스트 가능).
4. 외부 네트워크 호출은 0이다(M1).

## 2. 저장소와 소스 배치

```
obsidian-dashboard/
  AGENTS.md · README.md · docs/ · design/
  plugin/
    manifest.json  package.json  tsconfig.json  esbuild.config.mjs
    src/
      main.ts                 플러그인 진입, 뷰·명령·설정 등록
      settings.ts             설정 타입·기본값·설정 탭
      core/
        ids.ts dates.ts hash.ts model.ts
        markdown/ blocks.ts inline.ts lines.ts serialize.ts columns.ts excelBlock.ts sanitize.ts
        journal/  link.ts promote.ts sync.ts
        structure/ levels.ts tree.ts move.ts classify.ts undo.ts
        plan/     table.ts risk.ts setup.ts
      data/ index.ts store.ts conflict.ts backlinks.ts
      editor/ LineEditor.ts keys.ts selection.ts format.ts paste.ts images.ts links.ts fold.ts readonlyBlocks.ts
      views/ navigator.ts today.ts tasks.ts week.ts month.ts day.ts structure.ts plan.ts note.ts inspector.ts palette.ts statusbar.ts
      import/ zip.ts xlsx.ts clipboard.ts headers.ts mapping.ts importModal.ts
      pack/ pack.ts packModal.ts
      setup/ wizard.ts
      ui/ dom.ts icons.ts chips.ts toast.ts vscroll.ts menu.ts popover.ts
      util/ around.ts debounce.ts
    styles/ tokens.css shell.css editor.css today.css structure.css grid.css inspector.css palette.css
    test/ *.test.ts  fixtures/
  theme/MI Graphite/ theme.css manifest.json
  tools/ gen-sample.mjs gen-perf.mjs build-release.mjs launch-obsidian.mjs
  qa/ *.spec.ts  screens/
  sample-vault/   (gen-sample.mjs가 만든 합성 볼트, 커밋함)
```

- 빌드: `npm run build` → `plugin/dist/{main.js,manifest.json,styles.css}`. `npm run dev`는 `sample-vault/.obsidian/plugins/mi-planner/`로 복사하며 감시한다.
- 테스트: `npm test` = esbuild로 `test/*.test.ts`를 묶어 `node --test` 실행.
- 개발 의존성: `typescript`, `esbuild`, `obsidian`(타입만), `@playwright/test`(qa). 런타임 의존성은 0이다. 추가하려면 승인을 받는다.

## 3. 볼트 배치와 파일 형식

### 3.1 폴더

```
<볼트>/MI/
  이슈/T-0509.md
  일지/2026/2026-12-15.md
  노트/<섹션>/<폴더…>/<제목>.md
  제품/<제품>/_제품.md
  제품/<제품>/<Plan>.md
  첨부/<파일>                     이미지·첨부 (Obsidian 첨부 경로 설정을 MI/첨부로)
  보관/<YYYY-MM-DD>/<원래 경로>     덮어쓰기·가져오기 전 원본
  .mi/ids.json  structure.json  boards/<보드ID>.json  tree.json  state.json  packs.json  cache/
```

MI 노트 트리와 기본 파일 탐색기의 폴더 노트 적용 범위는 기본적으로 `MI/노트/` 아래다. 사용자가 `explorerVaultWide`를 켜면 기본 파일 탐색기의 폴더 노트 기능을 볼트 전체로 넓힌다. `explorerDrag`와 `explorerAutoCreate`는 기본으로 켜져 있다.

### 3.2 번호(ID)

| 대상 | 형식 | 할당 |
|---|---|---|
| 이슈 | `T-0001` (4자리, 넘치면 5자리) | 개인 순번. `.mi/ids.json`의 `T`와 Index의 최댓값 중 큰 값 + 1 |
| 노트 | `N-0001` | 개인 순번 |
| 제품 | `P-XXXXXX` | Crockford base32 6자(무작위). 팩으로 다른 사람에게 가므로 순번을 쓰지 않음 |
| Plan | `PL-XXXXXX` | 위와 같음 |
| Step | `S-XXXXXX` | 위와 같음. 엑셀 재가져오기·팩 갱신에도 유지 |

자동 링크 정규식(MI 뷰 본문): `\bT-\d{4,}\b`, `\bS-[0-9A-HJKMNP-TV-Z]{6}\b`.

### 3.3 이슈 파일 `MI/이슈/T-0509.md`

```yaml
---
mi_type: issue
mi_id: T-0509
title: 설비사 간 검출력 비교
aliases: [설비사 간 검출력 비교]
level: issue                 # structure.json의 수준 키 (epic·type·project·issue + 사용자 정의)
parent: "[[T-0503]]"         # 없으면 빈 값. 링크라서 그래프·백링크에 나타남
mi_order: 3                  # 형제 순서(실수). 간격이 1e-6보다 작아지면 형제를 0,1,2…로 다시 매김
status: doing                # todo | doing | hold | done
priority: normal             # high | normal | low
mark:                        # "" | star | urgent
planned: 2026-12-15          # 하기로 한 날
due: 2026-12-17              # 납기
requester: 정TD
assignee: 가                 # 선택, 문자열 또는 null
labels: [검토, 대기]         # 선택, 문자열 배열 또는 null
step: S-28JT97
f_custom_key: 값             # 사용자 정의 필드는 f_ 접두사
created: 2026-12-08T09:12:00+09:00
updated: 2026-12-15T10:40:00+09:00
---
메모 본문 (MI 줄 편집기 문법)
```

- 표시 이름(한국어)은 `structure.json`에서 가져온다. 파일에는 키만 쓴다.
- `title`이 바뀌면 `aliases[0]`도 같이 바꾼다. 파일 이름은 바꾸지 않는다(O-11).
- 연결은 노트 쪽 frontmatter의 `mi_issue: T-0509`로만 기록한다. 여러 노트가 같은 이슈를 가리킬 수 있다.
- O-39의 담당자와 라벨이 없거나 null이면 색인에서만 빈 문자열과 빈 배열로 읽는다. 라벨은 앞뒤 공백을 빼고 NFC로 정규화하며 빈 값과 대소문자가 다른 중복을 빼고 첫 표기를 유지한다. 기존에 형식이 다른 값은 보존하고 해당 속성을 수정하기 전에 경고한다. 생성·수정 시각은 원문의 시간대 포함 ISO 문자열을 쓰고 누락은 빈 값으로 둔다. 편집 시 수정 시각만 갱신한다.

### 3.4 일지 파일 `MI/일지/2026/2026-12-15.md`

```markdown
---
mi_type: journal
mi_id: jr/2026-12-15
---
- **09:10** S-28JT97 외곽 검출 재확인 — OP-12 광학 조건 고정
  - 같은 위치 ==3점 재측정==, 정리는 [[TSV Reveal 설비사 간 검출력 비교]]
  - [*] 외곽 오검출 원인 분류 [[T-0510]]
- [ ] 설비사 간 검출력 비교 [[T-0509]]
- [!] 정기 점검 일정 회신 [[T-0520]]
- [x] 기준 시편 이미지 정리 [[T-0517]]
```

**연결 줄**: 표시(`[ ] [x] [*] [!]`)가 있는 목록 줄이 ` [[T-nnnn]]`로 끝나면 그 이슈에 연결된 줄이다. 줄의 글은 이슈 제목과 같게 유지한다.

| 이슈 변경 | 일지 반영 (MI_Planner SPEC 322 승계) |
|---|---|
| 제목 | 연결된 모든 줄의 글을 바꿈 |
| 상태·표시 | 줄 표시를 `markOf(issue)`로 바꿈: done→`[x]`, star→`[*]`, urgent→`[!]`, 그 밖→`[ ]` |
| 하기로 한 날을 새 날짜로 | 줄(하위 줄 포함)을 새 날짜 파일 끝으로 옮김. 없으면 새로 만듦 |
| 하기로 한 날 비움 | 하위 줄이 없으면 줄 삭제, 있으면 글만 남기고 연결 해제 |
| 이슈 삭제(휴지통) | 줄의 `[[T-…]]`만 제거, 글은 남김 |
| 납기 | 일지를 건드리지 않음 |

| 줄 변경 | 이슈 반영 |
|---|---|
| 표시 순환·Ctrl+Enter | `applyMark`: `[x]`→status=done, 그 밖에는 done이면 todo로 되돌리고 mark를 star/urgent/""로 |
| 글 수정(포커스가 나갈 때) | 제목 변경 |
| 줄 삭제 | 이슈 유지(연결만 사라짐) |

### 3.5 노트 파일

```yaml
---
mi_type: note
mi_id: N-0012
mi_order: 1
mi_step: S-28JT97      # 선택
mi_issue: T-0509       # 선택 (노트의 대표 이슈)
tags: [mi]
---
```

**주간 보고**는 `MI/노트/주간 보고/` 아래의 일반 노트다. 새 보고에는 `mi_report_scope`(내 일 또는 모두), `mi_report_at`(서울 시각 `YYYY-MM-DD HH:mm:ss`), `mi_report_excluded`(담당자가 달라 뺀 건수)를 기록한다. ISO 주차와 번호로 기존 파일을 찾고, 예전 본문의 `보고 범위 · … · 작성 …`도 읽는다. 다시 모을 때는 빈 번호로만 만들며 기존 노트는 변환하지 않는다.

프로젝트는 `##`, 칸은 `###`, 항목과 메모는 목록이다. 완료일 속성은 두지 않는다. 일지 줄을 넣을 때는 열린 편집기의 글을 우선하고 보고 본문에만 한 번의 편집을 적용한다. 일지와 보고의 연결 정보를 따로 쓰지 않는다.

**노트와 이슈(O-66)**. `views/noteIssue.ts`는 제목 아래 연결 단추와 메뉴를, `views/issuePicker.ts`는 연결 창을 그린다. `editor/lineEditor/issueSlash.ts`는 본문의 `/이슈` 검색어와 할 날을 처리한다. 두 화면은 `core/noteIssue.ts`의 후보 정렬 규칙을 공유한다. 본문의 `[[T-0509]]`는 대표 이슈를 바꾸지 않는다.

폴더 순서는 `.mi/tree.json`에 `{ "MI/노트/MI 공정업무": 1, … }`로 둔다. 폴더에는 frontmatter가 없기 때문이다.

O-27·O-28에 따라 `X/X.md`가 `mi_type: note`이면 두 탐색기에서 폴더와 본문을 한 행으로 표시한다. 행의 경로는 폴더, 실제 편집과 링크의 경로는 본문 파일이다. 가운데 놓기는 `fileManager.renameFile`로 대상 노트를 먼저 옮기고 자식을 추가한다. 쓰기가 실패하면 완료한 이동을 역순으로 되돌린다. 하위를 모두 옮겨도 폴더와 본문은 유지한다. 앱이 강제 종료되면 두 파일의 이동을 원자적으로 보장할 수 없다.

`.mi/state.json`의 `autoPageFolders`와 `pageRootTitles`는 자동 생성 위치와 최상위 표시 이름을 기록한다. 기존 볼트는 빈 목록과 빈 이름 사전으로 시작한다. 표 페이지에는 `mi-excel-table` 블록을 쓰고 `mi-table` 태그로 분류한다.

### 3.6 제품·Plan 파일

`MI/제품/DEMO-HBM12/_제품.md`

```yaml
---
mi_type: product
mi_id: P-3QK8ZA
name: DEMO-HBM12
mi_pack: {owner: 나, ver: 12, exported: 2026-12-14T18:02:00+09:00}
---
제품 메모(선택)
```

`MI/제품/DEMO-HBM12/R12A.md`

```markdown
---
mi_type: plan
mi_id: PL-7W2D4M
product: P-3QK8ZA
plan: R12A
source: {file: DEMO-HBM12_공정흐름_합성.xlsx, sheet: R12A, header_row: 3, imported: 2026-12-12T10:00:00+09:00}
mi_pack: {owner: 나, ver: 12}
---
| id | code | name | kind | method | tool_group | tool | ppid | stage | owner | next_lot | note |
|---|---|---|---|---|---|---|---|---|---|---|---|
| G-100000 | 100000 | Via-middle TSV | proc |  |  |  |  |  |  |  |  |
| S-9H3K1P | 100010 | 2D INSP | mi | 광학 검사 | OP | OP-12 | VIA_02 | 6 | 김도윤 |  |  |
| S-28JT97 | 300010 | 2D INSP | mi | 광학 검사 | OP | OP-12 | RVL_04 | 4 | 나 | 2026-12-17 |  |
```

- 머리글 키는 영어로 고정한다. 모르는 열은 오른쪽에 그대로 보존한다(가져오기의 "기타 열").
- `kind=proc` 행은 다음 `proc` 행까지 이어지는 MI 행들의 묶음이다. 순서 = 파일의 행 순서다.
- 셀의 `|`는 `\|`로, 줄바꿈은 `<br>`로 쓴다. `stage`는 1~6이다.
- 한 파일이 4MB를 넘으면 저장 전에 경고하고 Plan 분할을 안내한다.
- 쓰기는 항상 표 전체를 다시 직렬화한다(한 파일만 바뀐다). 표 아래 본문(메모)은 보존한다.

### 3.6b (조건부, O-22) Step 옆 파일

9,549행 실측이 100ms를 넘으면 `MI/제품/<제품>/<Plan>.steps.tsv`를 쓴다. 첫 줄은 머리글(3.6과 같은 영어 키), 구분은 탭, 셀 안 탭·줄바꿈은 `\t`·`\n`으로 이스케이프, UTF-8(BOM 없음)이다. Plan `.md`의 frontmatter에 `steps_file: <Plan>.steps.tsv`를 둔다. 팩 zip에는 두 파일이 다 들어간다.

### 3.7 `.mi/` 파일

| 파일 | 내용 |
|---|---|
| `ids.json` | `{ "T": 524, "N": 40 }` |
| `structure.json` | 수준 정의 `[{key,name,icon,color,rank}]`, 사용자 정의 필드 정의 `[{key,name,type,options,list,filter}]`, 분류 보기 묶기 순서, 위치 규칙 `[{when,path,priority}]` |
| `boards/default.json` | 이전 전체 이슈 배치 원본 `{name, placements: {T-0509: {parent, order}}}` |
| `boards/<id>.json` | 이름 있는 구조 `{name, scope, issueIds, placements}`. scope는 personal 또는 department이고 빈 issueIds는 0건이다(O-30). |
| `issue-filters.json` | `{"v":1,"filters":[{"id":"…","name":"이번 주","query":"due >= startOfWeek() ORDER BY due ASC"}]}` |
| `kanban.json` | `{"v":1,"columns":[{"id":"all","name":"전체","statuses":["todo","doing","hold","done"],"wip":null}],"lane":"none","rank":[]}` |
| `tree.json` | 노트 폴더 순서 |
| `state.json` | 접힘(구조·일지·Plan 묶음·노트), 마지막 탭·선택·스크롤, 필터 칩, 노트 아이콘(O-34), 첫 실행에서 생성한 예시 파일의 경로별 SHA-256(선택 키 `sampleFiles`, 없으면 치우기 대상 없음) |
| `packs.json` | 가져온 팩: `{productId: {ver, owner, files: {path: sha256}}}` |
| `cache/index.json` | 재생성 가능한 시작 색인 스냅샷(O-35). `{ "v": 2, "files": { "<볼트 상대 경로>": { "mtime": 1234, "size": 64, "fields": {} } } }`에 수정 시각(ms), 크기(바이트), 검증한 frontmatter를 저장한다. |

O-34의 선택 키 예시는 `"noteIcon:N-0012": {"shape":"book-open","color":"teal"}`이다. 기존 볼트는 변환 없이 읽는다. `Data.remember`의 선택 인수 `{expected}`는 아이콘 키에서만 필수다. 없는 값은 null로 비교한다. Store는 대상 ID와 최신 원문을 확인하고 변경이 있을 때만 원본을 보관한다. 다른 키만 경합하면 최신 상태에 한 번 다시 병합한다. 같은 ID 충돌은 저장을 거부하고 최신 표시를 복구한다. 동일 어댑터의 최초 쓰기도 순서대로 처리한다.

채도는 같은 파일의 별도 선택 키 `"noteSaturation:N-0012": 75`에 둔다. 0~150의 정수이며 없거나 잘못된 값은 100으로 읽는다. 100으로 되돌리면 채도 키를 지운다. 0.8.23까지는 모양과 색 두 필드만 허용하므로 `noteIcon:` 값과 접두사는 그대로 둔다. 아이콘이 없는 ID의 채도는 표시하지 않고 보존한다. 선택기는 두 키의 원래 값을 확인하고 하위 노트까지 한 번에 커밋한다. 실행 취소는 원문이 그대로면 이전 원문을 복구하고, 다른 설정이 바뀌었으면 변경한 키만 확인하고 병합한다.

플러그인 `data.json`(볼트 `.obsidian/plugins/mi-planner/`)에는 설정만 둔다: 내 이름, 시작 화면, 밀도, 단축키 켬/끔, 첫 실행 완료.

O-39의 두 파일은 없으면 쓰지 않고 기본값을 사용한다. 손상되거나 지원하지 않는 버전은 덮어쓰지 않는다. 저장 필터의 기본 목록은 비어 있다. 생성 시 호스트가 UUID를 발급한다. 이름은 앞뒤 공백을 빼고 NFC로 정규화하며 대소문자를 무시해 고유해야 한다. 쿼리는 함수를 유지한 정규 문자열이다.

칸반은 기본적으로 상태별 네 열을 쓴다. 각 열의 ID는 고유하고 이름과 상태 목록은 비지 않는다. 네 상태는 전체에서 각각 한 번만 나타난다. wip는 null 또는 양의 정수다. lane은 none(기본), assignee, product, priority 중 하나다. rank는 중복 없는 이슈 ID 배열이며 처음에는 비어 있다. 숨긴 카드와 사라진 ID의 순서를 보존한다.

### 3.8 제품 팩 zip

```
MI-팩_DEMO-HBM12_v13.zip
  pack.json
  _제품.md
  R12A.md
  R12B.md
```

```json
{ "format": "mi-pack", "format_version": 1,
  "product": { "id": "P-3QK8ZA", "name": "DEMO-HBM12" },
  "owner": "나", "ver": 13, "exported_at": "2026-12-15T18:00:00+09:00",
  "files": [ { "path": "_제품.md", "sha256": "…" }, { "path": "R12A.md", "sha256": "…" } ] }
```

- 내보내기는 `mi_pack.owner`가 설정의 "내 이름"과 같을 때만 할 수 있다. `ver`를 1 올려 파일 frontmatter에도 쓴다.
- 가져오기는 `pack.json`의 `files`만 `MI/제품/<name>/`로 푼다. 경로에 `..`·절대경로·`.obsidian`이 있으면 거부한다. sha256을 검증한다.
- 미리보기는 파일마다 새로·같음·바뀜·**내 쪽이 바뀜**(로컬 해시 ≠ `packs.json`의 마지막 가져온 해시)으로 나눈다. 반영 전 기존 파일은 `MI/.mi/archive/<날짜>/`로 복사한다.
- 내가 담당자가 아니면 Plan 그리드는 읽기 전용이다. 이슈·노트의 `step` 연결은 내 파일이므로 언제나 쓸 수 있다.

## 4. Markdown 문법 (MI_Planner D-15 승계 + Obsidian 조정)

| 요소 | 쓰기 형식 | 읽기 |
|---|---|---|
| 문단 | `글` (깊이 d면 앞에 공백 2d) | 같음 |
| 제목 | `# ` `## ` `### ` | 같음, `####` 이상은 읽기 전용 블록 |
| 불릿 | `- 글`, 깊이당 공백 2칸 | `* `, `+ `도 읽음 |
| 번호 | `1. 글` | 같음 |
| 표시 | `- [ ] ` `- [x] ` `- [*] ` `- [!] ` | 같음 |
| 연결 줄 | 표시 줄 끝 ` [[T-0509]]` | 같음 |
| 굵게·기울임·취소선·코드 | `**` `*` `~~` `` ` `` | 같음 |
| 밑줄 | `<u>글</u>` | 같음 |
| 형광펜(기본색) | `==글==` | `==`, `<mark>` |
| 형광펜(다른 색) | `<mark style="background:#rrggbb">글</mark>` | 같음 |
| 글자색·크기 | `<span style="color:#rrggbb;font-size:15px">글</span>` (팔레트·크기 프리셋만) | 허용 목록 밖은 버림 |
| 링크 | `[[노트]]`, `[[T-0509]]`, `[글](https://…)` | http(s)·mailto·onenote·ftp만 |
| 이미지 | `![[MI/첨부/a.png\|480]]` | `![](files/a.png){width=480}`도 읽음 |
| Excel 표 | ```` ```mi-excel-table ```` JSON 블록 (MI_Planner 형식) | M1 읽기 전용 렌더, **원문 바이트 보존** |
| 두 단 | `<!-- column -->`, `<!-- row -->` 구분선 | M1 읽기 전용(단 배치로 렌더), 보존 |
| 그 밖(코드 펜스, 표, 인용, 주석, 구분선) | — | 읽기 전용 블록, 원문 그대로 |

**손대지 않은 블록은 바이트 단위로 같아야 한다**(MI_Planner P3-02R). 블록마다 원문(`src`)과 불러올 때의 직렬화 결과(`sig`)를 기억해 두고, 저장할 때 직렬화 결과가 `sig`와 같으면 `src`를 그대로 쓴다. 블록 사이 빈 줄도 보존한다.

접힘 상태는 파일에 쓰지 않는다(`.mi/state.json`).

플러그인을 끈 Obsidian에서도 `[*]`·`[!]`가 ★·!로 보이도록, MI Graphite 테마에 `input[data-task="*"]`, `[data-task="!"]` 스타일을 둔다. `mi-excel-table` 코드 블록은 `registerMarkdownCodeBlockProcessor`로 일반 읽기 보기에서도 표로 그린다.

## 5. Index (읽기)

```ts
interface IssueRec { id; path; title; level; parent?; order; status; priority; mark; planned?; due?; requester?; step?; fields; mtime }
interface NoteRec  { id; path; title; order; step?; issue? }
interface PlanRec  { id; path; productId; productName; plan; owner; packVer; steps?: StepRec[] /* 열 때 파싱 */ }
interface StepRec  { id; planId; code; name; kind; method; toolGroup; tool; ppid; stage; owner; nextLot?; note; group? }
interface JournalRec { date; path }
```

- 시작 시 `workspace.onLayoutReady`에서 현재 Markdown 파일을 순회한다. Obsidian의 `metadataCache`를 우선하고, 캐시가 없는 파일은 같은 경로의 v2 스냅샷이 `TFile.stat`의 수정 시각·크기와 일치하고 필드 검증을 통과할 때만 읽기를 생략한다. 나머지는 파일을 읽고 색인을 완성한 뒤 사이드바를 연다. `resolved` 때는 아직 대기 중인 경로만 다시 확인한다.
- 갱신: `metadataCache.on('changed')`, `vault.on('delete'|'rename')`에서 레코드 하나만 바꾼다. 내 쓰기에서 돌아온 이벤트는 예상 해시로 걸러낸다.
- 백링크: `metadataCache.resolvedLinks`를 뒤집어 `T-…` 파일로 들어오는 링크(일지 날짜, 노트)를 구한다. `S-…`는 파일이 아니므로 노트의 `mi_step`과 이슈의 `step`, 그리고 최근 60일 일지 본문의 `S-…` 언급(열 때 `cachedRead`로 찾음)으로 구한다.
- Plan Step은 그 Plan이나 Step 카드를 열 때, 또는 찾기 팔레트를 처음 열 때 파싱한다. `cache/plans.json`에 `{path, mtime, steps}`로 캐시한다.
- 조회 API: `issues.byParent(id)`, `issues.plannedOn(date)`, `issues.dueWithin(n)`, `issues.marked()`, `issues.byStep(sid)`, `steps.byOwner(name)`, `notes.tree()`, `journal.range(from,to)`, `search(q)`.

## 6. Store (쓰기)

| 작업 | 구현 |
|---|---|
| 이슈 필드 | `fileManager.processFrontMatter(file, fm => …)`, `updated` 갱신 |
| 이슈 생성 | `vault.create('MI/이슈/T-…md', 문자열)` |
| 문서 본문(일지·노트·메모) | 파일별 큐, 400ms 디바운스, `vault.process(file, cur => …)` |
| Plan 셀 | 메모리 모델만 바꾸고 500ms 동안 모아서 `vault.process(planFile, md => 헤더·메모 보존 + serializeTable(model))` 한 번(O-21). 외부 변경이 오면 다시 파싱 |
| 이동·삭제 | `fileManager.renameFile`, 이동 기록 재생은 `vault.rename`, 삭제는 `fileManager.trashFile`(사용자 설정의 휴지통) |
| 보관 | 덮어쓰기 전 `MI/.mi/archive/<날짜>/<경로>`에 복사 |

**충돌**: 문서를 불러올 때의 해시를 기억한다. `vault.process` 콜백에서 현재 내용의 해시가 다르고 편집기에 저장 안 한 변경이 있으면 쓰지 않고 `Conflict`를 던진다. 뷰는 상단에 "다른 곳에서 바뀌었어요 · 비교 · 내 것으로 · 바깥 것으로" 띠를 띄운다. 비교 창에서는 두 판을 블록 단위로 나란히 보여 준다. 저장 안 한 변경이 없으면 조용히 다시 불러온다.

**노트 연결**. `data/noteIssue.ts`는 편집 중인 글을 저장한 뒤 노트 번호와 기존 연결을 다시 확인한다. `core/noteIssue.ts`의 `setNoteIssue`로 `mi_issue` 한 줄만 바꾼다. 새로 만들어 연결할 때는 노트·이슈·일지·번호 기록을 한 번에 커밋한다.

**되돌리기**. Store는 작업 기록을 최대 50개 둔다. 노트에서 바꾼 연결·이슈 상태와 본문에서 이슈를 함께 만든 기록에는 `note`로 노트 경로를 표시한다. 다른 화면의 되돌리기 범위에서는 제외한다. 연결 알림은 저장 직후 잡아 둔 기록이 여전히 최신일 때만 되돌린다. 본문과 이슈를 함께 되돌릴 때는 `ColumnSession`이 `{note, text}`를 넘긴다. Store는 경로와 복원할 글을 대조하고, 뒤에 연결만 바꾼 기록이 있으면 중단하고 알린다.

트리 이동은 Obsidian이 링크를 고친 파일의 전후 내용을 이동 단계별로 기록한다. 링크를 고칠 수 있는 파일이 UTF-8이 아니면 기존처럼 이동 전에 중단한다. 되돌리기와 다시 실행은 경로만 옮긴 뒤 기록과 바이트가 같은 파일을 보관하고 복원한다. 원문이 다르거나 복원하지 못한 파일은 경로를 알린다.

**구조 이동**: 형제 사이에 넣으면 `mi_order` = 두 이웃의 중간값이다. 이웃 간격이 1e-6보다 작으면 그 형제들을 0,1,2…로 다시 매긴다(여러 파일 쓰기, 작업 기록 하나). 개인·부서 보드의 배치는 `boards/<id>.json`만 바꾼다.

## 7. 뷰와 Obsidian 연결

| 뷰 타입 | 클래스 | 위치 |
|---|---|---|
| `mi-nav` | `ItemView` | 왼쪽 사이드바(파일 탐색기 옆 탭) |
| `mi-inspector` | `ItemView` | 오른쪽 사이드바(백링크·개요 옆 탭) |
| `mi-today` `mi-tasks` `mi-week` `mi-month` `mi-structure` | `ItemView` | 본문 탭 |
| `mi-day` `mi-note` | `TextFileView` | 본문 탭. `mi_type: journal·note·issue` 파일 |
| `mi-plan` | `TextFileView` | 본문 탭. `mi_type: plan` 파일 |

- **MI 파일을 MI 뷰로 열기**: `util/around.ts`(의존성 없는 20줄짜리 패치 도우미)로 `WorkspaceLeaf.prototype.setViewState`를 감싼다. `type: 'markdown'`이고 파일의 frontmatter에 `mi_type`이 있으면 해당 MI 뷰 타입으로 바꾼다. "원문" 버튼은 그 leaf를 원문 목록에 넣고 `markdown`으로 다시 연다. 패치가 실패해도(API 변경) 일반 편집기로 열리고, 그 위에 "MI로 열기" 띠를 띄운다.
- `TextFileView`를 쓰면 백링크·개요·그래프·탭 기록이 그대로 동작한다. `getDisplayText()`는 이슈 제목·날짜·노트 제목을 돌려준다.
- 키: MI 편집기와 MI 표가 포커스를 받으면 `app.keymap.pushScope(scope)`, 잃으면 `popScope`한다. `scope.register`로 ux.md 4장의 키를 등록해 Obsidian 전역 단축키보다 먼저 처리한다.
- 명령: `addCommand`로 ux.md 4장의 모든 동작을 `MI: …` 이름으로 등록한다. 기본 단축키는 Obsidian 기본값과 겹치지 않는 것만 준다. 설정 탭에서 충돌을 검사해 보여 준다.
- 처음 5분 안내는 색인을 다 읽은 뒤 주 창에 하나만 둔다. 플러그인 설정의 `firstRunDone`은 첫 화면을 열 때 저장한다. `firstFive`에는 완료한 단계, 펼친 단계, 접음, 닫음만 저장한다. 일지와 노트 본문은 저장하지 않는다.
- 상태 표시줄: `addStatusBarItem` 하나에 "저장됨 · 오늘 계획 n · 지남 n · 밀도"를 둔다.
- 링크 미리보기: MI 뷰의 `[[…]]`·`T-`·`S-`에 머물면 MI 팝오버(시안)를 띄운다. 일반 노트 링크는 `workspace.trigger('hover-link', …)`로 Obsidian 페이지 미리보기에 맡긴다.
- 코드 블록: `registerMarkdownCodeBlockProcessor('mi-excel-table', …)`.

## 8. 편집기 이식

MI_Planner의 vanilla JS를 TypeScript로 옮기고 **동작은 바꾸지 않는다**. 바뀌는 것은 아래 경계뿐이다.

| MI_Planner | 새 위치 | 바뀌는 점 |
|---|---|---|
| `mdblocks.js`, `mdconv.js`, `memocore.js` | `core/markdown/*` | `==` 형광펜 쓰기, Obsidian 이미지 문법 쓰기(4장). 순수 함수와 테스트 유지 |
| `lineeditor-core.js` | `core/markdown/lines.ts` | 없음 |
| `lineeditor.js`, `lineeditor-selection.js` | `editor/LineEditor.ts`, `selection.ts`, `keys.ts` | 저장 API → Store. 키는 Scope로 등록. `isComposing`·keyCode 229 가드 유지 |
| `lineeditor-format.js`, `note-format*.js` | `editor/format.ts` | 색 팔레트 hex 고정. 도구 띠 위치 계산은 그대로 |
| `lineeditor-paste.js`, `note-paste.js`, `paste-html.js`, `paste-doc.js` | `editor/paste.ts` | 이미지 → `vault.createBinary(MI/첨부/…)`, 경로는 `fileManager.getAvailablePathForAttachment` |
| `wikilinks.js` | `editor/links.ts` | 해석은 `metadataCache.getFirstLinkpathDest`, 자동완성 후보는 Index |
| `foldstore.js` | `editor/fold.ts` | 저장 위치 `.mi/state.json` |
| `note-columns.js`, `note-column-layout.js` | `core/markdown/columns.ts` + `editor/readonlyBlocks.ts` | M1은 파싱·보존·읽기 전용 렌더만 |
| `excel-table-block.js`, `note-table-model.js` | `core/markdown/excelBlock.ts` + `readonlyBlocks.ts` | M1은 파싱·보존·읽기 전용 렌더만 |
| `journal.js`, `dayeditor.js`, `today.js`, `week.js` | `views/today.ts`, `week.ts`, `month.ts`, `day.ts` | API 호출 → Index·Store |
| `struct*.js`, `structure.js`, `levels.js`, `leveldialog.js` | `core/structure/*` + `views/structure.ts` | SQLite → frontmatter·boards. 1,000행 가상 스크롤 추가 |
| `inspector.js`, `inspector-fields.js`, `chips.js` | `views/inspector.ts` | Step 모드 추가 |
| `tree.js` | `views/navigator.ts` | 노트 트리 + 제품 트리 |
| `plans*.js`, `app/plan_import.py` | `import/*`, `views/plan.ts` | Python 규칙을 TS로 옮김. 그리드는 새로 만듦 |
| `search-palette.js` | `views/palette.ts` | Index 검색 |
| `web/test/*` | `plugin/test/*` | 같이 옮겨 인수 테스트로 씀 |

MI_Planner 저장소는 읽기 전용 참고 자료다. 원본 파일 경로와 커밋(`f04aa8c`)을 WP 브리프에 적는다.

## 9. 엑셀 가져오기

1. **입력**: `.xlsx` 파일(끌어 놓기·고르기) 또는 클립보드(Excel 범위 복사 → `text/html` 표, 없으면 TSV).
2. **xlsx 읽기**: zip 중앙 디렉터리를 파싱하고, `DecompressionStream('deflate-raw')`로 풀어 `xl/workbook.xml`(시트 이름·숨김), `xl/_rels/workbook.xml.rels`, `xl/sharedStrings.xml`, `xl/worksheets/sheetN.xml`(셀 `t="s"|"str"|"inlineStr"|"n"|"b"`, 숨김 행 `hidden="1"` 제외)을 읽는다. 날짜 열은 일련번호를 날짜로 바꾼다. 결과는 시트별 2차원 문자열 배열이다.
3. **머리글 줄**: 위 25줄 중 별칭이 가장 많이 맞는 줄을 고른다(공백·기호·대소문자 무시).
4. **별칭**(시작값, Q-3 샘플로 보강): code(step, step_id, stepid, 스텝, step code, oper, operation), name(step_name, 스텝명, 이름, description, desc), group(module, 모듈, 공정, process), method(mi_type, 방식, 검사/계측, type), tool_group(eqp_grp, 설비군, eqp group, tool group), tool(eqp, eqp_id, 설비, tool), ppid(ppid, recipe, rcp, 레시피), owner(담당, 담당자, owner), next_lot(lot, 다음 lot, lot 도착, arrival), product(제품, product, device), plan(plan, 플랜, 공정 plan).
5. **해석 규칙**(MI_Planner P5-01): 제품·Plan·묶음 빈 칸은 위 줄 값을 이어받는다(새 제품이면 Plan을 끊는다). Plan 열이 없으면 시트 이름을 쓴다. `method`가 비어 있지 않은 행은 MI Step, 비어 있는 행은 공정 묶음(`proc`)이다. 이 판별은 열 지정 창에서 바꿀 수 있다.
6. **키와 결과**: 키는 (제품, Plan, Step 코드). 같으면 바뀐 열만 갱신, 새로우면 추가(새 `S-` 발급), 파일에 없으면 `stale` 표시(삭제하지 않음). **셋업 단계·담당·다음 Lot·메모는 엑셀에 열이 지정된 경우에만 바꾼다.** 줄 오류(코드 없음, 파일 안 중복)는 건너뛰고 목록에 보여 준다.
7. **반영**: 반영 전에는 아무것도 쓰지 않는다. 반영은 Plan 파일 하나에 `vault.process` 한 번이고, 되돌리기 기록 하나를 남긴다. 가져오기 기록은 Plan frontmatter의 `source`에 남긴다.

## 10. MI Graphite 테마와 토큰

- `theme/MI Graphite/theme.css`는 `.theme-dark`와 `.theme-light`에 Obsidian 변수를 정의한다. 값은 ux.md 6장 토큰과 같다.

| Obsidian 변수 | MI 토큰 | 다크 | 라이트 |
|---|---|---|---|
| `--background-primary` | `--mi-bg` | #0c0f15 | #ffffff |
| `--background-secondary` | `--mi-bg-side` | #10141c | #f6f7f9 |
| `--background-modifier-border` | `--mi-line` | rgba(255,255,255,.07) | #e8eaef |
| `--background-modifier-hover` | `--mi-hover` | rgba(255,255,255,.045) | rgba(15,23,42,.045) |
| `--text-normal` | `--mi-text` | #e7ecf5 | #151a24 |
| `--text-muted` | `--mi-muted` | #919cb0 | #566074 |
| `--text-faint` | `--mi-dim` | #7d889d | #667084 |
| `--interactive-accent` | `--mi-accent-strong` | #4a7cf0 | #2f6be0 |
| `--text-accent` | `--mi-accent` | #7ea4ff | #2f6be0 |
| `--color-red` `--color-orange` `--color-green` | `--mi-red` `--mi-orange` `--mi-green` | #ff8b9d #f4b45e #5ed39b | #cf2e52 #b25f00 #14804c |

- 플러그인 `styles/tokens.css`는 `--mi-*`를 **Obsidian 변수에서 파생**한다(`--mi-bg: var(--background-primary)`). 그래서 다른 테마에서도 깨지지 않는다. MI 전용 값(선택색, 형광펜, 안내선, 수준 색)만 플러그인이 직접 정의한다.
- 밀도: 플러그인이 `body`에 `mi-density-compact|normal|cozy`를 붙인다. 테마는 같은 클래스로 Obsidian 파일 탐색기·탭 높이도 맞춘다.
- 아이콘: Obsidian 내장 lucide(`setIcon`)를 쓴다. MI 수준 모양(겹층·깃발·사람·마름모)도 lucide 이름으로 지정한다.

## 11. 성능 설계

- 구조·그리드·할일은 행 수가 200을 넘으면 가상 스크롤(`ui/vscroll.ts`, 고정 행 높이 = 밀도 토큰)을 쓴다.
- 렌더는 문자열 템플릿 + 이벤트 위임으로 한다(시안과 같은 방식). 행 단위 갱신 API(`updateRow(id)`)를 두어 전체 다시 그리기를 피한다.
- 오른쪽 상세는 120ms 디바운스로 그린다. 그리드 셀 편집은 그 셀만 바꾼다.
- 찾기 팔레트는 Index 메모리 배열을 선형으로 훑는다(1.6만 항목 < 10ms). Step은 처음 열 때 캐시에서 올린다.
- 측정 도구: `tools/gen-perf.mjs`(5천 노트·1천 이슈·Plan 9,549 Step 합성 볼트), `qa/perf.spec.ts`(CDP `performance.now()` 계측, 30회 p95).

## 12. 테스트 하네스

- **단위**: `plugin/test/*.test.ts`. 가짜 Vault(메모리 Map) 위에서 Index·Store 규칙까지 시험한다.
- **통합·QA**: `tools/launch-obsidian.mjs`가 격리 프로필로 Obsidian을 띄운다(`--user-data-dir=<임시>`, `--remote-debugging-port=<포트>`, 임시 `obsidian.json`에 볼트 등록). `qa/*.spec.ts`는 Playwright `chromium.connectOverCDP`로 붙어 S1~S14를 실행하고 `qa/screens/`에 스크린샷을 남긴다. CDP는 시험 중에만, 루프백에서만 연다.
- **시안 대조**: 같은 합성 데이터(`sample-vault`)를 시안과 실제 앱에 넣고, `qa/visual.spec.ts`가 1440×900에서 화면별로 나란히 이미지를 만든다. 차이는 사람이 보고 판정한다(픽셀 일치 요구 없음).

## 13. M2 연결점 (지금 만들지 않음)

- Confluence 연동은 Store 뒤에 `sync/` 모듈로 붙인다. 이슈·일지·노트 파일 형식은 v0.1 5장의 `mi_page`·`mi_ver`·`mi_hash`·`mi_src` 키를 **추가만** 하면 되도록 이미 정해져 있다(지금은 쓰지 않음).
- 토큰은 볼트 밖에 둔다(v0.1 5장).

## M2 1차 저장 계약

표와 차트는 [WP-20](m2/WP-20-design.md)의 v1 펜스와 ID 참조를 유지한다. [WP-21](m2/WP-21-design.md)의 한 노트 안에서 각 줄 편집기가 낸 변경을 직렬화해 부모 파일의 예상 버전으로 저장한다. 배치 키는 column-layout:<노트 ID>이다. [WP-22](m2/WP-22-design.md)의 HTML 원본은 Markdown 앞머리 다음의 본문이며 일반 DOM에 삽입하지 않는다. html.state.<노트 ID>는 페이지별 JSON 상태, html.draft.<노트 ID>는 저장되지 않은 원문이다. [WP-23](m2/WP-23-design.md)은 MI/평가/evaluations.json에 version 1과 7개 테이블의 행 배열을 둔다. 일괄 저장 시 이전 버전을 확인한다. 외부 서비스·DB 마이그레이션·환경 변수·CI 변경은 없다.

기본 가져오기는 0.1.2와 같다. --pages-v2와 --evals는 원본 사본 보관과 무관하게 개별로 선택한다. 기존 볼트에서 옵션을 중간에 바꾸지 않는다. 격리 복귀 시 ZIP의 _rollback을 사용하며, 이전 버전에서 편집할 수 없는 신규 형식은 별도 백업한다.

## WP-24 · 여러 Structure의 저장 경계

- 이슈 ID는 보드 간 공통이다. `MI/이슈/<id>.md`가 원본이고 이슈 상태, 제목, 중요도, 노트와 일지가 이 ID를 따른다. 부서 분류가 원격 전송을 의미하지 않는다.
- `MI/.mi/boards/default.json`은 기존 전체 보기 배치다. 시작할 때 이 파일과 저장 모드가 `free`인 보드에 배치가 있으면 원본을 유지하고 기존 보드 형식으로 한 번 복사한다. 기존 `legacy-<원본 해시>` 사본은 배치가 같으면 재사용한다. 새 사본 ID는 `legacy-<원본 해시>-<배치 해시>`다. 각 해시는 SHA-256 앞 32자리이며 배치 해시는 범위, 명시한 멤버와 배치로 계산한다. 동기화 사본은 파일명을 원본 ID로 쓴다. UTF-8로 읽지 못하면 CP949로 엄격히 해독해 새 보드에만 쓴다. 복구할 수 없는 파일은 목록에서 분리하고 이름을 알린다. 전체 보기의 생략된 배치는 이슈의 상위와 순서로 채운다. 이전 모드는 이슈 계층으로 연다.
- 사용자가 만드는 보드마다 UUID를 파일명으로 쓰고 name, scope, issueIds, placements를 저장한다. issueIds가 빈 배열이면 0행, 전체 보기에서는 멤버 제한이 없다. 원본에서 사라진 참조는 사용자에게 알린다.
- `MI/.mi/state.json`의 structureBoards에 마지막 보드와 범위, 범위별 마지막 보드 및 byBoard별 커서, 접힘, 열 순서·너비, 정렬·검색·스크롤을 기록한다. 최초 읽기에 한해 이전 structureView를 전체 보기로 해석한다. 기존 키와 default 파일을 일괄 변환하지 않는다. 보드별 widths는 기존 순서와 단위를 유지하고 fixed에 직접 맞춘 열 번호를 둔다. flatRoots와 otherFolded는 미분류의 표시와 접힘 선택이다. 이슈 검색의 issueWidths와 Plan별 planWidths 키(뒤에 콜론과 Plan ID)는 열 번호별 너비를 기록한다. 보기 설정이 없으면 화면에서 계산한다. 별도 변환이 필요하면 합성 복사본의 해시와 보관 목록을 먼저 만든다.
- 배치 변경은 편집 당시의 JSON을 기준으로 Store에서 확인한다. 저장 실패한 배치 작업은 세션에서 재검토한다. 원본 파일을 확인하고 다시 적용하기 전 자동으로 덮어쓰지 않는다. 보기 설정이 외부에서 변경되면 같은 키를 덮지 않고 알린다.
- 첫 실행 중 Obsidian에 메타데이터가 없는 대규모 로컬 파일만 경로와 파일 객체를 확인해 읽고, 늦게 도착한 결과는 색인 변경 이벤트보다 우선하지 않는다. 쓰기는 기존 Vault 저장 흐름을 거친다.

## 볼트 밖 백업 형식 1

- 기기 저장소의 키는 `mi-planner-vault-backup-v1`이다. 켜기 전에는 외부 파일을 만들지 않는다. 백업 루트는 고른 폴더 아래 볼트 이름이며 `백업 정보.json`에 형식 버전과 식별 번호를 쓴다. 다른 볼트의 폴더는 번호를 붙여 피한다.
- `최신/`은 보통 파일이다. `.git`, `.trash`, `MI/.mi/cache`와 링크는 제외한다. 중복 파일은 가능한 드라이브에서만 하드 링크로 잇는다. 파일은 임시 이름으로 복사하고 SHA-256을 확인한다. 링크에 직접 쓰거나 시각을 고치지 않는다.
- `목록/<시작 시각>.json`은 UTF-8 JSON이다. 시작 시각은 밀리초 단위 13자리로 순서를 유지한다. 첫 줄의 info에 완료 시각, 남긴 해시, 최신본 정책으로 만료된 해시, 빠진 경로와 검사용 해시가 있다. files 배열은 줄마다 경로와 크기, 원본과 사본의 수정·변경 시각, SHA-256을 기록한다. 임시 목록을 동기화하고 이름을 바꾸는 순간 공개한다.
- `이전/<시작 시각>/<SHA-256>`에 마지막 사본을 옮긴다. 목록이 없는 진행 중 폴더도 읽고 재사용한다. 새 목록이 공개되기 전에는 큰 파일의 예전 모습도 남긴다. 기간이 지나도 최근 세 번은 남기고, 남길 날짜를 삭제 대상 없이 검증한 뒤 오래된 것부터 정리한다.
- 복원은 저장 큐에서 현재 해시와 편집 상태를 다시 확인한다. 원래 파일을 `MI/.mi/archive`로 옮긴 뒤 빈 경로에만 설치한다. 이 사이에 앱이 강제 종료되면 원본은 보관본에 있다. 전체 복원은 별도 새 폴더에만 허용한다.
