use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
use windows_sys::Win32::Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

/// 自分が管理者権限で動いているか。
pub fn is_elevated() -> bool {
    let mut token: HANDLE = std::ptr::null_mut();
    let mut elevation = TOKEN_ELEVATION::default();
    let mut size = size_of::<TOKEN_ELEVATION>() as u32;
    // SAFETY: 書き込み先はこの場の変数で、大きさも正しい。得たハンドルはすぐ閉じる。
    unsafe {
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return false;
        }
        let read = GetTokenInformation(token, TokenElevation, (&raw mut elevation).cast(), size, &mut size);
        CloseHandle(token);
        read != 0 && elevation.TokenIsElevated != 0
    }
}
