# 업데이트 알림과 클릭 업데이트 (WP-35, 0.5.2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Git(`dist` 브랜치 clone)으로 설치한 MI-Planner가 새 버전을 조용히 알리고, 사용자가 클릭 한 번으로 `git pull --ff-only` 후 플러그인을 다시 불러온다.

**Architecture:** `plugin/src/setup/update.ts`가 플러그인 폴더에서 시스템 `git`을 `child_process.execFile`로 실행한다(회사 프록시가 PowerShell·HTTP 다운로드는 막지만 git은 통과). 확인은 `git fetch origin dist` + `git show origin/dist:manifest.json`의 version 비교. 새 버전이 있을 때만 상태 표시줄에 작은 항목이 나타난다. Git 설치가 아니면(ZIP 설치) 자동 확인은 아무것도 하지 않고, 설정 화면에만 릴리스 페이지 링크를 둔다.

**Tech Stack:** TypeScript, Obsidian API, Node `child_process`/`fs` (Electron renderer), node:test (esbuild `--test`), Playwright real-app QA.

**Spec:** 사용자 요청(2026-12-17): "플러그인에서 업데이트 새로 있으면 알람 거슬리지 않을정도로 보이고, 유저가 클릭으로 할수 있게". 디자인 규칙: design-premium, 라이트/다크, `plugin/styles/interaction.css`의 Apple 빌트인 호버.

## Global Constraints

- AGENTS.md "M1에는 네트워크 코드가 없어야 한다"와 O-36 "플러그인에는 네트워크 코드를 넣지 않는다"의 **예외**를 새 결정 O-37로 기록한다: 허용 범위는 플러그인 폴더에서 시스템 git으로 `origin`(사용자가 clone한 원격)의 `dist` 브랜치를 fetch/pull 하는 것뿐. HTTP 요청 코드(`fetch`, `requestUrl`, XHR)는 여전히 금지. 텔레메트리 없음.
- 팝업·Notice로 "새 버전 있음"을 알리지 않는다. 표시는 상태 표시줄 항목 하나뿐(설정 화면은 별도).
- 확인 시점: 레이아웃 준비 60초 뒤 1회, 이후 12시간마다. 설정 `updateCheck`(기본 `true`) 끄면 자동 확인 안 함.
- 모든 git 호출: `execFile('git', ['-C', dir, ...], { timeout: 30_000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })`. 셸 문자열 조합 금지.
- 자동 확인의 실패(오프라인, git 없음, 인증, 타임아웃)는 조용히 무시한다. 콘솔에 `console.debug` 한 줄만.
- 폴더 경로: `(app.vault.adapter as FileSystemAdapter).getBasePath()` + `plugin.manifest.dir`. `.git`이 없으면 Git 설치가 아니다.
- 버전 0.5.1로 올린다(manifest.json 루트·plugin, package.json, versions.json 있으면 함께).
- 문구는 한국어, 짧게. 아래 카피를 그대로 쓴다.

## UX / Design spec

상태 표시줄 항목(`plugin.addStatusBarItem()` 별도 항목, `mi-root mi-update` 클래스, 기존 `.mi-status` 렌더와 독립):
- 평소: `display:none`(빈 공간도 차지하지 않음).
- 새 버전: `<button class="mi-update-btn" aria-label="MI-Planner 0.5.2 업데이트">` 안에 6px 강조색 점(`var(--mi-accent)`, 원) + 글자 `0.5.2 업데이트`. 글자는 상태 표시줄 보조색(`var(--text-muted)`), 12px, 굵기 기본. 배경 없음; 호버 시 interaction.css의 공용 호버 면(button 셀렉터가 이미 잡음 — 새 호버 규칙을 만들지 말고 공용 규칙을 그대로 받게 한다), `cursor: default`. 애니메이션·깜박임 없음. 등장은 opacity 0→1 `var(--mi-appear)`.
- 클릭 → Obsidian `Menu`(앵커 팝오버) 항목 2개: `지금 업데이트` (icon `download`), `이 버전 건너뛰기` (icon `eye-off`). 건너뛴 버전은 settings `skipVersion`에 저장하고 그 버전이면 표시 안 함(더 새 버전이면 다시 표시).
- 업데이트 중: 버튼 글자 `업데이트 중…`, 점 대신 회전 없는 회색 점, `aria-busy=true`, 재클릭 무시.
- 성공: `git pull --ff-only` 후 `app.plugins.disablePlugin(id)` → `enablePlugin(id)`로 다시 불러온다. 다시 켜진 뒤 Notice 한 번: `MI-Planner 0.5.2로 업데이트했습니다.` (재로드 전에 `localStorage['mi-planner-updated']=버전`을 남기고 onload에서 읽어 표시 후 삭제).
- 실패: Notice `업데이트하지 못했습니다. 플러그인 폴더의 update.cmd를 실행해 보세요.` + git stderr 첫 줄. 항목은 원래 상태로 복귀.
- 라이트/다크 모두 Obsidian 변수만 사용(하드코딩 색 없음). 기존 aurora.css `.status-bar .mi-root.mi-status` 규칙의 높이·패딩과 맞춘다.

