# Fallback when Cardmarket does not accept the server: run the queue worker on this PC, started
# automatically at Windows logon (no window to keep open, no browser extension).
#
#   powershell -ExecutionPolicy Bypass -File scripts\cardmarket-worker-autostart.ps1 -Install
#   powershell -ExecutionPolicy Bypass -File scripts\cardmarket-worker-autostart.ps1 -Remove
#
# Needs FULFILLMENT_SCRIPT_KEY and PULLFORGE_URL=https://pack-attack.de in .env.local.
# Stop the worker on the server first (pm2 stop cardmarket-worker) — only one worker may run.
param(
  [switch]$Install,
  [switch]$Remove
)

$TaskName = "Pullforge Cardmarket Worker"
$Root = Split-Path -Parent $PSScriptRoot

if ($Remove) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed scheduled task '$TaskName'."
  exit 0
}

if (-not $Install) {
  Write-Host "Use -Install to start the worker at logon, or -Remove to undo it."
  exit 0
}

$logDir = Join-Path $Root ".cardmarket"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir "worker.log"

# Restart the worker if it ever exits; append its output to .cardmarket\worker.log.
$loop = "Set-Location -LiteralPath '$Root'; while (`$true) { npm run cardmarket:worker *>> '$log'; Start-Sleep -Seconds 15 }"
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$loop`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero)

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "Installed and started '$TaskName'. Log: $log"
Write-Host "Sign in to Cardmarket once in the Chrome window it opens (profile .cardmarket\chrome-mkm-profile)."
