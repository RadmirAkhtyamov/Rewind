param(
    [Parameter(Mandatory)][string]$ArtifactDirectory,
    [string]$PreviousPackage
)
$ErrorActionPreference = 'Stop'
$directory = (Resolve-Path -LiteralPath $ArtifactDirectory).Path
$manifest = Get-Content -LiteralPath (Join-Path $directory 'artifacts.json') -Raw | ConvertFrom-Json
if ($manifest.arch -ne 'x64') { throw 'Expected x64 package' }
$packagePattern = '^(Rewind|ARK-Rewind)-' + [regex]::Escape($manifest.version) + '-x64\.msi$'
$packages = @($manifest.files | Where-Object path -match $packagePattern)
if ($packages.Count -ne 1 -or $packages[0].path -notmatch $packagePattern) { throw 'Expected one MSI in the manifest' }
$productName = $Matches[1]
$package = [IO.Path]::Combine($directory, $packages[0].path)
$output = Join-Path (Get-Location).Path ('.test-installer-artifact-' + [Guid]::NewGuid().ToString('N'))
[void](New-Item -ItemType Directory -Path $output)
Write-Output $output

function Call-Msi($Object, [string]$Name, [string]$Kind, [object[]]$Arguments = @()) {
    $Object.GetType().InvokeMember($Name, $Kind, $null, $Object, $Arguments)
}
function Read-MsiRows($Database, [string]$Sql, [int]$Columns) {
    $view = Call-Msi $Database OpenView InvokeMethod @($Sql)
    $null = Call-Msi $view Execute InvokeMethod
    while ($row = Call-Msi $view Fetch InvokeMethod) {
        $items = @(for ($n = 1; $n -le $Columns; $n++) { Call-Msi $row StringData GetProperty @($n) })
        Write-Output -NoEnumerate $items
    }
    $null = Call-Msi $view Close InvokeMethod
}
function Require([bool]$Condition, [string]$Label) {
    if (-not $Condition) { throw "MSI: $Label" }
}

$installer = New-Object -ComObject WindowsInstaller.Installer
$db = Call-Msi $installer OpenDatabase InvokeMethod @($package, 0)
$properties = @{}
Read-MsiRows $db 'SELECT `Property`, `Value` FROM `Property`' 2 | ForEach-Object { $properties[$_[0]] = $_[1] }
Require ($properties.ProductVersion -eq $manifest.version) 'version'
Require ($properties.ProductName -ceq $productName) 'product branding'
Require (-not $properties.ALLUSERS) 'per-user context'
Require ($properties.MSIRESTARTMANAGERCONTROL -eq 'DisableShutdown') 'no application shutdown'
$summary = Call-Msi $installer SummaryInformation GetProperty @($package, 0)
$architecture = Call-Msi $summary Property GetProperty @(7)
$wordCount = Call-Msi $summary Property GetProperty @(15)
Require ($architecture -match '^x64;') "summary architecture $architecture"
Require (($wordCount -band 8) -ne 0) 'package can install without elevation'

