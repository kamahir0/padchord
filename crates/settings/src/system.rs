use padbar_core::{Action, Button};
use serde::Serialize;

/// 画面に出す、今の様子。
#[derive(Serialize)]
pub struct Snapshot {
    daemon_running: bool,
    pad_connected: bool,
    buttons: Vec<Button>,
    /// 今の押し方で、常駐が呼び出す動作。
    actions: Vec<Action>,
}

#[cfg(windows)]
pub use windows::{Monitor, open_capture_settings, start_daemon};

#[cfg(windows)]
mod windows {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use std::time::Instant;

    use padbar_core::Config;
    use padbar_settings::PadView;
    use padbar_win::{XInput, daemon_is_running};
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows_sys::core::w;

    use super::Snapshot;

    /// パッドの読み取りは画面から頼まれたときだけ行う。裏で動くスレッドを持たないので、閉じれば何も残らない。
    pub struct Monitor {
        xinput: Option<XInput>,
        pads: PadView,
    }

    impl Monitor {
        pub fn new() -> Self {
            Monitor { xinput: XInput::load(), pads: PadView::default() }
        }

        pub fn snapshot(&mut self, config: &Config) -> Snapshot {
            if let Some(xinput) = &self.xinput {
                self.pads.update(config, Instant::now(), |slot| xinput.read(slot));
            }
            Snapshot {
                daemon_running: daemon_is_running(),
                pad_connected: self.pads.is_connected(),
                buttons: self.pads.buttons(),
                actions: self.pads.fired().to_vec(),
            }
        }
    }

    /// 登録済みのタスクを通して起動する。直接起動すると、管理者権限にならない。
    pub fn start_daemon() -> bool {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        Command::new("schtasks.exe")
            .args(["/Run", "/TN", "PadBar"])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .is_ok_and(|status| status.success())
    }

    pub fn open_capture_settings() -> bool {
        // SAFETY: 渡すのは固定の文字列と null だけ。
        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                w!("open"),
                w!("ms-settings:gaming-gamedvr"),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        // 32 より大きければ成功、という決まり。
        result as usize > 32
    }
}

/// Mac で画面だけを確かめるための代わり。
#[cfg(not(windows))]
mod stand_in {
    use padbar_core::Config;

    use super::Snapshot;

    pub struct Monitor;

    impl Monitor {
        pub fn new() -> Self {
            Monitor
        }

        pub fn snapshot(&mut self, _config: &Config) -> Snapshot {
            Snapshot { daemon_running: false, pad_connected: false, buttons: Vec::new(), actions: Vec::new() }
        }
    }

    pub fn start_daemon() -> bool {
        false
    }

    pub fn open_capture_settings() -> bool {
        false
    }
}

#[cfg(not(windows))]
pub use stand_in::{Monitor, open_capture_settings, start_daemon};
