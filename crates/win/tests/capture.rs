//! 本物のフックを Wine の上で動かし、登録中のキーがほかのプログラムに届かないことを確かめる。
#![cfg(windows)]

use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::{JoinHandle, sleep, spawn};
use std::time::Duration;

use padchord_core::{Chord, Key, KeyStep, key_steps};
use padchord_win::{capture_keys, symbol};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, MOD_ALT, MOD_WIN,
    RegisterHotKey, SendInput, UnregisterHotKey,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{MSG, PM_REMOVE, PeekMessageW, WM_HOTKEY};

static CANCELLED: AtomicBool = AtomicBool::new(false);

fn send(code: u8, up: bool) {
    let key = KEYBDINPUT {
        wVk: code.into(),
        wScan: 0,
        dwFlags: if up { KEYEVENTF_KEYUP } else { 0 },
        time: 0,
        dwExtraInfo: 0,
    };
    let input = INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: key } };
    assert_eq!(unsafe { SendInput(1, &input, size_of::<INPUT>() as i32) }, 1);
}

fn type_keys(keys: &str) {
    for step in key_steps(Chord::parse(keys).unwrap()) {
        match step {
            KeyStep::Down(key) => send(key.code(), false),
            KeyStep::Up(key) => send(key.code(), true),
            KeyStep::Wait(duration) => sleep(duration),
        }
    }
    sleep(Duration::from_millis(100));
}

fn start_capture() -> JoinHandle<Option<Chord>> {
    CANCELLED.store(false, Ordering::Relaxed);
    let capture = spawn(|| capture_keys(|| CANCELLED.load(Ordering::Relaxed), |_| ()));
    sleep(Duration::from_millis(300));
    capture
}

/// Win+Alt+R を待ち受ける、Game Bar の代わり。
struct GameBar;

impl GameBar {
    fn start() -> Self {
        assert_ne!(unsafe { RegisterHotKey(std::ptr::null_mut(), 1, MOD_WIN | MOD_ALT, 0x52) }, 0);
        GameBar
    }

    fn reactions(&self) -> usize {
        let mut count = 0;
        let mut message: MSG = unsafe { std::mem::zeroed() };
        while unsafe { PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_REMOVE) } != 0 {
            count += usize::from(message.message == WM_HOTKEY);
        }
        count
    }
}

impl Drop for GameBar {
    fn drop(&mut self) {
        unsafe { UnregisterHotKey(std::ptr::null_mut(), 1) };
    }
}

#[test]
fn keys_are_captured_without_reaching_other_programs() {
    let game_bar = GameBar::start();
    let capture = start_capture();
    type_keys("win+alt+r");
    assert_eq!(capture.join().unwrap(), Chord::parse("win+alt+r"));
    assert_eq!(game_bar.reactions(), 0);
    let held: Vec<i32> = (1..=0xFE).filter(|&key| unsafe { GetAsyncKeyState(key) } < 0).collect();
    assert_eq!(held, []);
}

#[test]
fn keys_pressed_one_at_a_time_reach_no_other_program() {
    let game_bar = GameBar::start();
    let capture = start_capture();
    for key in [Key::WIN, Key::ALT, Chord::parse("r").unwrap().key] {
        let code = key.code();
        send(code, false);
        send(code, true);
        sleep(Duration::from_millis(100));
    }
    assert_eq!(capture.join().unwrap(), Chord::parse("win+alt+r"));
    assert_eq!(game_bar.reactions(), 0);
}

#[test]
fn keyboard_works_again_after_capturing() {
    let game_bar = GameBar::start();
    let capture = start_capture();
    type_keys("escape");
    assert_eq!(capture.join().unwrap(), None);
    type_keys("win+alt+r");
    assert_eq!(game_bar.reactions(), 1);

    // 押しかけのまま別のウィンドウに移った場合。
    let capture = start_capture();
    send(0x5B, false);
    CANCELLED.store(true, Ordering::Relaxed);
    assert_eq!(capture.join().unwrap(), None);
    send(0x5B, true);
    type_keys("win+alt+r");
    assert_eq!(game_bar.reactions(), 1);
}

#[test]
fn symbols_are_read_from_the_keyboard_layout() {
    let comma = Chord::parse("oem_comma").unwrap().key;
    assert_eq!(symbol(comma), Some(','));
    assert!(Key::symbols().filter_map(symbol).count() > 5);
}
