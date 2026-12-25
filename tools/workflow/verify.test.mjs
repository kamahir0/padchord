import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, test } from "node:test";

let root;
// git フックの中で走っても、本物の repo ではなく一時フォルダを見るようにする。
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
const write = (path, text, mode) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode });
};
const verify = (...args) => {
  const { status, stdout, stderr } = spawnSync("node", ["tools/workflow/verify.mjs", ...args], { cwd: root, env, encoding: "utf8" });
  return { status, ran: stdout.includes("✓ sh tests/run.sh"), stdout, stderr };
};
/** 偽の OpenSpec。受け取った引数と設定を、検査が見ない場所に書き残す。 */
const OPENSPEC = "node_modules/@fission-ai/openspec";
const SEEN = "node_modules/openspec-seen.json";
const FAKE = `require("node:fs").writeFileSync(${JSON.stringify(SEEN)}, JSON.stringify({ args: process.argv.slice(2), telemetry: process.env.OPENSPEC_TELEMETRY }));\n`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "verify-"));
  execFileSync("git", ["init", "-q"], { cwd: root, env });
  cpSync(dirname(fileURLToPath(import.meta.url)), join(root, "tools/workflow"), { recursive: true });
  write(`${OPENSPEC}/package.json`, '{ "bin": { "openspec": "./bin/openspec.js" } }');
  write(`${OPENSPEC}/bin/openspec.js`, FAKE);
  write("node_modules/dep", "ok\n");
  write(
    "workflow.config.json",
    JSON.stringify({ sourceExtensions: [".sh"], testPaths: ["^tests/"], testNamePatterns: ["{name}"], verify: ["sh tests/run.sh"] }),
  );
  write("REQUIREMENTS.md", "");
  write("tests/run.sh", "grep -q ok node_modules/dep\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("全部通った後に文書だけを変えたら、コミットのときのテストを省く", () => {
  assert.deepEqual([verify("--staged").ran, verify("--staged").ran], [true, false]);
  write("README.md", "追記\n");
  assert.equal(verify("--staged").ran, false);
  assert.equal(verify().ran, true, "自分で動かしたときは省かない");
  write("src/a.sh", "true\n");
  assert.equal(verify("--staged").ran, true);
});

test("一度でも落ちたら、前に通ったことを信じない", () => {
  assert.equal(verify().status, 0);
  write("node_modules/dep", "bad\n");
  assert.equal(verify().status, 1);
  assert.equal(verify("--staged").status, 1);
});

test("コミットに入らない変更を知らせる", () => {
  write("メモ.sh", "true\n");
  assert.match(verify("--staged").stdout, /コミットに入らない:[^]*メモ\.sh/);
});

test("npm で入れた道具を、名前だけで呼べる", () => {
  write("node_modules/.bin/my-lint", "#!/bin/sh\n", 0o755);
  const config = { sourceExtensions: [".sh"], testPaths: ["^tests/"], testNamePatterns: ["{name}"], verify: ["my-lint"] };
  write("workflow.config.json", JSON.stringify(config));
  assert.equal(verify("--staged").status, 0);
});

test("OpenSpec を、利用状況を送らせずに、シェルの書き方に頼らないで動かす", () => {
  const { status, stdout } = verify();
  assert.equal(status, 0);
  // 「名前=値 コマンド」は、Windows の cmd.exe では読めない。
  assert.doesNotMatch(stdout, /^✓ \w+=/m);
  assert.deepEqual(JSON.parse(readFileSync(join(root, SEEN), "utf8")), {
    args: ["validate", "--all", "--strict", "--no-interactive"],
    telemetry: "0",
  });
  // npm run openspec も同じ道具を通る。
  rmSync(join(root, SEEN));
  assert.equal(spawnSync("node", ["tools/workflow/openspec.mjs", "list"], { cwd: root, env, encoding: "utf8" }).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(root, SEEN), "utf8")), { args: ["list"], telemetry: "0" });
});

test("OpenSpec の失敗は、検査の失敗になる", () => {
  write(`${OPENSPEC}/bin/openspec.js`, "process.exit(3);\n");
  const { status, ran } = verify();
  assert.deepEqual([status, ran], [1, false]);
});

test("npm install をしていない作業フォルダでは、することを知らせて止まる", () => {
  rmSync(join(root, "node_modules/@fission-ai"), { recursive: true });
  const { status, stderr } = verify("--staged");
  assert.equal(status, 1);
  assert.match(stderr, /OpenSpec が入っていない。このフォルダで npm install を行う/);
  assert.doesNotMatch(stderr, /command not found|\n\s+at /);
});

test("git の外では、1行で知らせて止まる", () => {
  rmSync(join(root, ".git"), { recursive: true });
  const { status, stderr } = verify();
  assert.equal(status, 1);
  assert.match(stderr, /^✗ git リポジトリの中で動かす。.*\n$/);
});

test("設定を読めないときも、1行で知らせて止まる", () => {
  write("workflow.config.json", "{}");
  const { status, stderr } = verify();
  assert.equal(status, 1);
  assert.match(stderr, /^✗ workflow\.config\.json に .* がない\n$/);
});

test("リンク越しの場所から呼んでも、検査が動く", () => {
  const link = `${root}-link`;
  symlinkSync(root, link);
  try {
    const { stdout } = spawnSync("node", [join(link, "tools/workflow/check.mjs")], { cwd: root, env, encoding: "utf8" });
    assert.match(stdout, /✓ 変更記録・仕様・テストの対応/);
  } finally {
    unlinkSync(link);
  }
});
