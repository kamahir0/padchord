// 本物の Windows で、導入、設定画面、削除を確かめる。パッドと Game Bar はないので、そこは docs/manual-check.md に残る。
// その PC に入れて消すので、使い捨ての CI の上でだけ動かす。
//   PADBAR_SETUP=<インストーラー> PADBAR_SCREENSHOT=<保存先.png> node --test tests/real-windows/installer.test.mjs
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

assert.ok(process.env.GITHUB_ACTIONS, "使い捨ての CI の上でだけ動かす");

const { PADBAR_SETUP, PADBAR_SCREENSHOT } = process.env;
const app = "C:\\Program Files\\PadBar";
const shortcut = "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\PadBar.lnk";

function run(command, ...args) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: "utf8", timeout: 120_000 });
  assert.equal(error, undefined);
  return { status, output: stdout + stderr };
}

const powershell = (script) => run("powershell.exe", "-NoProfile", "-Command", script).output.trim();
const count = (filter) => Number(powershell(`@(Get-CimInstance Win32_Process -Filter "${filter}").Count`));
const webviews = () => count("Name='msedgewebview2.exe' AND CommandLine LIKE '%local.padbar.settings%'");

async function until(what, condition) {
  for (let i = 0; i < 60; i++) {
    if (condition()) return;
    await sleep(500);
  }
  assert.fail(`${what} にならない`);
}

test("real_windows_starts_the_daemon_after_install", () => {
  // 0 で終わるのは、常駐が動いたのをインストーラー自身が確かめたときだけ。
  assert.equal(run(PADBAR_SETUP, "/S").status, 0, "インストーラーの終了コード");
  assert.equal(count("Name='padbar-daemon.exe'"), 1);
  // Program Files に書けているので、管理者権限で動いている。
  assert.match(readFileSync(join(app, "padbar.log"), "utf8"), /起動/);
  assert.ok(existsSync(shortcut));
});

test("real_windows_accepts_the_task", () => {
  const task = run("schtasks.exe", "/Query", "/TN", "PadBar", "/XML").output;
  assert.match(task, /<RunLevel>HighestAvailable<\/RunLevel>/);
  assert.match(task, /<LogonTrigger>/);
  assert.match(task, /<ExecutionTimeLimit>PT0S<\/ExecutionTimeLimit>/);
  assert.match(task, /<Command>"C:\\Program Files\\PadBar\\padbar-daemon\.exe"<\/Command>/);
});

test("real_windows_keeps_files_unwritable_for_users", () => {
  for (const path of [app, join(app, "padbar-daemon.exe")]) {
    const users = run("icacls.exe", path).output.split("\n").filter((line) => /BUILTIN\\Users|Authenticated Users|Everyone/.test(line));
    assert.ok(users.length > 0, path);
    for (const line of users) assert.doesNotMatch(line, /\((F|M|W|WD|AD|DC|D)[,)]/, line);
  }
});

test("real_windows_leaves_no_process_after_closing_settings", async () => {
  spawn(join(app, "PadBar.exe"), { detached: true, stdio: "ignore" }).unref();
  await until("設定画面が開いた状態", () => powershell("(Get-Process PadBar).MainWindowTitle") === "PadBar" && webviews() > 0);
  await sleep(3000);
  powershell(`
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    (New-Object -ComObject WScript.Shell).AppActivate((Get-Process PadBar).Id) | Out-Null
    Start-Sleep 1
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $image = New-Object System.Drawing.Bitmap $area.Width, $area.Height
    [System.Drawing.Graphics]::FromImage($image).CopyFromScreen(0, 0, 0, 0, $image.Size)
    $image.Save('${PADBAR_SCREENSHOT}')`);

  run("taskkill.exe", "/IM", "PadBar.exe"); // /F を付けない。× を押したのと同じ閉じ方になる
  await until("設定画面のプロセスが消えた状態", () => count("Name='PadBar.exe'") === 0 && webviews() === 0);
  assert.equal(count("Name='padbar-daemon.exe'"), 1);
});

test("real_windows_removes_everything", async () => {
  run(join(app, "uninstall.exe"), "/S");
  await until("フォルダが消えた状態", () => !existsSync(app));
  assert.equal(count("Name='padbar-daemon.exe'"), 0);
  assert.notEqual(run("schtasks.exe", "/Query", "/TN", "PadBar").status, 0);
  assert.ok(!existsSync(shortcut));
});
