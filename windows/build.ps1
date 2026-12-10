# Builds the native Windows app (WinUI 3): the Rust core as DLL, then the .NET project.
# Usage: powershell -File windows\build.ps1 [-Configuration Release] [-Platform x64|ARM64] [-Publish]
param(
    [string]$Configuration = "Release",
    [string]$Platform = "x64",
    [switch]$Publish
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    $env:RUSTFLAGS = "-C target-feature=+crt-static"
    cargo build -p ironnote-ffi --release
    if ($LASTEXITCODE -ne 0) { throw "cargo build failed" }

    $proj = Join-Path $PSScriptRoot "IronNote\IronNote.csproj"
    $rid = if ($Platform -eq "ARM64") { "win-arm64" } else { "win-x64" }
    if ($Publish) {
        $out = Join-Path $root "target\winui-publish\$rid"
        dotnet publish $proj -c $Configuration -p:Platform=$Platform -r $rid -o $out
        if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed" }
        Write-Host "Published to $out"
    } else {
        dotnet build $proj -c $Configuration -p:Platform=$Platform -r $rid
        if ($LASTEXITCODE -ne 0) { throw "dotnet build failed" }
    }
} finally { Pop-Location }
