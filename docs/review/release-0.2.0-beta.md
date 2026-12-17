# 0.2.0-beta 배포 검증

Windows Obsidian 1.13.7, 로컬 합성 볼트, gpt-6.3-astra. release/MI-Planner-0.2.0-beta.zip, SHA-256 `1f257f41721e9d332c39e62bcd12deaab07fd83b1fa9cf02a36e365017d03dac`. 로컬 태그 v0.2.0-beta, 원격 전송 없음.

|검증|관측|
|---|---|
|패키지|build-release, verify-release, verify-release --self-test 통과. 설치 스크립트·해시·경로·표본·README 확인. 실제 앱 시험은 별도 pilot-check에서 수행했다.|
|신규 설치|Start-Isolated.cmd 실행, 신뢰, 시작하기 3동작. 4.386초. 외부 요청·오류 0, 종료·재시작 뒤 Structure와 T-0510 복원. [기록](../../qa/screens/pilot/1f257f4172/install.json) · [오늘](../../qa/screens/pilot/1f257f4172/03-today.png) · [복원](../../qa/screens/pilot/1f257f4172/05-restored.png)|
|업데이트와 복귀|[파일 비교](update-0.2.0-beta.json) 4개 교체, 백업 1회, 사용자 파일 2개 유지, 25개 복원. [실제 실행](../../qa/screens/pilot/1f257f4172/upgrade/install.json) 동일 프로필에서 0.1.2 → 0.2.0-beta → 0.1.2, 오류·외부 요청 0, 선택과 이슈 바이트 유지. [베타](../../qa/screens/pilot/1f257f4172/upgrade/05-restored.png) · [복귀](../../qa/screens/pilot/1f257f4172/upgrade/06-rollback.png)|

첫 교체 표본은 플러그인 파일 검사에 통과해도 0.1.2 실행기가 베타 버전 문자열을 거부했다. Update-Pilot.ps1에서 베타에 한해 공통 판독기 Pilot.Common.ps1도 SHA 확인 후 원자 교체하고, 실패 시 복구하도록 수정했다. 기본 Windows 실행 환경에서 Get-FileHash를 찾지 못해 기존 스크립트와 동일한 .NET SHA256을 사용했다. 기존 ZIP에는 손대지 않았다.

복귀 시 앱을 닫고 베타에서 작성한 문서를 따로 보존한다. 기존 설치 폴더의 _rollback 아래 해당 백업의 mi-planner-0.1.2 폴더를 MI-Vault/.obsidian/plugins/mi-planner 위치로, Pilot.Common.ps1을 설치 루트로 복사한다. 원본 데이터에 대한 역변환은 하지 않는다. 별도 설치 폴더의 도구와 안내서는 새 ZIP에서 사용한다.
