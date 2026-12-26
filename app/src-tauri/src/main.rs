//! Fusely desktop shell (Tauri 2).

#![cfg_attr(windows, windows_subsystem = "windows")]

mod commands;
#[cfg(windows)]
mod file_transfer;
mod i18n;
mod integration;
mod packaged;
#[cfg(target_os = "linux")]
mod sound;
mod tray;
mod updates;
mod windows;

use prism_core::events::{CaptureSource, CoreEvent};
use prism_core::manager::{Core, CoreOptions, NewItem};
use prism_core::settings::Settings;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_notification::NotificationExt;

pub(crate) static QUITTING: AtomicBool = AtomicBool::new(false);

/// Started with `--background` / `--minimized` (autostart at login passes `--background`).
fn has_background_arg(args: &[String]) -> bool {
    args.iter().any(|a| a == "--background" || a == "--minimized")
}

fn main() {
    // Linux: WebKitGTK picks its renderer itself (#36, #41, #44). Fusely 1.1.8–1.2.2 forced the
    // previous one (WEBKIT_DISABLE_DMABUF_RENDERER=1) for less memory, which left windows empty,
    // half drawn or no longer redrawn on KDE Plasma (Intel), Hyprland (AMD) and XWayland. A
    // WEBKIT_DISABLE_DMABUF_RENDERER set by the user still applies, as for any WebKitGTK app.
    limit_malloc_arenas();
    let args: Vec<String> = std::env::args().collect();
    // Microsoft Store installs start at sign-in through their startup task, without arguments.
    let background = has_background_arg(&args)
        || (args.len() == 1 && packaged::started_by_startup_task());
    let _log_guard = init_logging();
    #[cfg(windows)]
    tracing::info!(build = ?windows_build(), "Windows startup");
    match prism_core::platform::desktop_session() {
        Some(session) => tracing::info!(%session, "Fusely {} starting", prism_core::APP_VERSION),
        None => tracing::info!("Fusely {} starting", prism_core::APP_VERSION),
    }
    // Windows GUI builds have no console: make sure a panic always reaches the log file.
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        tracing::error!(
            "panic: {info}
{}",
            std::backtrace::Backtrace::force_capture()
        );
        default_hook(info);
    }));

    let context = tauri::generate_context!();
    #[cfg(windows)]
    let context = {
        let mut context = context;
        // Tauri creates auto-create windows before setup, where an error would abort startup
        // before we get a chance to retry or explain which dependency failed.
        if let Some(main) = context.config_mut().app.windows.iter_mut().find(|w| w.label == "main") {
            main.create = false;
        }
        context
    };
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if argv.get(1).is_some_and(|s| s == "--exit-for-update") {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    if !QUITTING.swap(true, Ordering::SeqCst) {
                        if let Some(core) = handle.try_state::<Core>() {
                            core.shutdown_for_restart().await;
                        }
                        handle.exit(0);
                    }
                });
                return;
            }
            handle_args(app, &argv);
            if !has_background_arg(&argv) && open_targets(&argv).is_empty() {
                windows::show_main(app);
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ))
        .plugin({
            use tauri_plugin_window_state::StateFlags;
            // Position, size and maximized only: restoring "visible" would show the main window
            // at login or with Start minimized whenever it was open when Fusely last quit, and
            // "decorated" would put back a frame an older version saved (#79).
            let mut state = tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE - StateFlags::DECORATIONS)
                .map_label(windows::state_label)
                .with_filter(|label| label == "main" || windows::REMEMBER_POSITION.contains(&label));
            // Dialogs restore their geometry in `windows::create` (#92).
            for kind in windows::REMEMBER_POSITION {
                state = state.skip_initial_state(kind);
            }
            state.build()
        })
        .setup(move |app| {
            // If setup raced with an exit, do not start a new download session.
            if std::env::args().nth(1).as_deref() == Some("--exit-for-update") {
                app.handle().exit(0);
                return Ok(());
            }
            let handle = app.handle().clone();
            let core = tauri::async_runtime::block_on(Core::start(CoreOptions::default()))
                .map_err(|e| startup_error(format!("Could not start the download engine: {e:#}"), background))?;
            app.manage(core.clone());
            let tray_available = match tray::create(&handle) {
                Ok(_) => true,
                Err(error) if cfg!(windows) => {
                    tracing::warn!(%error, "The system tray is unavailable during startup");
                    false
                }
                Err(error) => return Err(error.into()),
            };
            #[cfg(target_os = "macos")]
            mac_menu(&handle)?;
            #[cfg(windows)]
            register_completion_taps(&handle)?;
            spawn_event_forwarder(handle.clone(), core.clone());

            // Startup turned off in Windows (Task Manager, Settings › Apps › Startup) is the
            // user's choice: the setting follows it instead of turning it back on (#247).
            if core.settings().general.launch_at_startup
                && packaged::autostart_enabled().is_none()
                && startup_turned_off_in_windows(&handle)
                && let Err(e) = core.update_settings(&serde_json::json!({
                    "general": { "launchAtStartup": false }
                }))
            {
                tracing::warn!("could not record that startup is off: {e:#}");
            }

            let settings = core.settings();
            #[cfg(windows)]
            if settings.general.launch_at_startup {
                sync_autostart(&handle, true);
            }
            // Without a tray icon the window is the only way back to Fusely, so it opens.
            let show = !tray_available || tray::is_hidden(&settings)
                || (!background && !settings.general.start_minimized);
            windows::MAIN_WANTED.store(show, Ordering::SeqCst);
            #[cfg(windows)]
            windows::build_main(&handle)
                .map_err(|e| startup_error(format!("Could not open the WebView2 window: {e:#}"), background))?;
            if let Some(main) = app.get_webview_window("main") {
                apply_window_material(&main, &settings);
                windows::apply_zoom(&handle, settings.appearance.ui_zoom());
                windows::restore_main(&handle, &main);
                if show && windows::SHOW_ON_CREATE {
                    // macOS: WKWebView doesn't paint into a hidden window. Linux (#30): a hidden
                    // WebKitGTK window sometimes stays blank when shown. The transparent window is
                    // shown now and paints itself in.
                    let _ = main.show();
                }
                if show {
                    // The UI shows the window after its first paint; this is only a fallback.
                    let w = main.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
                        if windows::MAIN_WANTED.load(Ordering::SeqCst)
                            && !w.is_visible().unwrap_or(true)
                        {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    });
                } else {
                    windows::update_dock(&handle, false);
                    windows::release_main_later(&handle);
                }
            }
            // Self-heal browser integration on every start (cheap, idempotent).
            std::thread::spawn(|| {
                if let Err(e) = integration::register() {
                    tracing::warn!("native messaging registration failed: {e}");
                }
            });
            // macOS and AppImage: bring the extension copy the browser loads up to this version.
            let h = handle.clone();
            std::thread::spawn(move || integration::refresh_extension_copies(&h));
            handle_args(&handle, &std::env::args().collect::<Vec<_>>());
            core.arm_wake_timers();
            // Updates are mandatory and checked every hour (see updates::start_update_checks).
            updates::start_update_checks(&handle, &core);
            Ok(())
        })
        .on_window_event(|window, event| {
            // The main window's theme changed (Windows switched between light and dark, or
            // Fusely's theme now follows it): the Mica behind it switches too (it was picked only
            // when the window opened).
            if window.label() == "main"
                && let WindowEvent::ThemeChanged(_) = event
                && let Some(main) = window.app_handle().get_webview_window("main")
            {
                apply_window_material(&main, &window.state::<Core>().settings());
            }
            if window.label() == "main"
                && let WindowEvent::CloseRequested { api, .. } = event
                && !QUITTING.load(Ordering::SeqCst)
            {
                api.prevent_close();
                let close_to_tray = if cfg!(windows) {
                    window.app_handle().tray_by_id(tray::TRAY_ID).is_some()
                } else {
                    window.state::<Core>().settings().general.close_to_tray
                };
                if close_to_tray {
                    windows::MAIN_WANTED.store(false, Ordering::SeqCst);
                    #[cfg(windows)]
                    windows::remember_main(window);
                    let _ = window.hide();
                    windows::update_dock(window.app_handle(), false);
                    windows::release_main_later(window.app_handle());
                } else {
                    // "Close button hides to the tray" is off: the close button quits Fusely (it
                    // used to close just the window and leave Fusely running with no way back).
                    let app = window.app_handle().clone();
                    tauri::async_runtime::spawn(async move { quit(&app).await });
                }
            }
            // Native close (Alt+F4 or taskbar). Completion destroys the popup
            // directly, so it never reaches this user-initiated path.
            if let WindowEvent::CloseRequested { .. } = event
                && !QUITTING.load(Ordering::SeqCst)
                && let Some(id) = window.label().strip_prefix("progress-")
            {
                window.state::<Core>().pause_items(&[id.to_owned()]);
            }
            if let WindowEvent::CloseRequested { .. } = event
                && let Some(id) = window.label().strip_prefix("capture-")
            {
                window.state::<Core>().cancel_capture(id);
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::bootstrap,
            commands::video_settings,
            commands::update_settings,
            commands::toggle_speed_limiter,
            commands::add_url,
            commands::get_capture,
            commands::confirm_capture,
            commands::cancel_capture,
            commands::reprobe_capture,
            commands::zip_contents,
            commands::extract_zip_file,
            commands::cancel_zip_file,
            commands::batch_from_pattern,
            commands::batch_from_text,
            commands::get_batch,
            commands::confirm_batch,
            commands::cancel_batch,
            commands::get_video,
            commands::open_video_url,
            commands::probe_video,
            commands::confirm_video,
            commands::video_file_exists,
            commands::set_pinned,
            commands::statistics,
            commands::clear_statistics,
            commands::missing_files,
            commands::remove_old_finished,
            commands::cancel_video,
            commands::add_stream,
            commands::inspect_torrent,
            commands::read_torrent_file,
            commands::add_torrent,
            commands::hf_context,
            commands::hf_repo,
            commands::hf_search,
            commands::hf_present,
            commands::hf_add,
            commands::media_inspect,
            commands::media_plan,
            commands::media_start,
            commands::media_cancel,
            commands::media_jobs,
            commands::media_clear,
            commands::open_tools,
            commands::open_file,
            commands::reveal_path,
            commands::start_items,
            commands::pause_items,
            commands::pause_all,
            commands::resume_all,
            commands::delete_items,
            commands::restore_items,
            commands::empty_trash,
            commands::remove_completed,
            commands::redownload,
            commands::update_item,
            commands::item_details,
            commands::open_item,
            commands::copy_item_file,
            commands::reveal_item,
            commands::start_file_drag,
            commands::start_files_drag,
            commands::open_path,
            commands::assign_to_queue,
            commands::move_to_folder,
            commands::move_in_queue,
            commands::upsert_queue,
            commands::delete_queue,
            commands::start_queue,
            commands::stop_queue,
            commands::next_schedule_runs,
            commands::cancel_post_action,
            commands::upsert_category,
            commands::delete_category,
            commands::grabber_projects,
            commands::start_grabber,
            commands::stop_grabber,
            commands::delete_grabber_project,
            commands::download_grabbed,
            commands::export_list,
            commands::import_list,
            commands::export_settings,
            commands::import_settings,
            commands::export_diagnostics,
            commands::tool_status,
            commands::ensure_tools,
            commands::update_ytdlp,
            commands::integration_status,
            commands::repair_integration,
            commands::extension_dir,
            commands::extension_folder,
            commands::open_browser,
            commands::play_sound,
            commands::extract_item,
            commands::read_sound_file,
            commands::open_details,
            commands::open_window,
            commands::toggle_mini,
            commands::dispose_window,
            commands::toggle_dropzone,
            commands::show_main,
            commands::main_window_starts_visible,
            commands::native_material,
            commands::app_run_id,
            commands::set_ui_language,
            commands::remove_deleted_files,
            commands::set_autostart,
            commands::quit_app,
            commands::free_space,
            commands::data_dir,
            commands::clipboard_read,
            commands::clipboard_write,
            updates::check_update,
            updates::available_update,
            updates::update_state,
            updates::install_update,
        ])
        .build(context);
    let app = match app {
        Ok(app) => app,
        Err(error) => {
            startup_error(format!("Could not initialize the desktop app: {error:#}"), background);
            return;
        }
    };

    app.run(|app, event| {
        // Fusely lives in the tray: closing the last window must not exit.
        if let RunEvent::ExitRequested { api, code, .. } = &event
            && code.is_none()
            && !QUITTING.load(Ordering::SeqCst)
        {
            api.prevent_exit();
        }
        // macOS: clicking the Dock icon (or `open -a Fusely`) brings back the hidden main window.
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = &event {
            windows::show_main(app);
        }
        let _ = (app, event);
    });
}

