//! 常駐と設定画面が共に使う Windows の入出力。

#[cfg(windows)]
mod capture;
#[cfg(windows)]
mod elevation;
#[cfg(windows)]
mod instance;
#[cfg(windows)]
mod xinput;

#[cfg(windows)]
pub use capture::{SENT_BY_DAEMON, capture_keys, is_foreground, symbol};
#[cfg(windows)]
pub use elevation::is_elevated;
#[cfg(windows)]
pub use instance::{DaemonLock, daemon_is_running};
#[cfg(windows)]
pub use xinput::XInput;

use std::path::PathBuf;

/// 設定ファイルの場所。常駐は同じ利用者のまま管理者権限で動くので、設定画面と同じ場所を指す。
pub fn config_path() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("APPDATA")?).join("PadChord").join("config.toml"))
}
