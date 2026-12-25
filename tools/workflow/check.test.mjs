import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { breakStamp, checkCommit, checkCommits, checkTree, fingerprint, listedTests, testBody, toReport } from "./check.mjs";

const CONFIG = {
  requirements: "REQUIREMENTS.md",
  manualChecks: "docs/manual-check.md",
  sourceExtensions: [".rs"],
  testPaths: ["(^|/)tests/"],
  testNamePatterns: ["\\bfn {name}\\s*\\("],
  docsPaths: ["\\.md$"],
  spikePaths: ["^spike/"],
  ignore: [".git"],
  verify: [],
};
const sections = (...titles) => titles.map((title) => `## ${title}\n\n> 中身\n`).join("\n");
const OLD_PROPOSAL = sections("要望の原文", "解釈", "判断", "仮決め", "壊してはいけないこと");
const PROPOSAL = `${OLD_PROPOSAL}\n${sections("先に確かめること", "別の AI のレビュー", "確かめていないこと")}`;
const unconfirmed = PROPOSAL.replace("## 先に確かめること\n\n> 中身", "## 先に確かめること\n\n- [ ] 実物で反応する");
const spec = (verify) =>
  `### Requirement: 反応\n\n1回だけ反応する MUST（要件: C1）\n\n#### Scenario: 押す\n\n- **WHEN** 押す\n- **THEN** 反応する\n${verify}\n`;

let root;
// git フックの中で走っても、本物の repo ではなく一時フォルダを見るようにする。
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
const git = (...args) => execFileSync("git", args, { cwd: root, env, stdio: "pipe" });
const write = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

beforeEach(() => {
  for (const key of Object.keys(process.env)) if (key.startsWith("GIT_")) delete process.env[key];
  root = mkdtempSync(join(tmpdir(), "workflow-"));
  write("workflow.config.json", JSON.stringify(CONFIG));
  write("REQUIREMENTS.md", "- **C1** 反応する\n");
  write("docs/manual-check.md", "## M1 実物で見る\n");
  write("tests/a.rs", "fn fires_once() {}\n");
  write("openspec/specs/pad/spec.md", spec("- **検証**: 自動 fires_once"));
  write("openspec/changes/archive/2026-01-02-add-pad/proposal.md", OLD_PROPOSAL);
  write("src/a.rs", "// 経緯: add-pad / テスト: fires_once\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const onlyProblem = (pattern) => {
  const { problems } = checkTree(root);
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0], pattern);
};

const CLEAN = { problems: [], pending: [] };

test("そろっていれば問題なし", () => assert.deepEqual(checkTree(root), CLEAN));

test("要件のファイルがなければ止める", () => {
  rmSync(join(root, "REQUIREMENTS.md"));
  onlyProblem(/要件のファイル REQUIREMENTS\.md がない/);
});

test("仕様が指す要件が見つからなければ、書き方が崩れたとみて止める", () => {
  write("openspec/specs/sound/spec.md", spec("- **検証**: 自動 fires_once").replace("要件: C1", "根幹: C1、合意: add-pad"));
  for (const text of ["- C1: 反応する\n", "", "<!--\n- **C1** 反応する\n-->\n"]) {
    write("REQUIREMENTS.md", text);
    onlyProblem(/REQUIREMENTS\.md: C1 が見つからない/);
  }
  // 要件をやめる作業の途中では、仕様のほうが後から変わる。
  write("openspec/changes/remove-pad/proposal.md", PROPOSAL);
  const { problems, pending } = checkTree(root);
  assert.deepEqual(problems, []);
  assert.match(pending.join("\n"), /REQUIREMENTS\.md: C1 が見つからない/);
});

test("まだ作っていない要件は、残りとして知らせるだけにする", () => {
  write("REQUIREMENTS.md", "- **C1** 反応する\n- **C10** 静か\n");
  assert.deepEqual(checkTree(root), { problems: [], pending: ["REQUIREMENTS.md: C10 はまだ作っていない"] });
});

test("前にあった要件の仕様が消えたら、前の版の書き方でも止める", () => {
  write("openspec/changes/archive/2026-01-02-add-pad/specs/pad/spec.md", spec("").replace("要件: C1", "根幹: C1, C2"));
  write("REQUIREMENTS.md", "- **C1** 反応する\n- **C2** 静か\n");
  onlyProblem(/C2 に対応する仕様がなくなった/);
});