/// macOS app menu: the standard menu plus "Show Fusely" (⌘0), so the main window can always be
/// reached even when the menu-bar icon is hidden.
#[cfg(target_os = "macos")]
fn mac_menu(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    let menu = Menu::default(app)?;
    if let Some(first) = menu.items()?.into_iter().next()
        && let Some(sub) = first.as_submenu()
    {
        let show = MenuItem::with_id(app, "show-main", "Show Fusely", true, Some("CmdOrCtrl+0"))?;
        sub.insert(&show, 1)?;
        sub.insert(&PredefinedMenuItem::separator(app)?, 2)?;
    }
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id() == "show-main" {
            windows::show_main(app);
        }
    });
    Ok(())
}

/// Graceful exit: checkpoint every download, then quit.
pub async fn quit(app: &AppHandle) {
    if QUITTING.swap(true, Ordering::SeqCst) {
        return;
    }
    if let Some(core) = app.try_state::<Core>() {
        // "Continue downloads when Fusely starts" (#213): remember what is running, as an update does.
        if core.settings().downloads.continue_on_start {
            core.shutdown_for_restart().await;
        } else {
            core.shutdown().await;
        }
    }
    app.exit(0);
}

fn sync_autostart(app: &AppHandle, enable: bool) {
    if let Some(enabled) = packaged::autostart_enabled() {
        // Microsoft Store install: the manifest's startup task.
        if enable != enabled && let Some(Err(e)) = packaged::set_autostart(enable)
        {
            tracing::warn!("startup task: {e}");
        }
        return;
    }
    #[cfg(windows)]
    if enable != windows_startup_targets_current_app(app)
        && !startup_turned_off_in_windows(app)
        && let Err(e) = set_windows_autostart(app, enable)
    {
        tracing::warn!("could not update startup registration: {e}");
    }
    #[cfg(not(windows))]
    {
        use tauri_plugin_autostart::ManagerExt;
        let launcher = app.autolaunch();
        if enable != launcher.is_enabled().unwrap_or(false)
            && let Err(e) = if enable { launcher.enable() } else { launcher.disable() }
        {
            tracing::warn!("could not update startup registration: {e}");
        }
    }
}

