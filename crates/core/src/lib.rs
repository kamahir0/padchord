//! OS に依存しない判断の部分。どこでもテストできるように、入出力を持たない。

mod buttons;
mod config;
mod keys;
mod recorder;
mod trigger;

pub use buttons::{Button, Buttons, RawPad};
pub use config::{Binding, Config, ConfigError, Hold, MAX_CONFIG_BYTES};
pub use keys::{Chord, Key, KeyStep, key_steps};
pub use recorder::{ChordRecorder, Recorded};
pub use trigger::{PAD_SLOTS, PadSet};
