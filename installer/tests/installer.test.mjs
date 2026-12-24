// 本物のインストーラーを Wine の上で実行し、導入・更新・削除の結果を確かめる。
// scripts/test-installer.sh から、組み立てたインストーラーと偽の schtasks を渡して動かす。
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

const { WINE, WINEPREFIX, PADCHORD_SETUP, PADCHORD_OTHER_ACCOUNT_SETUP, PADCHORD_FAKE_SCHTASKS } = process.env;
const drive = join(WINEPREFIX, "drive_c");
const app = join(drive, "Program Files/PadChord");
const record = join(drive, "padchord-test");
const shortcut = join(drive, "ProgramData/Microsoft/Windows/Start Menu/Programs/PadChord.lnk");
const config = join(record, "PadChord/config.toml");
const UNINSTALL_KEY = "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\PadChord";

const env = { ...process.env, APPDATA: "C:\\padchord-test", WINEDLLOVERRIDES: "schtasks.exe=n" };

const wine = (...args) => wineWith({}, ...args);

function wineWith(extra, ...args) {
  const result = spawnSync(WINE, args, { env: { ...env, ...extra }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 40_000 });
  assert.equal(result.error, undefined);
  return result;
}

/** 常駐が動き始めるまでに20秒かかったことがあるので、長めに待つ。 */
async function until(what, condition) {
  for (let i = 0; i < 600; i++) {
    if (condition()) return;
    await sleep(50);
  }
  assert.fail(`${what} にならない`);
}

const log = () => (existsSync(join(app, "padchord.log")) ? readFileSync(join(app, "padchord.log"), "utf8") : "");
const starts = () => log().split("起動").length - 1;
const running = (name) => wine("tasklist.exe").stdout.includes(name);
const task = () => readFileSync(join(record, "task.xml"), "utf16le");
const schtasks = () => readFileSync(join(record, "schtasks.log"), "utf8").trim().split(/\r?\n/);
const element = (name) => [...task().matchAll(new RegExp(`<${name}>(.*?)</${name}>`, "g"))].map((match) => match[1]);

let stoppedForOtherAccount;

// インストーラーを先に止める。残すと、途中で失敗したときに、後から常駐を起動し、テストも終わらない。
function stopEverything() {
  for (const name of [basename(PADCHORD_SETUP), "padchord-daemon.exe", "PadChord.exe"]) wine("taskkill.exe", "/F", "/IM", name);
}

before(async () => {
  copyFileSync(PADCHORD_FAKE_SCHTASKS, join(drive, "windows/system32/schtasks.exe"));
  stopEverything();
  rmSync(record, { recursive: true, force: true });
  rmSync(app, { recursive: true, force: true });
  mkdirSync(join(record, "PadChord"), { recursive: true });

  assert.equal(wine(PADCHORD_OTHER_ACCOUNT_SETUP, "/S").status, 1);
  stoppedForOtherAccount = !existsSync(app) && !existsSync(join(record, "schtasks.log"));

  // 利用者と同じく画面ありで入れる。画面なし（/S）とは別のスレッドで動くので、更新のテストだけでは足りない。
  // 別の場所を指定されても、決めた場所に入れなければならない。
  spawn(WINE, [PADCHORD_SETUP, "/D=C:\\padchord-test\\elsewhere"], { env, stdio: "ignore" });
  await until("常駐が動いている状態", () => starts() === 1);
  await until("導入が終わった状態", () => wine("reg.exe", "query", UNINSTALL_KEY, "/v", "NoRepair").status === 0);
  wine("taskkill.exe", "/F", "/IM", basename(PADCHORD_SETUP));
});

after(stopEverything);

test("installer_stops_for_a_different_account", () => {
  assert.ok(stoppedForOtherAccount, "何も入れず、登録もしない");
});

test("task_runs_fixed_path_with_highest_privilege", () => {
  assert.deepEqual(element("Command"), ['"C:\\Program Files\\PadChord\\padchord-daemon.exe"']);
  assert.deepEqual(element("RunLevel"), ["HighestAvailable"]);
  assert.deepEqual(element("LogonType"), ["InteractiveToken"]);
  assert.ok(!existsSync(join(record, "elsewhere")));
  assert.ok(!existsSync(join(app, "task.xml")));
});

test("task_starts_when_the_same_user_signs_in", () => {
  const [trigger, principal] = element("UserId");
  assert.match(principal, /^S-1-5-[\d-]+$/);
  assert.equal(trigger, principal);
  assert.match(task(), /<LogonTrigger><Enabled>true<\/Enabled>/);
});

test("task_never_stops_by_itself", () => {
  assert.deepEqual(element("ExecutionTimeLimit"), ["PT0S"]);
  assert.deepEqual(element("StopIfGoingOnBatteries"), ["false"]);
  assert.deepEqual(element("DisallowStartIfOnBatteries"), ["false"]);
  // 4〜6 が「通常」。指定しないと 7（通常以下）になる。
  assert.deepEqual(element("Priority"), ["5"]);
});

test("installer_includes_license_notices", () => {
  const notices = readFileSync(join(app, "THIRD-PARTY-LICENSES.txt"), "utf8");
  for (const name of ["Microsoft Edge WebView2 Loader", "Rust standard library", "MinGW-w64 runtime", "tauri ", "windows-sys "]) {
    assert.ok(notices.includes(`\n${name}`), name);
  }
});

test("installer_updates_while_running", async () => {
  writeFileSync(config, 'hold = "guide"\n');
  // 設定画面は Wine では動かないので、開いたままの別のプログラムで代える。
  const screen = join(app, "PadChord.exe");
  const size = statSync(screen).size;
  copyFileSync(PADCHORD_FAKE_SCHTASKS, screen);
  spawn(WINE, [screen], { env, stdio: "ignore" });
  await until("設定画面が開いている状態", () => running("PadChord.exe"));

  assert.equal(wine(PADCHORD_SETUP, "/S").status, 0);
  await until("常駐が動き直した状態", () => starts() === 2);
  assert.equal(statSync(screen).size, size);
  assert.ok(!running("PadChord.exe"));
  assert.equal(readFileSync(config, "utf8"), 'hold = "guide"\n');
});

test("installer_reports_when_the_daemon_does_not_start", () => {
  assert.equal(wineWith({ PADCHORD_FAKE_RUN_FAILS: "1" }, PADCHORD_SETUP, "/S").status, 1);
});

test("installer_registers_and_removes_everything", async () => {
  assert.ok(existsSync(shortcut));
  assert.match(wine("reg.exe", "query", UNINSTALL_KEY, "/v", "UninstallString").stdout, /uninstall\.exe/);

  wine(join(app, "uninstall.exe"), "/S");
  await until("フォルダが消えた状態", () => !existsSync(app));
  await until("登録が消えた状態", () => wine("reg.exe", "query", UNINSTALL_KEY).status !== 0);
  assert.ok(!existsSync(shortcut));
  assert.ok(!existsSync(join(record, "task.xml")));
  assert.ok(!running("padchord-daemon.exe"));
  assert.equal(schtasks().findIndex((line) => line.startsWith("/Delete")), schtasks().length - 2, "止める前に登録を消す");
  assert.ok(existsSync(config), "ボタンの設定は残す");
});