/// Apply settings that live in the shell (autostart, window material).
pub fn apply_shell_settings(app: &AppHandle, settings: &Settings) {
    sync_autostart(app, settings.general.launch_at_startup);
    if let Some(main) = app.get_webview_window("main") {
        apply_window_material(&main, settings);
    }
    windows::apply_zoom(app, settings.appearance.ui_zoom());
    windows::update_dock(app, windows::main_is_open(app));
    tray::refresh(app);
    tray::sync_visibility(app, tray::is_hidden(settings));
}

#[cfg(windows)]
const WINDOWS_RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

#[cfg(windows)]
fn windows_startup_command() -> std::io::Result<String> {
    let exe = std::env::current_exe()?;
    Ok(format!("\"{}\" --background", exe.display()))
}

#[cfg(windows)]
pub(crate) fn set_windows_autostart(app: &AppHandle, enable: bool) -> std::io::Result<()> {
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};
    let name = &app.package_info().name;
    let current_user = RegKey::predef(HKEY_CURRENT_USER);
    if enable {
        let command = windows_startup_command()?;
        let (run, _) = current_user.create_subkey(WINDOWS_RUN_KEY)?;
        return run.set_value(name, &command);
    }
    use winreg::enums::KEY_SET_VALUE;
    match current_user
        .open_subkey_with_flags(WINDOWS_RUN_KEY, KEY_SET_VALUE)
        .and_then(|run| run.delete_value(name))
    {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

#[cfg(windows)]
fn windows_startup_targets_current_app(app: &AppHandle) -> bool {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    let Ok(expected) = windows_startup_command() else {
        return false;
    };
    [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE].into_iter().any(|root| {
        RegKey::predef(root)
            .open_subkey(WINDOWS_RUN_KEY)
            .and_then(|key| key.get_value::<String, _>(&app.package_info().name))
            .is_ok_and(|command| command.trim().eq_ignore_ascii_case(&expected))
    })
}

/// Whether Fusely's startup entry is turned off in Task Manager or Settings › Apps › Startup.
/// Windows keeps that choice beside the Run entry; the first byte is odd when it's off.
#[cfg(windows)]
fn startup_turned_off_in_windows(app: &AppHandle) -> bool {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    let name = &app.package_info().name;
    [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE]
        .into_iter()
        .any(|root| {
            RegKey::predef(root)
                .open_subkey(KEY)
                .and_then(|k| k.get_raw_value(name))
                .is_ok_and(|v| v.bytes.first().is_some_and(|b| b & 1 == 1))
        })
}

#[cfg(not(windows))]
fn startup_turned_off_in_windows(_app: &AppHandle) -> bool {
    false
}

/// Whether the OS puts a material behind the window: Mica on Windows 11, vibrancy on macOS. On
/// Linux and Windows 10 there is none, and the window keeps its own background.
pub(crate) fn native_material_supported() -> bool {
    #[cfg(target_os = "windows")]
    {
        // Mica needs Windows 11 (build 22000). Unknown: assume it's there, as before.
        windows_build().is_none_or(|b| b >= 22000)
    }
    #[cfg(target_os = "macos")]
    {
        true
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        false
    }
}

#[cfg(target_os = "windows")]
fn windows_build() -> Option<u32> {
    let key = winreg::RegKey::predef(winreg::enums::HKEY_LOCAL_MACHINE)
        .open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
        .ok()?;
    key.get_value::<String, _>("CurrentBuildNumber")
        .ok()?
        .trim()
        .parse()
        .ok()
}

/// Dark or light Mica behind the window. With the theme following the system, it follows what
/// Windows uses (#21: a light Windows used to get the dark Mica under the light theme).
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn mica_dark(theme: prism_core::settings::Theme, system: Option<tauri::Theme>) -> bool {
    match theme {
        prism_core::settings::Theme::Light => false,
        prism_core::settings::Theme::Dark => true,
        prism_core::settings::Theme::System => !matches!(system, Some(tauri::Theme::Light)),
    }
}

/// The theme a window is told to keep: Fusely's own, or none to follow the system.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn window_theme(theme: prism_core::settings::Theme) -> Option<tauri::Theme> {
    match theme {
        prism_core::settings::Theme::Light => Some(tauri::Theme::Light),
        prism_core::settings::Theme::Dark => Some(tauri::Theme::Dark),
        prism_core::settings::Theme::System => None,
    }
}

