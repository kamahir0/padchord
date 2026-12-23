; PadChord のインストーラー。scripts/build-windows.sh から、VERSION・BIN・OUT を渡して作る。
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
RequestExecutionLevel admin

!include LogicLib.nsh
!include MUI2.nsh
!include x64.nsh

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PadChord"
!define WEBVIEW_KEY "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

; 32 ビットのインストーラーから本物の System32 を指す名前。$SYSDIR だと別のフォルダにすり替わる。
; すり替えを止める命令（DisableX64FSRedirection）は使わない。その間は DLL の読み込みに失敗することがある。
; 経緯: add-pad-capture / テスト: installer_registers_and_removes_everything
!define SYSTEM "$WINDIR\Sysnative"

Name "PadChord"
OutFile "${OUT}"
BrandingText "PadChord ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "PadChord"
VIAddVersionKey "FileDescription" "PadChord のインストーラー"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" ""

!define MUI_ICON "..\crates\settings\icons\icon.ico"
!define MUI_UNICON "..\crates\settings\icons\icon.ico"
!define MUI_FINISHPAGE_TITLE "もう使えます"
; 説明が7行に収まるように書く。はみ出した分は切れて見えない。
!define MUI_FINISHPAGE_TEXT_LARGE
!define MUI_FINISHPAGE_TEXT "−（BACK）を押しながら$\r$\n    LB … スクショ$\r$\n    RB … 録画の開始 / 停止$\r$\n    RT … 直前30秒を保存$\r$\n$\r$\n次からは PC を起動するだけで使えます。"
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "設定画面を開く（試す・ボタンを変える）"
!define MUI_FINISHPAGE_RUN_FUNCTION OpenSettings
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Japanese"

; 入れる場所は選ばせない。通常権限で書き換えられる場所に置くと、管理者権限で起動する exe をすり替えられる。
; /D= で場所を渡されても、ここで必ず戻す。
; 経緯: add-pad-capture / テスト: task_runs_fixed_path_with_highest_privilege
!macro Prepare
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "64 ビット版の Windows が必要です。" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  StrCpy $INSTDIR "$PROGRAMFILES64\PadChord"
  SetShellVarContext all
  SetRegView 64
!macroend

Function .onInit
  !insertmacro Prepare
  Call RequireOwnAccount
FunctionEnd

Function un.onInit
  !insertmacro Prepare
FunctionEnd

; 動いている常駐と設定画面を止め、置き換えられるようになるまで待つ。
!macro StopAndRemoveFiles
  nsExec::Exec '"${SYSTEM}\schtasks.exe" /End /TN PadChord'
  Pop $0
  nsExec::Exec '"${SYSTEM}\taskkill.exe" /F /IM padchord-daemon.exe'
  Pop $0
  nsExec::Exec '"${SYSTEM}\taskkill.exe" /F /IM PadChord.exe'
  Pop $0
  !insertmacro RemoveFile "padchord-daemon.exe"
  !insertmacro RemoveFile "PadChord.exe"
  !insertmacro RemoveFile "WebView2Loader.dll"
!macroend

!macro RemoveFile NAME
  ${For} $0 1 50
    Delete "$INSTDIR\${NAME}"
    ${IfNot} ${FileExists} "$INSTDIR\${NAME}"
      ${Break}
    ${EndIf}
    Sleep 100
  ${Next}
  ${If} ${FileExists} "$INSTDIR\${NAME}"
    MessageBox MB_ICONSTOP "${NAME} を置き換えられません。PC を再起動してから、もう一度実行してください。" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
!macroend

