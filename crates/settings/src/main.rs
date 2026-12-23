#![cfg_attr(windows, windows_subsystem = "windows")]

mod system;

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use padbar_core::{Config, Recorded};
use padbar_settings::{Loaded, SaveError, Store};
use padbar_win::config_path;
use tauri::State;

use system::{Monitor, Snapshot};

#[tauri::command]
fn load(store: State<Store>) -> Loaded {
    store.load()
}

#[tauri::command]
fn save(store: State<Store>, config: Config) -> Result<(), SaveError> {
    store.save(&config)
}

#[tauri::command]
fn snapshot(monitor: State<Mutex<Monitor>>, config: Config) -> Snapshot {
    monitor.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).snapshot(&config)
}

/// キーの登録をやめるよう、画面から頼まれた。
#[derive(Default)]
struct CancelRecording(AtomicBool);

#[tauri::command(async)]
fn record_keys(cancel: State<CancelRecording>) -> Recorded {
    cancel.0.store(false, Ordering::Relaxed);
    system::record_keys(|| cancel.0.load(Ordering::Relaxed))
}

#[tauri::command]
fn cancel_recording(cancel: State<CancelRecording>) {
    cancel.0.store(true, Ordering::Relaxed);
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
    let path = config_path().unwrap_or_else(|| std::env::temp_dir().join("PadBar").join("config.toml"));
    tauri::Builder::default()
        .manage(Store::new(path))
        .manage(Mutex::new(Monitor::new()))
        .manage(CancelRecording::default())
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