test("作業中の差分も仕様として数える", () => {
  write("REQUIREMENTS.md", "- **C1** 反応する\n- **C2** 静か\n");
  write("openspec/changes/quiet/proposal.md", PROPOSAL);
  write("openspec/changes/quiet/specs/pad/spec.md", spec("- **検証**: 手動 M1").replace("C1", "C2"));
  assert.deepEqual(checkTree(root), CLEAN);
});

test("シナリオに検証の行がない", () => {
  write("openspec/specs/pad/spec.md", spec(""));
  onlyProblem(/検証の行がない/);
});

test("シナリオのテストが実在しない", () => {
  write("openspec/specs/pad/spec.md", spec("- **検証**: 自動 missing"));
  onlyProblem(/テスト missing がない/);
});

test("シナリオの手動項目が実在しない", () => {
  write("openspec/specs/pad/spec.md", spec("- **検証**: 手動 M9"));
  onlyProblem(/手動項目 M9 がない/);
});

test("消す仕様には検証の行を求めない", () => {
  write("openspec/changes/drop/proposal.md", PROPOSAL);
  write("openspec/changes/drop/specs/pad/spec.md", "## REMOVED Requirements\n\n#### Scenario: 旧\n\n- **WHEN** 押す\n");
  assert.deepEqual(checkTree(root), CLEAN);
});

test("作業中の不足は残りとして数え、止めない", () => {
  write("REQUIREMENTS.md", "- **C1** 反応する\n- **C2** 静か\n- **C3** 速い\n");
  write("openspec/changes/quiet/proposal.md", PROPOSAL);
  write("openspec/changes/quiet/specs/pad/spec.md", spec("- **検証**: 自動 later").replace("C1", "C2"));
  const { problems, pending } = checkTree(root);
  assert.deepEqual(problems, []);
  assert.equal(pending.length, 2, pending.join("\n"));
});

test("作業中でも、確定した仕様の不足は止める", () => {
  write("openspec/changes/quiet/proposal.md", PROPOSAL);
  write("tests/a.rs", "");
  write("src/a.rs", "");
  onlyProblem(/openspec\/specs\/pad\/spec\.md: .*fires_once がない/);
});

test("作業中の変更で外す仕様や書き換える仕様には、古いテストを求めない", () => {
  write("openspec/changes/quiet/proposal.md", PROPOSAL);
  write("tests/a.rs", "fn renamed() {}\n");
  write("src/a.rs", "");
  write("openspec/changes/quiet/specs/pad/spec.md", "## REMOVED Requirements\n\n### Requirement: 反応\n");
  assert.deepEqual(checkTree(root).problems, []);
  write("openspec/changes/quiet/specs/pad/spec.md", `## MODIFIED Requirements\n\n${spec("- **検証**: 自動 renamed")}`);
  assert.deepEqual(checkTree(root).problems, []);
  // 別の仕様にある同じ名前の要件は、外したことにならない。
  write("openspec/changes/quiet/specs/other/spec.md", "## REMOVED Requirements\n\n### Requirement: 反応\n");
  rmSync(join(root, "openspec/changes/quiet/specs/pad"), { recursive: true });
  onlyProblem(/openspec\/specs\/pad\/spec\.md: .*fires_once がない/);
});

test("外す仕様の後ろに書いた、足す仕様も見る", () => {
  write("openspec/changes/quiet/proposal.md", PROPOSAL);
  const added = spec("- **検証**: 自動 later").replace("反応\n", "静か\n");
  write(
    "openspec/changes/quiet/specs/pad/spec.md",
    `## REMOVED Requirements\n\n### Requirement: 反応\n\n## ADDED Requirements\n\n${added}`,
  );
  assert.match(checkTree(root).pending.join("\n"), /later がない/);
});

test("コメントの経緯が実在しない", () => {
  write("src/a.rs", "// 経緯: gone / テスト: fires_once\n");
  onlyProblem(/src\/a\.rs:1: 変更記録 gone がない/);
});

