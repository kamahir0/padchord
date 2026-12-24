use std::cell::RefCell;
use std::time::{Duration, Instant};

use padchord_core::{Chord, ChordRecorder, Key, Recorded};
use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Threading::GetCurrentProcessId;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, MAPVK_VK_TO_CHAR, MapVirtualKeyW};
use windows_sys::Win32::UI::Input::{RAWINPUTDEVICE, RIDEV_REMOVE, RegisterRawInputDevices};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetForegroundWindow, GetWindowThreadProcessId, HC_ACTION, HHOOK, KBDLLHOOKSTRUCT, MSG,
    MsgWaitForMultipleObjects, PM_REMOVE, PeekMessageW, QS_ALLINPUT, SetWindowsHookExW, UnhookWindowsHookEx,
    WH_KEYBOARD_LL, WM_KEYDOWN, WM_SYSKEYDOWN,
};

/// 押したキーが離されるのを待つ長さ。離したことを取りこぼしても、キーボードを返せるようにする。
const RELEASE_WAIT: Duration = Duration::from_secs(2);

thread_local! {
    static RECORDER: RefCell<Option<ChordRecorder>> = const { RefCell::new(None) };
}

/// 常駐が送ったキーに付ける印。登録中にパッドを操作しても、そのキーを登録しないために見分ける。
// 経緯: bind-any-key / テスト: pad_input_is_not_registered_while_capturing
pub const SENT_BY_DAEMON: usize = 0x5061_6443;

/// 次に押されるキーの組み合わせを1つ受け取る。`cancelled` が true を返したらやめる。
/// 待っている間は、途中の様子を `watch` に渡し続ける。
///
/// 受け取るキーは、ほかのプログラムには渡さない。普通に画面で受け取ろうとすると、
/// Win+Alt+R を押した瞬間に Game Bar が録画を始めてしまい、画面には届かない。
///
/// 終わるまでキーボード全体が効かなくなる。別のウィンドウに移ったら、呼ぶ側が必ずやめさせること。
// 経緯: bind-any-key / テスト: keys_are_captured_without_reaching_other_programs
pub fn capture_keys(cancelled: impl Fn() -> bool, watch: impl Fn(&ChordRecorder)) -> Option<Chord> {
    give_up_raw_keyboard_input();
    // フックを入れてから、押されているキーを調べる。逆だと、間に押されたキーを見落とし、
    // 押したことは伝わったのに離したことを隠して、押されたままにしてしまう。
    // 経緯: bind-any-key / テスト: keys_held_before_recording_are_ignored
    let _hook = Hook::install()?;
    // SAFETY: 引数は番号だけ。最上位のビットが「今押されている」を表す。
    let held = (1..=0xFE).filter(|&code| unsafe { GetAsyncKeyState(code.into()) } < 0).collect();
    RECORDER.set(Some(ChordRecorder::new(held)));

    let mut recorded_at = None;
    loop {
        wait_for_input();
        let recorder = RECORDER.with_borrow(Clone::clone)?;
        watch(&recorder);
        let stop = cancelled();
        match recorder.recorded() {
            None if stop => return None,
            None => {}
            Some(recorded) => {
                let since = *recorded_at.get_or_insert_with(Instant::now);
                if recorder.finished().is_some() || stop || since.elapsed() > RELEASE_WAIT {
                    return match recorded {
                        Recorded::Chord(chord) => Some(chord),
                        Recorded::Cancelled => None,
                    };
                }
            }
        }
    }
}

