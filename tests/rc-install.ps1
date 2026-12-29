param(
    [Parameter(Mandatory)][string]$DisposableAccount,
    [Parameter(Mandatory)][string]$Candidate,
    [Parameter(Mandatory)][string]$Previous
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Set-Location (Join-Path $PSScriptRoot '..')
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if ($identity.Name -ine $DisposableAccount -or
    $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Use an explicitly named disposable standard Windows account' }
if (-not [Environment]::UserInteractive) { throw 'An interactive disposable session is needed for the cancellation check' }
$candidateMsi = (Resolve-Path -LiteralPath $Candidate).Path
$previousMsi = (Resolve-Path -LiteralPath $Previous).Path
$node = (Get-Command node.exe).Source
$msiexec = Join-Path $env:SystemRoot 'System32/msiexec.exe'
$work = Join-Path $env:TEMP ('ArkRc-' + [Guid]::NewGuid().ToString('N'))
[void](New-Item -ItemType Directory -Path $work)
$matrix = Join-Path $work 'matrix.log'
Write-Host $work
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber, OSArchitecture | Format-List | Out-File $matrix
Get-FileHash -LiteralPath @($candidateMsi, $previousMsi) -Algorithm SHA256 | Format-List | Out-File $matrix -Append

function Require([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}
function Read-MsiIdentity($Installer, [string]$Package) {
    $db = $Installer.GetType().InvokeMember('OpenDatabase', 'InvokeMethod', $null, $Installer, @($Package, 0))
    try {
        $sql = 'SELECT `Property`, `Value` FROM `Property`'
        $view = $db.GetType().InvokeMember('OpenView', 'InvokeMethod', $null, $db, @($sql))
        try {
            $null = $view.GetType().InvokeMember('Execute', 'InvokeMethod', $null, $view, $null)
            $properties = @{}
            while ($row = $view.GetType().InvokeMember('Fetch', 'InvokeMethod', $null, $view, $null)) {
                try {
                    $name = $row.GetType().InvokeMember('StringData', 'GetProperty', $null, $row, @(1))
                    $properties[$name] = $row.GetType().InvokeMember('StringData', 'GetProperty', $null, $row, @(2))
                } finally { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($row) }
            }
            Require ($properties.ProductName -cin @('Rewind', 'ARK-Rewind')) 'Unexpected product name'
            return @{ Name = $properties.ProductName; Code = $properties.ProductCode; Version = $properties.ProductVersion; BrandedUi = $properties.ARKBRANDEDUI -eq '1' }
        } finally { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($view) }
    } finally { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($db) }
}
function Verify-Payload([string]$Source) {
    $build = Split-Path (Split-Path $Source)
    $name = [IO.Path]::GetFileNameWithoutExtension($Source)
    $directory = Join-Path $env:LOCALAPPDATA $name
    $manifest = Get-Content -LiteralPath (Join-Path $build 'artifacts.json') -Raw | ConvertFrom-Json
    foreach ($entry in $manifest.files) {
        if (!$entry.path.StartsWith('win-unpacked/')) { continue }
        $relative = $entry.path.Substring('win-unpacked/'.Length)
        $installedFile = Join-Path $directory $relative
        Require ((Get-FileHash -LiteralPath $installedFile).Hash -eq $entry.sha256) "Installed file hash mismatch: $relative"
    }
    Require (Test-Path -LiteralPath (Join-Path $programs "$name.lnk") -PathType Leaf) 'Start menu shortcut absent'
}
function Msi([string]$Name, [string]$Operation, [string]$Package, [int]$Expected = 0, [string]$Extra = '') {
    $log = Join-Path $work "$Name.log"
    $args = "$Operation `"$Package`" /qn /norestart /l*v `"$log`" $Extra"
    $process = Start-Process -FilePath $msiexec -ArgumentList $args -PassThru -WindowStyle Hidden
    if (-not $process.WaitForExit(180000)) { throw "Installer timed out: $log" }
    "$Name exit=$($process.ExitCode) expected=$Expected" | Tee-Object -FilePath $matrix -Append
    Require ($process.ExitCode -eq $Expected) "Unexpected MSI exit code: $log"
}
function Profile([string]$Mode, [string]$Binary, [string]$Version, [string]$Name, [string]$ExpectedProfile = $profile) {
    & $node tests/installed-profile.mjs $Mode $Binary $Version $work $Name $ExpectedProfile *> (Join-Path $work "$Name.log")
    Require ($LASTEXITCODE -eq 0) "Profile check failed: $Name"
}
function File-Hashes([string]$Directory) {
    @(Get-ChildItem -LiteralPath $Directory -File -Recurse | Sort-Object FullName | ForEach-Object {
        [IO.Path]::GetRelativePath($Directory, $_.FullName) + ':' + (Get-FileHash -LiteralPath $_.FullName).Hash
    }) -join "`n"
}
function No-Install {
    foreach ($path in @($exe, $shortcut, $previousInstalled, $previousShortcut)) {
        Require (-not (Test-Path -LiteralPath $path)) "Application artifact was retained after removal: $path"
    }
}
function No-PreviousInstall {
    if ($candidateProduct.Name -ne $previousProduct.Name) {
        Require (-not (Test-Path -LiteralPath (Split-Path $previousInstalled))) 'Previous installation directory was retained'
        Require (-not (Test-Path -LiteralPath $previousShortcut)) 'Previous Start menu shortcut was retained'
    }
}
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class InstallerDialog {
    [StructLayout(LayoutKind.Sequential)]
    public struct Bounds {
        public int Left, Top, Right, Bottom;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string className, string title);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out int processId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr limit, StringBuilder text, uint flags, uint timeout, out IntPtr result);

    [DllImport("user32.dll")]
    private static extern bool IsWindowEnabled(IntPtr window);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr window);

    [DllImport("user32.dll")]
    private static extern int GetDlgCtrlID(IntPtr window);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr window, out Bounds bounds);

    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr window, IntPtr context, uint flags);

    [DllImport("user32.dll")]
    public static extern bool RedrawWindow(IntPtr window, IntPtr rect, IntPtr region, uint flags);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PostMessage(IntPtr window, uint message, IntPtr command, IntPtr control);

    public static IntPtr Find(int installerProcess, string title) {
        IntPtr dialog = IntPtr.Zero;
        while ((dialog = FindWindowEx(IntPtr.Zero, dialog, "MsiDialogCloseClass", title)) != IntPtr.Zero) {
            if (GetWindowThreadProcessId(dialog, out int owner) != 0 && owner == installerProcess && IsWindowVisible(dialog))
                return dialog;
        }
        return IntPtr.Zero;
    }

    public static IntPtr FindControl(IntPtr dialog, string className, string label) {
        IntPtr control = IntPtr.Zero;
        while ((control = FindWindowEx(dialog, control, className, null)) != IntPtr.Zero) {
            var text = new StringBuilder(256);
            const uint getText = 0x000D;
            const uint abortIfHung = 0x0002;
            if (SendMessageTimeout(control, getText, (IntPtr)text.Capacity, text, abortIfHung, 500, out _) != IntPtr.Zero &&
                text.ToString().Replace("&", "") == label && IsWindowEnabled(control) && IsWindowVisible(control))
                return control;
        }
        return IntPtr.Zero;
    }

    public static bool Press(IntPtr dialog, IntPtr button) {
        // WM_COMMAND with BN_CLICKED is the standard notification from a button to its dialog.
        const uint command = 0x0111;
        return PostMessage(dialog, command, (IntPtr)GetDlgCtrlID(button), button);
    }
}

