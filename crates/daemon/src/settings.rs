use std::fs::File;
use std::io::{ErrorKind, Read};
use std::path::PathBuf;
use std::time::SystemTime;

use padchord_core::{Config, ConfigError, MAX_CONFIG_BYTES};

/// 設定ファイルを見張り、使える最新の設定を持つ。
pub struct Settings {
    path: PathBuf,
    current: Config,
    seen: Option<Version>,
}

/// ファイルが変わったかを見分ける手がかり。
#[derive(Clone, Copy, PartialEq, Eq)]
enum Version {
    Missing,
    Present { modified: SystemTime, len: u64 },
}

#[derive(Debug, PartialEq, Eq)]
pub enum Reload {
    Unchanged,
    Applied,
    /// 使えない内容だった。直前の設定のまま動き続ける。
    Rejected(ConfigError),
}

impl Settings {
    pub fn new(path: PathBuf) -> Self {
        Settings { path, current: Config::default(), seen: None }
    }

    pub fn current(&self) -> &Config {
        &self.current
    }

    pub fn reload(&mut self) -> Reload {
        let Ok(version) = self.version() else { return Reload::Unchanged };
        if self.seen == Some(version) {
            return Reload::Unchanged;
        }
        let loaded = match version {
            Version::Missing => Ok(Config::default()),
            Version::Present { len, .. } if len > MAX_CONFIG_BYTES => Err(ConfigError::TooLarge),
            Version::Present { .. } => match self.read() {
                Ok(bytes) => {
                    std::str::from_utf8(&bytes).map_err(|_| ConfigError::Malformed).and_then(Config::parse)
                }
                // 書き込み中などで一時的に読めない。`seen` を進めず、次の機会に読み直す。
                Err(_) => return Reload::Unchanged,
            },
        };
        self.seen = Some(version);
        match loaded {
            Ok(config) => {
                self.current = config;
                Reload::Applied
            }
            Err(error) => Reload::Rejected(error),
        }
    }

    fn version(&self) -> std::io::Result<Version> {
        match self.path.metadata() {
            Ok(meta) => Ok(Version::Present { modified: meta.modified()?, len: meta.len() }),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(Version::Missing),
            Err(error) => Err(error),
        }
    }

    fn read(&self) -> std::io::Result<Vec<u8>> {
        let mut bytes = Vec::new();
        File::open(&self.path)?.take(MAX_CONFIG_BYTES + 1).read_to_end(&mut bytes)?;
        Ok(bytes)
    }
}