test("コメントに守るテストが書かれていない", () => {
  write("src/a.rs", "// 経緯: add-pad\n");
  onlyProblem(/「テスト:」か「手動:」がない/);
});

test("ひな形のままのお願いは空とみなす", () => {
  write("openspec/changes/x/proposal.md", PROPOSAL.replace("> 中身", "> <!-- 人間の言葉をそのまま -->"));
  onlyProblem(/「お願いの原文」が空/);
});

const commitBase = () => {
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=/dev/null", "commit", "-qm", "base");
};

test("要件の変更には人間の発言が要る", () => {
  commitBase();
  write("REQUIREMENTS.md", "- **C1** 変えた\n");
  git("add", "-A");
  assert.match(checkCommit(root, "変更")[0], /Requirements-Approved/);
  assert.deepEqual(checkCommit(root, "変更\n\nRequirements-Approved: 「C1 を変えて」"), []);
});

test("既存テストの変更には変更記録が要る", () => {
  commitBase();
  write("tests/a.rs", "fn fires_twice() {}\n");
  git("add", "-A");
  assert.match(checkCommit(root, "変更")[0], /Change:/);
  assert.match(checkCommit(root, "変更\n\nChange: gone")[0], /gone がない/);
  assert.deepEqual(checkCommit(root, "変更\n\nChange: add-pad"), []);
});

test("テストの移動も変更として扱う", () => {
  commitBase();
  git("mv", "tests/a.rs", "tests/b.rs");
  assert.match(checkCommit(root, "移動")[0], /tests\/a\.rs/);
});

test("テストを足すだけなら変更記録は要らない", () => {
  commitBase();
  write("tests/a.rs", "fn fires_once() {}\nfn more() {}\n");
  write("tests/b.rs", "fn other() {}\n");
  git("add", "-A");
  assert.deepEqual(checkCommit(root, "追加"), []);
});

test("すでに作ったコミットも、コミットのときに見る決まりで見る", () => {
  commitBase();
  const text = (...args) => String(git(...args)).trim();
  /** フックを通さずにコミットして、その名前を返す。 */
  const commit = (message) => {
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=/dev/null", "commit", "-qm", message);
    return text("rev-parse", "HEAD");
  };
  const base = text("rev-parse", "HEAD");
  write("REQUIREMENTS.md", "- **C1** 変えた\n");
  const unapproved = commit("要件を変える");
  write("REQUIREMENTS.md", "- **C1** もう一度変えた\n");
  const approved = commit("了承を得て変える\n\nRequirements-Approved: 「C1 を変えて」");
  write("tests/a.rs", "fn fires_twice() {}\n");
  commit("テストを変える");

  const problems = checkCommits(root, `${base}..HEAD`);
  assert.equal(problems.length, 2, problems.join("\n"));
  assert.match(problems[0], /^[0-9a-f]{7} 要件を変える: REQUIREMENTS\.md を変えるには/);
  assert.match(problems[1], /^[0-9a-f]{7} テストを変える: 既存テストを変えるには/);
  assert.deepEqual(checkCommits(root, base), [], "最初のコミットは、コミットのときにも見ない");

  // 枝の合流は見ない。合流した先との違いには、枝のコミットで見終わった変更が入っている。
  git("checkout", "-q", "-b", "side");
  write("tests/a.rs", "fn fires_thrice() {}\n");
  commit("枝でテストを変える\n\nChange: add-pad");
  git("checkout", "-q", "-");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=/dev/null", "merge", "-q", "--no-ff", "-m", "合流", "side");
  assert.deepEqual(checkCommits(root, "HEAD~1..HEAD"), []);
  // 確かめるための一時フォルダを残さず、今の作業フォルダも変えない。
  assert.equal(text("status", "--porcelain"), "");
  assert.equal(text("worktree", "list").split("\n").length, 1);

  // フックや git rebase -x の中では、git がこの2つを渡す。あっても、呼び出し元のリポジトリには触らない。
  write("src/staged.rs", "fn staged() {}\n");
  git("add", "-A");
  const head = text("rev-parse", "HEAD");
  Object.assign(process.env, { GIT_DIR: join(root, ".git"), GIT_INDEX_FILE: join(root, ".git/index") });
  try {
    assert.equal(checkCommits(root, `${base}..${unapproved}`).length, 1);
  } finally {
    delete process.env.GIT_DIR;
    delete process.env.GIT_INDEX_FILE;
  }
  assert.deepEqual([text("rev-parse", "HEAD"), text("status", "--porcelain")], [head, "A  src/staged.rs"]);
  git("rm", "-qf", "--cached", "src/staged.rs");
  rmSync(join(root, "src/staged.rs"));

  const run = (...args) => spawnSync("node", [fileURLToPath(new URL("./check.mjs", import.meta.url)), ...args], { cwd: root, env, encoding: "utf8" });
  const failed = run("--commits", `${base}..${unapproved}`);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /^✗ [0-9a-f]{7} 要件を変える: /);
  assert.equal(run("--commits", `${unapproved}..${approved}`).status, 0);
  assert.match(run("--commits").stderr, /^✗ 使い方: /);
  assert.match(run("--commits", "gone..HEAD").stderr, /^✗ .*gone/s);
});

