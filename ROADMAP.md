# Fusely roadmap

Last updated: 2027-01-01. This file is the record of what Fusely has and what
comes next. Add a new section for every release. Keep the newest at the top.

## Current state

- Current source: `Source Code/` (version inside: `5.5.6`)
- Current release: `Releases/5.5.6` (built 2027-01-01, published on GitHub 2027-01-01)
- Status: 5.5.6. Fixed the stuck update banner, the update flow in About, the
  extensions-page button and the extension reload after an update. Full Setup
  164,655,859 B, thin Update 16,890,504 B.

## 5.5.6 — update flow, extension open/reload, stuck banner

Date: 2027-01-01. Folder: `Releases/5.5.6`. Source: `Source Code/`.

Changed:
- Fixed the permanent "Installing Fusely 5.5.5…" banner after an auto-update.
  `update_state` found the install marker, cleared the phase in the reply but
  never saved it, so every later read returned `installing`. It now saves the
  cleared state, and the background step clears a stale `installing` phase
  with no marker. The "Fusely was updated" note stays until the user closes it.
- "Check for updates" in Settings › About now starts the download at once.
  The download progress shows inside the same card and in the banner.
  The dialogs and the full-screen update modal are gone. When the download
  finishes and no download is running, the update installs right away.
- The update installer (`fusely.iss` with `UpdateOnly`) no longer needs admin
  rights: `PrivilegesRequired=lowest`, `Uninstallable=no`, no registry or icon
  entries. It reads the install folder from `HKLM\Software\Fusely\Setup`
  (`InstallDir`), which the full Setup writes. The full Setup (run as admin)
  grants the Users group write access to `{app}` with `icacls`, so later
  silent updates replace files without a UAC prompt. The app starts the
  installer with the `open` verb instead of `runas`.
- "Open extensions page": browsers ignore `chrome://` and `about:` pages on a
  command line. The app now stores the page in the core
  (`pending_open_page`) and puts `openPage` in the extension `hello` reply;
  the extension opens the tab with `tabs.create`. Without a connected
  extension the address is copied so the user can paste it.
- Extension reload after an app update: the extension now compares its
  manifest version with the app version from the `hello` reply and calls
  `runtime.reload()` when an unpacked extension is older (guarded to once per
  5 minutes). `Repair` also refreshes the extension copies before it registers
  the native host. The outdated-extension text no longer asks for a manual
  reload on the extensions page.
- Version 5.5.6 in all four version files and `Cargo.lock`.

Files in `Releases/5.5.6`:
- `Fusely-5.5.6-x64-Setup.exe` 164,655,859 B, SHA-256
  `3D7802C28AB9AF1A43C22F2BCDEACB2B0732379938AEB00E740DDC29DD41D2DB`
- `Fusely-5.5.6-x64-Update.exe` 16,890,504 B, SHA-256
  `E96678D17672D9DA9DEC9D6704EA3CEA2D36FC5D45D00E66BBC162E4D024640C`
- `Fusely-5.5.6-chromium.zip` 90,476 B, SHA-256
  `0A205E5D35A0FC05C0D7495DB91574627B14E4AADF561E29BCF20E2CAC2CD64B`
- `Fusely-5.5.6-firefox.zip` 90,199 B, SHA-256
  `7B77FE5E1A64EC99DC01B3A4E57944BCB16639B0E99AE3E10AD222BD363CE611`

Scan before upload (AGENTS section 10): Windows Defender scanned the source
tree and `Releases/5.5.6` on 2027-01-01, both exit code 0, no threats.

Published 2027-01-01: commit `eb08d59` pushed to `origin/master`, tag `v5.5.6`
pushed, GitHub release v5.5.6 created (id 506403382) with the 4 assets above;
all 4 asset digests match `SHA256.txt`. `releases/latest` now returns v5.5.6.

