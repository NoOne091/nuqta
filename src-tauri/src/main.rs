#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod store;
mod sys;

use serde_json::{json, Value};
use std::path::PathBuf;
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use store::{local_day, now_ms, Store};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

const DEFAULT_QUOTES: &str = include_str!("../quotes.default.json");

struct AppState {
    store: Mutex<Store>,
    home: PathBuf,
    data_dir: PathBuf,
    /// launched by Windows at logon
    autostart: bool,
    /// windows that should appear as soon as their page is ready
    want_visible: Mutex<HashSet<String>>,
}

/// Mirrors the `cFollow` setting so the cursor thread never has to lock the store.
static FOLLOW: AtomicBool = AtomicBool::new(true);

impl AppState {
    fn quotes_path(&self) -> PathBuf {
        self.home.join("quotes.json")
    }
    fn fonts_dir(&self) -> PathBuf {
        self.home.join("fonts")
    }
}

type Res<T> = Result<T, String>;

fn changed(app: &AppHandle) {
    let _ = app.emit("changed", ());
}

fn event(app: &AppHandle, v: Value) {
    let _ = app.emit("nuqta-event", v);
}

// ---------------------------------------------------------------- windows

fn ensure_window(app: &AppHandle, label: &str) -> tauri::Result<WebviewWindow> {
    if let Some(w) = app.get_webview_window(label) {
        return Ok(w);
    }
    let b = match label {
        "main" => WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
            .title("نُقطة")
            .inner_size(1200.0, 780.0)
            .min_inner_size(940.0, 620.0)
            .decorations(false)
            .center(),
        "widget" => WebviewWindowBuilder::new(app, "widget", WebviewUrl::App("widget.html".into()))
            .title("نُقطة — عائمة")
            .inner_size(340.0, 130.0)
            .transparent(true)
            .decorations(false)
            .shadow(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false),
        "taskbar" => {
            WebviewWindowBuilder::new(app, "taskbar", WebviewUrl::App("taskbar.html".into()))
                .title("نُقطة — العدّاد المصغّر")
                .inner_size(220.0, 48.0)
                .transparent(true)
                .decorations(false)
                .shadow(false)
                .resizable(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .focused(false)
        }
        "welcome" => {
            WebviewWindowBuilder::new(app, "welcome", WebviewUrl::App("welcome.html".into()))
                .title("أهلاً — نُقطة")
                .inner_size(560.0, 560.0)
                .transparent(true)
                .decorations(false)
                .shadow(false)
                .resizable(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .center()
        }
        _ => return Err(tauri::Error::WindowNotFound),
    };
    b.visible(false).build()
}

/// Show a window, creating it if needed. A new one is created hidden and shows itself
/// (via `reveal`) once its page has laid out — no white flash, no half-drawn frame.
///
/// Always runs on its own thread: building a WebView from a command, menu or tray handler
/// (all of which run on the event loop) deadlocks on Windows, because the build waits for
/// the very event loop that is busy running the handler.
fn show(app: &AppHandle, label: &'static str) {
    let app = app.clone();
    std::thread::spawn(move || {
        let _guard = lock_windows();
        show_blocking(&app, label);
    });
}

/// Must be called off the event loop, with `lock_windows` held.
fn show_blocking(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.show();
        let _ = w.unminimize();
        if label == "main" || label == "welcome" {
            let _ = w.set_focus();
        }
        return;
    }
    app.state::<AppState>().want_visible.lock().unwrap().insert(label.to_string());
    let _ = ensure_window(app, label);
}

/// Serialises window creation/destruction so rapid clicks cannot build the same window twice.
/// Only ever taken on worker threads, never on the event loop.
fn lock_windows() -> std::sync::MutexGuard<'static, ()> {
    static WINDOWS: Mutex<()> = Mutex::new(());
    WINDOWS.lock().unwrap_or_else(|e| e.into_inner())
}

