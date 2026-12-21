# 전체화면 하단 "최근 노트" 셸프 계획 (WP-47 후보)

시안: `recent-shelf.html`, `recent-shelf-light.png`, `recent-shelf-dark.png` (이 폴더)
기준: origin/main 5cc977f5 (v0.6.8). 구현은 승인 후 Codex(gpt-6.3-astra, 필요 시 6.2-sol).

## 1. 무엇을 만드나
전체화면에서 마우스를 화면 맨 아래로 내리면, 화면 아래쪽에 반투명 셸프가 올라와 최근 연 노트 6~8개를 카드로 보여 준다. 카드를 누르면 그 노트로 간다. 마우스가 셸프를 벗어나면 내려간다.

## 2. 동작 명세
- **언제 켜지나**: 설정 `recentShelf` = `전체화면에서만`(기본) / `항상` / `끔`.
  - 전체화면 판정: Obsidian `body.is-fullscreen` 클래스. 실제 앱에서 클래스 이름을 먼저 확인하고, 없으면 `window.innerHeight >= screen.height - 1` 을 resize 때마다 계산.
- **트리거**: 창 맨 아래 6px 띠(보이지 않는 요소, `pointer-events` 는 띠에만). 커서가 띠에 **200ms 머물면** 연다(상태바·스크롤 중 오작동 방지). 띠 위에 있을 때만 가운데 짧은 손잡이 막대가 흐릿하게 보인다.
  - 왼쪽 버튼을 누른 채(드래그·텍스트 선택 중)이거나, 메뉴·모달·MI 팝업이 열려 있으면 열지 않는다.
- **닫기**: 셸프 밖으로 나간 뒤 300ms, Esc, 바깥 클릭, 카드로 노트 연 직후.
- **명령**: "최근 노트 셸프 열기/닫기" 명령만 등록하고 **기본 단축키는 두지 않는다**(사용자가 단축키 충돌로 기본 단축키를 끔). 필요하면 사용자가 직접 지정.
- **키보드**: 열리면 첫 카드(현재 노트가 아니면 1번, 현재 노트면 2번)에 포커스. ←/→ 이동, Home/End, Enter 열기, Ctrl+Enter 새 탭, Tab 으로 필터 → 카드 순환, Esc 닫고 원래 포커스로 복귀.
- **필터**: 전체 / 노트 / 일지 / 이슈 세그먼트. 마지막 선택은 플러그인 데이터에 기억.

## 3. 데이터
- 순서: 기존 `data/workspace.ts` 의 `opened` 맵(= `getLastOpenFiles()` + `file-open` 이벤트)과 `mtime` 중 큰 값. 이미 `linkInfo(path).recent` 가 이 값을 준다. 새 저장소 만들지 않는다.
  - `Data` 에 `recentFiles(limit, kind?)` 하나만 추가: `indexed` 를 recent 내림차순으로 상위 N. (전체 정렬 대신 상위 N 유지)
  - 현재 열린 노트는 맨 앞에서 빼지 않고 "지금" 표시만 한다.
- 카드 내용: 아이콘·색(노트 아이콘 설정 재사용, `ui/icons.ts`), 제목, 보조줄(제품·종류 또는 이슈 상태), 상대 시각, 본문 미리보기 3줄.
  - 미리보기: 셸프가 열릴 때 보이는 카드 몇 개만 `store.read` → frontmatter·제목·마크업 제거 후 앞 140자. `path+mtime` 키로 메모리 캐시. 읽는 동안은 빈 줄 2개 자리(높이 고정, 깜빡임 없음).
- 빈 상태: "최근에 연 노트가 없어요. Ctrl+K 로 찾아 보세요." 한 줄.

## 4. 디자인 (Premium · 라이트/다크)
- 셸프: 가운데 정렬, 폭 `min(1040px, 100% - 48px)`, 아래 여백 16px, 반경 14px, 반투명 배경 + `backdrop-filter: blur(24px) saturate(1.6)`, 1px 헤어라인, 떠 있는 그림자. 라이트 `rgba(255,255,255,.78)`, 다크 `rgba(40,40,43,.72)`.
- 카드 6열 그리드(창 폭이 좁으면 4열·가로 스크롤), 높이 128px, 반경 10px, 카드 안 카드 없음.
- 글꼴·크기·두께는 `tokens.css` 그대로(Pretendard, 13/12/11.5px, 600/400). 이질감 점검: 세그먼트 높이 22px, 닫기 24px, 다른 MI 팝업과 같은 반경·그림자.
- 호버: Apple 방식 — 조용한 채움(`--hov`)만, 누르면 즉시 선택 채움. 들림·확대·글로우·테두리 변화 없음. 키보드 포커스만 1.5px 강조색 링.
- 모션: 열기 200ms 아래→위 16px + 페이드(`--mi-ease`), 닫기 120ms. `prefers-reduced-motion` 이면 페이드만. 기존 `ui/motion.ts closeWithMotion` 재사용.

## 5. 구현 위치
- 새 파일 `plugin/src/ui/recentShelf.ts` (트리거 띠, 셸프 DOM, 키보드, 열기/닫기), `plugin/styles/recent-shelf.css`.
- `data/workspace.ts` + `contract.ts`: `recentFiles()` 추가.
- `settings.ts` / 설정 탭: `recentShelf` 3택, `recentShelfFilter`.
- `main.ts`: onload 에 마운트, 명령 등록(단축키 없음), onunload 정리.
- 노트 열기는 기존 host 의 노트 열기 경로 재사용(새 탭은 `getLeaf('tab')`).

## 6. 검증
- `qa/recent-shelf.spec.ts` (실제 앱): 전체화면 흉내(`is-fullscreen` 또는 창 최대화+클래스 주입) → 아래 띠 200ms 호버 → 셸프 표시, 카드 순서가 최근 연 순서, Enter 로 열림, Esc 닫힘, 드래그 중 미표시, `끔` 설정 시 미표시.
- 라이트/다크 스크린샷을 시안과 나란히 비교(1280·1440 폭).
- 성능: 열기까지 50ms 이하(미리보기 읽기 제외), 6k 노트 vault 에서 `recentFiles(8)` 5ms 이하.
- 회귀: `qa/hover.spec.ts`, `qa/consistency.spec.ts`, `qa/motion.spec.ts`.

## 7. 범위 밖(이번에 안 함)
고정(핀) 노트, 셸프 안 검색창(Ctrl+K 가 이미 있음), 화면 다른 가장자리 트리거, 드래그로 카드 순서 바꾸기.

## 8. 결정 필요
- D1 기본값을 `전체화면에서만` 으로 둘지(추천), `항상` 으로 둘지.
- D2 카드 수 6개(추천, 한 줄에 미리보기까지 읽힘) vs 8개(미리보기 2줄로 줄임).
