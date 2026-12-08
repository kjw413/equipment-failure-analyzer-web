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
if not exist "%WEB_DIR%\frontend\node_modules\next\dist\bin\next" goto setup
"%WEB_PYTHON%" "%WEB_DIR%\run.py" --open %*
set "WEB_EXIT=%ERRORLEVEL%"
if not "%WEB_EXIT%"=="0" (
    echo The web launcher stopped with exit code %WEB_EXIT%.
    pause
)
exit /b %WEB_EXIT%

:setup
echo The web application needs setup on this PC.
if exist "%WEB_DIR%\setup-windows.bat" (
    echo Run setup-windows.bat in the project folder, then open this launcher again.
) else (
    echo Extract the entire portable ZIP and run the launcher from the extracted folder.
)
pause
exit /b 1
