use std::ffi::c_void;

use padchord_core::RawPad;
use windows_sys::Win32::Foundation::HMODULE;
use windows_sys::Win32::System::LibraryLoader::{
    GetProcAddress, LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW,
};
use windows_sys::core::w;

/// `XINPUT_STATE`。
#[repr(C)]
#[derive(Default)]
struct State {
    packet: u32,
    buttons: u16,
    left_trigger: u8,
    right_trigger: u8,
    sticks: [i16; 4],
}

type GetState = unsafe extern "system" fn(slot: u32, state: *mut State) -> u32;

/// パッドの状態を読む。前面にあるウィンドウに関係なく読める。
pub struct XInput {
    get_state: GetState,
}

impl XInput {
    pub fn load() -> Option<Self> {
        // SAFETY: System32 だけから探すので、別の場所に置かれた同名の DLL は読み込まない。
        let module = unsafe {
            LoadLibraryExW(w!("xinput1_4.dll"), std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32)
        };
        if module.is_null() {
            return None;
        }
        // HOME は公開された XInputGetState では読めない。名前のない 100 番だけが返す。
        // 将来なくなっても HOME 以外は使えるように、なければ公開されたほうを使う。
        // 経緯: add-pad-capture / テスト: guide_button_is_read_through_ordinal_100
        let get_state =
            find(module, 100 as *const u8).or_else(|| find(module, c"XInputGetState".as_ptr().cast()))?;
        Some(XInput { get_state })
    }

    /// つながっていなければ None。
    pub fn read(&self, slot: u32) -> Option<RawPad> {
        let mut state = State::default();
        // SAFETY: `State` は XINPUT_STATE と同じ並び。
        let result = unsafe { (self.get_state)(slot, &mut state) };
        (result == 0).then_some(RawPad {
            buttons: state.buttons,
            left_trigger: state.left_trigger,
            right_trigger: state.right_trigger,
        })
    }
}

fn find(module: HMODULE, name: *const u8) -> Option<GetState> {
    // SAFETY: `name` は関数名か番号。どちらも同じ引数と戻り値を持つ。
    unsafe {
        GetProcAddress(module, name)
            .map(|function| std::mem::transmute::<*const c_void, GetState>(function as *const c_void))
    }
}