test("進め方を入れる前のコミットは見ない", () => {
  rmSync(join(root, "workflow.config.json"));
  commitBase();
  write("REQUIREMENTS.md", "- **C1** 変えた\n");
  git("add", "-A");
  const commit = (message) => {
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=/dev/null", "commit", "-qm", message);
  };
  commit("入れる前");
  assert.deepEqual(checkCommits(root, "HEAD~1..HEAD"), []);
  // 入っていた設定を外すコミットは、コミットのときと同じように止める。
  write("workflow.config.json", JSON.stringify(CONFIG));
  commit("入れる");
  rmSync(join(root, "workflow.config.json"));
  write("REQUIREMENTS.md", "- **C1** さらに変えた\n");
  commit("設定を外す");
  const problems = checkCommits(root, "HEAD~1..HEAD");
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(problems[0], /設定を外す: workflow\.config\.json に .* がない/);
});

const IN_SOURCE = { ...CONFIG, inSourceTestPatterns: ["^mod tests\\s*\\{"] };
const withTests = (...tests) =>
  `fn send() {\n    wait();\n}\n\n#[cfg(test)]\nmod tests {\n${tests.map((name) => `    #[test]\n    fn ${name}() {}\n`).join("")}}\n`;

test("ソースの中に書いたテストを名指しできる", () => {
  write("workflow.config.json", JSON.stringify(IN_SOURCE));
  write("src/send.rs", `// 経緯: add-pad / テスト: holds\n${withTests("holds")}`);
  write("openspec/specs/pad/spec.md", spec("- **検証**: 自動 holds"));
  assert.deepEqual(checkTree(root), CLEAN);
  // テストより前に書いた関数は、テストではない。
  write("openspec/specs/pad/spec.md", spec("- **検証**: 自動 send"));
  onlyProblem(/テスト send がない/);
  // 設定しなければ、ソースの中は探さない。
  write("workflow.config.json", JSON.stringify(CONFIG));
  write("openspec/specs/pad/spec.md", spec("- **検証**: 自動 holds"));
  assert.equal(checkTree(root).problems.length, 2);
});

