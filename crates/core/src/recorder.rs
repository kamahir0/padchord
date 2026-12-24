use crate::{Chord, Key};

const ESCAPE: u8 = 0x1B;

/// 修飾キーの設定ファイルでの名前と、番号（左右の区別なし、左、右）。組み合わせに書く順に並べる。
const MODIFIERS: [(&str, &[u8]); 4] = [
    ("win", &[0x5B, 0x5C]),
    ("ctrl", &[0x11, 0xA2, 0xA3]),
    ("alt", &[0x12, 0xA4, 0xA5]),
    ("shift", &[0x10, 0xA0, 0xA1]),
];

/// 登録のために押されたキーの読み取り結果。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Recorded {
    Chord(Chord),
    Cancelled,
}

/// 押されたキーの流れから、組み合わせを1つ読み取る。
#[derive(Clone)]
pub struct ChordRecorder {
    /// 始める前から押されていたキー。離されるまで数えない。
    ///
    /// Enter で登録を始めると、押したままの Enter が続けて届き、それが登録されてしまう。
    // 経緯: bind-any-key / テスト: keys_held_before_recording_are_ignored
    ignored: Vec<u8>,
    held: Vec<u8>,
    /// 押された修飾キー。1つずつ順に押しても組み合わせになるように、離しても残す。
    // 経緯: register-keys-one-by-one / テスト: keys_can_be_pressed_one_at_a_time
    modifiers: Vec<u8>,
    /// 送れないキー。`held` に入れると、離したことが届かない半角/全角などで終われなくなる。
    // 経緯: bind-any-key / テスト: unsupported_key_does_not_end_the_recording
    unsupported: Vec<u8>,
    rejected: bool,
    presses: u32,
    recorded: Option<Recorded>,
}

impl ChordRecorder {
    pub fn new(already_held: Vec<u8>) -> Self {
        ChordRecorder {
            ignored: already_held,
            held: Vec::new(),
            modifiers: Vec::new(),
            unsupported: Vec::new(),
            rejected: false,
            presses: 0,
            recorded: None,
        }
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
            let ours = self.held.contains(&code) || self.unsupported.contains(&code);
            self.held.retain(|&other| other != code);
            self.unsupported.retain(|&other| other != code);
            return ours;
        }
        // 押し続けている間、同じキーが繰り返し届く。読むと、`Esc` を長く押しただけで、やり直しを通り越してやめてしまう。
        // 経緯: register-keys-one-by-one / テスト: holding_escape_starts_over_only_once
        if self.held.contains(&code) {
            return true;
        }
        let key = Key::new(code);
        let known = key.is_some() || is_modifier(code);
        self.rejected = !known;
        let pressed = if known { &mut self.held } else { &mut self.unsupported };
        if !pressed.contains(&code) {
            pressed.push(code);
            self.presses += 1;
        }
        if self.recorded.is_none() {
            if is_modifier(code) && !self.modifiers.contains(&code) {
                self.modifiers.push(code);
            }
            self.recorded = key.and_then(|key| self.read(key));
        }
        true
    }

    /// Windows の都合で離したことになった Shift を受け取る。`key` と同じく、隠すべきかを返す。
    ///
    /// NumLock がオンのとき、Shift を押しながらテンキーを押すと、Windows はその間だけ Shift を離したことにし、
    /// テンキーも別のキーとして届ける。覚えた Shift を残すと、ほかのプログラムに届くのと違う組み合わせになる。
    // 経緯: register-keys-one-by-one / テスト: shift_lifted_by_windows_is_not_registered
    pub fn shift_lifted_by_windows(&mut self, code: u8) -> bool {
        self.modifiers.retain(|&other| other != code);
        self.key(code, false)
    }

    /// 組み合わせを読み取る。`Esc` でやり直すときは None。
    fn read(&mut self, key: Key) -> Option<Recorded> {
        // 覚えている分ではなく、今押さえている分を見る。そうしないと、押し間違えた修飾キーを消せない。
        // 経緯: register-keys-one-by-one / テスト: escape_starts_over_after_released_modifiers
        let holding = self.held.iter().any(|&code| is_modifier(code));
        if key.code() == ESCAPE && !holding {
            let cancelled = self.modifiers.is_empty();
            self.modifiers.clear();
            return cancelled.then_some(Recorded::Cancelled);
        }
        let pressed = self.modifiers();
        let [win, ctrl, alt, shift] = MODIFIERS.map(|(name, _)| pressed.contains(&name));
        Some(Recorded::Chord(Chord { win, ctrl, alt, shift, key }))
    }

    /// これまでに押された修飾キー。設定ファイルでの名前で、組み合わせに書く順に並べる。
    pub fn modifiers(&self) -> Vec<&'static str> {
        let pressed = |codes: &[u8]| codes.iter().any(|code| self.modifiers.contains(code));
        MODIFIERS.into_iter().filter(|(_, codes)| pressed(codes)).map(|(name, _)| name).collect()
    }

    /// 読み取った結果。押したキーがすべて離されるまでは None。
    ///
    /// 押したまま終えると、続けて届く入力が画面のボタンを押してしまう。
    pub fn finished(&self) -> Option<Recorded> {
        self.recorded.filter(|_| self.held.is_empty())
    }

    /// 最後に押されたのが、送れないキーか。
    pub fn rejected(&self) -> bool {
        self.rejected
    }

    /// キーを押した回数。手が止まっていないかを見るために使う。
    pub fn presses(&self) -> u32 {
        self.presses
    }

    /// 離されるのを待たずに、読み取れた分を見る。
    pub fn recorded(&self) -> Option<Recorded> {
        self.recorded
    }
}

fn is_modifier(code: u8) -> bool {
    MODIFIERS.iter().any(|(_, codes)| codes.contains(&code))
}
