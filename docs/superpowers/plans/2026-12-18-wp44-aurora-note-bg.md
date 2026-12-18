# WP-44 Aurora note background (plan)

Owner request (2026-12-18): in the MI Aurora theme the note page background is gray. Make it a clean sheet.

## Finding
- Light Aurora paints `.app-container` with `--bg` (#f3f5f9) and the main MI leaves are transparent, so the MI note page (the view that holds `.le` line editor, breadcrumb, title, ribbon toolbar, body) shows gray. The toolbar card is `--panel` (#fff), so it floats as a white card on gray.
- Dark Aurora note page is `--bg` (#02040a) with glow: near-black, not gray. Keep dark as is.
- Failing check: `qa/aurora-note-bg.spec.ts` (light expects opaque background with min channel >= 252; currently 243).

## Change
1. Light Aurora only, MI note page only: give the note view's main content surface `--panel` (white) via a token, covering the whole main leaf area of that view (no gray strip at edges, no gray around the toolbar). Other MI views (오늘, 구조, 이슈, 칸반…) and Graphite stay unchanged.
2. Prefer the theme/plugin token path already used (`plugin/styles/aurora.css` inside `@container style(--mi-aurora: 1)`, or `theme/MI Aurora/theme.css`). No hardcoded colors outside the palette definitions.
3. Native Obsidian markdown editor in light Aurora should also be white (`--background-primary` for the markdown leaf), if it can be done without changing other surfaces; otherwise leave it.
4. Keep the toolbar card readable on white (its existing border/shadow).

## Verify
- `npm test` in plugin/, `npm run build`.
- `npx playwright test aurora-note-bg` (light + dark) from plugin/ with OBSIDIAN_EXE set; screenshots in qa/screens/WP-44/note-{light,dark}-after.png.
- `npx playwright test aurora theme` regression; compare failures against known pre-existing ones (aurora "calendar · mini home", renderer "illegal access").
