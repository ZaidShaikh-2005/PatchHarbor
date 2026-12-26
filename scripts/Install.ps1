# Creates an isolated environment in the extracted source folder. No autostart.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
function Invoke-CheckedPython {
    param([string]$Executable, [string[]]$Parameters)
    & $Executable @Parameters
    if ($LASTEXITCODE -ne 0) { throw "Python failed ($LASTEXITCODE)" }
}
Get-Command git -ErrorAction Stop | Out-Null
if (-not (Test-Path .venv\Scripts\python.exe)) {
    Invoke-CheckedPython 'py' @('-3.12','-m','venv','.venv')
}
$python = (Resolve-Path '.venv\Scripts\python.exe').Path
Invoke-CheckedPython $python @('-m','pip','install','--disable-pip-version-check','-r','requirements.txt')
Invoke-CheckedPython $python @('-m','harbor','doctor')
Write-Host 'Review the doctor output. No service or task has been registered.'
