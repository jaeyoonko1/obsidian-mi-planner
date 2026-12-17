# MI-Planner 0.5.5에서 공개 배포까지 남은 일

2026-12-17 · 기준 `ba175d0` · [WP-38 구현 계획](2026-12-17-jira-issues-kanban.md)

**우선 판단** — 개인이 로컬 볼트에서 쓰는 데스크톱 제품을 기준으로 잡았다. 공개판에서 먼저 증명할 것은 같은 이슈를 어느 화면에서 고쳐도 원본과 일지가 일치하며, 실패 시 복구할 수 있고, 설치·업데이트의 동작을 사용자가 이해할 수 있다는 점이다. Jira와 같은 서버 운영 기능은 이 범위에 넣지 않았다.

- **P0**는 이 기능을 내세운 공개판의 필수 조건이다. ‘등록 전용’은 Obsidian 커뮤니티 카탈로그에 제출할 때만 적용한다. **P1**은 반복 업무에 미치는 효과가 큰 후속 작업, **P2**는 확장과 별도 제품 결정이다.
- **포함**은 WP-38에 구현·검증 절차가 있음, **일부**는 표에 적은 부분만 처리함, **별도**는 후속 범위다. 모두 계획 표시이며 현재 통과 판정이 아니다.
- 규모는 남은 작업의 상대 추정치다. **S**는 한 경로의 수정·확인, **M**은 여러 화면이나 저장·회귀가 얽힌 작업, **L**은 새 모델·대량 처리·플랫폼 검증이 필요한 작업이다. 중복 범위가 있어 단순 합산하지 않는다.
- 근거는 현재 체크아웃의 코드·문서·기존 QA다. 외부 Jira 제품판이나 최신 커뮤니티 정책은 조회하지 않았다. ‘미확인’은 해당 범위의 근거가 없다는 뜻이다.

## P0 · 공개판에서 먼저 닫을 항목