$sequence = @{}
Read-MsiRows $db 'SELECT `Action`, `Sequence` FROM `InstallExecuteSequence`' 2 | ForEach-Object { $sequence[$_[0]] = [int]$_[1] }
Require ($sequence.WixCloseApplications -gt $sequence.CostFinalize -and $sequence.WixCloseApplications -lt $sequence.ArkInUse) 'running application detected before gate'
Require ($sequence.ArkInUse -lt $sequence.InstallValidate) 'running application gate before file handling'
if ($manifest.version -eq '0.8.0') {
    Require ($sequence.RemoveExistingProducts -gt $sequence.InstallInitialize -and $sequence.RemoveExistingProducts -lt $sequence.InstallFinalize) 'legacy upgrade inside rollback transaction'
} else {
    Require ($sequence.InstallExecute -gt $sequence.InstallInitialize -and $sequence.RemoveExistingProducts -gt $sequence.InstallExecute -and $sequence.RemoveExistingProducts -lt $sequence.InstallFinalize) 'replace previous product after payload installation inside rollback transaction'
}
$rules = @(Read-MsiRows $db 'SELECT `UpgradeCode`, `VersionMin`, `VersionMax`, `Attributes`, `ActionProperty` FROM `Upgrade`' 5)
Require ($rules.Count -eq 2) 'upgrade and downgrade rules'
Require (@($rules | Where-Object { $_[4] -eq 'WIX_DOWNGRADE_DETECTED' -and $_[1] -eq $manifest.version -and ([int]$_[3] -band 2) -eq 2 }).Count -eq 1) 'detect newer version'
Require (@($rules | Where-Object { $_[4] -eq 'WIX_UPGRADE_DETECTED' -and $_[2] -eq $manifest.version -and ([int]$_[3] -band 512) -eq 512 }).Count -eq 1) 'replace previous or same version'
if ($PreviousPackage) {
    $previousPath = (Resolve-Path -LiteralPath $PreviousPackage).Path
    $previousDb = Call-Msi $installer OpenDatabase InvokeMethod @($previousPath, 0)
    $family = @(Read-MsiRows $previousDb 'SELECT `UpgradeCode` FROM `Upgrade`' 1 | ForEach-Object { $_[0] } | Sort-Object -Unique)
    Require ($family.Count -eq 1 -and @($rules | Where-Object { $_[0] -ne $family[0] }).Count -eq 0) 'upgrade family matches previous MSI'

    function Get-ComponentsByFile($Database) {
        $components = @{}
        foreach ($row in (Read-MsiRows $Database 'SELECT `Component`, `ComponentId`, `KeyPath` FROM `Component`' 3)) {
            $components[$row[0]] = "$($row[1])/$($row[2])"
        }
        $byFile = @{}
        foreach ($row in (Read-MsiRows $Database 'SELECT `File`, `Component_` FROM `File`' 2)) {
            $byFile[$row[0]] = $components[$row[1]]
        }
        return $byFile
    }

    $oldComponents = Get-ComponentsByFile $previousDb
    $newComponents = Get-ComponentsByFile $db
    $shared = @($oldComponents.Keys | Where-Object { $newComponents.ContainsKey($_) })
    Require ($shared.Count -gt 0) 'shared files found for component identity comparison'
    $previousDirs = @(Read-MsiRows $previousDb 'SELECT `DefaultDir` FROM `Directory` WHERE `Directory` = ''ArkAppDir''' 1)
    if ($productName -eq 'Rewind' -and ($previousDirs[0][0] -split '\|')[-1] -eq 'ARK-Rewind') {
        $previousIds = @(Read-MsiRows $previousDb 'SELECT `ComponentId` FROM `Component`' 1 | ForEach-Object { $_[0] })
        $newIds = @(Read-MsiRows $db 'SELECT `ComponentId` FROM `Component`' 1 | ForEach-Object { $_[0] })
        Require (@($newIds | Where-Object { $_ -in $previousIds }).Count -eq 0) 'new install location has distinct component GUIDs'
    } else {
        foreach ($file in $shared) {
            Require ($oldComponents[$file] -eq $newComponents[$file]) "stable shared component and key path $file"
        }
    }
    "MSI UPGRADE FAMILY PASS $($family[0]) $($shared.Count) common file paths"
}
$dirs = @{}
Read-MsiRows $db 'SELECT `Directory`, `Directory_Parent`, `DefaultDir` FROM `Directory`' 3 | ForEach-Object { $dirs[$_[0]] = $_ }
Require ($dirs.ArkAppDir[1] -eq 'LocalAppDataFolder') 'program and roaming data paths are separate'
Require (($dirs.ArkAppDir[2] -split '\|')[-1] -ceq $productName) 'program directory branding'
$shortcut = @(Read-MsiRows $db 'SELECT `Name`, `Target` FROM `Shortcut` WHERE `Shortcut` = ''ArkShortcut''' 2)
Require ($shortcut.Count -eq 1 -and ($shortcut[0][0] -split '\|')[-1] -ceq $productName -and
    $shortcut[0][1] -ceq "[ArkAppDir]$productName.exe") 'Start menu shortcut branding'

