# WP-24 B · Aurora 0.3.0 시작 예외 조사

**MI 플러그인이 비활성인 Obsidian 1.13.7에서도 설정 창을 닫자 메인 창에서 `illegal access` 네 건이 발생했다.** 두 가지 창 닫기 경로에서 증상이 같았고, 메인 창을 전면화하는 명령을 생략해도 재현됐다. Obsidian·Electron·CDP 중 어느 코드가 예외를 던졌는지는 미확인이다.

## 시험 조건

- 기존 `plugin/dist/main.js`와 `plugin/dist/styles.css`를 재빌드 없이 합성 Vault에 설치했다. SHA-256은 시작과 종료에 모두 `e94006e2`, `9606aaf8`로 시작했다. 전체 값은 [시작 해시](../../qa/.tmp/wp24-startup/sha256-before.txt)와 [종료 해시](../../qa/.tmp/wp24-startup/sha256-final.txt)에 있다.
- 매 회차 새 격리 프로필과 Vault를 사용했다. 리소스와 CDP는 기존 런처의 로컬 프록시와 루프백 구성으로 실행했다. 대조군에도 동일한 배포 파일을 복사했다. 비활성 조건에서는 커뮤니티 플러그인 목록을 비우고 실행 중 MI가 로드되지 않았음을 검사했다.
- 메인·설정 페이지에 창 번호를 부여했다. 신뢰 클릭, 문서 첫 paint, MI 화면의 표시 확인, 실제 입력, 설정 창의 준비와 종료, 메인 창 전면화 요청, 오류를 같은 시간축에 기록했다. `ms`는 시험 프로세스 관측 시각이고 `rendererMs`와 `paintMs`는 렌더러에서 측정한 시각이다. MI 화면의 표시 확인 시각은 자동화의 관측 시점이다.
- Playwright와 CDP는 같은 예외를 각각 기록한다. 오류 건수는 Playwright `pageerror`로 집계했다. 모든 회차는 한 워커에서 재시도 0회로 실행했다. 시험 실패 시 추적과 화면을 전용 출력 폴더에 보존했다.

## 실행 결과

| 조건 | 통과 | 실패 | pageerror |
| --- | ---: | ---: | ---: |
| MI 활성, 설정 창 `Page.close()`, 상세 D/U/R 저장 · 타임라인 보존 | 3 | 0 | 0 |
| MI 활성, 설정 창 유지, 구조 첫 진입 | 3 | 0 | 0 |
| MI 비활성, 설정 창 `Page.close()` | 3 | 0 | 0 |
| MI 비활성, 설정 창 유지 | 3 | 0 | 0 |
| MI 비활성, 설정 렌더러에서 `window.close()` | 2 | 1 | 4 |
| MI 비활성, 설정 창 `Page.close()`, `bringToFront()` 생략 | 2 | 1 | 4 |

초기 시험에서는 상세 저장 3회와 MI 활성·설정 유지 3회가 통과했다. MI 비활성·`Page.close()` 3회 중 1회가 `illegal access` 네 건으로 실패했다. 초기 실행의 성공 회차 타임라인은 디스크에 저장되지 않았다. 실패 타임라인을 원본 trace에서 추출해 두었고, 이후 실행은 회차별 `startup-timeline.json`을 직접 보존했다. 이 변경 과정에서 Playwright의 고정 날짜가 초기 렌더러 시각에 섞인 것도 확인했다. 초기 실패의 시점 비교에는 시험 프로세스와 CDP 시각을 사용했다.

전체 27회 중 24회 통과, 3회 실패였다. 매 회차 프록시와 렌더러의 외부 요청 시도는 각각 0건이었다. 타임라인을 직접 보존한 18회에서 메인 창 첫 paint는 전부 기록됐고, 설정 창 첫 paint는 14회 기록됐다. MI 비활성·설정 유지 2회에서 종료 단계에 상호작용 없는 프레임의 `beforeunload` 확인창 표시가 차단되었다는 Chromium 콘솔 오류가 1건씩 기록됐다.

[상세 시험 로그](../../qa/.tmp/wp24-startup/detail-captured.log) · [대조군 로그](../../qa/.tmp/wp24-startup/controls-captured.log) · [전면화 생략 로그](../../qa/.tmp/wp24-startup/without-foreground.log) · [최초 상세 로그](../../qa/.tmp/wp24-startup/detail.log) · [최초 대조군 로그](../../qa/.tmp/wp24-startup/controls.log) · [회차별 타임라인 집계](../../qa/.tmp/wp24-startup/timeline-summary.json)

