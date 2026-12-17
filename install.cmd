@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || goto :failed
set "MI_VAULT=%CD%"
set "ps=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if exist ".\install.ps1" (
    "%ps%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
) else (
    "%ps%" -NoProfile -ExecutionPolicy Bypass -Command ^
        "$ErrorActionPreference='Stop';" ^
        "if ($env:MI_VAULT -match '\.zip(?:[.\\/]|$)') {" ^
        "  foreach ($temp in @($env:TEMP, [IO.Path]::GetTempPath())) {" ^
        "    if ($temp -and $env:MI_VAULT.StartsWith($temp.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {" ^
        "      Write-Host '먼저 압축을 푸세요 / Extract the ZIP first'; exit 1" ^
        "    }" ^
        "  }" ^
        "};" ^
        "try {" ^
        "  [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;" ^
        "  $proxy=[Net.WebRequest]::DefaultWebProxy;" ^
        "  if ($proxy) { $proxy.Credentials=[Net.CredentialCache]::DefaultNetworkCredentials };" ^
        "  $script=Invoke-RestMethod -UseBasicParsing 'https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.ps1'" ^
        "} catch { Write-Host $_.Exception.Message; exit 2 };" ^
        "$script | Invoke-Expression"
)
set "result=%errorlevel%"
popd
if "%result%"=="2" goto :downloadFailed
if not "%result%"=="0" goto :failed
goto :close

:downloadFailed
set "result=1"
echo 회사 네트워크가 다운로드를 막았을 수 있어요. 브라우저로 https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest 에서 MI-Planner-^<버전^>.zip 을 받아 압축을 풀고 install.cmd 를 더블클릭하세요.
echo Your company network may have blocked the download. In your browser, open https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest and download MI-Planner-^<version^>.zip, extract it and double-click install.cmd.
goto :close

:failed
set "result=1"
echo 설치를 마치지 못했습니다. 위 오류와 폴더 접근 권한을 확인한 뒤 다시 실행하세요.
echo Installation failed. Check the error above and folder permissions, then try again.

:close
echo 아무 키나 누르면 창이 닫힙니다.
echo Press any key to close.
pause >nul
exit /b %result%
