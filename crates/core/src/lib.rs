//! OS に依存しない判断の部分。どこでもテストできるように、入出力を持たない。

mod buttons;
mod config;
mod keys;
mod trigger;

pub use buttons::{Button, Buttons, RawPad};
pub use config::{Action, Binding, Config, ConfigError, Hold, MAX_CONFIG_BYTES, Shortcut};
pub use keys::{Key, KeyStep, key_steps};
pub use trigger::{PAD_SLOTS, PadSet, PadWatcher};
