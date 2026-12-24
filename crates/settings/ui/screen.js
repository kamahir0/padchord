/** Game Bar が最初から受け付けるキー。 */
const GAME_BAR_KEYS = {
  "win+alt+printscreen": "スクショ",
  "win+alt+r": "録画の開始 / 停止",
  "win+alt+g": "直前30秒を保存",
  "win+alt+m": "録画中のマイクのオン / オフ",
  "win+g": "Game Bar を開く",
};
const REPLAY_KEYS = "win+alt+g";
const KEY_LABELS = {
  win: "Win", ctrl: "Ctrl", alt: "Alt", shift: "Shift",
  printscreen: "PrtScn", scrolllock: "ScrollLock", pause: "Pause",
  insert: "Insert", delete: "Delete", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown",
  up: "↑", down: "↓", left: "←", right: "→",
  space: "Space", tab: "Tab", enter: "Enter", escape: "Esc", backspace: "BackSpace",
  numpad_multiply: "テンキー *", numpad_add: "テンキー +", numpad_subtract: "テンキー -",
  numpad_decimal: "テンキー .", numpad_divide: "テンキー /",
};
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
  bindings: [
    { button: "lb", keys: "win+alt+printscreen" },
    { button: "rb", keys: "win+alt+r" },
    { button: "rt", keys: "win+alt+g" },
  ],
};
const ASSIGNABLE = Object.keys(BUTTON_LABELS).filter((button) => !HOLD_ONLY.includes(button));
const POLL_MS = 50;
const START_TIMEOUT_MS = 6000;
/** 登録の途中で押された修飾キーと、最後に押されたのが送れないキーだったか。 */
const NOTHING_TYPED = { modifiers: [], unusable: false };
const DOUBLE_CLICK_MS = 400;
const STOPPED_TEXT = "PadChord が止まっているので、パッドを操作しても反応しません。";

