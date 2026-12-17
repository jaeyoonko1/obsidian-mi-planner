# HTML 페이지 · MI_Planner f04aa8c

|기능|원본 위치|플러그인 구현 위치|시험|상태|
|---|---|---|---|---|
|빈 본문 안내와 다시 확인|web/js/htmlpage.js 58–68|htmlPage.ts paint|qa/wp22.spec.ts 빈 본문·재확인|구현+시험|
|외부 주소 개수·목록 경고|web/js/htmlpage.js 22–30,69–73|htmlPage.ts offlineSource·paint|qa/wp22.spec.ts 경고 2건|구현+시험|
|스크립트·인라인 스타일·data/blob 허용과 외부 차단|web/js/htmlpage.js 5–8,75–80|htmlPage.ts documentFrame|qa/wp22.spec.ts 인라인·opaque origin·외부 이동 CSP|구현+시험|
|격리 상태와 새로고침|web/js/htmlpage.js 81–90|htmlPage.ts refresh|qa/wp22.spec.ts 점수 복원|구현+시험|
|화면에 맞춤·길게 선택 보존|web/js/htmlpage.js 10–11,33–50|htmlPage.ts applyHeight|qa/wp22.spec.ts 크기 전환·재로딩|구현+시험|
|state-get/set·id 응답과 오류|web/js/htmlpage.js 93–102|htmlPage.ts message|qa/wp22.spec.ts 정상 응답·배열 거절|구현+시험|
|발신 확인과 화면 해제 정리|web/js/htmlpage.js 93–111|htmlPage.ts dispose|qa/wp22.spec.ts 프레임 교체·이탈·복귀|구현+시험|
|노트 트리 생성·보기·원본·실행 취소|지시서 WP-22|actions.ts·navigator.ts·note.ts|qa/wp22.spec.ts 생성·저장·취소·재실행·충돌|구현+시험|
|HTML 및 표 선택 이관|지시서 WP-22|tools/migrate/mi_planner_to_obsidian.py|qa/wp22.spec.ts 실제 표 셀과 HTML 본문|구현+시험|

위치는 plugin/src/views 및 plugin/src 기준이다. CSP 시험은 정적 원격 이미지와 동적 이동을 대조한다. data/blob 경로는 정책에서 허용하며 모든 리소스 조합을 개별 자동화한 것은 아니다.
