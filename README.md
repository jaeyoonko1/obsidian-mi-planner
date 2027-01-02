# MI-Planner 0.8.37

이 브랜치는 자동 생성됩니다. 소스는 [main](https://github.com/jaeyoonko1/obsidian-mi-planner/tree/main) 브랜치에 있습니다.
This branch is generated automatically. See the main branch for source code.

**설치**

1. Obsidian으로 볼트(보관함)를 한 번 연 뒤 Obsidian을 닫습니다. 볼트 폴더 안에 `.obsidian` 폴더가 있어야 합니다.
2. 명령 창에서 `git --version`이 번호를 보여 주는지 봅니다. 없으면 [Git for Windows](https://git-scm.com/download/win)를 설치하거나, Git 없이 [ZIP](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)을 받아 [설명](https://github.com/jaeyoonko1/obsidian-mi-planner#설치)대로 풉니다.
3. 탐색기에서 볼트 폴더를 열고 주소 칸에 `cmd`를 친 뒤 아래 명령을 실행합니다.

       git clone -b dist https://github.com/jaeyoonko1/obsidian-mi-planner .obsidian/plugins/mi-planner

4. Obsidian을 열고 **설정 → 커뮤니티 플러그인**에서 커뮤니티 플러그인을 켠 다음(제한 모드 끄기) 목록의 **MI-Planner**를 켭니다.

Install: close Obsidian, run the command above in your vault folder (Git required, or use the release ZIP), then turn on community plugins and MI-Planner in Settings.

**업데이트**

볼트 폴더에서 업데이트하거나 플러그인 폴더의 update.cmd를 실행한 뒤 플러그인을 다시 불러오세요.
Update from the vault folder or run update.cmd in the plugin folder, then reload the plugin.

    git -C .obsidian/plugins/mi-planner fetch --no-tags origin +refs/heads/dist:refs/remotes/origin/dist && git -C .obsidian/plugins/mi-planner merge --ff-only origin/dist
