// 本物の Windows で、導入、設定画面、削除を確かめる。パッドと Game Bar はないので、そこは docs/manual-check.md に残る。
// その PC に入れて消すので、使い捨ての CI の上でだけ動かす。
//   PADCHORD_SETUP=<インストーラー> PADCHORD_SCREENSHOT=<保存先.png> node --test tests/real-windows/installer.test.mjs
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

assert.ok(process.env.GITHUB_ACTIONS, "使い捨ての CI の上でだけ動かす");

const { PADCHORD_SETUP, PADCHORD_SCREENSHOT } = process.env;
const app = "C:\\Program Files\\PadChord";
const config = join(process.env.APPDATA, "PadChord", "config.toml");
const shortcut = "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\PadChord.lnk";

function run(command, ...args) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: "utf8", timeout: 120_000 });
  assert.equal(error, undefined);
  return { status, output: stdout + stderr };
}

const powershell = (script) => run("powershell.exe", "-NoProfile", "-Command", script).output.trim();
const count = (filter) => Number(powershell(`@(Get-CimInstance Win32_Process -Filter "${filter}").Count`));
const webviews = () => count("Name='msedgewebview2.exe' AND CommandLine LIKE '%local.padchord.settings%'");

async function until(what, condition) {
  for (let i = 0; i < 60; i++) {
    if (condition()) return;
    await sleep(500);
  }
  assert.fail(`${what} にならない`);
}

async function openSettings() {
  spawn(join(app, "PadChord.exe"), { detached: true, stdio: "ignore" }).unref();
  await until("設定画面が開いた状態", () => powershell("(Get-Process PadChord).MainWindowTitle") === "PadChord" && webviews() > 0);
  await sleep(3000);
}

async function closeSettings() {
  run("taskkill.exe", "/IM", "PadChord.exe"); // /F を付けない。× を押したのと同じ閉じ方になる
  await until("設定画面のプロセスが消えた状態", () => count("Name='PadChord.exe'") === 0 && webviews() === 0);
}

test("real_windows_starts_the_daemon_after_install", () => {
  // 0 で終わるのは、常駐が動いたのをインストーラー自身が確かめたときだけ。
  assert.equal(run(PADCHORD_SETUP, "/S").status, 0, "インストーラーの終了コード");
  assert.equal(count("Name='padchord-daemon.exe'"), 1);
  // Program Files に書けているので、管理者権限で動いている。
  assert.match(readFileSync(join(app, "padchord.log"), "utf8"), /起動/);
  assert.ok(existsSync(shortcut));
});

test("real_windows_accepts_the_task", () => {
  const task = run("schtasks.exe", "/Query", "/TN", "PadChord", "/XML").output;
  assert.match(task, /<RunLevel>HighestAvailable<\/RunLevel>/);
  assert.match(task, /<LogonTrigger>/);
  assert.match(task, /<ExecutionTimeLimit>PT0S<\/ExecutionTimeLimit>/);
  assert.match(task, /<Command>"C:\\Program Files\\PadChord\\padchord-daemon\.exe"<\/Command>/);
});

test("real_windows_keeps_files_unwritable_for_users", () => {
  for (const path of [app, join(app, "padchord-daemon.exe")]) {
    const users = run("icacls.exe", path).output.split("\n").filter((line) => /BUILTIN\\Users|Authenticated Users|Everyone/.test(line));
    assert.ok(users.length > 0, path);
    for (const line of users) assert.doesNotMatch(line, /\((F|M|W|WD|AD|DC|D)[,)]/, line);
  }
});

test("real_windows_leaves_no_process_after_closing_settings", async () => {
  await openSettings();
  powershell(`
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    (New-Object -ComObject WScript.Shell).AppActivate((Get-Process PadChord).Id) | Out-Null
    Start-Sleep 1
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $image = New-Object System.Drawing.Bitmap $area.Width, $area.Height
    [System.Drawing.Graphics]::FromImage($image).CopyFromScreen(0, 0, 0, 0, $image.Size)
    $image.Save('${PADCHORD_SCREENSHOT}')`);

  await closeSettings();
  assert.equal(count("Name='padchord-daemon.exe'"), 1);
});

