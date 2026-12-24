use std::time::{Duration, Instant};

use padchord_core::{Binding, Button, Chord, Config, Hold, PadSet, RawPad};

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

    fn send(&mut self, raw: RawPad) -> Option<Button> {
        self.now += Duration::from_millis(16);
        self.pads
            .poll(&self.config, self.now, |slot| (slot == 0).then_some(raw))
            .pop()
            .map(|fired| fired.button)
    }

    fn press(&mut self, buttons: u16) -> Option<Button> {
        self.send(RawPad { buttons, ..RawPad::default() })
    }

    fn pull_right(&mut self, buttons: u16, right_trigger: u8) -> Option<Button> {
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
    assert_eq!(pad.press(BACK | LB), Some(Button::Lb));
    assert_eq!(pad.press(BACK), None);
    assert_eq!(pad.press(BACK | RB), Some(Button::Rb));
    assert_eq!(pad.press(BACK), None);
    assert_eq!(pad.pull_right(BACK, 255), Some(Button::Rt));
}

#[test]
fn chord_pressed_within_one_reading_counts() {
    let mut pad = Pad::new(Config::default());
    assert_eq!(pad.press(BACK | LB), Some(Button::Lb));
}

#[test]
fn guide_can_be_the_hold_button() {
    let mut pad = Pad::new(Config { hold: Hold::Guide, ..Config::default() });
    assert_eq!(pad.press(GUIDE), None);
    assert_eq!(pad.press(GUIDE | RB), Some(Button::Rb));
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
    assert_eq!(pad.press(BACK | LB), Some(Button::Lb));
}

#[test]
fn trigger_half_pulled_at_connection_does_nothing() {
    let mut pad = Pad::new(Config::default());
    pad.unplug();
    assert_eq!(pad.pull_right(BACK, 90), None);
    assert_eq!(pad.pull_right(BACK, 110), None);
    assert_eq!(pad.pull_right(BACK, 30), None);
    assert_eq!(pad.pull_right(BACK, 110), Some(Button::Rt));
}

fn buttons(fired: Vec<Binding>) -> Vec<Button> {
    fired.into_iter().map(|binding| binding.button).collect()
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
    assert_eq!(buttons(pads.poll(&config, now, both(BACK | RB, LB))), [Button::Rb]);
}

#[test]
fn mirrored_pad_fires_once() {
    let config = Config::default();
    let mut pads = PadSet::default();
    let now = Instant::now();
    pads.poll(&config, now, |_| pressed(0));
    // 写しのほうが少し遅れて届いても、1回と数える。
    assert_eq!(
        buttons(pads.poll(&config, now, |slot| pressed(if slot == 0 { BACK | RB } else { 0 }))),
        [Button::Rb]
    );
    assert_eq!(pads.poll(&config, now + Duration::from_millis(16), |_| pressed(BACK | RB)), []);
}

#[test]
fn empty_slots_are_read_rarely() {
    let config = Config::default();
    let mut pads = PadSet::default();
    let start = Instant::now();
    let mut reads = [0; 4];
    for frame in 0..250 {
        pads.poll(&config, start + Duration::from_millis(16 * frame), |slot| {
            reads[slot as usize] += 1;
            if slot == 1 { pressed(0) } else { None }
        });
    }
    assert_eq!(reads, [2, 250, 2, 2]);
    assert!(pads.is_connected());
}

#[test]
fn empty_slots_are_read_once_a_second_without_pads() {
    let config = Config::default();
    let mut pads = PadSet::default();
    let start = Instant::now();
    let mut reads = 0;
    for step in 0..40 {
        pads.poll(&config, start + Duration::from_millis(250 * step), |_| {
            reads += 1;
            None
        });
    }
    assert_eq!(reads, 4 * 10);
}

