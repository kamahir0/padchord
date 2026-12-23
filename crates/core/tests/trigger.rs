use std::time::{Duration, Instant};

use padbar_core::{Action, Binding, Button, Config, Hold, PadSet, RawPad, Shortcut};

const LB: u16 = 0x0100;
const RB: u16 = 0x0200;
const BACK: u16 = 0x0020;
const GUIDE: u16 = 0x0400;

/// 16ミリ秒ごとに状態を流し込む、1台のパッド。
struct Pad {
    pads: PadSet,
    config: Config,
    now: Instant,
}

impl Pad {
    fn new(config: Config) -> Self {
        let mut pad = Pad { pads: PadSet::default(), config, now: Instant::now() };
        assert_eq!(pad.press(0), None);
        pad
    }

    fn send(&mut self, raw: RawPad) -> Option<Action> {
        self.now += Duration::from_millis(16);
        self.pads.poll(&self.config, self.now, |slot| (slot == 0).then_some(raw)).pop()
    }

    fn press(&mut self, buttons: u16) -> Option<Action> {
        self.send(RawPad { buttons, ..RawPad::default() })
    }

    fn pull_right(&mut self, buttons: u16, right_trigger: u8) -> Option<Action> {
        self.send(RawPad { buttons, right_trigger, ..RawPad::default() })
    }

    fn unplug(&mut self) {
        self.pads.poll(&self.config, self.now, |_| None);
        self.wait(1000);
    }

    fn wait(&mut self, millis: u64) {
        self.now += Duration::from_millis(millis);
    }
}

#[test]
fn default_chords_trigger_each_action() {
    let mut pad = Pad::new(Config::default());
    assert_eq!(pad.press(BACK), None);
    assert_eq!(pad.press(BACK | LB), Some(Action::Screenshot));
    assert_eq!(pad.press(BACK), None);
    assert_eq!(pad.press(BACK | RB), Some(Action::Record));
    assert_eq!(pad.press(BACK), None);
    assert_eq!(pad.pull_right(BACK, 255), Some(Action::Replay));
}

#[test]
fn chord_pressed_within_one_reading_counts() {
    let mut pad = Pad::new(Config::default());
    assert_eq!(pad.press(BACK | LB), Some(Action::Screenshot));
}

#[test]
fn guide_can_be_the_hold_button() {
    let mut pad = Pad::new(Config { hold: Hold::Guide, ..Config::default() });
    assert_eq!(pad.press(GUIDE), None);
    assert_eq!(pad.press(GUIDE | RB), Some(Action::Record));
    pad.press(0);
    pad.wait(1000);
    pad.press(BACK);
    assert_eq!(pad.press(BACK | RB), None);
}

#[test]
fn action_button_alone_does_nothing() {
    let mut pad = Pad::new(Config::default());
    assert_eq!(pad.press(LB), None);
    assert_eq!(pad.press(RB), None);
    assert_eq!(pad.pull_right(0, 255), None);
}

#[test]
fn hold_button_pressed_later_does_nothing() {
    let mut pad = Pad::new(Config::default());
    assert_eq!(pad.press(LB), None);
    assert_eq!(pad.press(LB | BACK), None);
}

#[test]
fn buttons_held_at_connection_do_nothing() {
    let mut pad = Pad::new(Config::default());
    pad.unplug();
    assert_eq!(pad.press(BACK | LB), None);
    assert_eq!(pad.press(BACK | LB), None);
    assert_eq!(pad.press(BACK), None);
    assert_eq!(pad.press(BACK | LB), Some(Action::Screenshot));
}

fn pressed(buttons: u16) -> Option<RawPad> {
    Some(RawPad { buttons, ..RawPad::default() })
}

#[test]
fn chords_do_not_span_pads() {
    let config = Config::default();
    let mut pads = PadSet::default();
    let now = Instant::now();
    let both = |first, second| move |slot| if slot == 0 { pressed(first) } else { pressed(second) };
    assert_eq!(pads.poll(&config, now, both(0, 0)), []);
    assert_eq!(pads.poll(&config, now, both(BACK, LB)), []);
    assert_eq!(pads.poll(&config, now, both(BACK | RB, LB)), [Action::Record]);
}

