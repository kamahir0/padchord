import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { JSDOM } from "jsdom";
import { start } from "../ui/screen.js";

const html = readFileSync(new URL("../ui/index.html", import.meta.url), "utf8");
const DEFAULTS = {
  enabled: true,
  hold: "back",
  bindings: [
    { button: "lb", keys: "win+alt+printscreen" },
    { button: "rb", keys: "win+alt+r" },
    { button: "rt", keys: "win+alt+g" },
  ],
};

let running;
afterEach(() => running?.stop());

/** 初期設定のうち、1行だけを変えたもの。 */
const withBinding = (index, changed) => ({
  ...DEFAULTS,
  bindings: DEFAULTS.bindings.map((binding, i) => (i === index ? { ...binding, ...changed } : binding)),
});

/** Rust 側の代わり。重なりの判定は本物と同じ形の失敗を返す。 */
async function open({ config = DEFAULTS, broken = false, snapshot = {} } = {}) {
  const { document, Event, MouseEvent } = new JSDOM(html, { pretendToBeVisual: true }).window;
  const calls = [];
  const state = { daemon_running: true, pad_connected: true, buttons: [], fired: [], modifiers: [], unsupported_key: false, ...snapshot };
  /** 登録の待ち受けに、押されたキーを順に渡す。 */
  let press;
  const invoke = async (command, args) => {
    calls.push([command, args]);
    if (command === "load") return { config: structuredClone(config), broken };
    if (command === "snapshot") return state;
    if (command === "symbols") return { oem_3: "@", oem_5: "\\", oem_102: "\\" };
    if (command === "record_keys") return new Promise((resolve) => (press = resolve));
    // 本物も、フックを外してから答えるまでに少しかかる。
    if (command === "cancel_recording") setTimeout(() => press(null), 50);
    if (command === "save") {
      const buttons = args.config.bindings.map(({ button }) => button);
      const button = buttons.find((value, index) => buttons.indexOf(value) !== index);
      if (button) throw { kind: "duplicateButton", button };
    }
    return true;
  };
  running = await start(document, invoke);
  const $ = (id) => document.getElementById(id);
  return {
    $,
    document,
    state,
    row: (index) => {
      const row = $("bindings").children[index];
      return row && {
        element: row,
        button: row.querySelector(".button"),
        keys: row.querySelector(".keys"),
        chord: () => row.querySelector(".chord").textContent,
        meaning: () => row.querySelector(".meaning").textContent,
        problem: row.querySelector(".problem"),
        remove: row.querySelector(".remove"),
      };
    },
    async choose(index, button) {
      const select = $("bindings").children[index].querySelector(".button");
      select.value = button;
      select.dispatchEvent(new Event("change"));
      await running.saved();
    },
    /** 押されたキーを Rust 側から返す。 */
    async press(keys) {
      press(keys);
      await new Promise((resolve) => setTimeout(resolve));
      await running.saved();
    },
    /** マウスで押す。`times` が 2 ならダブルクリック。 */
    async click(element, times = 1) {
      for (let detail = 1; detail <= times; detail++) {
        if (detail > 1) await new Promise((resolve) => setTimeout(resolve, 100));
        element.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
        element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));
      }
      await new Promise((resolve) => setTimeout(resolve));
      await running.saved();
    },
    /** ダブルクリックとみなされなくなるまで待つ。 */
    pause: () => new Promise((resolve) => setTimeout(resolve, 450)),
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
  Object.assign(screen.state, { buttons: ["rb", "back"], fired: ["rb"] });
  await screen.settle();
  assert.match(screen.$("pressed").textContent, /RB ＋ −（BACK） → Win \+ Alt \+ R（録画の開始 \/ 停止）/);
  assert.equal(screen.document.querySelector(".matched"), screen.row(1).element);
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

