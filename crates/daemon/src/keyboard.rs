use std::thread::sleep;

use padchord_core::{Key, KeyStep};
use padchord_win::SENT_BY_DAEMON;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, MAPVK_VK_TO_VSC,
    MapVirtualKeyW, SendInput,
};

/// 手順どおりにキーを送る。途中で失敗しても、離す手順は最後まで行う。
pub fn play(steps: &[KeyStep]) -> bool {
    let mut sent = true;
    for step in steps {
        match *step {
            KeyStep::Down(key) => sent &= send(key, 0),
            KeyStep::Up(key) => sent &= send(key, KEYEVENTF_KEYUP),
            KeyStep::Wait(duration) => sleep(duration),
        }
    }
    sent
}

fn send(key: Key, direction: u32) -> bool {
    let code = u16::from(key.code());
    let extended = if key.is_extended() { KEYEVENTF_EXTENDEDKEY } else { 0 };
    // SAFETY: 渡すのは、この場で作った1件の INPUT だけ。
    unsafe {
        let input = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: code,
                    // キーの番号ではなく位置を見るゲームやツールのために、両方を埋める。
                    wScan: MapVirtualKeyW(code.into(), MAPVK_VK_TO_VSC) as u16,
                    dwFlags: extended | direction,
                    time: 0,
                    dwExtraInfo: SENT_BY_DAEMON,
                },
            },
        };
        SendInput(1, &input, size_of::<INPUT>() as i32) == 1
    }
}
