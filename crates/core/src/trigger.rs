use std::time::{Duration, Instant};

use crate::{Binding, Button, Buttons, Config, RawPad};

/// 同じボタンを続けて受け付けない長さ。
///
/// 接点が揺れて2回押したと読めると、始めた録画がすぐ止まってしまう。
/// 1台のパッドが2つの番号に見えることもある（仮想パッドを作るソフトなど）ので、全パッドで共通に数える。
// 経緯: add-pad-capture / テスト: bounce_does_not_toggle_recording_twice, mirrored_pad_fires_once
const COOLDOWN: Duration = Duration::from_millis(300);

/// 1台のパッドを見張り、同時押しがそろった瞬間を見つける。
#[derive(Debug, Default)]
struct PadWatcher {
    /// つながった直後は None。
    previous: Option<Buttons>,
    /// 一度でもつながったか。
    seen: bool,
}

impl PadWatcher {
    /// 今の状態を渡し、この瞬間にそろった割り当てを受け取る。
    ///
    /// 使わない設定の間も状態は追い続ける。止めると、再開した瞬間に押しっぱなしのボタンで反応する。
    // 経緯: add-pad-capture / テスト: resuming_while_held_does_nothing
    fn update(&mut self, raw: RawPad, config: &Config) -> Option<Binding> {
        // つながった直後は、全部押されていたとみなす。何も押されていないことにすると、半分引いたトリガーが揺れて反応する。
        // 経緯: fix-half-pulled-trigger / テスト: trigger_half_pulled_at_connection_does_nothing
        let previous = self.previous.unwrap_or_else(|| Button::ALL.into_iter().collect());
        let current = Buttons::read(raw, previous);
        self.previous = Some(current);
        self.seen = true;

        if !config.enabled || !current.contains(config.hold.button()) {
            return None;
        }
        let pressed = |button| current.contains(button) && !previous.contains(button);
        config.bindings.iter().copied().find(|binding| pressed(binding.button))
    }
}

/// XInput が扱える台数。
pub const PAD_SLOTS: u32 = 4;

/// つながっていない番号を見直す間隔。未接続の問い合わせは重いので、毎回は見ない。
// 経緯: add-pad-capture / テスト: empty_slots_are_read_once_a_second_without_pads
const RECHECK: Duration = Duration::from_secs(1);

/// ほかのパッドで遊んでいる間の、一度も使っていない番号の間隔。さらに減らす。
// 経緯: keep-daemon-light / テスト: empty_slots_are_read_rarely
const RECHECK_UNUSED: Duration = Duration::from_secs(3);

/// つながりうるパッドすべて。同時押しは1台の中だけで数える。
#[derive(Debug, Default)]
pub struct PadSet {
    pads: [PadWatcher; PAD_SLOTS as usize],
    /// つながっていないと分かった時刻。つながっていれば None。
    ///
    /// 次に見る時刻を持つと、最後の1台が外れても、長いほうの間隔のまま待ってしまう。
    // 経緯: keep-daemon-light / テスト: reconnected_pad_is_found_within_a_second
    found_empty: [Option<Instant>; PAD_SLOTS as usize],
    last_fired: [Option<Instant>; Button::ALL.len()],
}

impl PadSet {
    /// 今の状態を1回ずつ読み、送るべき割り当てを集める。`read` は未接続なら None を返す。
    pub fn poll(
        &mut self,
        config: &Config,
        now: Instant,
        mut read: impl FnMut(u32) -> Option<RawPad>,
    ) -> Vec<Binding> {
        let playing = self.is_connected();
        // 大きさを先に指定しない。空のままならメモリを確保しないが、指定すると毎回確保する。
        // 経緯: keep-daemon-light / テスト: polling_does_not_allocate
        let mut fired = Vec::new();
        for (slot, (pad, found_empty)) in (0..).zip(self.pads.iter_mut().zip(&mut self.found_empty)) {
            // 前に使っていた番号は、無線が一瞬切れただけかもしれないので、長く待たせない。
            // 経緯: keep-daemon-light / テスト: dropped_pad_is_found_within_a_second_beside_another
            let recheck = if playing && !pad.seen { RECHECK_UNUSED } else { RECHECK };
            if found_empty.is_some_and(|at| now.duration_since(at) < recheck) {
                continue;
            }
            match read(slot) {
                Some(raw) => {
                    *found_empty = None;
                    let Some(binding) = pad.update(raw, config) else { continue };
                    let last = &mut self.last_fired[binding.button as usize];
                    if last.is_none_or(|at| now.duration_since(at) >= COOLDOWN) {
                        *last = Some(now);
                        fired.push(binding);
                    }
                }
                None => {
                    *found_empty = Some(now);
                    // 次につながったときは、最初から見直す。
                    pad.previous = None;
                }
            }
        }
        fired
    }

    pub fn is_connected(&self) -> bool {
        self.pads.iter().any(|pad| pad.previous.is_some())
    }

    /// どれかのパッドで押されているボタン。
    pub fn buttons(&self) -> Buttons {
        self.pads.iter().filter_map(|pad| pad.previous).flat_map(|buttons| buttons.iter()).collect()
    }
}
