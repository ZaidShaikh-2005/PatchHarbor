param([ValidateSet('Register','Remove')][string]$Action='Register')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$python = Join-Path $root '.venv\Scripts\python.exe'
$pythonw = Join-Path $root '.venv\Scripts\pythonw.exe'
$name = 'PatchHarbor-Owner'
if ($Action -eq 'Remove') {
    Unregister-ScheduledTask -TaskName $name -Confirm
    return
}
if (-not (Test-Path $pythonw)) { throw 'Run Setup-Windows.cmd first.' }
if (-not (Test-Path "$env:LOCALAPPDATA\PatchHarbor\owner\harbor.sqlite")) { throw 'Initialize the owner workspace first.' }
& $python -c 'import harbor.launcher'
if ($LASTEXITCODE -ne 0) { throw 'Python dependencies missing.' }
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$job = New-ScheduledTaskAction -Execute $pythonw -Argument 'scripts\owner.py background' -WorkingDirectory $root
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$options = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 2) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $name -Trigger $trigger -Action $job -Settings $options -Principal $principal
