$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$ServerEntry = Join-Path $Root "server\src\index.js"

Write-Host "[INKDECK] Starting InkDeck 1.0 PC Sync Server & Studio..." -ForegroundColor Cyan
Write-Host "[TIP] For device sync, set INKDECK_HOST to 0.0.0.0 on a trusted private network." -ForegroundColor Yellow
node $ServerEntry
