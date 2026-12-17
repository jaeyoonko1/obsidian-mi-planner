# MI-Planner for Obsidian — 에이전트 규칙

이 저장소만 받아도 일을 이어갈 수 있어야 한다. 가장 먼저 `docs/CURRENT.md`를 읽는다.

## 시작할 때 (이 순서로)
1. `docs/CURRENT.md` — 어디까지 했고 다음이 무엇인지.
2. 지시받은 WP의 절(`docs/work-packages.md`)과 그 절이 가리키는 문서 절만 읽는다. 전부 읽지 않는다.
3. UI 작업이면 `design/mi-obsidian-mockup.html`의 해당 화면을 브라우저로 열어 직접 눌러 본다. **시안이 시각 명세다.**
4. `git status`를 본다. 이미 있던 변경은 지우지 않는다.

## 문서 우선순위
`docs/decisions.md` > `design/mi-obsidian-mockup.html`(보이는 것) > `docs/ux.md`(동작) > `docs/architecture.md`(구현·파일 형식) > `docs/spec.md`(범위·인수). 서로 어긋나면 작업을 멈추고 `docs/CURRENT.md`에 적은 뒤 묻는다.

## 보안
- 실제 회사 데이터·제품명·설비명·사번·주소·비밀번호·토큰을 코드, 테스트, 문서, 커밋, 스크린샷에 넣지 않는다. 합성 데이터(`tools/gen-sample.mjs`)만 쓴다.
- 외부(웹, CDN, 웹폰트, 텔레메트리)로 아무것도 보내지 않는다. M1에는 네트워크 코드가 없어야 한다.
- 새 패키지는 승인 없이 설치하지 않는다. 런타임 의존성은 0이다(O-16). 개발 의존성은 `typescript`, `esbuild`, `obsidian`(타입), `@playwright/test`만 쓴다.
- 문서와 코드에 절대경로를 쓰지 않는다(참고 저장소 경로 표기는 예외).

## 참고 저장소
- `<참고 저장소: MI_Planner>`(커밋 `f04aa8c`)는 **읽기 전용**이다. 이식할 때는 원본 파일과 줄 범위를 커밋 메시지나 WORKLOG에 적는다. 그 저장소를 고치지 않는다.
- `<참고 저장소: MI-Studio>`(GPT 산출물)는 참고만 한다. TaskNotes·Link Structure·React 시안 코드를 가져오지 않는다.

## Git
- 기본 브랜치는 `main`이다. WP마다 `wp/xx-이름` 브랜치에서 작업하고, 커밋은 `[WP-xx] 한 줄 설명`으로 하나만 남긴다.
- `push`, `reset --hard`, 강제 push, 광범위 삭제는 사람이 시킬 때만 한다.

## 코드 규칙
- TypeScript strict, UI 프레임워크 없이 순수 DOM으로 짠다. 렌더는 문자열 템플릿 + 이벤트 위임으로 한다(시안과 같은 방식).
- `src/core/**`는 `obsidian`을 import하지 않는다. 순수 함수 + `node:test`로 시험한다.
- 뷰는 파일을 직접 읽거나 쓰지 않는다. 읽기는 `data/index.ts`, 쓰기는 `data/store.ts`만 거친다.
- 파일 형식(architecture 3~4장)은 계약이다. 바꾸려면 `decisions.md`에 결정을 추가하고 마이그레이션 테스트를 함께 만든다.
- 삭제는 언제나 휴지통이다. 덮어쓰기 전 원본은 `MI/보관/<날짜>/`에 남긴다.
- UI 문구는 한국어, 식별자와 주석은 영어로 쓴다. 문구는 짧은 평서문이고, 오류 문구는 이유와 다음 행동을 담는다.
- 색·치수는 `--mi-*` 토큰만 쓴다(ux.md 6장). 하드코딩한 색은 안 된다(형광펜·글자색 팔레트 hex는 예외).
- 모든 조작은 진짜 `button`·`input`으로 만들고, 아이콘 버튼에는 `aria-label`을 단다. IME 조합 중(`isComposing`, keyCode 229)에는 단축키를 처리하지 않는다.

## 검증
- `npm test`(단위)와 WP가 지정한 `qa/*.spec.ts`(실제 Obsidian, 격리 프로필, CDP는 루프백·시험 중에만)를 실행한다. 실패하면 끝났다고 하지 않는다.
- UI WP는 1440×900 다크·라이트 스크린샷을 `qa/screens/WP-xx/`에 남기고, 시안과 나란히 비교한다. **기능 테스트와 Visual QA는 따로 한다.**
- 실행하지 못한 검증은 "미실행"이라고 쓴다. 추측으로 "통과"라고 쓰지 않는다.
- 기존 UX를 줄이거나 숨기는 변경은 하지 않는다. 꼭 필요하면 항목을 전부 나열해 승인받는다(spec 12장).

## 끝낼 때 (이 순서로)
1. 테스트 결과를 확인한다.
2. `docs/WORKLOG.md` 맨 위에 항목을 추가한다(한 일 / 바뀐 파일 / 검증 / 미실행 / 남은 것).
3. 결정이 생겼으면 `docs/decisions.md`에 추가한다.
4. `docs/CURRENT.md`를 고친다(날짜, 지금 상태, 다음 WP, 막힌 것).
5. 커밋하고, 마지막 보고에 바뀐 것·테스트 결과·미실행·스크린샷 경로·남은 위험을 쓴다.
