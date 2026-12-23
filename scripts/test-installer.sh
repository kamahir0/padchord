#!/usr/bin/env bash
# インストーラーを組み立て、Wine の上で導入・更新・削除を確かめる。
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh
source scripts/wine-prefix.sh

PADBAR_SETUP="$(./scripts/build-windows.sh)"
PADBAR_FAKE_SCHTASKS="$PWD/target/fake-schtasks.exe"
x86_64-w64-mingw32-clang -municode -O1 -static tests/fake-schtasks/schtasks.c -o "$PADBAR_FAKE_SCHTASKS"
export PADBAR_SETUP PADBAR_FAKE_SCHTASKS
node --test installer/tests/*.test.mjs
