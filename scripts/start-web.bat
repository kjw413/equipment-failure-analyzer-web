@echo off
setlocal
set "WEB_DIR=%~dp0.."
set "PYTHONUTF8=1"
set "WEB_PYTHON=%WEB_DIR%\runtime\python\python.exe"
if exist "%WEB_PYTHON%" (
    set "PYTHONHOME="
    set "PYTHONPATH="
    set "PYTHONNOUSERSITE=1"
) else (
    set "WEB_PYTHON=%WEB_DIR%\.venv\Scripts\python.exe"
)
if not exist "%WEB_PYTHON%" goto setup
"%WEB_PYTHON%" -c "import sys" >nul 2>nul
if errorlevel 1 goto setup
"%WEB_PYTHON%" "%WEB_DIR%\run.py" --open %*
set "WEB_EXIT=%ERRORLEVEL%"
if not "%WEB_EXIT%"=="0" (
    echo The web launcher stopped with exit code %WEB_EXIT%.
    pause
)
exit /b %WEB_EXIT%

:setup
echo Python is missing or points to another PC.
echo Extract the portable ZIP or set up Python on this PC using web-v2\README.md.
pause
exit /b 1
