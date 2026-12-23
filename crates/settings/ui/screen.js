const ACTIONS = ["screenshot", "record", "replay"];
const ACTION_LABELS = { screenshot: "スクショ", record: "録画の開始 / 停止", replay: "直前30秒を保存" };
const STANDARD_KEYS = { screenshot: "Win + Alt + PrtScn", record: "Win + Alt + R", replay: "Win + Alt + G" };
const BUTTON_LABELS = {
  lb: "LB", rb: "RB", lt: "LT", rt: "RT",
  a: "A", b: "B", x: "X", y: "Y",
  up: "十字キー 上", down: "十字キー 下", left: "十字キー 左", right: "十字キー 右",
  ls: "左スティック押し込み", rs: "右スティック押し込み",
  start: "＋（START）", back: "−（BACK）", guide: "HOME",
};
const HOLD_ONLY = ["back", "guide"];
const DEFAULTS = {
  enabled: true,
  hold: "back",
  screenshot: { button: "lb", shortcut: "standard" },
  record: { button: "rb", shortcut: "standard" },
  replay: { button: "rt", shortcut: "standard" },
};
const POLL_MS = 50;
const START_TIMEOUT_MS = 6000;
const STOPPED_TEXT = "常駐が止まっているので、パッドを操作しても反応しません。";

const shortcutLabel = (value) => value.replace("ctrl+shift+f", "Ctrl + Shift + F");

/** 画面を動かす。`invoke` は Rust 側のコマンドを呼ぶ関数で、テストでは差し替える。 */
export async function start(document, invoke) {
  const $ = (id) => document.getElementById(id);
  const row = (action) => document.querySelector(`[data-action="${action}"]`);
  /** 画面で選んでいる内容。重なりがあれば、まだ保存されていない。 */
  let draft = structuredClone(DEFAULTS);
  /** 保存済みで、常駐が従っている内容。 */
  let applied = draft;
  let startRequestedAt = null;
  let saving = Promise.resolve();

  const option = (value, label) => {
    const element = document.createElement("option");
    element.value = value;
    element.textContent = label;
    return element;
  };
  for (const action of ACTIONS) {
    $(`${action}-button`).append(
      ...Object.entries(BUTTON_LABELS)
        .filter(([value]) => !HOLD_ONLY.includes(value))
        .map(([value, label]) => option(value, label)),
      option("", "使わない"),
    );
    $(`${action}-shortcut`).append(
      option("standard", `標準（${STANDARD_KEYS[action]}）`),
      ...Array.from({ length: 12 }, (_, i) => `ctrl+shift+f${i + 1}`).map((v) => option(v, shortcutLabel(v))),
    );
  }

  function showDraft() {
    $("enabled").checked = draft.enabled;
    $("hold").value = draft.hold;
    $("guide-note").hidden = draft.hold !== "guide";
    for (const action of ACTIONS) {
      $(`${action}-button`).value = draft[action].button ?? "";
      $(`${action}-shortcut`).value = draft[action].shortcut;
    }
  }

  function showProblem(error) {
    for (const action of ACTIONS) {
      $(`${action}-problem`).hidden = true;
      for (const part of ["button", "shortcut"]) $(`${action}-${part}`).removeAttribute("aria-invalid");
    }
    if (!error) return;
    const part = { duplicateButton: "button", duplicateShortcut: "shortcut" }[error.kind];
    if (!part) return;
    const [first, second] = error.actions;
    for (const [action, other] of [[first, second], [second, first]]) {
      const value = draft[action][part];
      const name = part === "button" ? BUTTON_LABELS[value] : shortcutLabel(value);
      const problem = $(`${action}-problem`);
      problem.textContent = `${name} は「${ACTION_LABELS[other]}」と重なっています。どちらかを変えてください。`;
      problem.hidden = false;
      $(`${action}-${part}`).setAttribute("aria-invalid", "true");
    }
  }

  // 続けて変えても順番どおりに書く。最後に選んだものが必ず残る。
  function save() {
    const config = structuredClone(draft);
    saving = saving.then(async () => {
      try {
        await invoke("save", { config });
        applied = config;
        $("broken").hidden = true;
        showProblem(null);
        $("saved").textContent = "保存しました";
        $("saved").classList.remove("failed");
      } catch (error) {
        showProblem(error);
        $("saved").textContent = error?.actions
          ? "まだ保存していません"
          : "保存できませんでした。もう一度変えてみてください。";
        $("saved").classList.add("failed");
      }
    });
    return saving;
  }

  function change(update) {
    update();
    showDraft();
    return save();
  }

  $("enabled").addEventListener("change", (event) => change(() => (draft.enabled = event.target.checked)));
  $("hold").addEventListener("change", (event) => change(() => (draft.hold = event.target.value)));
  for (const action of ACTIONS) {
    $(`${action}-button`).addEventListener("change", (event) =>
      change(() => (draft[action].button = event.target.value || null)),
    );
    $(`${action}-shortcut`).addEventListener("change", (event) =>
      change(() => (draft[action].shortcut = event.target.value)),
    );
  }
  $("reset").addEventListener("click", () => change(() => (draft = structuredClone(DEFAULTS))));
  $("open-capture-settings").addEventListener("click", () => invoke("open_capture_settings"));
  $("start").addEventListener("click", () => {
    startRequestedAt = Date.now();
    $("start").disabled = true;
    $("stopped-text").textContent = "起動しています…";
    invoke("start_daemon");
  });

  function showSnapshot({ daemon_running: running, pad_connected: connected, buttons }) {
    $("daemon-status").textContent = !running ? "止まっています" : applied.enabled ? "動いています" : "一時停止中";
    document.body.dataset.state = !running ? "stopped" : applied.enabled ? "running" : "paused";
    $("pad-status").textContent = connected ? "パッド: つながっています" : "パッド: つながっていません";

    $("stopped").hidden = running;
    if (running) {
      startRequestedAt = null;
      $("stopped-text").textContent = STOPPED_TEXT;
    } else if (startRequestedAt !== null && Date.now() - startRequestedAt > START_TIMEOUT_MS) {
      startRequestedAt = null;
      $("stopped-text").textContent =
        "起動できませんでした。PC を再起動しても直らなければ、PadBar を入れ直してください。";
    }
    if (startRequestedAt === null) $("start").disabled = false;

    const held = buttons.includes(applied.hold);
    for (const action of ACTIONS) {
      row(action).classList.toggle("matched", held && buttons.includes(applied[action].button));
    }
    const matched = ACTIONS.find((action) => row(action).classList.contains("matched"));
    const names = buttons.map((button) => BUTTON_LABELS[button]).join(" ＋ ");
    $("pressed").textContent = !names
      ? "パッドのボタンを押すと、ここに出ます。"
      : matched
        ? `${names} → ${ACTION_LABELS[matched]}`
        : names;
  }

  const loaded = await invoke("load");
  draft = loaded.config;
  for (const action of ACTIONS) draft[action].button ??= null;
  applied = structuredClone(draft);
  $("broken").hidden = !loaded.broken;
  showDraft();

  const tick = async () => showSnapshot(await invoke("snapshot"));
  await tick();
  let busy = false;
  const timer = setInterval(async () => {
    if (busy || document.hidden) return;
    busy = true;
    try {
      await tick();
    } finally {
      busy = false;
    }
  }, POLL_MS);
  return { stop: () => clearInterval(timer), saved: () => saving };
}
