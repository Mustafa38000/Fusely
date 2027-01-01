# Instructions for AI agents — Fusely

Read this file first. It tells you where the files are and how releases are made.
It is the same file in `Apps/Fusely/AGENTS.md` and in the current source folder.

## 1. Storage structure

All FUSORS projects live in `C:\Users\FUSORS\Documents\Codex\Apps\<Project>`.
Each project folder has exactly three parts:

```
Apps/Fusely/
├── Source Code/      the source tree — one folder, updated in place
├── Releases/         finished builds, one folder per version
└── Dependencies/     dependency files, one folder per version
```

Rules:

- `Source Code/` holds one working tree, and that tree is a git repository.
  Every change goes into it and is committed. Do not make a new folder for a
  new version.
- The tree keeps the folder name it already has (`5.3.2`) even when it holds a
  newer version. The version is in the four version files, not in the name.
- `Releases/` and `Dependencies/` still use one folder per version, with the
  exact version string as the name, for example `5.5.0`.
- Do not change or delete an older release or dependency folder. It is a record.
- Do not keep project files in a chat folder. Chat folders are for scratch work only.
- Do not rename or move the source folder while an AI session has it open as its
  working folder. The session stops working.

## 2. Fusely in one paragraph

Fusely is a download manager for Windows. The source is a Tauri 2 app: a Rust
workspace in `crates/` and `app/src-tauri/`, a React + TypeScript user interface
in `app/src/`, and a browser extension in `extension/`. The program file is
`fusely.exe`. The native host that talks to the browser is
`fusely-native-host.exe`. The code keeps the old internal name `prism` in some
crate and folder names, so `prism-core` is Fusely's own core crate.

## 3. Source folder layout

```
Source Code/<version>/
├── AGENTS.md                  this file
├── ROADMAP.md                 version history and next steps
├── DESIGN.md                  short design spec; the setup follows it
├── Cargo.toml                 Rust workspace, holds the version
├── crates/                    Rust crates (prism-core, engine, and others)
├── app/                       React UI and src-tauri wrapper
│   ├── package.json           UI version; holds "version"
│   ├── src/                   React code
│   ├── src-tauri/             Tauri config, icons, sidecar binaries
│   └── dist/                  built UI (build output, not a source file)
├── extension/                 browser extension
│   ├── package.json           extension version
│   ├── build.mjs              writes the manifests and the two zips
│   └── build/                 chromium/, firefox/, and the two zips
├── packaging/windows/         the Windows setup files
│   ├── fusely.iss             Inno Setup script: the one Setup, also used as the update
│   └── README-extension.txt   text file that ships in the setup
├── scripts/                   helper scripts
├── docs/                      notes, release notes, design system
└── target/                    Rust build output (can be deleted, very large)
```

`target/` is 2.5 GB. Keep it when you copy a source folder, so the next build is
fast. Delete it only if disk space is short; a clean Rust build takes about
20 minutes.

## 4. Dependencies folder layout

`Dependencies/<version>/` holds the files a build needs that are not source:

- `Windows/` — the old WebView2 offline installer
  (`Dependencies/4.0.0/Windows/MicrosoftEdgeWebView2RuntimeInstallerX64.exe`).
  The Setup no longer uses it: it downloads the small Microsoft WebView2
  downloader at install time. Keep the file as a record of older releases.
- `app/`, `Cargo.toml`, `Cargo.lock`, `extension/` — saved package lists and
  lock files for that version, so a build can be repeated exactly.
- `Manifests/` — saved manifest copies.

If a build needs a new dependency file, put a copy in the matching
`Dependencies/<version>/` folder and say so in this file.

## 5. Release folder layout

`Releases/<version>/` holds only finished files, with these names:

| File | What it is | Size (5.5.1) |
|---|---|---|
| `Fusely-<version>-x64-Setup.exe` | the full installer for a new PC, tools included, needs admin | 164,655,859 B (5.5.6) |
| `Fusely-<version>-x64-Update.exe` | the thin update installer (no tools, no admin), used by the app's silent auto-update | 16,890,504 B (5.5.6) |
| `Fusely-<version>-chromium.zip` | extension for Chrome, Edge, Brave | 90,476 B (5.5.6) |
| `Fusely-<version>-firefox.zip` | extension for Firefox | 90,199 B (5.5.6) |
| `SHA256.txt` | hashes of the files above | small |

