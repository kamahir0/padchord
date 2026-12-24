#!/usr/bin/env bash
# Windows 用にビルドした本物の exe を Wine の上で動かして確かめる。テストの名前を渡すと、それだけを動かす。
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh
source scripts/wine-prefix.sh

x86_64-w64-mingw32-clang -shared -O1 -static tests/fake-xinput/xinput1_4.c tests/fake-xinput/xinput1_4.def \
  -o "$WINEPREFIX/drive_c/windows/system32/xinput1_4.dll"
PADCHORD_ELEVATE="$PWD/target/elevate.exe"
x86_64-w64-mingw32-windres -I tests/elevate tests/elevate/elevate.rc -o target/elevate.o
x86_64-w64-mingw32-clang -municode -O1 -static tests/elevate/elevate.c target/elevate.o -o "$PADCHORD_ELEVATE"
export PADCHORD_ELEVATE
export WINEDLLOVERRIDES="xinput1_4=n"
export CARGO_TARGET_X86_64_PC_WINDOWS_GNULLVM_RUNNER="$PWD/scripts/wine-runner.sh"
ran="$(mktemp)"
trap 'rm -f "$ran"' EXIT
cargo test --quiet --target x86_64-pc-windows-gnullvm -p padchord-daemon -p padchord-win --test windows --test capture -- "$@" | tee "$ran"
# 1件も動かなかったのに、通ったことにしない。
grep -qE '^(ok|FAIL) ' "$ran" || { echo "テストが1件も動いていない"; exit 1; }
