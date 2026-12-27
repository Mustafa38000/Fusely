param(
    [string]$Version = "5.5.0"
)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$sourceRoot = Split-Path -Parent $root
$fuselyRoot = Split-Path -Parent $sourceRoot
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
$webview2 = Join-Path $fuselyRoot "Dependencies\4.0.0\Windows\MicrosoftEdgeWebView2RuntimeInstallerX64.exe"
foreach ($f in @($appExe, $hostExe, $webview2)) {
    if (!(Test-Path -LiteralPath $f)) { throw "Missing build input: $f" }
}

$payload = Join-Path $root "packaging\out\payload-$Version"
Remove-Item -Recurse -Force $payload -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $payload | Out-Null
Copy-Item -LiteralPath $appExe (Join-Path $payload "fusely.exe")
Copy-Item -LiteralPath $hostExe (Join-Path $payload "fusely-native-host.exe")
# The GNU build loads WebView2 from this DLL; the MSVC build does not make one.
$webview2Loader = Join-Path $releaseDir "WebView2Loader.dll"
$hasLoader = Test-Path -LiteralPath $webview2Loader
if ($hasLoader) { Copy-Item -LiteralPath $webview2Loader (Join-Path $payload "WebView2Loader.dll") }
Copy-Item -LiteralPath (Join-Path $root "app\src-tauri\icons\icon.ico") (Join-Path $payload "fusely.ico")
Copy-Item -LiteralPath (Join-Path $root "LICENSE") $payload
Copy-Item -LiteralPath (Join-Path $root "THIRD_PARTY.md") $payload
Copy-Item -LiteralPath $webview2 $payload
Copy-Item -Recurse -Force (Join-Path $root "extension\build\chromium") (Join-Path $payload "extension\chromium")
Copy-Item -Recurse -Force (Join-Path $root "extension\build\firefox") (Join-Path $payload "extension\firefox")
Copy-Item -LiteralPath (Join-Path $root "packaging\windows\README-extension.txt") (Join-Path $payload "README-extension.txt")

New-Item -ItemType Directory -Force $out | Out-Null
$iss = Join-Path $root "packaging\windows\fusely.iss"

# Remove the earlier build of this same version so the builder does not refuse.
foreach ($n in @("Fusely-$Version-x64-Setup.exe", "Fusely-$Version-x64-Update.exe", "Fusely-$numericVersion-x64-Update.exe", "Fusely-$Version-chromium.zip", "Fusely-$Version-firefox.zip", "SHA256.txt")) {
    $p = Join-Path $out $n
    if (Test-Path -LiteralPath $p) { Remove-Item -Force -LiteralPath $p }
}

Write-Host "=== Building Setup ==="
$defines = @("/Q")
if ($hasLoader) { $defines += "/DHasWebView2Loader" }
& $iscc @defines "/DPayloadDir=$payload" "/DAppVersion=$numericVersion" "/O$out" "/FFusely-$Version-x64-Setup" $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC Setup failed with code $LASTEXITCODE" }

Write-Host "=== Building Update ==="
& (Join-Path $root "packaging\windows\build-update.ps1") -App (Join-Path $payload "fusely.exe") -Version $numericVersion -InnoCompiler $iscc -OutputDirectory $out -HasWebView2Loader:$hasLoader
$oldUpdate = Join-Path $out "Fusely-$numericVersion-x64-Update.exe"
$newUpdate = Join-Path $out "Fusely-$Version-x64-Update.exe"
if (Test-Path -LiteralPath $oldUpdate) { Move-Item -Force -LiteralPath $oldUpdate -Destination $newUpdate }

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
