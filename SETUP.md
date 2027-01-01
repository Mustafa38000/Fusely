# Fusely Setup — read this first

This is the permanent reference for the Fusely Windows installer. Read it before
you change `packaging/windows/fusely.iss`, `build-release.ps1`, the release
folder or anything about how Fusely installs and updates.

Short version: `fusely.iss` builds **two** files. The full Setup
(`Fusely-<version>-x64-Setup.exe`) installs on a new PC with the video tools.
The thin Update installer (`Fusely-<version>-x64-Update.exe`) has no tools;
the app downloads it for its silent auto-update, so tools are not downloaded
again on every update.

## 1. Facts at a glance

| Item | Value |
|---|---|
| Installer script | `packaging/windows/fusely.iss` (Inno Setup 6) |
| Builder script | `packaging/windows/build-release.ps1` |
| Output | `Releases/<version>/Fusely-<version>-x64-Setup.exe` and `Fusely-<version>-x64-Update.exe` |
| Current version | `5.5.6` |
| Version files (keep equal) | `Cargo.toml`, `app/package.json`, `extension/package.json`, `app/src-tauri/tauri.conf.json` |
| AppId | `Fusely.DownloadManager` — never change it |
| App name / publisher | `Fusely` / `FUSORS` |
| Default install folder | `{commonpf}\Fusely` = `C:\Program Files\Fusely` |
| Install mode | full Setup: all users, admin required (`PrivilegesRequired=admin`); Update installer (`UpdateOnly`): no admin (`PrivilegesRequired=lowest`, `Uninstallable=no`) |
| OS / CPU | Windows 10 build 17763 or newer, x64 only |
| Compression | `lzma2`, solid |
| Wizard | modern dark, title bar included, black background |
| Uninstall entry | `Fusely`, uses `unins000.exe` |
| 5.5.3 Setup size | 164,668,033 B (includes the bundled video tools) |
| Update installer size | about 17 MB (no video tools) |

`AppId` is the identity Windows uses for the program. If it changes, Windows
sees a different program, and an update leaves the old copy behind.

## 2. What the Setup is

`fusely.iss` is a single-path installer:

- `DefaultDirName={commonpf}\Fusely`. This is always `C:\Program Files\Fusely`,
  also when the previous install was somewhere else on a fresh install.
- `DisableDirPage=auto`: the folder page is hidden when Fusely is already
  installed. An update keeps the folder that exists.
- The same EXE is the update. It recognizes an existing `fusely.exe` in the
  chosen folder and runs as an update: it keeps settings, downloads, history
  and the uninstall entry.
- The app's own updater downloads `Fusely-<version>-x64-Update.exe` and runs
  it silently. See section 5. That file is the same script built from a copy
  of the payload without `tools\`, with `/DUpdateOnly=1`: no admin rights, no
  uninstaller, no icons or registry entries; it reads the install folder from
  `HKLM\Software\Fusely\Setup` (`InstallDir`). The tools already in
  `{app}\tools` stay as they are. When a release has no Update file, the app
  falls back to the full Setup.
- `build-release.ps1` builds both files from `fusely.iss`; there is still only
  one installer script.

## 3. Wizard design and texts

The Setup follows `DESIGN.md`: black window, glass-like calm surfaces, one red
brand accent, Inter or the Segoe UI fallback.

- `WizardStyle=modern dark includetitlebar`, `WizardBackColor=black`,
  `WizardImageBackColor=black`.
- Images: `wizard-image.bmp` is 164×314, `wizard-small.bmp` is 55×55.
  `WizardImageStretch=yes` and `WizardSizePercent=100` keep them sharp and
  remove the black gaps at 125 % and 150 % display scaling.
- **Do not set `WizardForm.Font.Name` or `Font.Size`.** A hand-set font broke
  scaling at 125 % and 150 %. Windows picks the font.
- `Brand` is a `TNewStaticText` beside the Next button: `FUSELY / <version>`,
  bold, colour `$006352FF` (`--accent #ff5263`). A red `TPanel` line was tried
  and removed: in the dark wizard the panel painted only its parent background.
  The red brand text is the accent.
