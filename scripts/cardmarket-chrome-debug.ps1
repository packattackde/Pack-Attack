# Starts real Chrome with CDP (does not block the terminal).
$ProfileDir = Join-Path $PSScriptRoot "..\.cardmarket\chrome-mkm-profile"
$ProfileDir = [System.IO.Path]::GetFullPath($ProfileDir)
$ExtDir = Join-Path $PSScriptRoot "..\extensions\pullforge-cardmarket"
$ExtDir = [System.IO.Path]::GetFullPath($ExtDir)
New-Item -ItemType Directory -Force -Path $ProfileDir | Out-Null

$Chrome = "${env:ProgramFiles}\Google\Chrome\Application\chrome.exe"
if (-not (Test-Path $Chrome)) {
  $Chrome = "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
}
if (-not (Test-Path $Chrome)) {
  Write-Error "Google Chrome not found."
  exit 1
}

try {
  $null = Invoke-WebRequest -Uri "http://127.0.0.1:9222/json/version" -UseBasicParsing -TimeoutSec 2
  Write-Host "Chrome debug port 9222 already active."
  exit 0
} catch {}

Write-Host "Starting PULLFORGE AGENT Chrome (CDP :9222)."
Write-Host "Profile: $ProfileDir"
Write-Host "Log into Cardmarket ONLY in this window — not your everyday Chrome."
$args = @(
  "--remote-debugging-port=9222",
  "--user-data-dir=$ProfileDir",
  "--disable-extensions-except=$ExtDir",
  "--load-extension=$ExtDir",
  "https://www.cardmarket.com/en/Account/Login"
)
Start-Process -FilePath $Chrome -ArgumentList $args
