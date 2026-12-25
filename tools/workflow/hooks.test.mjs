import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, test } from "node:test";
import { installHooks } from "./hooks.mjs";

const SCRIPT = fileURLToPath(new URL("./hooks.mjs", import.meta.url));

let base;
// git フックの中で走っても、本物の repo ではなく一時フォルダを見るようにする。
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: "pipe" }).trim();
const repo = (name) => {
  mkdirSync(join(base, name), { recursive: true });
  git(join(base, name), "init", "-q");
  return join(base, name);
};
/** 設定がなければ git が失敗するので、そのときは undefined。 */
const hooksPath = (cwd) => {
  try {
    return git(cwd, "config", "--local", "core.hooksPath");
  } catch {
    return undefined;
  }
};
/** npm install のときと同じように、コマンドとして動かす。 */
const prepare = (cwd, extra = {}) => spawnSync("node", [SCRIPT], { cwd, env: { ...env, ...extra }, encoding: "utf8" });

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "hooks-")));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

test("リポジトリの一番上のフォルダなら、フックを入れる", () => {
  const root = repo("app");
  const { status, stdout } = prepare(root);
  assert.deepEqual([status, stdout], [0, ""]);
  assert.equal(hooksPath(root), ".githooks");
});

test("git の外でも、npm install を止めない", () => {
  const { status, stdout, stderr } = prepare(base);
  assert.deepEqual([status, stderr], [0, ""]);
  assert.match(stdout, /入れなかった: ここは git リポジトリではない/);
});

test("別のリポジトリの中に置かれても、外側のフックを書き換えない", () => {
  const outer = repo("outer");
  mkdirSync(join(outer, "vendor/app"), { recursive: true });
  const { status, stdout } = prepare(join(outer, "vendor/app"));
  assert.equal(status, 0);
  assert.match(stdout, /途中のフォルダ/);
  assert.equal(hooksPath(outer), undefined);
});

test("GIT_DIR が別のリポジトリを指していても、そのフックを書き換えない", () => {
  const other = repo("other");
  mkdirSync(join(base, "unpacked"));
  assert.equal(prepare(join(base, "unpacked"), { GIT_DIR: join(other, ".git") }).status, 0);
  assert.equal(hooksPath(other), undefined);
  // 自分のリポジトリの中なら、GIT_DIR があっても自分に入れる。
  const root = repo("app");
  assert.equal(prepare(root, { GIT_DIR: join(other, ".git") }).status, 0);
  assert.deepEqual([hooksPath(root), hooksPath(other)], [".githooks", undefined]);
});

test("Windows では入れない", () => {
  const root = repo("app");
  assert.match(installHooks(root, "win32"), /Windows/);
  assert.equal(hooksPath(root), undefined);
  assert.equal(installHooks(root, "linux"), undefined);
  assert.equal(hooksPath(root), ".githooks");
});
