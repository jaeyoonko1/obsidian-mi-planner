# MI-Planner for Obsidian

Obsidian 볼트에서 이슈·일지·노트·제품 Plan을 관리하고 PowerPoint 파일도 탭에서 열고 고칩니다.

![상태별 이슈 카드와 빠른 필터를 보여 주는 다크 모드 칸반](design/screens/08-칸반-다크.png)

**한국어** · [English](README.en.md) · [설치](#설치) · [PowerPoint](#powerpoint-열고-고치기) · [스크린샷](#스크린샷) · [FAQ](#faq)

## 설치

Windows에서 [Obsidian](https://obsidian.md) 1.7.2 이상으로 볼트를 한 번 연 뒤 Obsidian을 닫으세요.

### 방법 1. ZIP으로 설치 (Git 없이, 추천)

1. [최신 릴리스](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)의 **Assets**에서 `MI-Planner-<버전>.zip`을 받으세요.
2. ZIP을 마우스 오른쪽 버튼으로 누르고 **모두 압축 풀기**를 선택하세요. 볼트 밖에 풀어 주세요.
3. 압축을 푼 폴더에서 `install.cmd`를 더블클릭하세요. 파란 창이 뜨면 출처를 확인한 뒤 **추가 정보 → 실행**을 누르세요. 볼트 번호를 입력하고 **Enter**를 누르세요.
4. 같은 볼트를 다시 여세요. **설정 → 커뮤니티 플러그인**에서 커뮤니티 플러그인을 켜고 **MI-Planner**를 켜세요.

회사 네트워크에서도 브라우저로 ZIP을 받으면 추가 다운로드 없이 설치할 수 있습니다.

### 방법 2. Git 한 줄로 설치

[Git for Windows](https://git-scm.com/download/win)로 설치하면 Obsidian 안에서 새 버전 알림을 받고 업데이트할 수 있습니다.

이미 ZIP으로 설치한 볼트는 플러그인 폴더가 있어 `git clone`이 실패합니다. 계속 ZIP으로 업데이트하세요.

파일 탐색기에서 볼트 폴더를 여세요. 주소창에 `cmd`를 입력하고 **Enter**를 누르세요. 아래 한 줄을 실행한 뒤 방법 1의 4단계처럼 켜세요.

```cmd
git clone -b dist https://github.com/jaeyoonko1/obsidian-mi-planner .obsidian/plugins/mi-planner
```

### 업데이트

- **ZIP** · Obsidian을 닫고 새 ZIP으로 방법 1을 반복하세요. 설정은 유지됩니다.
- **Git** · 상태 표시줄 알림을 누르고 **지금 업데이트**를 선택하세요. 직접 하려면 `.obsidian/plugins/mi-planner/update.cmd`를 더블클릭하거나 볼트 폴더에서 아래 명령을 실행하세요.

```cmd
git -C .obsidian/plugins/mi-planner fetch --no-tags origin +refs/heads/dist:refs/remotes/origin/dist && git -C .obsidian/plugins/mi-planner merge --ff-only origin/dist
```

수동 업데이트 후 **설정 → 커뮤니티 플러그인**에서 **MI-Planner**를 껐다가 다시 켜세요. MI Aurora와 MI Graphite가 함께 설치되며 선택한 테마는 유지됩니다.

<details>
<summary>그림으로 자세히 보기</summary>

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

</details>

<details>
<summary>자주 생기는 문제</summary>

- **“배포 버전이 일치하지 않습니다. ZIP을 다시 푸세요.”가 떠요.** `Start.cmd`가 있는 예전 설치 폴더의 `Update.cmd` 대신 방법 1의 최신 ZIP에 든 `install.cmd`를 실행하세요. 지금 쓰는 볼트를 고르세요.
- **회사 네트워크에서 403 또는 `authenticationrequired`가 떠요.** 브라우저로 [최신 릴리스](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)에서 `MI-Planner-<버전>.zip`을 받아 압축을 풀고 `install.cmd`를 더블클릭하세요. 푼 폴더에서 설치하면 추가 다운로드가 없습니다.
- **목록이 안 나와요.** Obsidian에서 원하는 볼트를 한 번 열고 앱을 닫으세요. 볼트 안에서 실행하면 그곳에 바로 설치됩니다. 목록에서 고르려면 볼트 밖에 압축을 풀고 실행하세요.
- **번호를 잘못 입력했어요.** Enter를 누르기 전이면 Backspace로 지우세요. 목록에 없는 번호를 입력했다면 창을 닫고 다시 실행하세요. 다른 볼트에 설치됐다면 그 볼트에서 MI-Planner를 끄고 원하는 볼트에 다시 설치하세요.
- **Obsidian이 켜져 있었어요.** 모든 Obsidian 창을 닫으세요. 설치가 끝났다면 같은 볼트를 다시 열고, 오류가 났다면 설치 파일을 다시 실행하세요.
- **회사 PC에서 막혀요.** 보안 설정을 바꾸지 말고 회사 IT 담당자에게 설치가 허용되는지 확인하세요.

</details>

<details>
<summary>다른 설치 방법 (PowerShell · 수동)</summary>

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

</details>

<details>
<summary>스크립트가 하는 일</summary>

위의 PowerShell과 명령 프롬프트 명령은 인터넷에서 받은 [install.ps1](install.ps1)을 실행합니다. [install.cmd](install.cmd)는 같은 폴더에 `install.ps1`이 있으면 그 파일을 사용합니다. 출처를 확인한 파일만 실행하세요.

스크립트는 압축을 푼 폴더의 플러그인과 MI Aurora 테마 파일을 사용합니다. 온라인 설치 시에는 GitHub 최신 릴리스에서 받습니다. 두 방법 모두 설치 전에 `checksums.txt`의 SHA-256 체크섬과 대조합니다. 이 검사는 설치 스크립트 자체의 출처까지 보증하지는 않습니다. 업데이트 시 이전 플러그인과 테마는 `.obsidian/plugins/.mi-planner-backup-*`에 보관하고 플러그인 설정은 유지합니다.

</details>

## PowerPoint 열고 고치기

![왼쪽 MI 노트의 첫 슬라이드 카드와 오른쪽 탭에서 편집 중인 주간 보고](design/screens/12-PPT-라이트.png)

PowerPoint를 설치하지 않아도 `.pptx` 파일을 열고 고칠 수 있습니다.

1. 내 PC의 `.pptx` 파일을 노트에 끌어다 놓고 고르세요. **원본에 링크만 연결**은 원래 파일을 여는 링크를 넣습니다. **노트에 복사하고 링크 연결**은 복사한 PPT의 첫 슬라이드를 본문에 표시합니다. **노트에 복사하고 하위 PPT로 만들기**는 본문을 그대로 두고 노트 아래에 PPT를 추가합니다. 폴더를 직접 고르려면 Obsidian 파일 탐색기에 놓으세요.
2. 볼트에 있는 PPT는 노트에서 `[[`를 치고 고르세요. `[[주간 보고.pptx]]`만 있는 줄은 첫 슬라이드로, `[[주간 보고.pptx#3]]`은 3번 슬라이드로 보입니다. 카드를 누르면 해당 슬라이드가 열립니다.
3. 글자·도형·그림·표·수식을 고치고 **Ctrl+S**로 저장하세요. 처음 저장하기 전에 원본을 `MI/보관/`에 남깁니다.
4. PowerPoint와 편집기 사이에서 슬라이드와 도형을 복사해 붙여넣으세요. Excel에서 복사한 범위는 표로 붙여넣을 수 있습니다.
5. 새로 만들려면 노트 트리에서 **하위 페이지 추가**를 누르고 종류에서 **PPT**를 고르세요. 저장할 폴더를 직접 정할 수 있습니다. **Ctrl+P**의 **새 프레젠테이션**도 같은 창을 엽니다. 볼트의 `.potx` 파일을 쓰려면 **템플릿으로 새로 만들기**를 고르세요.
6. 발표하려면 **보기** 탭에서 **처음부터**를 누르세요. 같은 탭에서 프레젠테이션은 **PDF**로, 현재 슬라이드는 **PNG**로 내보낼 수 있습니다.

옛 형식인 `.ppt` 파일과 암호·DRM으로 보호된 파일은 탭에서 바로 열 수 없습니다. 노트에 끌어다 놓으면 링크를 넣거나, 회사 보호 정책이 허용할 때 PowerPoint로 복사본을 만들 수 있습니다. 편집기를 끄려면 MI-Planner 설정에서 **프레젠테이션 편집기**를 끈 뒤 플러그인을 껐다가 다시 켜세요.

## 기능

- **Jira 스타일 이슈 검색** — 기본 필터, JQL 스타일 고급 조건, 필터 저장, 정렬, 선택한 이슈 일괄 편집.
- **칸반** — 상태별 열, 작업 수 제한(WIP) 경고, 스윔레인, 빠른 필터, 드래그와 키보드로 카드 이동.
- **바로 입력** — 목록·칸반·상세에서 **+ 이슈 만들기**, 구조에서 **이슈 추가**. 상세에서 하위 이슈를 만들고 담당자와 라벨로 이슈를 분류합니다.
- **일·주·월 일지** — 한 화면에서 보기를 바꿉니다. 일지 한 줄을 할 일로 만들고, 할 날과 납기를 따로 관리합니다.
- **HTML과 파일 끌어 넣기** — 탐색기의 HTML, PPT, PDF를 노트 트리의 원하는 자리에 놓습니다. HTML은 탭에 꽉 차게 열리고 저장한 값이 남습니다.
- **구조** — 이슈 계층, 분류 기준, 자유 배치로 같은 이슈를 여러 보드에서 봅니다.
- **제품 Plan·Step** — Excel 데이터를 미리 보고 가져오고, 표에서 Step을 편집하며 연결 이슈를 확인합니다.
- **노트 편집기** — 하위 노트, 이미지, 서식, 링크를 관리합니다. 글머리표를 끌면 하위 줄도 함께 이동합니다. `/표`나 삽입 탭의 **일반 표**는 Markdown으로 저장됩니다. 병합이나 수식이 필요하면 **Excel 표**를 고르세요. 한글 IME 조합 중에도 `[[` 링크 추천과 **Ctrl+F** 찾기 결과가 갱신됩니다.
- **노트에서 이슈 연결** — 제목 아래 **+ 이슈 연결**을 눌러 이슈를 찾거나, 바로 **Enter**를 눌러 노트 제목으로 만드세요. 본문에 번호만 넣으려면 `/이슈`를 쓰세요. 노트를 휴지통에 넣어도 이슈는 남습니다.
- **[PowerPoint 편집](#powerpoint-열고-고치기)** — 노트에서 프레젠테이션을 열고 슬라이드를 고친 뒤 PDF나 PNG로 내보냅니다.
- **찾기 팔레트** — MI 화면의 입력칸과 Plan에서도 **Ctrl+K** 또는 **Ctrl+Space**로 찾습니다. 제목은 띄어쓰기와 초성을 지원합니다. 본문 결과를 열면 일치한 줄로 이동합니다. 대화상자와 한글 조합 중에는 열리지 않습니다. Obsidian 기본 편집기에서 Ctrl+K는 링크 삽입입니다.
- **최근 노트** — 검색어가 없으면 명령 아래에 최근 열거나 수정한 노트와 일지가 표시됩니다. 지금 열린 문서는 제외합니다. 표시 개수는 5개, 10개, 20개 중에서 고르며 기기마다 기억합니다.

<details>
<summary>MI 단축키 · 화면에서 ?를 누르면 전체 목록이 열립니다.</summary>

- 같은 탭에서 뒤로 / 앞으로는 마우스 뒤로 / 앞으로 버튼을 씁니다. Alt+← / Alt+→는 화면에 배정된 동작이 없을 때 같은 기능을 합니다. 노트 트리에서 Ctrl+클릭, 최근 노트에서 Ctrl+Enter는 새 탭을 엽니다.
- 일지 Alt+1 / Alt+2 / Alt+3은 일 / 주 / 월 보기입니다. T는 오늘, PageUp / PageDown은 이전 / 다음 기간입니다. 입력 중에는 Alt+Home과 Alt+PageUp / Alt+PageDown을 씁니다. 월 보기 V는 축 전환, F2는 편집입니다.
- 할 일 목록에서 /는 찾기, J / K는 이동, X는 완료 전환, F2는 제목 수정, Enter는 상세, Shift+Enter는 노트입니다. 일지의 할 일 행에서 T는 내일로 이동, Shift+F10은 메뉴입니다.
- 노트에서 Alt+I는 이슈 연결, Ctrl+Shift+Enter는 줄을 할 일로 만들거나 연결된 이슈 열기입니다.
- 노트와 일지 본문에서 Ctrl+1은 줄 표시, Ctrl+Enter는 완료, Ctrl+F는 찾기, F3 / Shift+F3은 다음 / 이전 결과입니다. 노트에서는 Alt+1로도 줄 표시를 바꿉니다.
- 여러 단이 있는 노트에서 Alt+← / →는 단 이동, Ctrl+Alt+← / →는 줄을 다른 단으로 옮깁니다. 구조에서 선택한 행에 Alt+← / →는 내어쓰기 / 들여쓰기입니다. 칸반에서 Space로 이동을 시작하고 Enter로 확정합니다.
- PPT 편집기에서 Ctrl+K는 글을 편집하거나 개체를 선택했을 때 링크를 편집하고, 선택이 없으면 MI 찾기를 엽니다. Ctrl+Space는 서식을 지웁니다. 개체를 고르면 Alt+← / →로 회전합니다.
- N은 추가, Alt+N은 이슈와 페이지 만들기입니다. Ctrl+Z는 되돌리기, Ctrl+Shift+Z / Ctrl+Y는 다시 실행입니다. 서식, 표와 Plan의 키는 도움말에서 화면별로 확인하세요.

</details>
- **화면 설정** — 밀도로 글자와 컨트롤 크기를 바꾸고 줄 간격은 촘촘·보통·넓게 중 고릅니다. 노트 목록과 일지의 줄 높이는 숫자로 정합니다. 통일된 글꼴과 macOS 스타일의 호버 효과 및 전환 모션을 사용합니다.
- **새 버전 알림** — Git 설치는 상태 표시줄에서 새 버전을 알리고, 플러그인 설정의 **업데이트** 버튼으로 적용합니다.

## 스크린샷

모든 화면은 합성 DEMO 데이터로 실제 Obsidian에서 캡처했습니다.

| 이슈 검색 | 제품 Plan |
| :--- | :--- |
| ![고급 쿼리와 이슈 결과 표](design/screens/09-이슈검색-라이트.png) | ![Step 표와 상세](design/screens/03-제품Plan-다크.png) |
| **일지 · 일** | **일지 · 주** |
| ![오늘 일지와 할일](design/screens/05-오늘-라이트.png) | ![요일별 일지와 계획](design/screens/07-주간-다크.png) |
| **구조** | **노트** |
| ![이슈 계층과 상세](design/screens/02-구조-다크.png) | ![서식과 표가 있는 노트 편집기](design/screens/04-노트-다크.png) |

## 일지 사용법

| 요일 가로 | 요일 세로 |
| :--- | :--- |
| ![요일이 위에 놓인 월 보기](design/screens/10-월간가로-다크.png) | ![요일이 왼쪽에 놓인 월 보기와 날짜 창](design/screens/11-월간세로-라이트.png) |

1. **보기 바꾸기** — 사이드바에서 **일지**를 열고 위쪽의 `일 | 주 | 월`이나 `Alt+1`·`Alt+2`·`Alt+3`을 씁니다. `PageUp`·`PageDown`으로 앞뒤 기간, `T`로 오늘로 갑니다. 줄을 편집할 때는 `Alt+PageUp`·`Alt+PageDown`으로 날짜를 옮깁니다. 줄 표시는 `Ctrl+1`로 바꿉니다. 노트에서는 `Alt+1`도 됩니다.
2. **방향 바꾸기** — 월 보기는 처음에 월~일이 위에 있습니다. `V`를 누르면 요일이 왼쪽으로 갑니다. 마지막 방향을 기억합니다. **주말 숨기기**는 주 보기에도 함께 적용됩니다.
3. **읽고 쓰기** — 날짜를 누르면 창이 열리고 바로 쓸 수 있습니다. 두 번 누르면 일 보기로 갑니다. `Esc`로 저장하고 닫습니다. 저장에 실패하면 초안이 열린 채로 남습니다.
4. **할 일 만들기** — 쓴 줄을 우클릭해 **할 일로 만들기**를 고르거나 `Ctrl+Shift+Enter`를 누릅니다.
5. **할 날 옮기기** — 할 일을 다른 날로 끌면 할 날과 연결된 일지 줄이 옮겨지고 납기는 그대로입니다. **되돌리기**로 복구할 수 있습니다.

## 고급 검색 예시

**이슈 → 이슈 검색 → 고급**에서 아래 식을 하나씩 실행하세요.

| 찾을 이슈 | 조건식 |
| :--- | :--- |
| 이번 주 월요일 이후가 납기인 할일·진행 이슈 | `status IN (todo, doing) AND due >= startOfWeek() ORDER BY due ASC` |
| 내 담당 중 제목에 ‘검토’가 들어간 이슈 | `assignee = currentUser() AND title ~ "검토"` |
| 납기가 지난 미완료 이슈 | `status != done AND due < now() ORDER BY due ASC` |

- **연산자** — `=`, `!=`, `IN`, 문자열 포함 `~`, 날짜 비교 `<`, `<=`, `>`, `>=`, `AND`, `OR`, `NOT`, 괄호, `ORDER BY … ASC/DESC`.
- **함수** — 담당자·요청자는 `currentUser()`(설정의 **내 이름**), 납기·생성·수정은 `now()`와 `startOfWeek()`를 지원합니다. 달력 날짜는 서울 기준입니다.

검색 범위는 볼트의 이슈 필드입니다. Jira 연동과 이슈 본문 전문 검색은 지원하지 않습니다.

<details>
<summary>칸반 키보드 이동과 설정 복구</summary>

- 카드 어느 곳에서나 끌어 옮길 수 있습니다. **Esc**로 이동을 취소합니다.
- 카드 손잡이나 키에 초점을 둔 뒤 **Space**로 이동을 시작하고, 방향키로 위치를 고른 뒤 **Enter**로 확정하거나 **Esc**로 취소합니다. 열 안에서 순서를 바꾸려면 **수동 순서**를 선택하세요.
- WIP 경고는 빠른 필터를 적용하기 전의 열 전체 건수를 기준으로 표시됩니다. 제한을 넘겨도 카드를 추가할 수 있습니다.
- 저장 필터는 `MI/.mi/issue-filters.json`, 칸반 설정과 순서는 `MI/.mi/kanban.json`에 있습니다. 복구할 때는 `MI/보관/<날짜>/`의 원본과 현재 파일을 비교하세요.

</details>

## 처음 5분

다음 순서로 일지 한 줄을 이슈로 만들고 계획에 연결해 보세요.

1. **일지** — ‘측정 결과 검토’를 적으세요. 그 줄에서 **Ctrl+Shift+Enter**를 누르면 이슈가 생기고 줄에 연결됩니다.
2. **주** — 위쪽에서 **주**를 고르고 할 일을 작업할 날짜로 드래그하세요. **Ctrl+Z**로 이동을 취소할 수 있습니다.
3. **구조** — 제목을 누르면 행이 선택됩니다. **F2**, **Enter** 또는 제목을 한 번 더 눌러 이름을 고치세요. **↑**와 **↓**로 옆 이슈의 상세 정보를 확인하고 납기를 정하세요.
4. **제품 Plan** — 이슈 수를 누르거나 이슈 셀에서 **Enter**를 눌러 연결된 이슈를 여세요. **+** 또는 **Shift+Enter**로 기존 이슈를 연결하거나 새 이슈를 만드세요. 제품이 없으면 엑셀에서 가져오거나 빈 제품을 만드세요.
5. **명령 팔레트** — Obsidian에서 **Ctrl+P**를 누르고 `MI-Planner`를 검색하세요. MI 화면에서는 **Ctrl+K**로 이슈 제목을 찾고 **Esc**로 돌아옵니다.

## 샘플 데이터

예시에 나오는 제품, Plan, 스텝, 설비, 담당자, 레시피 ID는 모두 가상입니다. [샘플 데이터 안내](docs/sample-data.md)에서 스텝 코드와 Plan별 차이를 확인하세요.

## AI 도구 연결

**설정 → MI-Planner → AI 도구 연결 → 연결하기**에서 볼트 최상위의 `AGENTS.md`와 `CLAUDE.md`에 들어갈 내용을 확인하고 **적용**을 누르세요. AI 도구에서 이 볼트 폴더를 여세요. 새 Markdown 파일은 `MI/노트/`에 두고 트리에서 우클릭해 **MI 노트로 바꾸기**를 선택하면 번호가 붙습니다. **연결 해제**는 직접 고치지 않은 안내 구역만 지웁니다.

연결한 AI가 읽은 내용은 그 AI의 서버로 갑니다. 회사 노트에는 회사가 허용한 AI만 쓰세요. 안내문은 파일 접근을 막지 못합니다.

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