pub(crate) fn apply_window_material(window: &tauri::WebviewWindow, settings: &Settings) {
    #[cfg(target_os = "windows")]
    {
        // Windows 11 rounds undecorated windows (and their shadow) only when asked to.
        if let Ok(hwnd) = window.hwnd() {
            use windows_sys::Win32::Graphics::Dwm::{
                DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmSetWindowAttribute,
            };
            let pref = DWMWCP_ROUND;
            let border: u32 = 0xffff_fffe; // DWMWA_COLOR_NONE
            // SAFETY: valid window handle; the attribute value is a 4-byte enum.
            unsafe {
                DwmSetWindowAttribute(
                    hwnd.0 as _,
                    DWMWA_BORDER_COLOR as u32,
                    (&border as *const u32).cast(),
                    std::mem::size_of_val(&border) as u32,
                );
                DwmSetWindowAttribute(
                    hwnd.0 as _,
                    DWMWA_WINDOW_CORNER_PREFERENCE as u32,
                    &pref as *const _ as *const core::ffi::c_void,
                    std::mem::size_of_val(&pref) as u32,
                );
            }
        }
        // The window keeps Fusely's theme. Left to follow Windows, it took the system's back on
        // every settings broadcast (one comes after waking from sleep), which turned the Mica
        // light under Fusely's dark theme, or dark under the light one (#174).
        let _ = window.set_theme(window_theme(settings.appearance.theme));
        if settings.appearance.window_material {
            let dark = mica_dark(settings.appearance.theme, window.theme().ok());
            let _ = window_vibrancy::apply_mica(window, Some(dark));
        } else {
            let _ = window_vibrancy::clear_mica(window);
        }
    }
    #[cfg(target_os = "macos")]
    {
        use window_vibrancy::{NSVisualEffectMaterial, apply_vibrancy};
        if settings.appearance.window_material {
            let _ = apply_vibrancy(
                window,
                NSVisualEffectMaterial::UnderWindowBackground,
                None,
                Some(12.0),
            );
        }
    }
    #[cfg(target_os = "linux")]
    {
        let _ = (window, settings);
    }
}

