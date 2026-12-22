$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$targets = Get-ChildItem -Path "$root\server\native\build.bat", "$root\plugins\*\native\build.bat"
foreach ($target in $targets) {
  Write-Host "Building $($target.Directory.Parent.Name)"
  & $target.FullName
  if ($LASTEXITCODE -ne 0) { throw "Build failed in $($target.DirectoryName)" }
}
