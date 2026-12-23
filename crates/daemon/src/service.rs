use std::thread::sleep;
use std::time::{Duration, Instant};

use padbar_core::{PadSet, key_steps};
use padbar_daemon::{Log, Reload, Settings};
use padbar_win::{DaemonLock, XInput, config_path, is_elevated};
use windows_sys::Win32::System::SystemInformation::GetLocalTime;

use crate::keyboard;

const POLL: Duration = Duration::from_millis(16);
/// パッドがつながっていない間は、ゆっくり待つ。
const IDLE_POLL: Duration = Duration::from_millis(250);
const RELOAD: Duration = Duration::from_secs(1);

pub fn run() {
    // 通常権限のまま居座ると、「動いています」と見えるのに管理者権限のゲームには効かず、
    // 後から起動した管理者権限の常駐まで締め出してしまう。
    // 経緯: add-pad-capture / テスト: unelevated_daemon_exits
    if !is_elevated() {
        return;
    }
    let Some(_lock) = DaemonLock::acquire() else { return };
    let Ok(exe) = std::env::current_exe() else { return };
    let log = Log::new(exe.with_file_name("padbar.log"), local_time);
    log.write(&format!("起動 {}", env!("CARGO_PKG_VERSION")));

    let (Some(xinput), Some(path)) = (XInput::load(), config_path()) else {
        log.write("XInput か設定の場所が見つからないため終了");
        return;
    };

    let mut settings = Settings::new(path);
    let mut pads = PadSet::default();
    let mut connected = false;
    let mut next_reload = Instant::now();
    loop {
        let now = Instant::now();
        if now >= next_reload {
            next_reload = now + RELOAD;
            match settings.reload() {
                Reload::Unchanged => {}
                Reload::Applied => log.write("設定を反映"),
                Reload::Rejected(reason) => log.write(&format!("設定を使えない: {reason}")),
            }
        }

        for action in pads.poll(settings.current(), now, |slot| xinput.read(slot)) {
            let sent = keyboard::play(&key_steps(action, settings.current().binding(action).shortcut));
            log.write(&format!("{action:?} {}", if sent { "送信" } else { "送信失敗" }));
        }

        if connected != pads.is_connected() {
            connected = !connected;
            log.write(if connected { "パッド接続" } else { "パッド切断" });
        }
        sleep(if connected { POLL } else { IDLE_POLL });
    }
}

fn local_time() -> String {
    let mut time = Default::default();
    // SAFETY: 書き込み先は、この場で用意した SYSTEMTIME。
    unsafe { GetLocalTime(&mut time) };
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
        time.wYear, time.wMonth, time.wDay, time.wHour, time.wMinute, time.wSecond
    )
}
