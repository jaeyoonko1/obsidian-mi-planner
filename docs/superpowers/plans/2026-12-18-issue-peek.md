# WP-42 이슈 상세를 탭 안 플로팅으로 (0.6.5)

사용자 요청(2026-12-18): 이슈를 열 때 오른쪽 사이드바가 튀어나오는 게 싫다. Ctrl+K 팔레트처럼 가운데 떠야 하고, 탭을 나눴으면 그 탭 안에서만 떠야 한다(Apple식).
시안: `docs/superpowers/mockups/issue-peek.html` / `.png`.

## 동작
1. 이슈·Step 상세를 여는 모든 경로(`ctx.open('inspector', id)`: today.ts `inspect`, kanban.ts `detail`, links.ts, LineEditor.ts 이슈 칩, today.ts Step 버튼, issues.ts)는 오른쪽 사이드바를 열지 않고 **플로팅 상세**를 연다.
2. 플로팅 상세는 연 순간의 활성 탭(main 영역 leaf)의 `.workspace-leaf-content` 안에 `position:absolute`로 붙는다. 활성 leaf가 사이드바면 `workspace.getMostRecentLeaf(workspace.rootSplit)`를 쓴다. 분할된 다른 탭은 가리지도 막지도 않는다.
3. 겉모양: 탭 내부 스크림(옅게, 다크는 조금 진하게) + 가운데 패널. 폭 `min(640px, 탭폭-48px)`, 위쪽 여백 탭 높이의 8%, 최대 높이 탭 높이-16%, 안쪽 스크롤. radius 10, 얇은 테두리, 부드러운 그림자, 열기/닫기는 기존 `openWithMotion`/`closeWithMotion`(140ms, reduced-motion 존중). 색은 `--mi-*`/Obsidian 변수만.
4. 내용: 기존 inspector 렌더(`renderInspector`)를 그대로 쓴다. `host.ts`의 `Mount('inspector', host, panelEl)`를 하나 더 붙여 `refresh('inspector')`가 함께 다시 그린다. 편집·뒤로·링크 기능 손실 없음.
5. 닫기: Esc(인라인 편집·팝오버·IME 조합 중엔 그쪽이 먼저), 스크림 클릭, 닫기 버튼(aria-label "닫기"), 탭 닫힘/다른 문서로 바뀜. 닫으면 연 요소로 포커스 복귀. 한 번에 하나만: 다른 이슈를 열면 같은 패널 내용이 바뀌고, 다른 탭에서 열면 옛 패널은 닫고 새 탭에 연다.
6. `select()`의 자동 `ensureSideLeaf(... reveal)`와 시작 시 inspector 사이드바 생성/reveal은 없앤다. 사용자가 이미 띄워 둔 "MI 상세" 사이드 뷰는 지금처럼 선택을 따라 갱신된다(기능 숨김 없음). 노트 선택 흐름은 그대로.

## 테스트
- 단위: 대상 leaf 고르는 순수 함수가 있으면 node:test.
- 실제 Obsidian `qa/issue-peek.spec.ts`: (a) 이슈 목록에서 이슈 열기 → `.mi-peek`가 활성 leaf 안에 있고 오른쪽 사이드바 inspector가 reveal되지 않음, (b) 세로 분할 2탭에서 왼쪽 탭에서 열면 패널 rect가 왼쪽 leaf rect 안, 오른쪽 탭 클릭 가능, (c) Esc·바깥 클릭으로 닫힘, (d) 칸반 카드 상세도 동일, (e) 1440×900 라이트/다크 스크린샷 `qa/screens/WP-42/`.
- 기존 inspector 관련 qa 스펙이 사이드바를 전제하면 새 동작에 맞게 고친다.
- `npm test`, `npm run build`, 0.6.5 버전 올림(memory: manifest/package/package-lock, qa/update.spec.ts current+next, tools/orchestra/{pilot,update}-check.mjs, tools/release/package.mjs, docs/RELEASE-NOTES.md).
- 결정 O-42 기록: 이슈 상세 기본 표시는 탭 내 플로팅.
