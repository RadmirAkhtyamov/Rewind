@echo off
setlocal
cd /d "%~dp0.."
if not exist "release\latest.txt" exit /b 1
if exist ".test-tools\node_modules\@ffmpeg-installer\win32-x64\ffmpeg.exe" set "PATH=%CD%\.test-tools\node_modules\@ffmpeg-installer\win32-x64;%PATH%"
set /p "ARK_EXE=" < "release\latest.txt"
start "" "%ARK_EXE%"
endlocal
