use padchord_core::{Binding, Button, Chord, Config, ConfigError, MAX_CONFIG_BYTES};

fn with_keys(keys: &str) -> Result<Config, ConfigError> {
    Config::parse(&Config::default().to_toml().replacen("win+alt+printscreen", keys, 1))
}

#[test]
fn saved_settings_are_read_back() {
    let mut config = Config::default();
    config.bindings[1].button = Button::Y;
    config.bindings.remove(2);
    config.bindings.push(Binding { button: Button::X, keys: Chord::parse("ctrl+shift+f12").unwrap() });
    assert_eq!(Config::parse(&config.to_toml()), Ok(config));
}

#[test]
fn only_single_chords_are_accepted() {
    for accepted in ["f12", "ctrl+shift+a", "win+ctrl+alt+shift+oem_3", "alt+f9"] {
        let keys = with_keys(accepted).unwrap().bindings[0].keys;
        assert_eq!(String::from(keys), accepted);
    }
    for rejected in ["", "win", "win+", "a+b", "ctrl+ctrl+a", "abc", "ctrl+a, ctrl+b", "f25", "capslock"] {
        assert_eq!(with_keys(rejected), Err(ConfigError::Malformed), "{rejected}");
    }
    let listed = Config::default().to_toml().replace("\"win+alt+r\"", "[\"win+r\", \"enter\"]");
    assert_eq!(Config::parse(&listed), Err(ConfigError::Malformed));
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
    config.bindings[2].button = config.bindings[0].button;
    let expected = Err(ConfigError::DuplicateButton(Button::Lb));
    assert_eq!(config.validate(), expected);
    assert_eq!(Config::parse(&config.to_toml()).map(|_| ()), expected);
}

#[test]
fn every_binding_can_be_removed() {
    let config = Config { bindings: Vec::new(), ..Config::default() };
    assert_eq!(Config::parse(&config.to_toml()), Ok(config));
}

#[test]
fn hold_buttons_cannot_be_action_buttons() {
    for button in [Button::Back, Button::Guide] {
        let mut config = Config::default();
        config.bindings[1].button = button;
        assert_eq!(config.validate(), Err(ConfigError::ReservedButton(button)));
    }
}
