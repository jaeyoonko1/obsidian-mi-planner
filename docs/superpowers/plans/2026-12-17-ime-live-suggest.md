# 한글 조합 중 [[ 추천·찾기 즉시 갱신 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 한글을 입력하는 동안(IME 조합 중)에도 `[[` 링크 추천과 Ctrl+F 찾기 결과가 지금 치고 있는 글자까지 반영해 바로 바뀐다. 지금은 스페이스나 다음 글자로 조합이 끝나야 바뀐다.

**Architecture:** `LineEditor`는 조합 중 `beforeinput`을 무시하고 `compositionend`에서만 모델에 글자를 넣는다. 그래서 추천은 확정된 글자로만 계산된다. 모델은 건드리지 않고, `compositionupdate`에서 "조합 시작 위치까지의 모델 줄 텍스트 + event.data"로 검색어를 만들어 추천만 다시 그린다. 찾기 막대는 창 전체 `input`을 조합 중에 무시하므로, 이벤트 대상이 찾기 막대 안의 입력칸이면 조합 중에도 `input()`을 부른다.

**Spec:** 사용자 2026-12-17 "한글 하면 스페이스나 다음 단어를 쳐야 업데이트 돼. 영어랑 숫자는 잘 됨. 한글도 잘 되게".

## Global Constraints
- 조합 중에는 모델·저장·DOM 본문을 바꾸지 않는다(IME 깨짐 방지). 추천 목록(`choices`)만 다시 그린다.
- 조합 중 Enter/Tab/화살표로 후보를 고르지 않는다(기존 keydown의 isComposing 가드 유지).
- 런타임 의존성 0, UI 문구 한국어, 식별자 영어.
- Plan 검색·Structure 검색은 입력칸을 다시 그릴 수 있어 이번 범위에서 제외(조합 끝에 갱신, 기존 동작).

## Review Focus
- 조합 중 `[[평` → "평가" 노트 후보가 바로 보인다. `[[` 없는 줄에서 조합해도 추천이 안 뜬다.
- 조합이 끝난 뒤 추천이 확정 텍스트 기준으로 다시 맞춰진다(중복·잔상 없음).
- 조합 중 후보가 0개면 목록을 숨긴다.
- 찾기 막대 밖(본문)에서 조합할 때 찾기가 매 글자 다시 돌지 않는다.
- 엑셀 블록(`[data-excel-slot]`) 안 조합은 무시(기존 가드와 같게).

---

### Task 1: LineEditor 조합 중 추천 (Codex)
**Files:** Modify `plugin/src/editor/LineEditor.ts` (compositionstart/end 근처, `refreshCompletion`). Test: `qa/editor011.spec.ts`에 'WP36 · 한글 조합 중 링크 추천 즉시 갱신' 추가 — `linkFixture`·`openLinkNotes` 재사용, `[[` 뒤 `compositionstart` → `compositionupdate`(data '평') 디스패치 후 옵션이 `[linkNotes[2]]`가 됨을 `expect(options).toHaveText(...)`로 확인, 이어 data '평가'로 update, `compositionend`(data '평가') 후에도 같은 결과.
- [ ] `refreshCompletion(selection, pending = '')` 로 바꿔, `pending`이 있으면 `plainText(row.text).slice(0, offset) + pending` 로 `completionQuery`를 계산하고 `end`는 확정 offset을 유지한다.
- [ ] `compositionupdate` 리스너: 같은 가드 후 `composition`(조합 시작 선택)이 접힌 선택이면 `refreshCompletion(composition, event.data ?? '')`. 위치는 `document.getSelection()` 사각형을 그대로 쓴다.
- [ ] `compositionend` 마이크로태스크 끝에서 `getSelection()`으로 `refreshCompletion` 한 번(확정 기준 재계산).

### Task 2: 찾기 막대 조합 중 검색 (Codex)
**Files:** Modify `plugin/src/editor/findBar.ts` 52행 근처.
- [ ] `input` 리스너가 이벤트 대상이 `this.bars.get(doc)?.root` 안의 input이면 composing이어도 `input()`을 부른다. 본문 조합은 기존대로 무시.
- [ ] 찾기 막대가 조합 중 입력칸 DOM을 다시 만들지 않는지 확인(다시 만들면 이 Task는 빼고 보고).

### Task 3: 검증·기록
- [ ] `cd plugin; npm test`, `npx tsc --noEmit`, `npm run build` 통과.
- [ ] `npx playwright test editor011 -g "WP36|WP33|WP25-8"` 통과(실제 Obsidian).
- [ ] WORKLOG/CURRENT 갱신. 버전은 Claude가 릴리스 때 정한다. 커밋은 Claude.
