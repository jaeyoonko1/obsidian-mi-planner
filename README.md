<div align="center">

<img src="docs/assets/banner.svg" width="100%" alt="MI-Planner for Obsidian" />

**Turn a journal entry into a task and follow it all the way to a product step.**

[![Latest release](https://img.shields.io/github/v/release/jaeyoonko1/obsidian-mi-planner?color=9475e5)](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/jaeyoonko1/obsidian-mi-planner/total?color=268577)](https://github.com/jaeyoonko1/obsidian-mi-planner/releases)
[![License MIT](https://img.shields.io/badge/license-MIT-268577)](LICENSE)
[![Obsidian 1.7.2+](https://img.shields.io/badge/Obsidian-1.7.2%2B-7959c6)](plugin/manifest.json)
![Windows](https://img.shields.io/badge/platform-Windows-2774bb)

**English** · [한국어](README.ko.md)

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

## Install

> [!IMPORTANT]
> **Windows · Obsidian desktop 1.7.2+** — Open your vault in Obsidian once, then close the app. Choose **one** method below. For terminal commands, start in the vault folder that contains `.obsidian`.

### 1. PowerShell

```powershell
irm https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.ps1 | iex
```

### 2. Command Prompt (cmd)

```cmd
powershell -NoProfile -ExecutionPolicy Bypass -c "irm https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.ps1 | iex"
```

### 3. Double-click install

Download [**install.cmd**](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.cmd) from [Releases](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest), put it in your vault folder and double-click it. If you run it elsewhere, choose your vault when prompted.

**Enable the plugin** — Reopen Obsidian → Settings › Community plugins → turn off Restricted mode → enable **MI-Planner**.

<details>
<summary>Install manually without running a script</summary>

Download `main.js`, `manifest.json` and `styles.css` from the [same release](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest). Create `.obsidian/plugins/mi-planner/` inside your vault and put all three files directly in it. Follow the enablement steps above.

</details>

**Update** — Close Obsidian and run the same command or installer again. The installer saves the previous plugin version in `.obsidian/plugins/.mi-planner-backup-*`.

> [!NOTE]
> The commands execute a downloaded script. [Review install.ps1](https://github.com/jaeyoonko1/obsidian-mi-planner/blob/main/install.ps1) before running it. The installer downloads the latest release from GitHub, checks the downloaded files against the release checksums and installs the plugin in your vault. The checksums do not authenticate the script itself.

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

MI-Planner works locally in your vault. The plugin sends no data to external services and collects no telemetry. The installer needs internet access to download releases from GitHub.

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
