use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;

const MAX_BYTES: u64 = 256 * 1024;

/// 動作の記録。
///
/// 置き場所は常駐の exe と同じフォルダに限る。導入後は Program Files の下になり、
/// 通常権限では書き換えられない。利用者が書ける場所に管理者権限で書くと、
/// リンクを仕込まれて別のファイルを壊される。
// 経緯: add-pad-capture / テスト: log_is_written_beside_the_daemon
pub struct Log {
    path: PathBuf,
    stamp: fn() -> String,
}

impl Log {
    pub fn new(path: PathBuf, stamp: fn() -> String) -> Self {
        Log { path, stamp }
    }

    /// 書けなくても常駐は止めない。
    pub fn write(&self, message: &str) {
        let line = format!("{} {message}\n", (self.stamp)());
        let _ = self.open().and_then(|mut file| file.write_all(line.as_bytes()));
    }

    fn open(&self) -> std::io::Result<File> {
        if self.path.metadata().is_ok_and(|meta| meta.len() > MAX_BYTES) {
            return File::create(&self.path);
        }
        OpenOptions::new().create(true).append(true).open(&self.path)
    }
}
