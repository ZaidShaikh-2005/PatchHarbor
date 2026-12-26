@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0scripts\Autostart.ps1" -Action Register
if errorlevel 1 echo Registration failed. Check the Windows message. Your security policy has not been changed.
pause
