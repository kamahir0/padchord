use std::io::ErrorKind;
use std::path::PathBuf;

use padbar_core::{Action, Config, ConfigError};
use serde::Serialize;

/// 設定ファイルの読み書き。
pub struct Store {
    path: PathBuf,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Loaded {
    pub config: Config,
    /// ファイルはあるのに使えなかった。`config` は初期設定になっている。
    pub broken: bool,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind", content = "actions")]
pub enum SaveError {
    DuplicateButton(Action, Action),
    DuplicateShortcut(Action, Action),
    Invalid,
    Unwritable,
}

impl From<ConfigError> for SaveError {
    fn from(error: ConfigError) -> Self {
        match error {
            ConfigError::DuplicateButton(a, b) => SaveError::DuplicateButton(a, b),
            ConfigError::DuplicateShortcut(a, b) => SaveError::DuplicateShortcut(a, b),
            ConfigError::TooLarge | ConfigError::Malformed | ConfigError::ReservedButton(_) => {
                SaveError::Invalid
            }
        }
    }
}

impl Store {
    pub fn new(path: PathBuf) -> Self {
        Store { path }
    }

    /// 読むだけで、壊れていても書き換えない。直すか上書きするかは利用者が決める。
    // 経緯: add-pad-capture / テスト: broken_settings_are_reported_not_overwritten
    pub fn load(&self) -> Loaded {
        match std::fs::read_to_string(&self.path) {
            Ok(text) => match Config::parse(&text) {
                Ok(config) => Loaded { config, broken: false },
                Err(_) => Loaded { config: Config::default(), broken: true },
            },
            Err(error) => Loaded { config: Config::default(), broken: error.kind() != ErrorKind::NotFound },
        }
    }

    pub fn save(&self, config: &Config) -> Result<(), SaveError> {
        config.validate()?;
        self.replace(&config.to_toml()).map_err(|_| SaveError::Unwritable)
    }

    /// 別名で書いてから置き換える。直接書くと、常駐が書きかけを読むことがある。
    // 経緯: add-pad-capture / テスト: saving_leaves_only_the_finished_file
    fn replace(&self, text: &str) -> std::io::Result<()> {
        if let Some(folder) = self.path.parent() {
            std::fs::create_dir_all(folder)?;
        }
        let draft = self.path.with_extension("toml.new");
        std::fs::write(&draft, text)?;
        std::fs::rename(&draft, &self.path)
    }
}