| 항목과 남은 일 | 0.5.5 상태와 파일 근거 | 규모 | WP-38 |
|---|---|:---:|---|
| 이슈 검색을 한 곳에서 제공하고 조건·정렬·저장 필터를 칸반과 공유한다. | 부분. `plugin/src/views/tasks.ts`는 issue 수준과 6개 탭, `plugin/src/views/palette.ts`는 그룹별 낱말 검색이다. | L | 포함 T2·T4·T5 |
| 담당자·라벨 및 생성/수정 기간을 조회·편집 경로와 맞춘다. | 부분. `plugin/src/core/model.ts`에는 요청자·표시·시각이 있다. `plugin/src/data/workspace.ts`의 Issue 투영에 시각과 전용 담당자·라벨이 빠진다. | M | 포함 T1·T6 |
| 상태별 칸반·WIP·레인·빠른 필터·순서와 키보드 이동을 제공한다. | 부분. `plugin/src/views/structure.ts`의 분류 이동과 `plugin/src/core/structure/boards.ts`의 멤버·배치는 있다. 칸반 순서는 없다. | L | 포함 T7·T8 |
| 검색·칸반·구조를 동급으로 열고 이전 구조의 선택과 배치를 보존한다. | 부분. `plugin/src/views/navigator.ts`와 `plugin/src/views/structure/render.ts`에서 구조 범위 선택이 반복된다. | M | 포함 T9 |
| 목록·표·열에서 직접 생성하고 다섯 필드를 수정한다. | 부분. `plugin/src/views/today.ts`의 행 제목과 완료, `plugin/src/views/structure.ts`의 제목·상태·중요도, `plugin/src/views/inspector.ts`의 상세 편집이 있다. | L | 포함 T5·T6·T8 |
| 일괄 편집과 카드 이동을 한 번에 취소·재실행하고 저장 경합에서 초안을 보존한다. | 부분. `plugin/src/data/store.ts`에 50개 세션 이력·보관·rollback·복구 기록이 있고 `plugin/src/actions.ts`는 단건 변경에 일지를 맞춘다. | L | 포함 T3·T5·T8 |
| 저장 중 앱 강제 종료·디스크 부족 후 복구 절차와 보관본 복원 결과를 증명한다. | 부분. `plugin/src/data/store.ts`의 recovery.json과 `README.md`의 전체 볼트 백업 안내가 있다. 중단 지점별 복원은 별도 확인이 필요하다. | M | 일부 T3·T10은 쓰기 실패와 버전 복귀 |
| 구버전 볼트·설정·캐시를 손실 없이 올리고 되돌린다. | 부분. `plugin/src/settings.ts`의 me/name·setupComplete 호환, `plugin/src/views/structureBoards.ts`의 옛 보기 변환, `plugin/test/wp26-cache.test.ts`가 있다. | M | 일부 T1·T3·T7·T10은 신규 형식과 0.5.5 왕복 |
| 한글 조합·키보드 전용·초점·스크린 리더·고대비·모션 감소를 점검한다. | 부분. `qa/access011.spec.ts`, `qa/motion.spec.ts`, `docs/CURRENT.md`에 단축키 시험과 물리 한글 IME 미실행 기록이 있다. | M | 일부 T6·T8~10, 실제 보조기기 점검 별도 |
| 빈 볼트·결과 없음·권한/읽기 오류에서 첫 입력과 재시도 경로를 제공한다. | 부분. `plugin/src/setup/wizard.ts`의 합성 샘플, `plugin/src/views/tasks.ts`의 빈 목록, `plugin/src/views/palette.ts`의 색인 재시도가 있다. | S | 포함 T4~T6·T8·T10 |
| 이슈 1만 건에서 검색·정렬·보드·스크롤·일괄 저장 지연과 메모리를 측정하고 병목을 해결한다. | 부분. `qa/perf011.spec.ts`, `qa/perf-restart.spec.ts`, `docs/CURRENT.md`의 6천 문서 시작 수치는 1만 이슈 실앱 결과와 구분해야 한다. | L | 일부 T10은 1만 건 동선 계측·가상화, 대량 쓰기·메모리 개선 별도 |
| 릴리스 후보에서 기존 편집·시각·성능 미결을 재현하고 영향별로 판정한다. | 미결. `docs/CURRENT.md`에 HTML 중첩 iframe 시간 초과 6건, 설정 종료 시 간헐적 renderer 오류, Graphite 표시 시점과 CR-025/026 대기가 남아 있다. | L | 일부 T10 회귀, 기존 원인 해결 별도 |
| 쿼리·이름·가져온 마크업의 스크립트 실행, 경로 이탈, 민감한 오류 로그를 방지한다. | 부분. `plugin/src/core/markdown/sanitize.ts`, `plugin/src/data/conflict.ts`의 경로 검사, `plugin/src/views/palette.ts`의 esc가 있다. | M | 일부 T2~T5·T7, 기존 HTML·ZIP 전반 감사 별도 |
| 오프라인 정책과 네트워크 예외를 배포 경로별로 명확히 하고 통신 여부를 검증한다. | 부분. `docs/decisions.md` O-37, `plugin/src/setup/update.ts`, `plugin/src/settings.ts`, `README.md`에 Git 설치의 기본 자동 확인·끄기와 ZIP 예외가 있다. | M | 별도. WP-38은 통신 추가 없음 |
| 최저 앱 버전·현재 대상 버전에서 설치·활성화·재시작·비활성화·복귀를 확인한다. | 부분. `plugin/manifest.json`의 minAppVersion은 1.7.2, isDesktopOnly는 true다. `docs/CURRENT.md`의 1.13.7 검증만으로 최저 버전 지원을 입증할 수 없다. | M | 별도 |
| 공개 산출물의 버전·체크섬·README·라이선스와 깨끗한 볼트 설치를 같은 후보에서 확인한다. | 부분. `plugin/package.json`·`plugin/manifest.json`은 0.5.5다. `tools/verify-release.mjs`, `docs/RELEASE-PROCESS.md`, `LICENSE`가 있다. 원격 게시 상태는 미확인이다. | M | 일부 T10은 한영 사용 설명, 패키징·게시는 별도 |
| **등록 전용** 카탈로그 제출 구조와 공개 저장소·릴리스 파일을 제출 시점 기준으로 대조한다. | 부분. `plugin/manifest.json`에 id/name/version/minAppVersion/description/author/isDesktopOnly가 있다. `plugin/esbuild.config.mjs`는 dist에 main.js·styles.css·manifest.json을 낸다. 이 작업 트리 루트에 manifest.json·versions.json은 없다. | M | 별도 |

