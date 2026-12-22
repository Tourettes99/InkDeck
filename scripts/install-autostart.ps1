$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$vbsPath = Join-Path $PSScriptRoot 'start-hidden.vbs'
$startupDir = [Environment]::GetFolderPath('Startup')
$shortcutPath = Join-Path $startupDir 'InkDeck-Server.lnk'

$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$sc.Arguments = "`"$vbsPath`""
$sc.WorkingDirectory = $root
$sc.Description = 'Starting InkDeck E-Paper Sync Server in the background at Windows startup'
$sc.Save()

Write-Output "OK: Auto-start installed -> $shortcutPath"