/// Windows that are not on screen are destroyed rather than hidden: every live
/// WebView costs a renderer process (tens of MB), so only what you see stays alive.
fn destroy(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.destroy();
    }
}

/// Bring the windows in line with the saved mode: the mini timer or the floating window.
fn apply_taskbar_mode(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let _guard = lock_windows();
        // read the mode only now: the last click wins
        let on = app.state::<AppState>().store.lock().unwrap().data.ui.taskbar_mode;
        let (next, prev) = if on { ("taskbar", "widget") } else { ("widget", "taskbar") };
        // build the new window first, so there is never a moment with nothing on screen
        show_blocking(&app, next);
        destroy(&app, prev);
    });
}

// ---------------------------------------------------------------- commands

#[tauri::command]
fn get_data(st: State<AppState>) -> Value {
    let s = st.store.lock().unwrap();
    json!({
        "sessions": s.data.sessions,
        "tasks": s.data.tasks,
        "active": s.data.active,
        "settings": s.data.settings,
        "ui": s.data.ui,
        "now": now_ms(),
        "paths": {
            "home": st.home.to_string_lossy(),
            "quotes": st.quotes_path().to_string_lossy(),
            "fonts": st.fonts_dir().to_string_lossy(),
        }
    })
}

#[tauri::command]
fn start_task(app: AppHandle, st: State<AppState>, name: String) -> Res<()> {
    let name = name.trim().chars().take(80).collect::<String>();
    if name.is_empty() {
        return Err("empty".into());
    }
    {
        let mut s = st.store.lock().unwrap();
        s.start(&name);
        s.save();
    }
    changed(&app);
    event(&app, json!({"kind": "started", "task": name}));
    Ok(())
}

#[tauri::command]
fn stop_task(app: AppHandle, st: State<AppState>) {
    let info = {
        let mut s = st.store.lock().unwrap();
        let info = s.data.active.as_ref().map(|a| (a.task.clone(), a.elapsed(now_ms())));
        s.stop();
        s.save();
        info
    };
    changed(&app);
    if let Some((task, ms)) = info {
        event(&app, json!({"kind": "stopped", "task": task, "ms": ms}));
    }
}

#[tauri::command]
fn discard_task(app: AppHandle, st: State<AppState>) {
    {
        let mut s = st.store.lock().unwrap();
        s.data.active = None;
        s.save();
    }
    changed(&app);
}

#[tauri::command]
fn toggle_pause(app: AppHandle, st: State<AppState>) {
    let paused = {
        let mut s = st.store.lock().unwrap();
        let paused = match &s.data.active {
            Some(a) if a.paused_at.is_some() => {
                s.resume();
                false
            }
            Some(_) => {
                s.pause_at(now_ms(), false);
                true
            }
            None => return,
        };
        s.save();
        paused
    };
    changed(&app);
    event(&app, json!({"kind": if paused {"paused"} else {"resumed"}}));
}

#[tauri::command]
fn delete_session(app: AppHandle, st: State<AppState>, id: u64) {
    {
        let mut s = st.store.lock().unwrap();
        s.data.sessions.retain(|x| x.id != id);
        s.save();
    }
    changed(&app);
}

#[tauri::command]
fn add_session(app: AppHandle, st: State<AppState>, task: String, start: i64, end: i64) -> Res<()> {
    let task = task.trim().to_string();
    if task.is_empty() || end <= start || end > now_ms() + 60_000 {
        return Err("invalid".into());
    }
    {
        let mut s = st.store.lock().unwrap();
        s.push_session(&task, start, end, 0);
        s.data.sessions.sort_by_key(|x| x.start);
        s.save();
    }
    changed(&app);
    Ok(())
}

