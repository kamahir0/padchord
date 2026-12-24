#!/usr/bin/env bash
# cargo test から呼ばれ、Windows 用のテストを Wine の上で1件ずつ別のプロセスとして動かす。
# テストの名前を渡すと、それだけを動かす。この exe になければ何もしない。
# 1つのプロセスでホットキーの登録を繰り返すと、wineserver（11.23）が落ちて止まるため。
set -uo pipefail
exe="$1"
only="${2:-}"
[[ "$only" == -* ]] && only= # cargo test --quiet は、名前の代わりに --quiet を渡してくる
out="$(mktemp)"
trap 'rm -f "$out"' EXIT

# 常駐は管理者権限でしか動かないので、テストも管理者権限で動かす。
# 名前が unelevated_ で始まるものだけは、通常権限で動かす。
#
# 秒数を超えたら打ち切る。出力は $out に残す。
# パイプで受けると、裏に残る Wine のプロセスが閉じるまで毎回数秒待たされる。
run() {
  local elevate="$PADCHORD_ELEVATE"
  [[ "$*" == *unelevated_* ]] && elevate=
  perl -e 'alarm shift; exec @ARGV' "$1" "$WINE" ${elevate:+"$elevate"} "$exe" "${@:2}" >"$out" 2>&1 </dev/null
}

run 60 --list
names="$(tr -d '\r' <"$out" | sed -n 's/: test$//p')"
[ -n "$names" ] || { echo "テストが見つからない"; cat "$out"; exit 1; }

failed=0
for name in $names; do
  [[ -z "$only" || "$name" == "$only" ]] || continue
  if run 30 --exact "$name" --nocapture; then
    echo "ok   $name"
  else
    echo "FAIL $name"
    grep -avE 'VK_|mvk|Vulkan|GPU|Metal|vendorID|deviceID|pipelineCache' "$out"
    failed=1
  fi
done
exit "$failed"
