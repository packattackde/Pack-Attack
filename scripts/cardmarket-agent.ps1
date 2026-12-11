# One command: Chrome (CDP) + local bridge for Cardmarket automation.
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Test-Cdp {
  try {
    $null = Invoke-WebRequest -Uri "http://127.0.0.1:9222/json/version" -UseBasicParsing -TimeoutSec 2
    return $true
  } catch {
    return $false
  }
}

function Test-Bridge {
  try {
    $h = Invoke-RestMethod -Uri "http://127.0.0.1:3847/health" -TimeoutSec 2
    return $h.ok -eq $true
  } catch {
    return $false
  }
}

Write-Host "Pullforge Cardmarket agent — leave this window open."
Write-Host "1) Agent Chrome (CDP :9222) — log into Cardmarket in THAT window only."
Write-Host "2) pack-attack.de Admin -> Automate Cardmarket order (extension or this bridge)."

powershell -ExecutionPolicy Bypass -File "$Root\scripts\cardmarket-chrome-debug.ps1"
Start-Sleep -Seconds 4

if (-not (Test-Cdp)) {
  Write-Host ""
  Write-Error "Agent Chrome is not listening on port 9222. Close any stuck Chrome, then run npm run cardmarket:agent again."
  exit 1
}

Write-Host "Chrome CDP :9222 OK."

if (Test-Bridge) {
  Write-Host "Local bridge http://127.0.0.1:3847 OK."
  Write-Host ""
  Write-Host "Ready. Do not close this window — if Chrome closes, CDP stops and auto-fill fails."
  while ($true) {
    Start-Sleep -Seconds 30
    if (-not (Test-Cdp)) {
      Write-Warning "[cardmarket] CDP :9222 lost. Restart: npm run cardmarket:agent"
    }
    if (-not (Test-Bridge)) {
      Write-Warning "[cardmarket] Bridge :3847 lost. Restart: npm run cardmarket:local-bridge"
    }
  }
}

Write-Host "Starting local bridge on http://127.0.0.1:3847 ..."
npm run cardmarket:local-bridge