/// URLs / files passed on the command line (file associations, magnet handler, "Open with").
fn open_targets(argv: &[String]) -> Vec<String> {
    argv.iter()
        .skip(1)
        .filter(|a| !a.starts_with("--"))
        .filter(|a| {
            a.starts_with("magnet:")
                || a.contains("://")
                || a.to_ascii_lowercase().ends_with(".torrent")
        })
        .map(|a| local_path(a).unwrap_or_else(|| a.clone()))
        .collect()
}

/// Linux desktops may hand a file over as a `file://` URL (the launcher's `Exec=prism %U`).
fn local_path(arg: &str) -> Option<String> {
    if !arg.starts_with("file://") {
        return None;
    }
    let path = tauri::Url::parse(arg).ok()?.to_file_path().ok()?;
    Some(path.to_string_lossy().into_owned())
}

fn handle_args(app: &AppHandle, argv: &[String]) {
    let core = app.state::<Core>().inner().clone();
    for target in open_targets(argv) {
        let is_torrent_file = target.to_ascii_lowercase().ends_with(".torrent")
            && std::path::Path::new(&target).exists();
        if is_torrent_file || target.starts_with("magnet:") {
            let _ = windows::open(app, "torrent", Some(&encode_path(&target)));
        } else {
            core.capture(
                NewItem {
                    url: target,
                    ..Default::default()
                },
                CaptureSource::Manual,
            );
        }
    }
}

/// Linux (#40): glibc gives threads that allocate their own memory arenas, and memory freed in
/// them rarely goes back to the system, so a download with 32 connections left Fusely holding a
/// few times what it used. Two arenas are plenty (measured: same speed, half the peak).
fn limit_malloc_arenas() {
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    // SAFETY: mallopt only changes an allocator setting; it runs before any thread starts.
    unsafe {
        libc::mallopt(libc::M_ARENA_MAX, 2);
    }
}

/// Linux (#40): when the last download stops, hand the memory it freed back to the system. On a
/// thread of its own: the windows' events don't wait for it.
fn release_free_memory() {
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    std::thread::spawn(|| {
        // SAFETY: malloc_trim only returns free heap pages to the system.
        unsafe {
            libc::malloc_trim(0);
        }
    });
}

/// Hex-encode an argument so it can travel inside a window label/route.
fn encode_path(s: &str) -> String {
    s.bytes().map(|b| format!("{b:02x}")).collect()
}

fn spawn_event_forwarder(app: AppHandle, core: Core) {
    let mut rx = core.subscribe();
    tauri::async_runtime::spawn(async move {
        let mut was_active = None::<bool>;
        let mut last_tooltip = std::time::Instant::now();
        // Ids an auto-opened progress window already covers for their current active run.
        // Lives here (not in the frontend) because every open window would otherwise react
        // to the same event independently and race to open duplicate windows.
        let mut opened_progress = std::collections::HashSet::<String>::new();
        let mut bursts = Bursts::default();
        loop {
            let event = match rx.recv().await {
                Ok(e) => e,
                Err(tokio::sync::broadcast::error::RecvError::Lagged(n)) => {
                    // The windows missed events, perhaps a download that finished (#41): they get
                    // the whole list again (stopped downloads drop their live progress).
                    tracing::warn!("the windows missed {n} events; sending them the list again");
                    let _ = app.emit("core", &CoreEvent::ItemsAdded(core.bootstrap().items));
                    continue;
                }
                Err(_) => break,
            };
            side_effects(
                &app,
                &core,
                &event,
                &mut was_active,
                &mut last_tooltip,
                &mut opened_progress,
                &mut bursts,
            );
            if matches!(&event, CoreEvent::ToolsProgress { .. } | CoreEvent::SettingsChanged(_)) {
                let _ = app.emit("video-picker", &event);
            }
            let _ = app.emit("core", &event);
        }
    });
}

/// A file of a Hugging Face model downloading in its queue (no window per file).
fn in_model_queue(item: &prism_core::model::DownloadItem) -> bool {
    item.queue_id.as_deref() == Some(prism_core::huggingface::QUEUE_ID)
}

/// At most this many completion dialogs, and as many progress windows, are open at once. Site
/// Grabber or a long list of links can finish hundreds of files within seconds; a window for
/// each made the desktop unresponsive (#153). The rest show in the list (and a notification).
const MAX_DOWNLOAD_WINDOWS: usize = 3;

