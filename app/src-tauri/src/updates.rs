//! Signed update checks and installation for Fusely.

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use prism_core::manager::Core;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::UpdaterExt;

use crate::commands::CmdResult;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current: String,
    pub notes: Option<String>,
    /// `false` where the app can't replace itself (deb/rpm, portable): offer the website instead.
    pub can_install: bool,
}

const APP_CHECK_INTERVAL: u64 = 60 * 60;
const DAILY: u64 = 24 * 60 * 60;
const APP_CHECK_FILE: &str = "app-update-check.json";
const TOOLS_CHECK_FILE: &str = "video-tools-check";
const UPDATE_STATE_FILE: &str = "update-state.json";
/// Written just before the silent installer starts, so the next start knows it came from an update.
const UPDATE_MARKER_FILE: &str = "update-installing.json";
static RELEASE_CHECK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// What the updater is doing now. Saved to disk, so a window opened at any time shows it:
/// the check and the download run in the background, and the install waits for the downloads
/// to finish.
#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct UpdateState {
    /// "idle", "downloading", "ready" (downloaded, waiting for the downloads to end), "installing".
    pub phase: String,
    pub version: String,
    pub received: u64,
    pub total: u64,
    pub error: String,
    /// The app started after a silent update: the window shows it once.
    pub just_updated: bool,
}

fn update_state_path(dir: &Path) -> PathBuf {
    dir.join(UPDATE_STATE_FILE)
}

fn read_update_state(dir: &Path) -> UpdateState {
    serde_json::from_slice(&std::fs::read(update_state_path(dir)).unwrap_or_default()).unwrap_or_default()
}

fn save_update_state(dir: &Path, state: &UpdateState) -> CmdResult<()> {
    let path = update_state_path(dir);
    let tmp = path.with_extension("tmp");
    let bytes = serde_json::to_vec(state).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, bytes).and_then(|_| std::fs::rename(&tmp, &path)).map_err(|e| e.to_string())
}

#[derive(Default, Deserialize, Serialize)]
struct ReleaseCheck {
    checked_at: u64,
    available: Option<UpdateInfo>,
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()
}

fn app_update_due(last: u64, now: u64) -> bool {
    last == 0 || now.checked_sub(last).is_none_or(|age| age >= APP_CHECK_INTERVAL)
}

fn daily_due(last: u64, now: u64) -> bool {
    last == 0 || now.checked_sub(last).is_none_or(|age| age >= DAILY)
}

fn read_release_check(path: &Path) -> ReleaseCheck {
    let mut saved: ReleaseCheck = std::fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    // Clear a saved update when it no longer applies: the app moved to another version,
    // or the offered version is not newer than what is installed (for example right after an
    // auto-update, where the old entry would otherwise keep offering the same version).
    if saved.available.as_ref().is_some_and(|u| {
        u.current != prism_core::APP_VERSION
            || semver::Version::parse(&u.version)
                .ok()
                .zip(semver::Version::parse(prism_core::APP_VERSION).ok())
                .is_some_and(|(offered, installed)| offered <= installed)
    }) {
        saved = ReleaseCheck::default();
    }
    saved
}

fn save_release_check(path: &Path, saved: &ReleaseCheck) -> CmdResult<()> {
    let tmp = path.with_extension("tmp");
    let bytes = serde_json::to_vec(saved).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, bytes).and_then(|_| std::fs::rename(&tmp, path)).map_err(|e| e.to_string())
}

pub fn start_update_checks(app: &AppHandle, core: &Core) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut ticks = tokio::time::interval(Duration::from_secs(60));
        ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticks.tick().await;
            // Updates are mandatory: a check every hour, whatever the installer's task was.
            if let Err(error) = check_and_record(&app, true).await {
                tracing::info!(%error, "Fusely update check");
            }
            // Then download the offered version, and install it while nothing is downloading.
            if let Err(error) = auto_update_step(&app).await {
                tracing::info!(%error, "Fusely automatic update");
            }
        }
    });

    let core = core.clone();
    tauri::async_runtime::spawn(async move {
        let stamp = core.data_dir().join(TOOLS_CHECK_FILE);
        let mut last = std::fs::read_to_string(&stamp)
            .ok()
            .and_then(|text| text.trim().parse().ok())
            .unwrap_or(0);
        let mut ticks = tokio::time::interval(Duration::from_secs(60));
        ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticks.tick().await;
            let current = now();
            if (last == 0 || core.settings().video.auto_update) && daily_due(last, current) {
                last = current;
                if let Err(error) = std::fs::write(&stamp, last.to_string()) {
                    tracing::warn!(%error, "Could not save the video tool check time");
                }
                tracing::info!("Checking the Fusely video tools");
                if let Err(error) = core.maintain_video_tools().await {
                    tracing::warn!(%error, "Video tool check did not finish");
                }
            }
        }
    });
}

