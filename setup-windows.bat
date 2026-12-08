@echo off
setlocal
set "PSModulePath="
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-windows.ps1"
set "SETUP_EXIT=%ERRORLEVEL%"
if /i not "%~1"=="--no-pause" pause
exit /b %SETUP_EXIT%
