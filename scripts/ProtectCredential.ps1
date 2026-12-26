param([Parameter(Mandatory=$true)][string]$Source,[Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    $env:HARBOR_PROFILE = 'github-app'
    & .\.venv\Scripts\python.exe -c 'from harbor.policy import live_only; live_only()'
    if ($LASTEXITCODE -ne 0) { throw 'Runtime check failed.' }
} finally {
    Pop-Location
}
if (-not $Destination.EndsWith('.dpapi')) { throw 'Use a .dpapi destination.' }
Add-Type -AssemblyName System.Security
$data = [System.IO.File]::ReadAllBytes((Resolve-Path $Source).Path)
try {
    $protected = [System.Security.Cryptography.ProtectedData]::Protect($data, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    $stream = [System.IO.File]::Open($Destination, [System.IO.FileMode]::CreateNew)
    try { $stream.Write($protected,0,$protected.Length) } finally { $stream.Dispose() }
} finally {
    [Array]::Clear($data,0,$data.Length)
}