Unverified: the new About download/install flow, the no-admin update installer
taken from 5.5.5 (that install has no Users write access yet, so one more
admin run is needed), the extension self-reload and the extensions-page tab
were not run in the installed app; not installed on a clean PC. The Apps list
uninstall entry keeps the version of the last full Setup, because the
non-admin update installer cannot write HKLM.

## 5.5.5 — thin auto-update test release

Date: 2027-01-01. Folder: `Releases/5.5.5`. Source: `Source Code/`.

- Same code as 5.5.4; only the version changed. Made to watch the 5.5.4
  auto-update in action.
- Files: `Fusely-5.5.5-x64-Setup.exe` 164,644,015 B, SHA-256
  `60DDB56610A722AAFE49A66E5035250BEF3B5B01AD08C8FDE2894956A7DD9BDA`;
  `Fusely-5.5.5-x64-Update.exe` 16,872,601 B, SHA-256
  `A346C26F31BECB32915FC5714EBE16D7F19707EC412BB6D3E0A7F42199442A`;
  chromium 90,267 B, firefox 89,989 B.
- Scan before upload: Windows Defender scanned the source tree and
  `Releases/5.5.5` on 2027-01-01, both exit code 0, no threats.
- Test on this PC (existing 5.5.3 install with tools in `{app}\tools` and
  `%APPDATA%\Fusely\tools`): the thin 5.5.4 Update installer was run silently
  over it (version 5.5.4, tools hashes unchanged), then the app's own
  auto-update found 5.5.5 and downloaded 16,872,601 B to
  `%APPDATA%\Fusely\update-cache` (SHA-256 = the Update asset), installed it
  silently and started Fusely 5.5.5. Tool hashes stayed the same in both
  tools folders.


## 5.5.4 — small update download (no tools again)

Date: 2027-01-01. Folder: `Releases/5.5.4`. Source: `Source Code/`.