#[test]
fn dropped_pad_is_found_within_a_second_beside_another() {
    let config = Config::default();
    let mut pads = PadSet::default();
    let start = Instant::now();
    let mut found = |millis, dropped: bool| {
        pads.poll(&config, start + Duration::from_millis(millis), |slot| match slot {
            0 => pressed(0),
            1 if !dropped => pressed(LB),
            _ => None,
        });
        pads.buttons().contains(Button::Lb)
    };
    assert!(found(0, false));
    assert!(!found(100, true));
    assert!(found(1100, false));
}

#[test]
fn reconnected_pad_is_found_within_a_second() {
    let config = Config::default();
    let mut pads = PadSet::default();
    let start = Instant::now();
    pads.poll(&config, start, |slot| if slot == 0 { pressed(0) } else { None });
    let mut moved =
        |millis| {
            pads.poll(&config, start + Duration::from_millis(millis), |slot| {
                if slot == 1 { pressed(0) } else { None }
            });
            pads.is_connected()
        };
    assert!(!moved(500));
    assert!(moved(1000));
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
    assert_eq!(pad.press(BACK | RB), Some(Button::Rb));
    for _ in 0..200 {
        assert_eq!(pad.press(BACK | RB), None);
    }
}

#[test]
fn bounce_does_not_toggle_recording_twice() {
    let mut pad = Pad::new(Config::default());
    pad.press(BACK);
    assert_eq!(pad.press(BACK | RB), Some(Button::Rb));
    assert_eq!(pad.press(BACK), None);
    assert_eq!(pad.press(BACK | RB), None);
}

#[test]
fn fires_again_after_cooldown() {
    let mut pad = Pad::new(Config::default());
    pad.press(BACK);
    assert_eq!(pad.press(BACK | RB), Some(Button::Rb));
    pad.press(BACK);
    pad.wait(300);
    assert_eq!(pad.press(BACK | RB), Some(Button::Rb));
}

#[test]
fn trigger_wobble_counts_as_one_pull() {
    let mut pad = Pad::new(Config::default());
    pad.press(BACK);
    assert_eq!(pad.pull_right(BACK, 80), None);
    assert_eq!(pad.pull_right(BACK, 110), Some(Button::Rt));
    pad.wait(1000);
    assert_eq!(pad.pull_right(BACK, 80), None);
    assert_eq!(pad.pull_right(BACK, 110), None);
    assert_eq!(pad.pull_right(BACK, 30), None);
    assert_eq!(pad.pull_right(BACK, 110), Some(Button::Rt));
}

#[test]
fn disabled_settings_send_nothing() {
    let mut pad = Pad::new(Config { enabled: false, ..Config::default() });
    pad.press(BACK);
    assert_eq!(pad.press(BACK | LB), None);
}

#[test]
fn resuming_while_held_does_nothing() {
    // 使っている途中で止める。最初から止めておくと、つながった直後の扱いに隠れて、壊れても気づけない。
    let mut pad = Pad::new(Config::default());
    pad.config.enabled = false;
    pad.press(BACK | LB);
    pad.config.enabled = true;
    assert_eq!(pad.press(BACK | LB), None);
}

#[test]
fn removed_binding_never_fires() {
    let mut config = Config::default();
    config.bindings.retain(|binding| binding.button != Button::Rt);
    let mut pad = Pad::new(config);
    pad.press(BACK);
    assert_eq!(pad.pull_right(BACK, 255), None);
}

#[test]
fn added_binding_sends_its_own_keys() {
    let added = Binding { button: Button::X, keys: Chord::parse("ctrl+shift+f12").unwrap() };
    let mut config = Config::default();
    config.bindings.push(added);
    let mut pads = PadSet::default();
    let now = Instant::now();
    pads.poll(&config, now, |_| pressed(BACK));
    assert_eq!(pads.poll(&config, now, |_| pressed(BACK | 0x4000)), [added]);
}

#[test]
fn reports_buttons_being_pressed() {
    let mut pad = Pad::new(Config::default());
    pad.pull_right(BACK, 255);
    let pressed: Vec<_> = pad.pads.buttons().iter().collect();
    assert_eq!(pressed, [Button::Rt, Button::Back]);
}
