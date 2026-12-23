use std::time::{Duration, Instant};

use crate::{Action, Buttons, Config, RawPad};

/// 同じ動作を続けて受け付けない長さ。
///
/// 接点が揺れて2回押したと読めると、始めた録画がすぐ止まってしまう。
/// 1台のパッドが2つの番号に見えることもある（仮想パッドを作るソフトなど）ので、全パッドで共通に数える。
// 経緯: add-pad-capture / テスト: bounce_does_not_toggle_recording_twice, mirrored_pad_fires_once
const COOLDOWN: Duration = Duration::from_millis(300);

/// 1台のパッドを見張り、同時押しがそろった瞬間を見つける。
#[derive(Debug, Default)]
struct PadWatcher {
    /// つながった直後は None。最初の状態は「前から押されていた」とみなし、反応しない。
    previous: Option<Buttons>,
}

impl PadWatcher {
    /// 今の状態を渡し、この瞬間にそろった動作を受け取る。
    ///
    /// 使わない設定の間も状態は追い続ける。止めると、再開した瞬間に押しっぱなしのボタンで反応する。
    // 経緯: add-pad-capture / テスト: resuming_while_held_does_nothing
    fn update(&mut self, raw: RawPad, config: &Config) -> Option<Action> {
        let current = Buttons::read(raw, self.previous.unwrap_or_default());
        let previous = self.previous.replace(current)?;

        if !config.enabled || !current.contains(config.hold.button()) {
            return None;
        }
        Action::ALL.into_iter().find(|&action| {
            config
                .binding(action)
                .button
                .is_some_and(|button| current.contains(button) && !previous.contains(button))
        })
    }
}

/// XInput が扱える台数。
pub const PAD_SLOTS: u32 = 4;

/// つながっていない番号を見直す間隔。未接続の問い合わせは重いので、毎回は見ない。
// 経緯: add-pad-capture / テスト: empty_slots_are_read_rarely
const RECHECK: Duration = Duration::from_secs(1);

/// つながりうるパッドすべて。同時押しは1台の中だけで数える。
#[derive(Debug, Default)]
pub struct PadSet {
    pads: [PadWatcher; PAD_SLOTS as usize],
    next_check: [Option<Instant>; PAD_SLOTS as usize],
    last_fired: [Option<Instant>; Action::ALL.len()],
}

impl PadSet {
    /// 今の状態を1回ずつ読み、呼び出すべき動作を集める。`read` は未接続なら None を返す。
    pub fn poll(
        &mut self,
        config: &Config,
        now: Instant,
        mut read: impl FnMut(u32) -> Option<RawPad>,
    ) -> Vec<Action> {
        let mut actions = Vec::new();
        for (slot, (pad, next_check)) in (0..).zip(self.pads.iter_mut().zip(&mut self.next_check)) {
            if next_check.is_some_and(|at| now < at) {
                continue;
            }
            match read(slot) {
                Some(raw) => {
                    *next_check = None;
                    let Some(action) = pad.update(raw, config) else { continue };
                    let last = &mut self.last_fired[action as usize];
                    if last.is_none_or(|at| now.duration_since(at) >= COOLDOWN) {
                        *last = Some(now);
                        actions.push(action);
                    }
                }
                None => {
                    *next_check = Some(now + RECHECK);
                    // 次につながったときは、最初から見直す。
                    pad.previous = None;
                }
            }
        }
        actions
    }

    pub fn is_connected(&self) -> bool {
        self.pads.iter().any(|pad| pad.previous.is_some())
    }

    /// どれかのパッドで押されているボタン。
    pub fn buttons(&self) -> Buttons {
        self.pads.iter().filter_map(|pad| pad.previous).flat_map(|buttons| buttons.iter()).collect()
    }
}
