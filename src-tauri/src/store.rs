//! Persistent data model: tasks, sessions, the running session and free-form UI settings.
//! Everything is stored as a single JSON file written atomically (tmp + rename).

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

pub fn local_day(ms: i64) -> String {
    use chrono::TimeZone;
    match chrono::Local.timestamp_millis_opt(ms) {
        chrono::LocalResult::Single(d) | chrono::LocalResult::Ambiguous(d, _) => {
            d.format("%Y-%m-%d").to_string()
        }
        _ => String::new(),
    }
}

/// Start of the local day containing `ms`, in unix ms.
pub fn day_start(ms: i64) -> i64 {
    use chrono::{Local, TimeZone};
    let d = match Local.timestamp_millis_opt(ms) {
        chrono::LocalResult::Single(d) | chrono::LocalResult::Ambiguous(d, _) => d,
        _ => return ms,
    };
    let midnight = d.date_naive().and_hms_opt(0, 0, 0).unwrap();
    match Local.from_local_datetime(&midnight) {
        chrono::LocalResult::Single(m) | chrono::LocalResult::Ambiguous(m, _) => m.timestamp_millis(),
        _ => ms,
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Session {
    pub id: u64,
    pub task: String,
    pub start: i64,
    pub end: i64,
    /// total paused milliseconds inside [start, end]
    #[serde(default)]
    pub paused: i64,
}

impl Session {
    pub fn duration(&self) -> i64 {
        (self.end - self.start - self.paused).max(0)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Task {
    pub name: String,
    pub color: String,
    pub created: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Active {
    pub task: String,
    pub start: i64,
    #[serde(default)]
    pub paused: i64,
    #[serde(default)]
    pub paused_at: Option<i64>,
    /// true when the pause was triggered automatically by idle detection
    #[serde(default)]
    pub idle_paused: bool,
    /// number of break reminders already shown in this session
    #[serde(default)]
    pub breaks: u32,
    /// last time the app knew it was alive (used to close sessions after a crash / shutdown)
    #[serde(default)]
    pub heartbeat: i64,
}

impl Active {
    pub fn elapsed(&self, now: i64) -> i64 {
        let extra = self.paused_at.map(|p| now - p).unwrap_or(0);
        (now - self.start - self.paused - extra).max(0)
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct UiState {
    #[serde(default)]
    pub widget_pos: Option<(f64, f64)>,
    #[serde(default)]
    pub taskbar_mode: bool,
    #[serde(default)]
    pub taskbar_x: Option<f64>,
    #[serde(default)]
    pub last_welcome: String,
    #[serde(default)]
    pub goal_notified: String,
    #[serde(default)]
    pub first_run_done: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Data {
    #[serde(default)]
    pub sessions: Vec<Session>,
    #[serde(default)]
    pub tasks: Vec<Task>,
    #[serde(default)]
    pub active: Option<Active>,
    #[serde(default = "empty_obj")]
    pub settings: Value,
    #[serde(default)]
    pub next_id: u64,
    #[serde(default)]
    pub ui: UiState,
}

fn empty_obj() -> Value {
    Value::Object(Default::default())
}

const PALETTE: [&str; 12] = [
    "#7C9CFF", "#F7A8C4", "#7FD8BE", "#FFC66D", "#B49CFF", "#6FD3F5", "#FF9F7A", "#A6E36F",
    "#F582AE", "#8BD3C7", "#E0B354", "#9AA8FF",
];

pub struct Store {
    pub data: Data,
    path: PathBuf,
    pub dirty: bool,
}

impl Store {
    pub fn load(path: PathBuf) -> Store {
        let data = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<Data>(&s).ok())
            .unwrap_or_else(|| {
                // keep a backup of an unreadable file instead of silently overwriting it
                if path.exists() {
                    let _ = fs::copy(&path, path.with_extension("broken.json"));
                }
                Data { settings: empty_obj(), ..Default::default() }
            });
        let mut s = Store { data, path, dirty: false };
        if !s.data.settings.is_object() {
            s.data.settings = empty_obj();
        }
        // a session left running when the app/PC stopped: close it at its last heartbeat
        if let Some(a) = s.data.active.take() {
            let end = if a.heartbeat > a.start { a.heartbeat } else { a.start };
            let mut a2 = a.clone();
            if let Some(p) = a2.paused_at.take() {
                a2.paused += (end - p).max(0);
            }
            s.push_session(&a2.task, a2.start, end, a2.paused);
            s.dirty = true;
        }
        s.save();
        s
    }

    pub fn save(&mut self) {
        if let Ok(json) = serde_json::to_string(&self.data) {
            let tmp = self.path.with_extension("tmp");
            if fs::write(&tmp, json).is_ok() {
                let _ = fs::rename(&tmp, &self.path);
            }
        }
        self.dirty = false;
    }

    pub fn setting_i64(&self, key: &str, default: i64) -> i64 {
        self.data.settings.get(key).and_then(|v| v.as_f64()).map(|v| v as i64).unwrap_or(default)
    }

    pub fn setting_bool(&self, key: &str, default: bool) -> bool {
        self.data.settings.get(key).and_then(|v| v.as_bool()).unwrap_or(default)
    }

    pub fn ensure_task(&mut self, name: &str) {
        if !self.data.tasks.iter().any(|t| t.name == name) {
            let color = PALETTE[self.data.tasks.len() % PALETTE.len()].to_string();
            self.data.tasks.push(Task { name: name.to_string(), color, created: now_ms() });
        }
    }

    pub fn push_session(&mut self, task: &str, start: i64, end: i64, paused: i64) {
        // sessions shorter than 5 seconds are noise
        if end - start - paused < 5_000 {
            return;
        }
        self.ensure_task(task);
        self.data.next_id += 1;
        let id = self.data.next_id;
        self.data.sessions.push(Session { id, task: task.to_string(), start, end, paused });
    }

    pub fn start(&mut self, task: &str) {
        self.stop();
        let now = now_ms();
        self.ensure_task(task);
        self.data.active = Some(Active {
            task: task.to_string(),
            start: now,
            paused: 0,
            paused_at: None,
            idle_paused: false,
            breaks: 0,
            heartbeat: now,
        });
        self.dirty = true;
    }

    pub fn stop(&mut self) {
        if let Some(mut a) = self.data.active.take() {
            let now = now_ms();
            if let Some(p) = a.paused_at.take() {
                // when paused, the session really ended at the pause moment
                a.paused += now - p;
            }
            let (task, start, paused) = (a.task.clone(), a.start, a.paused);
            self.push_session(&task, start, now, paused);
            self.dirty = true;
        }
    }

    pub fn pause_at(&mut self, at: i64, idle: bool) {
        if let Some(a) = self.data.active.as_mut() {
            if a.paused_at.is_none() {
                a.paused_at = Some(at.max(a.start));
                a.idle_paused = idle;
                self.dirty = true;
            }
        }
    }

    pub fn resume(&mut self) {
        if let Some(a) = self.data.active.as_mut() {
            if let Some(p) = a.paused_at.take() {
                a.paused += now_ms() - p;
                a.idle_paused = false;
                self.dirty = true;
            }
        }
    }

    /// Total focused ms for the local day containing `now` (finished sessions + running one).
    pub fn today_total(&self, now: i64) -> i64 {
        let ds = day_start(now);
        let mut total: i64 = 0;
        for s in &self.data.sessions {
            if s.end <= ds {
                continue;
            }
            if s.start >= ds {
                total += s.duration();
            } else {
                // split across midnight proportionally
                let span = (s.end - s.start).max(1) as f64;
                total += (s.duration() as f64 * ((s.end - ds) as f64 / span)) as i64;
            }
        }
        if let Some(a) = &self.data.active {
            let e = a.elapsed(now);
            if a.start >= ds {
                total += e;
            } else {
                let span = (now - a.start).max(1) as f64;
                total += (e as f64 * ((now - ds) as f64 / span)) as i64;
            }
        }
        total
    }
}