test("known_keys_are_explained", async () => {
  const screen = await open({ config: withBinding(2, { keys: "ctrl+shift+oem_3" }) });
  assert.equal(screen.row(0).chord(), "Win + Alt + PrtScn");
  assert.equal(screen.row(0).meaning(), "スクショ（Game Bar の初期設定）");
  assert.equal(screen.row(1).meaning(), "録画の開始 / 停止（Game Bar の初期設定）");
  assert.equal(screen.row(2).chord(), "Ctrl + Shift + @");
  assert.equal(screen.row(2).meaning(), "Game Bar でこのキーに割り当てた動作が動きます。");
});

test("keys_with_the_same_symbol_are_told_apart", async () => {
  const bindings = [{ button: "lb", keys: "oem_5" }, { button: "rb", keys: "oem_102" }];
  const screen = await open({ config: { ...DEFAULTS, bindings } });
  assert.equal(screen.row(0).chord(), "\\");
  assert.equal(screen.row(1).chord(), "ろ");
});

test("changing_a_button_saves_immediately", async () => {
  const screen = await open();
  await screen.choose(1, "y");
  assert.deepEqual(screen.saves(), [withBinding(1, { button: "y" })]);
  assert.equal(screen.$("saved").textContent, "保存しました");
});

test("pressing_keys_registers_them", async () => {
  const screen = await open();
  await screen.click(screen.row(0).keys);
  assert.equal(screen.row(0).chord(), "キーを押してください…");
  assert.equal(screen.saves().length, 0);
  await screen.press("ctrl+shift+f9");
  assert.equal(screen.row(0).chord(), "Ctrl + Shift + F9");
  assert.deepEqual(screen.saves(), [withBinding(0, { keys: "ctrl+shift+f9" })]);
  // 前のキーを覚えていなくても戻せる。
  await screen.click(screen.$("undo"));
  assert.deepEqual(screen.saves().at(-1), DEFAULTS);
  assert.equal(screen.document.activeElement, screen.row(0).keys);
});

test("cancelling_keeps_the_binding", async () => {
  const screen = await open({ broken: true });
  await screen.click(screen.row(0).keys);
  await screen.press(null);
  assert.equal(screen.row(0).chord(), "Win + Alt + PrtScn");
  assert.equal(screen.$("saved").textContent, "キーの登録をやめました");
  // 登録中の行をもう一度押すのも、やめる操作。離したときに始め直さない。
  await screen.click(screen.row(0).keys);
  await screen.pause();
  await screen.click(screen.row(0).keys);
  await screen.settle();
  assert.ok(screen.called("cancel_recording"));
  assert.equal(screen.row(0).chord(), "Win + Alt + PrtScn");
  // 何も変えていないので、読めなかったファイルを上書きしない。
  assert.equal(screen.saves().length, 0);
});

test("another_row_can_be_recorded_right_away", async () => {
  const screen = await open();
  await screen.click(screen.row(0).keys);
  await screen.pause();
  await screen.click(screen.row(1).keys);
  await screen.settle();
  assert.equal(screen.row(0).chord(), "Win + Alt + PrtScn");
  assert.equal(screen.row(1).chord(), "キーを押してください…");
  await screen.press("f9");
  assert.deepEqual(screen.saves(), [withBinding(1, { keys: "f9" })]);
});

test("double_click_keeps_recording", async () => {
  const screen = await open();
  await screen.click(screen.row(0).keys, 2);
  await screen.settle();
  assert.equal(screen.row(0).chord(), "キーを押してください…");
  await screen.press("f9");
  await screen.click(screen.$("add"), 2);
  await screen.settle();
  assert.equal(screen.row(3).chord(), "キーを押してください…");
  assert.equal(screen.row(4), undefined);
});

