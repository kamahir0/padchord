use std::fmt;

use serde::{Deserialize, Serialize};

use crate::Button;

/// これより大きいファイルは設定とみなさない。
pub const MAX_CONFIG_BYTES: u64 = 64 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Screenshot,
    Record,
    Replay,
}

impl Action {
    pub const ALL: [Action; 3] = [Action::Screenshot, Action::Record, Action::Replay];
}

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

/// 送るキー。
///
/// 設定ファイルは通常権限で書き換えられるが、送るのは管理者権限の常駐である。
/// 任意のキーを選べるようにすると、管理者の画面に好きな入力を流し込む抜け道になる。
// 経緯: add-pad-capture / テスト: only_listed_shortcuts_are_accepted
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub enum Shortcut {
    /// Game Bar の既定のキー。
    #[default]
    Standard,
    /// Ctrl+Shift+F1〜F12。
    CtrlShiftF(u8),
}

impl TryFrom<String> for Shortcut {
    type Error = &'static str;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        if text == "standard" {
            return Ok(Shortcut::Standard);
        }
        (1..=12)
            .map(Shortcut::CtrlShiftF)
            .find(|&shortcut| String::from(shortcut) == text)
            .ok_or("unknown shortcut")
    }
}

impl From<Shortcut> for String {
    fn from(shortcut: Shortcut) -> Self {
        match shortcut {
            Shortcut::Standard => "standard".into(),
            Shortcut::CtrlShiftF(number) => format!("ctrl+shift+f{number}"),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    /// なければ、この動作は使わない。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub button: Option<Button>,
    #[serde(default)]
    pub shortcut: Shortcut,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub enabled: bool,
    pub hold: Hold,
    pub screenshot: Binding,
    pub record: Binding,
    pub replay: Binding,
}

impl Default for Config {
    fn default() -> Self {
        let bind = |button| Binding { button: Some(button), shortcut: Shortcut::Standard };
        Config {
            enabled: true,
            hold: Hold::Back,
            screenshot: bind(Button::Lb),
            record: bind(Button::Rb),
            replay: bind(Button::Rt),
        }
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
    ReservedButton(Action),
    DuplicateButton(Action, Action),
    DuplicateShortcut(Action, Action),
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ConfigError::TooLarge => write!(f, "too large"),
            ConfigError::Malformed => write!(f, "malformed"),
            ConfigError::ReservedButton(action) => write!(f, "{action:?} uses the hold button"),
            ConfigError::DuplicateButton(a, b) => write!(f, "{a:?} and {b:?} share a button"),
            ConfigError::DuplicateShortcut(a, b) => write!(f, "{a:?} and {b:?} share a shortcut"),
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

    pub fn binding(&self, action: Action) -> Binding {
        match action {
            Action::Screenshot => self.screenshot,
            Action::Record => self.record,
            Action::Replay => self.replay,
        }
    }

    pub fn validate(&self) -> Result<(), ConfigError> {
        for (index, &action) in Action::ALL.iter().enumerate() {
            let binding = self.binding(action);
            // もう片方の「押しながら」も使わせない。切り替えたときに割り当てが壊れるため。
            if matches!(binding.button, Some(Button::Back | Button::Guide)) {
                return Err(ConfigError::ReservedButton(action));
            }
            for &other in &Action::ALL[..index] {
                let previous = self.binding(other);
                if binding.button.is_some() && binding.button == previous.button {
                    return Err(ConfigError::DuplicateButton(other, action));
                }
                if binding.shortcut != Shortcut::Standard && binding.shortcut == previous.shortcut {
                    return Err(ConfigError::DuplicateShortcut(other, action));
                }
            }
        }
        Ok(())
    }
}