/// Counts what a burst of finished downloads sends to the desktop, so hundreds of them don't
/// turn into hundreds of notifications or sounds (#153).
#[derive(Default)]
struct Bursts {
    notes: Burst,
    #[cfg(target_os = "linux")]
    sound: Burst,
}

#[derive(Default)]
struct Burst {
    since: Option<std::time::Instant>,
    count: u32,
}

impl Burst {
    /// Whether one more may go out: at most `max` within `window` of the first.
    fn allow(&mut self, max: u32, window: std::time::Duration) -> bool {
        self.allow_at(std::time::Instant::now(), max, window)
    }

    fn allow_at(&mut self, now: std::time::Instant, max: u32, window: std::time::Duration) -> bool {
        match self.since {
            Some(t) if now.saturating_duration_since(t) < window => {
                if self.count >= max {
                    return false;
                }
                self.count += 1;
            }
            _ => {
                self.since = Some(now);
                self.count = 1;
            }
        }
        true
    }
}

/// At most three "Download complete" / "Download failed" notifications in ten seconds.
const NOTES_PER_BURST: u32 = 3;
const NOTE_BURST: std::time::Duration = std::time::Duration::from_secs(10);

/// The main window is on screen and not minimized.
fn main_in_view(app: &AppHandle) -> bool {
    windows::main_is_open(app)
        && !app
            .get_webview_window("main")
            .is_some_and(|w| w.is_minimized().unwrap_or(false))
}

/// Opens the item's progress window the first time it's seen active, when the setting is on.
/// `opened_progress` records "already handled", so a window the user closed stays closed; a
/// download that found all the windows taken gets its own once one of them closes.
fn maybe_open_progress_window(
    app: &AppHandle,
    settings: &Settings,
    opened_progress: &mut std::collections::HashSet<String>,
    item: &prism_core::model::DownloadItem,
) {
    if item.status.is_active() {
        if settings.general.show_progress_window
            && !(settings.general.progress_window_in_background_only && main_in_view(app))
            && !in_model_queue(item)
            && !opened_progress.contains(&item.id)
            && windows::count(app, "progress") < MAX_DOWNLOAD_WINDOWS
        {
            opened_progress.insert(item.id.clone());
            if let Err(e) = windows::open_progress(app, &item.id) {
                tracing::error!("could not open the progress window: {e}");
            }
        }
    } else if opened_progress.remove(&item.id)
        && item.status == prism_core::model::Status::Completed
    {
        // The completion dialog takes over; no reason to leave the popup open too.
        windows::close_progress(app, &item.id);
    }
}

/// The download a "Download complete" notification belongs to.
const COMPLETED_DOWNLOAD_ID: &str = "completedDownloadId";

/// Windows: a click on a "Download complete" notification opens the file (#124). Windows reports
/// the click only while the notification is on screen, not from the Action Center.
#[cfg(windows)]
fn register_completion_taps(app: &AppHandle) -> tauri_plugin_notification::Result<()> {
    let handle = app.clone();
    app.notification().on_action(move |action| {
        if action.action_id() != "tap" {
            return;
        }
        let Some(id) = action
            .notification()
            .and_then(|note| note.extra().get(COMPLETED_DOWNLOAD_ID))
            .and_then(|value| value.as_str())
        else {
            return;
        };
        let app = handle.clone();
        let id = id.to_owned();
        tauri::async_runtime::spawn(async move {
            if let Err(e) = commands::open_item(app.state::<Core>(), app.clone(), id).await {
                tracing::warn!("could not open the finished download: {e}");
            }
        });
    })
}

