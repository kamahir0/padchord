import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { checkCommit, checkTree } from "./check.mjs";

const CONFIG = {
  core: "CORE.md",
  manualChecks: "docs/manual-check.md",
  sourceExtensions: [".rs"],
  testPaths: ["(^|/)tests/"],
  testNamePatterns: ["\\bfn {name}\\s*\\("],
  ignore: [".git"],
  verify: [],
};
const PROPOSAL = ["要望の原文", "解釈", "判断", "仮決め", "壊してはいけないこと"]
  .map((title) => `## ${title}\n\n> 中身\n`)
  .join("\n");
const spec = (verify) =>
  `### Requirement: 反応\n\n1回だけ反応する MUST（根幹: C1）\n\n#### Scenario: 押す\n\n- **WHEN** 押す\n- **THEN** 反応する\n${verify}\n`;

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
  write("CORE.md", "- **C1** 反応する\n");
  write("docs/manual-check.md", "## M1 実物で見る\n");
  write("tests/a.rs", "fn fires_once() {}\n");
  write("openspec/specs/pad/spec.md", spec("- **検証**: 自動 fires_once"));
  write("openspec/changes/archive/2026-01-02-add-pad/proposal.md", PROPOSAL);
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

test("根幹に対応する仕様がない", () => {
  write("CORE.md", "- **C1** 反応する\n- **C2** 静か\n");
  onlyProblem(/C2 に対応する仕様がない/);
});

test("C1 の仕様は C10 の代わりにならない", () => {
  write("CORE.md", "- **C1** 反応する\n- **C10** 静か\n");
  onlyProblem(/C10 に対応する仕様がない/);
});

test("作業中の差分も仕様として数える", () => {
  write("CORE.md", "- **C1** 反応する\n- **C2** 静か\n");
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
  write("CORE.md", "- **C1** 反応する\n- **C2** 静か\n- **C3** 速い\n");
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

test("ひな形のままの要望は空とみなす", () => {
  write("openspec/changes/x/proposal.md", PROPOSAL.replace("> 中身", "> <!-- 人間の言葉をそのまま -->"));
  onlyProblem(/「要望の原文」が空/);
});

const commitBase = () => {
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=/dev/null", "commit", "-qm", "base");
};

test("根幹の変更には人間の発言が要る", () => {
  commitBase();
  write("CORE.md", "- **C1** 変えた\n");
  git("add", "-A");
  assert.match(checkCommit(root, "変更")[0], /Core-Approved/);
  assert.deepEqual(checkCommit(root, "変更\n\nCore-Approved: 「C1 を変えて」"), []);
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
