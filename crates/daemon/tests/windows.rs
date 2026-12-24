//! 本物の常駐を動かし、偽のパッドを操作して、別のプログラムにショートカットが届くまでを確かめる。
//! `scripts/test-windows.sh` が、偽の XInput を用意して Wine の上で動かす。
#![cfg(windows)]

use std::path::PathBuf;
use std::process::{Child, Command, ExitStatus};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::thread::{sleep, spawn};
use std::time::{Duration, Instant};

use padchord_core::{Binding, Button, Chord, Config, Hold};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, MOD_ALT, MOD_CONTROL, MOD_SHIFT, MOD_WIN, RegisterHotKey, UnregisterHotKey,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{MSG, PM_REMOVE, PeekMessageW, WM_HOTKEY};

const LB: u16 = 0x0100;
const RB: u16 = 0x0200;
const BACK: u16 = 0x0020;
const GUIDE: u16 = 0x0400;
const X: u16 = 0x4000;

const SCREENSHOT: usize = 1;
const RECORD: usize = 2;
const REPLAY: usize = 3;
const CTRL_SHIFT_F12: usize = 4;
const HOTKEYS: [(usize, u32, u32); 4] = [
    (SCREENSHOT, MOD_WIN | MOD_ALT, 0x2C),
    (RECORD, MOD_WIN | MOD_ALT, 0x52),
    (REPLAY, MOD_WIN | MOD_ALT, 0x47),
    (CTRL_SHIFT_F12, MOD_CONTROL | MOD_SHIFT, 0x7B),
];

/// ホットキーも常駐も画面全体で1つなので、テストは1つずつ動かす。
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Game Bar の代わりにショートカットを待ち受け、常駐を動かす。
struct Desk {
    folder: PathBuf,
    daemon: Option<Child>,
    _turn: MutexGuard<'static, ()>,
}

impl Desk {
    fn new(name: &str) -> Self {
        let turn = ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let folder = std::env::temp_dir().join(format!("padchord-{name}"));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(folder.join("PadChord")).unwrap();
        std::fs::copy(env!("CARGO_BIN_EXE_padchord-daemon"), folder.join("padchord-daemon.exe")).unwrap();
        for (id, modifiers, key) in HOTKEYS {
            assert_ne!(unsafe { RegisterHotKey(std::ptr::null_mut(), id as i32, modifiers, key) }, 0);
        }
        Desk { folder, daemon: None, _turn: turn }
    }

    fn spawn(&self) -> Child {
        Command::new(self.folder.join("padchord-daemon.exe"))
            .env("APPDATA", &self.folder)
            .env("PADCHORD_FAKE_PAD", self.folder.join("pad.txt"))
            .spawn()
            .unwrap()
    }

    /// 常駐を起動し、パッドを認識するまで待つ。
    fn start(&mut self) {
        self.pad(0, 0);
        self.daemon = Some(self.spawn());
        self.wait_for_log("パッド接続");
    }

    fn pad(&self, buttons: u16, right_trigger: u8) {
        // 書きかけを読まれないように、別名で書いてから置き換える。
        let next = self.folder.join("pad.next");
        std::fs::write(&next, format!("{buttons:x} 0 {right_trigger}")).unwrap();
        while std::fs::rename(&next, self.folder.join("pad.txt")).is_err() {
            sleep(Duration::from_millis(1));
        }
        sleep(Duration::from_millis(80));
    }

    fn save(&self, text: &str) {
        std::fs::write(self.folder.join("PadChord/config.toml"), text).unwrap();
    }

    fn log(&self) -> String {
        std::fs::read_to_string(self.folder.join("padchord.log")).unwrap_or_default()
    }

    fn wait_for_log(&self, text: &str) {
        let deadline = Instant::now() + Duration::from_secs(15);
        while !self.log().contains(text) {
            assert!(Instant::now() < deadline, "記録に「{text}」が出ない:\n{}", self.log());
            sleep(Duration::from_millis(20));
        }
    }

    /// 届いたショートカットを、届いた順に受け取る。
    fn received(&self) -> Vec<usize> {
        let mut ids = Vec::new();
        let deadline = Instant::now() + Duration::from_millis(250);
        while Instant::now() < deadline {
            let mut message: MSG = unsafe { std::mem::zeroed() };
            while unsafe { PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_REMOVE) } != 0 {
                if message.message == WM_HOTKEY {
                    ids.push(message.wParam);
                }
            }
            sleep(Duration::from_millis(5));
        }
        ids
    }
}

