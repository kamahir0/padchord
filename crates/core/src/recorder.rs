use serde::Serialize;

use crate::{Chord, Key};

const ESCAPE: u8 = 0x1B;

/// 登録のために押されたキーの読み取り結果。
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind", content = "keys")]
pub enum Recorded {
    Chord(Chord),
    /// 送れないキーが押された。
    Unsupported,
    Cancelled,
}

/// 押されたキーの流れから、組み合わせを1つ読み取る。
pub struct ChordRecorder {
    /// 始める前から押されていたキー。離されるまで数えない。
    ///
    /// Enter で登録を始めると、押したままの Enter が続けて届き、それが登録されてしまう。
    // 経緯: bind-any-key / テスト: keys_held_before_recording_are_ignored
    ignored: Vec<u8>,
    held: Vec<u8>,
    recorded: Option<Recorded>,
}

impl ChordRecorder {
    pub fn new(already_held: Vec<u8>) -> Self {
        ChordRecorder { ignored: already_held, held: Vec::new(), recorded: None }
    }

    /// キーの上げ下げを受け取り、ほかのプログラムから隠すべきかを返す。
    pub fn key(&mut self, code: u8, down: bool) -> bool {
        if self.ignored.contains(&code) {
            // 押したことはもう伝わっているので、離したことは隠さない。隠すと押されたままになる。
            if !down {
                self.ignored.retain(|&other| other != code);
            }
            return down;
        }
        if !down {
            let ours = self.held.contains(&code);
            self.held.retain(|&other| other != code);
            return ours;
        }
        if !self.held.contains(&code) {
            self.held.push(code);
        }
        if self.recorded.is_none() && !is_modifier(code) {
            self.recorded = Some(self.read(code));
        }
        true
    }

    fn read(&self, code: u8) -> Recorded {
        let held = |codes: &[u8]| codes.iter().any(|code| self.held.contains(code));
        let Some(key) = Key::new(code) else { return Recorded::Unsupported };
        let chord = Chord {
            win: held(&[0x5B, 0x5C]),
            ctrl: held(&[0x11, 0xA2, 0xA3]),
            alt: held(&[0x12, 0xA4, 0xA5]),
            shift: held(&[0x10, 0xA0, 0xA1]),
            key,
        };
        let plain = !(chord.win || chord.ctrl || chord.alt || chord.shift);
        if plain && code == ESCAPE { Recorded::Cancelled } else { Recorded::Chord(chord) }
    }

    /// 読み取った結果。押したキーがすべて離されるまでは None。
    ///
    /// 押したまま終えると、続けて届く入力が画面のボタンを押してしまう。
    pub fn finished(&self) -> Option<Recorded> {
        self.recorded.filter(|_| self.held.is_empty())
    }

    /// 離されるのを待たずに、読み取れた分を見る。
    pub fn recorded(&self) -> Option<Recorded> {
        self.recorded
    }
}

fn is_modifier(code: u8) -> bool {
    matches!(code, 0x10..=0x12 | 0x5B | 0x5C | 0xA0..=0xA5)
}
