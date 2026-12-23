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
const STOPPED_TEXT = "PadBar が止まっているので、パッドを操作しても反応しません。";

/** 今の様子ごとの見出しと、押しても動かないときの理由。 */
const STATES = {
  running: { headline: "動いています" },
  waiting: { headline: "パッドを待っています" },
  paused: { headline: "一時停止中", reason: "一時停止中なので動きません" },
  stopped: { headline: "止まっています", reason: "PadBar が止まっているので動きません" },
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const shortcutLabel = (value) => value.replace("ctrl+shift+f", "Ctrl + Shift + F");

/** 画面を動かす。`invoke` は Rust 側のコマンドを呼ぶ関数で、テストでは差し替える。 */
export async function start(document, invoke) {
  const $ = (id) => document.getElementById(id);
  const row = (action) => document.querySelector(`[data-action="${action}"]`);
  /** 画面で選んでいる内容。重なりがあれば、まだ保存されていない。 */
  let draft = structuredClone(DEFAULTS);
  /** 保存済みで、常駐が従っている内容。 */
  let applied = draft;
  /** 「初期設定に戻す」を取り消したときに戻る内容。 */
  let undo = null;
  let startRequestedAt = null;
  let saving = Promise.resolve();

  // 同じ文字を書き直すと、読み上げソフトがそのたびに読み直す。
  const say = (id, text) => {
    if ($(id).textContent !== text) $(id).textContent = text;
  };
  const defaults = () => ({ ...structuredClone(DEFAULTS), enabled: draft.enabled });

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
    say("how", `${BUTTON_LABELS[draft.hold]} を押したまま、次のボタンを押すと動きます。`);
    for (const action of ACTIONS) {
      $(`${action}-button`).value = draft[action].button ?? "";
      $(`${action}-shortcut`).value = draft[action].shortcut;
    }
    $("reset").textContent = undo ? "取り消す" : "初期設定に戻す";
    $("reset").disabled = !undo && $("broken").hidden && same(draft, defaults());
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
  function save(choose = () => draft) {
    saving = saving.then(async () => {
      const config = structuredClone(choose());
      try {
        await invoke("save", { config });
        applied = config;
        $("broken").hidden = true;
        // 重なりが残っている間は、オン/オフだけを保存しても案内を消さない。
        if (!same(applied, draft)) return;
        showProblem(null);
        $("saved").textContent = "保存しました";
        $("saved").classList.remove("failed");
      } catch (error) {
        showProblem(error);
        $("saved").textContent = error?.actions
          ? "重なりを直すと保存されます"
          : "保存できませんでした。もう一度変えてみてください。";
        $("saved").classList.add("failed");
      }
      showDraft();
    });
    return saving;
  }

  function change(update) {
    undo = null;
    update();
    showDraft();
    return save();
  }

  // ボタンの重なりを直している途中でも、止める操作は必ず効かせる。
  // 経緯: add-pad-capture / テスト: pausing_works_even_while_buttons_conflict
  $("enabled").addEventListener("change", (event) => {
    draft.enabled = event.target.checked;
    save(() => ({ ...applied, enabled: draft.enabled }));
  });
  $("hold").addEventListener("change", (event) => change(() => (draft.hold = event.target.value)));
  for (const action of ACTIONS) {
    $(`${action}-button`).addEventListener("change", (event) =>
      change(() => (draft[action].button = event.target.value || null)),
    );
    $(`${action}-shortcut`).addEventListener("change", (event) =>
      change(() => (draft[action].shortcut = event.target.value)),
    );
  }
  $("reset").addEventListener("click", () => {
    const next = undo ? { ...undo, enabled: draft.enabled } : defaults();
    undo = undo || same(next, draft) ? null : draft;
    draft = next;
    showDraft();
    save();
  });
  $("open-capture-settings").addEventListener("click", () => invoke("open_capture_settings"));
  // disabled にするとフォーカスが外れ、キーボードではやり直しにくくなる。
  $("start").addEventListener("click", () => {
    if (startRequestedAt !== null) return;
    startRequestedAt = Date.now();
    $("start").setAttribute("aria-disabled", "true");
    $("stopped-text").textContent = "起動しています…";
    invoke("start_daemon");
  });

  function showSnapshot({ daemon_running: running, pad_connected: connected, buttons, actions }) {
    const state = !running ? "stopped" : !applied.enabled ? "paused" : !connected ? "waiting" : "running";
    document.body.dataset.state = state;
    say("daemon-status", STATES[state].headline);
    say("pad-status", connected ? "パッド: つながっています" : "パッド: つながっていません");
    showStopped(running);

    const works = state === "running";
    for (const action of ACTIONS) row(action).classList.toggle("matched", works && actions.includes(action));

    const names = buttons.map((button) => BUTTON_LABELS[button]).join(" ＋ ");
    const labels = actions.map((action) => ACTION_LABELS[action]).join("・");
    const hold = BUTTON_LABELS[applied.hold];
    const incomplete = ACTIONS.map((action) => applied[action].button).find((button) => buttons.includes(button));
    let text = names;
    if (!connected) text = "パッドをつなぐと、ここで試せます。";
    else if (!names) text = "パッドのボタンを押すと、ここに出ます。";
    else if (labels) text = `${names} → ${labels}${works ? "" : `（${STATES[state].reason}）`}`;
    else if (incomplete) text = `${names}: 先に ${hold} を押し、そのまま ${BUTTON_LABELS[incomplete]} を押すと動きます。`;
    say("pressed", text);
  }

  function showStopped(running) {
    const waiting = startRequestedAt !== null;
    if (running) {
      if (document.activeElement === $("start")) $("enabled").focus();
      say("stopped-text", STOPPED_TEXT);
    } else if (waiting && Date.now() - startRequestedAt > START_TIMEOUT_MS) {
      say("stopped-text", "起動できませんでした。PC を再起動しても直らなければ、PadBar を入れ直してください。");
    } else if (waiting) {
      return;
    }
    startRequestedAt = null;
    $("start").removeAttribute("aria-disabled");
    $("stopped").hidden = running;
  }

  const loaded = await invoke("load");
  draft = loaded.config;
  for (const action of ACTIONS) draft[action].button ??= null;
  applied = structuredClone(draft);
  $("broken").hidden = !loaded.broken;
  showDraft();

  const tick = async () => showSnapshot(await invoke("snapshot", { config: applied }));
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
