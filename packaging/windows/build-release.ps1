param(
    [string]$Version = "5.3.2"
)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$sourceRoot = Split-Path -Parent $root
$fuselyRoot = Split-Path -Parent $sourceRoot
$releases = Join-Path $fuselyRoot "Releases"
$out = Join-Path $releases $Version
$numericVersion = ($Version -replace '-.*$', '')
$iscc = Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe"
if (!(Test-Path -LiteralPath $iscc)) { throw "ISCC not found at $iscc" }

$releaseDir = Join-Path $root "target\x86_64-pc-windows-msvc\release"
if (!(Test-Path (Join-Path $releaseDir "fusely.exe"))) { $releaseDir = Join-Path $root "target\release" }
$appExe = Join-Path $releaseDir "fusely.exe"
$hostExe = Join-Path $root "app\src-tauri\binaries\fusely-native-host-x86_64-pc-windows-msvc.exe"
if (!(Test-Path -LiteralPath $hostExe)) { $hostExe = Join-Path $releaseDir "fusely-native-host.exe" }
$webview2 = Join-Path $fuselyRoot "Dependencies\4.0.0\Windows\MicrosoftEdgeWebView2RuntimeInstallerX64.exe"
foreach ($f in @($appExe, $hostExe, $webview2)) {
    if (!(Test-Path -LiteralPath $f)) { throw "Missing build input: $f" }
}

$payload = Join-Path $root "packaging\out\payload-$Version"
Remove-Item -Recurse -Force $payload -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $payload | Out-Null
Copy-Item -LiteralPath $appExe (Join-Path $payload "fusely.exe")
Copy-Item -LiteralPath $hostExe (Join-Path $payload "fusely-native-host.exe")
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
& $iscc "/Q" "/DPayloadDir=$payload" "/DAppVersion=$numericVersion" "/O$out" "/FFusely-$Version-x64-Setup" $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC Setup failed with code $LASTEXITCODE" }

Write-Host "=== Building Update ==="
& (Join-Path $root "packaging\windows\build-update.ps1") -App (Join-Path $payload "fusely.exe") -Version $numericVersion -InnoCompiler $iscc -OutputDirectory $out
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
