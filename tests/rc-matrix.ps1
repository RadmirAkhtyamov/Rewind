param([Parameter(Mandatory)][string]$LogDirectory)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
Set-Location (Join-Path $PSScriptRoot '..')
$log = (Resolve-Path -LiteralPath $LogDirectory).Path
$node = (Get-Command node.exe).Source
$npm = (Get-Command npm.cmd).Source
$ffmpeg = (Resolve-Path ($env:ARK_TEST_FFMPEG_DIR ?? '.test-tools/node_modules/@ffmpeg-installer/win32-x64')).Path
$ffprobe = (Resolve-Path ($env:ARK_TEST_FFPROBE_DIR ?? '.test-tools/node_modules/@ffprobe-installer/win32-x64')).Path
$env:Path = "$ffmpeg;$ffprobe;$env:Path"
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$env:AUDIT_LOG_SUFFIX = $version + '-' + (Split-Path $log -Leaf)
$checks = Join-Path $log 'checks.log'
$failed = [System.Collections.Generic.List[string]]::new()
$exe = (Get-Content release/latest.txt -Raw).Trim()
if ($exe -notmatch ('[/\\]' + [regex]::Escape($version) + '-[a-zA-Z0-9]+[/\\]win-unpacked[/\\]Rewind\.exe$')) {
    throw "Expected packed Rewind $version in release/latest.txt: $exe"
}
"EXE $((Resolve-Path -LiteralPath $exe).Path)" | Set-Content -LiteralPath $checks -Encoding utf8

function Run-Check([string]$Name, [string]$Program, [string[]]$Arguments) {
    $file = Join-Path $log "$Name.log"
    & $Program @Arguments *> $file
    $code = $LASTEXITCODE
    $result = "$Name exit=$code $([DateTimeOffset]::Now.ToString('o'))"
    Add-Content -LiteralPath $checks -Value $result -Encoding utf8
    Write-Host $result
    if ($code -ne 0) { $failed.Add($Name) }
    return ($code -eq 0)
}
function Test-Npm([string]$Name, [string]$Task) { Run-Check $Name $npm @('run', $Task) }
function Test-Node([string]$Name, [string[]]$Arguments) { Run-Check $Name $node $Arguments }
function Test-PathFromLog([string]$Name, [string]$Prefix) {
    $found = Get-Content -LiteralPath (Join-Path $log "$Name.log") | Where-Object {
        $_.StartsWith((Join-Path (Get-Location).Path $Prefix))
    } | Select-Object -First 1
    if (-not $found -or -not (Test-Path -LiteralPath $found -PathType Container)) {
        throw "Test output missing for $Name"
    }
    return $found
}
function Localize-OldLog([string]$Source, [string]$Name) {
    $entry = Get-Content -LiteralPath $Source | Where-Object { $_ -match '^[A-Za-z]:[\\/].*[\\/]\.test-visual-\w+$' } | Select-Object -First 1
    if (-not $entry) { throw "Missing capture fixture in $Source" }
    $fixture = (Resolve-Path -LiteralPath (Split-Path $entry -Leaf)).Path
    $dest = Join-Path $log $Name
    $fixture | Set-Content -LiteralPath $dest -Encoding utf8
    return $dest
}

[void](Test-Npm ui test:ui)
if (Test-Path release/win-unpacked/ARK-Rewind.exe) { [void](Test-Npm upgrade test:upgrade) }
[void](Test-Npm machine test:machine)
if (Test-Npm capture test:capture) { [void](Test-Npm visual test:visual) }
$branches = Test-Npm branches test:branches
[void](Test-Npm regression test:regression)
[void](Test-Npm safe-apply test:safe-apply)
[void](Test-Npm component test:component-restore)
[void](Test-Node security @('tests/security-ui.mjs'))

$env:STUDIO = '1'
try { $studio = Test-Npm studio-capture test:capture } finally { Remove-Item Env:STUDIO }
if ($studio) {
    if (Test-Npm studio test:studio) {
        [void](Test-Node playback @('tests/playback.mjs', (Test-PathFromLog studio '.test-studio-')))
    }
    $env:AUDIT = '1'
    try { [void](Test-Npm studio-audit test:studio) } finally { Remove-Item Env:AUDIT }
    $env:EXTRA = '1'
    try { [void](Test-Npm studio-extra test:studio) } finally { Remove-Item Env:EXTRA }
}
$audit = Test-Npm audit test:audit
if ($branches -and $audit) {
    Copy-Item -LiteralPath (Join-Path $log 'branches.log') -Destination ".test-branches$($env:AUDIT_LOG_SUFFIX).log"
    Copy-Item -LiteralPath (Join-Path $log 'audit.log') -Destination ".test-audit65$($env:AUDIT_LOG_SUFFIX).log"
    [void](Test-Node dashboard @('tests/dashboard.mjs'))
}
[void](Test-Node desktop @('tests/desktop.mjs'))
[void](Test-Node actions @('tests/actions.mjs'))
[void](Test-Node redesign @('tests/redesign.mjs'))
[void](Test-Node workspace @('tests/workspace.mjs'))
[void](Test-Npm ai-ui test:ai)
[void](Test-Node ai-flow @('tests/ai-flow.mjs'))
[void](Test-Npm ai-bench test:ai-bench)
[void](Test-Node manifests @('tests/manifests.mjs'))

$env:RECORD = '1'
try { $picker = Test-Npm picker test:picker } finally { Remove-Item Env:RECORD }
[void](Test-Npm picker-bench test:picker-bench)
$legacy70 = Localize-OldLog '.test-capture-final70.log' 'capture-fixture70.log'
$legacy71 = Localize-OldLog '.test-capture71.log' 'capture-fixture71.log'
if ($picker) {
    $pickerRoot = Test-PathFromLog picker '.test-picker-'
    [void](Test-Node picker-accuracy @('tests/picker-accuracy.mjs', $pickerRoot))
    [void](Test-Node picker-boundaries @('tests/picker-boundaries.mjs', $pickerRoot, $legacy70))
    $video = Get-ChildItem -LiteralPath $pickerRoot -Filter '*.mp4' -File | Select-Object -First 1
    if ($null -eq $video) { $failed.Add('picker-video') } else {
        [void](Run-Check picker-video-info (Join-Path $ffprobe 'ffprobe.exe') @('-v','error','-show_format','-show_streams',$video.FullName))
        [void](Run-Check picker-video-decode (Join-Path $ffmpeg 'ffmpeg.exe') @('-v','error','-xerror','-i',$video.FullName,'-f','null','-'))
    }
}
[void](Test-Node picker-legacy @('tests/picker-legacy.mjs', $legacy70, $legacy71))
[void](Test-Npm provider test:providers)
[void](Run-Check strict-types (Resolve-Path node_modules/.bin/tsc.cmd).Path @('--noEmit','--noUnusedParameters','--noUnusedLocals'))
[void](Run-Check format (Resolve-Path node_modules/.bin/prettier.cmd).Path @('--check','src','tests','scripts','package.json'))

Get-ChildItem -LiteralPath $log -Filter '*.log' | ForEach-Object {
    $name = $_.BaseName
    Get-Content -LiteralPath $_.FullName | Where-Object {
        $_.Contains((Join-Path (Get-Location).Path '.test-'))
    } | ForEach-Object { "$name $_" }
} | Set-Content -LiteralPath (Join-Path $log 'profiles.txt') -Encoding utf8
if ($failed.Count -gt 0) { throw "Failed: $($failed -join ', ')" }
