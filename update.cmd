@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || goto folder_error
if not exist ".git" goto missing_clone
where.exe git.exe >nul 2>&1 || goto missing_git

rem Read the whole block before merge can replace this script.
(
  git.exe fetch --no-tags origin +refs/heads/dist:refs/remotes/origin/dist
  if not errorlevel 1 git.exe merge --ff-only refs/remotes/origin/dist
  if errorlevel 1 (
    echo 업데이트에 실패했습니다. 위 Git 오류를 확인하세요. 연결과 로컬 변경 사항을 확인한 뒤 다시 실행하세요.
    echo Update failed. Check the Git error above, your connection and local changes, then retry.
    popd
    pause
    endlocal
    exit /b 1
  ) else (
    echo 업데이트를 확인했습니다. Obsidian에서 플러그인을 다시 불러오세요^(설정 → 커뮤니티 플러그인에서 끄고 켜기^).
    echo Update complete. Reload the plugin in Obsidian ^(Settings → Community plugins → turn MI-Planner off and on^).
    popd
    pause
    endlocal
    exit /b 0
  )
)

:missing_git
echo Git을 찾지 못했습니다. Git for Windows를 설치하고 다시 실행하세요.
echo Git was not found. Install Git for Windows and retry. https://git-scm.com/download/win
goto failed

:missing_clone
echo Git 설치 폴더가 아닙니다. Git으로 설치한 MI-Planner 폴더에서 실행하세요.
echo Missing Git repository. Run update.cmd from the MI-Planner folder installed with Git.
:failed
popd
pause
exit /b 1

:folder_error
echo 플러그인 폴더를 열 수 없습니다. 경로와 접근 권한을 확인하세요.
echo Cannot open the plugin folder. Check the path and permissions.
pause
exit /b 1