## 실패 증거

| 조건 | 설정 창 종료 완료 | 메인 창 전면화 완료 | 메인 창 pageerror 4건 | 대조 검사 시작 |
| --- | ---: | ---: | ---: | ---: |
| MI 비활성, `Page.close()` · 초기 회차 3 | 1896.6ms | 1910.9ms | 1914.9–1916.4ms | 1960.3ms |
| MI 비활성, `window.close()` · 보존 회차 1 | 1848.2ms | 1859.6ms | 1863.3–1864.3ms | 1893.5ms |
| MI 비활성, `bringToFront()` 생략 · 보존 회차 3 | 2005.6ms | 생략 | 2019.4–2020.3ms | 2061.1ms |

- 세 실패 모두 설정 창은 2번(`about:blank`), 예외가 발생한 창은 1번(`app://obsidian.md/index.html`)이었다. 발생한 예외는 모두 설정 창이 닫힌 뒤에 기록됐다. 실패 회차에는 신뢰 클릭 이후 별도 입력이 없었다.
- Playwright 스택은 비어 있었다. CDP에는 `Uncaught`, 원시 문자열 `illegal access`, 메인 문서 URL과 0부터 세는 줄·열 번호 `0:0`이 기록됐다. 호출 프레임은 없었다. 브라우저의 문서 URL을 예외를 던진 함수의 위치로 해석할 근거는 없다.
- [초기 실패 타임라인](../../qa/.tmp/wp24-startup/controls/wp24-startup-WP-24-startup-26031-t-settings-with-MI-disabled-repeat2/startup-timeline-from-trace.json) · [추적](../../qa/.tmp/wp24-startup/controls/wp24-startup-WP-24-startup-26031-t-settings-with-MI-disabled-repeat2/trace.zip) · [실패 화면](../../qa/.tmp/wp24-startup/controls/wp24-startup-WP-24-startup-26031-t-settings-with-MI-disabled-repeat2/failure.png)
- [설정 렌더러 닫기 실패 타임라인](../../qa/.tmp/wp24-startup/controls-captured/wp24-startup-WP-24-startup-81180-s-renderer-with-MI-disabled/startup-timeline.json) · [추적](../../qa/.tmp/wp24-startup/controls-captured/wp24-startup-WP-24-startup-81180-s-renderer-with-MI-disabled/trace.zip) · [실패 화면](../../qa/.tmp/wp24-startup/controls-captured/wp24-startup-WP-24-startup-81180-s-renderer-with-MI-disabled/failure.png)
- [전면화 생략 실패 타임라인](../../qa/.tmp/wp24-startup/without-foreground/wp24-startup-WP-24-startup-02b2c-unding-and-with-MI-disabled-repeat2/startup-timeline.json) · [추적](../../qa/.tmp/wp24-startup/without-foreground/wp24-startup-WP-24-startup-02b2c-unding-and-with-MI-disabled-repeat2/trace.zip) · [실패 화면](../../qa/.tmp/wp24-startup/without-foreground/wp24-startup-WP-24-startup-02b2c-unding-and-with-MI-disabled-repeat2/failure.png)

## 원인 범위와 미확인

PLAN 4D의 과거 실패에서도 구조 조작 전에 오류가 발생했다. 이번 비활성 대조군에서는 상세 D/U/R 편집·저장 없이 같은 예외가 발생했다. 설정 창을 유지한 회차에서는 관찰되지 않았지만, 닫아도 통과한 회차가 있어 실패를 재현시키는 세부 조건은 확인되지 않았다. 창 닫기 뒤 Obsidian의 자동 포커스 복귀나 렌더러 정리 과정은 개별 검증을 하지 않았다.

수동 OS 창 닫기, CDP 없이 시작하는 실제 사용 환경, 다른 Obsidian·Electron 버전 및 회사 PC는 미실행이다. 시작 진단만 변경했다. API·저장 형식·환경 배포 설정·제품 문서는 변경이 필요하지 않았다. 전체 단위 시험, 통합 gate와 Visual QA는 이번 조사에서 실행하지 않았다.

## 변경 파일

- `qa/harness.ts`에서 창별 Playwright·CDP 수집과 타임라인 저장을 추가했다.
- `qa/auroraHarness.ts`에서 시작 구간에 단계 표식을 추가했다. 기존 상세 파일 검증을 그대로 실행하며 새 대조군의 설정 창 조작과 플러그인 상태를 확인한다.
- `qa/wp24-startup.spec.ts`에 설정 창 닫기·유지, 플러그인 비활성 검사를 추가했다.
