# Folded editing

Only visible rows can be edited. Resolve both selection ends against the current
fold plan, including saved positions, replay and outside refresh. A hidden point
lands at the end of its visible owner. Explicit jumps reveal their destination.

* Text, IME, inline style and single-line paste stay on the visible line.
  Enter and Shift+Enter at its end insert a sibling after the complete block
  (same heading level, UX §4). At the start insert above. A split in the middle
  reveals the children so the new text stays visible.
* A join, range replacement, cut, format, list change, indentation, structural
  paste or partial move that reaches hidden rows reveals the affected folds and stops.
  Keep the selection and explain how to retry. A second command can then change
  what is visible. Select All reveals first, so replacement and undo are explicit.
  Alt+Up/Down swaps a complete folded branch as one object. Drag across a
  boundary reveals first. If any edit, replay or external refresh would hide a
  previously visible row or the replay caret, open its enclosing folds. Only
  explicit collapse projects a hidden caret to the end of the visible owner. Never include hidden text in a silent cut.
* Track live folds by row identity, remap on replay and refresh, and refresh
  saved keys after owner edits. Prefer an open branch to guessing an identity.

1. Reproduce both join directions, selection damage and stale fold keys with
   synthetic Chromium fixtures. Compare complete Markdown including siblings.
2. Centralize visibility and edit bounds in the line editor, including pointer,
   clipboard and composition paths. Check movement, history and column isolation.
3. Run the focused browser file, then plugin type check, build and unit tests.
   Leave the ten Obsidian cases for the owner. No file format or service changes.
   Rollback consists of reverting the scoped editor and test changes.
