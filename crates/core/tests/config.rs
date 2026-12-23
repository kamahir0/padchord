use padbar_core::{Action, Button, Config, ConfigError, MAX_CONFIG_BYTES, Shortcut};

fn with_shortcut(shortcut: &str) -> Result<Config, ConfigError> {
    Config::parse(&Config::default().to_toml().replacen("standard", shortcut, 1))
}

#[test]
fn saved_settings_are_read_back() {
    let mut config = Config::default();
    config.record.button = Some(Button::Y);
    config.record.shortcut = Shortcut::CtrlShiftF(12);
    config.replay.button = None;
    assert_eq!(Config::parse(&config.to_toml()), Ok(config));
}

#[test]
fn only_listed_shortcuts_are_accepted() {
    assert_eq!(with_shortcut("ctrl+shift+f12").unwrap().screenshot.shortcut, Shortcut::CtrlShiftF(12));
    for rejected in ["win+r", "ctrl+shift+a", "ctrl+shift+f0", "ctrl+shift+f13", "ctrl+shift+f012", "f1", ""]
    {
        assert_eq!(with_shortcut(rejected), Err(ConfigError::Malformed), "{rejected}");
    }
}

#[test]
fn unknown_settings_are_rejected() {
    let text = Config::default().to_toml();
    assert_eq!(Config::parse(&format!("command = \"calc.exe\"\n{text}")), Err(ConfigError::Malformed));
    assert_eq!(Config::parse(&format!("{text}run = \"calc.exe\"\n")), Err(ConfigError::Malformed));
}

#[test]
fn oversized_settings_are_rejected() {
    let padding = "#".repeat(MAX_CONFIG_BYTES as usize);
    assert_eq!(
        Config::parse(&format!("{}{padding}", Config::default().to_toml())),
        Err(ConfigError::TooLarge)
    );
}

#[test]
fn duplicate_buttons_are_rejected() {
    let mut config = Config::default();
    config.replay.button = config.screenshot.button;
    let expected = Err(ConfigError::DuplicateButton(Action::Screenshot, Action::Replay));
    assert_eq!(config.validate(), expected);
    assert_eq!(Config::parse(&config.to_toml()).map(|_| ()), expected);
}

#[test]
fn unused_actions_do_not_conflict() {
    let mut config = Config::default();
    config.screenshot.button = None;
    config.replay.button = None;
    assert_eq!(config.validate(), Ok(()));
}

#[test]
fn duplicate_custom_shortcuts_are_rejected() {
    let mut config = Config::default();
    config.screenshot.shortcut = Shortcut::CtrlShiftF(9);
    config.record.shortcut = Shortcut::CtrlShiftF(9);
    assert_eq!(config.validate(), Err(ConfigError::DuplicateShortcut(Action::Screenshot, Action::Record)));
}

#[test]
fn hold_buttons_cannot_be_action_buttons() {
    for button in [Button::Back, Button::Guide] {
        let mut config = Config::default();
        config.record.button = Some(button);
        assert_eq!(config.validate(), Err(ConfigError::ReservedButton(Action::Record)));
    }
}
