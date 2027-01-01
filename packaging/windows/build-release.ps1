param(
    [string]$Version = "5.5.6"
)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
# `$root` is `Apps/Fusely/Source Code`; the release folder sits beside it.
$fuselyRoot = Split-Path -Parent $root
$releases = Join-Path $fuselyRoot "Releases"
$out = Join-Path $releases $Version
$numericVersion = ($Version -replace '-.*$', '')
# Inno Setup 6: a per-user install, or the all-users one.
$iscc = $null
foreach ($candidate in @(
    (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe"),
    (Join-Path $env:ProgramFiles "Inno Setup 6\ISCC.exe"),
    (Join-Path ${env:ProgramFiles(x86)} "Inno Setup 6\ISCC.exe")
)) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { $iscc = $candidate; break }
}
if (!$iscc) { throw "ISCC not found. Install Inno Setup 6 first." }

# The MSVC or the GNU build of the Rust workspace.
$releaseDir = $null
foreach ($candidate in @(
    (Join-Path $root "target\x86_64-pc-windows-msvc\release"),
    (Join-Path $root "target\x86_64-pc-windows-gnu\release"),
    (Join-Path $root "target\release")
)) {
    if (Test-Path (Join-Path $candidate "fusely.exe")) { $releaseDir = $candidate; break }
}
if (!$releaseDir) { throw "fusely.exe not found: build the app first." }
$appExe = Join-Path $releaseDir "fusely.exe"
$hostCandidates = @(Get-ChildItem -Path (Join-Path $root "app\src-tauri\binaries") -Filter "fusely-native-host-*.exe" -ErrorAction SilentlyContinue)
$hostExe = if ($hostCandidates.Count -gt 0) { $hostCandidates[0].FullName } else { Join-Path $releaseDir "fusely-native-host.exe" }
# The Setup downloads WebView2 from Microsoft at install time, so no 300 MB offline
# installer goes into the payload.
foreach ($f in @($appExe, $hostExe)) {
    if (!(Test-Path -LiteralPath $f)) { throw "Missing build input: $f" }
}

$payload = Join-Path $root "packaging\out\payload-$Version"
Remove-Item -Recurse -Force $payload -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $payload | Out-Null
Copy-Item -LiteralPath $appExe (Join-Path $payload "fusely.exe")
Copy-Item -LiteralPath $hostExe (Join-Path $payload "fusely-native-host.exe")
# The GNU build loads WebView2 from this DLL; the MSVC build has it inside fusely.exe.
$webview2Loader = Join-Path $releaseDir "WebView2Loader.dll"
if (Test-Path -LiteralPath $webview2Loader) { Copy-Item -LiteralPath $webview2Loader (Join-Path $payload "WebView2Loader.dll") }
Copy-Item -LiteralPath (Join-Path $root "app\src-tauri\icons\icon.ico") (Join-Path $payload "fusely.ico")
Copy-Item -LiteralPath (Join-Path $root "LICENSE") $payload
Copy-Item -LiteralPath (Join-Path $root "THIRD_PARTY.md") $payload
Copy-Item -Recurse -Force (Join-Path $root "extension\build\chromium") (Join-Path $payload "extension\chromium")
Copy-Item -Recurse -Force (Join-Path $root "extension\build\firefox") (Join-Path $payload "extension\firefox")
Copy-Item -LiteralPath (Join-Path $root "packaging\windows\README-extension.txt") (Join-Path $payload "README-extension.txt")
# The video tools (yt-dlp, Deno, FFmpeg) ship in the Setup so a fresh install can download
# videos at once. Staged from packaging\windows\tools when present, else from this PC's
# already-downloaded tools folder.
$toolsSrc = Join-Path $root "packaging\windows\tools"
if (!(Test-Path -LiteralPath $toolsSrc)) { $toolsSrc = Join-Path $env:APPDATA "Fusely\tools" }
if (Test-Path -LiteralPath $toolsSrc) {
    $toolsDst = Join-Path $payload "tools"
    New-Item -ItemType Directory -Force $toolsDst | Out-Null
    Copy-Item -Path (Join-Path $toolsSrc "*") -Destination $toolsDst -Recurse -Force
} else {
    Write-Warning "No video tools to bundle (looked in $toolsSrc); the Setup will download them on first use."
}

New-Item -ItemType Directory -Force $out | Out-Null
$iss = Join-Path $root "packaging\windows\fusely.iss"

# Remove the earlier build of this same version so the builder does not refuse.
foreach ($n in @("Fusely-$Version-x64-Setup.exe", "Fusely-$numericVersion-x64-Setup.exe", "Fusely-$Version-x64-Update.exe", "Fusely-$numericVersion-x64-Update.exe", "Fusely-$Version-chromium.zip", "Fusely-$Version-firefox.zip", "SHA256.txt")) {
    $p = Join-Path $out $n
    if (Test-Path -LiteralPath $p) { Remove-Item -Force -LiteralPath $p }
}

Write-Host "=== Building Setup ==="
& $iscc "/Q" "/DPayloadDir=$payload" "/DAppVersion=$numericVersion" "/O$out" "/FFusely-$Version-x64-Setup" $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC Setup failed with code $LASTEXITCODE" }

# The update installer: the same program without the video tools. The app downloads
# this one (about 17 MB) for its silent update; the tools stay as installed.
Write-Host "=== Building Update installer (no tools) ==="
$updatePayload = Join-Path $root "packaging\out\payload-update-$Version"
Remove-Item -Recurse -Force $updatePayload -ErrorAction SilentlyContinue
Copy-Item -Recurse -Force $payload $updatePayload
Remove-Item -Recurse -Force (Join-Path $updatePayload "tools") -ErrorAction SilentlyContinue
& $iscc "/Q" "/DPayloadDir=$updatePayload" "/DAppVersion=$numericVersion" "/DUpdateOnly=1" "/O$out" "/FFusely-$Version-x64-Update" $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC Update failed with code $LASTEXITCODE" }

Write-Host "=== Copying extension zips ==="
Copy-Item -Force -LiteralPath (Join-Path $root "extension\build\fusely-chromium.zip") (Join-Path $out "Fusely-$Version-chromium.zip")
Copy-Item -Force -LiteralPath (Join-Path $root "extension\build\fusely-firefox.zip") (Join-Path $out "Fusely-$Version-firefox.zip")

Write-Host "=== Writing SHA256.txt ==="
$names = @("Fusely-$Version-chromium.zip", "Fusely-$Version-firefox.zip", "Fusely-$Version-x64-Setup.exe", "Fusely-$Version-x64-Update.exe")
$lines = foreach ($n in $names) {
    $h = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $out $n)).Hash.ToUpperInvariant()
    "$h  $n"
}
Set-Content -LiteralPath (Join-Path $out "SHA256.txt") -Value $lines -Encoding ascii

Write-Host "=== Done ==="
Get-ChildItem -LiteralPath $out | Select-Object Name, Length | Format-Table -AutoSize
