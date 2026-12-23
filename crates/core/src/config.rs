use std::fmt;

use serde::{Deserialize, Serialize};

use crate::{Button, Chord};

/// これより大きいファイルは設定とみなさない。
pub const MAX_CONFIG_BYTES: u64 = 64 * 1024;

/// 「押しながら」に使うボタン。
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Hold {
    Back,
    Guide,
}

impl Hold {
    pub fn button(self) -> Button {
        match self {
            Hold::Back => Button::Back,
            Hold::Guide => Button::Guide,
        }
    }
}

/// ボタンと、押したときに送るキー。
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    pub button: Button,
    pub keys: Chord,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub enabled: bool,
    pub hold: Hold,
    pub bindings: Vec<Binding>,
}

/// 初期設定。Game Bar が最初から受け付ける、スクショ・録画の開始/停止・直前30秒の保存のキー。
const DEFAULT_BINDINGS: [(Button, &str); 3] =
    [(Button::Lb, "win+alt+printscreen"), (Button::Rb, "win+alt+r"), (Button::Rt, "win+alt+g")];

impl Default for Config {
    fn default() -> Self {
        let bindings = DEFAULT_BINDINGS
            .iter()
            .map(|&(button, keys)| Binding {
                button,
                keys: Chord::parse(keys).expect("初期設定のキーは正しい"),
            })
            .collect();
        Config { enabled: true, hold: Hold::Back, bindings }
    }
}

/// 設定を受け付けられない理由。
///
/// 管理者権限の常駐が記録に残すので、ファイルの中身を含めない。
/// 設定ファイルが別のファイルへのリンクだったとき、本来読めない中身が漏れるのを防ぐ。
// 経緯: add-pad-capture / テスト: log_never_contains_settings_content
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ConfigError {
    TooLarge,
    Malformed,
    ReservedButton(Button),
    DuplicateButton(Button),
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ConfigError::TooLarge => write!(f, "too large"),
            ConfigError::Malformed => write!(f, "malformed"),
            ConfigError::ReservedButton(button) => write!(f, "{button:?} is a hold button"),
            ConfigError::DuplicateButton(button) => write!(f, "{button:?} is used twice"),
        }
    }
}

impl std::error::Error for ConfigError {}

impl Config {
    pub fn parse(text: &str) -> Result<Self, ConfigError> {
        if text.len() as u64 > MAX_CONFIG_BYTES {
            return Err(ConfigError::TooLarge);
        }
        let config: Config = toml::from_str(text).map_err(|_| ConfigError::Malformed)?;
        config.validate()?;
        Ok(config)
    }

    pub fn to_toml(&self) -> String {
        toml::to_string(self).expect("設定は常に TOML で表せる")
    }

    pub fn validate(&self) -> Result<(), ConfigError> {
        for (index, &Binding { button, .. }) in self.bindings.iter().enumerate() {
            // もう片方の「押しながら」も使わせない。切り替えたときに割り当てが壊れるため。
            if matches!(button, Button::Back | Button::Guide) {
                return Err(ConfigError::ReservedButton(button));
            }
            if self.bindings[..index].iter().any(|other| other.button == button) {
                return Err(ConfigError::DuplicateButton(button));
            }
        }
        Ok(())
    }
}
