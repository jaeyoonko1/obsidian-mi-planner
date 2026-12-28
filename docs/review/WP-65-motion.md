# WP-65 · 애니메이션 성능 검토

2026-12-28 · [결정 O-57](../decisions.md) · [설정과 동작](../ux.md#314-설정-탭)

배포 대상인 `plugin/styles`, `plugin/src`와 `theme/MI Aurora/theme.css`에서 CSS 전환과 키프레임, Web Animations API, 스크롤, 배경 흐림, 반복 효과를 확인했다. 아래에서 `styles/`와 `src/`는 `plugin/` 기준이다. 합성 가능한 속성으로 제한했다. GPU 사용 여부와 실제 프레임 시간은 그래픽 드라이버와 Chromium의 합성 판단에 달려 있다.

| 파일 | 대상 | 속성 | 변경 전 | 변경 후 | 이유 |
|---|---|---|---|---|---|
| `styles/aurora.css` | 선택 단추, 리본 밑줄, 접기 | translate, scale, opacity, max-height, padding-block | 선택 효과와 접기 크기 전환 | 선택 즉시 표시, 접기는 공통 리본 규칙 사용 | 입력 지연과 반복 배치 제거 |
| `styles/aurora.css`, `styles/views.css` | 팝오버, 알림, 펼침 화살표 | transform, opacity | 기본 알림에 속성 미지정 전환 포함 | 이동·회전과 투명도만 유지 | 색과 그림자의 암묵적 전환 방지 |
| `styles/ribbon.css`, `src/editor/ribbon.ts` | 리본 접기, 설정 손잡이, 서식 줄 | max-height, padding, opacity, transform, backdrop-filter | 접는 중 매 프레임 높이 조정, 입력 위 흐림, 표시 직후 폭 읽기 | 크기는 즉시 확정, 투명도와 손잡이·서식 줄 이동만 유지, 불투명 배경 | 입력 중 재배치와 재합성 감소 |
| `styles/journal-bar.css`, `styles/editor-extra.css`, `styles/kanban.css`, `styles/interaction.css` | 도구, 시간, 손잡이, 행 단추 | background, opacity | 호버·포커스 때 지연 | 즉시 표시 | 포인터와 키보드 응답 일치 |
| `styles/journal.css`, `src/views/journalDays.ts`, `src/views/journalMotion.ts` | 주간 열 | flex-grow, background-color → transform | 460ms 동안 폭 변경 | 선택 폭과 배경 즉시 반영, 전후 위치를 모아 읽고 이웃 열만 가로 이동 | 글자를 늘리지 않고 줄바꿈은 한 번만 계산 |
| `src/views/journal.ts`, `src/views/journalDays.ts`, `src/views/journalMotion.ts` | 보기·날짜 표시, 일·주·월 화면과 제목 | transform, opacity | 표시 막대도 이동, 복제 후 스크롤 읽기 | 막대 즉시 표시, 화면 이동·확대 유지, 스크롤 먼저 읽기 | 표시 지연 방지, 끈 상태에서 복제 생략 |
| `src/views/month.ts`, `src/views/monthPanel.ts` | 달력 축, 날짜 편집창 | transform, opacity | 날짜마다 이동, 창 복제 후 위치 읽기 | 30칸 초과 시 즉시 배치, 창의 스크롤은 복제 전에 읽기 | 한꺼번에 움직이는 층과 동기 배치 감소 |
| `src/views/todayTasks.ts` | 할 일 이동과 완료 | transform, opacity, stroke-dasharray, stroke-dashoffset | 모든 행 측정, 체크 선 그리기 | 전후 각각 30행 이하에서만 위치 이동과 원 크기 효과, 체크 즉시 표시 | 긴 목록 측정과 선 다시 그리기 감소 |
| `src/views/palette.ts`, `styles/find.css` | 팔레트 결과, 찾기 | height, backdrop-filter | 입력마다 전후 높이 측정과 높이 전환, 흐린 배경 | 목록 즉시 배치, 입력창 불투명 | 타이핑 중 강제 배치와 흐림 제거 |
| `src/editor/findBar.ts`, `src/ui/flash.ts` | 찾기 옵션과 일치 글자 | transform, opacity | 옵션 이동, 일치 글자 확대·페이드 | 옵션만 이동, 일치 글자는 즉시 표시·해제 | 강조는 입력 응답 |
| `src/ui/spring.ts`, `src/ui/motion.ts`, `src/ui/pageMotion.ts` | 공통 재생, 창과 화면 교체 | transform, opacity | 시스템 동작 줄이기만 반영 | 끄면 진행 중인 MI 효과 종료, 새 효과는 빈 0ms 재생, 화면 복제 생략 | 종료·취소 순서와 포커스 보존 |
| `styles/interaction.css`, `styles/today.css` | 대화상자 배경, 상세 배경, 최상위 레이어 | opacity, display, overlay | 배경 페이드와 레이어 제거 유예, 여러 동작 줄이기 규칙 | 공통 중지 규칙, 켰을 때만 기본 닫기 유예 유지 | `allow-discrete` 두 속성은 값 보간 없이 표시 해제 시점만 정함 |
| `styles/recent-shelf.css`, `src/ui/recentShelf.ts` | 최근 노트와 카드 | transform, opacity, background-color, backdrop-filter | 카드 색도 전환 | 최대 15장의 위치·음영만 전환, 드래그 즉시 반영, 끄면 불투명 | 호버와 끌기 지연 방지 |
| `styles/eval.css` | 평가 선택, 상세, 펼침, 팝업 | transform, opacity | 선택 점 확대와 연결되지 않은 팝업 키프레임 | 선택 즉시 표시, 상세 이동과 펼침 회전 유지, 미사용 효과 삭제 | 선택 지연과 불명확한 효과 참조 제거 |
| `styles/structure-extra.css`, `styles/update.css` | 구조 스크롤, 업데이트 표시 | will-change, opacity | 스크롤 상시 힌트, 알림 페이드 | 힌트 제거, 알림 페이드 유지 | 불필요한 상시 자원 예약 방지 |
| `styles/office.css`, `src/office/render/DeckViewer.ts` | 분할선, 리본, 슬라이드, 썸네일, 도구 | background, color, translate, outline, transform, opacity | 색·외곽선과 슬라이드 이동 | 색 즉시 반영, 슬라이드는 투명도만, 새 썸네일과 도구는 크기·위치·투명도 | 확대 배율 보존, 다시 그리기 감소 |
| `styles/office.css`, `src/office/edit/CaretPainter.ts` | 글자 커서 | opacity | 무한 반복, 폭 읽기로 재시작 | 숨긴 문서에서 일시 정지, 입력 때 재생 시각 초기화 | 유일한 무한 반복과 강제 배치 관리 |
| `src/office/render/Presenter.ts`, `src/office/render/slideshow.ts` | 발표 전환 | transform, opacity, clip-path | 문서에 지정한 전환 재생 | 끄면 즉시 전환, 켜면 원본 효과 유지 | 밀기와 달리 닦기·나누기·원형 공개는 원본 위치를 고정하고 일부만 보여야 함 |
| `theme/MI Aurora/theme.css` | 탭, 리본, 탐색, 메뉴, 도킹 영역 | background-color, color, box-shadow, transform, opacity, backdrop-filter | 색과 그림자도 전환 | 색·그림자 즉시 반영, 켠 상태에서 회전과 열기 유지, 끄면 흐림 없이 불투명 | MI 테마가 추가한 효과만 제어 |

## 검증 범위

`plugin/test/motion-setting.test.ts`에서 스타일의 전환 속성, 키프레임과 참조 이름을 정적으로 검사한다. 허용 목록은 `transform`과 `opacity`, 네이티브 최상위 레이어의 이산 전환 두 개다. 별도 브라우저 검사에서는 저장값, 첫 설치, 기존 사용자 질문, 실행 중 중지, 시스템 설정, 대화상자 포커스, 복제 화면 제거와 주간 열 이동을 확인한다.

실제 Obsidian에서는 `qa/motion-setting.spec.ts`로 설정 변경, 일·주·월, Ctrl+K, 찾기, 최근 노트, 재활성화와 재실행을 확인한다. 이 작업에서는 목록만 확인한다. 실제 GPU 합성 계층, 팝아웃과 다크·라이트 화면은 감독자 검증 대상이다.
