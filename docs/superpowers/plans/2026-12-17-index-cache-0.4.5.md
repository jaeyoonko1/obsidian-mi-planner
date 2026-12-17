# Index cache with file stats (0.4.5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Each Codex worker does ONE task in its own worktree and does not commit.

**Goal:** On restart, skip reading files whose mtime+size match the plugin's own index snapshot, so cold-Obsidian-cache restarts reach the sidebar in about 1 s.

**Architecture:** `MI/.mi/cache/index.json` (regenerable cache, architecture.md §cache) changes from `{ [path]: fields }` to `{ "v": 2, "files": { [path]: { "mtime": number, "size": number, "fields": object } } }`. At startup, for each indexable file without Obsidian frontmatter cache, if the snapshot entry's mtime and size equal `TFile.stat`, upsert from the snapshot and do not read. Everything else follows the 0.4.4 read path unchanged.

**Tech Stack:** TypeScript strict, node:test, Playwright + Obsidian 1.13.7. No new dependencies.

**Spec:** user decision 2026-12-17 (decision card "캐시에 수정 시각 저장 (진행)"); baseline numbers in docs/CURRENT.md (0.4.4).

## Global Constraints

- Sidebar opens only after the index is complete and correct (unchanged rule).
- Files added, changed (mtime or size differs) or deleted while Obsidian was closed are detected: added/changed are read, deleted are simply absent from `getMarkdownFiles()`.
- The old format (no `"v": 2`) loads safely: it is treated as stale for skipping, still usable as the unreadable-file fallback exactly as in 0.4.4, and is rewritten as v2 by the next snapshot save.
- Snapshot content is untrusted input: an entry is used only if `mtime`/`size` are finite numbers and `fields` passes the same validation `upsert` already does; anything else means read the file.
- Security of the read path is unchanged (vault boundary, symlink rejection, 64 KB skip). Skipping a read relies on Obsidian's own stat.
- Obsidian frontmatter cache, when present, still wins over the snapshot.
- No new packages, UI text unchanged.

## Review Focus

1. A file edited outside Obsidian within the same second with the same size → mtime differs in ms on NTFS; if mtime and size are both equal, the snapshot is used (documented limit in the ADR).
2. A snapshot entry for a path whose file now has different frontmatter but equal stat → only possible with the limit in 1.
3. Corrupt/partial index.json (JSON error, wrong types) → full read path, no throw.
4. Snapshot saved while startup reads are still running → must not record stats for paths not yet indexed.
5. Rename while closed → new path has no entry → read; old entry ignored and dropped on next save.

---

### Task A (worker `cache`): snapshot v2 + startup skip + ADR

**Files:** `plugin/src/data/workspace.ts`, new `plugin/test/wp26-cache.test.ts`, `docs/decisions.md` (new section `O-35 · 시작 색인 캐시에 파일 시각·크기 저장`), `docs/architecture.md` (cache/index.json row + startup line).

- [ ] Tests first in `wp26-cache.test.ts` (fake App pattern from `test/wp24-perf.test.ts`):
  - `v2 snapshot with matching stat skips the read` — reads.length === 0 for matched files, records indexed.
  - `changed mtime or size is re-read` — those paths appear in reads, new fields win.
  - `added file without entry is read; deleted entry is ignored`.
  - `old format snapshot is stale but still the unreadable fallback` — all files read; an unreadable file is indexed from the old snapshot as in 0.4.4.
  - `corrupt snapshot falls back to reading` — invalid JSON / `files` not an object / entry with string mtime.
  - `snapshot save writes v2 with stats only for indexed paths`.
- [ ] Implement: keep `metadata` Map as is; build the saved object as v2 using `file.stat.mtime`/`size` from the indexed record's `TFile`. Load snapshot once at startup before the cold read (it is one small file). In the startup loop, a cache miss with a matching v2 entry → `upsert(file, entry.fields)` and drop it from `pendingMetadata`/`startupReads`.
- [ ] `npm run build`, `npm test` all pass; `npm run bench` before/after.

### Task B (worker `qa`): real-Obsidian restart measurement

**Files:** new `qa/perf-restart.spec.ts` only.

- [ ] Scenario (a) "plugin cache, cold Obsidian cache": create the 6,000-document vault (same generator as `qa/perf011.spec.ts` B8 cold), launch once, trust, wait for the navigator with the full index and for `MI/.mi/cache/index.json` to exist, close. Then 30 serial trials: delete Obsidian's metadata cache for that vault (the IndexedDB / cache dir in the isolated profile; find it in `qa/harness.ts` / `tools/launch-obsidian.mjs`) but keep the vault (incl. `MI/.mi/cache/index.json`), relaunch, measure `onloadToNavMs` and `launchToNavMs` exactly like perf011 (full index check: notes 5000, issues 1000), record p50/p95 with soft limit 1000.
- [ ] Verify the cache really was cold in each trial (e.g. `index:scan` detail `missing` > 5000).
- [ ] Do not run Obsidian until Claude says so; type-check only.

### Task C (Claude): measure, integrate, release 0.4.5

- [ ] Run Task B's spec on 0.4.4 (before) as soon as it exists.
- [ ] Merge Task A, rebuild, run (a) `perf-restart`, (b) `perf-warm`, (c) `perf011 -g "B8 cold"`, 30 runs each; `smoke.spec.ts`.
- [ ] Bump to 0.4.5, package, verify, commit on `wp/26-perf-cleanup`, report.
