<p align="center">
  <img src="public/logo.svg" width="96" alt="">
</p>

<h1 align="center">DiskAtlas</h1>

<p align="center">
  See what is using your disk, and clean it up safely.<br>
  Free, open source, and everything stays on your device.
</p>

<p align="center">
  <a href="#download">Download for Mac, Windows, Android and iPhone</a> ·
  <a href="LICENSE">MIT licence</a> ·
  <a href="#build-it">Build it</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <img src="docs/screenshots/demo.gif" width="860" alt="Switching between light and dark, opening a storage type and moving to the treemap">
</p>

## Download

**[Download the latest version](https://github.com/Harshit17x/Diskatlas/releases/latest)** and choose the file for your system:

| System | File |
| :--- | :--- |
| Mac with Apple Silicon, macOS 11 or newer | `.dmg` |
| Windows 10 (version 1809 or newer) or 11, 64-bit | `-setup.exe` |
| Android 11 or newer | `.apk` |
| iPhone or iPad, iOS 15 or newer | `.ipa`, which [you have to sign yourself](#on-an-iphone-or-ipad) |

### On a Mac

The app is **not signed by Apple yet**, so macOS blocks it the first time:

1. Open the `.dmg` and drag DiskAtlas to Applications.
2. Open DiskAtlas, then close the warning.
3. Go to System Settings → Privacy & Security, scroll down and choose **Open Anyway**.

### On Windows

The installer is **not signed yet**, so SmartScreen shows "Windows protected your PC":

1. Open the `-setup.exe` file.
2. Choose **More info**, then **Run anyway**. It does not ask for an administrator.

### On Android

The app is not in the Play Store, so Android asks before installing it:

1. Download the `.apk` on your phone and open it.
2. Allow your browser or file manager to install apps when Android asks. Play Protect may warn you about an app it does not know.
3. Open DiskAtlas and turn on **All files access**, which it needs to measure your files.

### On an iPhone or iPad

Apple only lets apps from the App Store, or apps signed for your own device, be installed. DiskAtlas is not in the App Store, so the `.ipa` file **does not install by just opening it**. You can:

- [build it with Xcode](#build-the-iphone-app) on a Mac and your own Apple ID, or
- sign and install the `.ipa` with a sideloading tool and your own Apple ID.

With a free Apple ID it stops opening after 7 days, and you have to install it again.

Prefer not to? [Build it yourself](#build-it) from the source.

## What it does

**Shows where the space went.** Hover the ring to compare types, click one to open it, and see how your storage changed between scans.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-dark.png">
  <img src="docs/screenshots/dashboard-light.png" alt="Dashboard with a ring of storage types, free space, and the largest folders">
</picture>

**Lets you walk through every folder.** Use a treemap, a sunburst, a breakdown by type, or a plain file list.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/explorer-dark.png">
  <img src="docs/screenshots/explorer-light.png" alt="Treemap of a drive, coloured by type">
</picture>

**Knows about code.** It finds your projects and separates source from dependencies, build output, package caches and Docker.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/developer-dark.png">
  <img src="docs/screenshots/developer-light.png" alt="Projects with the size of their dependencies, caches and build output">
</picture>

**Cleans up only what you choose.** Each item says what it is and what happens if you remove it. Items go to the Trash by default.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/cleanup-dark.png">
  <img src="docs/screenshots/cleanup-light.png" alt="Cleanup list with sizes, risk and an explanation for each item">
</picture>

**Also useful**

- Press ⌘K to find any folder, or any file over 1 MB, from your last scan.
- See which folders grew or shrank since the scan before.
- Show any item in Finder or copy its path.
- Save a scan as CSV or JSON.
- Quick sweep finds caches, build output, AI models and old iPhone backups in a few seconds.
- See how much the Trash still holds, and open it to empty it.
- Preview a photo, video, PDF, sound, text file or folder, and move a file to the Trash from there.
- Find duplicate files, hidden files, leftovers from apps you removed, and files you have not opened in a while.

The screenshots use made-up data.

## Is it safe?

- Nothing is deleted automatically. You select items, review them and confirm.
- System folders, your home folder and its standard subfolders, drive roots and places like `.ssh` cannot be removed.
- Every removal is written to a log you can read in the app.
- The app makes no internet requests. Scan results are kept in a database on your device.

More detail is in the [security notes](docs/SECURITY_AUDIT.md).

## Status

| System | State |
| :--- | :--- |
| macOS | Used and tested on a real Mac. Ready to download. |
| Android | Tested on an emulator. Ready to download. |
| Windows | Every push installs and uses it on a Windows computer at GitHub. Ready to download, not signed. |
| iPhone and iPad | Every push uses it in the iPhone simulator. Nobody has tried it on a real one yet. You have to sign it yourself. |
| Linux | The code is there, but nobody tests it. |

macOS hides some folders from every app. The dashboard tells you when that happens and opens the right page: System Settings → Privacy & Security → Full Disk Access.

### Android

The same app also runs on phones with Android 11 or newer. It has been tested on an emulator, not yet on a real phone.

- It needs **All files access**, which you turn on in Android's settings. The app opens the right page.
- Android has no shared trash, so DiskAtlas keeps its own. You can put items back until you empty it, and they use space until then.
- Android does not let apps look inside other apps. That space is shown as one figure, "Apps & system".

### Windows

The app needs 64-bit Windows 10 (version 1809 or newer) or Windows 11. Items go to the Recycle Bin, and uninstalling a program opens its own uninstaller. The [Windows guide](docs/WINDOWS_RELEASE_GUIDE.md) says how to build and install it.

### iPhone and iPad

The app needs iOS 15 or newer. Apple keeps apps apart from each other, so it can do less there than on other systems:

- It shows how full the device is.
- It lists your photos and videos by size, and lets you look at them and delete them. iOS asks you before each deletion, and keeps them in Recently Deleted for up to 30 days.
- It scans folders you choose in the Files app, such as On My iPhone or a USB drive. Deleted items go to a trash that DiskAtlas keeps, so you can put them back.
- It cannot see or clean other apps.

## Build it

You need [Node.js](https://nodejs.org) 20 or newer, [Rust](https://rustup.rs) 1.80 or newer, and:

| System | Also install |
| :--- | :--- |
| macOS | `xcode-select --install` |
| Windows | Visual Studio C++ Build Tools ([guide](docs/WINDOWS_RELEASE_GUIDE.md)) |
| iPhone | a Mac with Xcode ([below](#build-the-iphone-app)) |
| Linux | `libwebkit2gtk-4.1-dev`, `build-essential`, `libssl-dev` |

```bash
git clone https://github.com/Harshit17x/Diskatlas.git
cd Diskatlas
npm install
npm run tauri build
```

The app is written to `src-tauri/target/release/bundle/`.

### Build the Android app

You also need JDK 17 or newer and the Android SDK with its NDK, both of which come with [Android Studio](https://developer.android.com/studio). Set `ANDROID_HOME` and `NDK_HOME`, then:

```bash
rustup target add aarch64-linux-android
npx tauri android build --debug --target aarch64 --apk
```

The app is written to `src-tauri/gen/android/app/build/outputs/apk/`. For a release, leave out `--debug` and sign the result with `scripts/sign-android.sh`. The Android parts are in `src-tauri/gen/android` (Kotlin) and `src-tauri/src/services/device.rs`.

### Build the iPhone app

You need a Mac with Xcode and [XcodeGen](https://github.com/yonaskolb/XcodeGen). To try it in the simulator:

```bash
rustup target add aarch64-apple-ios-sim
npm run tauri -- ios dev
```

To put it on your own iPhone, connect it, add your Apple ID in Xcode → Settings → Accounts and set your team as `APPLE_DEVELOPMENT_TEAM`. Then:

```bash
rustup target add aarch64-apple-ios
npm run tauri -- ios dev --host
```

With a free Apple ID the app stops opening after 7 days and has to be installed again. The App Store and TestFlight need a paid Apple Developer account. The iPhone parts are in `src-tauri/ios` (Swift) and `src-tauri/src/services/device.rs`.

## Work on it

| Command | What it does |
| :--- | :--- |
| `npm run tauri dev` | Runs the app and reloads as you edit |
| `npm run dev` | Runs only the interface at `localhost:1420` with made-up data, no Rust needed |
| `npm run build` | Checks types and builds the interface |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Tests the scanner, sorting and cleanup rules |
| `tests/ios/run.sh` | Uses a simulator build of the iPhone app and saves screenshots |

The interface is React, TypeScript, Tailwind and D3 in `src/`. The scanner, sorting, cleanup and SQLite storage are Rust in `src-tauri/`. [Tauri](https://tauri.app) joins the two.

### What it recognises in projects

| Tools | Recognised by | Finds |
| :--- | :--- | :--- |
| Node.js | `package.json` and lock files | `node_modules`, `.next`, `.turbo`, npm and pnpm caches |
| Python | `pyproject.toml`, `requirements.txt`, `Pipfile` | `.venv`, `__pycache__`, pip cache |
| Rust | `Cargo.toml` | `target`, Cargo registry |
| Java and Kotlin | `pom.xml`, `build.gradle` | `build`, `.gradle`, `.m2` |
| C and C++ | `CMakeLists.txt`, `Makefile` | CMake build folders, object files |
| Apple and Android | `.xcodeproj`, `Podfile` | DerivedData, simulators, SDKs |
| Docker | a running Docker | images, containers, volumes, build cache |
| Other tools | their folder in your home | Homebrew, CocoaPods, Go, Flutter, Ruby, Bun, Deno, Playwright, Hugging Face, Ollama |

Want another one added? Open an issue or read [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE) © Harshit Bisht
