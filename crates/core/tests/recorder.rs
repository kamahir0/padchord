use padchord_core::{Chord, ChordRecorder, Recorded};

const ENTER: u8 = 0x0D;
const ESCAPE: u8 = 0x1B;
const CAPS_LOCK: u8 = 0x14;
const HANKAKU_ZENKAKU: u8 = 0xF3;
const END: u8 = 0x23;
const LEFT_WIN: u8 = 0x5B;
const LEFT_SHIFT: u8 = 0xA0;
const LEFT_CTRL: u8 = 0xA2;
const RIGHT_ALT: u8 = 0xA5;
const R: u8 = 0x52;

fn press(recorder: &mut ChordRecorder, codes: &[u8]) {
    for &code in codes {
        assert!(recorder.key(code, true), "押したことを隠す");
    }
}

fn release(recorder: &mut ChordRecorder, codes: &[u8]) {
    for &code in codes {
        assert!(recorder.key(code, false), "隠した分は、離したことも隠す");
    }
}

fn chord(text: &str) -> Option<Recorded> {
    Some(Recorded::Chord(Chord::parse(text).unwrap()))
}

#[test]
fn recorder_reads_modifiers_and_one_key() {
    let mut recorder = ChordRecorder::new(Vec::new());
    press(&mut recorder, &[LEFT_WIN, RIGHT_ALT, R, R]);
    assert_eq!(recorder.finished(), None, "離すまで待つ");
    release(&mut recorder, &[LEFT_WIN, RIGHT_ALT]);
    assert_eq!(recorder.finished(), None);
    release(&mut recorder, &[R]);
    assert_eq!(recorder.finished(), chord("win+alt+r"));
}

#[test]
fn keys_can_be_pressed_one_at_a_time() {
    let mut recorder = ChordRecorder::new(Vec::new());
    assert!(recorder.modifiers().is_empty());
    // 同時押しがうまくいかず、もう一度押し直しても、指定は消えない。
    for code in [RIGHT_ALT, LEFT_WIN, RIGHT_ALT] {
        press(&mut recorder, &[code]);
        release(&mut recorder, &[code]);
    }
    assert_eq!(recorder.recorded(), None, "修飾キーだけでは終わらない");
    assert_eq!(recorder.modifiers(), ["win", "alt"], "押した順ではなく、書く順に並べる");
    press(&mut recorder, &[R]);
    release(&mut recorder, &[R]);
    assert_eq!(recorder.finished(), chord("win+alt+r"));
}

#[test]
fn keys_held_before_recording_are_ignored() {
    let mut recorder = ChordRecorder::new(vec![ENTER]);
    assert!(recorder.key(ENTER, true), "続けて届く分は隠す");
    assert_eq!(recorder.recorded(), None);
    assert!(!recorder.key(ENTER, false), "離したことは伝える");
    press(&mut recorder, &[ENTER]);
    release(&mut recorder, &[ENTER]);
    assert_eq!(recorder.finished(), chord("enter"));
}

#[test]
fn escape_alone_cancels() {
    let mut recorder = ChordRecorder::new(Vec::new());
    press(&mut recorder, &[ESCAPE]);
    release(&mut recorder, &[ESCAPE]);
    assert_eq!(recorder.finished(), Some(Recorded::Cancelled));
}

#[test]
fn escape_starts_over_after_released_modifiers() {
    let mut recorder = ChordRecorder::new(Vec::new());
    press(&mut recorder, &[LEFT_WIN]);
    release(&mut recorder, &[LEFT_WIN]);
    press(&mut recorder, &[ESCAPE]);
    release(&mut recorder, &[ESCAPE]);
    assert_eq!(recorder.recorded(), None, "押し間違えた分を消すだけで、登録は続く");
    assert!(recorder.modifiers().is_empty());
    press(&mut recorder, &[RIGHT_ALT, ESCAPE]);
    release(&mut recorder, &[ESCAPE, RIGHT_ALT]);
    assert_eq!(recorder.finished(), chord("alt+escape"), "押さえている間は、組み合わせの一部");
}

#[test]
fn holding_escape_starts_over_only_once() {
    let mut recorder = ChordRecorder::new(Vec::new());
    press(&mut recorder, &[LEFT_WIN]);
    release(&mut recorder, &[LEFT_WIN]);
    press(&mut recorder, &[ESCAPE, ESCAPE, ESCAPE]);
    assert_eq!(recorder.recorded(), None, "押し続けただけで、登録をやめない");
    release(&mut recorder, &[ESCAPE]);
    press(&mut recorder, &[ESCAPE]);
    release(&mut recorder, &[ESCAPE]);
    assert_eq!(recorder.finished(), Some(Recorded::Cancelled));
}

#[test]
fn presses_count_retries_but_not_repeats() {
    let mut recorder = ChordRecorder::new(Vec::new());
    press(&mut recorder, &[LEFT_WIN, LEFT_WIN, LEFT_WIN]);
    release(&mut recorder, &[LEFT_WIN]);
    assert_eq!(recorder.presses(), 1, "押し続けた分は数えない");
    press(&mut recorder, &[LEFT_WIN, CAPS_LOCK]);
    assert_eq!(recorder.presses(), 3, "押し直しと、使えないキーは数える");
}

#[test]
fn shift_lifted_by_windows_is_not_registered() {
    let mut recorder = ChordRecorder::new(Vec::new());
    press(&mut recorder, &[LEFT_CTRL, LEFT_SHIFT]);
    // NumLock がオンのときの、テンキーの 1。Shift は、押さえたままなのに離したと届き、後で押し直したと届く。
    assert!(recorder.shift_lifted_by_windows(LEFT_SHIFT));
    press(&mut recorder, &[END]);
    release(&mut recorder, &[END]);
    press(&mut recorder, &[LEFT_SHIFT]);
    release(&mut recorder, &[LEFT_SHIFT, LEFT_CTRL]);
    assert_eq!(recorder.finished(), chord("ctrl+end"), "ほかのプログラムに届くのと同じ組み合わせ");
}

#[test]
fn next_key_clears_the_rejection() {
    let mut recorder = ChordRecorder::new(Vec::new());
    press(&mut recorder, &[HANKAKU_ZENKAKU]);
    assert!(recorder.rejected());
    press(&mut recorder, &[LEFT_WIN]);
    assert!(!recorder.rejected(), "Win が使えないように見えてしまう");
}

#[test]
fn unsupported_key_does_not_end_the_recording() {
    let mut recorder = ChordRecorder::new(Vec::new());
    press(&mut recorder, &[LEFT_WIN, RIGHT_ALT]);
    assert!(!recorder.rejected());
    // 半角/全角のように、離したことが届かないキーもある。
    press(&mut recorder, &[HANKAKU_ZENKAKU, CAPS_LOCK]);
    release(&mut recorder, &[CAPS_LOCK]);
    assert!(recorder.rejected());
    assert_eq!(recorder.recorded(), None);
    press(&mut recorder, &[R]);
    release(&mut recorder, &[R, RIGHT_ALT, LEFT_WIN]);
    assert_eq!(recorder.finished(), chord("win+alt+r"));
}
