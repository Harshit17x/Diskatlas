# DiskAtlas on Windows

DiskAtlas runs on 64-bit Windows 10 (version 1809 or newer) and Windows 11. It uses Microsoft Edge WebView2, which Windows 11 and up-to-date Windows 10 already have.

## Build the installer

You need:

- [Node.js](https://nodejs.org) 20 or newer
- [Rust](https://rustup.rs) with the `stable-x86_64-pc-windows-msvc` toolchain
- Visual Studio C++ Build Tools with the "Desktop development with C++" workload

```powershell
npm install
npm run tauri build -- --bundles nsis
```

The installer is written to `src-tauri\target\release\bundle\nsis\`. Tauri downloads the tool that makes it (NSIS) the first time.

## Install it

The installer does not ask for an administrator. It puts the app in `%LOCALAPPDATA%\DiskAtlas`. Scan results and settings are in `%APPDATA%\com.diskatlas.app`.

The installer is not signed, so SmartScreen shows "Windows protected your PC". Choose **More info**, then **Run anyway**.

## Sign it

Signing needs a code signing certificate, which you buy from a certificate authority. With the certificate in the Windows certificate store:

```powershell
signtool sign /a /tr http://timestamp.digicert.com /td sha256 /fd sha256 path\to\DiskAtlas-setup.exe
signtool verify /pa /v path\to\DiskAtlas-setup.exe
```

SmartScreen can still warn about a newly signed app until enough people have installed it.

## How it is tested

Every push builds the installer on a Windows Server computer at GitHub, installs it and uses the app with [tests/windows-app.mjs](../tests/windows-app.mjs). The test scans a folder, previews a file, moves it to the Recycle Bin, checks that system files cannot be removed and opens every page. The engine tests run there too.

To run the same test on your own Windows computer:

```powershell
node tests/windows-test-build.mjs windows-test.conf.json
npm run tauri build -- --bundles nsis --config windows-test.conf.json
# Run the installer, then:
node tests/windows-app.mjs "$env:LOCALAPPDATA\DiskAtlas\diskatlas.exe" screenshots
```

This build can be controlled by other programs on the computer while it is open. Use it only for the test, and do not give it to anyone.

## What is different from the Mac

- Uninstalling a program opens its own uninstaller.
- USB sticks, memory cards and network drives have no Recycle Bin. DiskAtlas removes nothing there unless you turn off the Recycle Bin and confirm that the items are deleted for good.
