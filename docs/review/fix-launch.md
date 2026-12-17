# WP-18 실행기와 설치본 검토 · 2026-12-15

## O-24 제안 문안

| 결정 | 내용 | 근거 |
|---|---|---|
| O-24 | 파일럿 기본 실행은 `Start.cmd`로 평소 쓰는 Obsidian을 연다. 종료 상태에서는 사용자 설정의 기존 볼트와 다른 키를 유지하면서 MI-Vault를 등록하고, 실행 중에는 설정 파일에 직접 쓰지 않고 `obsidian://open?path=`로 연다. 기본 실행은 프록시를 바꾸지 않는다. 격리 시험에는 `Start-Isolated.cmd`와 별도 설치 폴더를 쓴다. | 0.1.1 보완 지시 A1, spec 5장, WP-18. 격리 전용 실행기는 일상 사용 중인 Obsidian의 종료를 요구했다. 실행 중인 앱의 등록 파일을 덮어쓰면 동시 변경이 유실될 수 있다. |

실행 중 미등록 볼트를 URI만으로 열고 등록하는 동작은 **실제 앱 미확인**이다. 시험용 EXE가 경로를 전달받은 것만 확인했다. 실제 앱이 미등록 경로를 거부하면 이 조건은 인수 미충족이다.

## 변경

- `tools/release/Start-Pilot.ps1`, `tools/release/Start-Isolated.cmd`, `tools/release/Pilot.Common.ps1`에서 기본 실행과 격리 실행을 분리했다. 기존 Start.cmd는 인수 없이 기본 실행을 호출한다. 종료 상태에서는 기존 등록 파일을 `obsidian.json.mi-backup`으로 남겨 원자 교체하고 같은 경로는 ID를 재사용한다. 격리 실행만 별도 프로필과 차단 프록시를 설정한다. `MI_PILOT_QA=1`일 때 기본 실행은 거부한다.
- `tools/release/package.mjs`에서 두 실행기, 다크 MI Graphite, 3열 작업 공간, 번호 3개의 시작 절차와 업데이트·복구 안내를 ZIP에 넣고 검증한다. Update.cmd는 플러그인만 교체하므로 0.1.0에 있던 격리 실행기와 기존 화면 배치는 유지된다.
- `tools/release/self-test.mjs`에서 합성 EXE와 프로필 확인, 실행 중 URI, 등록·백업·중복 방지, 탐색 순서, README 및 설정 변조 검사를 추가했다. 실제 앱 선택 시험도 격리 실행기로만 연결한다.

## 시험 결과

| 항목 | 방법과 결과 | 근거 및 한계 |
|---|---|---|
| 시안 | 오프라인 임시 Edge 프로필에서 할일 → 오늘 클릭, 다크·MI 탐색 264·MI 상세 336 확인 | `qa/.tmp/fix-launch-qGGfQy/check.png`는 시안 값의 확인용 캡처다. 설치본 스크린샷은 미촬영이다. |
| 설치본 | `node tools/build-release.mjs --out qa/.tmp/fix-launch-qGGfQy/candidate` 및 `node tools/verify-release.mjs qa/.tmp/fix-launch-qGGfQy/candidate/MI-Planner-0.1.1.zip` 통과 | 중간 dist 23개 항목, SHA-256 `33b96dedbe5a0d0a8509864d4d5ad52aa47be2fb1a73e8f9634d494f7a8f7d1c`. 최종 배포 해시가 아니다. |
| A2 설정·README | 후보 ZIP 직접 검사 통과. 3개 활성 화면과 오늘 포커스, 다크 테마, 설정 변조 2건 거부, README 문구 8개·시작 3단계 | 실제 신뢰 후 화면과 클릭 수는 미실행이다. |
| A1 종료 상태 | Windows PowerShell에서 프로세스 유무를 모의하고 빈 합성 등록과 기존 합성 등록을 각각 2회 호출했다. 같은 ID 유지, 다른 볼트와 중첩 설정 보존 확인 | 실제 기본 프로필을 사용하는 등록 시험은 미실행이다. |
| A1 실행 중 | 합성 EXE로 실제 Start.cmd 호출, 한글·공백 경로의 URI 역변환 일치, 합성 등록 파일 해시 불변, QA 기본 실행 거부 확인 | 전달 인수만 확인했다. 미등록 볼트의 실제 열기와 등록 성공은 미확인이다. |
| A1 탐색 | 환경 변수, 사용자 설치, 시스템 설치, 프로토콜 순서 4개와 잘못된 처리기 거부·한국어 안내 확인 | 합성 EXE와 모의 프로토콜 명령을 사용했다. |
| 정적·단위 | JS 2개 `node --check`, PowerShell 3개 구문 검사 통과. `npm.cmd --prefix plugin test` 총 91개 중 통과 89, 실패 0, 건너뜀 2 | `qa/.tmp/fix-launch-qGGfQy/unit.txt`. Chromium OOXML·Plan 2개가 건너뛰어졌다. |
| 업데이트·격리 | 초기 archive fixture 통과. Windows CMD 현재 폴더 검색 실패를 명시 경로로 수정했다. 다른 Obsidian 프로세스가 있어 Start-Isolated.cmd와 Update.cmd가 종료 보호로 차단됐다. | 0.1.0 원본 ZIP 해시 `fa53ea66e40cb13e9bc93b9b9cf55b6e6667eebca41f3612a6d0407335a09051` 확인. 교체·롤백 검증과 변경 후 전체 self-test는 총괄 재실행 대상이다. |

## 주의사항과 총괄 검증

- 수동 진단에서 PowerShell 7의 시험용 EXE 생성 오류 후 명령이 계속되어 레지스트리에 등록된 실제 Obsidian Runtime이 기동했다. APPDATA·LOCALAPPDATA는 합성 경로였으나 실제 기본 경로의 obsidian.json 읽기 실패(ENOENT)가 로그에 남았다. 해당 시험 프로세스만 확인해 종료했다. 프로필 변경 여부와 외부 요청 여부는 미확인이다. 이후 시험은 실행 파일 존재·해시와 합성 환경 변수를 확인하도록 했다. 실제 프로필을 열어 확인하지 않았다.
- 다른 격리 QA가 끝나고 Obsidian이 모두 종료된 시점에 저장소 루트에서 `$env:MI_PILOT_SELFTEST_OBSIDIAN=$null` 후 `node tools/verify-release.mjs --self-test`를 실행한다. 합성 0.1.0 → 0.1.1, 잘못된 해시, 재업데이트 거부, 롤백과 사용자 파일 보존을 검사한다. 실제 설치본 검증 시에는 0.1.0 ZIP을 별도 임시 폴더에 풀어 새 ZIP의 Update.cmd에 해당 폴더를 지정한다. 이전 플러그인 3개와 data.json의 백업 및 노트·설정 불변을 확인한다.
- `NoDefaultCurrentDirectoryInExePath=1` 환경에서는 현재 폴더의 명령을 명시한다. 예를 들어 JS의 spawn 인수는 `['/d','/c','.\\Start-Isolated.cmd']`이다. 실제 신뢰·첫 화면·외부 요청 및 다크·라이트 스크린샷은 총괄의 최종 격리 시험에 남겼다.
