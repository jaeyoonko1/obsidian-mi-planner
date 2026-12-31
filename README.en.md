# MI-Planner for Obsidian

Manage issues, journals, notes, and product plans in your Obsidian vault, and open and edit PowerPoint files in a tab.

![Dark Kanban board with status columns, issue cards, and quick filters](design/screens/08-칸반-다크.png)

[한국어](README.md) · **English** · [Install](#install) · [PowerPoint](#open-and-edit-powerpoint-files) · [Screenshots](#screenshots) · [FAQ](#faq)

## Install

On Windows, open your vault once in [Obsidian](https://obsidian.md) 1.7.2 or later, then close Obsidian.

### Method 1. Install from a ZIP (no Git required, recommended)

1. Download `MI-Planner-<version>.zip` from **Assets** on the [latest release page](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest).
2. Right-click the ZIP, choose **Extract All**, and extract it outside your vault.
3. Double-click `install.cmd` in the extracted folder. If a blue Windows prompt appears, choose **More info** and then **Run anyway** if you trust the file. Enter your vault number and press **Enter**.
4. Reopen the same vault. In **Settings → Community plugins**, turn on community plugins and enable **MI-Planner**.

On a company network, download the ZIP in your browser. The installer needs no further downloads.

### Method 2. Install with one Git command

With [Git for Windows](https://git-scm.com/download/win), you can get update notifications and install updates inside Obsidian.

If you installed from a ZIP, keep updating by ZIP. The existing plugin folder will cause `git clone` to fail.

Open your vault folder in File Explorer. Type `cmd` in the address bar and press **Enter**. Run this command, then follow step 4 of Method 1.

```cmd
git clone -b dist https://github.com/jaeyoonko1/obsidian-mi-planner .obsidian/plugins/mi-planner
```

### Update

- **ZIP** · Close Obsidian and repeat Method 1 with the latest ZIP. Your settings are preserved.
- **Git** · Click the status bar notification and choose **지금 업데이트** (Update now). To update manually, double-click `.obsidian/plugins/mi-planner/update.cmd` or run this command in the vault folder.

```cmd
git -C .obsidian/plugins/mi-planner fetch --no-tags origin +refs/heads/dist:refs/remotes/origin/dist && git -C .obsidian/plugins/mi-planner merge --ff-only origin/dist
```

After a manual update, turn **MI-Planner** off and back on in **Settings → Community plugins**. MI Aurora and MI Graphite are installed automatically. Your selected theme stays the same.

<details>
<summary>See each step in pictures</summary>

**Before you start** · Install [Obsidian](https://obsidian.md) for Windows (1.7.2 or later). A vault is a folder where Obsidian keeps your notes. If this is your first time, create a new vault, give it a name and choose where to save it. Open it once, then close Obsidian.

**1. On the [GitHub release page](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest), click `MI-Planner-<version>.zip` under Assets.** The picture shows an earlier release with a different file outlined in red.

![GitHub Assets for an earlier release](docs/assets/install/release-page.png)

**2. Extract the ZIP and double-click `install.cmd`.** If you can’t find the ZIP, press **Ctrl+J** in your browser and click **Show in folder** next to it. Choose **Extract All**, then run `install.cmd` in the extracted folder to open a black window like this one.

![The installer lists two vaults, My Notes and School](docs/assets/install/console-pick.png)

**3. Type the number.** For **My Notes** in the picture above, type `1` and press **Enter**. Wait for **Installation complete**, then press any key to close the window.

![The installer shows Installation complete after choosing 1](docs/assets/install/console-done.png)

**4. Turn on the plugin in Obsidian.** Reopen the same vault. If Obsidian asks whether you trust the author, click **Trust author and enable plugins** only if you created the vault and trust the plugins in it.

Click the gear (**Settings**) at the bottom left, then **Community plugins**. Click **Exit Restricted mode** if you see it. If you already see your installed plugins, skip to the next picture.

![Exit Restricted mode highlighted in Community plugins settings](docs/assets/install/obsidian-restricted-en.png)

Find **MI-Planner** under **Installed plugins**. If the switch is already on the right as shown below, you’re done.

![The MI-Planner switch is on in the installed plugins list](docs/assets/install/obsidian-enable-en.png)

</details>

<details>
<summary>Common problems</summary>

- **“배포 버전이 일치하지 않습니다. ZIP을 다시 푸세요.”** If your old installation folder contains `Start.cmd`, skip its `Update.cmd`. Run `install.cmd` from the latest ZIP in Method 1 and select the vault you use.
- **Seeing 403 or `authenticationrequired` on a company network?** Use your browser to download `MI-Planner-<version>.zip` from the [latest release](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest), extract it and double-click `install.cmd`. The extracted installer needs no further downloads.
- **No vault list?** Open your vault once in Obsidian and close the app. Running `install.cmd` inside a vault installs there automatically. Extract the ZIP outside the vault to choose from the list.
- **Typed the wrong number?** Before pressing Enter, use Backspace. If the number wasn’t listed, close the window and try again. If you installed in another vault, turn off MI-Planner there and run the installer again for the right vault.
- **Obsidian was still open?** Close all Obsidian windows. If installation finished, reopen the same vault. If you saw an error, run the installer again.
- **Blocked on a work PC?** Leave the security settings in place and ask your IT team whether installation is allowed.

</details>

<details>
<summary>Other installation methods (PowerShell · manual)</summary>

Close Obsidian and choose one method below. Run commands in the vault folder that contains `.obsidian`. After installing, follow step 4 above.

**PowerShell**

Your company network may block these commands. If so, use the ZIP method above.

```powershell
irm https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.ps1 | iex
```

**Command Prompt (cmd)**

```cmd
powershell -NoProfile -ExecutionPolicy Bypass -c "irm https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.ps1 | iex"
```

**Manual installation** · Download `main.js`, `manifest.json` and `styles.css` from the [same release](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest). Create `.obsidian/plugins/mi-planner/` inside your vault and put all three files directly in it.

</details>

<details>
<summary>What the script does</summary>

The PowerShell and Command Prompt commands download and run [install.ps1](install.ps1). [install.cmd](install.cmd) uses a local `install.ps1` if one is in the same folder. Only run files from a source you trust.

The script uses the plugin and MI Aurora theme from the extracted folder. Online installs download them from the latest GitHub release. Both methods verify SHA-256 checksums against `checksums.txt` before installing. This check does not authenticate the installer itself. Updates keep your plugin settings and back up the previous plugin and theme in `.obsidian/plugins/.mi-planner-backup-*`.

</details>

## Open and edit PowerPoint files

![A slide preview in an MI note and the same presentation open for editing in the right pane](design/screens/12-PPT-라이트.png)

You can open and edit `.pptx` files without installing PowerPoint.

1. Drop a `.pptx` file from your PC into a note. **원본에 링크만 연결** links to the original file. **노트에 복사하고 링크 연결** copies the deck and shows its first slide in the note. **노트에 복사하고 하위 PPT로 만들기** adds a child presentation and leaves the note body unchanged. To choose the folder yourself, drop the file in Obsidian’s file explorer.
2. For a presentation already in your vault, type `[[` in a note and pick it. A line with only `[[주간 보고.pptx]]` shows the first slide, and `[[주간 보고.pptx#3]]` shows slide 3. Click the card to open that slide.
3. Edit text, shapes, pictures, tables, and equations. Press **Ctrl+S** to save. Before the first save, MI-Planner backs up the original in `MI/보관/`.
4. Copy and paste slides and shapes between the editor and PowerPoint. Copy a range in Excel and paste it as a table.
5. To create one, choose **하위 페이지 추가** (Add child page) in the note tree and pick **PPT** as the type. You choose the folder. **새 프레젠테이션** (New presentation) in **Ctrl+P** opens the same dialog. To use a `.potx` file in your vault, choose **템플릿으로 새로 만들기** (New from template).
6. To present, open the **보기** (View) tab and choose **처음부터** (From beginning). The same tab exports the presentation as **PDF** or the current slide as **PNG**.

The editor cannot open legacy `.ppt` files or files protected by a password or DRM in a tab. When you drop a protected file on a note, you can link to it, or let PowerPoint save a copy if your company’s protection policy allows it. To disable it, turn off **프레젠테이션 편집기** (Presentation editor) in MI-Planner settings, then turn the plugin off and back on.

## Features

- **Jira-style issue search** — Basic filters, JQL-style advanced queries, saved filters, sorting, and bulk editing of selected issues.
- **Kanban** — Status columns, work-in-progress (WIP) warnings, swimlanes, quick filters, and drag or keyboard moves.
- **Inline issue creation** — Use **+ 이슈 만들기** (Create issue) in lists, on boards, and in details, or **이슈 추가** (Add issue) in Structure. Create child issues in details and organize issues with assignees and labels.
- **Day, week, and month journal** — Switch views on one page. Turn a journal line into a task and manage planned dates and deadlines separately.
- **HTML and file drop** — Drop HTML, PPT, or PDF files from Windows Explorer anywhere in the note tree. HTML fills the tab and keeps the values it saves.
- **Structure** — View the same issues on multiple boards using hierarchies, groupings, or manual placement.
- **Product Plans and Steps** — Preview and import Excel data, edit steps in a table, and see their linked issues.
- **Note editor** — Manage child notes, images, formatting, and links. The `[[` link suggestions and **Ctrl+F** results update during Korean IME composition.
- **Link an issue from a note** — Press **Alt+I** or click **+ 이슈 연결** (Link issue) below the title. Search for an issue or press **Enter** to create one with the note’s title. Type `/이슈` to insert just a reference. Moving the note to the trash keeps the issue.
- **[PowerPoint editing](#open-and-edit-powerpoint-files)** — Open a presentation from a note, edit slides, and export to PDF or PNG.
- **Search palette** — Press **Ctrl+K** or **Ctrl+Space** to find issues, notes, and steps.
- **Recent notes** — Leave the search box empty to see recently opened or edited notes and journal days below commands. The current document is omitted. Choose 5, 10, or 20 entries per device.
- **Appearance** — Adjust text and control size with density and choose compact, normal, or wide line spacing. Set the row height of the note list and journal as a number. Views share one font and use macOS-style hover effects and transitions.
- **New version notices** — Git installs show updates in the status bar and apply them with the **업데이트** (Update) button in plugin settings.

## Screenshots

Every screenshot was captured in Obsidian using synthetic DEMO data.

| Issue search | Product Plan |
| :--- | :--- |
| ![Advanced query and issue results table](design/screens/09-이슈검색-라이트.png) | ![Step table and details](design/screens/03-제품Plan-다크.png) |
| **Today** | **Weekly journal** |
| ![Today's journal and tasks](design/screens/05-오늘-라이트.png) | ![Journal and plans by weekday](design/screens/07-주간-다크.png) |
| **Structure** | **Notes** |
| ![Issue hierarchy and details](design/screens/02-구조-다크.png) | ![Note editor with formatting and a table](design/screens/04-노트-다크.png) |

## Using the journal

| Weekdays across | Weekdays down |
| :--- | :--- |
| ![Monthly journal with weekdays across the top and today's entries](design/screens/10-월간가로-다크.png) | ![Monthly journal with weekdays on the left and the day panel open](design/screens/11-월간세로-라이트.png) |

1. **Switch views** — Open **Journal (일지)** in the sidebar and use `일 | 주 | 월` (day, week, month) at the top, or `Alt+1`, `Alt+2`, `Alt+3`. `PageUp` and `PageDown` move by one period. `T` returns to today. While editing, use `Alt+PageUp` or `Alt+PageDown` to change dates. Cycle line marks with `Ctrl+1`. In notes, `Alt+1` also cycles marks.
2. **Switch layouts** — In the month view, weekdays start across the top. Press `V` to put them on the left. The journal remembers your choice. Hiding weekends also affects the week view.
3. **Read and write** — Select a day to open a panel you can type in right away. Double-click to open the day view. `Esc` saves and closes. If saving fails, the draft stays open.
4. **Make a task** — Right-click a line and choose **할 일로 만들기**, or press `Ctrl+Shift+Enter`.
5. **Move plans** — Drag a task to another day. Its planned date and linked journal line move. Its deadline stays. Use undo to restore it.

## Advanced search examples

Open **이슈 → 이슈 검색 → 고급** (Issues → Issue search → Advanced) and run one query at a time.

| Find issues | Query |
| :--- | :--- |
| To-do or in-progress issues due on or after Monday of this week | `status IN (todo, doing) AND due >= startOfWeek() ORDER BY due ASC` |
| Issues assigned to you with ‘검토’ (review) in the title | `assignee = currentUser() AND title ~ "검토"` |
| Unfinished issues past their deadlines | `status != done AND due < now() ORDER BY due ASC` |

- **Operators** — `=`, `!=`, `IN`, text contains `~`, date comparisons `<`, `<=`, `>`, `>=`, `AND`, `OR`, `NOT`, parentheses, and `ORDER BY … ASC/DESC`.
- **Functions** — Assignee and requester support `currentUser()` (the **내 이름** setting). Due, created, and updated support `now()` and `startOfWeek()`. Calendar dates use Seoul time.

Search covers fields on issues in the vault. Jira integration and full-text search of issue bodies are unavailable.

<details>
<summary>Kanban keyboard moves and settings recovery</summary>

- Focus a card handle or key. Press **Space** to start moving, use the arrow keys to choose a position, then press **Enter** to confirm or **Esc** to cancel. To reorder cards within a column, choose **수동 순서** (Manual order).
- WIP warnings count the whole column before quick filters are applied. You can still add cards after exceeding a limit.
- Saved filters live in `MI/.mi/issue-filters.json`. Board settings and card order live in `MI/.mi/kanban.json`. To recover either file, compare the original in `MI/보관/<date>/` with the current file.

</details>

## Quick start

The interface is in Korean. Follow the labels in parentheses as you try this workflow.

1. **Journal (일지)** — Write “Review the measurements”. With the cursor on that line, press **Ctrl+Shift+Enter** to create a linked issue.
2. **Week (주)** — Switch to the week view and drag the task to the day you plan to work on it. Use **Ctrl+Z** to undo the move.
3. **Structure (구조)** — Select the issue. Set a deadline in the details panel, then use **↑** and **↓** to inspect nearby issues.
4. **Product Plan (제품 Plan)** — If you have a plan, open it in the sidebar and select a step to review its linked issues. In an empty vault, try the sample data below.
5. **Command palette** — Press **Ctrl+P** in Obsidian and search for `MI-Planner`. In an MI view, use **Ctrl+K** to find the issue by title and **Esc** to return.

## Sample data

All products, plans, steps, equipment, people and recipe IDs in the examples are fictional. See the [sample data guide](docs/sample-data.md) for the step codes and how they vary by plan.

## Privacy

MI-Planner does not send vault contents or collect telemetry. Git installs use your system Git to check the `dist` branch of the original remote. You can turn off **새 버전 자동 확인** (automatic update checks) in **Settings → MI-Planner**. ZIP installs skip automatic checks and work offline once you have the ZIP.

## FAQ

<details>
<summary>Do I need a product plan to start?</summary>

No. Start with journals, notes and issues. You can link a step later.

</details>

<details>
<summary>Why isn’t MI-Planner in my plugin list?</summary>

Check that the vault you reopened contains `.obsidian/plugins/mi-planner/manifest.json`. Make sure `main.js` and `styles.css` are beside it, then restart Obsidian and check Restricted mode.

</details>

<details>
<summary>What should I back up?</summary>

Back up your whole vault, including hidden folders. Keep any TSV files alongside large plans. The installer’s backup covers only the previous plugin version.

</details>

<details>
<summary>Can I use it on mobile?</summary>

MI-Planner is desktop-only. The [plugin manifest](plugin/manifest.json) lists the minimum Obsidian version.

</details>

## Roadmap

Ideas under consideration include plan revision comparisons, a shortcut dock and a library of defect cases. No release dates are set here.

## Contributing

From the repository root, build the plugin and run the unit tests.

```sh
cd plugin
npm install
npm run build
npm test
```

When [reporting a bug](https://github.com/jaeyoonko1/obsidian-mi-planner/issues), include your Obsidian and plugin versions, steps to reproduce and the expected result. Use fictional data in examples and screenshots.

## License

[MIT](LICENSE) © 2026 MI-Planner contributors.
