import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  const { status, stdout } = spawnSync("node", ["tools/workflow/verify.mjs", ...args], { cwd: root, env, encoding: "utf8" });
  return { status, ran: stdout.includes("✓ sh tests/run.sh"), stdout };
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "verify-"));
  execFileSync("git", ["init", "-q"], { cwd: root, env });
  cpSync(dirname(fileURLToPath(import.meta.url)), join(root, "tools/workflow"), { recursive: true });
  write("node_modules/.bin/openspec", "#!/bin/sh\n", 0o755);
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