public static class InstallerRegistration {
    [DllImport("msi.dll", CharSet = CharSet.Unicode)]
    public static extern int MsiQueryProductState(string productCode);
}
'@
$installer = New-Object -ComObject WindowsInstaller.Installer
$candidateProduct = Read-MsiIdentity $installer $candidateMsi
$previousProduct = Read-MsiIdentity $installer $previousMsi
$renamed = $candidateProduct.Name -ne $previousProduct.Name
$sameVersion = $candidateProduct.Version -eq $previousProduct.Version
Require (([version]$candidateProduct.Version -gt [version]$previousProduct.Version -or ($sameVersion -and $renamed)) -and
    $candidateProduct.Code -ne $previousProduct.Code) 'Expected two distinct products for the upgrade'
$product = $candidateProduct.Name
$priorProduct = $previousProduct.Name
$programs = [Environment]::GetFolderPath('Programs')
$profile = Join-Path $env:APPDATA $priorProduct
$freshProfile = Join-Path $env:APPDATA $product
$install = Join-Path $env:LOCALAPPDATA $product
$previousDirectory = Join-Path $env:LOCALAPPDATA $priorProduct
$exe = Join-Path $install "$product.exe"
$previousInstalled = Join-Path $previousDirectory "$priorProduct.exe"
$shortcut = Join-Path $programs "$product.lnk"
$previousShortcut = Join-Path $programs "$priorProduct.lnk"
$oldExe = Join-Path (Split-Path $previousMsi) "win-unpacked/$priorProduct.exe"
$rcExe = Join-Path (Split-Path $candidateMsi) "win-unpacked/$product.exe"
foreach ($path in @($profile, $freshProfile, $install, $previousDirectory, $shortcut, $previousShortcut)) {
    Require (-not (Test-Path -LiteralPath $path)) "Disposable account was not clean: $path"
}
function Verify-Registration([string]$Stage, [int]$CandidateState, [int]$PreviousState) {
    # 5 means installed for this user, 2 means installed for a different user, and -1 means unknown.
    $foundCandidate = [InstallerRegistration]::MsiQueryProductState($candidateProduct.Code)
    $foundPrevious = [InstallerRegistration]::MsiQueryProductState($previousProduct.Code)
    "$Stage registration candidate=$foundCandidate previous=$foundPrevious" | Tee-Object -FilePath $matrix -Append
    $matchesCandidate = $foundCandidate -eq $CandidateState -or ($CandidateState -eq -1 -and $foundCandidate -eq 2)
    $matchesPrevious = $foundPrevious -eq $PreviousState -or ($PreviousState -eq -1 -and $foundPrevious -eq 2)
    Require ($matchesCandidate -and $matchesPrevious) "Unexpected MSI product registration after $Stage"
}
function Find-Dialog([System.Diagnostics.Process]$Installer, [string]$Title, [string]$Button, [int]$Seconds = 30, [string]$CaptureProgress = '', [string]$ProgressLabel = '') {
    $timeout = [DateTime]::UtcNow.AddSeconds($Seconds)
    while ([DateTime]::UtcNow -lt $timeout) {
        if ($Installer.HasExited) { throw "Installer exited before $Title / $Button with code $($Installer.ExitCode)" }
        $window = [InstallerDialog]::Find($Installer.Id, $Title)
        if ($window -ne [IntPtr]::Zero) {
            $control = [InstallerDialog]::FindControl($window, 'Button', $Button)
            if ($control -ne [IntPtr]::Zero) { return @($window, $control) }
            if ($CaptureProgress -and [InstallerDialog]::FindControl($window, 'Static', $ProgressLabel) -ne [IntPtr]::Zero) {
                Save-Dialog $window $CaptureProgress
                $CaptureProgress = ''
            }
        }
        Start-Sleep -Milliseconds 150
    }
    throw "Installer control not found: $Title / $Button"
}
function Save-Dialog([IntPtr]$Window, [string]$Name) {
    # Redraw the transparent text controls as well as the window background.
    [void][InstallerDialog]::RedrawWindow($Window, [IntPtr]::Zero, [IntPtr]::Zero, 0x185)
    $bounds = [InstallerDialog+Bounds]::new()
    Require ([InstallerDialog]::GetWindowRect($Window, [ref]$bounds)) 'Could not determine installer window bounds'
    $bitmap = [Drawing.Bitmap]::new(($bounds.Right - $bounds.Left), ($bounds.Bottom - $bounds.Top))
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    try {
        $context = $graphics.GetHdc()
        try { Require ([InstallerDialog]::PrintWindow($Window, $context, 2)) 'Could not capture the installer window' }
        finally { $graphics.ReleaseHdc($context) }
        $bitmap.Save((Join-Path $work "$Name.png"), [Drawing.Imaging.ImageFormat]::Png)
    } finally { $graphics.Dispose(); $bitmap.Dispose() }
}
function Msi-Dialog([string]$Name, [string]$Button, [int]$Expected, [string]$ToggleLabel = '', [string]$Completion = '', [string]$Theme = 'dark', [string]$FinishMode = '') {
    $dialogLog = Join-Path $work "$Name.log"
    $extra = if ($candidateProduct.BrandedUi) { " ARKUILANG=en ARKUITHEME=$Theme" } else { '' }
    $process = Start-Process -FilePath $msiexec -ArgumentList "/i `"$candidateMsi`" /qf /norestart /l*v `"$dialogLog`"$extra" -PassThru
    $title = "$product $($candidateProduct.Version)"
    if ($ToggleLabel) {
        $window, $toggle = Find-Dialog $process $title $ToggleLabel
        Require ([InstallerDialog]::Press($window, $toggle)) "Could not press $ToggleLabel"
        if ($ToggleLabel -eq 'Light') { Find-Dialog $process $title 'Dark' | Out-Null }
    }
    $welcome, $control = Find-Dialog $process $title $Button
    if ($Name -eq 'clean') { Save-Dialog $welcome 'installer-welcome' }
    if ($candidateProduct.BrandedUi) {
        Save-Dialog $welcome "$Name-welcome"
        $finishTitle = $title
    } else { $finishTitle = "$product Setup" }
    Require ([InstallerDialog]::Press($welcome, $control)) "Could not press $Button"
    if (!$Completion) { $Completion = 'Finish' }
    $progressShot = if ($candidateProduct.BrandedUi -and $Expected -eq 0) { "$Name-progress" } else { '' }
    $progressLabel = if ($Completion -eq 'Закрыть') { 'Ход установки' } else { 'Installation progress' }
    $finishWindow, $finish = Find-Dialog $process $finishTitle $Completion 180 $progressShot $progressLabel
    try {
      if ($candidateProduct.BrandedUi) {
        Save-Dialog $finishWindow "$Name-completion"
        if ($FinishMode) {
            $ru = $Completion -eq 'Закрыть'
            $heading = if ($FinishMode -eq 'upgrade') {
                if ($ru) { "$product обновлён" } else { "$product is updated" }
            } else {
                if ($ru) { "$product установлен" } else { "$product is installed" }
            }
            $firstProject = if ($ru) { "Откройте $product и добавьте папку проекта." } else { 'Open the app and add the folder for your first project.' }
            $body = switch ($FinishMode) {
                upgrade { if ($ru) { "Откройте $product, чтобы продолжить работу с проектами." } else { "Open $product to continue working with your projects." } }
                reinstall { if ($ru) { "Откройте $product здесь или через меню «Пуск»." } else { "Open $product from here or from the Start menu." } }
                clean { $firstProject }
            }
            foreach ($label in @($heading, $body)) {
                Require ([InstallerDialog]::FindControl($finishWindow, 'Static', $label) -ne [IntPtr]::Zero) "Missing finish text in $Name / $Theme : $label"
            }
            if ($FinishMode -ne 'clean') {
                Require ([InstallerDialog]::FindControl($finishWindow, 'Static', $firstProject) -eq [IntPtr]::Zero) "First-project instruction shown in $Name"
            }
            "$Name finish=$FinishMode ru=$ru theme=$Theme switch=$ToggleLabel" | Tee-Object -FilePath $matrix -Append
        }
      }
    } finally {
        Require ([InstallerDialog]::Press($finishWindow, $finish)) 'Could not press Finish'
    }
    Require ($process.WaitForExit(25000) -and $process.ExitCode -eq $Expected) "Unexpected exit after $Button"
    "$Name exit=$($process.ExitCode) expected=$Expected" | Tee-Object -FilePath $matrix -Append
}

