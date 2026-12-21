# 현재 상태

## 2026-12-21 · WP-47 · 0.6.9 전체화면 최근 노트

하단 호버와 명령으로 여는 커버플로 셸프, 카드 수와 필터 설정을 구현했다. 빌드, 단위·브라우저 258건, 격리 Obsidian 셸프 2건, ZIP 업데이트 표시 1건, 재검사 포함 회귀 15건 통과. 설정 창 종료 시 간헐적인 렌더러 오류는 남아 있다. [작업 기록](WORKLOG.md) · [결정 O-44](decisions.md) · [릴리스 노트](RELEASE-NOTES.md)

로컬 구현 차단 사항은 없다. 다음은 Claude의 변경 검토와 커밋이며 다음 WP는 미지정이다. 배포하지 않았다.

## 2026-12-18 · WP-43 · 0.6.8 노트 목차, / 명령, 수식

[계획](superpowers/plans/2026-12-18-toc-slash-menu.md)대로 목차 레일(제목 3개 이상, 편집기 폭 640px 이상), 본문 `mi-toc` 블록(읽기 보기 처리기 포함), 최근 사용 순 / 명령 18개(수식 포함), `$…$`·`$$…$$` 수식 렌더(Obsidian MathJax)를 넣었다. 단위 251건, 빌드, 격리 Obsidian toc-slash·math 4건, editor011·update 42건 통과(editor011 첫 실행에서 5건이 부하로 실패했다가 재실행·단독 실행 모두 통과). 물리 한글 IME는 미실행. [결정 O-43](decisions.md)

## 2026-12-18 · WP-43 · 노트 수식 부분 작업

인라인·블록 수식의 표시와 원문 편집을 구현했다. 빌드, 단위·Chromium 247건과 격리 실앱 2건 통과. 수식 작업의 차단 사항은 없다. 다음은 WP-43 목차·메뉴 통합이며 버전과 릴리스 노트는 유지했다. [작업 기록](WORKLOG.md)
## 2026-12-18 · WP-45 · Home/End 키

Structure·Plan·칸반·편집기 키 이동과 QA 4건을 추가했다. 빌드와 단위 시험 재실행 통과. 격리 Obsidian WP45 4건 통과, 관련 회귀(editor011·kanban·plan-isolated·tree011·access011)에서 남은 실패 2건(WP25-6 HTML 원본, tree011 S6 키보드 형제)은 main에서도 같이 실패한다. 0.6.7로 배포했고 다음 WP는 미지정이다. [작업 기록](WORKLOG.md)

## 2026-12-18 · WP-44 · 0.6.6 Aurora 노트 흰 배경

- MI Aurora 라이트 노트 배경을 흰색으로 바꿨다(theme.css, qa/aurora-note-bg.spec.ts).

## 2026-12-18 · WP-42 · 0.6.5 탭 안 이슈 상세

[계획](superpowers/plans/2026-12-18-issue-peek.md)에 따라 이슈·Step 상세를 현재 탭 안에 띄우고 사용자가 연 오른쪽 상세는 유지한다. 단위 241건, 빌드, 격리 Obsidian WP-42 4건 통과. 관련 회귀 45건 통과, 구조 성능과 재시작 후 연결 노트 열기 2건 실패. 다음 WP는 미지정이며 두 실패는 후속 확인이 필요하다. [작업 기록](WORKLOG.md) · [결정 O-42](decisions.md)
## 2026-12-18 · WP-43 · 0.6.5 노트 목차와 / 명령

[WP-43 계획](superpowers/plans/2026-12-18-toc-slash-menu.md)의 목차 레일, 본문 목차, 읽기 보기 처리기와 최근순 명령 17개를 구현했다. 브라우저 포함 단위 시험 247건과 빌드 통과. 합성 Edge 화면 2장을 확인했다. [검증 기록](WORKLOG.md) · [릴리스 노트](RELEASE-NOTES.md)

다음은 Claude가 격리 Obsidian에서 `qa/toc-slash.spec.ts` 두 테마를 실행하고 화면을 확인하는 일이다. 실앱과 물리 IME는 미실행이다. 로컬 빌드를 막는 항목은 없고 다음 WP는 미지정이다. 커밋·배포하지 않았다.

## 2026-12-18 · WP-41 · 0.6.4 노트 드래그 성능

