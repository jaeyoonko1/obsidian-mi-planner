# Vault backup implementation plan

**Goal** — Restore exact bytes after a stopped backup without losing newer work.
**Architecture** — Existing per-save archives protect edits but share the vault disk. Add a local content-indexed mirror, a per-device scheduler and a store-serialized restore. No server, DB, migration, build or deployment changes.
**Tech stack** — Strict TypeScript, Node filesystem, DOM, node:test and existing Playwright harness.
**Spec** — Approved 2026-12-31 vault backup design, three local mockups and safe-editing R1–R6. Supersedes the older 0.3 review scope for this assignment.

1. [x] In plugin/test first model blocked files, crash boundaries, moves, big files and eight seeded 60-day runs. Implement plugin/src/backup engine with injectable disk, staged copies, synced list publication, verification and conservative pruning.
2. [x] Test scheduling and folder isolation. Wire editor flush, idle gate, one writer, shutdown and local settings through main.ts.
3. [x] Test archive eligibility and settings states. Mount 백업 before 자료와 업데이트 in settings.ts. Count and confirm before idle trash.
4. [x] Test stale/dirty restore and undo. Connect data/store.ts, data/workspace.ts and contract.ts. Share views/history.ts comparison with date picker, byte restore and new-folder export.
5. [x] Write qa/vault-backup.spec.ts for owner-run isolated dark/light desktop checks. Document format and limits.

**Validation** — Bundle each changed test alone with existing esbuild and run node --test. Finally run npx tsc --noEmit, npm run build and npm test once in plugin.
**Review focus** — Unpublished moves, corrupt retained dates, path escape, external edits and accidental cleanup.
**Rollback** — Disable scheduling and remove the integration hooks. Leave existing backups and archive copies intact. No whole-vault overwrite, network service, version change, commit or local app launch.
