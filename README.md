<h1 align="center">Rewind</h1>
<p align="center">
  <a href="https://github.com/RadmirAkhtyamov/Rewind/releases/download/v1.0.0/Rewind-1.0.0-x64.msi"><strong>Download for Windows</strong></a> ·
  <a href="docs/USER-GUIDE.en.md">User guide</a> ·
  <a href="#build-from-source">Build from source</a> ·
  <a href="README.ru.md"><kbd>Русский</kbd></a>
</p>

![Rewind your code. Keep your progress. Rewind’s workspace with the visual timeline and a source diff.](docs/branding/social-preview.jpg)

Rewind tracks changes in your project folder. Use the timeline to find an earlier version, compare it with the files on disk, and restore individual files or lines with a preview and undo. Your history stays on your computer. Basic tracking works without Git or an account.

## See Rewind in 20 seconds

![Two versions of Orbit side by side. Rewind restores only the background CSS, keeps the newer rounded button, and then undoes the restore.](docs/demo/restore/selective-restore.en.gif)

[Watch the demo as an MP4](docs/demo/restore/selective-restore.en.mp4)

## Install

**Rewind 1.0.0 · Windows x64**

Download the MSI from the release page. It installs for the current Windows user. Back up your profile and projects before upgrading. The installer is unsigned.

[Release 1.0.0](https://github.com/RadmirAkhtyamov/Rewind/releases/tag/v1.0.0) · [Installation and SHA-256 verification](docs/release/v1.0/INSTALL.md#english) · [Release notes](docs/release/v1.0/RELEASE-NOTES.md#english)

## What you can do

| Task | How Rewind helps |
| --- | --- |
| Restore selected changes | Compare an earlier snapshot with the files on disk. Preview and restore individual files or lines, with undo. |
| See how the UI evolved | Capture a local project, compare screenshots, and use the component picker to find the likely source file for a selected element. |
| Compare branches and variants | See Git history alongside local snapshots and move selected changes between working trees. |
| Replay a workflow | Regression records interactions in a local app and reports differences when you replay them. |
| Show your progress | Timelapse Studio turns saved frames into videos. Video export requires a separate FFmpeg installation. |
| Prepare edits with AI | AI Workspace gathers context and previews proposed changes. Sending a request and writing to disk require confirmation. |

![Visual History comparing two snapshots of the same project side by side](docs/screenshots/v1.0/en/comparison.png)

<details>
<summary>Preview Timelapse Studio</summary>

![Timelapse Studio showing the Rewind Signature preset and its export settings](docs/screenshots/v1.0/en/studio.png)

</details>

[All workflows and keyboard shortcuts](docs/USER-GUIDE.en.md)

## Build from source

On Windows x64 with Node.js and npm installed, run these commands from the repository root.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run pack
```

The build was tested with Node.js 26.14 and npm 11.21. `release/latest.txt` points to the unpacked `Rewind.exe`. The same build directory contains the MSI and the checksum manifest.

## License

© Radmir Akhtyamov. The source code is publicly viewable. Rewind is distributed without an open-source license.
