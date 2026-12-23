//! 設定画面のうち、画面を開かずにテストできる部分。

mod pad_view;
mod store;

pub use pad_view::PadView;
pub use store::{Loaded, SaveError, Store};
