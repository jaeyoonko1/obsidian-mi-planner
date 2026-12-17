# WP-25 구현 C: 4절(전체 접기·펼치기)과 5절(노트별 아이콘 모양·색)

`AGENTS.md`, `docs/CURRENT.md`, `docs/plans/WP-25.md`의 4·5절을 읽는다. 브랜치 `wp/25c-collapse-icons`.

superpowers `executing-plans`와 `test-driven-development`: 실패 시험 먼저 → 구현 → 통과. 6절(찾기·바꾸기)은 건드리지 않는다.

## 병렬 작업 안내 (중요)
- 이 작업은 별도 git worktree에서 한다. 작업 위치: `.worktrees/c`(브랜치 `wp/25c-collapse-icons`, 기준 v0.4.1). 이 폴더 밖의 파일은 고치지 않는다.
- 동시에 다른 워커 2개가 각각 단축키(3·3B절), Ctrl+F 찾기·바꾸기(6절)를 다른 worktree에서 구현 중이다. 자기 절만 고치고, 공통 파일(`host.ts`, `keys.ts`, 스타일)은 꼭 필요한 최소 변경만 해서 나중 병합 충돌을 줄인다.
- `plugin/node_modules`는 메인 폴더와 공유하는 연결이다. `npm install` 하지 않는다.
- 실제 Obsidian QA는 다른 워커와 동시에 돌 수 있다. 격리 프로필·임시 포트를 쓰는 기존 하네스를 그대로 쓰고, GPU 오류가 나면 0.4.1 때처럼 시험 프로세스에만 GPU 우회 옵션을 쓴다(`docs/WORKLOG.md` 최근 항목 참고).
- 버전 올리기·ZIP 배포는 하지 않는다(통합 후 한 번에 한다). git 커밋은 샌드박스에서 막히므로 하지 않는다.

## 오너 요구
- 노트 트리 옆(헤더)에 전체 접기 버튼. 전체 펼치기와 토글, aria-label, 기존 접힘 저장·복원과 같은 방식.
- 노트별 아이콘 **모양과 색을 다양하고 멋지게** 고를 수 있게. 내장 `setIcon`(lucide)만 사용, 런타임 의존성 금지. 카테고리별 40개 이상 아이콘 그리드 + 검색, `--mi-*` 토큰 기반 12색 이상(다크·라이트 대비), 미리보기, 기본값 복귀. 트리·탭·제목·팔레트·상세 등 아이콘이 보이는 곳 모두 반영. 저장 방식과 충돌 처리는 계획서 5절대로, 결정은 `docs/decisions.md`에 추가.
- UI는 design-premium 수준으로 다듬는다. 1440×900 다크·라이트 스크린샷을 `qa/screens/WP-25/`에.

## 검증
- build, `npm --prefix plugin test`, 계획서의 해당 QA와 관련 기존 회귀. 못 하면 미실행과 오류 원문.
- `docs/WORKLOG.md` 맨 위에 항목 추가.

마지막 응답: 바뀐 파일, 시험 결과, 미실행, 위험.
