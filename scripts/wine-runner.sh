#!/usr/bin/env bash
# cargo test から呼ばれ、Windows 用のテストを Wine の上で1件ずつ別のプロセスとして動かす。
# 1つのプロセスでホットキーの登録を繰り返すと、wineserver（11.23）が落ちて止まるため。
set -uo pipefail
exe="$1"
out="$(mktemp)"
trap 'rm -f "$out"' EXIT

# 秒数を超えたら打ち切る。出力は $out に残す。
# パイプで受けると、裏に残る Wine のプロセスが閉じるまで毎回数秒待たされる。
run() {
  perl -e 'alarm shift; exec @ARGV' "$1" "$WINE" "$exe" "${@:2}" >"$out" 2>&1 </dev/null
}

run 60 --list
names="$(tr -d '\r' <"$out" | sed -n 's/: test$//p')"
[ -n "$names" ] || { echo "テストが見つからない"; cat "$out"; exit 1; }

failed=0
for name in $names; do
  if run 30 --exact "$name" --nocapture; then
    echo "ok   $name"
  else
    echo "FAIL $name"
    grep -avE 'VK_|mvk|Vulkan|GPU|Metal|vendorID|deviceID|pipelineCache' "$out"
    failed=1
  fi
done
exit "$failed"
