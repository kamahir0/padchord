# .toolchain/ の道具を使うための環境変数。`source scripts/env.sh` で読み込む。
_tc="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")/.." && pwd)/.toolchain"
export RUSTUP_HOME="$_tc/rustup" CARGO_HOME="$_tc/cargo"
# llvm-mingw は最後に置く。先に置くと、この PC 用のビルドまでその clang を使ってしまう。
export PATH="$_tc/cargo/bin:$PATH:$_tc/makensis/bin:$_tc/llvm-mingw/bin"
export NSISDIR="$_tc/makensis/share/nsis"
export WINEPREFIX="$_tc/wineprefix" WINEDEBUG="${WINEDEBUG:--all}"
export WINE="$_tc/wine/bin/wine"
[ -d "$_tc/wine/Contents" ] && WINE="$_tc/wine/Contents/Resources/wine/bin/wine" # Mac 用は .app の形をしている
unset _tc
