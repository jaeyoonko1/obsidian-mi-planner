# Ctrl+Shift+F → Obsidian 전체 검색 (0.6.2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** MI 뷰(노트·일지 편집기 포함)에 포커스가 있어도 Ctrl+Shift+F가 Obsidian 기본 "모든 파일에서 검색"을 연다.

**Architecture:** 원인은 WP-25 설계. `isFindKey`(plugin/src/editor/keys.ts)가 Shift를 무시하고, LineEditor·host의 Scope가 `['Mod','Shift'] F`를 등록해 MI 찾기 막대(전체 노트 범위)를 열고 키를 소비한다. Shift가 붙으면 MI가 손대지 않게 해서 키가 부모 `app.scope`(Obsidian 핫키)로 넘어가게 한다. MI 막대의 "전체 노트" 범위는 막대 안 범위 버튼과 빈 작업 영역의 Ctrl+F로 계속 쓸 수 있다.

**Tech Stack:** TypeScript, Obsidian Scope API, node --test, Playwright(실제 Obsidian).

**Spec:** 사용자 요청 2026-12-18 "MI-Planner에서 Ctrl+Shift+F가 안 먹으면 먹게". WP-25 6절의 Ctrl+Shift+F=MI 전체 찾기 결정을 이 요청으로 대체한다.

## Global Constraints
- Ctrl+F, Ctrl+K, Ctrl+Space, `/`, Ctrl+Shift+Enter 등 기존 MI 단축키 동작은 그대로.
- 한글 IME 조합 중(isComposing / keyCode 229) 판정 유지.
- 새 의존성 없음.

## Review Focus
- MI 노트 편집기(.le-t 포커스)에서 Ctrl+Shift+F → Obsidian 검색 뷰가 열리고 `.mi-find` 막대는 없다.
- MI 비편집 뷰(오늘/작업 목록 등)에서도 같다.
- MI 찾기 막대가 열린 상태에서 막대 입력에 포커스 후 Ctrl+Shift+F → 막대가 키를 먹지 않는다.
- 탭 0개 상태 Ctrl+F → 여전히 MI 전체 노트 막대(WP25-3B).

---

### Task 1: Shift 조합을 MI 찾기에서 제외

**Files:**
- Modify: `plugin/src/editor/keys.ts` (`isFindKey`에 `!event.shiftKey`, Pick 타입에 `'shiftKey'` 추가)
- Modify: `plugin/src/editor/LineEditor.ts:612` (`['Mod','Shift'],'F'` 등록 삭제)
- Modify: `plugin/src/host.ts:948` (루프를 `['Mod']` 하나로)
- Modify: `plugin/src/editor/findBar.ts:66-73` (죽은 `event.shiftKey` 분기 제거: `show(doc,editor,!editor && !inBar)`)
- Test: `plugin/test/editor-markdown.test.ts` (기존 isFindKey 검사 옆)
- Test: `qa/access011.spec.ts` 'WP25-6 범위와 단축키'

- [ ] **Step 1: 단위 시험** — `assert.equal(isFindKey({key:'F',code:'KeyF',ctrlKey:true,shiftKey:true} as KeyboardEvent),false)`; 기존 `{key:'f',ctrlKey:true}`는 true 유지.
- [ ] **Step 2:** `npm --prefix plugin test` → 새 검사 FAIL 확인.
- [ ] **Step 3:** 위 코드 수정.
- [ ] **Step 4:** `npm --prefix plugin test` 전부 PASS, `npm --prefix plugin run build` 성공.
- [ ] **Step 5: 실제 앱 시험** — WP25-6에서 첫 `checkSearchKeys()` 직후 막대를 Escape로 닫고, `.mi-today .le-t` 클릭 → `Control+Shift+f` → `expect(bar).toHaveCount(0)` 및 `expect(p.locator('.workspace-leaf-content[data-type=search] input:visible').first()).toBeFocused()`. 이어서 MI 작업 목록(`[data-nav=tasks]`) 클릭 후 같은 검사. 끝나면 Escape.
- [ ] **Step 6:** `npm --prefix plugin run qa -- access011.spec.ts -g "WP25"` PASS (OBSIDIAN_EXE 필요 시 `C:\CODEX\MI-Studio\Runtime-1.13.7\Obsidian.exe`), 이후 `git checkout -- qa/screens`.
- [ ] **Step 7: 문서** — docs/decisions.md에 O-41 "Ctrl+Shift+F는 Obsidian 전체 검색에 양보(WP-25 6절 대체)", docs/RELEASE-NOTES.md 0.6.2 항목, docs/CURRENT.md 138행 문구 수정.

### Task 2: 0.6.2 릴리스
- 버전 범프(manifest/package/package-lock, qa/update.spec.ts, tools/orchestra/{pilot,update}-check.mjs, tools/release/package.mjs) → main 푸시 → docs/RELEASE-PROCESS.md대로 dist + GitHub release v0.6.2.
