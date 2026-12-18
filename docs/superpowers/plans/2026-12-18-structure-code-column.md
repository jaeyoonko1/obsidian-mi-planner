# Structure 코드 열 + 접힘 화살표 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the Structure view, the issue code (e.g. `T-001`) stops reserving an empty slot in the name cell and becomes its own column "코드", hidden by default and turned on in "열 · 정렬"; collapsed issues always show their disclosure arrow.

**Architecture:** Append column index 8 "코드" to `columns`/`widths` in `structureBoards.ts` (append keeps saved views' indexes valid). Rows render a code cell with a class (`mi-board-code`) instead of the `button.no` inside `.nm`. CSS targets the code cell by class (not `nth-of-type`, because the optional rank cell shifts numbering) and hides it unless the board grid shows it.

**Tech Stack:** TypeScript, esbuild, node:test (`plugin/test`), Playwright real-Obsidian QA (`qa/`).

**Spec:** user message 2026-12-18: "structure 에서 t-001 이게 기본으로 보이면서 평소엔 안보이게 되어있으니까 쓸데없이 빈자리가 있는것 같아. 저 코드도 열로 따로 빠지게, 기본 비활성화로 빼주고, 접힌 이슈는 기본적으로 옆에 화살표 보이게 해줘. 이게 열린건지 아닌건지 모르겠다"

## Global Constraints

- Column label: `코드`. Default width: 64. Hidden by default in both board view and 전체 이슈 view.
- Existing default visible columns (both `all` and non-`all`) must stay exactly as today.
- Saved views from 0.6.2 load unchanged (code column off).
- Hover language (memory "Apple hover"): quiet rounded fill only, no glow/lift/scale/border/colour change, arrow cursor. Code cell text uses `--mi-meta-fg`, same font/size as neighbouring meta cells (no monospace).
- Collapsed arrow (`.str button.tw:not(.open)`) opacity 1 always; expanded arrow keeps today's hover/focus reveal. Leaf rows keep the empty `.tw` spacer (alignment).
- The name cell no longer contains `button.no`; search by id (`[issue.id, …]` filter) still works.

## Review Focus

- Saved view with `columns` containing 7 but not 8 → code stays hidden, rank still shows. (test in Task 1)
- Saved view with 8 and custom order → code cell appears at that order in header and rows. (test in Task 1)
- Default (non-custom) grid layout with code off → no code cell visible, no leftover gap in `.nm`. (QA Task 2)
- Dark theme: collapsed arrow contrast equals other meta icons. (screenshots Task 2)
- Virtualized rows (>200) patch path (`patchRow`) still works with the new cell. (QA Task 2 existing perf/structure specs)

---

### Task 1: Column model + row/header render

**Files:**
- Modify: `plugin/src/views/structureBoards.ts` (`columns`, `widths`, `boardView` default order)
- Modify: `plugin/src/views/structure.ts` (`rowHtml`, layout block ~L236-257 incl. magic `7`/`8` lengths, column dialog)
- Modify: `plugin/src/views/structure/render.ts` (`structureMarkup` header)
- Modify: `plugin/styles/structure-boards.css`, `views.css`, `interaction.css`, `secondary.css` (drop `.no` rules that no longer apply; add `.mi-board-code` order/show; collapsed arrow always visible)
- Test: `plugin/test/boards.test.ts`

- [ ] Step 1: failing tests in `boards.test.ts`:
  - `boardView({}).columns` and `boardView({}, true).columns` equal today's values (copy from current output) and neither includes 8.
  - `columns[8] === "코드"`, `widths[8] === 64`.
  - `boardView({ columns: [3, 8, 1] }).columns` deep-equals `[0, 3, 8, 1]`.
- [ ] Step 2: `cd plugin && npm test` → new tests fail.
- [ ] Step 3: implement. Default order must be computed from an explicit list excluding 8, not `columns.slice`. Replace `length !== 7`/`=== 8` checks so "default layout" means today's defaults exactly. Header gets the code header cell inserted/removed like `.mi-board-rank`; rows render `<div class="mi-board-code meta">ID</div>` only when `view.columns.includes(8)` (so default rows have no extra node). Code cell order/show via CSS vars `--mi-board-order-8` / `--mi-board-show-8` on `.mi-board-code`.
- [ ] Step 4: `npm test`, `npx tsc --noEmit`, `npm run build` all green.

### Task 2: Real Obsidian check + screenshots

- [ ] Add to an existing Structure QA spec (`qa/consistency.spec.ts` or `qa/hover.spec.ts`): (a) default Structure has no `.str button.no` and no `.mi-board-code`; (b) collapsed `.str button.tw:not(.open)` computed opacity is `1` without hover, open one is `0`; (c) enabling 코드 in 열 · 정렬 shows header "코드" and row cells with the id.
- [ ] Run that spec plus `qa/issues.spec.ts`, `qa/structure*` related specs; save light + dark screenshots of Structure (code off, code on, a collapsed parent) to `release/screens/0.6.3/` (untracked). `git checkout -- qa/screens` afterwards.