fn side_effects(
    app: &AppHandle,
    core: &Core,
    event: &CoreEvent,
    was_active: &mut Option<bool>,
    last_tooltip: &mut std::time::Instant,
    opened_progress: &mut std::collections::HashSet<String>,
    bursts: &mut Bursts,
) {
    let settings = core.settings();
    // `item`: the download the notification opens when it's clicked (Windows, #124).
    let notify_about = |title: &str, body: &str, item: Option<&str>| {
        if settings.general.notifications {
            let title = i18n::tr(title, &[]);
            let mut note = app.notification().builder().title(title).body(body);
            if let Some(id) = item {
                note = note.extra(COMPLETED_DOWNLOAD_ID, id);
            }
            let _ = note.show();
        }
    };
    let notify = |title: &str, body: &str| notify_about(title, body, None);
    match event {
        CoreEvent::ItemsAdded(items) => {
            for item in items {
                maybe_open_progress_window(app, &settings, opened_progress, item);
            }
        }
        CoreEvent::ItemUpdated(item) => {
            maybe_open_progress_window(app, &settings, opened_progress, item);
        }
        CoreEvent::CaptureRequested(info) => {
            if info.handoff_pending && core.pending_capture(&info.id).is_none() {
                return;
            }
            if let Err(e) = windows::open(app, "capture", Some(&info.id)) {
                tracing::error!("could not open the Download File window: {e}");
                if !core.decline_pending_browser_capture(&info.id) {
                    match core.confirm_capture_default(&info.id) {
                        Ok(name) => notify("Download added", &name),
                        Err(e) => tracing::error!("could not start captured download: {e:#}"),
                    }
                }
            }
        }
        CoreEvent::CaptureDismissed { id } => {
            if let Some(window) = app.get_webview_window(&format!("capture-{id}")) {
                windows::dispose(&window);
            }
        }
        CoreEvent::BatchRequested(info) => {
            if let Err(e) = windows::open(app, "batch", Some(&info.id)) {
                tracing::error!("could not open the Download Links window: {e}");
            }
        }
        CoreEvent::VideoRequested(info) => {
            if let Err(e) = windows::open(app, "video", Some(&info.id)) {
                tracing::error!("could not open the Download Video window: {e}");
            }
        }
        CoreEvent::Completed(item) => {
            if in_model_queue(item) {
                // A model's files finish one after another: one notification when the queue is
                // done instead of a dialog for every config file and weights part.
            } else if settings.general.show_completion_dialog
                && windows::count(app, "complete") < MAX_DOWNLOAD_WINDOWS
            {
                let _ = windows::open(app, "complete", Some(&item.id));
            } else if bursts.notes.allow(NOTES_PER_BURST, NOTE_BURST) {
                notify_about("Download complete", &item.file_name, Some(&item.id));
            }
        }
        CoreEvent::Failed(item) => {
            if bursts.notes.allow(NOTES_PER_BURST, NOTE_BURST) {
                notify(
                    "Download failed",
                    &format!(
                        "{}\n{}",
                        item.file_name,
                        item.error.clone().unwrap_or_default()
                    ),
                );
            }
        }
        CoreEvent::QueueFinished { name, .. } => notify(
            "Queue finished",
            &i18n::tr("{name} has no more downloads.", &[("name", name)]),
        ),
        CoreEvent::Notify { title, body } => notify(title, body),
        CoreEvent::LeftToBrowser { host } => notify(
            "Downloading in the browser",
            &i18n::tr(
                "{host} lets only a web browser download this file, so the browser is downloading it.",
                &[("host", host)],
            ),
        ),
        CoreEvent::OpenTorrent { source } => {
            if let Err(e) = windows::open(app, "torrent", Some(&encode_path(source))) {
                tracing::error!("could not open the Add torrent window: {e}");
            }
        }
        CoreEvent::OpenModel { .. } => {}
        CoreEvent::MediaJob(job) => {
            // A long conversion that finished while nobody was looking at Fusely.
            use prism_core::media::{JobState, MediaOp};
            let took = job.finished_at.zip(job.started_at).map(|(b, a)| b - a);
            let looking = app
                .webview_windows()
                .values()
                .any(|w| w.is_focused().unwrap_or(false));
            if took.is_some_and(|ms| ms >= 10_000) && !looking {
                let output = job
                    .output
                    .as_ref()
                    .and_then(|p| p.file_name())
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| job.name.clone());
                match (job.state, &job.op) {
                    (JobState::Done, MediaOp::Shrink { .. }) => {
                        notify("Smaller file ready", &output)
                    }
                    (JobState::Done, MediaOp::Zip) => notify("ZIP file ready", &output),
                    (JobState::Done, _) => notify("Conversion finished", &output),
                    (JobState::Failed, _) => notify("Conversion failed", &job.name),
                    _ => {}
                }
            }
        }
        // Linux plays sounds here, once, instead of in every window (#41); each one starts a
        // player, so a burst of finished downloads plays one sound a second at most (#153).
        #[cfg(target_os = "linux")]
        CoreEvent::PlaySound { kind } if settings.sounds.enabled => {
            if bursts.sound.allow(1, std::time::Duration::from_secs(1)) {
                sound::play(
                    kind,
                    &settings.sounds.complete_sound,
                    settings.sounds.volume,
                    settings
                        .sounds
                        .custom_file(kind, &settings.sounds.complete_sound)
                        .map(std::path::PathBuf::from),
                )
            }
        }
        CoreEvent::ShowMain => windows::show_main(app),
        CoreEvent::ExitRequested => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { quit(&app).await });
        }
        CoreEvent::ClipboardUrls(urls) if settings.clipboard.monitor => {
            if !settings.clipboard.ask {
                // Quietly into the list ("Download later"), with a notification instead of a window.
                match core.add_copied_links(urls) {
                    Ok(items) if !items.is_empty() => {
                        let mut names: Vec<&str> =
                            items.iter().take(3).map(|i| i.file_name.as_str()).collect();
                        if items.len() > 3 {
                            names.push("…");
                        }
                        notify("Added to the list", &names.join("\n"));
                    }
                    Ok(_) => {}
                    Err(e) => tracing::error!("could not add the copied links: {e:#}"),
                }
            } else if urls.len() == 1 {
                core.capture(
                    NewItem {
                        url: urls[0].clone(),
                        ..Default::default()
                    },
                    CaptureSource::Clipboard,
                );
            } else {
                let entries = urls
                    .iter()
                    .map(|u| prism_core::events::BatchEntry {
                        url: u.clone(),
                        ..Default::default()
                    })
                    .collect();
                core.open_batch("Links from clipboard".into(), None, entries);
            }
        }
        CoreEvent::Progress(list) => {
            let active = list.len();
            let speed: u64 = list.iter().map(|p| p.speed).sum();
            let is_active = active > 0;
            if *was_active != Some(is_active) || last_tooltip.elapsed().as_secs() >= 1 {
                if *was_active == Some(true) && !is_active {
                    release_free_memory();
                }
                tray::update(app, active, speed, *was_active != Some(is_active));
                *was_active = Some(is_active);
                *last_tooltip = std::time::Instant::now();
            }
        }
        _ => {}
    }
    // When nothing runs any more the progress stream stops; reset the tray.
    if matches!(
        event,
        CoreEvent::Completed(_) | CoreEvent::Failed(_) | CoreEvent::ItemUpdated(_)
    ) {
        let active = core.active_count();
        if active == 0 && *was_active == Some(true) {
            release_free_memory();
            tray::update(app, 0, 0, true);
            *was_active = Some(false);
        }
    }
}