`SHA256.txt` format: one line per file, upper-case hash, two spaces, file name.
Order: chromium zip, firefox zip, Setup, Update. Check every hash after a build.

Older releases also have screenshots or a "Unpublished - <date>" folder. Keep
those as they are.

## 6. Setup format

**Read `SETUP.md` (in the source root and in `Apps/Fusely/`) first for anything
about the installer.** It has the full facts, wizard design, install path,
WebView2 flow, build steps and traps. The short version follows.

There is one installer script, `packaging/windows/fusely.iss`, with Inno Setup 6.
It builds two files from the same script:

- `Fusely-<version>-x64-Setup.exe` — the full installer for a new PC, with
the video tools. It also updates an older Fusely in place.
- `Fusely-<version>-x64-Update.exe` — the same installer without `tools\`,
built with `/DUpdateOnly=1`: no admin (`PrivilegesRequired=lowest`), no
uninstaller, no icons or registry entries; the install folder comes from
`HKLM\Software\Fusely\Setup`. The app's silent auto-update downloads this one
(from 5.5.4), so it does not download the video tools again on every update.
The full Setup grants the Users group write access to `{app}` with `icacls`,
which lets the update installer replace files without a UAC prompt. The tools
already installed in `{app}\tools` stay as they are.

- `AppId=Fusely.DownloadManager` — this value must never change, or Windows
  treats the new build as a different program.
- `AppName=Fusely`, publisher `FUSORS`, install folder `{commonpf}\Fusely`
  (that is `C:\Program Files\Fusely`).
- Requires admin. Windows 10 build 17763 or newer. x64 only.
- Compression `lzma2` with solid compression. Dark modern wizard.
- It closes a running `fusely.exe` before it installs.
- The payload is: `fusely.exe`, `fusely-native-host.exe`, `fusely.ico`,
  `LICENSE`, `THIRD_PARTY.md`, `README-extension.txt`, the two extension
  folders under `extension\`, and `tools\` (yt-dlp, Deno, FFmpeg, FFprobe).
  The app seeds the missing tools into `%APPDATA%\Fusely\tools` on start, so
  a fresh install needs no download on the first video. The tools make the
  Setup about 148 MB larger; `build-release.ps1` stages them from
  `packaging\windows\tools`, else from `%APPDATA%\Fusely\tools`.
- The payload has no WebView2 installer. When the PC has no Microsoft Edge
  WebView2 Runtime, Setup downloads the small Microsoft downloader (about
  2 MB, `https://go.microsoft.com/fwlink/p/?LinkId=2124703`) on a progress
  page, runs it silently, and shows a second progress page while it installs.
  Without internet the Setup stops and names the Microsoft page for a manual
  install. All of this is skipped when the runtime is present, so an update
  never downloads it.
- The directory page is skipped when Fusely is already installed; settings,
  downloads and history are kept.

## 7. How to build a release

Tools on this PC (as of 2026-12-27; this PC had no Rust, Node or Inno Setup):

- Rust 1.101.0, GNU host: `C:\Users\FUSORS\.cargo\bin`. Installed per user
  with `rustup-init -y --default-host x86_64-pc-windows-gnu --profile minimal`.
  There is no Visual Studio and no MSVC toolchain on this PC.
- The GNU build makes `WebView2Loader.dll` beside `fusely.exe`, and the app
  needs that DLL in its folder. `build-release.ps1` copies it into the payload
  when it finds it, and `fusely.iss` always lists it in `[Files]` with
  `skipifsourcedoesntexist`, so an MSVC build (loader inside `fusely.exe`) still
  builds from the same script.
- Linker for the GNU target: WinLibs GCC 16.2.0 (UCRT) in
  `%TEMP%\mingw\mingw64\bin`. Add it to `PATH` before `cargo build`.
- Node: `%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\resources\node`
  (there is no separate Node or npm install). Run `node` directly; do not use
  `node_modules/.bin/*.exe` (209 EXEs were infected with Expiro and were
  deleted — see `SETUP.md` section 8).