#[tauri::command]
fn update_session(
    app: AppHandle,
    st: State<AppState>,
    id: u64,
    task: String,
    start: i64,
    end: i64,
) -> Res<()> {
    let task = task.trim().to_string();
    if task.is_empty() || end <= start {
        return Err("invalid".into());
    }
    {
        let mut s = st.store.lock().unwrap();
        s.ensure_task(&task);
        if let Some(x) = s.data.sessions.iter_mut().find(|x| x.id == id) {
            x.task = task;
            x.start = start;
            x.end = end;
            x.paused = x.paused.min(end - start);
        }
        s.data.sessions.sort_by_key(|x| x.start);
        s.save();
    }
    changed(&app);
    Ok(())
}

#[tauri::command]
fn rename_task(app: AppHandle, st: State<AppState>, old: String, new: String) -> Res<()> {
    let new = new.trim().to_string();
    if new.is_empty() {
        return Err("empty".into());
    }
    {
        let mut s = st.store.lock().unwrap();
        let exists = s.data.tasks.iter().any(|t| t.name == new);
        if exists {
            // merging into an existing task
            s.data.tasks.retain(|t| t.name != old);
        } else if let Some(t) = s.data.tasks.iter_mut().find(|t| t.name == old) {
            t.name = new.clone();
        }
        for x in s.data.sessions.iter_mut().filter(|x| x.task == old) {
            x.task = new.clone();
        }
        if let Some(a) = s.data.active.as_mut() {
            if a.task == old {
                a.task = new.clone();
            }
        }
        s.save();
    }
    changed(&app);
    Ok(())
}

#[tauri::command]
fn set_task_color(app: AppHandle, st: State<AppState>, name: String, color: String) {
    {
        let mut s = st.store.lock().unwrap();
        if let Some(t) = s.data.tasks.iter_mut().find(|t| t.name == name) {
            t.color = color;
        }
        s.save();
    }
    changed(&app);
}

#[tauri::command]
fn delete_task(app: AppHandle, st: State<AppState>, name: String) {
    {
        let mut s = st.store.lock().unwrap();
        if s.data.active.as_ref().map(|a| a.task == name).unwrap_or(false) {
            s.data.active = None;
        }
        s.data.tasks.retain(|t| t.name != name);
        s.data.sessions.retain(|x| x.task != name);
        s.save();
    }
    changed(&app);
}

fn apply_settings(app: &AppHandle, s: &Store) {
    FOLLOW.store(s.setting_bool("cFollow", true), Ordering::Relaxed);
    if let Some(w) = app.get_webview_window("widget") {
        let _ = w.set_always_on_top(s.setting_bool("alwaysOnTop", true));
        let _ = w.set_ignore_cursor_events(s.setting_bool("clickThrough", false));
    }
}

#[tauri::command]
fn save_settings(app: AppHandle, st: State<AppState>, settings: Value) -> Res<()> {
    if !settings.is_object() {
        return Err("invalid".into());
    }
    let (widget_change, taskbar_mode) = {
        let mut s = st.store.lock().unwrap();
        let was = s.setting_bool("showWidget", true);
        let was_auto = s.setting_bool("autostart", true);
        s.data.settings = settings.clone();
        s.save();
        apply_settings(&app, &s);
        let now = s.setting_bool("showWidget", true);
        if was_auto != s.setting_bool("autostart", true) {
            sys::set_autostart(s.setting_bool("autostart", true));
        }
        ((was != now).then_some(now), s.data.ui.taskbar_mode)
    };
    match widget_change {
        Some(true) if !taskbar_mode => show(&app, "widget"),
        Some(false) => destroy(&app, "widget"),
        _ => {}
    }
    let _ = app.emit("settings", settings);
    Ok(())
}

#[tauri::command]
fn get_quotes(st: State<AppState>) -> Value {
    let p = st.quotes_path();
    if !p.exists() {
        let _ = std::fs::create_dir_all(&st.home);
        let _ = std::fs::write(&p, DEFAULT_QUOTES);
    }
    match std::fs::read_to_string(&p) {
        Ok(txt) => match serde_json::from_str::<Value>(txt.trim_start_matches('\u{feff}')) {
            Ok(v) => json!({"ok": true, "data": v, "path": p.to_string_lossy()}),
            Err(e) => json!({
                "ok": false,
                "error": format!("{e}"),
                "data": serde_json::from_str::<Value>(DEFAULT_QUOTES).unwrap_or(Value::Null),
                "path": p.to_string_lossy()
            }),
        },
        Err(e) => json!({"ok": false, "error": format!("{e}"), "path": p.to_string_lossy()}),
    }
}