test("ソースの中のテストを消す・変えるときだけ、変更記録が要る", () => {
  write("workflow.config.json", JSON.stringify(IN_SOURCE));
  write("src/send.rs", withTests("holds"));
  commitBase();
  const staged = (text) => {
    write("src/send.rs", text);
    git("add", "-A");
    return checkCommit(root, "変更");
  };
  assert.deepEqual(staged(withTests("holds").replace("    wait();\n", "")), [], "ソースの行を消しただけ");
  // git は、消した関数の後ろの空行も消したとみなす。その空行は、テストとの間の空行でもある。
  const above = withTests("holds").replace("\n#[cfg(test)]", "\nfn extra() {}\n\n#[cfg(test)]");
  write("src/send.rs", above);
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=/dev/null", "commit", "-qm", "関数を足す");
  assert.deepEqual(staged(withTests("holds")), [], "テストのすぐ上の関数を消しただけ");
  assert.deepEqual(staged(withTests("holds", "more")), [], "テストを足しただけ");
  assert.match(staged(withTests("renamed"))[0], /既存テストを変えるには「Change: <変更記録の名前>」が要る: src\/send\.rs/);
  // 使う人の git の設定で、差分の読み方が変わらない。
  for (const [key, value] of [["color.ui", "always"], ["diff.external", "echo"]]) {
    git("config", key, value);
    assert.match(staged(withTests("renamed"))[0], /Change:/, key);
    git("config", "--unset", key);
  }
  git("config", "diff.interHunkContext", "10");
  assert.deepEqual(staged(withTests("holds", "more").replace("wait()", "wait_longer()")), [], "ソースの変更と、テストの追加");
  git("config", "--unset", "diff.interHunkContext");
  assert.match(staged(withTests("holds").replace("#[cfg(test)]\n", ""))[0], /Change:/, "テストの囲みの印を外した");
  assert.match(staged("fn send() {}\n")[0], /Change:/, "テストごと消した");
  rmSync(join(root, "src/send.rs"));
  git("add", "-A");
  assert.match(checkCommit(root, "削除")[0], /Change:/);
  assert.deepEqual(checkCommit(root, "削除\n\nChange: add-pad"), []);
});

test("前提を確かめる前でも、ソースの中のテストだけなら書ける", () => {
  write("workflow.config.json", JSON.stringify(IN_SOURCE));
  write("src/send.rs", "fn send() {\n    wait();\n}\n");
  write("openspec/changes/x/proposal.md", unconfirmed);
  commitBase();
  write("src/send.rs", withTests("holds"));
  git("add", "-A");
  assert.deepEqual(checkCommit(root, "テスト"), []);
  write("src/send.rs", withTests("holds").replace("wait()", "wait_longer()"));
  git("add", "-A");
  assert.match(checkCommit(root, "実装")[0], /確かめる前に作り始めている/);
});

test("2つ目以降のテストの名前も確かめる", () => {
  write("src/a.rs", "// 経緯: add-pad / テスト: fires_once, missing\n");
  onlyProblem(/テスト missing がない/);
});

test("先に確かめることは、作業を始めるときに書く", () => {
  write("openspec/changes/x/proposal.md", OLD_PROPOSAL);
  onlyProblem(/「先に確かめること」が空/);
});

test("レビューと確かめていない前提は、しまうまでに埋める", () => {
  const proposal = unconfirmed.replace("## 別の AI のレビュー\n\n> 中身", "## 別の AI のレビュー\n\n<!-- 指摘 -->");
  write("openspec/changes/x/proposal.md", proposal);
  const working = checkTree(root);
  assert.deepEqual(working.problems, []);
  assert.match(working.pending.join("\n"), /「別の AI のレビュー」が空[\s\S]*まだ確かめていない: 実物で反応する/);

  rmSync(join(root, "openspec/changes/x"), { recursive: true });
  write("openspec/changes/archive/2026-01-03-x/proposal.md", proposal);
  assert.equal(checkTree(root).problems.length, 2);
});

test("壊して落ちるのを見たテストだけを、守られていると認める", () => {
  const entry = { file: "src/a.rs", from: "a", to: "b", test: "fires_once" };
  const stamped = { ...entry, confirmed: breakStamp(entry, "fn fires_once() {}") };
  write("src/a.rs", "// 経緯: x / テスト: fires_once\n");
  write("openspec/changes/x/proposal.md", PROPOSAL);
  const pending = () => checkTree(root).pending.join("\n");
  assert.match(pending(), /fires_once が落ちるのをまだ見ていない/);
  write("openspec/changes/x/breaks.json", JSON.stringify([entry]));
  assert.match(pending(), /まだ見ていない/);
  write("openspec/changes/x/breaks.json", JSON.stringify([stamped]));
  assert.equal(pending(), "");
  // 落ちるのを確かめた後に壊し方かテストの中身を変えたら、見直しになる。
  write("openspec/changes/x/breaks.json", JSON.stringify([{ ...stamped, to: "c" }]));
  assert.match(pending(), /まだ見ていない/);
  write("openspec/changes/x/breaks.json", JSON.stringify([stamped]));
  write("tests/a.rs", "fn fires_once() { return; }\n");
  assert.match(pending(), /まだ見ていない/);
});