**배포 경로를 구분할 것.** 현재 ZIP·Git 설치 안내는 [한국어](../../../README.md)와 [영어](../../../README.en.md)에 있다. 등록을 추진할 때는 제출할 저장소·브랜치의 manifest 위치와 필드, 태그와 버전, 호환표 필요 여부, 개별 에셋, README·라이선스, 외부 프로세스 실행과 업데이트 정책을 확인한다. 특히 Git 설치의 시스템 Git 호출과 사용자가 여는 릴리스 링크를 구분한다. 전체 제품에 ‘통신이 전혀 없음’이라고 쓰지 않는다.

## P1 · 매일 쓰면서 가장 먼저 드러날 차이

| 항목과 남은 일 | 0.5.5 상태와 파일 근거 | 규모 | WP-38 |
|---|---|:---:|---|
| 댓글·활동 내역에서 시간순 메모와 필드 변경 전후를 찾는다. | 부분. `plugin/src/views/inspector.ts`에 메모·일지 언급·연결 노트가 있다. Store의 보관본은 사용자용 대화·활동 기록으로 표시되지 않는다. | L | 별도 |
| 이슈별 일반 파일 첨부·미리보기·누락 복구·참조 안전 삭제를 제공한다. | 부분. `plugin/src/editor/images.ts`와 `plugin/src/data/workspace.ts`의 attach는 이미지 및 볼트 첨부 경로를 지원한다. 이슈별 파일 목록은 미확인이다. | M | 별도 |
| 에픽·이슈 유형·하위 작업마다 필요한 필드와 생성 규칙을 정한다. | 부분. `plugin/src/core/structure/definitions.ts`의 epic/type/project/issue와 사용자 수준, `plugin/src/core/structure/tree.ts`의 부모·하위가 있다. 유형별 스키마는 없다. | M | 일부 T6은 하위 생성 |
| 차단·선행·중복·관련 이슈를 양방향으로 표시하고 순환을 경고한다. | 부분. `plugin/src/data/backlinks.ts`의 역링크와 `plugin/src/core/structure/tree.ts`의 계층은 있다. 관계별 의존성 모델은 없다. | M | 별도 |
| 컴포넌트와 영향/수정 버전을 제품·Plan과 구별해 관리한다. | 부분. `plugin/src/contract.ts`에 Plan·Step·packVer, `plugin/src/core/structure/definitions.ts`에 사용자 필드가 있다. 팩 버전은 이슈 릴리스가 아니다. | M | 별도 |
| 납기·담당 변경의 로컬 알림과 다시 알림·중복 방지를 제공한다. | 부분. `plugin/src/views/statusbar.ts`의 지남 건수와 `plugin/src/views/today.ts`의 납기 목록은 화면 안에서만 확인한다. | M | 별도 |
| 이슈 CSV 가져오기·내보내기에 필드 매핑·미리보기·중복·수식 주입 방어를 넣는다. | 부분. `plugin/src/import/xlsx.ts`, `plugin/src/pack/pack.ts`, `qa/migrate.spec.ts`는 Plan·제품 팩·기존 데이터 이관 경로다. 일반 이슈 CSV 왕복은 미확인이다. | M | 별도 |
| 수정일의 의미를 통일하고 본문 변경·계층 이동·외부 편집을 어떻게 반영하는지 명시한다. | 부분. `plugin/src/actions.ts`의 issueFields는 updated를 기록하지만 `plugin/src/views/structure.ts`의 계층 이동은 parent·mi_order만 쓴다. | M | 일부 T1·T3은 기존 시각 노출과 새 편집 |
| 고급 검색에 사용자 정의 필드·본문·상대 기간·자동완성을 추가한다. | 부분. `plugin/src/data/workspace.ts`의 f_*와 `plugin/src/views/palette.ts`의 탐색이 있다. WP-38 text는 색인된 속성 범위다. | L | 일부 T2·T4는 명시한 연산자와 함수 |
| 여러 칸반에서 필터·열·순서·즐겨찾기를 독립 보존한다. | 부분. `plugin/src/views/structureBoards.ts`는 복수 구조별 보기 상태를 지원한다. 칸반 설정은 WP-38에서 볼트당 하나다. | M | 일부 T3·T7·T8 |
| 팀에서 자주 쓰는 필드 조합과 전환 규칙을 템플릿으로 만든다. | 부분. `plugin/src/core/model.ts`의 고정 상태 4개와 `plugin/src/core/structure/definitions.ts`의 사용자 필드가 있다. 전환 조건·필수값 설정은 없다. | L | 별도 |