#[tauri::command]
pub fn available_update(core: State<'_, Core>) -> Option<UpdateInfo> {
    read_release_check(&core.data_dir().join(APP_CHECK_FILE)).available
}

/// Takes the marker the silent installer leaves behind and reports whether this start is the
/// new version. The marker is removed at once, so it is handled only once.
fn take_update_marker(dir: &Path) -> Option<bool> {
    let marker = dir.join(UPDATE_MARKER_FILE);
    let version = std::fs::read_to_string(&marker).ok()?;
    let _ = std::fs::remove_file(&marker);
    Some(version.trim() == prism_core::APP_VERSION)
}

/// The updater's state for the window: downloading, ready to install, installing, or nothing.
#[tauri::command]
pub fn update_state(core: State<'_, Core>) -> UpdateState {
    let dir = core.data_dir();
    let mut state = read_update_state(&dir);
    if let Some(updated) = take_update_marker(&dir) {
        // The silent installer ran: the app that starts now is the new version. A leftover
        // "installing" state from an older start must not keep the banner on screen.
        state = UpdateState { just_updated: updated, ..UpdateState::default() };
    } else if state.phase == "installing" {
        // No marker: the install never started (or an old version left this state behind).
        state = UpdateState { just_updated: state.just_updated, ..UpdateState::default() };
    }
    let out = state.clone();
    if state.just_updated || state != read_update_state(&dir) {
        // The "was updated" note is shown once; the saved state stays clean from now on.
        let stored = UpdateState { just_updated: false, ..state };
        let _ = save_update_state(&dir, &stored);
    }
    out
}

/// Only installs the updater can replace in place: the per-user setup (NSIS), the macOS app
/// and the AppImage. MSI (per-machine) would get a second, per-user copy, deb/rpm belong to the
/// package manager and the portable zip must stay portable — those get the website instead.
fn can_self_update() -> bool {
    use tauri::utils::config::BundleType;
    // Microsoft Store installs are updated by the Store.
    if crate::packaged::is_packaged() {
        return false;
    }
    let portable = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().map(|d| d.join("portable.txt").exists()))
        .unwrap_or(false);
    if portable {
        return false;
    }
    match tauri::utils::platform::bundle_type() {
        Some(BundleType::Nsis | BundleType::App) => true,
        Some(BundleType::AppImage) => std::env::var_os("APPIMAGE").is_some(),
        _ => false,
    }
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> CmdResult<Option<UpdateInfo>> {
    if crate::packaged::is_packaged() {
        return Err("This installation is managed by Microsoft Store. Check for updates in the Store.".into());
    }
    let available = check_and_record(&app, false).await?;
    // A manual check starts the download at once, instead of waiting for the next minute tick.
    if available.as_ref().is_some_and(|info| info.can_install) {
        let handle = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(error) = auto_update_step(&handle).await {
                tracing::info!(%error, "Fusely update download after a manual check");
            }
        });
    }
    Ok(available)
}