설정 화면(`settings.ts`, 기존 `버전` 행을 바꾼다):
- 이름 `버전`, 설명 `0.5.1 · 최신 버전입니다` / `0.5.1 · 0.5.2 사용 가능` / `0.5.1 · 확인하지 못했습니다` / Git 설치 아님: `0.5.1 · Git으로 설치하지 않아 자동 업데이트를 쓸 수 없습니다`.
- 버튼: Git 설치면 `지금 확인`(확인 중 `확인 중…` 비활성), 새 버전이면 `업데이트`로 바뀜. Git 설치 아님이면 `릴리스 페이지` → `window.open('https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest')`(사용자 클릭 링크일 뿐 네트워크 코드 아님).
- 토글 `새 버전 자동 확인` (설명 `12시간마다 Git으로 확인합니다. 새 버전이 있으면 상태 표시줄에 작게 표시합니다.`).

## Review Focus

1. 플러그인 폴더에 로컬 변경이나 분기된 커밋이 있어 `pull --ff-only`가 실패 → 데이터(`data.json`, untracked) 손실 없이 실패 Notice, 플러그인은 계속 동작.
2. git이 PATH에 없음 / 오프라인 / 프록시 인증 실패 → 자동 확인은 아무 표시 없음, 설정의 `지금 확인`은 `확인하지 못했습니다`.
3. 원격 버전이 같거나 더 낮음(`0.5.1` vs `0.5.1`, `0.10.0` vs `0.9.0` 숫자 비교) → 표시 없음.
4. 플러그인 unload 중 진행 중인 확인/타이머 → interval 해제, 끝난 확인이 사라진 DOM을 건드려도 오류 없음.
5. `origin/dist`가 없는 clone(예: main을 clone) → `nogit`이 아니라 `error`로 처리, 조용히.

---

### Task 1: update.ts 코어 (TDD)

**Files:**
- Create: `plugin/src/setup/update.ts`
- Test: `plugin/test/update.test.ts`

**Interfaces — Produces:**
```ts
export type Run = (args: string[]) => Promise<string>; // stdout, rejects with Error(message=stderr first line)
export type UpdateState = { kind: 'nogit' } | { kind: 'current' } | { kind: 'available'; latest: string } | { kind: 'error'; message: string };
export function isNewer(remote: string, local: string): boolean;
export function gitRunner(dir: string): Run;               // execFile wrapper per Global Constraints
export function isGitInstall(dir: string): boolean;        // fs.existsSync(join(dir,'.git'))
export async function checkUpdate(dir: string, local: string, run?: Run): Promise<UpdateState>;
export async function applyUpdate(run: Run): Promise<void>; // run(['pull','--ff-only','origin','dist'])
```

