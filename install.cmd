@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || goto :failed
set "MI_VAULT=%CD%"
set "ps=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if exist ".\install.ps1" (
    "%ps%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
) else (
    "%ps%" -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-RestMethod -UseBasicParsing 'https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest/download/install.ps1' | Invoke-Expression"
)
set "result=%errorlevel%"
popd
if not "%result%"=="0" goto :failed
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
