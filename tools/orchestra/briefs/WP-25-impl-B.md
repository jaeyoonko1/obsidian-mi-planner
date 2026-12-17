# WP-25 구현 B: 3절(편집 중 Ctrl+K·Ctrl+Space)과 3B(탭 0개 Ctrl+K)

`AGENTS.md`, `docs/CURRENT.md`, `docs/plans/WP-25.md`의 3절·3B절·"기존 UX 변경과 오너 승인" 절, `tools/orchestra/briefs/WP-25-approvals.md`를 읽는다. 브랜치 `wp/25-editing-fixes`(0.4.1 커밋 이후).

superpowers `executing-plans`와 `test-driven-development`를 따른다: 실패 시험 먼저 → 실패 확인 → 구현 → 통과.

## 오너 승인 (확정)
- 본문 Ctrl+Space 서식 지우기를 찾기(Ctrl+K와 같은 팔레트)로 재배정. 서식 지우기는 Ctrl+\, Ctrl+Shift+N, 리본, 우클릭으로 유지.
- 표 열 선택 Ctrl+Space → Ctrl+Alt+Space. Ctrl+Shift+Space 기존 동작 유지. 도움말·문서 갱신.
- `docs/decisions.md`에 이 결정을 추가한다.

## 범위
- 3절, 3B절만. 4절 이후(전체 접기, 아이콘, 찾기·바꾸기)는 건드리지 않는다. 단 6절(Ctrl+F)이 같은 키 처리 경로를 쓰므로 `isPaletteKey` 같은 공통 판정은 확장 가능하게 둔다.
- IME 조합 중에는 처리하지 않는다.

## 검증
- build, `npm --prefix plugin test`, 계획서의 WP25-3·WP25-3B QA, 관련 기존 회귀(access011, excel 관련 spec). 실행 못 하면 미실행과 오류 원문.
- 커밋 하나: `[WP-25] 편집 중·탭 0개 Ctrl+K와 Ctrl+Space 찾기`. `tools/orchestra/out/WP-00-run.txt`는 커밋하지 않는다. WORKLOG 맨 위 항목 추가. 버전은 올리지 않는다.

마지막 응답: 바뀐 파일, 시험 결과, 미실행, 위험.
