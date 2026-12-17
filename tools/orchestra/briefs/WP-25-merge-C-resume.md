> **이어서 하기:** 이전 실행이 컴퓨터 연결 끊김으로 중간에 중단됐다. 작업 트리에 이미 일부 변경이 있으니 `git status`·`git diff`로 지금까지 한 일을 먼저 확인하고, 지우지 말고 이어서 끝까지 한다. 이미 통과한 시험은 마지막에 한 번만 다시 확인한다.

# WP-25 병합: wp/25c-collapse-icons → wp/25-editing-fixes 충돌 해결

메인 폴더에서 `git merge --no-commit wp/25c-collapse-icons`가 진행 중이고 충돌 파일이 있다: `docs/CURRENT.md`, `docs/WORKLOG.md`, `docs/decisions.md`, `docs/ux.md`, `plugin/src/views/palette.ts`. `git diff`로 충돌 표시를 확인한다(.git 쓰기는 샌드박스에서 막히니 git add/commit은 하지 않는다. 파일만 고친다).

원칙: **양쪽 변경을 모두 살린다.**
- HEAD 쪽: 0.4.1(깜빡임·이미지 삭제), 단축키(Ctrl+K·Ctrl+Space 찾기, 탭 0개, 표 Ctrl+Alt+Space), 이미지 잘라내기·복사·붙여넣기·끌어 옮기기.
- C 쪽: 노트 트리 전체 접기·펼치기, 노트별 아이콘 모양·색.
- `docs/decisions.md`: 두 갈래가 각각 O-33을 만들었다. 단축키 결정을 O-33으로 두고 아이콘 결정을 O-34로 바꾼다. 다른 문서·코드 주석에서 아이콘 결정을 가리키는 O-33 참조도 O-34로 고친다(`grep -rn "O-33"`로 확인).
- WORKLOG는 항목을 시간 순서(최신 위)로 모두 보존. CURRENT는 두 내용을 합쳐 한 상태로 정리.
- `palette.ts`: 단축키 쪽의 팔레트 열기·포커스 복원과 C 쪽의 노트 아이콘 표시를 모두 유지.

검증: 충돌 표시 0개(`grep -rn "^<<<<<<<\|^>>>>>>>" docs plugin/src`), `npm --prefix plugin run build`, `npm --prefix plugin test`, 실 Obsidian QA `note-tree.spec.ts`, `access011.spec.ts`, `editor011.spec.ts`(GPU 오류 시 시험 프로세스에만 기존 우회 옵션). 실패하면 원인을 고치고, 못 고치면 보고.

마지막 응답: 해결 방식, 시험 결과, 미실행.