Changed:
- The auto-update downloaded the full 165 MB Setup every time, because the
  Setup now carries the video tools. `build-release.ps1` now builds a second
  thin installer, `Fusely-<version>-x64-Update.exe` (16,875,095 B), from the
  same `fusely.iss` and a payload without `tools\`.
- `github_update` in `app/src-tauri/src/updates.rs` prefers the
  `-x64-Update.exe` asset and falls back to the full Setup. The tools already
  installed in `{app}\tools` are left as they are.
- `SHA256.txt` now lists four files (chromium, firefox, Setup, Update).
- Version 5.5.4 in all four version files and `Cargo.lock`.

Files in `Releases/5.5.4`:
- `Fusely-5.5.4-x64-Setup.exe` 164,638,248 B, SHA-256
  `67F7E46139A481B833977A93EBA70139ED3574DC24ABEA0E1F3690F6EE9CAB6E`
- `Fusely-5.5.4-x64-Update.exe` 16,875,095 B, SHA-256
  `A8DC809C97847E92A3EB38E4C154F2E4E2C31826CAEB14CE55A55E83FC95C456`
- `Fusely-5.5.4-chromium.zip` 90,265 B, SHA-256
  `A5A4234923A04011A5A598E88DF7154244DCF4930D73DE14CC34248ADD3363EF`
- `Fusely-5.5.4-firefox.zip` 89,989 B, SHA-256
  `9A0774086D1E5CA0379B6778E1C7A48D7E274BA1B9040E642F8B7FCEB8A4762C`

Scan before upload (AGENTS section 10): Windows Defender scanned the source
tree and `Releases/5.5.4` on 2027-01-01, both exit code 0, no threats.

Unverified: not installed on a clean PC; the thin Update installer was not
run over an existing install, and the 5.5.3 → 5.5.4 auto-update download was
not observed. Versions before 5.5.4 still download the full Setup once.

Note: 5.5.3's GitHub release was created while the repository was private.
The updater reads the releases API without a login, so 5.5.2/5.5.3 saw no
update until the repository was made public.

## 5.5.3 — video tools bundled, YouTube sign-in retry

Date: 2026-12-31. Folder: `Releases/5.5.3`. Source: `Source Code/`.

Changed:
- The Setup ships the video tools (yt-dlp, Deno, FFmpeg, FFprobe) in
  `{app}\tools`. `prism_video::tools::seed_bundled_tools`, called from
  `Core::start`, copies them into `%APPDATA%\Fusely\tools` on start when
  missing (hard links when both folders are on one volume), so a fresh
  install needs no download on the first video. Existing tools and archive
  stamps are kept.
- YouTube's "Sign in to confirm you're not a bot" check is retried with
  browser cookies even when the extension has not reported its browser yet:
  Firefox, Chrome, Edge and Brave are tried in turn
  (`browser_cookie_candidates` in `prism-video/src/lib.rs`).
- The Download video window now shows a short sentence for the bot check
  instead of yt-dlp's raw cookie flags (`readable_probe_error`, applied by
  `probe_video_for_window`).
- `build-release.ps1` now writes to `Apps/Fusely/Releases` (it wrote to
  `Apps/Releases` before) and stages the video tools from
  `packaging/windows/tools`, else from `%APPDATA%\Fusely\tools`.
- Fixed a stale ignored macOS test call (`install_martin_riedl` signature).
- Version 5.5.3 in all four version files and `Cargo.lock`.

Setup: `Fusely-5.5.3-x64-Setup.exe`, 164,668,033 B, SHA-256
`3E54DF63D0B3F08F2D6A5B6436EF852993AF1D156B9176337AAF78D213EA20C0`.
Extension zips: chromium `6559F6DBF13F328275432717B344453B98FCB82086B677590911E7DC503B3B01`
(90,266 B), firefox `06F4DDEDBD12F1169AA83A112614459482FED51F9141F33AB280F294ED4F3F55`
(89,991 B).

Unverified: not installed on a fresh PC; the tool seeding and the bundled
tools were not run in the installed app. Windows Defender scan of the source
and Setup was not run for this version (do it before any upload, AGENTS
section 9).

## 5.5.2 — GitHub-based update checks

Date: 2026-12-28. Folder: `Releases/5.5.2`. Source: `Source Code/5.3.2`.

- Update checks now read the latest GitHub release instead of the Control Center
  license server. The unused `kind` field was removed from `GithubRelease`.
- Scan before upload (per AGENTS.md section 10): source tree and
  `Releases/5.5.2` both scanned with Windows Defender, exit code 0, no threats.
- Commit 16188eb pushed to origin/master. GitHub release v5.5.2 created with
  all three assets.

## 5.5.1 — smaller list menu, fixed progress window, updater texts

Date: 2026-12-27. Folder: `Releases/5.5.1`. Source: `Source Code/5.3.2`
(the folder name is the old one; the tree holds 5.5.1).

Changed:

- The download list's right-click menu no longer has Move to folder…, Move to
  queue, Move up in queue or Move down in queue. Remove from queue stays. An
  empty queue now says to pick the queue in the Download File dialog.
- The download progress window keeps its size: it cannot be resized and a
  double click on its title bar does not maximize it. The details window can
  still be resized.
- Settings and the other in-window sheets can move the main window: dragging
  their header moves it.
- The Setup offers `C:\Program Files\Fusely` as the install folder
  (`{commonpf}\Fusely`).
- All 13 translations have the 5.5.0 updater texts; three texts the code no
  longer uses were removed. The i18n test passes without changes.
- The version is 5.5.1 in `Cargo.toml`, `app/package.json`,
  `extension/package.json` and `tauri.conf.json`.
- `SETUP.md` is new: the one reference for the installer (facts, wizard
  design, install path, WebView2 flow, build steps, traps).

Security:

- Windows Defender found the Expiro file infector in 209 EXE files in the
  source tree: `.bin` shims in both `node_modules` folders, one `tsc.exe`, and
  build-script EXEs under `target/`. They were removed, `tsc.exe` was replaced
  from npm, and scans of the source, `C:\fbuild`, the install folder and this
  release found no threats. The shipped Setup was already clean.

Setup: `Fusely-5.5.1-x64-Setup.exe`, 16,897,064 B, SHA-256
`6CAAE50083FAA8FAE9B6DCDF23D765595FC82DB826CCE0635EC35CF7BE53113A`.
The extension zips are built again for 5.5.1 (`39B3565A…`, 90,269 B;
`4746A632…`, 89,992 B).

## 5.5.0 — automatic updates, compact menu, settings layout

Date: 2026-12-27. Folder: `Releases/5.5.0`. Source: `Source Code/5.3.2`
(the folder name is the old one; the tree holds 5.5.0).

New:

- Updates are mandatory. Fusely checks every hour whatever the installer task
  said, downloads the signed installer in the background, and installs it by
  itself as soon as no download is running. The setup runs without its own
  window, and the new version starts in the tray. The window shows the phase
  (downloading, downloaded and waiting, installing) and a note after a silent
  update.
- The Setup and the Update no longer offer the "hourly update checks" task; it
  is always on.

Changed:

- Settings > Appearance: the progress styles are Lighting, Thunder, Simple.
  Lightning is the default.
- Settings > About: the name, version and links now sit beside the Updates
  card, not above it. The hourly-check switch is gone from that page.
- The right-click menu of the download list is more compact (24 px rows,
  smaller text, tighter separators), so the last items fit without scrolling.

Design:

- New `DESIGN.md` (in `Apps/Fusely/` and in the source tree) is the short
  design spec: colour, type, space, materials, motion, components, and the
  rules the Windows setup follows.
- The setup follows it: dark wizard with the title bar, black background, the
  Fusely red accent line and brand, white headings, and secondary body text.

Fixed:

- Tooltips in dark mode were black text on the dark tooltip surface. The
  tooltip now sets its own colours (`#f4f5f8` on `#22242c`) in both themes, so
  no theme's "inverse" colour can darken the text.
