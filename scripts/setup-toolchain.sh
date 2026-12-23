#!/usr/bin/env bash
# Windows 向けビルドに要る道具を .toolchain/ に閉じ込めて用意する。
# PC 本体には何も入れない。不要になったら .toolchain/ を消すだけでよい。
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
tc="$root/.toolchain"
dl="$tc/downloads"
mkdir -p "$dl"

RUST_VERSION=1.95.0
RUST_TARGET=x86_64-pc-windows-gnullvm
LLVM_MINGW=https://github.com/mstorsjo/llvm-mingw/releases/download/20261215/llvm-mingw-20261215-ucrt

# 手元の Mac と CI の Linux で、同じ版の道具を使う。
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)
    rust_host=aarch64-apple-darwin
    llvm_mingw_url="$LLVM_MINGW-macos-universal.tar.xz"
    llvm_mingw_sha=b4351e7d29b9b0a706802a29e9006b0c617e06608d8d781d521d463c783bf46c
    makensis_sha=e7c507dc02c50a630db44948fc68ff4dea7c2bae64592d96d134952c2624ddc1
    wine_url=https://github.com/Gcenx/macOS_Wine_builds/releases/download/11.23/wine-devel-11.23-macos-x64.tar.xz
    wine_sha=65b8b5c9a3efce2c9048e3f1210d2e16800266fd641b4ed608a74332fad23a40
    ;;
  Linux-x86_64)
    rust_host=x86_64-unknown-linux-gnu
    llvm_mingw_url="$LLVM_MINGW-ubuntu-22.04-x86_64.tar.xz"
    llvm_mingw_sha=7f4e94c4c3a22644d55d161c15c3c0cb4aae2373a83af87e460bb8c0af7058be
    makensis_sha=ffa86d93e3affc4cb033d75d66c7cc4369664850928ccf518c665e6669a0ad6a
    wine_url=https://github.com/Kron4ek/Wine-Builds/releases/download/11.23/wine-11.23-amd64-wow64.tar.xz
    wine_sha=9f5cda8a0f5f8ca0e08337fd133952ae49f0eddf9f63a6879ccec47cdfcc294d
    ;;
  *)
    echo "この PC では組み立てられない。Apple シリコンの Mac か、x86_64 の Linux を使う" >&2
    exit 1
    ;;
esac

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
  rustup_url=https://static.rust-lang.org/rustup/archive/1.29.4/$rust_host/rustup-init
  fetch rustup-init "$rustup_url" "$(curl -fsSL "$rustup_url.sha256" | cut -d' ' -f1)"
  chmod +x "$dl/rustup-init"
  RUSTUP_INIT_SKIP_PATH_CHECK=yes "$dl/rustup-init" -y --no-modify-path \
    --profile minimal --component clippy --component rustfmt \
    --default-toolchain "$RUST_VERSION" --target "$RUST_TARGET"
fi

fetch llvm-mingw.tar.xz "$llvm_mingw_url" "$llvm_mingw_sha"
unpack llvm-mingw.tar.xz llvm-mingw 1

fetch makensis.tar.gz "https://ghcr.io/v2/homebrew/core/makensis/blobs/sha256:$makensis_sha" "$makensis_sha" \
  -H 'Authorization: Bearer QQ=='
unpack makensis.tar.gz makensis 2

# Windows 実機がない環境で exe を動かして確かめるために使う。
if [ "${SKIP_WINE:-0}" != 1 ]; then
  fetch wine.tar.xz "$wine_url" "$wine_sha"
  unpack wine.tar.xz wine 1
fi

echo "準備完了: $tc"