Verify-Registration preflight -1 -1
if ($sameVersion) {
    Msi install-previous /i $previousMsi
    Verify-Payload $oldExe
    Verify-Registration install-previous -1 5
    Profile seed $previousInstalled $previousProduct.Version same-version-seed
    $project = Join-Path $work 'Upgrade fixture'
    $sourceHash = File-Hashes $project
    $profileHash = File-Hashes $profile
    Msi-Dialog same-version-rename Update 0 '' Close dark upgrade
    Verify-Payload $rcExe
    Verify-Registration same-version-rename 5 -1
    No-PreviousInstall
    Require ((File-Hashes $profile) -ceq $profileHash) 'Rename changed the previous profile before launch'
    Require (-not (Test-Path -LiteralPath $freshProfile)) 'Rename created a parallel profile'
    Profile check $exe $candidateProduct.Version same-version-after-update
    $profileHash = File-Hashes $profile
    Msi uninstall /x $candidateMsi
    No-Install
    Verify-Registration uninstall -1 -1
    Require ((File-Hashes $profile) -ceq $profileHash) 'Uninstall changed the previous profile'
    Require ((File-Hashes $project) -ceq $sourceHash) 'Rename changed the project'
    "INSTALL MATRIX PASS $work" | Tee-Object -FilePath $matrix -Append
    return
}
if ($candidateProduct.BrandedUi) {
    Msi-Dialog clean 'Установить' 0 RU 'Закрыть' dark clean
} else { Msi-Dialog clean 'Install / Установить' 0 }
Verify-Payload $rcExe
Verify-Registration clean 5 -1
Profile blank $exe $candidateProduct.Version installed-clean
if ($renamed) {
    Require (-not (Test-Path -LiteralPath $freshProfile)) 'Installer created a profile under the new name'
    Profile fresh $exe $candidateProduct.Version installed-default-profile $freshProfile
    $item = Get-Item -LiteralPath $freshProfile
    Require ($item.FullName -ieq [IO.Path]::Combine((Resolve-Path -LiteralPath $env:APPDATA).Path, $product) -and
        -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) 'Unexpected default profile location'
    Move-Item -LiteralPath $item.FullName -Destination (Join-Path $work 'clean-default-profile')
}
if ($candidateProduct.BrandedUi) {
    Msi-Dialog reinstall 'Install' 0 Light Close dark reinstall
} else { Msi-Dialog reinstall 'Install / Установить' 0 }
Verify-Payload $rcExe
Verify-Registration reinstall 5 -1
Msi remove-clean /x $candidateMsi
No-Install
Verify-Registration remove-clean -1 -1
Require (-not (Test-Path -LiteralPath $profile)) 'Installer created a roaming profile'
Require (-not (Test-Path -LiteralPath $freshProfile)) 'Installer created a profile under the new name'

