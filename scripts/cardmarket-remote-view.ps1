# Look at / use the Cardmarket Chrome that runs on the server (to sign in or pass the security check).
#
#   npm run cardmarket:remote-view
#
# Opens an SSH tunnel to the server and the remote view in your browser. The view is only reachable
# through this tunnel (nothing is exposed to the internet). Close this window to end the session.
param(
  [string]$Server = "root@82.165.66.236",
  [string]$KeyPath = "$env:USERPROFILE\.ssh\packattack-server",
  [int]$LocalPort = 6080
)

if (-not (Test-Path -LiteralPath $KeyPath)) {
  Write-Error "SSH key not found: $KeyPath"
  exit 1
}

$url = "http://localhost:$LocalPort/vnc.html?autoconnect=1&resize=scale"
Write-Host "Opening the Cardmarket browser on the server."
Write-Host "  1) A browser tab opens: $url"
Write-Host "  2) Pass the 'Verify you are human' check and/or sign in to Cardmarket there."
Write-Host "  3) Keep exactly one tab open in that Chrome. The worker continues by itself."
Write-Host "Close this window (or press Ctrl+C) when you are done."
Write-Host ""

# Open the tab a moment after the tunnel is up.
Start-Job -ScriptBlock {
  param($u)
  Start-Sleep -Seconds 4
  Start-Process $u
} -ArgumentList $url | Out-Null

ssh -i $KeyPath -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L "${LocalPort}:127.0.0.1:6080" $Server
