use std::path::PathBuf;

use padbar_core::{Action, Button, Config};
use padbar_settings::{Loaded, SaveError, Store};

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("padbar-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        Folder(path)
    }

    fn file(&self) -> PathBuf {
        self.0.join("PadBar").join("config.toml")
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn first_run_shows_defaults_without_warning() {
    let folder = Folder::new("first");
    assert_eq!(Store::new(folder.file()).load(), Loaded { config: Config::default(), broken: false });
    assert!(!folder.file().exists());
}

#[test]
fn saving_leaves_only_the_finished_file() {
    let folder = Folder::new("save");
    let store = Store::new(folder.file());
    let mut config = Config::default();
    store.save(&config).unwrap();
    config.record.button = Some(Button::Y);
    store.save(&config).unwrap();
    assert_eq!(store.load(), Loaded { config, broken: false });
    assert_eq!(std::fs::read_dir(folder.0.join("PadBar")).unwrap().count(), 1);
}

#[test]
fn broken_settings_are_reported_not_overwritten() {
    let folder = Folder::new("broken");
    std::fs::create_dir_all(folder.0.join("PadBar")).unwrap();
    std::fs::write(folder.file(), "enabled = tr").unwrap();
    assert_eq!(Store::new(folder.file()).load(), Loaded { config: Config::default(), broken: true });
    assert_eq!(std::fs::read_to_string(folder.file()).unwrap(), "enabled = tr");
}

#[test]
fn conflicting_settings_are_not_written() {
    let folder = Folder::new("conflict");
    let store = Store::new(folder.file());
    let mut config = Config::default();
    config.replay.button = config.record.button;
    assert_eq!(store.save(&config), Err(SaveError::DuplicateButton(Action::Record, Action::Replay)));
    assert!(!folder.file().exists());
}
