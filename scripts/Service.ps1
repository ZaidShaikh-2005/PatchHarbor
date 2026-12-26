# Optional SCM alternative. Requires an existing dedicated low privilege account.
param([Parameter(Mandatory=$true)][string]$DataDirectory,[Parameter(Mandatory=$true)][PSCredential]$Credential)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$python = (Resolve-Path '.venv\Scripts\python.exe').Path
$env:HARBOR_PROFILE = 'public'
& $python -c 'from harbor.policy import live_only; live_only()'
if ($LASTEXITCODE -ne 0) { throw 'Registration disabled in this build.' }
if ($Credential.UserName -match 'LocalSystem|Administrator|SYSTEM$') { throw 'Use a dedicated service account.' }
$data = (Resolve-Path $DataDirectory).Path
if ($data.Contains('"') -or $root.Contains('"')) { throw 'Invalid location' }
# Windows SCM normally uses System32 as its current directory.
$bootstrap = Join-Path $root 'scripts\service_entry.py'
$binary = '"{0}" -I "{1}" "{2}"' -f $python, $bootstrap, $data
New-Service -Name 'PatchHarbor' -DisplayName 'PatchHarbor agent' -BinaryPathName $binary -Credential $Credential -StartupType Automatic -Description 'Private contribution queue and loopback dashboard'
