$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Wait briefly after Windows login so Wi-Fi adapter gets its LAN IP cleanly
Start-Sleep -Seconds 6

# Prevent duplicate InkDeck servers if port 8787 is already listening
$listening = Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue
if ($listening) {
  exit 0
}

$logDir = Join-Path $root 'data'
if (!(Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
$logFile = Join-Path $logDir 'server-autostart.log'

$nodeExe = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $nodeExe) {
  $nodeExe = 'C:\Program Files\nodejs\node.exe'
}

"=== InkDeck Auto-Start $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===" | Out-File -FilePath $logFile -Encoding utf8 -Append
& $nodeExe 'server/src/index.js' *>> $logFile
