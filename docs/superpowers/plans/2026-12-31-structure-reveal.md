# Structure reveal and legacy boards

Goal — Reach an issue from the palette or detail with keyboard focus, and offer two Structure modes. Existing jumps persist folds and can leave a result hidden. Named boards already render their placements in tree mode. Unplaced default rows inherit original parents, unlike named rows.

1. Add failing node:test cases to the board, workspace and palette fixtures. Exercise the rendered grid with synthetic rows, hidden branches, filters, grouping and a virtual jump.
2. In plugin/src/data/workspace.ts and store.ts, copy nonempty legacy placements at startup, before views save state. Use a stable destination per source, exclusive creation and a unique name. Keep originals, preserve membership and inherited positions, report damaged input once. Normalize old modes in views/structureBoards.ts and remove the third mode in views/structure.ts and structure/menu.ts.
3. Route palette Ctrl+Enter and inspector More through host.ts to Structure. Reuse the live grid and its scroll and fill helpers. Keep reveal folds and completed visibility transient. Protect inline edits and handle missing members. Update the Korean docs and add isolated light/dark QA using qa/structure-search.spec.ts as the model.
4. Bundle and run individual test files with esbuild and node --test. Finish in plugin/ with npx tsc --noEmit, npm run build and npm test once. Owner runs Obsidian QA.

Risks — Racing windows, partial copies, focus loss and virtual row reuse. Roll back code while retaining all source and copied boards. No API, DB, deployment, dependency, version or issue Markdown changes. No commits or app launch.
