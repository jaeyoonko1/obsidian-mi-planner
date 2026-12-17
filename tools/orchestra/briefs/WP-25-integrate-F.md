> **이번 실행 범위(2차):** D는 이미 병합·커밋됐다. 지금은 `wp/25f-link-suggest` 병합 중이다. 1절의 F 관련 충돌 해결, 2절 중 남은 것, 3절 전체 회귀, 4절 0.4.2 배포까지 한다. access011의 설정 창 `illegal access` 1건은 기존 증상(4D)이니 재시도 결과만 기록.

# WP-25 통합: D·F 갈래 병합 충돌 해결, 전체 회귀, 0.4.2 ZIP

메인 폴더, 브랜치 `wp/25-editing-fixes`. 이미 단축키(B), 이미지(E), 전체 접기·아이콘(C)이 합쳐져 있다. 조정자가 `git merge --no-commit wp/25d-find-replace wp/25f-link-suggest`(또는 순차)를 실행해 둔 상태다. .git 쓰기는 샌드박스에서 막히니 git add/commit 하지 말고 파일만 고친다.

## 1. 충돌 해결 — 모든 갈래 기능을 살린다
- D: Ctrl+F 현재·전체 찾기와 바꾸기(`bodyFind.ts`, `findBar.ts`, `findDocuments.ts`, `find.css`, `keys.ts`의 `isFindKey`).
- F: `[[` 링크 추천 부분 일치·최근 순(`links.ts`, `workspace.ts`, `contract.ts`).
- 기존: B `isPaletteKey`·Ctrl+K/Space·탭 0개, C 아이콘·전체 접기, E 이미지 잘라내기·끌기.
- `docs/decisions.md` 번호가 겹치면 기존 O-33(단축키)·O-34(아이콘) 뒤로 새 번호를 붙이고 참조도 고친다. WORKLOG는 최신 위로 모두 보존, CURRENT는 하나로 정리, `docs/plans/WP-25.md`는 7·8절 모두 보존.
- 통합 지점: D의 전체 검색 결과 그룹에 C의 노트 아이콘 표시 연결(C 보고에서 통합 단계로 미룸). Ctrl+F와 Ctrl+K·Ctrl+Space가 편집 중·탭 0개에서 서로 간섭하지 않는지 확인.

## 2. 기존 실패 정리
- CR-029 검사의 `0.4.0` 고정 기대 버전을 manifest 버전을 읽도록 고친다.
- WP-21 서식 띠 검사 `Expected: 12, Received: 0`이 리본 조작 변경(C 또는 D) 때문인지 확인하고, 기능 회귀면 코드를, 시험 가정이 낡았으면 시험을 고친다. 근거를 WORKLOG에.

## 3. 전체 회귀
- 충돌 표시 0개, build, `npm --prefix plugin test` 전체, 실 Obsidian QA: note-tree, access011, editor011, aurora, wp20, wp21, wp24-boards와 WP25-* 전부. GPU 오류 시 시험 프로세스에만 기존 우회 옵션. 간헐 `illegal access`는 재시도 결과와 함께 기록.

## 4. 0.4.2 배포
- 0.4.1과 같은 곳의 버전을 0.4.2로, `node tools/build-release.mjs`, verify-release, 0.4.1 → 0.4.2 → 0.4.1 업데이트·복귀 파일 검사.
- RELEASE-NOTES 0.4.2(단축키 Ctrl+K·Ctrl+Space 편집 중·탭 0개, 표 열 선택 Ctrl+Alt+Space, 전체 접기·펼치기, 노트 아이콘 48개·12색, Ctrl+F 찾기·바꾸기, 이미지 잘라내기·복사·붙여넣기·끌어 옮기기, `[[` 추천 부분 일치·최근 순), CURRENT, WORKLOG, README 설치 경로.

마지막 응답: 충돌 해결 요약, 시험 결과 표, ZIP 경로·sha256, 미실행, 위험.
