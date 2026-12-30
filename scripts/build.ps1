$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$webDir = Join-Path $root 'web'
$binDir = Join-Path $root 'bin'
$pluginBinDir = Join-Path $root 'plugin\bin'
$ensoPluginDir = Join-Path $root 'enso-plugin'
$orcaPluginDir = Join-Path $root 'orca-plugin'

New-Item -ItemType Directory -Force -Path $binDir, $pluginBinDir, $ensoPluginDir, $orcaPluginDir | Out-Null

Write-Host '==> Building single-file web UI...' -ForegroundColor Cyan
Push-Location $webDir
try {
    if (Test-Path 'package-lock.json') {
        npm ci
    } else {
        npm install
    }
    if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

Write-Host '==> Building Go binary...' -ForegroundColor Cyan
Push-Location $root
try {
    go build -trimpath -o (Join-Path $binDir 'agent-trace-viewer.exe') ./cmd/agent-trace-viewer
    if ($LASTEXITCODE -ne 0) { throw "go build failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

Copy-Item -Force -Path (Join-Path $root 'internal\webui\dist\index.html') -Destination (Join-Path $ensoPluginDir 'view.html')
Copy-Item -Force -Path (Join-Path $root 'internal\webui\dist\index.html') -Destination (Join-Path $orcaPluginDir 'panel.html')
Copy-Item -Force -Path (Join-Path $binDir 'agent-trace-viewer.exe') -Destination (Join-Path $pluginBinDir 'agent-trace-viewer.exe')
Write-Host '==> Done! Built:' -ForegroundColor Green
Write-Host "    $(Join-Path $binDir 'agent-trace-viewer.exe')"
Write-Host "    $(Join-Path $pluginBinDir 'agent-trace-viewer.exe')"
Write-Host "    $(Join-Path $ensoPluginDir 'view.html')"
Write-Host "    $(Join-Path $orcaPluginDir 'panel.html')"
