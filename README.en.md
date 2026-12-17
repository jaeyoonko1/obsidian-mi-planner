<div align="center">

<img src="docs/assets/banner.svg" width="100%" alt="MI-Planner for Obsidian" />

**Turn a journal entry into a task and follow it all the way to a product step.**

[![Latest release](https://img.shields.io/github/v/release/jaeyoonko1/obsidian-mi-planner?color=9475e5)](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/jaeyoonko1/obsidian-mi-planner/total?color=268577)](https://github.com/jaeyoonko1/obsidian-mi-planner/releases)
[![License MIT](https://img.shields.io/badge/license-MIT-268577)](LICENSE)
[![Obsidian 1.7.2+](https://img.shields.io/badge/Obsidian-1.7.2%2B-7959c6)](plugin/manifest.json)
![Windows](https://img.shields.io/badge/platform-Windows-2774bb)

[한국어](README.md) · **English**

**[Install](#install)** · [Features](#features) · [Screenshots](#screenshots) · [FAQ](#faq)

</div>

## Screenshots

![Product Plan in dark mode with the step grid and details panel](design/screens/03-%EC%A0%9C%ED%92%88Plan-%EB%8B%A4%ED%81%AC.png)

*Product Plan · Select a step to see its equipment, setup stage and linked issues. These design previews use fictional data.*

| ![Today](design/screens/05-%EC%98%A4%EB%8A%98-%EB%9D%BC%EC%9D%B4%ED%8A%B8.png) | ![Weekly journal](design/screens/07-%EC%A3%BC%EA%B0%84-%EB%8B%A4%ED%81%AC.png) |
| :--- | :--- |
| **Today** · Write beside your due dates. | **Weekly journal** · Move work between days. |
| ![Structure](design/screens/02-%EA%B5%AC%EC%A1%B0-%EB%8B%A4%ED%81%AC.png) | ![Notes](design/screens/04-%EB%85%B8%ED%8A%B8-%EB%8B%A4%ED%81%AC.png) |
| **Structure** · Trace an issue back to its parent. | **Notes** · Keep images and text together. |

## Why MI-Planner?

- **Write once.** Turn a line into an issue without losing the journal entry that explains it.
- **Keep commitments clear.** Move a task to another day without changing its deadline.
- **Keep your files.** Read journals, issues and notes as Markdown even with the plugin disabled.

## Features

| View | What you can do |
| :--- | :--- |
| **Today & journals** | Review upcoming deadlines, indent notes and reschedule tasks in weekly or monthly views. |
| **Structure** | Switch between hierarchy, grouping and free layout. Reference one issue on multiple boards. |
| **Product Plan** | Preview Excel imports, edit steps in a grid and open related issues from a step card. |
| **Notes** | Nest notes by dragging, resize images and type `[[` to link notes, issues or journals. |
| **Search** | Find a step by code or equipment, or search and replace text across notes. |

<a name="설치와-복귀"></a>

### Issue search

Open **이슈 검색** in the sidebar. In basic mode, select To do and In progress, then enter part of a title. Values within a field match any selection. Different fields must all match. Save a filter to reuse its conditions and sort order.

In advanced mode, try `status IN (todo, doing) AND due >= startOfWeek() ORDER BY due ASC` for work due on or after Monday. Use `assignee = currentUser() AND title ~ "review"` to find your reviews. Set **내 이름** (My name) first.

Combine `=`, `!=`, `IN`, substring match `~`, date comparisons `< <= > >=`, `AND OR NOT`, parentheses and `ORDER BY … ASC/DESC`. Use `currentUser()` with assignee or requester, and `now()` or `startOfWeek()` with due, created or updated. Calendar dates use Seoul time. Search runs locally and excludes issue bodies. There is no Jira connection.

### Kanban

Choose **칸반에서 보기** to carry the query to the board. Map statuses to columns and set work-in-progress (WIP) limits in **열 설정**. Limits count the entire column before quick filters and warn without blocking new cards. Group swimlanes by assignee, product or priority.

Focus a card handle or key. Use the arrows to navigate, Enter for details and F2 to edit the title. Press Space to start moving, arrows to position, Enter to confirm or Esc to cancel. Choose **수동 순서** to reorder within a column.

### Inline entry

Type a title below a list, table or column and press Enter to create an issue with that location’s defaults. Click a cell or press F2 to edit, then Enter to save or Esc to cancel. Undo with Ctrl+Z. Saved filters live in `MI/.mi/issue-filters.json` and board settings and order in `MI/.mi/kanban.json`. For recovery, compare the relevant original in `MI/보관/<date>/` with the current file.

## Install

On Windows, install with Git. If you don't have Git, install [Git for Windows](https://git-scm.com/download/win) or expand **Without Git** below.

1. Create or open a vault (your notes folder) in [Obsidian](https://obsidian.md), then close Obsidian.
2. Open the **vault folder** in File Explorer. Type `cmd` in the address bar and press **Enter** to open Command Prompt in that folder.
3. Paste this line and press **Enter**.

   ```cmd
   git clone -b dist https://github.com/jaeyoonko1/obsidian-mi-planner .obsidian/plugins/mi-planner
   ```

4. Reopen the same vault. Go to **Settings → Community plugins → Turn on community plugins** (or **Exit Restricted mode**), then enable **MI-Planner**.

### Update

For Git installs, a small indicator appears in the status bar when a new version is available. Click it and choose **지금 업데이트** (Update now) to update and reload the plugin.

To update manually, open Command Prompt in the vault folder as in step 2 and run the following command. You can also double-click `.obsidian/plugins/mi-planner/update.cmd` in the vault.

```cmd
git -C .obsidian/plugins/mi-planner fetch --no-tags origin +refs/heads/dist:refs/remotes/origin/dist && git -C .obsidian/plugins/mi-planner merge --ff-only origin/dist
```

After a manual update, turn **MI-Planner** off and back on in **Settings → Community plugins**. MI Aurora and MI Graphite are installed automatically. Your selected theme stays the same.

<details>
<summary>Without Git · ZIP, PowerShell and manual installation</summary>

Open the vault once in Obsidian and close the app. If you installed from a ZIP, use the ZIP method for updates too.

### 1. [Download the ZIP in your browser](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest) and extract it

Under **Assets**, download `MI-Planner-<version>.zip`. Right-click the downloaded ZIP and choose **Extract All**.

### 2. Double-click install.cmd in the extracted folder

Open the extracted `MI-Planner-<version>` folder and double-click **install.cmd**. If a blue **Windows protected your PC** window appears, click **More info → Run anyway**.

### 3. Choose your vault

In the black window, type the **number** next to your vault and press **Enter**. When you see **Installation complete** or **설치 완료**, press any key to close the window.

### 4. Turn on MI-Planner

Reopen the same vault in Obsidian and go to **Settings → Community plugins → Turn on community plugins** (or **Exit Restricted mode**). Turn on the switch next to **MI-Planner** if it’s off.

**To update**, close Obsidian and repeat the same four steps.

### See each step in pictures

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

**Common problems**

- **Seeing 403 or `authenticationrequired` on a company network?** Use your browser to download `MI-Planner-<version>.zip` from the [latest release](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest), extract it and double-click `install.cmd`. The extracted installer needs no further downloads.
- **No vault list?** Open your vault once in Obsidian and close the app. Running `install.cmd` inside a vault installs there automatically. Extract the ZIP outside the vault to choose from the list.
- **Typed the wrong number?** Before pressing Enter, use Backspace. If the number wasn’t listed, close the window and try again. If you installed in another vault, turn off MI-Planner there and run the installer again for the right vault.
- **Obsidian was still open?** Close all Obsidian windows. If installation finished, reopen the same vault. If you saw an error, run the installer again.
- **Blocked on a work PC?** Leave the security settings in place and ask your IT team whether installation is allowed.

### Other installation methods (PowerShell · manual)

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

**What the script does** · Both commands download and run [install.ps1](install.ps1). [install.cmd](install.cmd) uses a local `install.ps1` if one is in the same folder. Only run files from a source you trust.

The script uses the plugin and MI Aurora theme from the extracted folder. Online installs download them from the latest GitHub release. Both methods verify SHA-256 checksums against `checksums.txt` before installing. This check does not authenticate the installer itself. Updates keep your plugin settings and back up the previous plugin and theme in `.obsidian/plugins/.mi-planner-backup-*`.

</details>

## Quick start

The interface is in Korean. Follow the labels in parentheses as you try this workflow.

1. **Today (오늘)** — Write “Review the measurements” in the journal. With the cursor on that line, press **Ctrl+Shift+Enter** to create a linked issue.
2. **Weekly journal (주간 일지)** — Drag the task to the day you plan to work on it. Use **Ctrl+Z** to undo the move.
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
