[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string]$App,
    [Parameter(Mandatory)] [string]$Version,
    [Parameter(Mandatory)] [string]$InnoCompiler,
    [Parameter(Mandatory)]     [string]$OutputDirectory,
    [string]$InnoExtract,
    [switch]$HasWebView2Loader
)

$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$') {
    throw 'Enter a three-part Fusely version, such as 1.3.2.'
}
$appFile = Get-Item -LiteralPath $App
$compiler = (Get-Item -LiteralPath $InnoCompiler).FullName
$recipe = Join-Path $PSScriptRoot 'fusely.iss'
if (!(Test-Path -LiteralPath $OutputDirectory -PathType Container)) {
    New-Item -ItemType Directory -Path $OutputDirectory | Out-Null
}
$output = (Resolve-Path -LiteralPath $OutputDirectory).Path
$filename = "Fusely-$Version-x64-Update.exe"
if (Test-Path -LiteralPath (Join-Path $output $filename)) {
    throw 'An update package already exists at the selected output path.'
}
if ($appFile.VersionInfo.ProductName.Trim() -ne 'Fusely') {
    throw 'Choose a Fusely application or setup executable.'
}

$scratch = Join-Path ([System.IO.Path]::GetTempPath()) ('fusely-update-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch | Out-Null
try {
    $payload = $appFile.DirectoryName
    if ($appFile.Name -ine 'fusely.exe') {
        if (!$InnoExtract) {
            throw 'Provide an Inno Extract executable for a full setup EXE, or select fusely.exe from the release payload.'
        }
        $extractor = (Get-Item -LiteralPath $InnoExtract).FullName
        & $extractor --extract --output-dir $scratch $appFile.FullName
        if ($LASTEXITCODE -ne 0) { throw 'Could not extract the setup. Check extractor support for this Inno Setup version.' }
        $payload = Join-Path $scratch 'app'
        Add-Type -AssemblyName System.Drawing
        $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($appFile.FullName)
        $stream = [IO.File]::Create((Join-Path $payload 'fusely.ico'))
        try { $icon.Save($stream) } finally { $stream.Dispose(); $icon.Dispose() }
    }

    if ($HasWebView2Loader -and !(Test-Path -LiteralPath (Join-Path $payload 'WebView2Loader.dll') -PathType Leaf)) {
        throw 'The Fusely release payload is missing WebView2Loader.dll.'
    }
    foreach ($file in 'fusely.exe','fusely-native-host.exe','fusely.ico','LICENSE','THIRD_PARTY.md','extension/chromium/manifest.json','extension/firefox/manifest.json') {
        if (!(Test-Path -LiteralPath (Join-Path $payload $file) -PathType Leaf)) {
            throw "The Fusely release payload is missing $file."
        }
    }
    $defines = @('/Q', '/DThinUpdate')
    if ($HasWebView2Loader) { $defines += '/DHasWebView2Loader' }
    & $compiler @defines "/DPayloadDir=$payload" "/DAppVersion=$Version" "/O$output" "/FFusely-$Version-x64-Update" $recipe
    if ($LASTEXITCODE -ne 0) { throw "Inno Setup exited with code $LASTEXITCODE." }
    $built = Get-Item -LiteralPath (Join-Path $output $filename)
    if ($built.VersionInfo.FileDescription.Trim() -ne 'Fusely Update Setup') {
        throw 'The compiler output does not identify itself as a Fusely update package.'
    }
    $built
} finally {
    $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
    $scratchPath = [IO.Path]::GetFullPath($scratch)
    if ($scratchPath.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase)) {
        Remove-Item -LiteralPath $scratchPath -Force -Recurse
    }
}
