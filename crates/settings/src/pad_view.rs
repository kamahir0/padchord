use std::time::Instant;

use padchord_core::{Button, Config, PadSet, RawPad};

/// 「押してみる」のために、パッドの様子を見る。
///
/// 同時押しがそろったかは常駐と同じ判定で決める。画面で反応したのにゲームで動かない、を防ぐ。
// 経緯: add-pad-capture / テスト: screen_judges_chords_like_the_daemon
#[derive(Default)]
pub struct PadView {
    pads: PadSet,
    fired: Vec<Button>,
}

impl PadView {
    pub fn update(&mut self, config: &Config, now: Instant, read: impl FnMut(u32) -> Option<RawPad>) {
        // 一時停止中も、押し方が合っているかは試せるようにする。
        let config = Config { enabled: true, ..config.clone() };
        let fired = self.pads.poll(&config, now, read);
        self.fired.extend(fired.iter().map(|binding| binding.button));
        // そろったボタンは、離すまで見せ続ける。
        let buttons = self.pads.buttons();
        self.fired.retain(|&button| buttons.contains(button));
    }

    pub fn is_connected(&self) -> bool {
        self.pads.is_connected()
    }

    pub fn buttons(&self) -> Vec<Button> {
        self.pads.buttons().iter().collect()
    }

    pub fn fired(&self) -> &[Button] {
        &self.fired
    }
}
