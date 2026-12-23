//! 管理者権限で動く唯一の部分。パッドを読み、決められたキーを送る。ほかのことはしない。
#![windows_subsystem = "windows"]

#[cfg(windows)]
mod keyboard;
#[cfg(windows)]
mod service;

#[cfg(windows)]
fn main() {
    service::run();
}

#[cfg(not(windows))]
fn main() {
    eprintln!("Windows 専用です");
    std::process::exit(1);
}
