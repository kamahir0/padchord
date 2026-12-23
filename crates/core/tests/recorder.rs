use padchord_core::{Chord, ChordRecorder, Recorded};

const ENTER: u8 = 0x0D;
const ESCAPE: u8 = 0x1B;
const CAPS_LOCK: u8 = 0x14;
const HANKAKU_ZENKAKU: u8 = 0xF3;
const LEFT_WIN: u8 = 0x5B;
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
fn modifiers_alone_are_not_recorded() {
    let mut recorder = ChordRecorder::new(Vec::new());
    press(&mut recorder, &[LEFT_WIN]);
    release(&mut recorder, &[LEFT_WIN]);
    assert_eq!(recorder.finished(), None);
    press(&mut recorder, &[R]);
    release(&mut recorder, &[R]);
    assert_eq!(recorder.finished(), chord("r"));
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