test("前提を確かめる前に、作り始めない", () => {
  write("openspec/changes/x/proposal.md", unconfirmed);
  commitBase();
  write("spike/probe.rs", "fn main() {}\n");
  write("docs/memo.md", "結果\n");
  git("add", "-A");
  assert.deepEqual(checkCommit(root, "試作"), []);
  write("src/b.rs", "fn main() {}\n");
  git("add", "-A");
  assert.match(checkCommit(root, "実装")[0], /確かめる前に作り始めている:[^]*実物で反応する/);
  assert.deepEqual(checkCommit(root, "誤字\n\nUnrelated: 作業中の変更とは別の誤字"), []);
  assert.deepEqual(checkCommit(root, "別の修正\n\nChange: add-pad"), []);
  write("openspec/changes/x/proposal.md", PROPOSAL);
  assert.deepEqual(checkCommit(root, "実装"), []);
});

test("古い形の変更記録を、新しくしまうことはできない", () => {
  commitBase();
  write("openspec/changes/archive/2026-01-03-x/proposal.md", OLD_PROPOSAL);
  git("add", "-A");
  assert.match(checkCommit(root, "しまう")[0], /「先に確かめること」がない/);
});

test("やり残しのある変更記録を、しまうことはできない", () => {
  commitBase();
  const dir = "openspec/changes/archive/2026-01-03-x";
  const entry = { file: "src/a.rs", from: "a", to: "b", test: "fires_once" };
  write(`${dir}/proposal.md`, PROPOSAL);
  write(`${dir}/breaks.json`, JSON.stringify([entry]));
  write(`${dir}/tasks.md`, "- [x] 済み\n- [ ] 残り\n");
  git("add", "-A");
  assert.match(checkCommit(root, "しまう").join("\n"), /fires_once が落ちるのをまだ見ていない[^]*終わっていない: 残り/);
  write(`${dir}/breaks.json`, JSON.stringify([{ ...entry, confirmed: breakStamp(entry, "fn fires_once() {}") }]));
  write(`${dir}/tasks.md`, "- [x] 済み\n");
  assert.deepEqual(checkCommit(root, "しまう"), []);
});

test("確かめていない前提は、箇条書きの書き方が違っても見つける", () => {
  for (const mark of ["* [ ]", "1. [ ]", "- []", "-  [ ]", "- [　]"]) {
    write("openspec/changes/x/proposal.md", unconfirmed.replace("- [ ]", mark));
    assert.match(checkTree(root).pending.join("\n"), /まだ確かめていない: 実物で反応する/, mark);
  }
});

test("しまった変更記録のテストを変えたら、作業中の変更記録で確かめ直す", () => {
  const entry = { file: "src/a.rs", from: "a", to: "b", test: "fires_once" };
  const old = "openspec/changes/archive/2026-01-02-add-pad";
  write(`${old}/proposal.md`, PROPOSAL);
  write(`${old}/breaks.json`, JSON.stringify([{ ...entry, confirmed: breakStamp(entry, "fn fires_once() {}") }]));
  assert.deepEqual(checkTree(root), CLEAN);
  write("tests/a.rs", "fn fires_once() { return; }\n");
  onlyProblem(/まだ見ていない.*npm run break -- add-pad/);
  write("openspec/changes/x/proposal.md", PROPOSAL);
  onlyProblem(/作業中の変更記録/);
  write("openspec/changes/x/breaks.json", JSON.stringify([entry]));
  assert.deepEqual(checkTree(root).problems, []);
});

test("壊して確かめた印は、ほかのファイルの中身では変わらない", () => {
  const entry = { file: "src/a.rs", from: "a", to: "b", test: "fires_once" };
  const old = "openspec/changes/archive/2026-01-02-add-pad";
  const confirm = (body) => write(`${old}/breaks.json`, JSON.stringify([{ ...entry, confirmed: breakStamp(entry, body) }]));
  write(`${old}/proposal.md`, PROPOSAL);
  write("workflow.config.json", JSON.stringify(IN_SOURCE));
  write("src/send.rs", withTests("holds"));
  write("tests/b.rs", "use x;\nfn other() {}\n");
  confirm("fn fires_once() {}");
  assert.deepEqual(checkTree(root), CLEAN);
  // 並びで次に来るテストのファイルを変えても、ソースの中のテストを変えても、印は合ったまま。
  write("tests/b.rs", "use y;\nfn other() {}\n");
  write("src/send.rs", withTests("holds", "more"));
  assert.deepEqual(checkTree(root), CLEAN);
  // 前の版の印は、次のファイルの先頭までを含めていた。当時のままなら認める。
  confirm("fn fires_once() {}\n\nuse y;");
  assert.deepEqual(checkTree(root), CLEAN);
  write("tests/a.rs", "fn fires_once() { return; }\n");
  onlyProblem(/fires_once が落ちるのをまだ見ていない/);
});