impl Drop for Desk {
    fn drop(&mut self) {
        if let Some(daemon) = &mut self.daemon {
            let _ = daemon.kill();
            let _ = daemon.wait();
        }
        for (id, ..) in HOTKEYS {
            unsafe { UnregisterHotKey(std::ptr::null_mut(), id as i32) };
        }
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

fn wait_for_exit(mut daemon: Child) -> ExitStatus {
    let deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < deadline {
        if let Some(status) = daemon.try_wait().unwrap() {
            return status;
        }
        sleep(Duration::from_millis(20));
    }
    let _ = daemon.kill();
    panic!("常駐が終わらない");
}

#[test]
fn pad_input_reaches_other_programs_as_hotkeys() {
    let mut desk = Desk::new("hotkeys");
    desk.start();
    desk.pad(BACK, 0);
    desk.pad(BACK | LB, 0);
    desk.pad(BACK, 0);
    desk.pad(BACK | RB, 0);
    desk.pad(BACK, 0);
    desk.pad(BACK, 255);
    assert_eq!(desk.received(), [SCREENSHOT, RECORD, REPLAY]);
}

#[test]
fn no_key_stays_down_after_sending() {
    let mut desk = Desk::new("release");
    desk.start();
    desk.pad(BACK, 0);
    desk.pad(BACK | LB, 0);
    assert_eq!(desk.received(), [SCREENSHOT]);
    let held: Vec<i32> = (1..=0xFE).filter(|&key| unsafe { GetAsyncKeyState(key) } < 0).collect();
    assert_eq!(held, []);
}

#[test]
fn changed_settings_apply_without_restart() {
    let mut desk = Desk::new("reload");
    desk.start();
    let mut config = Config::default();
    config.bindings.retain(|binding| binding.button != Button::Rb);
    config.bindings.push(Binding { button: Button::X, keys: Chord::parse("ctrl+shift+f12").unwrap() });
    desk.save(&config.to_toml());
    sleep(Duration::from_millis(1500));
    desk.pad(BACK, 0);
    desk.pad(BACK | RB, 0);
    desk.pad(BACK, 0);
    desk.pad(BACK | X, 0);
    assert_eq!(desk.received(), [CTRL_SHIFT_F12], "{}", desk.log());
}

#[test]
fn pad_input_is_not_registered_while_capturing() {
    static CANCELLED: AtomicBool = AtomicBool::new(false);
    let mut desk = Desk::new("capturing");
    desk.start();
    let capture = spawn(|| padchord_win::capture_keys(|| CANCELLED.load(Ordering::Relaxed), |_| ()));
    sleep(Duration::from_millis(300));
    desk.pad(BACK, 0);
    desk.pad(BACK | LB, 0);
    assert_eq!(desk.received(), [SCREENSHOT], "{}", desk.log());
    CANCELLED.store(true, Ordering::Relaxed);
    assert_eq!(capture.join().unwrap(), None);
}

#[test]
fn guide_button_is_read_through_ordinal_100() {
    let mut desk = Desk::new("guide");
    desk.save(&Config { hold: Hold::Guide, ..Config::default() }.to_toml());
    desk.start();
    desk.pad(GUIDE, 0);
    desk.pad(GUIDE | LB, 0);
    assert_eq!(desk.received(), [SCREENSHOT]);
}

#[test]
fn second_daemon_exits() {
    let mut desk = Desk::new("second");
    desk.start();
    assert!(wait_for_exit(desk.spawn()).success());
    assert!(padchord_win::daemon_is_running());
    assert_eq!(desk.log().matches("起動").count(), 1);
}

#[test]
fn unelevated_daemon_exits() {
    let desk = Desk::new("unelevated");
    assert!(!padchord_win::is_elevated(), "通常権限で動かすこと");
    assert!(wait_for_exit(desk.spawn()).success());
    assert_eq!(desk.log(), "");
}

#[test]
fn log_never_contains_settings_content() {
    let mut desk = Desk::new("secret");
    desk.save("password = \"hunter2\"\n");
    desk.start();
    desk.wait_for_log("設定を使えない");
    let log = desk.log();
    assert!(!log.contains("hunter2") && !log.contains("password"), "{log}");
}

#[test]
fn log_is_written_beside_the_daemon() {
    let mut desk = Desk::new("beside");
    desk.start();
    assert!(desk.log().contains("起動"));
    let written: Vec<_> = std::fs::read_dir(desk.folder.join("PadChord")).unwrap().collect();
    assert!(written.is_empty(), "設定のフォルダに書いている: {written:?}");
}