test("pressed_modifiers_are_shown_while_recording", async () => {
  const screen = await open();
  await screen.click(screen.row(0).keys);
  assert.match(screen.row(0).meaning(), /Win や Ctrl から1つずつ押しても/);
  screen.state.modifiers = ["win"];
  await screen.settle();
  assert.equal(screen.row(0).chord(), "Win + …");
  screen.state.unsupported_key = true;
  await screen.settle();
  assert.equal(screen.row(0).problem.hidden, false);
  Object.assign(screen.state, { modifiers: ["win", "alt"], unsupported_key: false });
  await screen.settle();
  assert.equal(screen.row(0).problem.hidden, true);
  assert.equal(screen.row(0).chord(), "Win + Alt + …");
  assert.match(screen.row(0).meaning(), /手を離して Esc で最初から/);
  screen.state.modifiers = [];
  await screen.press("win+alt+r");
  assert.equal(screen.row(0).chord(), "Win + Alt + R");
  // 次の登録に、前に押した分を残さない。
  await screen.click(screen.row(1).keys);
  assert.equal(screen.row(1).chord(), "キーを押してください…");
});

test("unsupported_key_is_explained", async () => {
  const screen = await open();
  await screen.click(screen.row(0).keys);
  screen.state.unsupported_key = true;
  await screen.settle();
  assert.match(screen.row(0).problem.textContent, /そのキーは使えません/);
  assert.equal(screen.row(0).chord(), "キーを押してください…");
  screen.state.unsupported_key = false;
  await screen.press("f9");
  assert.equal(screen.row(0).problem.hidden, true);
  assert.equal(screen.saves().at(-1).bindings[0].keys, "f9");
});

test("binding_can_be_added", async () => {
  const screen = await open();
  await screen.click(screen.$("add"));
  assert.equal(screen.row(3).button.value, "lt", "まだ使っていないボタン");
  assert.equal(screen.document.activeElement, screen.row(3).keys);
  await screen.press("win+alt+m");
  const added = { button: "lt", keys: "win+alt+m" };
  assert.deepEqual(screen.saves(), [{ ...DEFAULTS, bindings: [...DEFAULTS.bindings, added] }]);
  await screen.click(screen.$("undo"));
  assert.equal(screen.row(3), undefined);
});

test("giving_up_an_added_row_leaves_nothing_behind", async () => {
  const screen = await open();
  await screen.click(screen.$("add"));
  await screen.press(null);
  assert.equal(screen.row(3), undefined);
  assert.equal(screen.document.activeElement, screen.$("add"));
  assert.equal(screen.saves().length, 0);
});

test("row_without_keys_is_not_saved", async () => {
  const screen = await open();
  await screen.click(screen.$("add"));
  await screen.pause();
  // 先にボタンを選び直す人のために、行の中を押したときは行を残す。
  await screen.click(screen.row(3).button);
  await screen.settle();
  assert.equal(screen.row(3).chord(), "キーを登録");
  assert.equal(screen.$("saved").textContent, "");
  assert.match(screen.row(3).meaning(), /登録するまで、このボタンは動きません/);
  await screen.choose(3, "x");
  await screen.choose(0, "a");
  assert.deepEqual(screen.saves(), [withBinding(0, { button: "a" })]);
  await screen.click(screen.row(3).remove);
  assert.equal(screen.row(3), undefined);
});

test("binding_can_be_removed_and_restored", async () => {
  const screen = await open();
  await screen.click(screen.row(1).remove);
  const [first, , third] = DEFAULTS.bindings;
  assert.deepEqual(screen.saves().at(-1).bindings, [first, third]);
  assert.equal(screen.$("saved").textContent, "RB を削除しました");
  assert.equal(screen.document.activeElement, screen.row(1).remove);
  await screen.click(screen.$("undo"));
  assert.deepEqual(screen.saves().at(-1), DEFAULTS);
  assert.equal(screen.$("undo").hidden, true);
});

test("double_click_removes_only_one_row", async () => {
  const screen = await open();
  await screen.click(screen.row(0).remove, 2);
  assert.deepEqual(screen.saves().at(-1).bindings, DEFAULTS.bindings.slice(1));
});

test("last_binding_can_be_removed", async () => {
  const screen = await open({ config: { ...DEFAULTS, bindings: DEFAULTS.bindings.slice(0, 1) } });
  await screen.click(screen.row(0).remove);
  assert.equal(screen.$("empty").hidden, false);
  assert.equal(screen.document.activeElement, screen.$("add"));
});