#[tauri::command]
fn reset_quotes(app: AppHandle, st: State<AppState>) {
    let p = st.quotes_path();
    if p.exists() {
        let _ = std::fs::copy(&p, p.with_extension("backup.json"));
    }
    let _ = std::fs::write(&p, DEFAULT_QUOTES);
    let _ = app.emit("quotes-changed", ());
}

#[tauri::command]
fn list_fonts(st: State<AppState>) -> Vec<String> {
    let dir = st.fonts_dir();
    let _ = std::fs::create_dir_all(&dir);
    let mut out: Vec<String> = std::fs::read_dir(&dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.file_name().to_string_lossy().to_string())
                .filter(|n| {
                    let l = n.to_lowercase();
                    l.ends_with(".ttf") || l.ends_with(".otf") || l.ends_with(".woff") || l.ends_with(".woff2")
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort();
    out
}

#[tauri::command]
fn read_font(st: State<AppState>, name: String) -> Res<tauri::ipc::Response> {
    if name.contains(['/', '\\']) || name.contains("..") {
        return Err("bad name".into());
    }
    std::fs::read(st.fonts_dir().join(name))
        .map(tauri::ipc::Response::new)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_path(st: State<AppState>, what: String) {
    let _ = std::fs::create_dir_all(st.fonts_dir());
    match what.as_str() {
        "quotes" => sys::spawn("notepad.exe", &[&st.quotes_path().to_string_lossy()]),
        "fonts" => sys::spawn("explorer.exe", &[&st.fonts_dir().to_string_lossy()]),
        "data" => sys::spawn("explorer.exe", &[&st.data_dir.to_string_lossy()]),
        _ => sys::spawn("explorer.exe", &[&st.home.to_string_lossy()]),
    }
}

#[tauri::command]
fn show_window(app: AppHandle, label: String, page: Option<String>) {
    let target = match label.as_str() {
        "main" => "main",
        "welcome" => "welcome",
        _ => return,
    };
    show(&app, target);
    if let Some(p) = page {
        let _ = app.emit_to(label.as_str(), "navigate", p);
    }
}

/// Called by a window once its content is laid out; shows it if it is supposed to be visible.
#[tauri::command]
fn reveal(app: AppHandle, window: WebviewWindow, st: State<AppState>) {
    let (taskbar_mode, show_widget) = {
        let s = st.store.lock().unwrap();
        (s.data.ui.taskbar_mode, s.setting_bool("showWidget", true))
    };
    let wanted = st.want_visible.lock().unwrap().remove(window.label());
    let visible = match window.label() {
        "widget" => show_widget && !taskbar_mode,
        "taskbar" => taskbar_mode,
        _ => wanted || window.label() == "welcome",
    };
    if visible {
        let _ = window.show();
        if window.label() == "main" || window.label() == "welcome" {
            let _ = window.set_focus();
        }
    }
    if window.label() == "widget" {
        let s = st.store.lock().unwrap();
        apply_settings(&app, &s);
    }
}

#[tauri::command]
fn win_action(window: WebviewWindow, action: String) {
    let _ = match action.as_str() {
        "minimize" => window.minimize(),
        "maximize" => {
            if window.is_maximized().unwrap_or(false) {
                window.unmaximize()
            } else {
                window.maximize()
            }
        }
        // closing frees the whole renderer; the window is rebuilt when reopened
        "hide" | "close" => window.destroy(),
        "focus" => window.set_focus(),
        _ => Ok(()),
    };
}

/// Set position and/or size of the calling window (logical pixels).
#[tauri::command]
fn set_geom(window: WebviewWindow, x: Option<f64>, y: Option<f64>, w: Option<f64>, h: Option<f64>) {
    if let (Some(w), Some(h)) = (w, h) {
        let _ = window.set_size(LogicalSize::new(w.max(1.0), h.max(1.0)));
    }
    if let (Some(x), Some(y)) = (x, y) {
        let _ = window.set_position(LogicalPosition::new(x, y));
    }
}

/// Window geometry in logical pixels plus the monitor work area.
#[tauri::command]
fn get_geom(window: WebviewWindow) -> Value {
    let sf = window.scale_factor().unwrap_or(1.0);
    let pos = window.outer_position().map(|p| p.to_logical::<f64>(sf)).ok();
    let size = window.inner_size().map(|p| p.to_logical::<f64>(sf)).ok();
    let mon = window.current_monitor().ok().flatten().or_else(|| window.primary_monitor().ok().flatten());
    let monitor = mon.map(|m| {
        let msf = m.scale_factor();
        let mp = m.position().to_logical::<f64>(msf);
        let ms = m.size().to_logical::<f64>(msf);
        let wa = sys::work_area_for(mp.x * msf, mp.y * msf);
        json!({
            "x": mp.x, "y": mp.y, "w": ms.width, "h": ms.height, "scale": msf,
            "work": wa.map(|(l, t, r, b)| json!({
                "x": l / msf, "y": t / msf, "w": (r - l) / msf, "h": (b - t) / msf
            }))
        })
    });
    json!({
        "x": pos.map(|p| p.x), "y": pos.map(|p| p.y),
        "w": size.map(|s| s.width), "h": size.map(|s| s.height),
        "scale": sf, "monitor": monitor
    })
}

/// Right-click menu for the floating / taskbar windows.
#[tauri::command(async)] // a popup menu blocks; keep it off the IPC handler
fn context_menu(app: AppHandle, window: WebviewWindow, st: State<AppState>) -> Res<()> {
    let (active, paused, taskbar_mode) = {
        let s = st.store.lock().unwrap();
        (
            s.data.active.is_some(),
            s.data.active.as_ref().map(|a| a.paused_at.is_some()).unwrap_or(false),
            s.data.ui.taskbar_mode,
        )
    };
    let e = |e: tauri::Error| e.to_string();
    let m = |id: &str, text: &str, enabled: bool| MenuItem::with_id(&app, id, text, enabled, None::<&str>);
    let menu = Menu::with_items(
        &app,
        &[
            &m("dash", "لوحة الإحصائيات", true).map_err(e)?,
            &PredefinedMenuItem::separator(&app).map_err(e)?,
            &m("pause", if paused { "▶ استئناف" } else { "⏸ إيقاف مؤقت" }, active).map_err(e)?,
            &m("stop", "■ إنهاء وحفظ الجلسة", active).map_err(e)?,
            &PredefinedMenuItem::separator(&app).map_err(e)?,
            &m("layout", "تبديل نمط العرض", !taskbar_mode).map_err(e)?,
            &m("taskbar", if taskbar_mode { "⬆ إرجاعها للشاشة" } else { "⬇ تصغيرها فوق الساعة" }, true).map_err(e)?,
            &m("hidewidget", "إخفاء (تبقى في أيقونة الساعة)", true).map_err(e)?,
            &PredefinedMenuItem::separator(&app).map_err(e)?,
            &m("quit", "إغلاق البرنامج", true).map_err(e)?,
        ],
    )
    .map_err(e)?;
    window.popup_menu(&menu).map_err(e)
}

#[tauri::command]
fn set_taskbar_mode(app: AppHandle, st: State<AppState>, on: bool) {
    {
        let mut s = st.store.lock().unwrap();
        s.data.ui.taskbar_mode = on;
        s.save();
    }
    apply_taskbar_mode(&app);
    changed(&app);
}

#[tauri::command]
fn save_ui_pos(st: State<AppState>, which: String, x: f64, y: f64) {
    let mut s = st.store.lock().unwrap();
    match which.as_str() {
        "taskbar" => s.data.ui.taskbar_x = Some(x),
        _ => s.data.ui.widget_pos = Some((x, y)),
    }
    s.dirty = true;
}

#[tauri::command]
fn welcome_done(app: AppHandle, st: State<AppState>) {
    {
        let mut s = st.store.lock().unwrap();
        s.data.ui.last_welcome = local_day(now_ms());
        s.data.ui.first_run_done = true;
        s.save();
    }
    if let Some(w) = app.get_webview_window("welcome") {
        let _ = w.close();
    }
}

#[tauri::command]
fn launch_info(st: State<AppState>) -> Value {
    json!({"autostart": st.autostart})
}

#[tauri::command]
fn quit(app: AppHandle, st: State<AppState>) {
    {
        let mut s = st.store.lock().unwrap();
        s.stop();
        s.save();
    }
    app.exit(0);
}

// ---------------------------------------------------------------- tray

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let dash = MenuItem::with_id(app, "dash", "لوحة الإحصائيات", true, None::<&str>)?;
    let widget = MenuItem::with_id(app, "widget", "إظهار / إخفاء النافذة العائمة", true, None::<&str>)?;
    let taskbar = MenuItem::with_id(app, "taskbar", "تبديل العدّاد المصغّر", true, None::<&str>)?;
    let pause = MenuItem::with_id(app, "pause", "إيقاف مؤقت / استئناف", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "إنهاء الجلسة", true, None::<&str>)?;
    let unlock = MenuItem::with_id(app, "unlock", "إلغاء تمرير النقرات", true, None::<&str>)?;
    let quit_i = MenuItem::with_id(app, "quit", "إغلاق البرنامج", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&dash, &widget, &taskbar, &sep, &pause, &stop, &unlock, &sep2, &quit_i])?;

    #[allow(deprecated)]
    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().expect("icon"))
        .tooltip("نُقطة")
        .menu(&menu)
        .menu_on_left_click(false)
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                show(tray.app_handle(), "main");
            }
        })
        .build(app)?;
    Ok(())
}