- [ ] Step 1: 테스트 작성 — `isNewer('0.5.2','0.5.1')===true`, `isNewer('0.10.0','0.9.0')===true`, `isNewer('0.5.1','0.5.1')===false`, `isNewer('0.5.0','0.5.1')===false`; fake `run`으로 `checkUpdate` → `available{latest:'0.5.2'}`, `current`, fetch reject → `error`; 임시 폴더(.git 없음) → `nogit`. 실제 git 통합 테스트: 임시 bare 저장소에 `dist` 브랜치(manifest 0.5.1) 만들고 clone, bare에 0.5.2 커밋 push, `checkUpdate`→available, `applyUpdate` 후 clone의 manifest가 0.5.2; untracked `data.json` 그대로; tracked 파일을 로컬 수정한 상태에서 원격도 같은 파일을 바꾸면 `applyUpdate` reject하고 `data.json` 보존.
- [ ] Step 2: `npm --prefix plugin test` → 실패 확인.
- [ ] Step 3: 구현. `checkUpdate`: nogit 검사 → `run(['fetch','--quiet','origin','dist'])` → `run(['show','origin/dist:manifest.json'])` JSON.parse → version 비교.
- [ ] Step 4: 테스트 통과.

### Task 2: 상태 표시줄 항목 + 설정 + 재로드

**Files:**
- Create: `plugin/src/ui/updateBadge.ts`, `plugin/styles/update.css` (스타일 번들 방식은 기존 styles/*.css 포함 방식을 따른다)
- Modify: `plugin/src/main.ts` (onload에서 생성·타이머·`localStorage` 성공 Notice), `plugin/src/settings.ts` (`updateCheck: boolean` 기본 true, `skipVersion: string` 기본 '', `버전` 행, 토글)

**Interfaces — Consumes:** Task 1 전부.

- [ ] Step 1: Design spec대로 구현. `registerInterval`로 12시간 타이머, `window.setTimeout` 60초는 onunload에서 해제.
- [ ] Step 2: `npm --prefix plugin run build` 와 `npm --prefix plugin test` 통과.

### Task 3: 실제 Obsidian 검증

**Files:** Create `qa/update.spec.ts` (`qa/git-dist.spec.ts`와 같은 harness 사용).

- [ ] Step 1: 격리 볼트에서 플러그인 폴더를 **로컬 bare 저장소**(file 경로)의 `dist` clone으로 만든다: bare 저장소에 `dist-tree.mjs` 출력(0.5.1)을 커밋, 다음 커밋으로 manifest version만 `0.5.2`. 볼트의 플러그인은 첫 커밋으로 clone(혹은 clone 후 `reset --hard HEAD~1`). 테스트에서 확인 지연은 설정이나 명령으로 즉시 실행 가능해야 한다 — 명령 팔레트 명령 `MI: 업데이트 확인`(id `check-update`)을 추가해 사용.
- [ ] Step 2: 검증 — 명령 실행 후 상태 표시줄 `0.5.2 업데이트` 버튼 보임(Notice 없음), 라이트·다크 스크린샷 `qa/screens/update-light.png`, `update-dark.png`; 클릭 → 메뉴 `지금 업데이트` → 플러그인 재로드 후 `app.plugins.plugins['mi-planner'].manifest.version==='0.5.2'`, 성공 Notice 보임, 버튼 사라짐. 두 번째 시나리오: `.git` 없는 설치 → 명령 실행해도 상태 표시줄 항목 없음.
- [ ] Step 3: `OBSIDIAN_EXE=C:\CODEX\MI-Studio\Runtime-1.13.7\Obsidian.exe`로 `npx playwright test update.spec.ts git-dist.spec.ts hover.spec.ts consistency.spec.ts` 통과(hover/consistency는 새 버튼이 공용 호버를 따르는지).

### Task 4: 문서와 버전

- [ ] `docs/decisions.md`에 `## O-37 · Git으로 새 버전 확인과 클릭 업데이트 (WP-33)` — 2026-12-17 오너 요청, O-36과 AGENTS.md 네트워크 금지의 예외 범위(Global Constraints 첫 줄), 이유(회사 프록시가 git만 통과), ZIP 설치는 릴리스 링크만.
- [ ] `AGENTS.md` 16줄에 "예외: O-37의 git 업데이트 확인" 추가.
- [ ] README.md/README.en.md 업데이트 절에 "새 버전이 나오면 상태 표시줄에 작게 표시되고, 클릭해 업데이트" 한 문장. `docs/CURRENT.md`, `docs/WORKLOG.md`에 WP-33 한 줄.
- [ ] 버전 0.5.1.