- Settings rows took 54 px each and needed a lot of scrolling. Rows are now
  42 px, with smaller page and group spacing.
- The browser extension step said "Copy & open Chrome" and copied the address.
  The button now says "Open extensions page" and opens the browser on
  `chrome://extensions` (or the browser's own extensions page).
- `fusely.iss` had version checks and older-compiler fallbacks. It now has one
  code path for Inno Setup 6.7.4: always the dark wizard, always the native
  host hash check, and `WebView2Loader.dll` listed once with
  `skipifsourcedoesntexist`.

Installer rework (2026-12-27, same version, rebuilt):

- One installer only. `Fusely-<version>-x64-Setup.exe` installs Fusely on a new
  PC and updates an older Fusely in place, keeping settings, downloads and
  history. The app's silent update downloads this same file. The thin
  `Update.exe` and `build-update.ps1` are gone.
- The Setup is 312 MB smaller: the 300 MB WebView2 offline installer is no
  longer inside it. When this PC has no Microsoft Edge WebView2 Runtime, Setup
  shows that the runtime is missing, downloads the small Microsoft downloader
  on a page with a real progress bar and percentage, then installs it on a
  second page with a moving progress bar. With internet missing, it stops and
  names the Microsoft page for a manual install. An update skips all of this,
  because the runtime is already there.
- The wizard no longer sets the font by hand, which broke text scaling at
  125 % and 150 %. The wizard image is stretched to the image area, so the black
  gaps around it are gone (`WizardSizePercent=100`, `WizardImageStretch=yes`).
- The Ready page button now says Install on a new PC and Update over an
  existing Fusely, and the page explains that settings and downloads are kept.
  The welcome, ready and finished texts were rewritten; the duplicated
  "Fusely Update  {#AppVersion}" title and the file-list messages that dropped
  the application names are gone.
- Double-clicking a running download opened a second window for it. When its
  progress window is open, Fusely now brings that window to the front.
- The Thunder animation left a trail of the last frame on high-DPI screens
  (125 %, 150 %, 200 %). The canvas is now cleared in full every frame.

Files: Setup 16,897,037 B, chromium zip 90,270 B, firefox zip 89,986 B, plus
`SHA256.txt`. There is no Update EXE.

Hashes: Setup `6680186E…985CD`, chromium `D960DA66…53A290`, firefox
`A4E500DB…9D91B8`.

The Setup went from 312 MB to 16.9 MB. The 300 MB webview offline installer
is gone; Setup now downloads the 2 MB Microsoft downloader when the runtime is
missing.

Built with:

- Rust 1.101.0, `x86_64-pc-windows-gnu` target with WinLibs GCC 16.2.0, from a
  copy of the source at `C:\fbuild` (the folder name `Source Code` has a space,
  and `windres` cannot use a path with a space).
- Inno Setup 6.7.4, installed per machine (`Program Files (x86)`). The setup
  uses the dark wizard style, so it needs 6.6 or newer. `fusely.iss` has one
  code path: no version checks and no older-compiler fallbacks. The native
  host is always replaced when its hash differs.
- The GNU build loads WebView2 from `WebView2Loader.dll`, so the DLL now goes
  into the app folder, in the Setup and in the Update. Without it the app
  stopped with "WebView2Loader.dll was not found". `fusely.iss` always lists
  the DLL with `skipifsourcedoesntexist`; an MSVC build has the loader inside
  `fusely.exe` and simply has no file to copy.
- The wizard images are `packaging/windows/wizard-image.bmp` (164x314) and
  `wizard-small.bmp` (55x55), made from `app/src-tauri/icons/icon.png` on
  black. They stay `.bmp` files.

Open items:

- Install the Setup or the Update as admin and confirm: no update checkbox in
  setup, About layout, Lightning default, compact menu, one window per
  download, and no trail at 150 % scaling.
- The automatic update loop is not tested against the live release feed: it
  needs a newer signed release to try.
- The browser extension zips were rebuilt from the 5.3.2 bundles with only the
  manifest version changed, because the virus scanner on this PC blocks
  `esbuild.exe` (no extension source changed in 5.5.0).

## 5.3.2 — extension reload, pause percent, video finalizing, resume state

Date: 2026-12-22. Folder: `Releases/5.3.2`.

Fixed:

- The browser extension did not update on reload. The app now mirrors extension
  files in place instead of swapping the whole folder, so Chrome reads the new
  build.
- A paused download flickered to an older percent. Pause now keeps the last
  live percent and byte count.
- A long video took too long to finalize. Videos longer than 10 minutes skip
  the second `+faststart` pass.
- A resumed video looked like it was fetching again. It now starts in the
  downloading state.

Files: Setup 312,943,680 B, Update 17,536,959 B, chromium zip 90,270 B,
firefox zip 89,985 B, plus `SHA256.txt`.

Hashes: Setup `FBB4EA3D…33B2269`, Update `B11E02CB…918BEE`, chromium
`57F9A18B…5EFA1C`, firefox `0D6BB968…00C32A7`.

Open items:

- Install the Setup or the Update as admin and confirm: extension updates on
  reload, paused rows keep their percent, long videos finalize faster, and
  resumed videos show downloading.
- The source folder is `Source Code/5.3.2` and holds version 5.3.2.

## 5.3.0 — update banner and YouTube resume

Date: 2026-12-21. Folder: `Releases/5.3.0`.

Fixed:

- The app asked for an update that was already installed. The saved update
  entry is now cleared when an update installs, and any saved or offered
  version that is not newer than the running one is ignored.
- A YouTube video that failed with "Sign in to confirm you're not a bot" did not
  resume. The video downloader now retries with the cookies of the browser that
  holds the Fusely extension, but only when the user set no browser under
  "Cookies from browser".

Also in this build: the 5.2.0-beta changes (progress styles, live preview,
optimistic pause, video percent) and the extension manifest version fix.

Fixed late in this build:

- The browser extension ignored the Fusely "Video button" settings. It now
  takes the button look (pill or small icon) and the minimum video length from
  the app. Coming back to the browser from the Fusely window picks up a switch
  at once, not after a minute.

Files: Setup 312,950,075 B, Update 17,543,352 B, chromium zip 90,119 B,
firefox zip 89,842 B, plus `SHA256.txt`.

Hashes: Setup `4B201805…FFBF79C`, Update `F93A4D10…E402B44D`, chromium
`158E2552…EDA5819C`, firefox `65CD173C…B98254C`.

Open items:

- Install the Setup or the Update as admin and confirm: no update banner after
  the update, a failed YouTube download resumes, the video percent shows, and
  pause looks instant.
- The source folder is still named `5.1.2 - Copy`, but it holds version 5.3.0.

## 5.2.0-beta — progress styles and a live preview

Date: 2026-12-21. Folder: `Releases/5.2.0-beta`.

New:

- Three download progress styles: Thunder, Lightning and Simple. The user picks
  one in Settings > Appearance.
- Odometer-style percent counter that rolls to the new number.
- Live preview in Settings that shows the selected style at a small scale
  (552x256 window scaled to 0.6 inside a 332x154 frame).
- Completion burst animation when a download finishes.
- Brightness settings.

Fixed:

- The style choice did not save. The Rust settings type dropped the key when it
  saved, so it was lost on restart. `prism-core/src/settings.rs` now has
  `download_style`.
- The Settings preview squeezed the label column, so the text broke to one word
  per line. The preview now sits in its own fixed frame.
- The extension failed to load with "Required value 'version' is missing or
  invalid". The manifest carried `5.2.0-beta`, which Chrome rejects.
  `extension/build.mjs` now writes the numeric part only.

Files: Setup 312,939,922 B, Update 17,533,199 B, chromium zip 89,810 B,
firefox zip 89,532 B, plus `SHA256.txt`.

Open items:

- Install the Setup as admin and confirm the program, the style saving after a
  restart, and the extension load in Chrome.
- Fold these changes into the 5.2.0 final release.

## 5.1.2

Date: 2026-12-18. Folder: `Releases/5.1.2`.

- Rebuild of the 5.1.x line with the Windows Setup and the thin Update.
- Files: Setup 312,969,690 B, Update 17,562,969 B, chromium zip 89,809 B,
  firefox zip 89,535 B.

## 5.1.1

Date: 2026-12-18. Folder: `Releases/5.1.1`. Small follow-up build on 5.1.0.

## 5.1.0

Date: 2026-12-17. Folder: `Releases/5.1.0`.

- First release built with the `Fusely-<version>-x64-Setup.exe` name and the
  thin `Update.exe`, from `packaging/windows/fusely.iss`.

## 4.0.0

Date: 2026-12-17. Folder: `Releases/4.0.0`.

- Video picker work. A screenshot of it is saved in that release folder.
- The WebView2 offline installer for every later Setup comes from
  `Dependencies/4.0.0/Windows/`.

## 1.3.1

Date: 2026-12-07 to 2026-12-16. Folder: `Releases/1.3.1`.

- Progress window fixes, a tray fix, and a progress fix.
- Portable zips only at first, then the first `Fusely-1.3.1-x64-Setup.exe`.

## Next

Order is a suggestion, not a promise.

1. Install 5.2.0-beta on this PC and check the three open items above.
2. Fix any bug the beta shows, then build `5.2.0` (drop the `-beta` suffix).
3. Keep one source tree per version. Delete the old `5.1.2 - Copy` folder after
   the new tree builds and is in use.
4. Publish the release: upload the five files from `Releases/<version>/` and
   quote the `SHA256.txt` values on the download page.

## How to update this file

For every release, add a section at the top under "Current state" with the date,
the version, what is new, what is fixed, the file sizes, and what is still not
verified. Move the old "Current state" lines down. Never delete an old section.
