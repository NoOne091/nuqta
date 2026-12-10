//! Small Win32 helpers (idle time, topmost, work area, autostart).

use windows_sys::Win32::Foundation::POINT;
use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTOPRIMARY};
use windows_sys::Win32::System::SystemInformation::GetTickCount;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE,
};

/// Milliseconds since the last keyboard/mouse input (system wide).
pub fn idle_ms() -> i64 {
    unsafe {
        let mut li = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        if GetLastInputInfo(&mut li) != 0 {
            GetTickCount().wrapping_sub(li.dwTime) as i64
        } else {
            0
        }
    }
}

pub fn raise_topmost(w: &tauri::WebviewWindow) {
    if let Ok(h) = w.hwnd() {
        unsafe {
            SetWindowPos(
                h.0 as _,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
            );
        }
    }
}

/// Work area (physical px: left, top, right, bottom) of the monitor containing the point.
pub fn work_area_for(x: f64, y: f64) -> Option<(f64, f64, f64, f64)> {
    unsafe {
        let m = MonitorFromPoint(POINT { x: x as i32 + 1, y: y as i32 + 1 }, MONITOR_DEFAULTTOPRIMARY);
        let mut mi: MONITORINFO = std::mem::zeroed();
        mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(m, &mut mi) != 0 {
            let r = mi.rcWork;
            Some((r.left as f64, r.top as f64, r.right as f64, r.bottom as f64))
        } else {
            None
        }
    }
}

pub fn set_autostart(on: bool) {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok((key, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run") {
        if on {
            if let Ok(exe) = std::env::current_exe() {
                let _ = key.set_value("Nuqta", &format!("\"{}\" --autostart", exe.display()));
            }
        } else {
            let _ = key.delete_value("Nuqta");
        }
    }
}

pub fn spawn(cmd: &str, args: &[&str]) {
    use std::os::windows::process::CommandExt;
    let _ = std::process::Command::new(cmd).args(args).creation_flags(0x0800_0000).spawn();
}
