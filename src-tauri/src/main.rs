// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager,
};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{
    GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState,
};

const DEFAULT_HOTKEY: &str = "Ctrl + Shift + Space";
const HOTKEY_STATE_EVENT: &str = "promptpop://hotkey-state-changed";
const TRAY_ID: &str = "promptpop-tray";
const TRAY_OPEN_ID: &str = "open_main";
const TRAY_CAPTURE_ID: &str = "capture_prompt";
const TRAY_TOGGLE_SHORTCUT_ID: &str = "toggle_shortcut";
const TRAY_QUIT_ID: &str = "quit_app";

struct PromptPopState {
    hotkey: Mutex<String>,
    paused: AtomicBool,
    registered: AtomicBool,
    quitting: AtomicBool,
    toggle_shortcut_item: Mutex<Option<MenuItem<tauri::Wry>>>,
}

impl PromptPopState {
    fn new() -> Self {
        Self {
            hotkey: Mutex::new(DEFAULT_HOTKEY.to_string()),
            paused: AtomicBool::new(false),
            registered: AtomicBool::new(false),
            quitting: AtomicBool::new(false),
            toggle_shortcut_item: Mutex::new(None),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HotkeyStatePayload {
    hotkey: String,
    paused: bool,
    status: &'static str,
}

fn normalize_hotkey(hotkey: &str) -> String {
    hotkey
        .split('+')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("+")
}

fn build_hotkey_state(app: &tauri::AppHandle) -> HotkeyStatePayload {
    let state = app.state::<PromptPopState>();
    let hotkey = state.hotkey.lock().unwrap().clone();
    let paused = state.paused.load(Ordering::Relaxed);
    let registered = state.registered.load(Ordering::Relaxed);
    let status = if paused {
        "paused"
    } else if registered {
        "enabled"
    } else {
        "conflict"
    };

    HotkeyStatePayload {
        hotkey,
        paused,
        status,
    }
}

fn update_tray_toggle_label(app: &tauri::AppHandle) {
    let state = app.state::<PromptPopState>();
    let should_resume =
        state.paused.load(Ordering::Relaxed) || !state.registered.load(Ordering::Relaxed);
    let label = if should_resume {
        "恢复快捷键"
    } else {
        "暂停快捷键"
    };

    let item = state.toggle_shortcut_item.lock().unwrap().clone();
    if let Some(item) = item {
        let _ = item.set_text(label);
    }
}

fn publish_hotkey_state(app: &tauri::AppHandle) -> HotkeyStatePayload {
    update_tray_toggle_label(app);
    let payload = build_hotkey_state(app);
    let _ = app.emit(HOTKEY_STATE_EVENT, payload.clone());
    payload
}

fn show_main_window_internal(app: &tauri::AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        window.show()?;
        let _ = window.unminimize();
        window.set_focus()?;
    }
    Ok(())
}

fn hide_main_window_internal(app: &tauri::AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        window.hide()?;
    }
    Ok(())
}

fn show_capture_window_internal(app: &tauri::AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("capture") {
        let _ = window.set_shadow(false);
        window.show()?;
        window.center()?;
        window.set_focus()?;
        let _ = window.emit("focus-input", ());
    }
    Ok(())
}

fn hide_capture_window_internal(app: &tauri::AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("capture") {
        window.hide()?;
    }
    Ok(())
}

fn register_hotkey(app: &tauri::AppHandle, hotkey: &str) -> Result<(), String> {
    let shortcut: Shortcut = normalize_hotkey(hotkey)
        .parse()
        .map_err(|error| format!("快捷键格式无效: {error}"))?;

    app.global_shortcut()
        .on_shortcut(shortcut, |app, _shortcut, event: ShortcutEvent| {
            if event.state == ShortcutState::Pressed {
                let _ = show_capture_window_internal(app);
            }
        })
        .map_err(|error| format!("快捷键注册失败: {error}"))
}

fn pause_hotkey_internal(app: &tauri::AppHandle) -> Result<HotkeyStatePayload, String> {
    app.global_shortcut()
        .unregister_all()
        .map_err(|error| format!("快捷键暂停失败: {error}"))?;

    let state = app.state::<PromptPopState>();
    state.paused.store(true, Ordering::Relaxed);
    state.registered.store(false, Ordering::Relaxed);

    Ok(publish_hotkey_state(app))
}

fn resume_hotkey_internal(app: &tauri::AppHandle) -> HotkeyStatePayload {
    let hotkey = app.state::<PromptPopState>().hotkey.lock().unwrap().clone();
    let _ = app.global_shortcut().unregister_all();

    let state = app.state::<PromptPopState>();
    match register_hotkey(app, &hotkey) {
        Ok(_) => {
            state.paused.store(false, Ordering::Relaxed);
            state.registered.store(true, Ordering::Relaxed);
        }
        Err(error) => {
            eprintln!("{error}");
            state.paused.store(false, Ordering::Relaxed);
            state.registered.store(false, Ordering::Relaxed);
        }
    }

    publish_hotkey_state(app)
}

fn sync_hotkey_internal(app: &tauri::AppHandle, hotkey: String) -> HotkeyStatePayload {
    let _ = app.global_shortcut().unregister_all();

    {
        let state = app.state::<PromptPopState>();
        *state.hotkey.lock().unwrap() = hotkey.clone();
        state.paused.store(false, Ordering::Relaxed);
    }

    let state = app.state::<PromptPopState>();
    match register_hotkey(app, &hotkey) {
        Ok(_) => {
            state.registered.store(true, Ordering::Relaxed);
        }
        Err(error) => {
            eprintln!("{error}");
            state.registered.store(false, Ordering::Relaxed);
        }
    }

    publish_hotkey_state(app)
}

fn setup_tray(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let open_item = MenuItem::with_id(app, TRAY_OPEN_ID, "打开 PromptPop", true, None::<&str>)?;
    let capture_item =
        MenuItem::with_id(app, TRAY_CAPTURE_ID, "捕获 Prompt", true, None::<&str>)?;
    let toggle_item = MenuItem::with_id(
        app,
        TRAY_TOGGLE_SHORTCUT_ID,
        "暂停快捷键",
        true,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, TRAY_QUIT_ID, "退出应用", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&open_item, &capture_item, &toggle_item, &separator, &quit_item],
    )?;