// 設定画面の中で受け取れるかは、Wine では分からない。設定画面の土台が動かず、キーの届き方も違う。
test("real_windows_registers_pressed_keys", async () => {
  await openSettings();
  const [waiting, together, oneByOne, alone] = powershell(`
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    Add-Type -Namespace Win -Name Input -MemberDefinition '
      [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
      [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
      [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);'
    (New-Object -ComObject WScript.Shell).AppActivate((Get-Process PadChord).Id) | Out-Null
    $window = [System.Windows.Automation.AutomationElement]::FromHandle((Get-Process PadChord).MainWindowHandle)
    $isButton = New-Object System.Windows.Automation.PropertyCondition(
      [System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
    # 画面の部品の一覧は、最初に尋ねられてから作られる。
    foreach ($i in 1..20) {
      $button = $window.FindAll('Descendants', $isButton) | Where-Object { $_.Current.Name -match '^RB .*Win \\+ Alt \\+ R' } | Select-Object -First 1
      if ($button) { break }
      Start-Sleep -Milliseconds 500
    }
    if (-not $button) { 'no RB button'; exit }
    function Start-Recording {
      $area = $button.Current.BoundingRectangle
      [Win.Input]::SetCursorPos($area.X + $area.Width / 2, $area.Y + $area.Height / 2) | Out-Null
      [Win.Input]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
      [Win.Input]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
      Start-Sleep 1
    }
    function Send-Key($key, $flags) { [Win.Input]::keybd_event($key, 0, $flags, [UIntPtr]::Zero); Start-Sleep -Milliseconds 50 }
    $down = 0
    $up = 2
    Start-Recording
    $button.Current.Name
    foreach ($key in 0xA2, 0xA0, 0x78) { Send-Key $key $down }
    foreach ($key in 0x78, 0xA0, 0xA2) { Send-Key $key $up }
    Start-Sleep 1
    $button.Current.Name
    Start-Recording
    foreach ($key in 0x5B, 0xA4, 0x52) { Send-Key $key $down; Send-Key $key $up }
    Start-Sleep 1
    $button.Current.Name
    Start-Recording
    Send-Key 0x79 $down
    Send-Key 0x79 $up
    Start-Sleep 1
    $button.Current.Name`).split(/\r?\n/);
  await closeSettings();
  assert.match(waiting, /キーを押してください/);
  assert.match(together, /: Ctrl \+ Shift \+ F9。/);
  assert.match(oneByOne, /: Win \+ Alt \+ R。/);
  assert.match(alone, /: F10。/);
  assert.match(readFileSync(config, "utf8"), /"f10"/);
});

test("real_windows_daemon_stays_light", (t) => {
  // CPU 時間は約15.6ミリ秒の刻みでしか増えず、短く起きて寝る常駐では 0 に近く出る。サイクル数なら細かく測れる。
  const [cycles, seconds, megahertz, memory] = powershell(`
    Add-Type -Namespace Win -Name Process -MemberDefinition '
      [DllImport("kernel32.dll")] public static extern bool QueryProcessCycleTime(IntPtr process, out ulong cycles);'
    $daemon = Get-Process padchord-daemon
    $before = [uint64]0
    $after = [uint64]0
    [Win.Process]::QueryProcessCycleTime($daemon.Handle, [ref]$before) | Out-Null
    $clock = [Diagnostics.Stopwatch]::StartNew()
    Start-Sleep 20
    [Win.Process]::QueryProcessCycleTime($daemon.Handle, [ref]$after) | Out-Null
    $after - $before
    $clock.Elapsed.TotalSeconds
    @(Get-CimInstance Win32_Processor)[0].MaxClockSpeed
    $daemon.Refresh()
    $daemon.PrivateMemorySize64`).split(/\s+/).map(Number);
  const percent = (cycles / (seconds * megahertz * 1e6)) * 100;
  const megabytes = memory / 1024 / 1024;
  t.diagnostic(`パッドなしの常駐: CPU は1コアの ${percent.toFixed(4)}%、メモリは ${megabytes.toFixed(2)}MB`);
  // 動いている限り 0 にはならない。0 なら測れていない。
  assert.ok(percent > 0 && percent <= 0.15, `CPU ${percent}%`);
  assert.ok(megabytes > 0 && megabytes <= 4, `メモリ ${megabytes}MB`);
});

test("real_windows_removes_everything", async () => {
  run(join(app, "uninstall.exe"), "/S");
  await until("フォルダが消えた状態", () => !existsSync(app));
  assert.equal(count("Name='padchord-daemon.exe'"), 0);
  assert.notEqual(run("schtasks.exe", "/Query", "/TN", "PadChord").status, 0);
  assert.ok(!existsSync(shortcut));
});