#[test]
fn mirrored_pad_fires_once() {
    let config = Config::default();
    let mut pads = PadSet::default();
    let now = Instant::now();
    pads.poll(&config, now, |_| pressed(0));
    // 写しのほうが少し遅れて届いても、1回と数える。
    assert_eq!(
        pads.poll(&config, now, |slot| pressed(if slot == 0 { BACK | RB } else { 0 })),
        [Action::Record]
    );
    assert_eq!(pads.poll(&config, now + Duration::from_millis(16), |_| pressed(BACK | RB)), []);
}

#[test]
fn empty_slots_are_read_rarely() {
    let config = Config::default();
    let mut pads = PadSet::default();
    let start = Instant::now();
    let mut reads = [0; 4];
    for frame in 0..125 {
        pads.poll(&config, start + Duration::from_millis(16 * frame), |slot| {
            reads[slot as usize] += 1;
            if slot == 1 { pressed(0) } else { None }
        });
    }
    assert_eq!(reads, [2, 125, 2, 2]);
    assert!(pads.is_connected());
}

#[test]
fn unplugged_pad_is_forgotten() {
    let config = Config::default();
    let mut pads = PadSet::default();
    let now = Instant::now();
    pads.poll(&config, now, |_| pressed(LB));
    pads.poll(&config, now, |_| None);
    assert!(!pads.is_connected());
    assert_eq!(pads.buttons().iter().count(), 0);
}

#[test]
fn fires_once_while_held() {
    let mut pad = Pad::new(Config::default());
    pad.press(BACK);
    assert_eq!(pad.press(BACK | RB), Some(Action::Record));
    for _ in 0..200 {
        assert_eq!(pad.press(BACK | RB), None);
    }
}

#[test]
fn bounce_does_not_toggle_recording_twice() {
    let mut pad = Pad::new(Config::default());
    pad.press(BACK);
    assert_eq!(pad.press(BACK | RB), Some(Action::Record));
    assert_eq!(pad.press(BACK), None);
    assert_eq!(pad.press(BACK | RB), None);
}

#[test]
fn fires_again_after_cooldown() {
    let mut pad = Pad::new(Config::default());
    pad.press(BACK);
    assert_eq!(pad.press(BACK | RB), Some(Action::Record));
    pad.press(BACK);
    pad.wait(300);
    assert_eq!(pad.press(BACK | RB), Some(Action::Record));
}

#[test]
fn trigger_wobble_counts_as_one_pull() {
    let mut pad = Pad::new(Config::default());
    pad.press(BACK);
    assert_eq!(pad.pull_right(BACK, 80), None);
    assert_eq!(pad.pull_right(BACK, 110), Some(Action::Replay));
    pad.wait(1000);
    assert_eq!(pad.pull_right(BACK, 80), None);
    assert_eq!(pad.pull_right(BACK, 110), None);
    assert_eq!(pad.pull_right(BACK, 30), None);
    assert_eq!(pad.pull_right(BACK, 110), Some(Action::Replay));
}

#[test]
fn disabled_settings_send_nothing() {
    let mut pad = Pad::new(Config { enabled: false, ..Config::default() });
    pad.press(BACK);
    assert_eq!(pad.press(BACK | LB), None);
}

#[test]
fn resuming_while_held_does_nothing() {
    let mut pad = Pad::new(Config { enabled: false, ..Config::default() });
    pad.press(BACK | LB);
    pad.config.enabled = true;
    assert_eq!(pad.press(BACK | LB), None);
}

#[test]
fn unassigned_action_never_fires() {
    let unassigned = Binding { button: None, shortcut: Shortcut::Standard };
    let mut pad = Pad::new(Config { replay: unassigned, ..Config::default() });
    pad.press(BACK);
    assert_eq!(pad.pull_right(BACK, 255), None);
}

#[test]
fn reports_buttons_being_pressed() {
    let mut pad = Pad::new(Config::default());
    pad.pull_right(BACK, 255);
    let pressed: Vec<_> = pad.pads.buttons().iter().collect();
    assert_eq!(pressed, [Button::Rt, Button::Back]);
}