/// One handler for every menu (tray + right-click menus).
fn handle_menu(app: &AppHandle, id: &str) {
    let st = app.state::<AppState>();
    let taskbar_on = { st.store.lock().unwrap().data.ui.taskbar_mode };
    match id {
        "dash" => show(app, "main"),
        "widget" => {
            if taskbar_on {
                set_taskbar_mode(app.clone(), st, false);
            } else if app.get_webview_window("widget").map(|w| w.is_visible().unwrap_or(false)).unwrap_or(false) {
                destroy(app, "widget");
            } else {
                show(app, "widget");
            }
        }
        "hidewidget" => {
            destroy(app, if taskbar_on { "taskbar" } else { "widget" });
        }
        "taskbar" => set_taskbar_mode(app.clone(), st, !taskbar_on),
        "layout" => {
            let _ = app.emit_to("widget", "cycle-layout", ());
        }
        "pause" => toggle_pause(app.clone(), st),
        "stop" => stop_task(app.clone(), st),
        "unlock" => {
            let settings = {
                let s = st.store.lock().unwrap();
                let mut v = s.data.settings.clone();
                v["clickThrough"] = json!(false);
                v
            };
            let _ = save_settings(app.clone(), st, settings);
        }
        "quit" => quit(app.clone(), st),
        _ => {}
    }
}