async fn check_and_record(app: &AppHandle, automatic: bool) -> CmdResult<Option<UpdateInfo>> {
    // The Store installs updates itself: never offer a download from GitHub there.
    if crate::packaged::is_packaged() {
        return Ok(None);
    }
    let _check = RELEASE_CHECK.lock().await;
    let path: PathBuf = app.state::<Core>().data_dir().join(APP_CHECK_FILE);
    let mut saved = read_release_check(&path);
    let current = now();
    if automatic && !app_update_due(saved.checked_at, current) {
        return Ok(saved.available);
    }
    // A login without network access should not suppress checks for a whole hour.
    // If the request fails the scheduler can retry in fifteen minutes.
    saved.checked_at = current.saturating_sub(APP_CHECK_INTERVAL - 15 * 60);
    save_release_check(&path, &saved)?;

    let configured = app.config().plugins.0.get("updater")
        .and_then(|config| config.get("endpoints"))
        .and_then(serde_json::Value::as_array)
        .is_some_and(|endpoints| !endpoints.is_empty());
    saved.available = if configured {
        let update = app.updater().map_err(|e| e.to_string())?
            .check().await.map_err(|e| e.to_string())?;
        update.map(|u| UpdateInfo {
            version: u.version.clone(),
            current: u.current_version.clone(),
            notes: u.body.clone(),
            can_install: can_self_update(),
        })
    } else {
        #[cfg(windows)]
        {
            github_update().await?.map(|release| release.info())
        }
        #[cfg(not(windows))]
        return Err("The Fusely release feed is not configured.".into());
    };
    saved.checked_at = current;
    save_release_check(&path, &saved)?;
    if automatic && let Some(info) = &saved.available {
        use tauri_plugin_notification::NotificationExt;
        static NOTIFIED: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());
        let mut last = NOTIFIED.lock().unwrap_or_else(|e| e.into_inner());
        if *last != info.version {
            *last = info.version.clone();
            if !app.get_webview_window("main").is_some_and(|w| w.is_focused().unwrap_or(false)) {
                let _ = app.notification().builder().title("Fusely update available")
                    .body(format!("Fusely {} is ready. Open Fusely to update.", info.version)).show();
            }
        }
    }
    let _ = app.emit("app-update-result", &saved.available);
    Ok(saved.available)
}

#[cfg(windows)]
async fn github_update() -> CmdResult<Option<GithubRelease>> {
    #[derive(Deserialize)]
    struct Asset {
        name: String,
        browser_download_url: String,
        size: u64,
        digest: Option<String>,
    }
    #[derive(Deserialize)]
    struct Release {
        tag_name: String,
        body: Option<String>,
        assets: Vec<Asset>,
    }

    const REPO: &str = "Mustafa38000/Fusely";
    let url = format!("https://api.github.com/repos/{REPO}/releases/latest");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Fusely")
        .build().map_err(|e| e.to_string())?;
    let response = client.get(&url).send().await.map_err(|e| e.to_string())?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(format!("GitHub returned HTTP {}.", response.status()));
    }
    let release: Release = response.json().await.map_err(|e| e.to_string())?;
    let version = release.tag_name.trim_start_matches('v').to_string();
    let latest = semver::Version::parse(&version).map_err(|e| e.to_string())?;
    let installed = semver::Version::parse(prism_core::APP_VERSION).map_err(|e| e.to_string())?;
    if !(latest > installed) {
        return Ok(None);
    }
    // The update installer has no video tools, so the app does not download the
    // tools again on every update. The full Setup is the fallback.
    let asset = release.assets.iter().find(|a| a.name.ends_with("-x64-Update.exe"))
        .or_else(|| release.assets.iter().find(|a| {
            a.name.ends_with("-x64-Setup.exe") || a.name.ends_with("Setup.exe")
        }))
        .ok_or("No installer asset found in the latest GitHub release.")?;
    let sha256 = asset.digest.as_deref()
        .and_then(|d| d.strip_prefix("sha256:"))
        .map(|s| s.to_string())
        .ok_or("The release asset has no SHA-256 digest.")?;
    if sha256.len() != 64 || !sha256.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return Err("Invalid SHA-256 digest on the release asset.".into());
    }
    if asset.size < 1024 || asset.size > 2 * 1024 * 1024 * 1024 {
        return Err("Invalid installer size.".into());
    }
    Ok(Some(GithubRelease {
        version,
        url: asset.browser_download_url.clone(),
        sha256,
        bytes: asset.size,
        notes: release.body.clone(),
    }))
}


#[cfg(windows)]
#[derive(Deserialize)]
struct GithubRelease {
    version: String,
    url: String,
    sha256: String,
    bytes: u64,
    notes: Option<String>,
}

#[cfg(windows)]
impl GithubRelease {
    fn info(&self) -> UpdateInfo {
        UpdateInfo {
            version: self.version.clone(),
            current: prism_core::APP_VERSION.into(),
            notes: self.notes.clone(),
            can_install: is_inno_installation(),
        }
    }
}