Profile seed $oldExe $previousProduct.Version portable-seed
$backup = Join-Path $work 'before-upgrade-profile'
Copy-Item -LiteralPath $profile -Destination $backup -Recurse
$project = Join-Path $work 'Upgrade fixture'
$sourceHash = File-Hashes $project
$profileHash = File-Hashes $profile
Msi from-portable /i $candidateMsi
Verify-Payload $rcExe
Require ((File-Hashes $profile) -ceq $profileHash) 'Installer modified the portable profile before startup'
Verify-Registration from-portable 5 -1
Profile check $exe $candidateProduct.Version from-portable-profile
Msi remove-portable-upgrade /x $candidateMsi
No-Install
Verify-Registration remove-portable-upgrade -1 -1
Require ((File-Hashes $project) -ceq $sourceHash) 'Project changed'
Require (Test-Path -LiteralPath (Join-Path $profile 'vault/history.sqlite')) 'Profile missing after uninstall'
# Set aside the updated profile. The old application may open only a restored copy of the pre-update backup.
$updatedProfile = (Get-Item -LiteralPath $profile).FullName
$savedProfile = [IO.Path]::Combine((Resolve-Path -LiteralPath $work).Path, 'after-portable-upgrade-profile')
Require ($updatedProfile -ieq [IO.Path]::Combine((Resolve-Path -LiteralPath $env:APPDATA).Path, $priorProduct)) 'Unexpected roaming profile path'
Require (-not ((Get-Item -LiteralPath $updatedProfile).Attributes -band [IO.FileAttributes]::ReparsePoint)) 'Unexpected roaming profile link'
Move-Item -LiteralPath $updatedProfile -Destination $savedProfile
Copy-Item -LiteralPath $backup -Destination $profile -Recurse
Require ((File-Hashes $profile) -ceq (File-Hashes $backup)) 'Backup restore differs'

