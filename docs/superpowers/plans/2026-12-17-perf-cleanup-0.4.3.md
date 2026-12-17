# WP-26 Performance + Cleanup (0.4.3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement your assigned task. Steps use checkbox (`- [ ]`) syntax for tracking. Each Codex worker executes exactly ONE task below, in its own git worktree, and does not commit (Claude commits).

**Goal:** Make MI-Planner load and refresh faster and remove dead/duplicated code, with zero user-visible behavior change, shipped as 0.4.3.

**Architecture:** Three independent workers on disjoint file sets (perf in data layer + build; dead-code cleanup across the rest; mechanical split of the two oversized files). Claude merges into `wp/26-perf-cleanup`, verifies, bumps version, packages.

**Tech Stack:** TypeScript 5.9 strict, esbuild 0.25, node:test, Obsidian 1.16 typings. No new dependencies (AGENTS.md, O-16).

**Spec:** user request 2026-12-17 "/superpower 성능 최적화, /ponytail 코드 정리"; constraints from AGENTS.md; open perf items in `docs/change-requests/CR-026-*.md` and `docs/review/0.4.0.md`.

## Evidence (baseline at 4a078fd, measured 2026-12-17)

- Bundle `dist/main.js` = 1,432,528 B, **not minified**; source inputs 1.49 MB (largest: structure.ts 80 KB, LineEditor.ts 70 KB, paste-html.js 60 KB, eval-board.js 58 KB, html-named-references.js 54 KB). Obsidian parses the whole file at plugin load.
- 0.4.0 review: 6k-doc start p95 ≈ 10.2 s (target 1 s); first Structure 170 ms (150); 1k-line journal input 33.5 ms (16); Plan open/scroll 149.7 / 29.3 ms (100 / 16.7).
- Startup index (`src/data/workspace.ts`): full `getMarkdownFiles()` scan, then cold fallback reads in fixed 128-wide `Promise.all` batches (one slow file stalls each batch) after `coldIndex` (only used for ≥ 512 misses); `upsert` rebuilds strings and does `Object.entries(...).filter` per issue; `forget` + product rename loops over all plans per product.
- `sha256` of full document text on every store write and every `metadataCache 'changed'` event (`workspace.ts:72,233`).
- `tsc --noUnusedLocals --noUnusedParameters`: 2 errors (`src/views/plan.ts` unused `Plan`, `Column`). No linter configured; tsc is the lint gate.
- Unit tests: 181 pass, 0 fail, ~4 s.

## Global Constraints

- No behavior change: shortcuts, Ctrl+F find/replace, Ctrl+K, image cut/delete/drag, `[[` fuzzy suggest (recent-first), collapse-all, note icons, saving/conflict rules all keep working; all existing tests stay green unmodified (a test may be edited only if it imports a symbol that moved, and only its import line).
- File formats (architecture ch. 3–4, including `MI/.mi/cache/index.json`) do not change.
- No new packages; no network code; UI strings stay Korean, identifiers/comments English; `src/core/**` never imports `obsidian`.
- Workers do not run `git commit`/`git add` (sandbox cannot write `.git`); they leave a working-tree diff plus a report.
- Each worker touches ONLY the files its task lists.

## Review Focus

1. Cold vault where Obsidian's metadataCache is empty for most of 6k files → index must still contain every record exactly once (no duplicates, none missing).
2. File renamed/deleted while startup reads are in flight → no ghost record, no throw.
3. Minified bundle → `performance.mark` names, error messages and the `mi:sample` fixture still present; Obsidian still loads `main.js` (CJS, `obsidian` external).
4. Moved code in a file split → `this`/closure captures unchanged; event listeners still removed on unload.
5. Removed "unused" export that is actually reached via string lookup (command ids, `ribbonCommands`, dynamic `import`) → must not be removed.

---

### Task 1 (worker `perf`): Build minification + startup index throughput

**Files:**
- Modify: `plugin/esbuild.config.mjs`, `plugin/src/data/workspace.ts`, `plugin/src/data/coldIndex.ts`, `plugin/package.json` (scripts only)
- Create: `plugin/test/bench/startup.bench.ts`, `plugin/test/wp26-perf.test.ts`