- Text colours: `--text-primary #eceef4` for headings,
  `--text-secondary #a3a7b5` for body text.
- `SetupWindowTitle=Fusely <version> Setup` — one space, no double space.
- Do not override `[Messages]` entries that add the application name unless you
  keep the name in the text. Earlier overrides dropped "Fusely" from dialogs.
- Wizard texts (English, in `[Messages]`):
  - Welcome: "Welcome to Fusely" / "This installs Fusely <version> on this PC.
    Your downloads, settings and history stay as they are. Choose Next to
    continue."
  - Ready: "Setup is ready to install Fusely <version>." and "Choose Install to
    continue. Your downloads, settings and history will be kept."
  - Finished: "Fusely <version> is installed. Choose Finish to close Setup.
    Start Fusely from the Start menu at any time." (`FinishedLabel` and
    `FinishedLabelNoIcons`).
- Page background is the dark wizard; the back and next buttons are Inno's.
- At `wpReady` the Next button text is chosen:
  - `&Close and update` when Fusely is running and can save its progress,
  - `&Update` when an older install exists,
  - `&Install` otherwise.
- `CurPageChanged` raises the window once (it can start behind other windows),
  then drops topmost so it does not stay above everything.

## 4. What it installs

Payload files, staged by `build-release.ps1`:

- `fusely.exe` (the app)
- `fusely-native-host.exe` (browser helper; registered and unregistered)
- `WebView2Loader.dll` (only for the GNU build; skipped if not staged)
- `fusely.ico`, `LICENSE`, `THIRD_PARTY.md`, `README-extension.txt`
- `extension\chromium\*` and `extension\firefox\*`
- `tools\*` — yt-dlp (unpacked build and `yt-dlp.json`), `deno.exe`,
  `ffmpeg.exe`, `ffprobe.exe` and their archive stamps. The app copies the
  missing ones into `%APPDATA%\Fusely\tools` on start (hard links on one
  volume), so a fresh install needs no download on the first video. Staged by
  `build-release.ps1` from `packaging\windows\tools`, else from
  `%APPDATA%\Fusely\tools`. The payload entry has `skipifsourcedoesntexist`,
  so a build without tools still works.

No WebView2 installer file is in the payload. See section 6.

Icons and shell:

- Start menu entry `{autoprograms}\Fusely`.
- Optional desktop icon (unchecked task `desktopicon`).
- `magnet:` protocol `Fusely.Magnet`, `.torrent` association
  `Fusely.Torrent`, registered in `Software\RegisteredApplications`.
- `[Run]`: when Setup has admin rights, `icacls` grants the Users group
  `(OI)(CI)M` on `{app}` so later non-admin updates can replace files; on a
  fresh install, a PowerShell command in the original user's
  profile writes `HKCU\...\Run\Fusely` = `"<app>\fusely.exe" --background`;
  it registers the native host; it starts Fusely after install (not in silent
  mode). A silent update starts `fusely.exe --background` in the tray.
- `[UninstallRun]` unregisters the native host. The uninstaller also removes
  the Run value if it still points at this install.

`ChangesAssociations=yes`, `CloseApplications=yes` for `fusely.exe`,
`RestartApplications=no`, `SetupLogging=yes`.

## 5. Update behavior

- The same Setup runs over an existing install and keeps data.
- If the installed Fusely is running and its version is 5.5.1 or newer,
  `CanAskFusely` offers "Close and update". The button runs
  `fusely.exe --exit-for-update`, waits up to 5 seconds for the app's mutex,
  then Setup continues.
- The app updater looks for `Fusely-<version>-x64-Update.exe` in the latest
  GitHub release (the full Setup is the fallback). It verifies the size and
  SHA-256, runs it silently with the `open` verb (no `runas`, no UAC prompt)
  and lets it install. The new version starts in the tray (`--background`).
  From 5.5.4 this is about 17 MB instead of about 165 MB; versions before
  5.5.4 still download the full Setup. Removing the admin prompt needs the
  Users write access from section 4, so an install made before 5.5.6 needs
  one more admin update first.
