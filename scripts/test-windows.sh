#!/usr/bin/env bash
# Windows 用にビルドした本物の exe を Wine の上で動かして確かめる。
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh

source scripts/wine-prefix.sh

x86_64-w64-mingw32-clang -shared -O1 -static tests/fake-xinput/xinput1_4.c tests/fake-xinput/xinput1_4.def \
  -o "$WINEPREFIX/drive_c/windows/system32/xinput1_4.dll"
export WINEDLLOVERRIDES="xinput1_4=n"
export CARGO_TARGET_X86_64_PC_WINDOWS_GNULLVM_RUNNER="$PWD/scripts/wine-runner.sh"
cargo test --quiet --target x86_64-pc-windows-gnullvm -p padbar-daemon --test windows