**Interfaces:**
- Produces: `npm run bench` → prints JSON `{ bundleBytes, warmIndexMs, coldIndexMs, files: 6000 }` (median of 5 runs each).
- `createWorkspaceData` signature unchanged.

- [ ] **Step 1: Write the bench before touching code.** `startup.bench.ts` builds a fake `App` (pattern from `test/wp24-perf.test.ts`) with 6,000 indexable notes/issues/plans under `MI/`; warm = every file has `metadataCache` frontmatter; cold = none has it and `vault.adapter.read`/`coldIndex` reads return synthetic frontmatter text. Add `"bench": "node esbuild.config.mjs --bench"` (bundle the bench like `--test`, then run it). Record the **baseline** numbers in the report.
- [ ] **Step 2: Failing test** `test/wp26-perf.test.ts`: `test('cold startup indexes 2000 uncached files exactly once with a rename mid-flight')` — assert `issues.size + notes.size === 2000 - 1`, the renamed file appears under its new path only, and no duplicate ids. Run `npm test` — it should pass or fail for a real reason; if it already passes, keep it as a guard.
- [ ] **Step 3: Production minify.** In the non-test, non-watch build set `minify: true`, `legalComments: 'none'`, `keepNames: true` (keeps class/function names in stack traces). Watch and test builds stay unminified.
- [ ] **Step 4: Startup fallback.** Replace the fixed 128-wide `Promise.all` batch loop in `workspace.ts` with the same refill-slot pool used by `coldIndex` (concurrency 128); in `upsert` avoid repeated `normalize('NFC').toLowerCase()` on the same string and the per-issue `Object.entries` when no `f_` key exists; make product-name propagation O(plans for that product) via a `Map<productId, Set<planId>>` kept in sync in `upsert`/`forget`.
- [ ] **Step 5: Hash cost.** Skip `sha256` in the `metadataCache 'changed'` handler when `seenContent` has no entry for the path (already the common case); compute it lazily only when a comparison is needed. Do not change semantics of the echo-suppression.
- [ ] **Step 6:** Profile the cold bench (`node --cpu-prof`) and fix at most two further hot spots inside the listed files only; note each with before/after ms.
- [ ] **Step 7: Verify.** `npm run build` (includes tsc), `npm test` (181 + new all pass), `npm run bench`. Report baseline vs after for all numbers.

### Task 2 (worker `clean`): Dead code, unused symbols, duplication

**Files:** any file under `plugin/src/**` EXCEPT `src/data/workspace.ts`, `src/data/coldIndex.ts`, `src/views/structure.ts`, `src/editor/LineEditor.ts`, and new files created by Task 3 (`src/views/structure/**`, `src/editor/lineEditor/**`). Tests under `plugin/test/**` only for import-line fixes.

- [ ] **Step 1:** Make `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` report 0 errors in your files (fix `plan.ts` `Plan`, `Column`); prefix intentionally unused parameters with `_`.
- [ ] **Step 2:** Find exported symbols with no importer anywhere in `src/` or `test/` (write a throwaway script with the TypeScript compiler API in the scratch dir, not committed). Remove those that are not reached by string/dynamic lookup (Review Focus 5). Delete files that become empty.
- [ ] **Step 3:** Collapse exact or near-exact duplicated helpers (same body in ≥ 2 files, e.g. string/escape/date helpers) into one existing module in `src/util/` or `src/core/`; keep `core` obsidian-free.
- [ ] **Step 4:** Remove commented-out code blocks and stale `TODO`s that refer to finished WPs. Do not rename public identifiers or change UI text.
- [ ] **Step 5: Verify.** `npm run build`, `npm test` all pass; report lines removed (`git diff --stat`), files touched, list of removed exports.

### Task 3 (worker `split`): Mechanical split of the two oversized files