$cabinets = @(Read-MsiRows $db 'SELECT `Cabinet` FROM `Media`' 1)
Require ($cabinets.Count -ge 1) 'embedded cabinets'
# Use Windows Installer's read-only API to extract the embedded stream. This never runs an installation.
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
public static class ArkMsiCabinet {
    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    private static extern uint MsiOpenDatabase(string name, IntPtr mode, out uint db);
    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    private static extern uint MsiDatabaseOpenView(uint db, string query, out uint view);
    [DllImport("msi.dll")]
    private static extern uint MsiViewExecute(uint view, uint record);
    [DllImport("msi.dll")]
    private static extern uint MsiViewFetch(uint view, out uint record);
    [DllImport("msi.dll")]
    private static extern uint MsiRecordReadStream(uint record, uint field, byte[] bytes, ref uint count);
    [DllImport("msi.dll")]
    private static extern uint MsiCloseHandle(uint handle);
    private static void Check(uint code) {
        if (code != 0) throw new InvalidOperationException("Windows Installer error " + code);
    }
    public static void Read(string file, string cabinet, string output) {
        uint db = 0, view = 0, row = 0;
        try {
            Check(MsiOpenDatabase(file, IntPtr.Zero, out db));
            Check(MsiDatabaseOpenView(db, "SELECT `Data` FROM `_Streams` WHERE `Name`='" + cabinet + "'", out view));
            Check(MsiViewExecute(view, 0));
            Check(MsiViewFetch(view, out row));
            using (var stream = new FileStream(output, FileMode.CreateNew)) {
                var bytes = new byte[1024 * 1024];
                while (true) {
                    uint count = (uint)bytes.Length;
                    Check(MsiRecordReadStream(row, 1, bytes, ref count));
                    if (count == 0) break;
                    stream.Write(bytes, 0, (int)count);
                }
            }
        } finally {
            if (row != 0) MsiCloseHandle(row);
            if (view != 0) MsiCloseHandle(view);
            if (db != 0) MsiCloseHandle(db);
        }
    }
}
'@
$expanded = Join-Path $output 'cabinet'
[void](New-Item -ItemType Directory -Path $expanded)
foreach ($row in $cabinets) {
    Require ($row[0] -match '^#[a-zA-Z0-9][a-zA-Z0-9._-]+\.cab$') 'embedded cabinet name'
    $name = $row[0].Substring(1)
    $cab = Join-Path $output $name
    [ArkMsiCabinet]::Read($package, $name, $cab)
    & (Join-Path $env:SystemRoot 'System32/expand.exe') '-R' '-F:*' $cab $expanded *> (Join-Path $output ($name + '.log'))
    Require ($LASTEXITCODE -eq 0) "expand $name"
}
$fileRows = @(Read-MsiRows $db 'SELECT `File`, `FileName`, `FileSize` FROM `File`' 3)
$records = @{}
foreach ($record in $fileRows) { $records[$record[0]] = $record }
Require ($records.Count -eq $manifest.files.Count - 1) 'MSI contains exactly the unpacked files'
Require (@(Get-ChildItem -LiteralPath $expanded -File).Count -eq $records.Count) 'cabinet file count'
foreach ($item in $manifest.files) {
    $file = Join-Path $directory $item.path
    Require ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ieq $item.sha256) "manifest hash $($item.path)"
    Require ((Get-Item -LiteralPath $file).Length -eq $item.bytes) "manifest size $($item.path)"
    if (-not $item.path.StartsWith('win-unpacked/')) { continue }
    $relative = $item.path.Substring('win-unpacked/'.Length).Replace('/', '\')
    $data = [Text.Encoding]::UTF8.GetBytes($relative)
    $fileId = 'f' + [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($data)).Substring(0,40).ToLowerInvariant()
    $record = $records[$fileId]
    Require ($null -ne $record -and ($record[1] -split '\|')[-1] -eq [IO.Path]::GetFileName($relative)) "file table $relative"
    Require ([long]$record[2] -eq $item.bytes) "file table size $relative"
    $extracted = Join-Path $expanded $fileId
    Require ((Get-FileHash -LiteralPath $extracted -Algorithm SHA256).Hash -ieq $item.sha256) "cabinet hash $relative"
}
"MSI ARTIFACT PASS $($manifest.version) $($records.Count) files $architecture $($properties.ProductCode)"
