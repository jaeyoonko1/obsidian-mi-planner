<div align="center">

<img src="docs/assets/banner.svg" width="100%" alt="MI-Planner for Obsidian" />

**일지에 적은 한 줄을 할일로 만들고 제품의 작업 단계까지 연결하세요.**

[![Latest release](https://img.shields.io/github/v/release/jaeyoonko1/obsidian-mi-planner?color=9475e5)](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/jaeyoonko1/obsidian-mi-planner/total?color=268577)](https://github.com/jaeyoonko1/obsidian-mi-planner/releases)
[![License MIT](https://img.shields.io/badge/license-MIT-268577)](LICENSE)
[![Obsidian 1.7.2+](https://img.shields.io/badge/Obsidian-1.7.2%2B-7959c6)](plugin/manifest.json)
![Windows](https://img.shields.io/badge/platform-Windows-2774bb)

**한국어** · [English](README.en.md)

**[설치](#설치)** · [기능](#기능) · [스크린샷](#스크린샷) · [FAQ](#faq)

</div>

## 스크린샷

![제품 Plan의 스텝 표와 상세 패널을 보여 주는 다크 모드](design/screens/03-%EC%A0%9C%ED%92%88Plan-%EB%8B%A4%ED%81%AC.png)

*제품 Plan · 스텝을 선택하면 설비, 셋업 단계, 연결 이슈가 보입니다. 모든 화면은 가상 데이터를 사용한 디자인 시안입니다.*

| ![오늘](design/screens/05-%EC%98%A4%EB%8A%98-%EB%9D%BC%EC%9D%B4%ED%8A%B8.png) | ![주간 일지](design/screens/07-%EC%A3%BC%EA%B0%84-%EB%8B%A4%ED%81%AC.png) |
| :--- | :--- |
| **오늘** · 납기를 보며 일지를 씁니다. | **주간 일지** · 할일을 다른 날로 옮깁니다. |
| ![구조](design/screens/02-%EA%B5%AC%EC%A1%B0-%EB%8B%A4%ED%81%AC.png) | ![노트](design/screens/04-%EB%85%B8%ED%8A%B8-%EB%8B%A4%ED%81%AC.png) |
| **구조** · 상위 이슈를 따라가며 맥락을 확인합니다. | **노트** · 이미지와 설명을 함께 기록합니다. |

## MI-Planner를 쓰는 이유

- **한 번만 적으세요.** 일지 한 줄을 이슈로 만들어도 처음 기록한 맥락이 남습니다.
- **계획일과 납기를 구분하세요.** 할일을 다른 날로 옮겨도 납기는 그대로입니다.
- **기록은 볼트에 남습니다.** 플러그인을 꺼도 일지, 이슈, 노트를 Markdown으로 읽을 수 있습니다.

## 기능

| 화면 | 할 수 있는 일 |
| :--- | :--- |
| **오늘과 일지** | 다가오는 납기를 확인하고 줄을 들여쓰거나 주간·월간 보기에서 할일의 계획일을 바꿉니다. |
| **구조** | 이슈 계층, 분류 기준, 자유 배치를 오가며 여러 보드에서 같은 이슈를 참조합니다. |
| **제품 Plan** | Excel 데이터를 미리 보고 가져옵니다. 표에서 스텝을 편집하고 스텝 카드에서 관련 이슈를 엽니다. |
| **노트** | 드래그로 하위 노트를 만들고 이미지 크기를 조절합니다. `[[`로 노트, 이슈, 일지를 연결합니다. |
| **검색** | 코드나 설비로 스텝을 찾거나 여러 노트에서 본문을 찾아 바꿉니다. |

### 이슈 검색

왼쪽 **이슈 → 이슈 검색**에서 기본 필터로 상태를 ‘할일’과 ‘진행’으로 고르고 제목 일부를 입력하세요. 같은 항목에서 고른 값은 하나만 맞아도 되고, 서로 다른 항목은 모두 맞아야 합니다. 자주 쓰는 조건과 정렬은 **필터 저장**으로 다시 쓸 수 있습니다.

고급에서는 `status IN (todo, doing) AND due >= startOfWeek() ORDER BY due ASC`로 이번 주 월요일 이후에 납기인 일을 찾습니다. `assignee = currentUser() AND title ~ "검토"`는 내 담당 중 제목에 ‘검토’가 들어간 이슈입니다. 먼저 설정에서 **내 이름**을 입력하세요.

지원하는 조건은 `=`, `!=`, `IN`, 문자열 포함 `~`, 날짜 비교 `< <= > >=`, `AND OR NOT`, 괄호, `ORDER BY … ASC/DESC`입니다. 담당자·요청자에는 `currentUser()`, 납기·생성·수정에는 `now()`와 `startOfWeek()`를 씁니다. 날짜 기준은 서울입니다. 볼트 안에서만 검색하며 Jira 연결과 이슈 본문 전문 검색은 지원하지 않습니다.

### 칸반

**칸반에서 보기**로 검색 조건을 이어갑니다. **열 설정**에서 상태를 열에 배정하고 작업 수 제한(WIP)을 정하세요. 빠른 조건을 적용하기 전의 열 전체가 제한을 넘으면 경고가 뜨며 계속 추가할 수 있습니다. 스윔레인은 담당자·제품·우선순위별로 나눕니다.

카드 손잡이나 키에 초점을 두고 방향키로 탐색합니다. Enter는 상세, F2는 제목 편집입니다. Space로 이동을 시작하고 방향키로 위치를 고른 뒤 Enter로 확정하거나 Esc로 취소하세요. 같은 열 안에서 순서를 바꾸려면 **수동 순서**를 선택합니다.

### 바로 입력

목록·표·열 아래에 제목을 쓰고 Enter를 누르면 해당 위치의 기본값으로 추가됩니다. 셀을 클릭하거나 F2로 편집하고 Enter로 저장하거나 Esc로 취소하세요. 실수한 변경은 Ctrl+Z로 되돌립니다. 저장 필터는 `MI/.mi/issue-filters.json`, 칸반 설정과 순서는 `MI/.mi/kanban.json`에 있습니다. 복구할 때는 `MI/보관/<날짜>/`에서 해당 원본을 찾아 최신 파일과 비교하세요.

## 설치

Windows에서 Git으로 설치합니다. Git이 없으면 [Git for Windows](https://git-scm.com/download/win)를 설치하거나 아래 **Git이 없을 때**를 펼치세요.

1. [Obsidian](https://obsidian.md)에서 볼트(노트를 담는 폴더)를 만들거나 기존 볼트를 연 뒤 Obsidian을 닫으세요.
2. 파일 탐색기에서 **볼트 폴더**를 열고 주소창에 `cmd`를 입력한 뒤 **Enter**를 누르세요. 그 폴더에서 명령 프롬프트가 열립니다.
3. 아래 한 줄을 붙여넣고 **Enter**를 누르세요.

   ```cmd
   git clone -b dist https://github.com/jaeyoonko1/obsidian-mi-planner .obsidian/plugins/mi-planner
   ```

4. 같은 볼트를 다시 열고 **설정 → 커뮤니티 플러그인 → 커뮤니티 플러그인 켜기**(또는 **제한 모드 종료**)를 누른 뒤 **MI-Planner**를 켜세요.

### 업데이트

Git으로 설치하면 새 버전이 상태 표시줄에 작게 표시되며, 클릭해 **지금 업데이트**를 선택하면 플러그인이 업데이트되고 다시 켜집니다.

수동으로 업데이트하려면 2번처럼 볼트 폴더에서 명령 프롬프트를 열고 아래 한 줄을 실행하세요. 또는 볼트 안의 `.obsidian/plugins/mi-planner/update.cmd`를 더블클릭하세요.

```cmd
git -C .obsidian/plugins/mi-planner fetch --no-tags origin +refs/heads/dist:refs/remotes/origin/dist && git -C .obsidian/plugins/mi-planner merge --ff-only origin/dist
```

수동 업데이트 후 **설정 → 커뮤니티 플러그인**에서 **MI-Planner**를 껐다가 다시 켜세요. MI Aurora와 MI Graphite가 함께 설치되며 선택한 테마는 유지됩니다.

<details>
<summary>Git이 없을 때 · ZIP, PowerShell, 수동 설치</summary>

Obsidian에서 볼트를 한 번 열고 앱을 닫으세요. 이미 ZIP으로 설치했다면 업데이트할 때도 ZIP을 사용하세요.

### 1. [브라우저로 ZIP 받기](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest) → 압축 풀기

**Assets**에서 `MI-Planner-<버전>.zip`을 받으세요. 다운로드한 ZIP을 마우스 오른쪽 버튼으로 클릭하고 **모두 압축 풀기**를 선택하세요.

### 2. 압축을 푼 폴더에서 install.cmd 더블클릭하기

`MI-Planner-<버전>` 폴더를 열고 **install.cmd**를 더블클릭하세요. 파란색 **Windows의 PC 보호** 창이 뜨면 **추가 정보 → 실행**을 누르세요.

### 3. 노트를 담을 볼트 고르기

검은 창에 목록이 나오면 원하는 볼트 앞의 **번호**를 입력하고 **Enter**를 누르세요. **설치 완료**가 보이면 아무 키나 눌러 창을 닫으세요.

### 4. MI-Planner 켜기

Obsidian에서 같은 볼트를 다시 열고 **설정 → 커뮤니티 플러그인 → 커뮤니티 플러그인 켜기**(또는 **제한 모드 종료**)를 누르세요. **MI-Planner** 옆 스위치가 꺼져 있으면 켜세요.

**업데이트할 때도** Obsidian을 닫고 위 네 단계를 그대로 따라 하세요.

### 그림으로 자세히 보기

**시작하기 전에** · [Obsidian](https://obsidian.md)을 Windows PC에 먼저 설치하세요(1.7.2 이상). 볼트는 Obsidian에서 노트를 모아 두는 폴더로, 한국어 화면에서는 **보관함**이라고도 합니다. 처음이라면 새 보관함을 만들고 이름과 저장할 곳을 정하세요. 한 번 열었으면 Obsidian을 닫으세요.

**1. [GitHub 다운로드 페이지](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)의 Assets에서 `MI-Planner-<버전>.zip`을 누르세요.** 아래 그림은 이전 릴리스라 빨간 테두리가 다른 파일에 표시되어 있습니다.

![이전 릴리스의 GitHub Assets 목록](docs/assets/install/release-page.png)

**2. 압축을 풀고 `install.cmd`를 더블클릭하세요.** ZIP이 안 보이면 브라우저에서 **Ctrl+J**를 누르고 ZIP 옆의 **폴더에 표시**를 누르세요. **모두 압축 풀기**를 선택한 뒤 푼 폴더에서 `install.cmd`를 실행하면 아래처럼 검은 창이 열립니다.

![설치 파일을 열면 보이는 My Notes와 School 볼트 목록](docs/assets/install/console-pick.png)

**3. 번호를 입력하세요.** 위 화면에서 **My Notes**에 설치하려면 `1`을 입력하고 **Enter**를 누르세요. 아래처럼 **설치 완료**가 나오면 아무 키나 눌러 닫으세요.

![1을 선택한 뒤 설치 완료와 창 닫기 안내가 나온 모습](docs/assets/install/console-done.png)

**4. Obsidian에서 켜세요.** 같은 볼트를 다시 여세요. 작성자를 신뢰하는지 묻는다면 직접 만든 볼트이고 설치한 플러그인을 신뢰할 때만 **작성자를 신뢰하고 플러그인 사용하기**를 누르세요.

왼쪽 아래 톱니바퀴(**설정**) → **커뮤니티 플러그인**을 여세요. **제한 모드 종료**가 보이면 누르세요. 설치된 플러그인 목록이 이미 보이면 바로 다음 그림으로 넘어가세요.

![커뮤니티 플러그인 설정에서 제한 모드 종료 버튼을 강조한 화면](docs/assets/install/obsidian-restricted-ko.png)

**설치된 플러그인**에서 **MI-Planner**를 찾으세요. 빨간 테두리 안의 스위치가 그림처럼 오른쪽에 있으면 이미 켜져 있습니다.

![설치된 플러그인 목록에서 MI-Planner 스위치가 켜진 모습](docs/assets/install/obsidian-enable-ko.png)

**자주 생기는 문제**

- **회사 네트워크에서 403 또는 `authenticationrequired`가 떠요.** 브라우저로 [최신 릴리스](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)에서 `MI-Planner-<버전>.zip`을 받아 압축을 풀고 `install.cmd`를 더블클릭하세요. 푼 폴더에서 설치하면 추가 다운로드가 없습니다.
- **목록이 안 나와요.** Obsidian에서 원하는 볼트를 한 번 열고 앱을 닫으세요. 볼트 안에서 실행하면 그곳에 바로 설치됩니다. 목록에서 고르려면 볼트 밖에 압축을 풀고 실행하세요.
- **번호를 잘못 입력했어요.** Enter를 누르기 전이면 Backspace로 지우세요. 목록에 없는 번호를 입력했다면 창을 닫고 다시 실행하세요. 다른 볼트에 설치됐다면 그 볼트에서 MI-Planner를 끄고 원하는 볼트에 다시 설치하세요.
- **Obsidian이 켜져 있었어요.** 모든 Obsidian 창을 닫으세요. 설치가 끝났다면 같은 볼트를 다시 열고, 오류가 났다면 설치 파일을 다시 실행하세요.
- **회사 PC에서 막혀요.** 보안 설정을 바꾸지 말고 회사 IT 담당자에게 설치가 허용되는지 확인하세요.

### 다른 설치 방법 (PowerShell · 수동)

Obsidian을 닫고 아래 방법 중 하나를 고르세요. 명령을 쓸 때는 `.obsidian`이 있는 볼트 폴더에서 실행하세요. 설치 후에는 위의 4번 안내에 따라 MI-Planner를 켜세요.

**PowerShell**

회사 네트워크에서는 아래 명령이 차단될 수 있습니다. 이때는 위의 ZIP 설치 방법을 사용하세요.

```powershell
irm https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.ps1 | iex
```

**명령 프롬프트(cmd)**

```cmd
powershell -NoProfile -ExecutionPolicy Bypass -c "irm https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.ps1 | iex"
```

**수동 설치** · [같은 릴리스](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)에서 `main.js`, `manifest.json`, `styles.css`를 받으세요. 볼트 안에 `.obsidian/plugins/mi-planner/` 폴더를 만들고 세 파일을 그 안에 바로 넣으세요.

**스크립트가 하는 일** · 두 명령은 인터넷에서 받은 [install.ps1](install.ps1)을 실행합니다. [install.cmd](install.cmd)는 같은 폴더에 `install.ps1`이 있으면 그 파일을 사용합니다. 출처를 확인한 파일만 실행하세요.

스크립트는 압축을 푼 폴더의 플러그인과 MI Aurora 테마 파일을 사용합니다. 온라인 설치 시에는 GitHub 최신 릴리스에서 받습니다. 두 방법 모두 설치 전에 `checksums.txt`의 SHA-256 체크섬과 대조합니다. 이 검사는 설치 스크립트 자체의 출처까지 보증하지는 않습니다. 업데이트 시 이전 플러그인과 테마는 `.obsidian/plugins/.mi-planner-backup-*`에 보관하고 플러그인 설정은 유지합니다.

</details>

## 처음 5분

다음 순서로 일지 한 줄을 이슈로 만들고 계획에 연결해 보세요.

1. **오늘** — 일지에 ‘측정 결과 검토’를 적으세요. 그 줄에서 **Ctrl+Shift+Enter**를 누르면 이슈가 생기고 줄에 링크가 붙습니다.
2. **주간 일지** — 할일을 작업할 날짜로 드래그하세요. **Ctrl+Z**로 이동을 취소할 수 있습니다.
3. **구조** — 이슈를 선택하고 상세 패널에서 납기를 정하세요. **↑**와 **↓**로 옆 이슈의 상세 정보도 확인하세요.
4. **제품 Plan** — 사이드바에서 Plan을 열고 스텝을 선택해 연결 이슈를 확인하세요. 빈 볼트라면 아래 샘플을 참고하세요.
5. **명령 팔레트** — Obsidian에서 **Ctrl+P**를 누르고 `MI-Planner`를 검색하세요. MI 화면에서는 **Ctrl+K**로 이슈 제목을 찾고 **Esc**로 돌아옵니다.

## 샘플 데이터

예시에 나오는 제품, Plan, 스텝, 설비, 담당자, 레시피 ID는 모두 가상입니다. [샘플 데이터 안내](docs/sample-data.md)에서 스텝 코드와 Plan별 차이를 확인하세요.

## 개인정보 보호

MI-Planner는 볼트 내용을 전송하거나 사용 통계를 수집하지 않습니다. Git 설치는 시스템 Git으로 설치 원격 저장소의 `dist` 브랜치에서 새 버전을 확인합니다. **설정 → MI-Planner → 새 버전 자동 확인**에서 끌 수 있습니다. ZIP 설치는 자동 확인을 하지 않으며 ZIP을 받은 뒤에는 인터넷 연결 없이 설치할 수 있습니다.

## FAQ

<details>
<summary>제품 Plan이 있어야 시작할 수 있나요?</summary>

일지, 노트, 이슈만으로 시작할 수 있습니다. 스텝은 나중에 연결해도 됩니다.

</details>

<details>
<summary>플러그인 목록에 MI-Planner가 보이지 않아요.</summary>

다시 연 볼트에 `.obsidian/plugins/mi-planner/manifest.json`이 있는지 확인하세요. 같은 폴더에 `main.js`와 `styles.css`가 있다면 Obsidian을 다시 열고 제한 모드를 확인하세요.

</details>

<details>
<summary>무엇을 백업해야 하나요?</summary>

숨김 폴더를 포함해 볼트 전체를 백업하세요. 큰 Plan에 딸린 TSV 파일도 함께 보관하세요. 설치 프로그램은 이전 플러그인 버전만 백업합니다.

</details>

<details>
<summary>모바일에서도 쓸 수 있나요?</summary>

MI-Planner는 데스크톱 전용입니다. 최소 Obsidian 버전은 [플러그인 매니페스트](plugin/manifest.json)에 명시되어 있습니다.

</details>

## 로드맵

Plan 버전 비교, 바로가기 모음, 결함 사례 모음을 검토하고 있습니다. 공개 일정은 미정입니다.

## 기여하기

저장소 루트에서 다음 명령으로 플러그인을 빌드하고 단위 테스트를 실행하세요.

```sh
cd plugin
npm install
npm run build
npm test
```

[버그를 제보할 때](https://github.com/jaeyoonko1/obsidian-mi-planner/issues)는 Obsidian과 플러그인 버전, 재현 순서, 기대한 결과를 적어 주세요. 예시와 스크린샷에는 가상 데이터만 사용하세요.

## 라이선스

[MIT](LICENSE) © 2026 MI-Planner contributors.
