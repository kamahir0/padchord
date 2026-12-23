# Wine の環境がなければ作る。`source` で読み込む。
if [ ! -d "$WINEPREFIX" ]; then
  # mscoree と mshtml を外すのは、.NET やブラウザの部品を入れるかを尋ねる窓が出て、押されるまで止まるため。
  WINEDLLOVERRIDES="mscoree=;mshtml=" "$WINE" wineboot -i >/dev/null 2>&1
  # 画面を出さない設定にして、作業中の Mac に窓が現れないようにする。
  "$WINE" reg add 'HKCU\Software\Wine\Drivers' /v Graphics /d null /f >/dev/null 2>&1
  "$(dirname "$WINE")/wineserver" -w
  if [ ! -f "$WINEPREFIX/drive_c/windows/syswow64/kernel32.dll" ]; then
    echo "Wine の環境を作れなかった。$WINEPREFIX を消してやり直す" >&2
    exit 1
  fi
fi
