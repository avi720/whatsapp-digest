# Registers the native messaging host with Edge, Chrome and Brave for the current user (no admin needed).
# Run again after moving the folder or reinstalling Node / Claude Code.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$hostDir = Join-Path $root 'host'
$name = 'com.whatsapp_digest.host'
$utf8 = New-Object System.Text.UTF8Encoding($false)

$node = (Get-Command node -ErrorAction Stop).Source
$claude = (Get-Command claude -ErrorAction Stop).Source
$extId = (Get-Content (Join-Path $root 'extension-key.json') -Raw | ConvertFrom-Json).id

[IO.File]::WriteAllText((Join-Path $hostDir 'config.json'), (@{ claudePath = $claude } | ConvertTo-Json), $utf8)

$bat = "@echo off`r`n`"$node`" `"%~dp0host.js`" %*`r`n"
[IO.File]::WriteAllText((Join-Path $hostDir 'run-host.bat'), $bat, $utf8)

$manifestPath = Join-Path $hostDir "$name.json"
$manifest = [ordered]@{
  name            = $name
  description     = 'WhatsApp Digest: runs Claude Code locally'
  path            = (Join-Path $hostDir 'run-host.bat')
  type            = 'stdio'
  allowed_origins = @("chrome-extension://$extId/")
}
[IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json), $utf8)

# Edge, Chrome and Brave each look under their own key; registering all three is harmless.
$browsers = @('Microsoft\Edge', 'Google\Chrome', 'BraveSoftware\Brave-Browser')
foreach ($b in $browsers) {
  $key = "HKCU:\Software\$b\NativeMessagingHosts\$name"
  New-Item -Path $key -Force | Out-Null
  Set-ItemProperty -Path $key -Name '(default)' -Value $manifestPath
}

Write-Host "Node:         $node"
Write-Host "Claude Code:  $claude"
Write-Host "Extension ID: $extId"
Write-Host "Host registered for: $($browsers -join ', ')"