test("同じテストを名指しする箇所が2つあれば、壊し方も2つ要る", () => {
  const stamped = (from) => {
    const entry = { file: "src/a.rs", from, to: "", test: "fires_once" };
    return { ...entry, confirmed: breakStamp(entry, "fn fires_once() {}") };
  };
  write("openspec/changes/x/proposal.md", PROPOSAL);
  write("src/a.rs", "// 経緯: x / テスト: fires_once\n// 経緯: x / テスト: fires_once\n");
  write("openspec/changes/x/breaks.json", JSON.stringify([stamped("a")]));
  assert.equal(checkTree(root).pending.length, 1);
  write("openspec/changes/x/breaks.json", JSON.stringify([stamped("a"), stamped("b")]));
  assert.deepEqual(checkTree(root), CLEAN);
});

test("日本語や空白の入った名前と、読点での区切りも読める", () => {
  write("workflow.config.json", JSON.stringify({ ...CONFIG, testNamePatterns: ['test\\("{name}"'] }));
  write("tests/a.rs", 'test("3回で 止まる", 1)\ntest("stops-here", 1)\n');
  write("openspec/specs/pad/spec.md", spec("- **検証**: 自動 3回で 止まる"));
  write("src/a.rs", "<!-- 経緯: add-pad / テスト: 3回で 止まる、stops-here -->\n");
  assert.deepEqual(checkTree(root), CLEAN);
  write("src/a.rs", "{/* 経緯: add-pad / テスト: stops-here */} <br />\n");
  assert.deepEqual(checkTree(root), CLEAN);
  write("tests/a.rs", 'test("3回で 止まる", 1)\ntest("4回目は、反応しない", 1)\ntest("stops-here", 1)\n');
  write("src/a.rs", "// 経緯: add-pad / テスト: 4回目は、反応しない, stops-here\n");
  assert.deepEqual(checkTree(root), CLEAN);
  write("src/a.rs", "// 経緯: add-pad / テスト: stops-here、missing / 手動: M1\n");
  onlyProblem(/テスト missing がない/);
});

test("名前に半角のカンマがあるテストも名指しできる", () => {
  write("workflow.config.json", JSON.stringify({ ...CONFIG, testNamePatterns: ['test\\("{name}"'] }));
  write("tests/a.rs", 'test("a, b: 順に読む", 1)\ntest("a", 1)\ntest("stops-here", 1)\n');
  write("openspec/specs/pad/spec.md", spec("- **検証**: 自動 a, b: 順に読む"));
  write("src/a.rs", "// 経緯: add-pad / テスト: a, b: 順に読む, stops-here\n// 経緯: add-pad / テスト: stops-here,a\n");
  assert.deepEqual(checkTree(root), CLEAN);
  assert.deepEqual(listedTests("a, b: 順に読む, stops-here、a", (name) => ["a, b: 順に読む", "stops-here", "a"].includes(name)), ["a, b: 順に読む", "stops-here", "a"]);
  write("src/a.rs", "// 経緯: add-pad / テスト: a, b: 順に, stops-here\n");
  onlyProblem(/テスト b: 順に がない/);
});

test("ひな形の見本のままの手動項目は、数えない", () => {
  write("docs/manual-check.md", "<!--\n## M1 見本\n-->\n");
  write("openspec/specs/pad/spec.md", spec("- **検証**: 手動 M1"));
  onlyProblem(/手動項目 M1 がない/);
});