**Files:** `plugin/src/views/structure.ts` (1,477 lines), `plugin/src/editor/LineEditor.ts` (1,425 lines); create `plugin/src/views/structure/*.ts`, `plugin/src/editor/lineEditor/*.ts`.

- [ ] **Step 1:** Move self-contained pure helpers and render-template functions (no closure over the main factory's mutable state) into 2–4 focused modules per file, grouped by responsibility (e.g. `structure/render.ts`, `structure/drag.ts`, `lineEditor/links.ts`, `lineEditor/images.ts`). The original file keeps its existing exports (re-export if needed) so no importer changes.
- [ ] **Step 2:** Code is moved, not rewritten: identical statements, identical order of side effects, identical listener registration/cleanup.
- [ ] **Step 3:** Target: each original file under ~900 lines. Stop earlier rather than move closure-heavy code.
- [ ] **Step 4: Verify.** `npm run build`, `npm test` pass; report new line counts per file.

### Task 4 (Claude): Integrate, verify, release 0.4.3

- [ ] Merge `wp/26-perf`, `wp/26-clean`, `wp/26-split` into `wp/26-perf-cleanup`; resolve conflicts.
- [ ] `npm run build`, `npm test`, `tsc --noUnusedLocals --noUnusedParameters`, `npm run bench`; read the combined diff for behavior changes.
- [ ] Bump `plugin/package.json` + `plugin/manifest.json` (+ release metadata if versioned) to 0.4.3; `node tools/build-release.mjs`; check the zip lists the same 26 entries as 0.4.2.
- [ ] Commit `[WP-26] 0.4.3 성능 최적화와 코드 정리`; update `docs/CURRENT.md`/`WORKLOG.md`.

---

## Addendum (0.4.4): real-Obsidian cold start

**Evidence (0.4.3, perf011 B8 cold, 30 runs, Obsidian 1.13.7, blur on):** onload→nav p50 7,908 / p95 10,286 ms (target p95 ≤ 1,000). Timeline: `index:scan` finds 5,997 of 6,000 files without Obsidian frontmatter cache; `index:parallel` (`coldIndex`, node fs `realpath`+`readFile`, 384 in flight) takes ~9.8 s of the ~9.9 s `createData`. Few long tasks, so the main thread is mostly idle. The same reads in plain node on the same PC take ~1.1 s, freshly written files included (antivirus first-read cost ruled out). Meanwhile Obsidian's own metadata cache barely advances (reconcile pending 5,996 → 5,983 over 10 s), which points to contention between the two readers in the renderer, not raw disk speed.

### Task 5 (worker `cold`): diagnose and fix the cold-index read path

**Files:** `plugin/src/data/coldIndex.ts`, `plugin/src/data/workspace.ts` (startup section only), new unit test `plugin/test/wp26-cold.test.ts`; diagnostics only under `qa/` scratch output (no committed spec changes except optional new `qa/perf-cold-probe.spec.ts`).

**Constraints:** the index must still be complete before the sidebar renders (decision: 색인 완료 전에 화면을 열지 않는다); the vault-path/symlink safety checks keep the same guarantee; no file-format change; no new dependency.

- [ ] Step 1: Profile one cold startup in real Obsidian (CDP `Profiler` and/or `performance` marks around each phase). Find out where the 9.8 s goes: libuv threadpool queueing, `realpath`, promise/microtask scheduling, contention with Obsidian's own reads, or the console/diagnostic path.
- [ ] Step 2: Try the candidates with real-Obsidian numbers (5 runs each is enough for screening): lower in-flight count (8/16/32); one `realpath` per directory instead of per file, keeping an equivalent symlink check; header-only reads (`open` + one `read` of ≤ 4 KB); a `worker_threads` reader if Electron allows it; reading from Obsidian's adapter instead.
- [ ] Step 3: Implement the best candidate. Unit-test the security guarantees (symlinked file or path outside the vault is still rejected; a file > 64 KB is still skipped).
- [ ] Step 4: `npm run build`, `npm test`, then full `perf011 -g "B8 cold"` (30 runs) and `qa/perf-warm.spec.ts`; report p50/p95 before and after.
