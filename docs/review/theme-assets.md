# MI Graphite 테마 소스 인계

WP-01의 소스 준비 범위다. 기준은 [인터랙티브 시안](../../design/mi-obsidian-mockup.html)과 [UX 6장](../ux.md#6-토큰)이다.

## 연결 순서

1. `theme/MI Graphite` 폴더를 격리 볼트의 `.obsidian/themes/`에 복사하고 Appearance에서 MI Graphite를 선택한다. 테마 매니페스트의 최소 버전은 로컬 검증에 사용한 1.13.7로 지정했다. 네이티브 탐색기, 탭, 리본, 상태 표시줄과 일반 Markdown 작업 표시는 테마가 맡는다.
2. 플러그인 패키징 시 `plugin/styles/tokens.css` → `plugin/styles/views.css` 순으로 묶어 설치본의 `styles.css`로 배치한다. 이번 작업은 두 소스를 제공한다. 현재 esbuild는 배포용 `styles.css`를 빈 파일로 생성하므로 통합 시 연결해야 한다.
3. 각 ItemView의 `contentEl`에 `.mi-root`와 `data-density="compact|normal|cozy"`를 적용한다. 메인은 직계 `#host` 아래에 `.view`를 둔다. 탐색기와 상세는 각각 별도 ItemView의 직계 `#side`와 `#insp`를 쓴다. `#insp` 내부의 `.insp`가 상세 내용 여백을 적용한다. 분할 창에서는 각 ItemView를 기준으로 노드를 조회한다.
4. 앱 전체의 네이티브 행·탭 밀도는 아키텍처 10장대로 해당 문서의 `body.mi-density-compact|normal|cozy` 한 개로 동기화한다. MI 화면의 밀도는 각 루트의 `data-density`로 전달한다. 팝아웃에서 해당 창의 문서와 테마 클래스를 사용한다.
5. `.ov`, `.ftb`, `.pop`, `.toast`를 볼트 창 전체에 띄울 때는 해당 창의 `document.body` 아래 `.mi-root.mi-overlay-root`에 넣고 활성 화면의 밀도를 전달한다. 이 루트는 토큰과 스타일 범위를 제공하고 자체 레이아웃 박스 없이 자식을 렌더한다. 런타임에서 포커스, 이벤트 연결, 닫힘, 위치 및 수명 주기를 관리한다. 에디터의 부동 툴바 위치는 해당 창 뷰포트 좌표를 사용한다.
6. `setMiIcon(button, "tree", "s")`처럼 시안의 이름으로 Obsidian 내장 아이콘을 지정한다. SVG에는 시안의 `.i`와 선택한 크기 클래스가 붙는다. 버튼 접근성 이름은 호출부 `aria-label`에서 준다. 수준은 `layers/flag/user/diamond`, 방식은 `scan/wave`, 화면은 `sun/check/cal/calm/tree/box/file`을 쓴다.

모형의 `.win`, 리본, 탭 줄, 모형 상태 표시줄 스타일은 Obsidian의 네이티브 UI로 대체했다. 화면 클래스와 컨테이너 쿼리는 시안에서 가져왔다. 렌더링 코드에서 동적 들여쓰기와 색을 전달할 때는 `--mi-d`, `--mi-lvl`, `--mi-c`, `--mi-stage-*`를 쓴다. Obsidian 변수를 색 토큰에 연결했으며, 텍스트 대비를 위해 메타·링크·상태 텍스트와 주 버튼에 전경 토큰을 적용했다. 포커스 표시와 모션 감소 설정도 루트 아래에 적용된다.

API, 저장 형식, 환경 설정과 CI/CD의 변경 필요성을 확인했고, 소스 준비 범위에서 해당 변경은 없다. 설치와 루트 연결 사항은 이 문서에 기록했다.

## 확인한 결과

- 오프라인 Edge에서 시안의 할일·주간·월간·구조·Plan·팔레트를 열고 라이트 모드와 세 가지 밀도를 전환했다.
- 1440×900에서 구조 화면을 동일한 시안 DOM으로 대조했다. 다크·라이트 모두 컨테이너 타입, 제목 19px, 구조 행 26px, 열 너비, 버튼 26px, 탐색 행 26px, 상세 여백이 일치했다. 임시 브라우저 캡처는 `$env:TEMP/mi-theme-assets-NJwwdS/` 아래 `reference-{dark,light}.png`, `extracted-{dark,light}.png`에 있다.
- Chromium CSSOM으로 360개 규칙의 루트 범위, 플러그인 뷰 선언의 색·치수 토큰 참조, 루트 밖 버튼·오버레이 비적용을 검사했다. 각 밀도의 일곱 토큰과 행·버튼 높이, 좁은 Plan 열 접힘, 오버레이와 양쪽 패널 스크롤, 모션 감소를 확인했다. 그래파이트 ★·! 표식은 읽기·편집 DOM에서 각각 확인했다. 외부 HTTP 요청은 0건이었다.
- 설치된 Obsidian 1.13.7의 기본 `app.css`를 Edge에서 직접 로드했다. 전경 8개를 본문·탐색·상세·입력·그룹 면 및 각 면의 선택·호버·활성 배경과 대조하고, 주 버튼 기본·호버를 더해 각 조합마다 162개 WCAG 대비율을 계산했다. CSS 변수 대체 경로까지 총 972쌍 모두 4.5:1 이상이다. 설치본 아이콘 목록에서 매핑 51개도 확인했다.
- `npm.cmd --prefix plugin test` 9개 통과. `node plugin/node_modules/typescript/bin/tsc -p plugin/tsconfig.json --noEmit` 통과.

| 스타일 | 다크 최저 | 라이트 최저 |
|---|---:|---:|
| Obsidian 기본 | 4.626:1 | 4.668:1 |
| MI Graphite | 4.704:1 | 4.883:1 |
| Obsidian 변수 대체값 | 4.815:1 | 4.950:1 |

실제 Obsidian의 테마 선택·파일 탐색기·탭·일반 노트 비교와 `qa/screens/WP-01/` 캡처는 미실행이다. WP-00 이후 담당자가 배포 CSS 연결 및 격리 앱 QA를 수행한다. 대비 결과는 기본 테마, MI Graphite, 변수 대체값을 대상으로 한다. 다른 테마나 사용자가 바꾼 강조색의 대비는 테마별 실측이 필요하다.