[계획](superpowers/plans/2026-12-18-drag-perf.md)의 드래그 강조·순서 저장 최적화와 버전 갱신을 적용했다. 단위 238건, 타입 검사와 빌드 통과. Git 쓰기 시험과 Playwright는 미실행이며 실앱 지연은 미측정이다. 다음 WP는 미지정이다. [작업 기록](WORKLOG.md)

## 2026-12-17 · WP-38 · 0.6.1 README 갱신

한국어·영어 README에 현재 기능과 고급 검색 예시를 정리하고, 칸반 대표 화면과 스크린샷 6장을 배치했다. 설치 시험 15건, 단위 시험 234건, 격리 Obsidian 캡처 시험 2건 통과. 합성 DEMO 이미지 7장을 직접 확인했다. [작업 기록](WORKLOG.md) · [캡처](../design/screens/)

Git 쓰기를 수행하는 업데이트 통합 시험 1건은 미실행이다. README 작업을 막는 항목은 없으며 다음 WP는 미지정이다.

## 2026-12-17 · WP-38 · 0.6.0 화면 다듬기

이슈 검색·칸반·상세의 추가 행과 빈 값을 정리하고, 칸반 카드·열 머리·탭을 다듬었다. 빌드 성공, 단위 234건 통과, 격리 Obsidian 41건 재검사 포함 통과. 1440×900 다크·라이트 캡처 8장을 교체하고 확인했다. [변경과 검증](WORKLOG.md) · [캡처](../qa/screens/WP-38/)

물리 한글 IME와 Git 업데이트 쓰기 검증은 미실행이다. 0.6.0 배포 파일은 이 아래 통합 빌드 기준이다. 다음 WP 미지정.

## 2026-12-17 · WP-38 · 0.6.0 이슈 검색·칸반·바로 입력

[통합 계획 Task 10](superpowers/plans/2026-12-17-jira-issues-kanban.md)을 구현하고 로컬 배포 파일을 생성했다. [변경·검증 기록](WORKLOG.md) · [릴리스 노트](RELEASE-NOTES.md) · [저장 결정 O-39·40](decisions.md)

빌드 성공, 브라우저 포함 단위 234건과 설치 15건 통과. 격리 Obsidian에서 재검사 포함 WP-38 28건, 기존 회귀 29건, 일관성·호버·모션 13건, ZIP 업데이트 1건이 각각 통과했다. 0.5.5 왕복을 확인했고 다크·라이트 8장은 `qa/screens/WP-38/`에 있다. GitHub용 파일은 `release/github/0.6.0/`, 파일럿은 `release/MI-Planner-0.6.0.zip`이다.

1만 건 p95는 검색 183.6ms, 정렬 134.5ms, 칸반 전환 389.9ms다. 보드 전환은 최적화 후에도 300ms를 넘는다. 설정 창 종료 시 기존 간헐적 렌더러 오류가 남는다. Git 업데이트, 중첩 iframe, 물리 IME와 최저 앱 버전은 미실행이다. 사용자 지시에 따라 커밋·푸시·게시하지 않았다. 다음 WP 미지정.

## 2026-12-17 · WP-37 · 0.5.5 한글 조합 중 링크 추천과 찾기

[계획](superpowers/plans/2026-12-17-ime-live-suggest.md) 1~3을 구현했다. 한글 조합 중에도 `[[` 후보와 Ctrl+F 결과가 갱신된다. 단위 205개 통과, 격리 Obsidian editor011 WP36·WP33·WP25-8 6개 통과(간헐적 렌더러 `illegal access`는 재실행 통과). 물리 한글 IME는 미실행. 다음 WP 미지정.

## 2026-12-17 · WP-34 · 0.5.4 로컬 배포 준비

찾기 팔레트·메뉴·팝오버의 열기와 닫기 모션, 밀도와 독립적인 줄 간격 설정을 통합했다. 기본 줄 간격은 촘촘이다. [릴리스 노트](RELEASE-NOTES.md) · [검증 기록](WORKLOG.md) · [README 화면](../design/screens/)

GitHub 배포 파일 10개는 `release/github/0.5.4/`, 파일럿 ZIP은 `release/MI-Planner-0.5.4.zip`에 생성했다. 테마는 0.5.3과 같다. 다음 WP는 미지정이다. 조정자가 [배포 절차](RELEASE-PROCESS.md)에 따라 커밋·푸시와 dist 게시를 맡는다.

