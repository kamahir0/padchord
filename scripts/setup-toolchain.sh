#!/usr/bin/env bash
# Windows 向けビルドに要る道具を .toolchain/ に閉じ込めて用意する。
# Mac 本体には何も入れない。不要になったら .toolchain/ を消すだけでよい。
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
tc="$root/.toolchain"
dl="$tc/downloads"
mkdir -p "$dl"

RUST_VERSION=1.95.0
RUST_TARGET=x86_64-pc-windows-gnullvm

# name url sha256 [curl の追加引数...]
fetch() {
  local out="$dl/$1" url="$2" sha="$3"
  shift 3
  if ! echo "$sha  $out" | shasum -a 256 -c - >/dev/null 2>&1; then
    echo "取得中: $(basename "$out")"
    curl -fsSL --retry 3 "$@" -o "$out" "$url"
    echo "$sha  $out" | shasum -a 256 -c - >/dev/null
  fi
}

unpack() {
  local archive="$dl/$1" dest="$tc/$2"
  [ -d "$dest" ] && return
  mkdir -p "$dest.tmp"
  tar -xf "$archive" -C "$dest.tmp" --strip-components="$3"
  mv "$dest.tmp" "$dest"
}

export RUSTUP_HOME="$tc/rustup" CARGO_HOME="$tc/cargo"
if [ ! -x "$CARGO_HOME/bin/cargo" ]; then
  rustup_url=https://static.rust-lang.org/rustup/archive/1.29.4/aarch64-apple-darwin/rustup-init
  fetch rustup-init "$rustup_url" "$(curl -fsSL "$rustup_url.sha256" | cut -d' ' -f1)"
  chmod +x "$dl/rustup-init"
  RUSTUP_INIT_SKIP_PATH_CHECK=yes "$dl/rustup-init" -y --no-modify-path \
    --profile minimal --component clippy --component rustfmt \
    --default-toolchain "$RUST_VERSION" --target "$RUST_TARGET"
fi

fetch llvm-mingw.tar.xz \
  https://github.com/mstorsjo/llvm-mingw/releases/download/20261215/llvm-mingw-20261215-ucrt-macos-universal.tar.xz \
  b4351e7d29b9b0a706802a29e9006b0c617e06608d8d781d521d463c783bf46c
unpack llvm-mingw.tar.xz llvm-mingw 1

fetch makensis.tar.gz \
  https://ghcr.io/v2/homebrew/core/makensis/blobs/sha256:e7c507dc02c50a630db44948fc68ff4dea7c2bae64592d96d134952c2624ddc1 \
  e7c507dc02c50a630db44948fc68ff4dea7c2bae64592d96d134952c2624ddc1 \
  -H 'Authorization: Bearer QQ=='
unpack makensis.tar.gz makensis 2

# Windows 実機がない環境で exe を動かして確かめるために使う。
if [ "${SKIP_WINE:-0}" != 1 ]; then
  fetch wine.tar.xz \
    https://github.com/Gcenx/macOS_Wine_builds/releases/download/11.23/wine-devel-11.23-macos-x64.tar.xz \
    65b8b5c9a3efce2c9048e3f1210d2e16800266fd641b4ed608a74332fad23a40
  unpack wine.tar.xz wine 1
fi

echo "準備完了: $tc"
