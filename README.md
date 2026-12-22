# MI-Planner 0.6.10

이 브랜치는 자동 생성됩니다. 소스는 [main](https://github.com/jaeyoonko1/obsidian-mi-planner/tree/main) 브랜치에 있습니다.
This branch is generated automatically. See the main branch for source code.

볼트 폴더에서 설치한 뒤 Obsidian에서 MI-Planner를 켜세요.
Install from your vault folder, then enable MI-Planner in Obsidian.

    git clone -b dist https://github.com/jaeyoonko1/obsidian-mi-planner .obsidian/plugins/mi-planner

볼트 폴더에서 업데이트하거나 플러그인 폴더의 update.cmd를 실행한 뒤 플러그인을 다시 불러오세요.
Update from the vault folder or run update.cmd in the plugin folder, then reload the plugin.

    git -C .obsidian/plugins/mi-planner fetch --no-tags origin +refs/heads/dist:refs/remotes/origin/dist && git -C .obsidian/plugins/mi-planner merge --ff-only origin/dist
