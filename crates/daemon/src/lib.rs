//! 常駐のうち、OS に依存せずテストできる部分。

mod log;
mod settings;

pub use log::Log;
pub use settings::{Reload, Settings};