/// このプログラムが、キーボードの生の入力を受け取る登録をしていたら、やめる。
///
/// 登録が残っていると、このプログラムのウィンドウが手前にある間、Windows はフックを呼ばない。
/// 設定画面の土台の Tauri が、起動したときに登録している。設定画面はその入力を使わないので、登録し直さない。
// 経緯: fix-unheard-keys / テスト: raw_keyboard_input_is_given_up_while_capturing
fn give_up_raw_keyboard_input() {
    const DESKTOP: u16 = 1;
    const KEYBOARD: u16 = 6;
    let keyboard = RAWINPUTDEVICE {
        usUsagePage: DESKTOP,
        usUsage: KEYBOARD,
        dwFlags: RIDEV_REMOVE,
        hwndTarget: std::ptr::null_mut(),
    };
    // SAFETY: `keyboard` はこの場の変数で、渡す個数と大きさも合っている。
    // 登録がなければ失敗するだけなので、結果は見ない。
    unsafe { RegisterRawInputDevices(&keyboard, 1, size_of::<RAWINPUTDEVICE>() as u32) };
}

/// このプログラムのウィンドウが一番手前にあるか。
pub fn is_foreground() -> bool {
    let mut owner = 0;
    // SAFETY: `owner` はこの場の変数。手前のウィンドウがなければ null になり、`owner` は 0 のまま。
    unsafe {
        GetWindowThreadProcessId(GetForegroundWindow(), &mut owner);
        owner == GetCurrentProcessId()
    }
}

/// 今のキーボード配列で、そのキーに刻まれている文字。
pub fn symbol(key: Key) -> Option<char> {
    // 最上位のビットは、続けて打つ文字と合成されるキーの印。
    const COMBINING: u32 = 0x8000_0000;
    // SAFETY: 引数は番号だけ。
    let code = unsafe { MapVirtualKeyW(key.code().into(), MAPVK_VK_TO_CHAR) };
    char::from_u32(code & !COMBINING).filter(|&symbol| symbol != '\0')
}

/// フックは、入れたスレッドがメッセージを待っている間に呼ばれる。
fn wait_for_input() {
    const CHECK_EVERY: u32 = 50;
    // SAFETY: `message` はこの場の変数。待つ対象のハンドルは渡さない。
    unsafe {
        MsgWaitForMultipleObjects(0, std::ptr::null(), 0, CHECK_EVERY, QS_ALLINPUT);
        let mut message: MSG = std::mem::zeroed();
        while PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {}
    }
}

/// 入れている間だけ、キーボードの入力を先に受け取る。
///
/// 外し忘れるとキーボードが効かなくなるので、どの道筋で終わっても外れるように Drop で外す。
// 経緯: bind-any-key / テスト: keyboard_works_again_after_capturing
struct Hook(HHOOK);

impl Hook {
    fn install() -> Option<Self> {
        // SAFETY: `on_key` はこのプログラムが動いている間ずっとある。
        let hook =
            unsafe { SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), GetModuleHandleW(std::ptr::null()), 0) };
        (!hook.is_null()).then_some(Hook(hook))
    }
}

impl Drop for Hook {
    fn drop(&mut self) {
        // SAFETY: `install` で得たものを1度だけ外す。
        unsafe { UnhookWindowsHookEx(self.0) };
        RECORDER.set(None);
    }
}

/// Windows の都合で離したことになった Shift に付く番号。左、右。押し直したほうには、ふつうの番号が付く。
const LIFTED_SHIFT: [u32; 2] = [0x22A, 0x236];

unsafe extern "system" fn on_key(code: i32, message: WPARAM, data: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: HC_ACTION のとき、`data` は KBDLLHOOKSTRUCT を指すと決まっている。
        let key = unsafe { &*(data as *const KBDLLHOOKSTRUCT) };
        let down = matches!(message as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
        let ours = key.dwExtraInfo == SENT_BY_DAEMON;
        let hide = !ours
            && RECORDER.with_borrow_mut(|recorder| {
                recorder.as_mut().is_some_and(|recorder| {
                    if !down && LIFTED_SHIFT.contains(&key.scanCode) {
                        recorder.shift_lifted_by_windows(key.vkCode as u8)
                    } else {
                        recorder.key(key.vkCode as u8, down)
                    }
                })
            });
        if hide {
            return 1;
        }
    }
    // SAFETY: 受け取った引数をそのまま次へ渡す。
    unsafe { CallNextHookEx(std::ptr::null_mut(), code, message, data) }
}
