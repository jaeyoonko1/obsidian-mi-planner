# WP-18·19 오프라인 파일럿 패키징 도구

## 빌드와 검증

Node 24 및 Windows PowerShell 5.1에서 확인했다. 빌더는 이미 빌드된 `plugin/dist`의 플러그인 파일 세 개, `plugin/package.json`, `theme/MI Graphite`의 매니페스트와 테마 CSS, `qa/screens/WP-19/*.png`를 읽는다. `--with-sample`을 지정하면 `sample-vault/MI`의 지원 형식도 포함한다. 기본 볼트에서는 첫 실행 시 샘플 포함 여부를 선택할 수 있다. 단축키 설정에는 사용자 덮어쓰기를 두지 않아 앱의 기본값이 적용된다.

```powershell
node tools/build-release.mjs
node tools/verify-release.mjs release/MI-Planner-0.1.0.zip
node tools/verify-release.mjs --self-test
```

`--out <폴더>`로 출력 위치를 바꿀 수 있다. 기존 결과와 내용이 같으면 재사용하며, 달라진 ZIP이나 체크섬을 같은 경로에 덮어쓰려 하면 오류로 끝난다. ZIP은 파일 정렬, 고정 시각, UTF-8 경로 및 저장 방식으로 재현 가능하다. 검증기는 같은 소스의 Windows 스크립트와 비교하고, SHA-256 옆 파일, ZIP 헤더·CRC·디렉터리, 버전, 파일 허용 목록, 배포 플러그인 해시를 확인한다. PNG 헤더와 README 참조는 자동으로 확인한다. PNG가 합성 데이터를 표시하는 실제 앱 캡처인지, 샘플과 번들에 실제 회사 정보가 없는지는 배포 담당자가 확인한다.

## 실행과 복구

- 기본 설치 위치의 Obsidian을 찾는다. 다른 경로는 `MI_OBSIDIAN_EXE`로 지정한다. 기존 Obsidian을 닫고 `Start.cmd`를 실행한다. 앱 등록 파일과 앱 데이터는 설치 폴더의 `.mi-pilot`에 쓴다. Obsidian 업데이트 확인을 끄고 Chromium의 외부 프록시 연결과 호스트 이름 해석을 루프백 및 차단 설정으로 제한한다.
- `MI_PILOT_QA=1`로 시작할 때만 루프백 CDP를 임시 포트에서 연다. 포트는 `.mi-pilot/Profile/DevToolsActivePort`에서 확인한다.
- 새 ZIP은 별도 폴더에 푼다. 새 `Update.cmd`에서 기존 `Start.cmd`가 있는 폴더를 입력한다. 자동화는 `MI_PILOT_TARGET`에 해당 경로를 지정한다. 배포 파일 세 개만 교체하고 기존 플러그인의 설정 및 추가 파일을 복사해 보존한다. 이전 폴더 전체는 기존 설치의 `_rollback/<작업 ID>/mi-planner-<이전 버전>`에 남긴다.
- 교체 단계가 실패하면 이전 폴더를 즉시 되돌린다. 프로세스 중단 등으로 설치 폴더가 비었으면, ZIP의 올바른 버전을 확인한 뒤 Obsidian을 종료한 상태에서 해당 백업 폴더를 `MI-Vault/.obsidian/plugins/mi-planner`로 옮긴다. 백업과 준비 폴더는 파일럿 담당자가 확인할 수 있도록 남긴다.

## 확인 결과와 남은 인수

- 임시 픽스처의 CLI 빌드와 SHA-256 검증, ZIP 재현성, 경로 순회·대소문자 충돌·버전·해시 오류 차단을 시험했다.
- Windows `Expand-Archive`와 실제 CMD로 한글, 공백, 대괄호와 느낌표가 포함된 경로에서 실행했다. 두 버전 간 교체, 노트와 `data.json` 및 추가 파일 보존, 이전 폴더의 바이트 검증, 잘못된 입력 차단, 교체 실패 후 복구를 시험했다.
- `MI_PILOT_SELFTEST_OBSIDIAN`에 로컬 실행 파일을 지정하고 `--self-test`를 실행해 실제 Obsidian이 임시 ZIP의 `MI-Vault`를 여는 것을 CDP로 확인했다. 이후 CLI 호출 및 볼트 경로 전체 비교를 추가한 재검증에서 ZIP 검증은 통과했고, Windows 실행 단계는 별도로 실행 중인 Obsidian을 감지해 중단했다.
- WP-19 실제 캡처가 준비되면 실제 배포 입력으로 검증한다. 파일럿 PC의 설치 버전, 신뢰 → 마법사 → 오늘까지의 클릭 수와 시간, 외부 요청 0건 실측, Visual QA는 미실행이다. 배포 ZIP·태그는 생성하지 않았다.
