use std::time::Duration;

use padchord_core::{Chord, Config, Key, KeyStep, key_steps};

/// 送れるキーのすべてを、修飾キーなしと全部ありの両方で。
fn every_sequence() -> Vec<Vec<KeyStep>> {
    let keys = (0..=u8::MAX).filter_map(Key::new);
    keys.flat_map(|key| [false, true].map(|on| Chord { win: on, ctrl: on, alt: on, shift: on, key }))
        .map(key_steps)
        .collect()
}

#[test]
fn default_keys_match_game_bar() {
    let downs: Vec<Vec<u8>> = Config::default()
        .bindings
        .iter()
        .map(|binding| {
            key_steps(binding.keys)
                .into_iter()
                .filter_map(|step| if let KeyStep::Down(key) = step { Some(key.code()) } else { None })
                .collect()
        })
        .collect();
    // 左 Win、左 Alt と、PrtScn・R・G。
    assert_eq!(downs, [[0x5B, 0xA4, 0x2C], [0x5B, 0xA4, 0x52], [0x5B, 0xA4, 0x47]]);
}

#[test]
fn every_key_name_is_read_back() {
    for key in (0..=u8::MAX).filter_map(Key::new) {
        let chord = Chord { win: false, ctrl: true, alt: false, shift: false, key };
        assert_eq!(Chord::parse(&String::from(chord)), Some(chord));
    }
}

#[test]
fn every_pressed_key_is_released_in_reverse() {
    for steps in every_sequence() {
        let mut held = Vec::new();
        for step in steps {
            match step {
                KeyStep::Down(key) => held.push(key),
                KeyStep::Up(key) => assert_eq!(held.pop(), Some(key)),
                KeyStep::Wait(_) => {}
            }
        }
        assert_eq!(held, []);
    }
}

#[test]
fn keys_are_held_before_release() {
    for steps in every_sequence() {
        let first_up = steps.iter().position(|step| matches!(step, KeyStep::Up(_))).unwrap();
        let KeyStep::Wait(held) = steps[first_up - 1] else { panic!("離す直前に待っていない") };
        assert!(held >= Duration::from_millis(30));
        assert!(steps[..first_up - 1].iter().all(|step| matches!(step, KeyStep::Down(_))));
    }
}
