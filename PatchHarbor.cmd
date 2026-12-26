@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
 echo Run Setup-Windows.cmd first.
 pause
 exit /b 1
)
if "%~1"=="" (
 ".venv\Scripts\python.exe" scripts\owner.py open
 pause
) else (
 ".venv\Scripts\python.exe" scripts\owner.py "%~1"
)