#[cfg(windows)]
fn is_inno_installation() -> bool {
    std::env::current_exe().ok().and_then(|exe| {
        exe.parent().map(|dir| dir.join("unins000.exe").is_file() && !dir.join("portable.txt").exists())
    }).unwrap_or(false)
}

#[cfg(windows)]
async fn install_github_update(app: &AppHandle) -> CmdResult<()> {
    use ring::digest::{Context, SHA256};
    use tokio::io::AsyncWriteExt;

    static INSTALLING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _install = INSTALLING.try_lock().map_err(|_| "An update is already downloading.")?;
    if !is_inno_installation() {
        return Err("This installation must be updated by hand.".into());
    }
    let release = github_update().await?.ok_or("Fusely is up to date.")?;
    let mut response = reqwest::Client::builder()
        .timeout(Duration::from_secs(20 * 60))
        .build().map_err(|error| error.to_string())?
        .get(&release.url).send().await.map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?;
    if response.content_length().is_some_and(|bytes| bytes != release.bytes) {
        return Err("The installer size does not match the signed release.".into());
    }
    let cache = app.state::<Core>().data_dir().join("update-cache");
    std::fs::create_dir_all(&cache).map_err(|error| error.to_string())?;
    let tmp = tempfile::Builder::new().prefix("Fusely-update-").suffix(".exe")
        .tempfile_in(cache).map_err(|error| error.to_string())?;
    let mut file = tokio::fs::File::from_std(tmp.reopen().map_err(|error| error.to_string())?);
    let mut received = 0u64;
    let mut digest = Context::new(&SHA256);
    while let Some(chunk) = response.chunk().await.map_err(|error| error.to_string())? {
        received += chunk.len() as u64;
        if received > release.bytes {
            return Err("The installer exceeds the signed release size.".into());
        }
        digest.update(&chunk);
        file.write_all(&chunk).await.map_err(|error| error.to_string())?;
        let _ = app.emit("update-progress", (received, Some(release.bytes)));
    }
    let sha: String = digest.finish().as_ref().iter().map(|byte| format!("{byte:02x}")).collect();
    if received != release.bytes || sha != release.sha256 {
        return Err("The installer failed its signed SHA-256 check.".into());
    }
    file.flush().await.map_err(|error| error.to_string())?;
    file.sync_all().await.map_err(|error| error.to_string())?;
    drop(file);
    // The installer is about to replace this version, so drop the saved update entry now:
    // otherwise the new version would still be offered the one it just installed.
    let _ = save_release_check(
        &app.state::<Core>().data_dir().join(APP_CHECK_FILE),
        &ReleaseCheck { checked_at: now(), available: None },
    );
    let _ = app.emit("app-update-result", Option::<UpdateInfo>::None);
    let (_, path) = tmp.keep().map_err(|error| error.to_string())?;
    // Kept in the update cache: the silent install runs from there, and a failed start can be
    // tried again without downloading the installer once more.
    let target = cached_installer(app, &release.version);
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    std::fs::rename(&path, &target).map_err(|error| error.to_string())?;
    let state = UpdateState {
        phase: "ready".into(),
        version: release.version.clone(),
        received,
        total: release.bytes,
        ..UpdateState::default()
    };
    save_update_state(&app.state::<Core>().data_dir(), &state)?;
    // No installer window: the setup runs silently and starts the new version.
    install_cached(app, &state).await
}

/// One step of the automatic update: fetch the installer, then install it while no download is
/// running. Called once a minute, after the hourly check.
async fn auto_update_step(app: &AppHandle) -> CmdResult<()> {
    #[cfg(not(windows))]
    {
        // Other systems keep the update button: their install is not silent.
        let _ = app;
        Ok(())
    }
    #[cfg(windows)]
    {
        if crate::packaged::is_packaged() {
            return Ok(());
        }
        let core = app.state::<Core>();
        let dir = core.data_dir();
        let offered = read_release_check(&dir.join(APP_CHECK_FILE)).available;
        let mut state = read_update_state(&dir);
        if let Some(updated) = take_update_marker(&dir) {
            // The silent installer ran: clear "installing" so the banner goes away.
            state = UpdateState { just_updated: updated, ..UpdateState::default() };
            let _ = save_update_state(&dir, &state);
            let _ = app.emit("update-state", state.clone());
        } else if state.phase == "installing" {
            // No marker: an install that never started, or a state left by an older version.
            state = UpdateState { just_updated: state.just_updated, ..UpdateState::default() };
            let _ = save_update_state(&dir, &state);
            let _ = app.emit("update-state", state.clone());
        }
        let Some(info) = offered.filter(|info| info.can_install) else {
            if matches!(state.phase.as_str(), "downloading" | "ready") {
                let _ = save_update_state(&dir, &UpdateState::default());
                let _ = app.emit("update-state", UpdateState::default());
            }
            return Ok(());
        };
        if state.version != info.version && matches!(state.phase.as_str(), "downloading" | "ready") {
            state = UpdateState::default();
            let _ = save_update_state(&dir, &state);
        }
        match state.phase.as_str() {
            "downloading" => Ok(()),
            "ready" => {
                // A running download must not be cut in half: wait for the next step.
                if core.active_count() > 0 {
                    return Ok(());
                }
                install_cached(app, &state).await
            }
            _ => download_in_background(app, &info).await,
        }
    }
}

