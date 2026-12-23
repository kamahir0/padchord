import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { JSDOM } from "jsdom";
import { start } from "../ui/screen.js";

const html = readFileSync(new URL("../ui/index.html", import.meta.url), "utf8");
const DEFAULTS = {
  enabled: true,
  hold: "back",
  screenshot: { button: "lb", shortcut: "standard" },
  record: { button: "rb", shortcut: "standard" },
  replay: { button: "rt", shortcut: "standard" },
};

let running;
afterEach(() => running?.stop());

/** Rust 側の代わり。重なりの判定は本物と同じ形の失敗を返す。 */
async function open({ config = DEFAULTS, broken = false, snapshot = {} } = {}) {
  const { document, Event } = new JSDOM(html, { pretendToBeVisual: true }).window;
  const calls = [];
  const state = { daemon_running: true, pad_connected: true, buttons: [], actions: [], ...snapshot };
  const invoke = async (command, args) => {
    calls.push([command, args]);
    if (command === "load") return { config: structuredClone(config), broken };
    if (command === "snapshot") return state;
    if (command === "save") {
      const { screenshot, record, replay } = args.config;
      const list = Object.entries({ screenshot, record, replay });
      for (const [i, [name, { button, shortcut }]] of list.entries())
        for (const [other, previous] of list.slice(0, i)) {
          if (button && button === previous.button) throw { kind: "duplicateButton", actions: [other, name] };
          if (shortcut !== "standard" && shortcut === previous.shortcut)
            throw { kind: "duplicateShortcut", actions: [other, name] };
        }
    }
    return true;
  };
  running = await start(document, invoke);
  const $ = (id) => document.getElementById(id);
  return {
    $,
    document,
    state,
    async choose(id, value) {
      $(id).value = value;
      $(id).dispatchEvent(new Event("change"));
      await running.saved();
    },
    saves: () => calls.filter(([command]) => command === "save").map(([, args]) => args.config),
    last: (command) => calls.findLast(([name]) => name === command)[1],
    called: (command) => calls.some(([name]) => name === command),
    settle: () => new Promise((resolve) => setTimeout(resolve, 120)),
  };
}

test("screen_shows_pressed_buttons_and_matched_action", async () => {
  const screen = await open();
  screen.state.buttons = ["back"];
  await screen.settle();
  assert.equal(screen.$("pressed").textContent, "−（BACK）");
  assert.equal(screen.document.querySelector(".matched"), null);
  Object.assign(screen.state, { buttons: ["rb", "back"], actions: ["record"] });
  await screen.settle();
  assert.match(screen.$("pressed").textContent, /RB ＋ −（BACK） → 録画の開始 \/ 停止/);
  assert.equal(screen.document.querySelector(".matched").dataset.action, "record");
});

test("stopped_daemon_offers_start_button", async () => {
  const screen = await open({ snapshot: { daemon_running: false } });
  assert.equal(screen.$("daemon-status").textContent, "止まっています");
  assert.equal(screen.$("stopped").hidden, false);
  screen.$("start").click();
  assert.ok(screen.called("start_daemon"));
  assert.equal(screen.$("start").getAttribute("aria-disabled"), "true");
  screen.state.daemon_running = true;
  await screen.settle();
  assert.equal(screen.$("daemon-status").textContent, "動いています");
  assert.equal(screen.$("stopped").hidden, true);
});

test("changing_a_button_saves_immediately", async () => {
  const screen = await open();
  await screen.choose("record-button", "y");
  assert.deepEqual(screen.saves(), [{ ...DEFAULTS, record: { button: "y", shortcut: "standard" } }]);
  assert.equal(screen.$("saved").textContent, "保存しました");
});

test("conflict_is_explained_and_not_saved", async () => {
  const screen = await open();
  await screen.choose("replay-button", "lb");
  assert.equal(screen.$("saved").textContent, "重なりを直すと保存されます");
  assert.match(screen.$("replay-problem").textContent, /LB は「スクショ」と重なっています/);
  assert.equal(screen.$("replay-button").getAttribute("aria-invalid"), "true");
  // もう片方を変えて重なりが消えれば、まとめて保存される。
  await screen.choose("screenshot-button", "rt");
  assert.equal(screen.$("saved").textContent, "保存しました");
  assert.equal(screen.$("replay-problem").hidden, true);
  assert.equal(screen.saves().at(-1).screenshot.button, "rt");
  assert.equal(screen.saves().at(-1).replay.button, "lb");
});