Msi install-previous /i $previousMsi
Verify-Payload $oldExe
Verify-Registration install-previous -1 5
Profile check $previousInstalled $previousProduct.Version backup-restored
$holdArgs = "`"$(Join-Path $PSScriptRoot 'installed-profile.mjs')`" hold `"$previousInstalled`" $($previousProduct.Version) `"$work`" hold `"$profile`""
$hold = Start-Process -FilePath $node -ArgumentList $holdArgs -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $work 'hold.log') -RedirectStandardError (Join-Path $work 'hold-error.log')
try {
    for ($n = 0; $n -lt 100 -and -not (Test-Path -LiteralPath (Join-Path $work 'running')); $n++) { Start-Sleep -Milliseconds 200 }
    Require (Test-Path -LiteralPath (Join-Path $work 'running')) 'Running fixture did not start'
    Msi while-running /i $candidateMsi 1603
    Require ((Get-Content -LiteralPath (Join-Path $work 'while-running.log') -Raw).Contains("Close $product and try again.")) 'Running application refusal was not recorded'
    Msi uninstall-while-running /x $previousMsi 1603
    Verify-Payload $oldExe
    Verify-Registration while-running -1 5
} finally {
    New-Item -ItemType File -Path (Join-Path $work 'close-running') | Out-Null
    Require ($hold.WaitForExit(25000) -and $hold.ExitCode -eq 0) 'Running fixture did not close normally'
}

# Mutate only a disposable copy to make extraction fail after the upgrade starts.
$broken = [IO.Path]::Combine($work, 'fault-injection.msi')
Copy-Item -LiteralPath $candidateMsi -Destination $broken
$db = $installer.GetType().InvokeMember('OpenDatabase', 'InvokeMethod', $null, $installer, @($broken, 1))
$view = $db.GetType().InvokeMember('OpenView', 'InvokeMethod', $null, $db, @('UPDATE `Media` SET `Cabinet`=''#ark-fixture-missing.cab'''))
$null = $view.GetType().InvokeMember('Execute', 'InvokeMethod', $null, $view, $null)
$null = $view.GetType().InvokeMember('Close', 'InvokeMethod', $null, $view, $null)
$null = $db.GetType().InvokeMember('Commit', 'InvokeMethod', $null, $db, $null)
[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($view)
[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($db)
$profileHash = File-Hashes $profile
Msi failed-upgrade /i $broken 1603
Require ((Get-Content -LiteralPath (Join-Path $work 'failed-upgrade.log') -Raw).Contains('ark-fixture-missing.cab')) 'Expected cabinet failure was not recorded'
Verify-Payload $oldExe
Verify-Registration failed-upgrade -1 5
Require ((File-Hashes $profile) -ceq $profileHash) 'Failed upgrade changed the profile'
Require ((File-Hashes $project) -ceq $sourceHash) 'Failed upgrade changed the project'
Profile check $previousInstalled $previousProduct.Version after-failed-upgrade

# Exercise Cancel on the actual local installer in the disposable desktop.
$cancelProfileHash = File-Hashes $profile
if ($candidateProduct.BrandedUi) {
    Msi-Dialog cancel 'Отмена' 1602 RU 'Закрыть'
} else { Msi-Dialog cancel 'Cancel / Отмена' 1602 }
Verify-Payload $oldExe
Verify-Registration cancel -1 5
Require ((File-Hashes $profile) -ceq $cancelProfileHash) 'Cancelled upgrade changed the profile'
Require ((File-Hashes $project) -ceq $sourceHash) 'Cancelled upgrade changed the project'

$profileHash = File-Hashes $profile
if ($candidateProduct.BrandedUi) {
    Msi-Dialog offline-update Update 0 '' Close dark upgrade
} else { Msi offline-update /i $candidateMsi }
Verify-Payload $rcExe
Verify-Registration offline-update 5 -1
No-PreviousInstall
Require ((File-Hashes $profile) -ceq $profileHash) 'Upgrade modified the profile before startup'
Profile check $exe $candidateProduct.Version installed-after-update
Msi downgrade /i $previousMsi 1603
Require ((Get-Content -LiteralPath (Join-Path $work 'downgrade.log') -Raw).Contains("A newer version of $priorProduct is already installed.")) 'Downgrade refusal was not recorded'
Verify-Payload $rcExe
Verify-Registration downgrade 5 -1
$env:ARK_TEST_EXE = $exe
try {
    & $node tests/component-restore-ui.mjs --safe-apply *> (Join-Path $work 'installed-safe-apply.log')
    Require ($LASTEXITCODE -eq 0) 'Installed Safe Apply failed'
    & $node tests/regression-ui.mjs $exe *> (Join-Path $work 'installed-regression.log')
    Require ($LASTEXITCODE -eq 0) 'Installed Regression failed'
} finally { Remove-Item Env:ARK_TEST_EXE }
$roamingBefore = File-Hashes $profile
Msi uninstall /x $candidateMsi
No-Install
Verify-Registration uninstall -1 -1
Require ((File-Hashes $profile) -ceq $roamingBefore) 'Uninstall changed the profile'
Require ((File-Hashes $project) -ceq $sourceHash) 'Uninstall changed the project'
if ($candidateProduct.BrandedUi) {
    foreach ($lang in @('en', 'ru')) {
        foreach ($theme in @('dark', 'light')) {
            $languageToggle = if ($lang -eq 'ru') { 'RU' } else { '' }
            $close = if ($lang -eq 'ru') { 'Закрыть' } else { 'Close' }
            if ("$lang-$theme" -ne 'ru-dark') {
                $installButton = if ($lang -eq 'ru') { 'Установить' } else { 'Install' }
                $label = "copy-clean-$lang-$theme"
                Msi-Dialog $label $installButton 0 $languageToggle $close $theme clean
                Verify-Payload $rcExe
                Verify-Registration $label 5 -1
                Msi "$label-remove" /x $candidateMsi
                No-Install
            }
            if ("$lang-$theme" -ne 'en-dark') {
                $updateButton = if ($lang -eq 'ru') { 'Обновить' } else { 'Update' }
                $label = "copy-upgrade-$lang-$theme"
                Msi "$label-base" /i $previousMsi
                Verify-Payload $oldExe
                Msi-Dialog $label $updateButton 0 $languageToggle $close $theme upgrade
                Verify-Payload $rcExe
                Verify-Registration $label 5 -1
                Msi "$label-remove" /x $candidateMsi
                No-Install
            }
            Verify-Registration "copy-removed-$lang-$theme" -1 -1
        }
    }
    Require ((File-Hashes $profile) -ceq $roamingBefore) 'Installer UI matrix changed the profile'
    Require ((File-Hashes $project) -ceq $sourceHash) 'Installer UI matrix changed the project'
}
"INSTALL MATRIX PASS $work" | Tee-Object -FilePath $matrix -Append