test("設定にない言語のコードを知らせる", () => {
  write("src/b.py", "x = 1\n");
  onlyProblem(/\.py のコードを検査していない/);
});

test("設定の足りない項目は、名前を伝える", () => {
  write("workflow.config.json", '{ "testPaths": ["x"] }');
  assert.throws(() => checkTree(root), /sourceExtensions、testNamePatterns がない/);
});

test("空の Requirements-Approved は認めない", () => {
  commitBase();
  write("REQUIREMENTS.md", "- **C1** 変えた\n");
  git("add", "-A");
  assert.match(checkCommit(root, "変更\n\nRequirements-Approved:\n# Please enter")[0], /Requirements-Approved/);
});

test("テスト用の画像を足すだけなら、変更記録は要らない", () => {
  commitBase();
  write("tests/a.png", "\0\x01\x02");
  git("add", "-A");
  assert.deepEqual(checkCommit(root, "追加"), []);
});

test("報告に直接書くことを取り出す", () => {
  const proposal = (unverified) =>
    `${sections("お願いの原文")}\n## 仮決め\n\n- 【見える】名前は Pad\n- 内部の待ちは 1 秒\n\n## 確かめていないこと\n\n${unverified}\n`;
  assert.deepEqual(toReport(proposal("- 実機での速さ")), ["- 【見える】名前は Pad", "- 実機での速さ"]);
  assert.deepEqual(toReport(proposal("なし")), ["- 【見える】名前は Pad"]);
});

test("テストの中身だけを切り出す", () => {
  const rust = "fn a() {\n    one();\n\n    two();\n}\n\n#[test]\nfn b() {}\nfn c() {}\n";
  assert.equal(testBody(CONFIG, rust, "a"), "fn a() {\n    one();\n\n    two();\n}");
  assert.equal(testBody(CONFIG, rust, "b"), "#[test]\nfn b() {}");
  // すぐ上の印を足して止めても、中に行頭からの文字列があっても、中身の違いとして見える。
  assert.equal(testBody(CONFIG, "#[ignore]\nfn a() {}\n", "a"), "#[ignore]\nfn a() {}");
  const text = 'fn a() {\n    let x = "\nhead\n";\n    one();\n}\n';
  assert.equal(testBody(CONFIG, text, "a"), text.trimEnd());
  assert.equal(testBody(CONFIG, rust, ".*"), undefined);
  assert.equal(testBody(CONFIG, rust, "missing"), undefined);
});

test("かっこの置き方や言語が違っても、テストの中身を短く切らない", () => {
  const sharp = { testNamePatterns: ["\\bvoid {name}\\s*\\("] };
  const method = "  [Test]\n  public void A()\n  {\n    One();\n  }";
  const other = "\n\n  [Test]\n  public void B()\n  {\n  }";
  assert.equal(testBody(sharp, `class T\n{\n${method}\n}\n`, "A"), method);
  assert.equal(testBody(sharp, `class T\n{\n${method}${other}\n}\n`, "A"), method, "後ろに足しても変わらない");
  const python = "def test_a(\n    x,\n):\n    assert x\n";
  assert.equal(testBody({ testNamePatterns: ["def {name}\\("] }, `${python}\n\ndef test_b():\n    pass\n`, "test_a"), python.trimEnd());
  const json = 'fn a() {\n    let x = "\n{\n}\n";\n    one();\n}\n';
  assert.equal(testBody(CONFIG, json, "a"), json.trimEnd());
});

test("文書を直しただけなら、テストをやり直さなくてよい", () => {
  const before = fingerprint(root, CONFIG);
  write("docs/memo.md", "追記\n");
  assert.equal(fingerprint(root, CONFIG), before);
  write("src/a.rs", "// 別の中身\n");
  assert.notEqual(fingerprint(root, CONFIG), before);
});

test("テストが読む文書と、実行できるかどうかは、テストの結果を左右するとみなす", () => {
  write("tests/in.md", "見本\n");
  const before = fingerprint(root, CONFIG);
  write("tests/in.md", "別の見本\n");
  const changed = fingerprint(root, CONFIG);
  assert.notEqual(changed, before);
  chmodSync(join(root, "src/a.rs"), 0o755);
  assert.notEqual(fingerprint(root, CONFIG), changed);
});
