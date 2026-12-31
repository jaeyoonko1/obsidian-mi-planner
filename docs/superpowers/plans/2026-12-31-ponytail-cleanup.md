# ponytail 코드 정리 (WP-83) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Each Codex worker does ONE task in its own worktree and does not commit (Claude commits).

**Goal:** 제품에서 아무도 쓰지 않는 코드와 예전 화면의 스타일을 지우고 같은 함수를 하나로 합친다. 사용자가 보는 동작은 바뀌지 않는다.

**Architecture:** 삭제와 중복 통합만 한다. 큰 파일 나누기, 이름 바꾸기, 새 추상화는 하지 않는다. 지우는 함수만 시험하던 시험은 함께 지우고, 제품 코드를 함께 시험하던 것은 제품 경로로 바꾼다.

**Tech Stack:** TypeScript 5.9 strict, esbuild, node:test, Playwright.

**Spec:** 사용자 요청(2026-12-31) "ponytail 스킬로 코드 정리". 근거는 0.8.19(9b82a9ec)에서 TypeScript 심볼 분석과 전체 문자열 검색으로 모았다.

## Global Constraints

- 시작 조건: 0.8.20 평가 수정과 이슈 상세(`wp/issue-detail-two-column`)가 main에 합쳐진 뒤. 새 main에서 아래 목록을 다시 확인하고, 그 사이 쓰이기 시작한 것은 남긴다.
- 동작, 문구, 단축키, 파일 형식, 의존성은 바꾸지 않는다. 합격 기준을 낮추지 않는다.
- `.d.ts` 짝이 있는 `.js`는 심볼 분석이 놓치므로 문자열 검색으로도 확인한 것만 지운다.
- 글자를 조합해 만드는 클래스(`mi-stage-*`, `mi-level-*`, `mi-status-*`, `c-*`, `s-*`, `lv*`, `k-*`, `m-*`, `b1`, `w1`)와 Obsidian 자체 클래스는 지우지 않는다.

## Review Focus

1. 지운 함수가 문자열로 불리지 않는지(명령 id, `import()`).
2. 시험을 지워서 제품 경로의 보호가 사라지지 않는지. 숨긴 슬라이드의 PDF 제외, 표 되읽기는 남아야 한다.
3. 옛 주간 스타일을 지운 뒤 일지 주 보기의 다크·라이트, 좁은 창 화면이 픽셀까지 같은지.
4. `leave()`를 합칠 때 단축키 범위가 닫힌 뒤에도 남지 않는지.
5. PPT 링크 관계 id 함수를 합칠 때 `r:id`가 없는 요소에서 같은 값을 돌려주는지.

---

### Task 1: 아무도 쓰지 않는 함수 (13개, 약 80줄)

**Files:** `plugin/src/office/{edit/CropController,edit/formatCommands,edit/geometryWrite,edit/tableCommands,edit/textSelection,ooxml/format,ooxml/rels,ooxml/slideOps,ooxml/tree,pptx/style}.ts`, `plugin/src/views/journalContract.ts`, `plugin/src/core/query/index.ts`

- [ ] 지운다: `isCropTarget`, `applyParagraphFormatAt`, `writeShapeFrame`, `tableSize`, `caretParagraphIndex`, `sizeToPx`, `assertRelsParsable`, `relsParts`, `slideHasContent`, `groupChildSpace`, `remapRelationships`, `setShapeName`, `textColor`. 타입 `JournalPeriod`와 query의 `Priority`·`Mark` 재수출도 지운다. 이 때문에 쓰이지 않게 된 import와 내부 함수도 지운다.
- [ ] `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` 0건, `npm test` 통과.

### Task 2: 시험만 부르는 함수 (약 20개, 약 230줄과 그 시험)

- [ ] 함수와 그 함수만 시험하는 부분을 지운다: `shortHash`, `listTree`, `applyMark`, `noteToFrontmatter`, `planToFrontmatter`, `stageForLabel`, `summarizeSetup`, `serializePlanTable`, `rollups`, `rememberCommand`, `readExcelChart`, `replaceExcelChart`, `copyExcelTable`, `editExcelCell`, `wholeTable`, `removeAnimationAt`, `moveSlide`, `parseStroke`, `vaultSource`(시험은 `resolveOfficeSource` 경로로).
- [ ] `printDeck`(49줄, 인쇄 버튼이 없음)을 지운다. `hiddenSlides.test.ts`에서 `deckToPdf` 거부 시험과 `printedSlides` 시험은 남긴다.
- [ ] 같은 시험 안에 제품 함수 확인이 섞여 있으면 그 부분은 남긴다. 지운 시험 이름과 이유를 보고한다.
- [ ] `npm test` 통과. 시험 수 감소가 지운 시험 수와 같다.

### Task 3: 같은 코드 합치기

- [ ] `leave()`(LineEditor·columnEditor·plan)는 기존 `src/util/keyScope.ts`가 이미 맡을 수 있을 때만 합친다. 새 도우미가 더 길면 그대로 둔다.
- [ ] `relationshipId`(slideOps)와 `relIdOf`(parse), `isHtmlElement` 3곳, `parts` 2곳, `report` 3곳, 객체 확인 2곳은 이미 있는 모듈 하나로 모은다.
- [ ] `npm test`, 관련 실제 앱 시험(`kanban`, `plan-isolated`, `column`·`editor011`, `ppt-*`) 통과.

### Task 4: 예전 주간 화면 스타일

**Files:** `plugin/styles/{calendar-extra,issue-inline,secondary,views}.css`

- [ ] `.wk`를 주어로 쓰는 규칙(28줄 위치)과 0건인 `.dh`, `.wkend`, `.vhead`, `.shead`, `.fm`, `.side-tabs`, `.panel-head`, `.stall-host/what/wait`, `.row-acc`, `.lk`, `.mi-hit-row`, `.mi-product-progress`, `.pptx-embed`, `.pptx-error-detail`, `.pptx-suggest-note`를 지운다. 묶인 선택자는 그 이름만 뺀다. 지우기 전에 이름마다 `src` 전체 검색 0건을 다시 확인한다.
- [ ] 정리 전후로 모든 MI 화면을 1440×900과 700px 폭, 다크·라이트로 찍어 픽셀 비교 0 차이.

### Task 5 (Claude): 통합과 검증

- [ ] 단위 전체, `tsc` 미사용 0건, 실제 Obsidian 시험 전체를 세 묶음으로 나눠 실행하고 실패는 정리 전 빌드와 비교한다.
- [ ] 번들과 스타일 크기 전후를 적는다. WORKLOG·CURRENT 갱신, 커밋 하나. 푸시는 배포 담당 스레드가 한다.

## 하지 않는 것

- `LineEditor.ts`(121 KB)와 `host.ts`(102 KB) 나누기: 두 작업이 지금 고치는 파일이고, 줄 수만 줄이는 분리는 이득이 없다.
- `export`만 떼는 정리(86개): 번들과 읽기에 차이가 거의 없다.
