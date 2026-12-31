# Safe editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement your own part task by task.

**Goal:** A key, a click or an undo never changes text the user is not looking at, and nothing typed is lost without a word. Prove it with thousands of random operations before the next evaluation round.

**Architecture:** First a seeded random test that knows the rules and runs in the real app. Then the rules for caret, focus, undo and saving move into one place each, one screen at a time, with the random test and the existing tests staying green after every step. No rewrite.

**Tech Stack:** TypeScript strict, plain DOM, node:test, Playwright against real Obsidian. No new packages.

**Spec:** the findings of evaluation rounds 1 to 5 and the diagnosis below.

## Diagnosis (checked against the source, 0.8.20)

Causes of the 6 point cap in rounds 1, 2, 4 and 5:

| Round | What happened | Rule that was missing |
| :--- | :--- | :--- |
| 1 | a draft kept after a conflict was gone after a restart | saving: a draft lives until its text is on disk or the user drops it |
| 1 | an outside title change was replaced without a word | saving: compare with the text the edit started from |
| 2 | text shown as saved vanished from the journal | saving: "saved" means read back from disk |
| 2 | a line was deleted in the other pane of a split | caret: only the focused editor takes a key |
| 2 | editing a line inside a quote broke lists | Markdown writer, not caret or undo |
| 4 | Shift+Tab in the detail typed into the note behind it | focus: a window keeps its focus |
| 4 | undo on another screen changed a note nobody saw | undo: scope is what is visible |
| 5 | Delete after a picture removed the first letter | caret: no valid caret, no change |
| 5 | an undone Plan value came back | undo: one history |

Eight of nine are caret, focus, undo or saving. These rules live today in: caret writes in 12 files outside the PPT editor (`editor/LineEditor.ts`, `columnEditor.ts`, `selection.ts`, `lineEditor/caret.ts`, `host.ts`, `views/journalDays.ts`, `week.ts`, `palette.ts` and others); about 250 `focus()` calls; undo called from 11 places, of which `views/structure.ts`, `views/evaluation.ts`, `views/structure/dialogs.ts` and `ui/undoToast.ts` pass no scope; saving in `editor/save.ts`, `columnSession.ts`, `data/store.ts`, `data/plans.ts` and the title and field editors of each screen.

## Global Constraints

- AGENTS.md rules, all of them, and the user's verification policy in it. UI text Korean and short. Deletion to trash. Synthetic data only.
- No new features. Behaviour the user sees stays the same unless it breaks one of the rules below.
- Never loosen a rule, a timeout or an assertion to get a pass. A rule that turns out to be wrong is changed in this file, with the reason.
- Do not edit the files of the issue detail branch until it is merged: `views/inspector.ts`, `views/panelPopover.ts`, `styles/panel.css`, `styles/issue-inline.css`, `styles/board-nav.css`.

## The rules (checked after every operation)

- **R1 visible:** an operation changes only files shown on screen or named by the operation. In the shown text, only the lines holding the selection, or lines the operation names, change.
- **R2 undo:** undo until nothing is left gives back every file byte for byte, except text written from outside meanwhile, which stays. Redo gives the edited text again.
- **R3 same text:** within 4 s without input, the text on screen equals the text on disk, or the screen says it is not saved and a draft holds the text.
- **R4 loud:** when saving stops, or something is refused or left out, the screen says so. No error in the console.
- **R5 keyboard:** after every operation the focus is on something visible, and a letter typed there goes there or nowhere.
- **R6 nothing lost:** a letter accepted by the screen is on disk, in the draft, in the trash or in the archive after a normal close, a reload, and a killed app.

## Review Focus

- The focused row is redrawn (outside change, task state, table, picture) between keydown and input.
- The same note in two panes, and in a pane plus the issue detail or a hover preview.
- Undo right after a screen change, from a toast, from a hidden tab, and while a save is running.
- Composition running when the tab, day or window changes.
- A file renamed, moved or deleted from outside while its editor holds unsaved text.

## Part 1: random operations (first)

