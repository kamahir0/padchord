use std::time::Duration;

use serde::{Deserialize, Serialize};

/// キーボードのキー1つ。中身は Windows の仮想キー番号。
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Key(u8);

impl Key {
    pub const WIN: Key = Key(0x5B);
    pub const CTRL: Key = Key(0xA2);
    pub const ALT: Key = Key(0xA4);
    pub const SHIFT: Key = Key(0xA0);

    /// 修飾キーと組み合わせて送れるキー。送れないものは None。
    ///
    /// CapsLock や変換のように状態を切り替えるキーは、送った後に元へ戻せないので除く。
    pub fn new(code: u8) -> Option<Key> {
        name(code).map(|_| Key(code))
    }

    pub fn code(self) -> u8 {
        self.0
    }

    /// 記号のキー。刻印はキーボードの配列によって変わる。
    pub fn symbols() -> impl Iterator<Item = Key> {
        (0..=u8::MAX).filter(|&code| name(code).is_some_and(|name| name.starts_with("oem_"))).map(Key)
    }

    /// 設定ファイルでの名前。
    pub fn name(self) -> String {
        name(self.0).unwrap_or_default()
    }

    /// 同じ番号がテンキーにもあり、区別のために「拡張キー」として送るもの。
    pub fn is_extended(self) -> bool {
        matches!(self.0, 0x21..=0x28 | 0x2C..=0x2E | 0x5B | 0x6F)
    }
}

fn name(code: u8) -> Option<String> {
    let fixed = match code {
        b'0'..=b'9' | b'A'..=b'Z' => return Some(char::from(code).to_ascii_lowercase().into()),
        0x60..=0x69 => return Some(format!("numpad{}", code - 0x60)),
        0x70..=0x87 => return Some(format!("f{}", code - 0x6F)),
        0x08 => "backspace",
        0x09 => "tab",
        0x0D => "enter",
        0x13 => "pause",
        0x1B => "escape",
        0x20 => "space",
        0x21 => "pageup",
        0x22 => "pagedown",
        0x23 => "end",
        0x24 => "home",
        0x25 => "left",
        0x26 => "up",
        0x27 => "right",
        0x28 => "down",
        0x2C => "printscreen",
        0x2D => "insert",
        0x2E => "delete",
        0x6A => "numpad_multiply",
        0x6B => "numpad_add",
        0x6D => "numpad_subtract",
        0x6E => "numpad_decimal",
        0x6F => "numpad_divide",
        0x91 => "scrolllock",
        0xBA => "oem_1",
        0xBB => "oem_plus",
        0xBC => "oem_comma",
        0xBD => "oem_minus",
        0xBE => "oem_period",
        0xBF => "oem_2",
        0xC0 => "oem_3",
        0xDB => "oem_4",
        0xDC => "oem_5",
        0xDD => "oem_6",
        0xDE => "oem_7",
        0xDF => "oem_8",
        0xE2 => "oem_102",
        _ => return None,
    };
    Some(fixed.into())
}

/// 1回の操作で送る、修飾キーとほかのキー1つの組み合わせ。
///
/// 設定ファイルは通常権限で書き換えられるが、送るのは管理者権限の常駐である。
/// キーを2つ以上並べられるようにすると、1回の操作でコマンドを打ち込む抜け道になる。
// 経緯: bind-any-key / テスト: only_single_chords_are_accepted
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Chord {
    pub win: bool,
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub key: Key,
}

impl Chord {
    /// 押す順に並べた修飾キー。
    fn modifiers(self) -> impl DoubleEndedIterator<Item = (&'static str, Key)> {
        [
            (self.win, "win", Key::WIN),
            (self.ctrl, "ctrl", Key::CTRL),
            (self.alt, "alt", Key::ALT),
            (self.shift, "shift", Key::SHIFT),
        ]
        .into_iter()
        .filter_map(|(used, name, key)| used.then_some((name, key)))
    }

    /// `win+alt+r` のような表記から作る。
    pub fn parse(text: &str) -> Option<Chord> {
        let mut parts: Vec<&str> = text.split('+').collect();
        let last = parts.pop()?;
        let key = (0..=u8::MAX).filter_map(Key::new).find(|key| key.name() == last)?;
        let mut chord = Chord { win: false, ctrl: false, alt: false, shift: false, key };
        for part in parts {
            let modifier = match part {
                "win" => &mut chord.win,
                "ctrl" => &mut chord.ctrl,
                "alt" => &mut chord.alt,
                "shift" => &mut chord.shift,
                _ => return None,
            };
            if std::mem::replace(modifier, true) {
                return None;
            }
        }
        Some(chord)
    }
}

impl TryFrom<String> for Chord {
    type Error = &'static str;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        Chord::parse(&text).ok_or("unknown keys")
    }
}

impl From<Chord> for String {
    fn from(chord: Chord) -> Self {
        let modifiers = chord.modifiers().map(|(name, _)| format!("{name}+"));
        modifiers.chain([chord.key.name()]).collect()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KeyStep {
    Down(Key),
    Wait(Duration),
    Up(Key),
}

/// 全部のキーがそろった状態を保つ長さ。
const HOLD: Duration = Duration::from_millis(40);

/// キーの組み合わせを送る手順。
///
/// 押してすぐ離すと、毎フレームの状態を見ている相手が取りこぼすことがある。
/// 修飾キーは最後に離す。先に離すと、残ったキーが単独の入力としてゲームに届く。
// 経緯: add-pad-capture / テスト: keys_are_held_before_release
pub fn key_steps(chord: Chord) -> Vec<KeyStep> {
    let keys: Vec<Key> = chord.modifiers().map(|(_, key)| key).chain([chord.key]).collect();
    let down = keys.iter().copied().map(KeyStep::Down);
    let up = keys.iter().rev().copied().map(KeyStep::Up);
    down.chain([KeyStep::Wait(HOLD)]).chain(up).collect()
}