    app.state::<PromptPopState>()
        .toggle_shortcut_item
        .lock()
        .unwrap()
        .replace(toggle_item);

    let tray_icon = app
        .default_window_icon()
        .cloned()
        .ok_or_else(|| std::io::Error::other("missing default window icon"))?;

    let _tray = TrayIconBuilder::with_id(TRAY_ID)
        .icon(tray_icon)
        .menu(&menu)
        .tooltip("PromptPop")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            if event.id() == TRAY_OPEN_ID {
                let _ = show_main_window_internal(app);
            } else if event.id() == TRAY_CAPTURE_ID {
                let _ = show_capture_window_internal(app);
            } else if event.id() == TRAY_TOGGLE_SHORTCUT_ID {
                let state = app.state::<PromptPopState>();
                if state.paused.load(Ordering::Relaxed)
                    || !state.registered.load(Ordering::Relaxed)
                {
                    let _ = resume_hotkey_internal(app);
                } else {
                    let _ = pause_hotkey_internal(app);
                }
            } else if event.id() == TRAY_QUIT_ID {
                app.state::<PromptPopState>()
                    .quitting
                    .store(true, Ordering::Relaxed);
                app.exit(0);
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = show_main_window_internal(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

#[tauri::command]
fn show_main_window(app: tauri::AppHandle) -> Result<(), String> {
    show_main_window_internal(&app).map_err(|error| error.to_string())
}

#[tauri::command]
fn hide_main_window(app: tauri::AppHandle) -> Result<(), String> {
    hide_main_window_internal(&app).map_err(|error| error.to_string())
}

#[tauri::command]
fn show_capture_window(app: tauri::AppHandle) -> Result<(), String> {
    show_capture_window_internal(&app).map_err(|error| error.to_string())
}

#[tauri::command]
fn hide_capture_window(app: tauri::AppHandle) -> Result<(), String> {
    hide_capture_window_internal(&app).map_err(|error| error.to_string())
}

#[tauri::command]
fn sync_hotkey(app: tauri::AppHandle, hotkey: String) -> HotkeyStatePayload {
    sync_hotkey_internal(&app, hotkey)
}

#[tauri::command]
fn set_hotkey(app: tauri::AppHandle, hotkey: String) -> Result<HotkeyStatePayload, String> {
    let state = app.state::<PromptPopState>();
    let previous_hotkey = state.hotkey.lock().unwrap().clone();
    let was_paused = state.paused.load(Ordering::Relaxed);
    let was_registered = state.registered.load(Ordering::Relaxed);

    if was_paused {
        *state.hotkey.lock().unwrap() = hotkey;
        return Ok(publish_hotkey_state(&app));
    }

    app.global_shortcut()
        .unregister_all()
        .map_err(|error| format!("快捷键更新失败: {error}"))?;

    match register_hotkey(&app, &hotkey) {
        Ok(_) => {
            *state.hotkey.lock().unwrap() = hotkey;
            state.paused.store(false, Ordering::Relaxed);
            state.registered.store(true, Ordering::Relaxed);
            Ok(publish_hotkey_state(&app))
        }
        Err(error) => {
            let restored = if was_registered {
                register_hotkey(&app, &previous_hotkey).is_ok()
            } else {
                false
            };

            state.paused.store(was_paused, Ordering::Relaxed);
            state.registered.store(restored, Ordering::Relaxed);
            let _ = publish_hotkey_state(&app);
            Err(error)
        }
    }
}

#[tauri::command]
fn pause_hotkey(app: tauri::AppHandle) -> Result<HotkeyStatePayload, String> {
    pause_hotkey_internal(&app)
}

#[tauri::command]
fn resume_hotkey(app: tauri::AppHandle) -> HotkeyStatePayload {
    resume_hotkey_internal(&app)
}

#[tauri::command]
fn get_hotkey_state(app: tauri::AppHandle) -> HotkeyStatePayload {
    build_hotkey_state(&app)
}

fn main() {
    tauri::Builder::default()
        .manage(PromptPopState::new())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None::<Vec<&str>>,
        ))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let app_handle = app.handle().clone();
            setup_tray(&app_handle)?;

            let capture_window = app.get_webview_window("capture").unwrap();
            let main_window = app.get_webview_window("main").unwrap();

            let _ = capture_window.set_shadow(false);
            capture_window.hide().unwrap();

            let main_window_clone = main_window.clone();
            let main_app = app.handle().clone();
            main_window.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    if !main_app
                        .state::<PromptPopState>()
                        .quitting
                        .load(Ordering::Relaxed)
                    {
                        api.prevent_close();
                        let _ = main_window_clone.hide();
                    }
                }
            });

            let capture_window_clone = capture_window.clone();
            let capture_app = app.handle().clone();
            capture_window.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    if !capture_app
                        .state::<PromptPopState>()
                        .quitting
                        .load(Ordering::Relaxed)
                    {
                        api.prevent_close();
                        let _ = capture_window_clone.hide();
                    }
                }
            });

            let _ = sync_hotkey_internal(&app_handle, DEFAULT_HOTKEY.to_string());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            show_main_window,
            hide_main_window,
            show_capture_window,
            hide_capture_window,
            sync_hotkey,
            set_hotkey,
            pause_hotkey,
            resume_hotkey,
            get_hotkey_state,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