## P2 · 확장 또는 별도 제품 결정

| 항목과 남은 일 | 0.5.5 상태와 파일 근거 | 규모 | WP-38 |
|---|---|:---:|---|
| 백로그·스프린트·추정치·완료 추이와 누적 흐름을 제공한다. | 부분. `plugin/src/views/week.ts`와 `plugin/src/views/plan.ts`는 날짜·Step 중심이며 스프린트 이력이나 상태별 체류 기간은 없다. | L | 별도 |
| 반복 이슈·상태 기반 자동화와 실행 이력을 제공한다. | 부분. `plugin/src/actions.ts`에 정해진 일지 동기화가 있다. 사용자 규칙 실행기는 미확인이다. | L | 별도 |
| 영어 UI와 날짜·정렬·키보드 지역화를 제공한다. | 부분. `README.en.md`가 있으나 `plugin/src/views/tasks.ts`와 `plugin/src/core/model.ts`의 문구는 한국어이고 `plugin/src/core/dates.ts`는 서울 기준이다. | L | 별도 |
| 모바일 터치·작은 화면·데스크톱 전용 API 대체를 검토한다. | 미지원. `plugin/manifest.json`은 데스크톱 전용이며 `plugin/src/setup/update.ts`는 시스템 Git을 쓴다. | L | 별도 |
| 계정·프로젝트 권한·공유 필터·동시 협업은 로컬판에서 N/A다. 서버 제품을 정할 때 신뢰 경계부터 설계한다. | 해당 없음. `docs/decisions.md` O-05·30과 `plugin/src/views/navigator.ts`의 부서는 로컬 구분이다. 팩 편집 제한이나 표시 이름으로 접근 권한을 보장할 수 없다. | L | 별도 |
| Jira 양방향 동기화·웹훅·메일 알림은 별도 네트워크 결정 뒤 검토한다. | 미지원. `docs/decisions.md` O-37의 예외는 Git 업데이트에 한정된다. `plugin/src/pack/pack.ts`는 파일 교환 경로다. | L | 별도 |

**출시 순서 제안** — 먼저 WP-38에서 원본 보존·저장 충돌·키보드·검색과 칸반 결과 일치를 검증한다. 이어 동일한 공개 후보로 최저 지원 버전, 중단 복구, 한글 실입력, 대량 데이터, 기존 미결 회귀와 설치·개인정보 안내를 확인한다. 카탈로그 제출은 해당 경로를 선택할 때 따로 판정한다.