#[cfg(windows)]
fn cached_installer(app: &AppHandle, version: &str) -> PathBuf {
    app.state::<Core>()
        .data_dir()
        .join("update-cache")
        .join(format!("Fusely-{version}-x64-Setup.exe"))
}

/// Downloads the signed installer to the update cache and leaves it ready to install.
#[cfg(windows)]
async fn download_in_background(app: &AppHandle, info: &UpdateInfo) -> CmdResult<()> {
    use ring::digest::{Context, SHA256};
    use tokio::io::AsyncWriteExt;

    let core = app.state::<Core>();
    let dir = core.data_dir();
    let Some(release) = github_update().await? else {
        return Ok(());
    };
    if release.version != info.version {
        return Ok(());
    }
    let mut state = UpdateState {
        phase: "downloading".into(),
        version: release.version.clone(),
        total: release.bytes,
        ..UpdateState::default()
    };
    save_update_state(&dir, &state)?;
    let _ = app.emit("update-state", &state);
    tracing::info!("downloading update {} in the background", release.version);

    let response = reqwest::Client::builder()
        .timeout(Duration::from_secs(20 * 60))
        .build().map_err(|e| e.to_string())?
        .get(&release.url).send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?;
    if response.content_length().is_some_and(|bytes| bytes != release.bytes) {
        return Err("The installer size does not match the signed release.".into());
    }
    let mut response = response;
    let cache = dir.join("update-cache");
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    let path = cached_installer(app, &release.version);
    let tmp = path.with_extension("part");
    let mut file = tokio::fs::File::create(&tmp).await.map_err(|e| e.to_string())?;
    let mut received = 0u64;
    let mut digest = Context::new(&SHA256);
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        received += chunk.len() as u64;
        if received > release.bytes {
            drop(file);
            let _ = std::fs::remove_file(&tmp);
            return Err("The installer exceeds the signed release size.".into());
        }
        digest.update(&chunk);
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        state.received = received;
        let _ = app.emit("update-state", &state);
        let _ = app.emit("update-progress", (received, Some(release.bytes)));
    }
    file.flush().await.map_err(|e| e.to_string())?;
    file.sync_all().await.map_err(|e| e.to_string())?;
    drop(file);
    let sha: String = digest.finish().as_ref().iter().map(|byte| format!("{byte:02x}")).collect();
    if received != release.bytes || sha != release.sha256 {
        let _ = std::fs::remove_file(&tmp);
        return Err("The installer failed its signed SHA-256 check.".into());
    }
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    state.phase = "ready".into();
    state.received = received;
    save_update_state(&dir, &state)?;
    let _ = app.emit("update-state", &state);
    tracing::info!("update {} is ready to install", release.version);
    // Nothing is downloading: install now instead of waiting for the next minute tick.
    if core.active_count() == 0 {
        install_cached(app, &state).await?;
    }
    Ok(())
}

