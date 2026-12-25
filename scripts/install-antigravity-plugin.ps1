$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$srcPlugin = Join-Path $root 'plugin'
$srcExe = Join-Path $srcPlugin 'bin\agent-trace-viewer.exe'
$dstPlugin = Join-Path $env:USERPROFILE '.gemini\config\plugins\agent-trace-viewer'

if (-not (Test-Path $srcExe)) {
    Write-Host '==> Plugin binary not found, running build.ps1 first...' -ForegroundColor Yellow
    & (Join-Path $PSScriptRoot 'build.ps1')
}

New-Item -ItemType Directory -Force -Path $dstPlugin | Out-Null
Copy-Item -Recurse -Force -Path (Join-Path $srcPlugin '*') -Destination $dstPlugin

Write-Host '==> Installed Antigravity plugin to:' -ForegroundColor Green
Write-Host "    $dstPlugin"
Write-Host 'Next steps:'
Write-Host '  1. Antigravity will auto-discover the plugin (refresh MCP Servers or restart if it was already open).'
Write-Host '  2. Open "Agent Trace" from the side pane "+" menu or the left sidebar, or ask the agent to open Agent Trace Viewer.'