/// Eyes follow the mouse: one tiny thread reads the cursor 20×/s and only talks to the
/// visible windows when the cursor actually moved (zero work while the mouse is still).
fn cursor_watch(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last = (f64::NAN, f64::NAN);
        loop {
            std::thread::sleep(Duration::from_millis(50));
            if !FOLLOW.load(Ordering::Relaxed) {
                continue;
            }
            let Ok(c) = app.cursor_position() else { continue };
            if (c.x - last.0).abs() < 1.0 && (c.y - last.1).abs() < 1.0 {
                continue;
            }
            last = (c.x, c.y);
            for (label, w) in app.webview_windows() {
                if !w.is_visible().unwrap_or(false) || w.is_minimized().unwrap_or(false) {
                    continue;
                }
                if let Ok(p) = w.inner_position() {
                    let sf = w.scale_factor().unwrap_or(1.0);
                    let _ = app.emit_to(label.as_str(), "cursor", ((c.x - p.x as f64) / sf, (c.y - p.y as f64) / sf));
                }
            }
        }
    });
}

fn fmt_hms(ms: i64) -> String {
    let s = ms / 1000;
    format!("{:02}:{:02}:{:02}", s / 3600, (s / 60) % 60, s % 60)
}

// ---------------------------------------------------------------- background ticker