fn startup_error(message: String, _background: bool) -> String {
    tracing::error!(%message, "Fusely startup failed");
    #[cfg(windows)]
    if !_background {
        use windows_sys::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MB_SETFOREGROUND, MessageBoxW};
        let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let title = wide("Fusely could not open");
        let body = wide(&format!(
            "{message}\n\nStartup logs are in {}.",
            prism_core::paths::logs_dir().display()
        ));
        // SAFETY: the UTF-16 strings are NUL-terminated and live until the modal returns.
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(), body.as_ptr(), title.as_ptr(), MB_ICONERROR | MB_SETFOREGROUND,
            );
        }
    }
    message
}

fn init_logging() -> Option<tracing_appender::non_blocking::WorkerGuard> {
    use tracing_subscriber::{EnvFilter, fmt, prelude::*};
    let dir = prism_core::paths::logs_dir();
    std::fs::create_dir_all(&dir).ok()?;
    let appender = tracing_appender::rolling::Builder::new()
        .rotation(tracing_appender::rolling::Rotation::DAILY)
        .filename_prefix("prism")
        .filename_suffix("log")
        .max_log_files(7)
        .build(&dir)
        .ok()?;
    let (writer, guard) = tracing_appender::non_blocking(appender);
    let filter = EnvFilter::try_from_env("PRISM_LOG").unwrap_or_else(|_| {
        EnvFilter::new(
            "info,prism_core=info,prism_engine=info,hyper=warn,reqwest=warn,librqbit=warn",
        )
    });
    tracing_subscriber::registry()
        .with(filter)
        .with(fmt::layer().with_writer(writer).with_ansi(false))
        .with(cfg!(debug_assertions).then(|| fmt::layer().with_writer(std::io::stderr)))
        .init();
    Some(guard)
}

#[cfg(test)]
mod tests {
    use super::{Burst, mica_dark, open_targets};
    use prism_core::settings::Theme;
    use std::time::{Duration, Instant};

    #[test]
    fn a_burst_lets_out_only_the_first_few() {
        let mut b = Burst::default();
        let t = Instant::now();
        let w = Duration::from_secs(10);
        // Hundreds of downloads finishing at once (#153): three notifications, not hundreds.
        let sent = (0..500)
            .filter(|i| b.allow_at(t + Duration::from_millis(*i), 3, w))
            .count();
        assert_eq!(sent, 3);
        // Once the burst is over, the next one goes out again.
        assert!(b.allow_at(t + Duration::from_secs(11), 3, w));
        assert!(b.allow_at(t + Duration::from_secs(12), 3, w));
    }

    #[test]
    fn mica_follows_the_theme() {
        assert!(!mica_dark(Theme::Light, Some(tauri::Theme::Dark)));
        assert!(mica_dark(Theme::Dark, Some(tauri::Theme::Light)));
        // #21: following a light Windows gives the light Mica (it was always dark).
        assert!(!mica_dark(Theme::System, Some(tauri::Theme::Light)));
        assert!(mica_dark(Theme::System, Some(tauri::Theme::Dark)));
        assert!(mica_dark(Theme::System, None), "unknown: dark, as before");
    }

    fn args(list: &[&str]) -> Vec<String> {
        std::iter::once("prism")
            .chain(list.iter().copied())
            .map(String::from)
            .collect()
    }

    #[test]
    fn links_and_torrent_files_from_the_command_line() {
        assert_eq!(
            open_targets(&args(&[
                "--background",
                "magnet:?xt=urn:btih:abc",
                "https://example.com/a.zip",
                "notes.txt"
            ])),
            ["magnet:?xt=urn:btih:abc", "https://example.com/a.zip"]
        );
        assert_eq!(
            open_targets(&args(&["Linux ISO.torrent"])),
            ["Linux ISO.torrent"]
        );
    }

    #[test]
    fn a_file_url_becomes_a_path() {
        let (url, path) = if cfg!(windows) {
            (
                "file:///C:/Users/me/Linux%20ISO.torrent",
                r"C:\Users\me\Linux ISO.torrent",
            )
        } else {
            (
                "file:///home/me/Linux%20ISO.torrent",
                "/home/me/Linux ISO.torrent",
            )
        };
        assert_eq!(open_targets(&args(&[url])), [path]);
    }
}
