<div align="center">

<img src="docs/assets/banner.svg" width="100%" alt="MI-Planner for Obsidian" />

**일지에 적은 한 줄을 할일로 만들고 제품의 작업 단계까지 연결하세요.**

[![Latest release](https://img.shields.io/github/v/release/jaeyoonko1/obsidian-mi-planner?color=9475e5)](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/jaeyoonko1/obsidian-mi-planner/total?color=268577)](https://github.com/jaeyoonko1/obsidian-mi-planner/releases)
[![License MIT](https://img.shields.io/badge/license-MIT-268577)](LICENSE)
[![Obsidian 1.7.2+](https://img.shields.io/badge/Obsidian-1.7.2%2B-7959c6)](plugin/manifest.json)
![Windows](https://img.shields.io/badge/platform-Windows-2774bb)

[English](README.md) · **한국어**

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

## 설치

> [!IMPORTANT]
> **Windows · Obsidian 데스크톱 1.7.2 이상** — Obsidian에서 볼트를 한 번 연 뒤 앱을 닫으세요. 아래 방법 중 **하나만** 선택하세요. 명령은 `.obsidian`이 들어 있는 볼트 폴더에서 실행합니다.

### 1. PowerShell

```powershell
irm https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.ps1 | iex
```

### 2. 명령 프롬프트(cmd)

```cmd
powershell -NoProfile -ExecutionPolicy Bypass -c "irm https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.ps1 | iex"
```

### 3. 더블클릭으로 설치

[Releases](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)에서 [**install.cmd**](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.cmd)를 받아 볼트 폴더에 넣고 더블클릭하세요. 다른 폴더에서 실행하면 볼트를 선택하는 창이 열립니다.

**플러그인 켜기** — Obsidian 다시 열기 → 설정 › 커뮤니티 플러그인 → 제한 모드 끄기 → **MI-Planner** 켜기.

<details>
<summary>스크립트 없이 수동 설치하기</summary>

[같은 릴리스](https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest)에서 `main.js`, `manifest.json`, `styles.css`를 받으세요. 볼트 안에 `.obsidian/plugins/mi-planner/`를 만들고 세 파일을 그 안에 바로 넣으세요. 위 순서대로 플러그인을 켜세요.

</details>

**업데이트** — Obsidian을 닫고 같은 명령이나 설치 파일을 다시 실행하세요. 설치 프로그램이 이전 플러그인 버전을 `.obsidian/plugins/.mi-planner-backup-*`에 보관합니다.

> [!NOTE]
> 위 명령은 내려받은 스크립트를 실행합니다. 실행 전에 [install.ps1 원문](https://github.com/jaeyoonko1/obsidian-mi-planner/blob/main/install.ps1)을 확인하세요. 설치 프로그램은 GitHub에서 최신 릴리스를 받아 배포 파일의 체크섬을 대조한 뒤 볼트에 플러그인을 설치합니다. 이 검사는 스크립트 자체의 출처까지 보증하지는 않습니다.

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

MI-Planner는 볼트 안에서 로컬로 동작합니다. 플러그인은 외부로 데이터를 보내지 않으며 사용 통계도 수집하지 않습니다. 설치 프로그램은 GitHub에서 릴리스를 받을 때 인터넷 연결이 필요합니다.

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