- "Check for updates" starts the download at once. Progress shows in the
  About card and in the banner; the update installs as soon as the download
  ends and no download is running.
- The repository `Mustafa38000/Fusely` must be public. The updater reads
  `api.github.com/repos/Mustafa38000/Fusely/releases/latest` without a login;
  on a private repository GitHub answers 404 and the app sees no update.
- Settings, downloads and history live in the user profile, not in
  `C:\Program Files\Fusely`, so they survive an update and an uninstall.

## 6. WebView2: downloaded at install time

Earlier builds carried the 300 MB WebView2 offline installer and the Setup grew
to about 312 MB. It is gone. The Setup now uses Microsoft's small Evergreen
bootstrapper (about 2 MB).

- Detection: `HasWebView2` reads
  `HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`
  (`pv`) and checks `msedgewebview2.exe` under `{commonpf32}` or `{commonpf64}`.
  Both 32-bit and 64-bit registry views are checked.
- Download URL: `https://go.microsoft.com/fwlink/p/?LinkId=2124703`, saved as
  `{tmp}\MicrosoftEdgeWebView2Setup.exe`.
- Visible run: `CreateDownloadPage` shows its own progress bar and percentage.
  Then `CreateOutputMarqueeProgressPage` shows "Installing the Microsoft Edge
  WebView2 Runtime" while a generated
  `{tmp}\fusely-webview2.cmd` runs
  `start "" /wait "<downloader>" /silent /install` and writes
  `%ERRORLEVEL%` to `{tmp}\fusely-webview2.code`. Setup polls that file, or
  `HasWebView2`, every 250 ms for up to 15 minutes and keeps calling
  `InstallPage.Animate` and `WizardForm.Refresh` so the bar moves.
- Silent run: `DownloadTemporaryFile` then `Exec` with no pages.
- If the runtime is still missing, Setup stops and names
  `https://developer.microsoft.com/microsoft-edge/webview2/` for a manual
  install. An update skips all of this when the runtime is present.
- The WebView2 download path could not be tested on the build PC because that
  PC already has the runtime.

## 7. How to build the Setup

Prerequisites on this PC (see `AGENTS.md` section 7 for full paths):

- Rust GNU toolchain and WinLibs GCC on `PATH`.
- Node (bundled with the desktop app), no system Node or npm.
- Inno Setup 6.7.4: `C:\Program Files (x86)\Inno Setup 6\ISCC.exe`.
- Build with no space in the path. `Source Code` has a space, so build the Rust
  part in `C:\fbuild`; `windres` fails otherwise.

Steps:

1. Set the same version in all four files:
   `Cargo.toml`, `app/package.json`, `extension/package.json`,
   `app/src-tauri/tauri.conf.json`. Also update `Cargo.lock` (the workspace
   crates) and the default `-Version` in `build-release.ps1`.
2. Build the extension:
   `cd extension && node build.mjs`. The two manifests must show the version
   as a plain number (`5.5.1`, never `5.5.1-beta`).
3. Build the UI: `cd app && node node_modules/typescript/bin/tsc --noEmit -p .`
   then `node node_modules/vite/bin/vite.js build`. The result is `app/dist`.
4. Build the app in `C:\fbuild`: sync `app/dist`, `app/src-tauri/src`,
   `app/src-tauri/tauri.conf.json`, `Cargo.toml` and `Cargo.lock`, touch a
   source file so Tauri regenerates its context, then
   `cargo build --release -p prism-app`. Copy the new
   `target/release/fusely.exe` (and `WebView2Loader.dll` for GNU) back to
   `Source Code/5.3.2/target/release`.
5. Run the release script:
   `powershell.exe -NoProfile -ExecutionPolicy Bypass -File packaging/windows/build-release.ps1 -Version 5.5.1`.
   It stages `packaging/out/payload-<version>`, builds the Setup, builds the
   thin Update installer from `payload-update-<version>` (no tools), copies
   the two extension zips and writes `SHA256.txt`.
