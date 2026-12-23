use windows_sys::Win32::Foundation::{
    CloseHandle, ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, GetLastError, HANDLE,
};
use windows_sys::Win32::System::Threading::{CreateMutexW, OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE};
use windows_sys::core::{PCWSTR, w};

const NAME: PCWSTR = w!("Local\\PadChordDaemon");

/// 常駐が1つだけ動くための印。持っている間は、ほかの常駐が起動できない。
pub struct DaemonLock(HANDLE);

impl DaemonLock {
    /// すでに動いていれば None。
    pub fn acquire() -> Option<Self> {
        // SAFETY: 引数は固定の文字列と null だけ。
        let (handle, error) = unsafe { (CreateMutexW(std::ptr::null(), 0, NAME), GetLastError()) };
        if handle.is_null() {
            return None;
        }
        let lock = DaemonLock(handle);
        (error != ERROR_ALREADY_EXISTS).then_some(lock)
    }
}

impl Drop for DaemonLock {
    fn drop(&mut self) {
        // SAFETY: `acquire` で得たハンドルを1度だけ閉じる。
        unsafe { CloseHandle(self.0) };
    }
}

pub fn daemon_is_running() -> bool {
    // SAFETY: 引数は固定の文字列だけ。得たハンドルはすぐ閉じる。
    unsafe {
        let handle = OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, 0, NAME);
        if handle.is_null() {
            // 管理者権限の常駐が作った印は、通常権限の設定画面からは開けないことがある。
            // 「拒まれた」なら存在はしている。
            // 経緯: add-pad-capture / 手動: M3
            return GetLastError() == ERROR_ACCESS_DENIED;
        }
        CloseHandle(handle);
        true
    }
}
