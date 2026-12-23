# Wine の環境がなければ作る。`source` で読み込む。
if [ ! -d "$WINEPREFIX" ]; then
  # 画面を出さない設定にして、作業中の Mac に窓が現れないようにする。
  "$WINE" wineboot -i >/dev/null 2>&1
  "$WINE" reg add 'HKCU\Software\Wine\Drivers' /v Graphics /d null /f >/dev/null 2>&1
fi