/** 今の様子ごとの見出しと、押しても動かないときの理由。 */
const STATES = {
  running: { headline: "動いています" },
  waiting: { headline: "パッドを待っています" },
  paused: { headline: "一時停止中", reason: "一時停止中なので動きません" },
  stopped: { headline: "止まっています", reason: "PadChord が止まっているので動きません" },
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** 画面を動かす。`invoke` は Rust 側のコマンドを呼ぶ関数で、テストでは差し替える。 */
export async function start(document, invoke) {
  const $ = (id) => document.getElementById(id);
  const rows = () => [...$("bindings").children];
  /** 画面で選んでいる内容。ボタンの重なりや、キーが未登録（null）の行があれば、まだ保存されていない。 */
  let draft = structuredClone(DEFAULTS);
  /** 保存済みで、常駐が従っている内容。 */
  let applied = draft;
  /** 「取り消す」で戻る内容と、戻した後にフォーカスを置く場所。 */
  let undo = null;
  /** 2つの行で使っていて、保存できないボタン。 */
  let conflict = null;
  /** キーを登録している行と、始めた時刻、これまでに押されたもの。 */
  let recording = null;
  let recordingSince = 0;
  let typed = NOTHING_TYPED;
  let recordings = Promise.resolve();
  /** 登録中の行の中を押してやめた。ボタンを選び直すところなので、行を残す。 */
  let stayedInRow = false;
  /** 登録をやめるために押したので、続く click では始め直さない。 */
  let stoppedByPress = false;
  let startRequestedAt = null;
  let saving = Promise.resolve();

  // 同じ文字を書き直すと、読み上げソフトがそのたびに読み直す。
  const say = (id, text) => {
    if ($(id).textContent !== text) $(id).textContent = text;
  };
  const defaults = () => ({ ...structuredClone(DEFAULTS), enabled: draft.enabled });
  const registered = () => ({ ...draft, bindings: draft.bindings.filter(({ keys }) => keys) });
  const unusedButton = () =>
    ASSIGNABLE.find((button) => !draft.bindings.some((binding) => binding.button === button));
  const keyLabel = (name) =>
    KEY_LABELS[name] ?? symbols[name] ?? name.replace("numpad", "テンキー ").replace(/^[a-z](\d*)$/, (key) => key.toUpperCase());
  const chordLabel = (keys) => keys.split("+").map(keyLabel).join(" + ");

  const option = (value, label) => {
    const element = document.createElement("option");
    element.value = value;
    element.textContent = label;
    return element;
  };
  function addRow() {
    const row = $("binding").content.firstElementChild.cloneNode(true);
    const index = $("bindings").childElementCount;
    const part = (name) => row.querySelector(name);
    part(".button").append(...ASSIGNABLE.map((button) => option(button, BUTTON_LABELS[button])));
    part(".button").addEventListener("change", (event) => {
      const binding = draft.bindings[index];
      binding.button = event.target.value;
      if (binding.keys) change();
      else showDraft();
    });
    part(".keys").addEventListener("click", (event) => {
      const stopped = stoppedByPress && event.detail > 0;
      stoppedByPress = false;
      if (!stopped && draft.bindings[index] !== recording) record(draft.bindings[index]);
    });
    part(".remove").addEventListener("click", (event) => {
      // ダブルクリックの2回目は、詰めて上がってきた次の行に当たる。
      // 経緯: bind-any-key / テスト: double_click_removes_only_one_row
      if (event.detail <= 1) remove(index);
    });
    part(".link").addEventListener("click", () => invoke("open_capture_settings"));
    $("bindings").append(row);
  }

  function showBinding(row, binding) {
    const { button, keys } = binding;
    const name = BUTTON_LABELS[button];
    const waiting = binding === recording;
    const soFar = typed.modifiers.length ? `${typed.modifiers.map(keyLabel).join(" + ")} + …` : "キーを押してください…";
    const text = waiting ? soFar : keys ? chordLabel(keys) : "キーを登録";
    const keysButton = row.querySelector(".keys");
    row.querySelector(".button").value = button;
    row.querySelector(".chord").textContent = text;
    row.querySelector(".change").hidden = waiting || !keys;
    keysButton.classList.toggle("waiting", waiting);
    keysButton.setAttribute("aria-label", waiting || !keys ? `${name} で送るキー: ${text}` : `${name} で送るキー: ${text}。変更する`);
    row.querySelector(".remove").setAttribute("aria-label", `${name} の割り当てを削除`);
    row.querySelector(".replay").hidden = waiting || keys !== REPLAY_KEYS;
    const meaning = row.querySelector(".meaning");
    const known = GAME_BAR_KEYS[keys];
    let explanation = "Game Bar でこのキーに割り当てた動作が動きます。";
    if (waiting && typed.modifiers.length) explanation = "続けてキーを押してください。手を離して Esc で最初から。";
    else if (waiting) explanation = "Win や Ctrl から1つずつ押しても登録できます。Esc でやめます。";
    else if (!keys) explanation = "キーを登録するまで、このボタンは動きません。";
    else if (known) explanation = `${known}（Game Bar の初期設定）`;
    if (meaning.textContent !== explanation) meaning.textContent = explanation;

    const overlaps = keys !== null && button === conflict;
    if (overlaps) row.querySelector(".button").setAttribute("aria-invalid", "true");
    else row.querySelector(".button").removeAttribute("aria-invalid");
    const problem = row.querySelector(".problem");
    let trouble = overlaps ? `${name} を2つの行で使っています。どちらかを変えてください。` : "";
    if (waiting && typed.unusable) trouble = "そのキーは使えません。別のキーを押してください。";
    if (problem.textContent !== trouble) problem.textContent = trouble;
    problem.hidden = !trouble;
  }

  function showDraft() {
    $("enabled").checked = draft.enabled;
    $("hold").value = draft.hold;
    $("guide-note").hidden = draft.hold !== "guide";
    say("how", `${BUTTON_LABELS[draft.hold]} を押したまま、下のボタンを押すと、その行のキーを送ります。`);
    while (rows().length > draft.bindings.length) rows().at(-1).remove();
    while (rows().length < draft.bindings.length) addRow();
    draft.bindings.forEach((binding, index) => showBinding(rows()[index], binding));
    $("empty").hidden = draft.bindings.length > 0;
    $("add").disabled = !unusedButton();
    $("undo").hidden = !undo;
    $("reset").disabled = $("broken").hidden && same(draft, defaults());
  }

  // 続けて変えても順番どおりに書く。最後に選んだものが必ず残る。
  function save(choose = registered, message = "保存しました") {
    saving = saving.then(async () => {
      const config = structuredClone(choose());
      try {
        await invoke("save", { config });
        applied = config;
        $("broken").hidden = true;
        // 重なりが残っている間は、オン/オフだけを保存しても案内を消さない。
        if (!same(applied, registered())) return;
        conflict = null;
        $("saved").textContent = message;
        $("saved").classList.remove("failed");
      } catch (error) {
        conflict = error?.kind === "duplicateButton" ? error.button : null;
        $("saved").textContent = conflict
          ? "重なりを直すと保存されます"
          : "保存できませんでした。もう一度変えてみてください。";
        $("saved").classList.add("failed");
      }
      showDraft();
    });
    return saving;
  }

  function change(update = () => {}) {
    undo = null;
    update();
    showDraft();
    return save();
  }

  /** 画面だけでは元に戻しにくい変更の直後に、取り消せるようにする。 */
  function replace(next, message, focusAfterUndo, before = draft) {
    undo = { draft: before, focus: focusAfterUndo };
    draft = next;
    showDraft();
    return save(registered, message);
  }

  function remove(index) {
    const { button, keys } = draft.bindings[index];
    const bindings = draft.bindings.filter((_, other) => other !== index);
    if (keys) {
      replace({ ...draft, bindings }, `${BUTTON_LABELS[button]} を削除しました`, () => rows()[index]?.querySelector(".remove"));
    } else {
      draft.bindings = bindings;
      showDraft();
    }
    (rows()[Math.min(index, rows().length - 1)]?.querySelector(".remove") ?? $("add")).focus();
  }

  /** 次に押されたキーを、その行で送るキーにする。前の登録が終わってから始める。 */
  function record(binding) {
    recordings = recordings.then(() => recordNow(binding));
  }

  async function recordNow(binding) {
    const row = () => rows()[draft.bindings.indexOf(binding)];
    if (!row()) return;
    undo = null;
    recording = binding;
    recordingSince = Date.now();
    typed = NOTHING_TYPED;
    stayedInRow = false;
    showDraft();
    row().querySelector(".keys").focus();
    const keys = await invoke("record_keys").catch(() => null);
    recording = null;
    // 待っている間に、行を消した、または初期設定に戻したときは、押されたキーを使わない。
    if (!row()) return showDraft();

    const others = draft.bindings.filter((other) => other !== binding);
    if (keys) {
      const index = draft.bindings.indexOf(binding);
      const next = { ...draft, bindings: draft.bindings.with(index, { ...binding, keys }) };
      // 足したばかりの行なら、取り消すと行ごとなくなる。
      const before = binding.keys ? draft : { ...draft, bindings: others };
      return replace(next, "保存しました", () => rows()[index]?.querySelector(".keys") ?? $("add"), before);
    }
    if (!stayedInRow) {
      if (!conflict) {
        $("saved").textContent = "キーの登録をやめました";
        $("saved").classList.remove("failed");
      }
      if (!binding.keys) {
        if (row().contains(document.activeElement)) $("add").focus();
        draft.bindings = others;
      }
    }
    showDraft();
  }

  // ボタンの重なりを直している途中でも、止める操作は必ず効かせる。
  // 経緯: add-pad-capture / テスト: pausing_works_even_while_buttons_conflict
  $("enabled").addEventListener("change", (event) => {
    draft.enabled = event.target.checked;
    save(() => ({ ...applied, enabled: draft.enabled }));
  });
  $("hold").addEventListener("change", (event) => change(() => (draft.hold = event.target.value)));
  $("add").addEventListener("click", (event) => {
    if (event.detail > 1) return;
    const binding = { button: unusedButton(), keys: null };
    draft.bindings.push(binding);
    showDraft();
    record(binding);
  });
  // 登録中はキーボードが使えないので、マウスで画面のどこかを押せばやめられるようにする。
  document.addEventListener(
    "pointerdown",
    ({ target }) => {
      stoppedByPress = false;
      // 始めるために押したのがダブルクリックだったときは、続ける。
      if (!recording || Date.now() - recordingSince < DOUBLE_CLICK_MS) return;
      const row = target.closest(".binding");
      stayedInRow = row !== null && row === rows()[draft.bindings.indexOf(recording)];
      stoppedByPress = target.closest(".keys.waiting") !== null;
      invoke("cancel_recording");
    },
    true,
  );
  $("reset").addEventListener("click", () => {
    replace(defaults(), "初期設定に戻しました", () => $("reset"));
    $("undo").focus();
  });
  $("undo").addEventListener("click", () => {
    const { draft: previous, focus } = undo;
    draft = { ...previous, enabled: draft.enabled };
    undo = null;
    showDraft();
    save(registered, "取り消しました");
    focus()?.focus();
  });
  // disabled にするとフォーカスが外れ、キーボードではやり直しにくくなる。
  $("start").addEventListener("click", () => {
    if (startRequestedAt !== null) return;
    startRequestedAt = Date.now();
    $("start").setAttribute("aria-disabled", "true");
    $("stopped-text").textContent = "起動しています…";
    invoke("start_daemon");
  });

  function showSnapshot({ daemon_running: running, pad_connected: connected, buttons, fired, modifiers, unsupported_key: unusable }) {
    const state = !running ? "stopped" : !applied.enabled ? "paused" : !connected ? "waiting" : "running";
    document.body.dataset.state = state;
    say("daemon-status", STATES[state].headline);
    say("pad-status", connected ? "パッド: つながっています" : "パッド: つながっていません");
    showStopped(running);
    if (recording && !same(typed, { modifiers, unusable })) {
      typed = { modifiers, unusable };
      showDraft();
    }

    const works = state === "running";
    const sent = applied.bindings.filter(({ button }) => fired.includes(button));
    draft.bindings.forEach((binding, index) =>
      rows()[index].classList.toggle("matched", works && sent.some((other) => same(other, binding))),
    );

    const names = buttons.map((button) => BUTTON_LABELS[button]).join(" ＋ ");
    const labels = sent
      .map(({ keys }) => chordLabel(keys) + (GAME_BAR_KEYS[keys] ? `（${GAME_BAR_KEYS[keys]}）` : ""))
      .join("・");
    const hold = BUTTON_LABELS[applied.hold];
    const incomplete = applied.bindings.find(({ button }) => buttons.includes(button))?.button;
    let text = names;
    if (!connected) text = "パッドをつなぐと、ここで試せます。";
    else if (!names) text = "パッドのボタンを押すと、ここに出ます。";
    else if (labels) text = `${names} → ${labels}${works ? "" : `。${STATES[state].reason}`}`;
    else if (incomplete) text = `${names}: 先に ${hold} を押し、そのまま ${BUTTON_LABELS[incomplete]} を押すと動きます。`;
    say("pressed", text);
  }

  function showStopped(running) {
    const waiting = startRequestedAt !== null;
    if (running) {
      if (document.activeElement === $("start")) $("enabled").focus();
      say("stopped-text", STOPPED_TEXT);
    } else if (waiting && Date.now() - startRequestedAt > START_TIMEOUT_MS) {
      say("stopped-text", "起動できませんでした。PC を再起動しても直らなければ、PadChord を入れ直してください。");
    } else if (waiting) {
      return;
    }
    startRequestedAt = null;
    $("start").removeAttribute("aria-disabled");
    $("stopped").hidden = running;
  }

  const [loaded, symbols] = await Promise.all([invoke("load"), invoke("symbols")]);
  // 日本語配列では、「¥」と「ろ」のキーがどちらも \ を返す。
  if (symbols.oem_102 && symbols.oem_102 === symbols.oem_5) symbols.oem_102 = "ろ";
  draft = loaded.config;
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