/// Runs the downloaded installer without its own window, right away. The app exits first: the
/// installer replaces its files, and starts the new version in the background afterwards.
#[cfg(windows)]
async fn install_cached(app: &AppHandle, state: &UpdateState) -> CmdResult<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let path = cached_installer(app, &state.version);
    if !path.is_file() {
        return Err("The downloaded installer is missing.".into());
    }
    let core = app.state::<Core>();
    let dir = core.data_dir();
    let installing = UpdateState { phase: "installing".into(), ..state.clone() };
    let _ = save_update_state(&dir, &installing);
    let _ = app.emit("update-state", &installing);
    let _ = std::fs::write(dir.join(UPDATE_MARKER_FILE), &installing.version);
    // The new version is about to be installed: the saved offer no longer applies.
    let _ = save_release_check(
        &dir.join(APP_CHECK_FILE),
        &ReleaseCheck { checked_at: now(), available: None },
    );
    tracing::info!("installing update {} silently", state.version);
    shutdown_for_restart(app).await;
    let executable: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    // No "runas": the update installer runs without admin rights and replaces the files of
    // the installed folder directly, so Windows shows no admin prompt.
    let verb: Vec<u16> = "open".encode_utf16().chain([0]).collect();
    let parameters: Vec<u16> = "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART".encode_utf16().chain([0]).collect();
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            executable.as_ptr(),
            parameters.as_ptr(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        // Nothing was installed: keep the downloaded file ready for the next attempt.
        let ready = UpdateState { phase: "ready".into(), ..state.clone() };
        let _ = save_update_state(&dir, &ready);
        let _ = app.emit("update-state", &ready);
        return Err("Windows could not start the verified installer.".into());
    }
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> CmdResult<()> {
    #[cfg(windows)]
    if app.config().plugins.0.get("updater")
        .and_then(|config| config.get("endpoints"))
        .and_then(serde_json::Value::as_array).is_none_or(Vec::is_empty)
    {
        return install_github_update(&app).await;
    }
    if !can_self_update() {
        return Err("This installation is updated by your package manager or by hand.".into());
    }
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or("Fusely is up to date.")?;
    tracing::info!("downloading update {}", update.version);
    let mut received = 0u64;
    let bytes = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                let _ = app.emit("update-progress", (received, total));
            },
            || {},
        )
        .await
        .map_err(|e| format!("Download failed: {e}"))?;
    // Drop the saved entry before the restart, so the new version is not offered again.
    let _ = save_release_check(
        &app.state::<Core>().data_dir().join(APP_CHECK_FILE),
        &ReleaseCheck { checked_at: now(), available: None },
    );
    let _ = app.emit("app-update-result", Option::<UpdateInfo>::None);
    install_and_restart(&app, update, bytes).await
}

/// Windows: the installer replaces the running app and exits it, so everything is saved
/// first (and the app restarts itself if the installer can't be started). macOS/Linux: the
/// bundle is replaced in place first, so a failure leaves the app fully working.
async fn install_and_restart(
    app: &AppHandle,
    update: tauri_plugin_updater::Update,
    bytes: Vec<u8>,
) -> CmdResult<()> {
    #[cfg(windows)]
    {
        shutdown_for_restart(app).await;
        tracing::info!("installing update {}", update.version);
        if let Err(e) = update.install(bytes) {
            tracing::error!("installing the update failed: {e}");
        }
        restart_with_window(app);
    }
    #[cfg(not(windows))]
    {
        tracing::info!("installing update {}", update.version);
        update
            .install(bytes)
            .map_err(|e| format!("Install failed: {e}"))?;
        shutdown_for_restart(app).await;
        restart_with_window(app);
    }
}

/// Starts the new version with its window open. The update was installed from the window, but a
/// restart passes on this run's arguments, and a Fusely that started at login has `--background`:
/// on a Mac the new version then came up with only its Dock icon. Done on the main thread, as
/// Tauri's own restart does (its tray icons must be dropped there).
fn restart_with_window(app: &AppHandle) -> ! {
    let mut env = app.env();
    env.args_os
        .retain(|a| a != "--background" && a != "--minimized");
    let handle = app.clone();
    let on_main = app.run_on_main_thread(move || {
        handle.cleanup_before_exit();
        tauri::process::restart(&env);
    });
    if on_main.is_err() {
        // No event loop to run it: Tauri's own restart, with the arguments as they are.
        app.restart();
    }
    loop {
        std::thread::sleep(std::time::Duration::from_secs(60));
    }
}

/// Checkpoint every download and remember what was running, so it continues after the restart.
async fn shutdown_for_restart(app: &AppHandle) {
    crate::QUITTING.store(true, Ordering::SeqCst);
    if let Some(core) = app.try_state::<Core>() {
        core.shutdown_for_restart().await;
    }
}