test("removing_a_row_while_recording_discards_the_keys", async () => {
  const screen = await open();
  await screen.click(screen.row(0).keys);
  screen.row(0).remove.click();
  await screen.press("f9");
  assert.deepEqual(screen.saves().at(-1).bindings, DEFAULTS.bindings.slice(1));
});

test("conflict_is_explained_and_not_saved", async () => {
  const screen = await open();
  await screen.choose(2, "lb");
  assert.equal(screen.$("saved").textContent, "重なりを直すと保存されます");
  for (const index of [0, 2]) {
    assert.match(screen.row(index).problem.textContent, /LB を2つの行で使っています/);
    assert.equal(screen.row(index).button.getAttribute("aria-invalid"), "true");
  }
  assert.equal(screen.row(1).problem.hidden, true);
  // もう片方を変えて重なりが消えれば、まとめて保存される。
  await screen.choose(0, "rt");
  assert.equal(screen.$("saved").textContent, "保存しました");
  assert.equal(screen.row(2).problem.hidden, true);
  assert.deepEqual(screen.saves().at(-1).bindings.map(({ button }) => button), ["rt", "rb", "lb"]);
});

test("pausing_works_even_while_buttons_conflict", async () => {
  const screen = await open();
  await screen.choose(2, "lb");
  screen.$("enabled").click();
  await running.saved();
  await screen.settle();
  assert.deepEqual(screen.saves().at(-1), { ...DEFAULTS, enabled: false });
  assert.equal(screen.$("daemon-status").textContent, "一時停止中");
  assert.equal(screen.row(2).button.value, "lb");
  assert.equal(screen.row(2).problem.hidden, false);
});

test("screen_never_claims_to_work_when_it_does_not", async () => {
  const screen = await open({ snapshot: { buttons: ["back", "lb"], fired: ["lb"] } });
  assert.match(screen.$("pressed").textContent, /→ Win \+ Alt \+ PrtScn（スクショ）$/);
  screen.state.daemon_running = false;
  await screen.settle();
  assert.match(screen.$("pressed").textContent, /（スクショ）。PadChord が止まっているので動きません/);
  assert.equal(screen.document.querySelector(".matched"), null);
  Object.assign(screen.state, { daemon_running: true, pad_connected: false, buttons: [], fired: [] });
  await screen.settle();
  assert.equal(screen.$("daemon-status").textContent, "パッドを待っています");
});

test("pressing_only_the_action_button_tells_what_is_missing", async () => {
  const screen = await open({ snapshot: { buttons: ["lb"] } });
  assert.match(screen.$("pressed").textContent, /LB: 先に −（BACK） を押し、そのまま LB を押すと動きます。/);
});

test("unsaved_conflict_is_not_tried_out", async () => {
  const screen = await open();
  await screen.choose(2, "lb");
  await screen.settle();
  // 「押してみる」は、常駐が従っている保存済みの内容で判定する。
  assert.deepEqual(screen.last("snapshot").config, DEFAULTS);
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
  const note = (index) => screen.row(index).element.querySelector(".replay");
  assert.equal(note(0).hidden, true);
  assert.equal(note(2).hidden, false);
  assert.match(note(2).textContent, /バックグラウンド録画.*オンのときだけ保存/);
  note(2).querySelector("button").click();
  assert.ok(screen.called("open_capture_settings"));
});

test("reset_can_be_undone_and_keeps_the_pause", async () => {
  const changed = { ...withBinding(1, { button: "y", keys: "ctrl+shift+f12" }), enabled: false };
  const screen = await open({ config: changed });
  screen.$("reset").click();
  await running.saved();
  assert.deepEqual(screen.saves().at(-1), { ...DEFAULTS, enabled: false });
  assert.equal(screen.$("reset").disabled, true);
  assert.equal(screen.document.activeElement, screen.$("undo"));
  screen.$("undo").click();
  await running.saved();
  assert.deepEqual(screen.saves().at(-1), changed);
  assert.equal(screen.$("undo").hidden, true);
});
