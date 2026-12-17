# WP-25 0.4.1 로컬 배포 (깜빡임·이미지 삭제만)

`AGENTS.md`, `docs/CURRENT.md`, `docs/review/0.4.0.md`(직전 배포 절차)를 읽는다. 브랜치 `wp/25-editing-fixes`. 작업 트리에 WP-25 1·2절 구현이 커밋되지 않은 상태로 있다(이미 검증됨: 단위 157/157, WP25-1, WP25-2, note-tree 18, editor011 7).

할 일:
1. 버전을 0.4.1로 올린다: `plugin/manifest.json`, `plugin/package.json`(및 lock), versions 파일 등 0.4.0 배포 때 바꾼 곳과 같은 곳.
2. `npm --prefix plugin run build`, `npm --prefix plugin test` 통과 확인.
3. 0.4.0 때와 같은 방식으로 `node tools/build-release.mjs`로 `release/MI-Planner-0.4.1.zip`과 `.sha256`을 만들고 `node tools/verify-release.mjs`(사용법은 파일 확인)로 검증한다. 가능하면 0.4.0 → 0.4.1 업데이트 후 0.4.0 복귀를 0.4.0 배포 때 쓴 도구로 확인한다. 못 하면 미실행으로 적는다.
4. `docs/RELEASE-NOTES.md`에 0.4.1 항목(좌측 탐색기가 자동 저장 때마다 다시 그려져 깜빡이던 문제 수정, 노트·일지 이미지 임베드 삭제와 실행 취소), `docs/CURRENT.md` 상단 갱신(0.4.1 배포, 다음은 WP-25 3절 이후), `docs/WORKLOG.md` 맨 위 항목.
5. 커밋 하나: `[WP-25] 0.4.1 좌측 탐색기 깜빡임 제거와 이미지 삭제`. 포함: plugin, qa, docs(`docs/plans/WP-25.md` 포함), `qa/screens/WP-25/`, `tools/orchestra/briefs/WP-25-*.md`. **`tools/orchestra/out/WP-00-run.txt`는 커밋하지 않는다.** 태그 `v0.4.1`. push 금지.

`docs/plans/WP-25.md` 내용은 수정하지 않는다(1·2절 체크 표시는 해도 된다).

마지막 응답: ZIP 경로, sha256, 검증 결과, 미실행.
