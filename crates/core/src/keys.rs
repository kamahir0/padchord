use std::time::Duration;

use crate::{Action, Shortcut};

/// 送ることのあるキーのすべて。文字を打てるキーは、Game Bar の既定に要る R と G だけ。
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Key {
    Win,
    Alt,
    Ctrl,
    Shift,
    PrintScreen,
    R,
    G,
    F(u8),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KeyStep {
    Down(Key),
    Wait(Duration),
    Up(Key),
}

/// 全部のキーがそろった状態を保つ長さ。
const HOLD: Duration = Duration::from_millis(40);

/// ショートカットを送る手順。
///
/// 押してすぐ離すと、毎フレームの状態を見ている相手が取りこぼすことがある。
/// 修飾キーは最後に離す。先に離すと、残ったキーが単独の入力としてゲームに届く。
// 経緯: add-pad-capture / テスト: keys_are_held_before_release
pub fn key_steps(action: Action, shortcut: Shortcut) -> Vec<KeyStep> {
    let keys = match (shortcut, action) {
        (Shortcut::Standard, Action::Screenshot) => [Key::Win, Key::Alt, Key::PrintScreen],
        (Shortcut::Standard, Action::Record) => [Key::Win, Key::Alt, Key::R],
        (Shortcut::Standard, Action::Replay) => [Key::Win, Key::Alt, Key::G],
        (Shortcut::CtrlShiftF(number), _) => [Key::Ctrl, Key::Shift, Key::F(number)],
    };
    keys.into_iter()
        .map(KeyStep::Down)
        .chain([KeyStep::Wait(HOLD)])
        .chain(keys.into_iter().rev().map(KeyStep::Up))
        .collect()
}