**Files:** create `qa/fuzz/model.ts` (rules and expected state), `qa/fuzz/operations.ts` (weighted operations per screen), `qa/fuzz/run.ts` (`runFuzz(options: { page; context; vault; seed: number; steps: number; screens?: Screen[]; log }): Promise<Result>`), `qa/fuzz.spec.ts`, and a lab script that calls the same `runFuzz`. Test the generator and the rules with `node:test` in `plugin/test/fuzz-model.test.ts`.

- [ ] 1.1 Seeded generator: the same seed gives the same operations, sizes and waits. The log holds one line per operation: number, screen, operation, target, keys, wait. A failure writes seed, step, rule, files before and after, a screenshot, and the shortest prefix that still fails (halve, then drop single steps; at most 12 replays).
- [ ] 1.2 Screens: note (plain, two columns, plain table, Excel table, code, picture, PPT card, quote, callout, fold), journal day, week, month panel, issue table, issue detail, kanban, structure (three views), Plan, finder, split panes.
- [ ] 1.3 Operations: letters, Korean text, composition through CDP, Enter, Backspace, Delete, arrows, Home, End, selection with Shift, Tab, Shift+Tab, Esc, the documented shortcuts, click, double click, right click and a menu entry, drag, paste through a synthetic paste event, undo, redo, screen change, tab open and close, split, outside edit, outside rename, outside delete, two operations with no wait between them, reload.
- [ ] 1.4 The rules R1 to R6 as code. Before trusting them, prove each can fail: run against the 0.8.17 build and show that seeds find the picture Delete and the Plan undo; and in unit tests give each rule one bad state.
- [ ] 1.5 Fixed cases: every blocker and every 큼 of rounds 1 to 5 as a short list of the same operations, in `qa/fuzz/known.ts`, run first. Where a spec already covers one, name it instead.
- [ ] 1.6 Run 5,000 steps over at least 25 seeds. Report each different failure once: seed, shortest steps, rule, suspected cause with file and line. Do not fix product code in this part.

## Part 2: one place per rule

One screen at a time, in this order: note, columns and tables, journal, issue fields and detail, kanban and structure, Plan. After each: related specs, the fixed cases and 1,000 random steps.

- [ ] 2.1 Caret: `editor/selection.ts` is the only place that reads or writes the caret of a note or journal. It answers "which row and offset, or none". Every key, paste and command asks it. None means no change.
- [ ] 2.2 Focus: one helper says who holds the keyboard (dialog, menu, detail, editor, list, nothing) and gives focus back after a redraw or a close. Key handlers ask it instead of looking at the DOM on their own.
- [ ] 2.3 Undo: one entry point with a scope that must be passed (the visible file, or the list action on screen). A call with no scope does not compile. It says what it undid.
- [ ] 2.4 Saving: one write path for text and fields, with the base text, the read-back, the draft and the "not saved" state. Screens keep their timing, not their own rules.

Known duplicates to fold in on the way (0.8.19 line numbers): the same `leave()` in `editor/columnEditor.ts:591`, `editor/LineEditor.ts:1413`, `views/plan.ts:1077`; the same `report()` in `views/journal.ts:27`, `views/tasks.ts:61`, `views/week.ts:17`; the same state save and restore in `host.ts:392` and `host.ts:476`; the same object check in `data/workspace.ts:43` and `core/markdown/excelBlock.ts:9`; the unused type `JournalPeriod` in `views/journalContract.ts`.

## Part 3: after the data is quiet

UX and UI findings grouped by screen, screen changes above 80 ms, and an app left open for hours, measured with the app really left open. Its plan is written then, from the findings that are left.

## Gate for evaluation round 6

- 20,000 random steps over at least 100 new seeds on the release build with no failure of R1 to R6, and all fixed cases pass.
- The new issue detail is merged and included in the random screens.
- The speed bench (`일지` and `할 일`, 50 clicks per build, alternating 0.8.13, the last release, and the new build) is run and written down.
- The report of round 6 has two separate parts: a recheck of the old findings, and the score of a tester who has not seen them. The caps and the rubric stay as they are.