빌드 성공, 브라우저 포함 단위 시험 206건과 설치 시험 15건 통과. 격리 Obsidian에서는 재검사 포함 일관성 6건, 호버 2건, 모션 4건, ZIP 업데이트 확인 1건이 통과했다. Git 쓰기가 필요한 단위 시험과 실앱 업데이트 시험은 제외했다.

### 남은 확인 사항

설정 창 종료 후 간헐적인 렌더러 `illegal access`, 기존 HTML 노트 중첩 iframe 시간 초과 6건과 Graphite 탐색기 표시 시점 문제는 남아 있다. 이전 버전의 판정 대기 항목은 아래에 유지한다.

## 작업 이력

아래의 검증 결과와 다음 단계는 각 작업 당시의 기록이다.

### 2026-12-17 · WP-36 · 0.5.3 Git 업데이트 오류 수정

복수 branch.dist.merge 설정에서도 update.cmd와 앱이 origin/dist만 적용하도록 수정하고 실제 Git 복제본에서 검증했다. 기존 스크립트가 실패하면 README 수동 명령으로 갱신한다. 다음 WP 미지정.

### 2026-12-17 · WP-34 · 줄 간격 설정

설정 → MI-Planner → 밀도 아래에서 줄 간격을 촘촘·보통·넓게로 고른다. 저장값이 없으면 촘촘이다. 보통 밀도 기준 노트·일지는 32 → 24px, 할일·상세는 36 → 30px, 트리는 36 → 26px, 구조·Plan은 36 → 28px다. [밀도별 측정과 검증](WORKLOG.md#실앱-측정) · [화면 12장](../qa/screens/WP-34/)

빌드와 단위 201/201, 격리 실앱은 재검사 포함 37/43이다. 기존 HTML 노트 중첩 iframe 시간 초과 6건이 남아 있다. Graphite 탐색기는 기본 속도에서 폴더 표시 시점에 따라 실패하고 조작 간격 120ms에서는 통과했다. 다음 WP는 미지정이며 커밋·통합은 조정자가 맡는다.

### 2026-12-17 · WP-34 · 찾기 팔레트와 팝업 모션

Ctrl+Space·Ctrl+K 찾기와 MI 팝업에 140ms 열기와 100ms 닫기를 적용했다. Esc와 Enter는 즉시 처리하고 모션 감소 설정을 따른다. [작업 기록](WORKLOG.md) · [다크·라이트 비교](../qa/screens/WP-34/)

빌드와 단위 201/201, 격리 Obsidian 모션 4/4(재검사 포함), 호버·일관성 8/8을 확인했다. 설정 창 종료 후 간헐적인 렌더러 `illegal access`가 남아 있다. 로컬 통합을 막는 항목은 없다. 다음 WP는 미지정이며 조정자가 커밋과 통합을 맡는다.

### 2026-12-17 · WP-35 · 0.5.2 업데이트 알림

[O-37](decisions.md)에 따라 Git 설치의 새 버전 표시와 클릭 업데이트를 구현했다. 단위 테스트와 실제 Obsidian `qa/update.spec.ts`(표시·클릭 업데이트·재로드·Git 아님, 라이트·다크) 통과. 다음 WP는 미지정이다.

### 2026-12-17 · WP-33 · 0.5.1 링크 추천 (Task 1)

`[[` 검색에서 노트 → 일지 → Task 순으로 최대 8개를 추천한다. 브라우저 포함 테스트 203개 통과, 타입 오류 0건. [검증 기록](WORKLOG.md)

막힌 사항은 없다. 다음은 [Task 2](superpowers/plans/2026-12-17-link-suggest-notes-first.md)의 격리 Obsidian 확인과 0.5.1 배포다. 커밋과 배포는 담당자가 진행한다.

### 2026-12-17 · WP-32 · Git 설치와 업데이트 로컬 검증

[배포 절차](RELEASE-PROCESS.md) · [한국어 설치](../README.md#설치) · [영어 설치](../README.en.md#install) · [검증 기록](WORKLOG.md)

0.5.0 기반 배포 트리 9개 파일과 `update.cmd`를 준비했다. 빌드, 브라우저 포함 단위 201개, dist 생성 2개, 설치 15개, 기존 ZIP self-test, 임시 Git 저장소 복제·업데이트를 통과했다. 격리 Obsidian에서 테마 신규 설치·교체·백업과 선택 유지, 동일 버전 CSS 보존을 확인했다.

다음 WP는 미지정이다. 로컬 검증을 막는 문제는 없다. 커밋과 원격 배포는 담당자가 진행한다. 공개 설치 명령은 원격 `dist` 브랜치 게시 후 사용할 수 있다. 실제 회사망은 미검증이다.

### 2026-12-17 · WP-30 · 0.5.0 로컬 배포 준비

[릴리스 노트](RELEASE-NOTES.md) · [검증 기록](WORKLOG.md) · [README 화면](../design/screens/)

0.5.0 플러그인과 두 종류의 ZIP을 만들었다. Windows 오프라인 설치용은 `release/github/0.5.0/MI-Planner-0.5.0.zip`, 일반 배포본은 `release/MI-Planner-0.5.0.zip`이다. 빌드 성공, 단위 197 통과·2 건너뜀, 설치 15 통과, 실제 Obsidian에서 일관성·호버 8개와 README 캡처 2개 통과. 실앱 검사는 소프트웨어 렌더링으로 진행했다.

다음 WP는 미지정이다. 조정자가 커밋과 배포를 맡는다. 전체 회귀는 미실행이며 기존 `aurora-secondary.spec.ts` 중첩 iframe 시간 초과 6건과 editor011/settings의 간헐적 렌더러 `illegal access`가 남아 있다.

### 2026-12-17 · WP-31 · Windows 오프라인 설치 ZIP

[한국어 설치 안내](../README.md#설치) · [영어 설치 안내](../README.en.md#install) · [검증 기록](WORKLOG.md)

로컬 `release/github/0.4.5/`에 `MI-Planner-0.4.5.zip`과 `MI-Planner-0.4.5.zip.sha256`을 만들었다. ZIP을 모두 풀고 `install.cmd`를 실행하면 추가 다운로드 없이 볼트를 골라 설치할 수 있다. 빌드 성공, 단위 197개 통과·2개 건너뜀, 설치 15개 통과. 온라인 403과 정상 설치는 루프백으로 검증했다.

다음 WP는 미지정이다. 로컬 검증을 막는 문제는 없다. 공개 배포는 이번 범위 밖이며, 실제 회사망과 공개 릴리스 다운로드는 미확인이다. README의 Assets 그림은 이전 릴리스 화면이다.

### 2026-12-17 · WP-29 · Windows 설치 안내와 0.4.5 설치 파일

[한국어 설치 안내](../README.md#설치) · [영어 설치 안내](../README.md#install) · [화면 7장](assets/install/) · [검증 기록](WORKLOG.md)

다운로드 폴더에서 볼트를 골라 설치하는 흐름을 확인했다. 설치 테스트 12개 통과, 플러그인 단위 197개 통과·2개 건너뜀. 한영 안내가 들어간 배포 파일은 로컬 release/github/0.4.5/에 있다. 공개 릴리스에는 이전 설치 파일이 남아 있다.

다음 WP는 미지정이다. 공개 반영은 이번 작업 범위 밖이다. 격리 Obsidian의 Windows 사용자 조회 오류와 캡처 방법은 작업 기록에 남겼다.

### 2026-12-17 · WP-26 · 0.4.5 색인 캐시 시각·크기 (O-35)

[0.4.5 ZIP](../release/MI-Planner-0.4.5.zip) · [SHA-256](../release/MI-Planner-0.4.5.zip.sha256) · [계획](superpowers/plans/2026-12-17-index-cache-0.4.5.md) · [결정 O-35](decisions.md)

`MI/.mi/cache/index.json`을 v2(`{v:2, files:{path:{mtime,size,fields}}}`)로 저장한다. Obsidian 캐시가 비어 있어도 mtime과 크기가 같은 파일은 읽지 않는다. 옛 형식은 읽기 생략에 쓰지 않고, 읽을 수 없는 파일의 대체값으로만 쓴다. 다음 저장 때 v2로 바뀐다. 단위 197/197.

실제 Obsidian 1.13.7, 6천 문서, 각 30회, onload→nav p50/p95 (0.4.4 → 0.4.5):
- 재시작, MI 캐시 있음·Obsidian 캐시 비움 (`qa/perf-restart.spec.ts`): 1,257/1,381 → 765/817ms (목표 충족)
- 웜 (`qa/perf-warm.spec.ts`): 774/969 → 799/990ms. 첫 회차에 4번째 실행이 45초 안에 사이드바를 열지 못했고, 재실행은 30/30 통과했다.
- 첫 열기 (perf011 B8 cold): 6,673/8,427 → 6,154/6,435ms (미달. 읽어 둔 캐시가 없는 경우라 이 변경으로는 해결되지 않는다)
- smoke 통과.

### 2026-12-17 · WP-26 · 0.4.4 콜드 시작 읽기 조정

[0.4.4 ZIP](../release/MI-Planner-0.4.4.zip) · [SHA-256](../release/MI-Planner-0.4.4.zip.sha256)

실제 Obsidian 1.13.7, 노트 5천·이슈 1천, 각 30회. 같은 환경에서 다시 잰 0.4.3 → 0.4.4 onload→nav p50/p95: 콜드 7,849/8,604 → 6,673/8,427ms(목표 1,000 미달), 웜 833/981 → 774/969ms(충족). 콜드 시간은 렌더러 안에서 파일 열기가 느리고 libuv 대기열이 밀리기 때문이다(CPU 약 79% 유휴, 같은 읽기를 일반 node에서 하면 1.1~1.4초). 동시 읽기를 384에서 128로 줄였고, Obsidian이 이미 색인한 파일은 읽지 않는다. 후보 비교: 8/16/32/96/128개 동시 읽기, 디렉터리별 realpath, 4KB 헤더만 읽기, adapter(23초), worker_threads(Electron에서 거부). 웜 측정용 `qa/perf-warm.spec.ts`를 추가했다. 측정 기록은 `qa/.tmp/perf044-summary.jsonl`. 비교 측정은 모두 시험 전용 `--in-process-gpu` 옵션으로 돌렸다.

### 2026-12-17 · WP-26 · 0.4.3 성능 최적화와 코드 정리

[0.4.3 ZIP](../release/MI-Planner-0.4.3.zip) · [SHA-256](../release/MI-Planner-0.4.3.zip.sha256) · [계획](superpowers/plans/2026-12-17-perf-cleanup-0.4.3.md)

동작 변화 없는 정리 배포다. 빌드, `tsc --noUnusedLocals --noUnusedParameters` 0건, 단위 185/185(브라우저 2건 별도), ZIP 검증, 26개 항목 0.4.2와 동일을 확인했다.

- 성능 — 배포 번들 축소(minify, keepNames) 1,432,528 → 917,360B(-36%). 시작 색인 읽기를 고정 128건 묶음에서 빈 칸을 바로 채우는 풀로 바꿨다(합성 지연 조건 715 → 31ms). 제품별 Plan 역색인, 제목·검색 문자열 정규화 1회화, 비색인 경로 조기 반환. 합성 6천 문서 색인 웜 15.2 → 13.5ms, 콜드 27.8 → 25.9ms. `npm run bench` 추가.
- 정리 — 미사용 export 80개 제거, 중복 escape·숫자 포맷·isObject·clamp 통합(39파일, -193줄). `structure.ts` 1,477 → 1,170줄, `LineEditor.ts` 1,425 → 1,349줄을 하위 모듈로 기계적 분리.
- 실앱 — smoke·wp24-startup·editor011 실행. 실패는 모두 렌더러의 `illegal access` 콘솔 오류 검사이며 0.4.2 기준 빌드도 같은 방식으로 무작위 실패했다(설정 창 종료 예외, 기존). 실제 Obsidian 6천 문서 시작 p95는 재측정하지 않았다.

### 2026-12-17 · WP-25 · 0.4.2 격리 시연용 로컬 배포

[0.4.2 ZIP](../release/MI-Planner-0.4.2.zip) · [SHA-256](../release/MI-Planner-0.4.2.zip.sha256) · [설치와 복귀](../README.md#설치와-복귀) · [릴리스 노트](RELEASE-NOTES.md) · [WP-25](plans/WP-25.md)

빌드와 단위 183/183, ZIP 검증과 [0.4.1 업데이트·복귀 파일 검사](review/update-0.4.2.json)를 통과했다. 격리 실앱은 재검사 포함 120/121이다. WP25-* 52건은 모두 통과했다. [설정 창 종료 예외](review/WP-24-startup.md)는 access011 첫 시험과 재시도에서 각각 3회 발생했다. [작업 기록](WORKLOG.md) · [화면 28장](../qa/screens/WP-25/)

- 1·2절 — [0.4.1](../release/MI-Planner-0.4.1.zip)의 자동 저장 시 탐색기 깜빡임 수정과 이미지 임베드 삭제·실행 취소를 유지한다.
- 3·3B절 [O-33](decisions.md) — MI 편집 중과 중앙 탭이 없는 화면에서 Ctrl+K·Ctrl+Space로 찾기를 연다. Esc로 편집 위치와 선택을 복원한다. 표 열 선택은 Ctrl+Alt+Space다.
- 4·5절 [O-34](decisions.md) — 노트 트리 전체 접기·펼치기와 노트별 아이콘 모양·색을 지원한다. 찾기 결과에도 노트 아이콘을 표시한다.
- 6절 — Ctrl+F로 현재 본문을 찾고 막대에서 ‘전체 노트’를 선택할 수 있다. O-41에 따라 Ctrl+Shift+F는 Obsidian 전체 검색을 연다. 탭이 없으면 [오너 지시](../tools/orchestra/briefs/WP-25-impl-D-resume.md)에 따라 Ctrl+F로 전체 노트를 연다. 전체 결과는 노트별 아이콘·경로·건수를 표시한다. 전체 바꾸기는 확인 후 노트별로 보관·저장하며 개별 취소할 수 있다.
- 7절 — 노트·일지에서 이미지를 잘라내고 복사해 같은 첨부로 붙여넣거나 같은 편집기 안에서 끌어 옮길 수 있다.
- 8절 — 노트·이슈·일지에서 `[[`로 제목 일부와 별칭을 검색한다. 최근에 열거나 수정한 순서로 최대 8개를 표시한다.

다음은 조정자가 `wp/25-editing-fixes`에서 F 병합을 확정하는 일이다. 작업 파일의 충돌 표시는 없고 인덱스에는 CURRENT·WORKLOG·editor011 세 파일이 미해결로 남아 있다. 다음 WP는 미지정이다. ZIP 실앱 왕복과 물리 한글 IME는 미실행이며 대형 표 편집 시간은 실행별 편차가 있다.

### 0.4.0 · WP-24 · 격리 시연용 로컬 배포 완료

[ZIP](../release/MI-Planner-0.4.0.zip) · 기술 검사 155/155. 6천 문서 시작 p95 9.72초와 오늘 입력 26.5ms는 블러 켬 기준 미달이다.

개인·부서 복수 Structure, 오늘 집계, 그룹별 검색을 통합했다. [0.4.0 결과](review/0.4.0.md), [WP-24 근거](review/WP-24.md)를 먼저 확인한다. 대상은 격리 합성 시연이며 회사 설치·실데이터·원격 배포는 보류한다.

#### 직전 배포

2026-12-15 · [0.3.0 MI Aurora](review/0.3.0.md) 로컬 배포본 준비 완료. [ZIP](../release/MI-Planner-0.3.0.zip)에는 Aurora·Graphite와 리본이 포함된다. 격리 설치, 접기와 선택 복원, 0.2.1에서 업데이트 후 복귀를 확인했다. 시각 차이와 성능 판정은 보류한다.

배포 후 [실행 취소 보강 시험](review/qa-history-0.3.0.json)에서 38개 명령의 저장·취소·다시 실행을 확인했다. 배포 ZIP과 태그는 기존과 같다.

### 이전 버전

2026-12-15 · [0.2.1](review/0.2.1.md) 로컬 배포 완료. MI와 기본 파일 탐색기에서 노트 본문과 하위를 함께 다룬다. 격리 합성 환경에서 새 설치, [0.2.0-beta](review/FINAL-0.2.0-beta.md) → 0.2.1 → 베타 복귀를 확인했다.
[이전 기록](archive/CURRENT-history.md) · [정리](review/stage-cleanup.md) · [M1](review/stage-0.1.2.md)

아래 CR 판정 시 해당 이관·성능 동선과 탐색기 버전 호환성을 확인한다.

## 판정 대기와 검증 범위

- [CR-025](change-requests/CR-025-aurora-visual.md) 시안 차이와 [CR-026](change-requests/CR-026-aurora-perf.md) 입력 지연·콜드 스타트 편차는 판정 대기다. 기준은 유지한다.

- [CR-022](change-requests/CR-022-pages-v2.md) HTML·표 선택 이관과 [CR-023](change-requests/CR-023-evals.md) 평가 선택 이관은 Claude 판정 대기. 두 옵션 기본 꺼짐.
- [CR-024](change-requests/CR-024-plan-variance.md) 9549행 파서 편차 기록 방식 판정 대기. 개별 150ms 상한 유지.
- 실제 데이터·회사 PC·실사용 프로필과 외부 배포는 검증 범위 밖이다.