Section
  !insertmacro StopAndRemoveFiles

  SetOutPath "$INSTDIR"
  File "${BIN}\padchord-daemon.exe"
  File "${BIN}\PadChord.exe"
  File "${BIN}\WebView2Loader.dll"
  File "${BIN}\THIRD-PARTY-LICENSES.txt"

  Call RegisterTask
  nsExec::Exec '"${SYSTEM}\schtasks.exe" /Run /TN PadChord'
  Pop $0

  WriteUninstaller "$INSTDIR\uninstall.exe"
  CreateShortCut "$SMPROGRAMS\PadChord.lnk" "$INSTDIR\PadChord.exe"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName" "PadChord"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\PadChord.exe"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKLM "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1

  Call WaitForDaemon

  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\${WEBVIEW_KEY}" "pv"
  ReadRegStr $1 HKCU "Software\${WEBVIEW_KEY}" "pv"
  ${If} "$0$1" == ""
    MessageBox MB_ICONINFORMATION "パッドの操作は使えますが、設定画面を開くには Microsoft Edge WebView2 ランタイムが必要です。$\r$\nMicrosoft のサイトから入れてください。" /SD IDOK
  ${EndIf}
SectionEnd

; サインインしたら、許可ダイアログなしで管理者権限の常駐を動かすように登録する。
; 登録の内容は $INSTDIR に書く。一時フォルダに書くと、登録するまでの間に書き換えられる。
; 既定値のままだと、3日で終了し、電源を抜くと止まり、優先度も下がる。
; 経緯: add-pad-capture / テスト: task_never_stops_by_itself
Function RegisterTask
  Call UserSid
  Pop $1
  FileOpen $0 "$INSTDIR\task.xml" w
  FileWriteUTF16LE /BOM $0 '<?xml version="1.0" encoding="UTF-16"?>$\r$\n'
  FileWriteUTF16LE $0 '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">$\r$\n'
  FileWriteUTF16LE $0 '  <RegistrationInfo><Description>パッドの操作で Xbox Game Bar を呼び出す</Description></RegistrationInfo>$\r$\n'
  FileWriteUTF16LE $0 '  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>$1</UserId></LogonTrigger></Triggers>$\r$\n'
  FileWriteUTF16LE $0 '  <Principals><Principal id="Author">$\r$\n'
  FileWriteUTF16LE $0 '    <UserId>$1</UserId>$\r$\n'
  FileWriteUTF16LE $0 '    <LogonType>InteractiveToken</LogonType>$\r$\n'
  FileWriteUTF16LE $0 '    <RunLevel>HighestAvailable</RunLevel>$\r$\n'
  FileWriteUTF16LE $0 '  </Principal></Principals>$\r$\n'
  FileWriteUTF16LE $0 '  <Settings>$\r$\n'
  FileWriteUTF16LE $0 '    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>$\r$\n'
  FileWriteUTF16LE $0 '    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>$\r$\n'
  FileWriteUTF16LE $0 '    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>$\r$\n'
  FileWriteUTF16LE $0 '    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>$\r$\n'
  FileWriteUTF16LE $0 '    <Priority>5</Priority>$\r$\n'
  FileWriteUTF16LE $0 '  </Settings>$\r$\n'
  FileWriteUTF16LE $0 '  <Actions Context="Author"><Exec><Command>"$INSTDIR\padchord-daemon.exe"</Command></Exec></Actions>$\r$\n'
  FileWriteUTF16LE $0 '</Task>$\r$\n'
  FileClose $0
  nsExec::ExecToStack '"${SYSTEM}\schtasks.exe" /Create /TN PadChord /XML "$INSTDIR\task.xml" /F'
  Pop $0
  Pop $1
  Delete "$INSTDIR\task.xml"
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "自動起動を登録できませんでした。$\r$\n$\r$\n$1" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
FunctionEnd

