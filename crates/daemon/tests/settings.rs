use std::path::PathBuf;
use std::time::{Duration, SystemTime};

use padchord_core::{Button, Config, ConfigError, MAX_CONFIG_BYTES};
use padchord_daemon::{Log, Reload, Settings};

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("padchord-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        Folder(path)
    }

    /// 保存のたびに更新時刻が進むようにして書く。
    fn write(&self, text: &str, age: u64) -> PathBuf {
        let path = self.0.join("config.toml");
        std::fs::write(&path, text).unwrap();
        let file = std::fs::File::options().write(true).open(&path).unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(age)).unwrap();
        path
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn record_on(button: Button) -> Config {
    let mut config = Config::default();
    config.bindings[1].button = button;
    config
}

#[test]
fn missing_settings_mean_defaults() {
    let folder = Folder::new("missing");
    let mut settings = Settings::new(folder.0.join("config.toml"));
    assert_eq!(settings.reload(), Reload::Applied);
    assert_eq!(settings.current(), &Config::default());
    assert_eq!(settings.reload(), Reload::Unchanged);
}

#[test]
fn changed_file_is_applied_once() {
    let folder = Folder::new("changed");
    let mut settings = Settings::new(folder.write(&record_on(Button::Y).to_toml(), 20));
    assert_eq!(settings.reload(), Reload::Applied);
    assert_eq!(settings.reload(), Reload::Unchanged);
    // 長さが同じでも、更新時刻で変化に気づく。
    folder.write(&record_on(Button::X).to_toml(), 10);
    assert_eq!(settings.reload(), Reload::Applied);
    assert_eq!(settings.current(), &record_on(Button::X));
}

#[test]
fn broken_settings_keep_the_last_good_ones() {
    let folder = Folder::new("broken");
    let mut settings = Settings::new(folder.write(&record_on(Button::Y).to_toml(), 20));
    settings.reload();
    folder.write("enabled = tr", 10);
    assert_eq!(settings.reload(), Reload::Rejected(ConfigError::Malformed));
    assert_eq!(settings.reload(), Reload::Unchanged);
    assert_eq!(settings.current(), &record_on(Button::Y));
}

#[test]
fn oversized_file_is_not_read() {
    let folder = Folder::new("oversized");
    let mut settings = Settings::new(folder.write(&"#".repeat(MAX_CONFIG_BYTES as usize + 1), 10));
    assert_eq!(settings.reload(), Reload::Rejected(ConfigError::TooLarge));
}

#[test]
fn log_starts_over_when_it_grows_too_large() {
    let folder = Folder::new("log");
    let path = folder.0.join("padchord.log");
    let log = Log::new(path.clone(), || "時刻".into());
    log.write("最初");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "時刻 最初\n");
    std::fs::write(&path, "x".repeat(300 * 1024)).unwrap();
    log.write("次");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "時刻 次\n");
}
