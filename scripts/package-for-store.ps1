# Builds a Chrome Web Store-ready ZIP.
#
# The Web Store rejects any manifest containing a "key" field (that field only
# applies to locally-loaded/self-hosted extensions, and is what pins this
# extension's ID for local dev + Google OAuth testing — see packages/chrome/src/manifest.json).
# This script builds normally, then strips "key" from a COPY of the manifest
# before zipping, so the real dist/ folder used for local unpacked loading is
# left untouched.

$root = Split-Path -Parent $PSScriptRoot
$chromeDir = Join-Path $root "packages\chrome"
$distPath = Join-Path $chromeDir "dist"
$tempPath = Join-Path $chromeDir ".store-build"

$manifestJson = Get-Content (Join-Path $distPath "manifest.json") -Raw | ConvertFrom-Json
$version = $manifestJson.version
$zipPath = Join-Path $chromeDir "semantic-search-for-telegram-web-store-v$version.zip"

if (Test-Path $tempPath) { Remove-Item $tempPath -Recurse -Force }
Copy-Item -Path $distPath -Destination $tempPath -Recurse

$manifestPath = Join-Path $tempPath "manifest.json"
$manifestContent = Get-Content $manifestPath -Raw
$stripped = $manifestContent -replace '(?m)^\s*"key":\s*"[^"]*",?\r?\n', ''
if ($stripped -eq $manifestContent) {
    Write-Warning "No 'key' field found to strip — manifest may already be store-ready, or the field format changed."
}
# Write plain UTF-8 without a BOM — Set-Content -Encoding utf8 on Windows
# PowerShell 5.1 adds a BOM, which some strict JSON validators reject.
[System.IO.File]::WriteAllText($manifestPath, $stripped, (New-Object System.Text.UTF8Encoding($false)))

if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path "$tempPath\*" -DestinationPath $zipPath

Remove-Item $tempPath -Recurse -Force

Write-Host "Store-ready package created: $zipPath"
