param([ValidateRange(1,20)][int]$Count=1)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$note = New-Object System.Windows.Forms.NotifyIcon
try {
    $note.Icon = [System.Drawing.SystemIcons]::Information
    $note.Visible = $true
    $note.ShowBalloonTip(4000, 'PatchHarbor', "$Count new updates in your private dashboard.", [System.Windows.Forms.ToolTipIcon]::Info)
    Start-Sleep -Seconds 5
} finally {
    $note.Dispose()
}