- Bun (Fastbuff): `%FREEBUFF_BUN%`.
- Inno Setup 6.7.4, installed for all users: `C:\Program Files (x86)\Inno Setup
  6\ISCC.exe`. `fusely.iss` uses the dark wizard style, which needs 6.6 or newer.
  It has no version checks and no older-compiler fallbacks: 6.7.4 is the one
  compiler to use.
- Virus scanner: it blocks `esbuild.exe` and some `.exe` files in the project
  folders ("spawn UNKNOWN", "Permission denied"). The extension build fails
  there; the app build and the installers work.
- Release script: `packaging/windows/build-release.ps1`. It finds the source
  folder from its own path, finds ISCC in the usual places, and accepts the
  MSVC or the GNU build output.

Steps:

0. Build from a path with no space in it, for example `C:\fbuild`: `windres`
   fails on a path with a space, and `Source Code` has one. Copy the tree
   without `target`, `node_modules` and `build`, then copy
   `extension\build\chromium` and `firefox` back in, and build there. Copy
   `fusely.exe` back to `target\x86_64-pc-windows-gnu\release`.
1. Set the version in all four places, and keep them equal:
   `Cargo.toml`, `app/package.json`, `extension/package.json`, and
   `app/src-tauri/tauri.conf.json`.
2. Build the extension: `cd extension && node build.mjs` (or `npm run build`).
   The extension manifest version must be a plain number such as `5.2.0`.
   Chrome rejects `5.2.0-beta`. `build.mjs` already removes the suffix.
3. Build the app: `cd app && node node_modules/@tauri-apps/cli/tauri.js build --no-bundle`.
   Run it in the background and poll for the exit file. It takes about 20 minutes
   after a Rust code change.
4. Run the release script:
   `build-release.ps1 -Version <version>`. It stages the payload, builds the
   Setup and the thin Update installer, copies both zips, and writes `SHA256.txt`.
5. Check the three files and the hashes. Open `extension/chromium/manifest.json`
   inside the Setup payload folder to confirm the version.
6. Delete the temporary payload folder `packaging/out/payload-<version>`.
7. Update `ROADMAP.md` and this file.

Notes:

- The Setup file name uses the exact version string, and the version inside it
  is the numeric part (`5.2.0-beta` becomes `5.2.0`). The release script does
  this.
- The installer must be run by the user with admin rights. An AI cannot install
  it without the user's approval.

## 8. Rule for every new release

A release is not finished until these are done:

1. New `Releases/<version>/` folder with the five files and correct hashes.
2. `ROADMAP.md` has the new version at the top, with its date, what changed,
   and what is still unverified.
3. This `AGENTS.md` is updated if paths, file names, tools or the setup format
   changed. Refresh the size numbers in the release table.
4. The same `AGENTS.md` and `ROADMAP.md` are in `Apps/Fusely/`, in the current
   `Source Code/<version>/` folder, and in `Codex/AGENTS.md` where the shared
   folder structure is written.
5. Commit in the source tree, and copy both files to `Apps/Fusely/` and to
   `Codex/AGENTS.md`.

Do this for every new release, whoever made it — this AI or any other.

## 9. Honesty rules

- Say what you checked and what you did not check. A build that compiles is not
  a build that runs.
- Do not say the app works if you only ran the browser demo with mock data.
- Do not install the Setup, delete user files, or change data without asking.
- Keep user settings and old version folders intact.

## 10. Scan before upload (permanent rule)

Nothing is uploaded to GitHub until a scan has run and is clean on both:

1. The source code (the working tree, including all EXEs and binaries).
2. The built setup file (`Fusely-<version>-x64-Setup.exe`).

Steps before any `git push`, GitHub release, or asset upload:

1. Run Windows Defender on the source tree folder (folder scan, `MpCmdRun -Scan -ScanType 3 -File <path> -DisableRemediation`) and confirm exit code 0 (no threats).
2. Run Windows Defender on the release folder / setup file and confirm exit code 0.
3. If any threat is found, do not upload. Remove or replace the flagged file first, rescan until clean, then upload.
4. Record the scan result (date, scope, exit code) in `ROADMAP.md` for that version.

This rule applies to every upload, by any agent or person. It is not optional.
