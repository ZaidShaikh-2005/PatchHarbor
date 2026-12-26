@echo off
setlocal
cd /d "%~dp0"
echo PatchHarbor - read-only GitHub and local inference
echo First setup needs Python 3.11+, Git and about 2 GB of free disk.
echo A verified local model and runtime will download. No public posts.
where git.exe >nul 2>&1 || goto :git
if exist ".venv\Scripts\python.exe" goto :deps
py -3.12 -m venv .venv 2>nul
if errorlevel 1 python -m venv .venv
if errorlevel 1 goto :python
:deps
".venv\Scripts\python.exe" -c "import sys;sys.exit(sys.version_info[:2] < (3,11))" || goto :python
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check --only-binary=:all: -r requirements.txt || goto :fail
".venv\Scripts\python.exe" scripts\owner.py setup || goto :fail
echo You can close this window after signing in to the local dashboard.
echo To start at sign-in, run Enable-Autostart.cmd separately.
pause
exit /b 0
:python
echo Install Python 3.12 from python.org and run this file again.
goto :fail
:git
echo Install Git from git-scm.com and run this file again.
:fail
echo Setup did not finish. See the message above.
pause
exit /b 1
