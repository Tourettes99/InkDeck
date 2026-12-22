$startupDir = [Environment]::GetFolderPath('Startup')
$shortcutPath = Join-Path $startupDir 'InkDeck-Server.lnk'
if (Test-Path $shortcutPath) {
  Remove-Item $shortcutPath -Force
  Write-Output "OK: Auto-start removed ($shortcutPath)"
} else {
  Write-Output "Auto-start shortcut not found."
}