; サインイン中の利用者と、許可したアカウントが違えば止める。
; 自動起動も設定ファイルもアカウントごとなので、そのまま入れると「入ったのに動かない」になる。
; 標準ユーザーが別の管理者で許可したときと、Windows の「管理者保護」がオンのときに起きる。
; 経緯: add-pad-capture / テスト: installer_stops_for_a_different_account
Function RequireOwnAccount
  System::Call 'user32::GetShellWindow() p .r0'
  ${If} $0 P= 0
    Return ; 画面のないところで動かしている。比べる相手がいない
  ${EndIf}
  System::Call 'user32::GetWindowThreadProcessId(p r0, *i .r1)'
  System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r1) p .r8'
  Push $8
  Call ProcessSid
  Pop $6
  System::Call 'kernel32::CloseHandle(p r8)'
  !ifdef TEST_DESKTOP_SID
    StrCpy $6 "${TEST_DESKTOP_SID}"
  !endif
  Call UserSid
  Pop $7
  ${If} $6 != $7
    MessageBox MB_ICONSTOP "サインイン中のアカウントとは別のアカウントで許可されたため、入れられません。$\r$\n$\r$\nPadChord は、ゲームをするアカウント自身が管理者のときだけ使えます。Windows の「管理者保護」がオンの場合も使えません。" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
FunctionEnd

; 実行している利用者の SID。名前と違い、XML で特別な意味を持つ文字を含まない。
Function UserSid
  Push -1
  Call ProcessSid
FunctionEnd

; プロセスのハンドルを受け取り、動かしている利用者の SID を返す。読めなければ空。
Function ProcessSid
  Pop $0
  StrCpy $5 ""
  System::Call 'advapi32::OpenProcessToken(p r0, i 8, *p .r0) i .r1'
  ${If} $1 <> 0
    System::Call 'advapi32::GetTokenInformation(p r0, i 1, p 0, i 0, *i .r1)'
    System::Alloc $1
    Pop $2
    System::Call 'advapi32::GetTokenInformation(p r0, i 1, p r2, i r1, *i .r1)'
    System::Call '*$2(p .r3)'
    System::Call 'advapi32::ConvertSidToStringSid(p r3, *p .r4)'
    System::Call '*$4(&t256 .r5)'
    System::Call 'kernel32::LocalFree(p r4)'
    System::Free $2
    System::Call 'kernel32::CloseHandle(p r0)'
  ${EndIf}
  Push $5
FunctionEnd

; 登録できても、セキュリティ機能などに止められて動かないことがある。動いたのを見てから「もう使えます」と出す。
; 経緯: add-pad-capture / テスト: installer_reports_when_the_daemon_does_not_start
Function WaitForDaemon
  ${For} $0 1 50
    System::Call 'kernel32::OpenMutex(i 0x100000, i 0, t "Local\PadChordDaemon") p .r1'
    ${If} $1 P<> 0
      System::Call 'kernel32::CloseHandle(p r1)'
      Return
    ${EndIf}
    Sleep 100
  ${Next}
  MessageBox MB_ICONEXCLAMATION "ファイルは入りましたが、PadChord が動き始めませんでした。$\r$\n$\r$\nPC を再起動して、スタートメニューの「PadChord」に「動いています」と出るか確かめてください。出なければ、Windows の「スマート アプリ コントロール」やセキュリティ ソフトに止められている可能性があります。" /SD IDOK
  SetErrorLevel 1
  Quit
FunctionEnd

; インストーラーから直接開くと、設定画面まで管理者権限で動く。エクスプローラーに開いてもらえば通常権限になる。
; 経緯: add-pad-capture / 手動: M1
Function OpenSettings
  Exec '"$WINDIR\explorer.exe" "$SMPROGRAMS\PadChord.lnk"'
FunctionEnd

Section Uninstall
  ; 先に登録を消す。止めた常駐が動き直さないようにするため。
  nsExec::Exec '"${SYSTEM}\schtasks.exe" /Delete /TN PadChord /F'
  Pop $0
  !insertmacro StopAndRemoveFiles
  Delete "$INSTDIR\THIRD-PARTY-LICENSES.txt"
  Delete "$INSTDIR\padchord.log"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\PadChord.lnk"
  DeleteRegKey HKLM "${UNINSTALL_KEY}"
SectionEnd