fn ticker(app: AppHandle) {
    std::thread::spawn(move || {
        let mut tick: u64 = 0;
        let mut last_tick = now_ms();
        let mut idle_announced = false;
        let mut quotes_mtime = None;
        loop {
            std::thread::sleep(Duration::from_millis(1000));
            tick += 1;
            let st = app.state::<AppState>();
            let now = now_ms();
            let mut events: Vec<Value> = Vec::new();
            let mut did_change = false;
            let tooltip;
            let taskbar_mode;
            {
                let mut s = st.store.lock().unwrap();
                let idle_min = s.setting_i64("idleMinutes", 10);
                let break_every = s.setting_i64("breakEvery", 60);
                let goal = s.setting_i64("dailyGoal", 240);
                let gap = now - last_tick;

                if let Some(a) = s.data.active.clone() {
                    let running = a.paused_at.is_none();
                    if running && gap > 90_000 {
                        // the PC slept / hibernated: don't count that time
                        s.pause_at(last_tick, true);
                        events.push(json!({"kind": "idle", "reason": "sleep"}));
                        did_change = true;
                        idle_announced = false;
                    } else if running && idle_min > 0 {
                        let idle = sys::idle_ms();
                        if idle >= idle_min * 60_000 {
                            s.pause_at(now - idle, true);
                            events.push(json!({"kind": "idle", "minutes": idle / 60_000}));
                            did_change = true;
                            idle_announced = false;
                        }
                    } else if !running && a.idle_paused && !idle_announced && sys::idle_ms() < 3_000 {
                        idle_announced = true;
                        events.push(json!({"kind": "back", "task": a.task}));
                    }
                    if running && break_every > 0 {
                        let n = (a.elapsed(now) / (break_every * 60_000)) as u32;
                        if n > a.breaks {
                            if let Some(am) = s.data.active.as_mut() {
                                am.breaks = n;
                            }
                            events.push(json!({"kind": "break", "n": n, "minutes": n as i64 * break_every}));
                            s.dirty = true;
                        }
                    }
                    if let Some(am) = s.data.active.as_mut() {
                        am.heartbeat = now;
                    }
                }
                let today = local_day(now);
                if goal > 0 && s.data.ui.goal_notified != today && s.today_total(now) >= goal * 60_000 {
                    s.data.ui.goal_notified = today;
                    s.dirty = true;
                    events.push(json!({"kind": "goal", "minutes": goal}));
                }
                if did_change || (s.dirty && tick % 5 == 0) || (s.data.active.is_some() && tick % 30 == 0) {
                    s.save();
                }
                tooltip = match &s.data.active {
                    Some(a) => format!(
                        "نُقطة — {}{}\n{}  ·  اليوم {}",
                        a.task,
                        if a.paused_at.is_some() { " (متوقف)" } else { "" },
                        fmt_hms(a.elapsed(now)),
                        fmt_hms(s.today_total(now))
                    ),
                    None => format!("نُقطة — اليوم {}", fmt_hms(s.today_total(now))),
                };
                taskbar_mode = s.data.ui.taskbar_mode;
            }
            last_tick = now;

            if did_change {
                changed(&app);
            }
            for e in events {
                event(&app, e);
            }
            if tick % 5 == 0 {
                if let Some(t) = app.tray_by_id("main") {
                    let _ = t.set_tooltip(Some(tooltip));
                }
                // live-reload quotes when the user edits the file
                let m = std::fs::metadata(st.quotes_path()).and_then(|m| m.modified()).ok();
                if quotes_mtime.is_some() && m != quotes_mtime {
                    let _ = app.emit("quotes-changed", ());
                }
                quotes_mtime = m;
            }
            if taskbar_mode {
                // the taskbar raises itself when clicked; keep our mini widget above it
                if let Some(w) = app.get_webview_window("taskbar") {
                    if w.is_visible().unwrap_or(false) {
                        sys::raise_topmost(&w);
                    }
                }
            }
        }
    });
}

