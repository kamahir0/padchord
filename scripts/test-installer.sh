#!/usr/bin/env bash
# インストーラーを組み立て、Wine の上で導入・更新・削除を確かめる。
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh
source scripts/wine-prefix.sh

PADCHORD_SETUP="$(./scripts/build-windows.sh)"
# 別のアカウントで許可された状況を作れないので、サインイン中の利用者を偽ったものも作る。
PADCHORD_OTHER_ACCOUNT_SETUP="$(./scripts/build-windows.sh "$PWD/target/other-account-setup.exe" -DTEST_DESKTOP_SID=S-1-5-21-1-2-3-1001)"
PADCHORD_FAKE_SCHTASKS="$PWD/target/fake-schtasks.exe"
x86_64-w64-mingw32-clang -municode -O1 -static tests/fake-schtasks/schtasks.c -o "$PADCHORD_FAKE_SCHTASKS"
export PADCHORD_SETUP PADCHORD_OTHER_ACCOUNT_SETUP PADCHORD_FAKE_SCHTASKS
node --test --test-reporter=spec installer/tests/*.test.mjs