test("shortcut_conflict_is_explained", async () => {
  const screen = await open();
  await screen.choose("record-shortcut", "ctrl+shift+f1");
  await screen.choose("replay-shortcut", "ctrl+shift+f1");
  assert.match(screen.$("replay-problem").textContent, /Ctrl \+ Shift \+ F1 は「録画の開始 \/ 停止」と重なっています/);
  assert.equal(screen.$("replay-shortcut").getAttribute("aria-invalid"), "true");
});

test("pausing_works_even_while_buttons_conflict", async () => {
  const screen = await open();
  await screen.choose("replay-button", "lb");
  screen.$("enabled").click();
  await running.saved();
  await screen.settle();
  assert.deepEqual(screen.saves().at(-1), { ...DEFAULTS, enabled: false });
  assert.equal(screen.$("daemon-status").textContent, "一時停止中");
  assert.equal(screen.$("replay-button").value, "lb");
  assert.equal(screen.$("replay-problem").hidden, false);
});

test("screen_never_claims_to_work_when_it_does_not", async () => {
  const screen = await open({ snapshot: { buttons: ["back", "lb"], actions: ["screenshot"] } });
  assert.match(screen.$("pressed").textContent, /→ スクショ$/);
  screen.state.daemon_running = false;
  await screen.settle();
  assert.match(screen.$("pressed").textContent, /→ スクショ（PadBar が止まっているので動きません）/);
  assert.equal(screen.document.querySelector(".matched"), null);
  Object.assign(screen.state, { daemon_running: true, pad_connected: false, buttons: [], actions: [] });
  await screen.settle();
  assert.equal(screen.$("daemon-status").textContent, "パッドを待っています");
});

test("pressing_only_the_action_button_tells_what_is_missing", async () => {
  const screen = await open({ snapshot: { buttons: ["lb"] } });
  assert.match(screen.$("pressed").textContent, /LB: 先に −（BACK） を押し、そのまま LB を押すと動きます。/);
});

test("unsaved_conflict_is_not_tried_out", async () => {
  const screen = await open();
  await screen.choose("replay-button", "lb");
  await screen.settle();
  // 「押してみる」は、常駐が従っている保存済みの内容で判定する。
  assert.deepEqual(screen.last("snapshot").config, DEFAULTS);
});

test("action_can_be_left_unused", async () => {
  const screen = await open({ config: { ...DEFAULTS, replay: { shortcut: "standard" } } });
  assert.equal(screen.$("replay-button").value, "");
  await screen.choose("record-button", "");
  assert.equal(screen.saves()[0].record.button, null);
  assert.equal(screen.$("saved").textContent, "保存しました");
});

test("broken_file_is_announced_until_saved", async () => {
  const screen = await open({ broken: true });
  assert.equal(screen.$("broken").hidden, false);
  assert.equal(screen.saves().length, 0);
  screen.$("reset").click();
  await running.saved();
  assert.deepEqual(screen.saves(), [DEFAULTS]);
  assert.equal(screen.$("broken").hidden, true);
});

test("replay_row_explains_windows_setting", async () => {
  const screen = await open();
  assert.match(screen.$("replay-note").textContent, /バックグラウンド録画.*オンのときだけ保存/);
  screen.$("open-capture-settings").click();
  assert.ok(screen.called("open_capture_settings"));
});

test("reset_can_be_undone_and_keeps_the_pause", async () => {
  const changed = { ...DEFAULTS, enabled: false, record: { button: "y", shortcut: "ctrl+shift+f12" } };
  const screen = await open({ config: changed });
  assert.equal(screen.$("record-shortcut").value, "ctrl+shift+f12");
  screen.$("reset").click();
  await running.saved();
  assert.deepEqual(screen.saves().at(-1), { ...DEFAULTS, enabled: false });
  assert.equal(screen.$("reset").textContent, "取り消す");
  screen.$("reset").click();
  await running.saved();
  assert.deepEqual(screen.saves().at(-1), changed);
  assert.equal(screen.$("reset").textContent, "初期設定に戻す");
});
