> **이어서 하기:** 이전 실행이 컴퓨터 연결 끊김으로 중간에 중단됐다. 작업 트리에 이미 일부 변경이 있으니 `git status`·`git diff`로 지금까지 한 일을 먼저 확인하고, 지우지 말고 이어서 끝까지 한다. 이미 통과한 시험은 마지막에 한 번만 다시 확인한다.

# WP-25 구현 D: 6절(Ctrl+F 찾기와 바꾸기)

`AGENTS.md`, `docs/CURRENT.md`, `docs/plans/WP-25.md`의 6절을 읽는다. 브랜치 `wp/25d-find-replace`.

superpowers `executing-plans`와 `test-driven-development`: 실패 시험 먼저 → 구현 → 통과.

## 병렬 작업 안내 (중요)
- 이 작업은 별도 git worktree에서 한다. 작업 위치: `.worktrees/d`(브랜치 `wp/25d-find-replace`, 기준 v0.4.1). 이 폴더 밖의 파일은 고치지 않는다.
- 동시에 다른 워커 2개가 각각 단축키(3·3B절), 전체 접기·노트 아이콘(4·5절)를 다른 worktree에서 구현 중이다. 자기 절만 고치고, 공통 파일(`host.ts`, `keys.ts`, 스타일)은 꼭 필요한 최소 변경만 해서 나중 병합 충돌을 줄인다.
- `plugin/node_modules`는 메인 폴더와 공유하는 연결이다. `npm install` 하지 않는다.
- 실제 Obsidian QA는 다른 워커와 동시에 돌 수 있다. 격리 프로필·임시 포트를 쓰는 기존 하네스를 그대로 쓰고, GPU 오류가 나면 0.4.1 때처럼 시험 프로세스에만 GPU 우회 옵션을 쓴다(`docs/WORKLOG.md` 최근 항목 참고).
- 버전 올리기·ZIP 배포는 하지 않는다(통합 후 한 번에 한다). git 커밋은 샌드박스에서 막히므로 하지 않는다.

## 오너 요구
- Ctrl+F: 현재 노트 안 찾기(편집 중 포함), 전체 노트 찾기 전환, 바꾸기(하나·모두)와 대소문자 구분 옵션. 세부는 계획서 6절. 단축키 워커가 `plugin/src/editor/keys.ts`에 `isPaletteKey`를 추가하는 중이다. 너는 같은 파일에 `isFindKey` 같은 별도 판정만 추가하고 기존 판정 함수를 바꾸지 않는다. Ctrl+F가 편집 중·탭 0개에서도 동작하게 한다.
- 전체 바꾸기는 영향 노트·건수 확인 후 실행, store 경유, 보관·실행 취소 규칙 준수. IME 조합 중 단축키 무시, 한글 검색어 검증.
- UI는 design-premium 수준, 1440×900 다크·라이트 스크린샷.

## 검증
- build, `npm --prefix plugin test`, 계획서의 해당 QA와 관련 기존 회귀. 못 하면 미실행과 오류 원문.
- `docs/WORKLOG.md` 맨 위에 항목 추가.

마지막 응답: 바뀐 파일, 시험 결과, 미실행, 위험.
