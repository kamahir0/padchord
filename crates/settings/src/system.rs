use padchord_core::Button;
use serde::Serialize;

/// 画面に出す、今の様子。
#[derive(Serialize)]
pub struct Snapshot {
    daemon_running: bool,
    pad_connected: bool,
    buttons: Vec<Button>,
    /// 「押しながら」とそろっていて、常駐がキーを送るボタン。
    fired: Vec<Button>,
    #[serde(flatten)]
    progress: Progress,
}

/// キーの登録の途中の様子。登録していないときは空。
#[derive(Clone, Default, Serialize)]
pub struct Progress {
    /// これまでに押された修飾キー。
    pub modifiers: Vec<&'static str>,
    /// 最後に押されたのが、送れないキーだった。
    pub unsupported_key: bool,
}

#[cfg(windows)]
pub use windows::{Monitor, open_capture_settings, record_keys, start_daemon, symbols};

#[cfg(windows)]
mod windows {
    use std::cell::Cell;
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use std::time::{Duration, Instant};

    use padchord_core::{Chord, ChordRecorder, Config, Key};
    use padchord_settings::PadView;
    use padchord_win::{XInput, capture_keys, daemon_is_running, is_foreground, symbol};
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows_sys::core::w;

    use super::{Progress, Snapshot};

    /// パッドの読み取りは画面から頼まれたときだけ行う。裏で動くスレッドを持たないので、閉じれば何も残らない。
    pub struct Monitor {
        xinput: Option<XInput>,
        pads: PadView,
    }

    impl Monitor {
        pub fn new() -> Self {
            Monitor { xinput: XInput::load(), pads: PadView::default() }
        }

        pub fn snapshot(&mut self, config: &Config, progress: Progress) -> Snapshot {
            if let Some(xinput) = &self.xinput {
                self.pads.update(config, Instant::now(), |slot| xinput.read(slot));
            }
            Snapshot {
                daemon_running: daemon_is_running(),
                pad_connected: self.pads.is_connected(),
                buttons: self.pads.buttons(),
                fired: self.pads.fired().to_vec(),
                progress,
            }
        }
    }

    /// 次に押されるキーを受け取る。別のウィンドウに移るか、手が止まったまま時間がたてばやめる。
    ///
    /// 受け取る間はキーボード全体が効かないので、離席や切り替えでそのままにしない。
    // 経緯: bind-any-key / 手動: M7
    pub fn record_keys(
        cancelled: impl Fn() -> bool + Send,
        watch: impl Fn(Progress) + Send,
    ) -> Option<Chord> {
        const TIME_LIMIT: Duration = Duration::from_secs(15);
        let capture = move || {
            let last_press = Cell::new((0, Instant::now()));
            let stop = || cancelled() || !is_foreground() || last_press.get().1.elapsed() > TIME_LIMIT;
            let watch = |recorder: &ChordRecorder| {
                if recorder.presses() != last_press.get().0 {
                    last_press.set((recorder.presses(), Instant::now()));
                }
                watch(Progress { modifiers: recorder.modifiers(), unsupported_key: recorder.rejected() });
            };
            capture_keys(stop, watch)
        };
        // フックは入れたスレッドで受け取るので、画面の動きに左右されない専用のスレッドを使う。
        std::thread::scope(|scope| scope.spawn(capture).join()).ok().flatten()
    }

    pub fn symbols() -> Vec<(String, char)> {
        Key::symbols().filter_map(|key| Some((key.name(), symbol(key)?))).collect()
    }

    /// 登録済みのタスクを通して起動する。直接起動すると、管理者権限にならない。
    pub fn start_daemon() -> bool {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        Command::new("schtasks.exe")
            .args(["/Run", "/TN", "PadChord"])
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
    use padchord_core::{Chord, Config};

    use super::{Progress, Snapshot};

    pub struct Monitor;

    impl Monitor {
        pub fn new() -> Self {
            Monitor
        }

        pub fn snapshot(&mut self, _config: &Config, progress: Progress) -> Snapshot {
            Snapshot {
                daemon_running: false,
                pad_connected: false,
                buttons: Vec::new(),
                fired: Vec::new(),
                progress,
            }
        }
    }

    pub fn record_keys(
        _cancelled: impl Fn() -> bool + Send,
        _watch: impl Fn(Progress) + Send,
    ) -> Option<Chord> {
        None
    }

    pub fn symbols() -> Vec<(String, char)> {
        Vec::new()
    }

    pub fn start_daemon() -> bool {
        false
    }

    pub fn open_capture_settings() -> bool {
        false
    }
}

#[cfg(not(windows))]
pub use stand_in::{Monitor, open_capture_settings, record_keys, start_daemon, symbols};
