# 0.1.0 배포 후 검토 · 2026-12-15

**격리 합성본 사용 OK · 이번 작업 종료 OK · M1 정식 완료 HOLD**

Orca run_ba500705f18e에서 로컬 배포 후 Opus 팀장이 SHA-256을 다시 계산하고 설치·복원 기록과 화면을 검토했다. 검토 식별자는 ctx_7dc841684d2c, 응답은 msg_f6e98dc34f44다. 이 판정은 회사 도입이나 실데이터 연결 승인을 포함하지 않는다.

## 설치와 인수 범위

- release/MI-Planner-0.1.0.zip · SHA-256 `fa53ea66e40cb13e9bc93b9b9cf55b6e6667eebca41f3612a6d0407335a09051`
- 실제 Windows Obsidian 1.13.7에서 한글 경로의 새 프로필로 Start.cmd를 실행했다. [설치 측정](../../qa/screens/pilot/fa53ea66e4/install.json) · [첫 화면](../../qa/screens/pilot/fa53ea66e4/03-today.png) · [종료 전](../../qa/screens/pilot/fa53ea66e4/04-selected.png) · [재시작](../../qa/screens/pilot/fa53ea66e4/05-restored.png).
- 3.505초는 프로세스 시작부터 오늘 편집기 표시까지의 자동화 시간이다. Start.cmd, 신뢰, 별도 설정 창 닫기, 시작하기를 합쳐 4동작이다. 설치 검사의 렌더러 외부 요청과 오류는 각각 0건이다. OS 전체 트래픽을 계측한 수치는 아니다. 별도 격리 워크플로 검사에서 프록시와 렌더러 시도 모두 0건이었다.
- 재시작 시 mi-structure 활성 탭, T-0510 강조 행과 상세, 이슈 파일 SHA-256 일치를 확인했다. 초기 후보에서 선택만 돌아오거나 상세가 비었던 문제를 수정했다.
- Windows 합성 설치본으로 Update.cmd 0.1.0 → 0.1.1 교체, 해시 오류 거부, 사용자 데이터 보존과 _rollback 백업 복귀를 확인했다. 실사용 PC 설치·업데이트 녹화는 미실행이다.
- TypeScript 빌드 성공. MI_PRODUCT_BROWSER_TEST=1에서 단위 및 Chromium 91건 통과, 실패·건너뜀 0건. 마지막 격리 smoke, storage 2건, workflow는 4/4 통과했다. 통합 중 visual 4/4 통과, 1440×900에서 13화면 × 4조합을 촬영했다. 이후 복원 초기화만 바뀌었다. 모든 픽셀이나 동작이 일치한다는 뜻은 아니다.

## S1~S14

완전 인수 확인 1/14, 목표 미달 1/14, 일부만 확인 12/14. 확인하지 않은 조작은 통과로 세지 않았다.

| 항목 | 판정 | 근거 및 남은 검증 |
|---|---|---|
| S1 | 미달 | 4동작, 목표 3동작 |
| S2 | 부분 | [편집기](editor.md) 키 전체 실제 앱 재현과 물리 IME 필요 |
| S3 | 부분 | 승격 및 토큰 단위 시험. 실제 앱에서 같은 줄 반복 승격 전체 검증 필요 |
| S4 | 부분 | 구조 제목 수정 후 이슈와 일지 파일 동기화. 상태 변경 네 방향 필요 |
| S5 | 통과 | [실제 이동](../../qa/screens/workflow/05-move.png) · [복귀](../../qa/screens/workflow/06-undo.png). T-0509와 하위 줄 이동, 12/17 납기 유지, 한 번에 계획일과 원래 일지 바이트 복원 |
| S6~7 | 부분 | [구조](structure.md)와 실제 세 보기. 키·끌기·상세 반응시간 모두 실제 앱에서 확인 필요 |
| S8~9 | 부분 | [제품](product.md)과 실제 Plan 화면. 그리드 전환·스크롤 및 Step 카드 모든 연결 필요 |
| S10~11 | 부분 | 가져오기 창, 파서와 팩 단위 시험. 실제 파일 대화상자부터 다른 사용자 적용까지 필요 |
| S12 | 부분 | Ctrl+P 상태 명령과 찾기 창. 대용량 검색 결과 지연 필요 |
| S13 | 부분 | 첨부와 원문 등 표본. 서식·링크 전체 동작 필요 |
| S14 | 부분 | Markdown 직접 확인. 비활성화 후 네 파일 종류를 기본 보기에서 대조해야 한다 |

[왕복 시험](../../qa/workflow.spec.ts)은 구조 → 노트 생성·저장 → 날짜 일지 → 원래 구조까지 실제 앱에서 실행했다. [저장 충돌과 강제 종료](storage-qa.md)는 테스트용 데이터 플러그인에서 충돌 시 원문 보존, 중단 후 명시적 재시도와 중복 방지를 확인했다. 배포 ZIP에서 중단 시점별 UI 복구를 전수 확인하지 않았다.

## 측정 범위

- 9,549행 TSV 30회 최종 재시험에서 vault.process p95 8.3ms, 500ms 묶음 대기 및 보관을 포함한 전체 저장 p95 623.5ms, Plan 재색인 0회. [측정 원본](storage-tsv-timings.json).
- [Markdown 대조 시험](WP-00.md)과 위 저장 수치는 측정 구간이 다르다. 대형 표를 TSV로 분리한 결정의 근거이며 그리드 전환·스크롤을 대신하지 않는다.
- spec 8장의 사이드바 콜드 스타트, 문서 전환, 구조 첫 렌더·이동, Plan 전환, 그리드 스크롤, 입력, 검색, 추가 메모리 9항목은 최종 설치본 전수 측정 미완이다. spec 12장 ● 12개 영역은 부분 증거만 있어 전체 확인 0/12로 기록한다. 1280×800과 1024×768의 전수 대조도 남았다.

## 재현

같은 Windows 환경과 고정 개발 의존성에서 다음을 실행한다. 기존 release를 덮어쓰지 않는다.

```powershell
$env:MI_PRODUCT_BROWSER_TEST='1'
npm.cmd --prefix plugin run build
npm.cmd --prefix plugin test
node tools/build-release.mjs --out qa/.tmp/rebuild-01
node tools/verify-release.mjs qa/.tmp/rebuild-01/MI-Planner-0.1.0.zip
node tools/verify-release.mjs --self-test
node tools/orchestra/pilot-check.mjs qa/.tmp/rebuild-01/MI-Planner-0.1.0.zip
```

WP-19 기술 검문을 통과했다. 동일 소스 재빌드 ZIP의 SHA-256도 배포본과 일치했다. [시험 91건](tests-0.1.0.md). WP-03~18별 기술 검문 반복 및 전 항목 인수는 완료 처리하지 않았다. 로컬 태그 v0.1.0은 격리 체험판을 식별한다.
