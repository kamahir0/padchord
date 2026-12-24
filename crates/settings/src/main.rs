#![cfg_attr(windows, windows_subsystem = "windows")]

mod system;

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};

use padchord_core::{Chord, Config};
use padchord_settings::{Loaded, SaveError, Store};
use padchord_win::config_path;
use tauri::State;

use system::{Monitor, Progress, Snapshot};

#[tauri::command]
fn load(store: State<Store>) -> Loaded {
    store.load()
}

#[tauri::command]
fn save(store: State<Store>, config: Config) -> Result<(), SaveError> {
    store.save(&config)
}

#[tauri::command]
fn snapshot(monitor: State<Mutex<Monitor>>, recording: State<Recording>, config: Config) -> Snapshot {
    let progress = recording.progress().clone();
    monitor.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).snapshot(&config, progress)
}

/// キーの登録の間、画面とやりとりする印。
#[derive(Default)]
struct Recording {
    cancelled: AtomicBool,
    progress: Mutex<Progress>,
}

impl Recording {
    fn progress(&self) -> MutexGuard<'_, Progress> {
        self.progress.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// 登録をやめたときは None。
#[tauri::command(async)]
fn record_keys(recording: State<Recording>) -> Option<Chord> {
    recording.cancelled.store(false, Ordering::Relaxed);
    let keys = system::record_keys(
        || recording.cancelled.load(Ordering::Relaxed),
        |progress| *recording.progress() = progress,
    );
    *recording.progress() = Progress::default();
    keys
}

#[tauri::command]
fn cancel_recording(recording: State<Recording>) {
    recording.cancelled.store(true, Ordering::Relaxed);
}

/// 記号のキーの刻印。設定ファイルでの名前から引く。
#[tauri::command]
fn symbols() -> BTreeMap<String, char> {
    system::symbols().into_iter().collect()
}

#[tauri::command(async)]
fn start_daemon() -> bool {
    system::start_daemon()
}

#[tauri::command(async)]
fn open_capture_settings() -> bool {
    system::open_capture_settings()
}

fn main() {
    let path = config_path().unwrap_or_else(|| std::env::temp_dir().join("PadChord").join("config.toml"));
    tauri::Builder::default()
        .manage(Store::new(path))
        .manage(Mutex::new(Monitor::new()))
        .manage(Recording::default())
        .invoke_handler(tauri::generate_handler![
            load,
            save,
            snapshot,
            record_keys,
            cancel_recording,
            symbols,
            start_daemon,
            open_capture_settings
        ])
        .run(tauri::generate_context!())
        .expect("設定画面を開けない");
}
