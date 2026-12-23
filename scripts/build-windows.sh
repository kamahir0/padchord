#!/usr/bin/env bash
# dist/PadChord-Setup-<版>.exe を作る。出力先と、makensis に足す引数を渡せる（テスト用）。
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh

version="$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)"
target=x86_64-pc-windows-gnullvm
cargo build --quiet --release --target "$target" -p padchord-daemon -p padchord-settings
node scripts/licenses.mjs "target/$target/release/THIRD-PARTY-LICENSES.txt"

mkdir -p dist
out="${1:-$PWD/dist/PadChord-Setup-$version.exe}"
# makensis は、環境の文字コードが UTF-8 でないと日本語を読めない。
LC_ALL=en_US.UTF-8 makensis -V2 -WX -INPUTCHARSET UTF8 "-DVERSION=$version" "-DBIN=$PWD/target/$target/release" "-DOUT=$out" "${@:2}" installer/padchord.nsi
echo "$out"
