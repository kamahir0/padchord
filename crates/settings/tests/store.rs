use std::io::Read;
use std::path::PathBuf;

use padchord_core::{Button, Config};
use padchord_settings::{Loaded, SaveError, Store};

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("padchord-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        Folder(path)
    }

    fn file(&self) -> PathBuf {
        self.0.join("PadChord").join("config.toml")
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
    // 常駐が開いて読んでいる途中に保存しても、開いた側には前の中身がそのまま見える。
    let mut reading = std::fs::File::open(folder.file()).unwrap();
    config.bindings[1].button = Button::Y;
    store.save(&config).unwrap();
    let mut seen = String::new();
    reading.read_to_string(&mut seen).unwrap();
    assert_eq!(seen, Config::default().to_toml());
    assert_eq!(store.load(), Loaded { config, broken: false });
    assert_eq!(std::fs::read_dir(folder.0.join("PadChord")).unwrap().count(), 1);
}

#[test]
fn broken_settings_are_reported_not_overwritten() {
    let folder = Folder::new("broken");
    std::fs::create_dir_all(folder.0.join("PadChord")).unwrap();
    std::fs::write(folder.file(), "enabled = tr").unwrap();
    assert_eq!(Store::new(folder.file()).load(), Loaded { config: Config::default(), broken: true });
    assert_eq!(std::fs::read_to_string(folder.file()).unwrap(), "enabled = tr");
}

#[test]
fn conflicting_settings_are_not_written() {
    let folder = Folder::new("conflict");
    let store = Store::new(folder.file());
    let mut config = Config::default();
    config.bindings[2].button = config.bindings[1].button;
    assert_eq!(store.save(&config), Err(SaveError::DuplicateButton(Button::Rb)));
    assert!(!folder.file().exists());
}