6. Check the output in `Releases/5.5.1`:
   - `Fusely-<version>-x64-Setup.exe`
   - `Fusely-<version>-x64-Update.exe`
   - `Fusely-<version>-chromium.zip`
   - `Fusely-<version>-firefox.zip`
   - `SHA256.txt` — upper-case hashes, two spaces, order chromium, firefox,
     Setup, Update. Check every hash.
   - Open `extension/chromium/manifest.json` in the payload folder and confirm
     the version.
7. Delete `packaging/out` (temporary payload).
8. Update `ROADMAP.md`, `AGENTS.md` and this file with sizes and hashes.

The script accepts the MSVC or the GNU build output. The GNU build needs
`WebView2Loader.dll` beside `fusely.exe`; `fusely.iss` lists it with
`skipifsourcedoesntexist`.

### Optional: look at the wizard without installing

Make a temporary copy of `fusely.iss` with `PrivilegesRequired=lowest`,
`DefaultDirName={localappdata}\FuselyPreview`, and empty `[Files]`, `[Tasks]`,
`[Icons]`, `[Registry]` and `[Run]` sections. Compile that copy and run it.
Delete the preview folder and its uninstall key afterwards. This is how the
5.5.0 wizard was checked on the build PC.

## 8. Traps that already cost time

- **300 MB Setup:** caused by the bundled WebView2 offline installer. Do not
  put it back. The 5.5.3 Setup is 165 MB because it bundles the video tools;
  that is intended. Each auto-update is that large too.
- **Scaling and padding:** a hand-set wizard font, a fixed `WizardSizePercent`
  other than 100, and `WizardImageStretch=no` broke 125 %/150 %. Keep
  `WizardSizePercent=100`, `WizardImageStretch=yes`, and no font override.
- **`{app}` too early:** Inno cannot expand `{app}` before the directory page.
  `InitializeSetup` must not use it. `FuselyAlreadyInstalled` uses
  `WizardDirValue` and is called at `wpReady` and in `PrepareToInstall`.
- **Inno `[Code]` comments are `//`**, not `;`.
- Inno has no `GetTickCount`; polling with `Sleep` and a counter is used.
- `LoadStringFromFile` takes an `AnsiString`.
- The page constructor is `CreateOutputMarqueeProgressPage`, not
  `...WizardPage`.
- The exit code file is needed because `Exec` with `ewNoWait` cannot return the
  child's exit code; `start /wait` in a `.cmd` does.
- **Defender and infected EXEs:** on 2026-12-27 Windows Defender found 209
  infected EXE files in the source tree (`Virus:Win64/Expiro.DD!MTB` and 3 ×
  `Virus:Win32/Expiro.HNW!MTB`): 17 Bun launcher shims in `app/node_modules/.bin`
  and `extension/node_modules/.bin` (589,312 B each), `tsc.exe` in
  `extension/node_modules/@typescript/typescript-win32-x64/lib`, and 191
  build-script EXEs under `target/`. All were removed. `tsc.exe` was replaced
  from the official npm package `@typescript/typescript-win32-x64` 7.0.2;
  `target/` build scripts are generated again by Cargo. Never run
  `node_modules/.bin/*.exe`; use the direct `node` paths above. A scan after the
  cleanup found no threats in the source tree, `C:\fbuild`,
  `C:\Program Files\Fusely` or `Releases/5.5.1`. Scan again after any package
  install.

## 9. What to check after an install

- Wizard pages at 100 %, 125 % and 150 % scaling: welcome, folder (only on a
  fresh install), ready, finished.
- Folder page on a fresh install shows `C:\Program Files\Fusely`.
- An update keeps settings, downloads and history, and the finished text.
- The installed version in Settings > About and in the EXE properties.
- The app starts from the Start menu and from `HKCU\...\Run\Fusely`.
- Uninstall removes the app folder and the Run value.
- On a PC without WebView2: the download page shows progress, then the install
  page, and Fusely starts.