// ---------------------------------------------------------------- main

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show(app, "main");
        }))
        .setup(|app| {
            let handle = app.handle().clone();
            let data_dir = app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from("."));
            let _ = std::fs::create_dir_all(&data_dir);
            let home = app
                .path()
                .document_dir()
                .map(|d| d.join("Nuqta"))
                .unwrap_or_else(|_| data_dir.join("Nuqta"));
            let _ = std::fs::create_dir_all(home.join("fonts"));
            let autostart = std::env::args().any(|a| a == "--autostart");

            let mut store = Store::load(data_dir.join("data.json"));
            if store.data.settings.get("autostart").is_none() {
                store.data.settings["autostart"] = json!(true);
                store.save();
            }
            let first_run = !store.data.ui.first_run_done;
            let today = local_day(now_ms());
            let want_welcome = first_run || (autostart && store.data.ui.last_welcome != today);
            let taskbar_mode = store.data.ui.taskbar_mode;
            let store_show_widget = store.setting_bool("showWidget", true);
            sys::set_autostart(store.setting_bool("autostart", true));

            app.manage(AppState {
                store: Mutex::new(store),
                home,
                data_dir: data_dir.clone(),
                autostart,
                want_visible: Mutex::new(if autostart { HashSet::new() } else { HashSet::from(["main".to_string()]) }),
            });

            build_tray(&handle)?;
            // create windows hidden; each reveals itself when its UI is ready
            if taskbar_mode {
                ensure_window(&handle, "taskbar")?;
            } else if store_show_widget {
                ensure_window(&handle, "widget")?;
            }
            if !autostart {
                ensure_window(&handle, "main")?;
            }
            if want_welcome {
                ensure_window(&handle, "welcome")?;
            }
            {
                let st = handle.state::<AppState>();
                let s = st.store.lock().unwrap();
                FOLLOW.store(s.setting_bool("cFollow", true), Ordering::Relaxed);
            }
            ticker(handle.clone());
            cursor_watch(handle);
            Ok(())
        })
        .on_menu_event(|app, ev| handle_menu(app, ev.id().as_ref()))
        .invoke_handler(tauri::generate_handler![
            get_data,
            start_task,
            stop_task,
            discard_task,
            toggle_pause,
            delete_session,
            add_session,
            update_session,
            rename_task,
            set_task_color,
            delete_task,
            save_settings,
            get_quotes,
            reset_quotes,
            list_fonts,
            read_font,
            open_path,
            show_window,
            reveal,
            win_action,
            set_geom,
            get_geom,
            context_menu,
            set_taskbar_mode,
            save_ui_pos,
            welcome_done,
            launch_info,
            quit
        ])
        .build(tauri::generate_context!())
        .expect("error while building Nuqta")
        .run(|_app, ev| {
            // closing the last window must not quit: Nuqta lives in the tray
            if let tauri::RunEvent::ExitRequested { api, code, .. } = ev {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
        });
}
