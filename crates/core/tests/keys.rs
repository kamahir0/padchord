use std::time::Duration;

use padbar_core::{Action, Key, KeyStep, Shortcut, key_steps};

fn every_sequence() -> Vec<Vec<KeyStep>> {
    let shortcuts = (1..=12).map(Shortcut::CtrlShiftF).chain([Shortcut::Standard]);
    shortcuts.flat_map(|shortcut| Action::ALL.map(|action| key_steps(action, shortcut))).collect()
}

#[test]
fn standard_shortcuts_match_game_bar() {
    let downs = |action| -> Vec<Key> {
        key_steps(action, Shortcut::Standard)
            .into_iter()
            .filter_map(|step| if let KeyStep::Down(key) = step { Some(key) } else { None })
            .collect()
    };
    assert_eq!(downs(Action::Screenshot), [Key::Win, Key::Alt, Key::PrintScreen]);
    assert_eq!(downs(Action::Record), [Key::Win, Key::Alt, Key::R]);
    assert_eq!(downs(Action::Replay), [Key::Win, Key::Alt, Key::G]);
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
