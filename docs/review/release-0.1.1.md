# 0.1.1 설치 검증

2026-12-15 · Windows Obsidian 1.13.7 · 로컬 합성 파일럿

- `release/MI-Planner-0.1.1.zip` SHA-256 `d69339dd1033536d4825990a1d479708a6a623e2f1df0eb8bfdb30c3f22f4634`. 23개 항목. 버전과 내부 해시, 경로와 파일 목록, README 이미지, 테마·시작 화면·핫키 확인. 외부 패키지·실데이터·개인 프로필을 넣지 않았다.
- `node tools/verify-release.mjs release/MI-Planner-0.1.1.zip`으로 ZIP과 검증 파일을 비교한다. 설치 시험은 같은 해시의 임시 ZIP을 새 한글 경로에 풀어 실행했다. 성능 시험에 설치한 플러그인 파일 3개와 ZIP 내용이 바이트 단위로 같다.
- `node tools/orchestra/pilot-check.mjs release/MI-Planner-0.1.1.zip`으로 Start-Isolated.cmd 실행 → 신뢰 → 시작하기. 3동작, 4.321초. 설치 시작부터 합성 내용 표시까지 자동화·스크린샷 시간 포함. 렌더러 외부 요청 0, 페이지 오류 0. 프록시 차단과 DNS 차단을 적용했다. OS 전체의 통신량을 계측하지 않았다.
- 처음부터 MI Graphite 다크, 좌측 탐색·중앙 오늘·우측 상세. 별도 설정 창을 닫는 동작 0회. 샘플 켬, 촘촘, 오늘. 설치된 볼트에서 설명서 질문 5개, 자동 스키마 Step 열 12개를 확인했다. 구조에서 T-0510을 선택하고 재실행해 활성 탭 mi-structure, 선택 이슈와 파일 해시가 복원됐다.
- 화면과 수치는 `qa/screens/pilot/d69339dd10/`의 01-trust.png, 02-wizard.png, 03-today.png, 04-selected.png, 05-restored.png, install.json에 있다.
- `node tools/orchestra/update-check.mjs release/MI-Planner-0.1.1.zip`은 실제 0.1.0과 0.1.1을 별도 폴더에 풀어 Update.cmd로 교체했다. 플러그인 3파일 일치, _rollback 1개, 시험 문서와 설정 2개 유지, 복원 후 원본 21파일 전부 일치. update-0.1.1.json 참조. 기존 설치의 실행기는 바뀌지 않는다.
- `node tools/verify-release.mjs --self-test`에서 별도 합성 Windows 실행 파일로 기본 프로필 등록·백업·중복 방지·실행 중 URI·격리 플래그·탐색 순서·변조 거부·복귀를 확인했다. 시험용 ProgramFiles는 자식 PowerShell에서 지정했다. 기존 사용자의 실행 중인 앱에서 신규 볼트를 실제로 여는 동작은 미검증이다. 사용 중인 프로필을 시험에 투입하지 않았다.
- 별도 초기 진단에서 시험용 EXE 생성이 실패한 뒤 등록된 실제 Obsidian이 한 번 기동해 그 시험 프로세스만 종료했다. 기본 경로 obsidian.json 읽기 오류가 있었고 확인 시 그 파일은 없었다. 해당 실행 당시의 프로필 변경 여부와 외부 통신은 미확인이다. 이후 합성 실행 파일·환경 검사를 추가했다. 이 사건은 위의 격리 설치 측정에 포함되지 않는다.
- 0.1.0 원본 SHA-256 `fa53ea66e40cb13e9bc93b9b9cf55b6e6667eebca41f3612a6d0407335a09051` 유지. 기존 Vault·회사 서버·운영 배포·원격 push는 대상 밖이다.
