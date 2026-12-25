// コミット前にまとめて確かめる。プロジェクト固有のテストは workflow.config.json の verify に足す。
// 配列でまとめたコマンドは同時に動かす。互いに邪魔しないものだけをまとめること。
// --staged を付けると、前に全部通ったときからテストの結果を左右するファイルが変わっていなければ、テストを省く。
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fingerprint, loadConfig, toolEnv } from "./check.mjs";

/** 始められないときは、読む人が直せるように1行で知らせて終わる。 */
function need(get, message) {
  try {
    return get();
  } catch (error) {
    console.error(`✗ ${message ?? error.message}`);
    process.exit(1);
  }
}

const root = process.cwd();
const config = need(() => loadConfig(root));
// 前に全部通ったことは、git のフォルダの中に覚える。
const passedPath = need(
  () => execFileSync("git", ["rev-parse", "--git-path", "workflow-verified"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(),
  "git リポジトリの中で動かす。git の外では、workflow.config.json の verify にあるコマンドを直接動かす",
);
const before = fingerprint(root, config);
const committing = process.argv.includes("--staged");
const skipTests = committing && existsSync(passedPath) && readFileSync(passedPath, "utf8") === before;
// 途中で落ちたり止まったりしたら、前に通ったことも信じない。
if (!skipTests) rmSync(passedPath, { force: true });

const groups = [
  [
    "node tools/workflow/check.mjs",
    "node tools/workflow/openspec.mjs validate --all --strict --no-interactive",
  ],
  ...(skipTests ? [] : config.verify),
];

function run(command) {
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, env: toolEnv(root), stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text) => (output += text));
    child.on("close", (status) => {
      report(command, status, output);
      resolve();
    });
  });
}

/** 終わったものから知らせる。全部を待つと、止まったように見える。 */
function report(command, status, output) {
  if (status !== 0) {
    console.error(`✗ ${command}\n${output}`);
    process.exitCode = 1;
    return;
  }
  console.log(`✓ ${command}`);
  const pending = output.split("\n").filter((line) => line.startsWith("… 残り")).length;
  if (pending > 0) console.log(`  … 作業中の残り ${pending} 件（npm run check で一覧）`);
}

if (committing) {
  const left = execFileSync("git", ["-c", "core.quotepath=false", "ls-files", "--modified", "--others", "--exclude-standard", "--deduplicate"], { encoding: "utf8" });
  if (left) console.log(`→ 確かめるのは今のフォルダの中身。次はコミットに入らない:\n${left.replace(/^(?=.)/gm, "    ")}`.trimEnd());
}
for (const group of groups) {
  await Promise.all([group].flat().map(run));
  if (process.exitCode) break;
}
if (!process.exitCode && skipTests) console.log("✓ テスト（前に通ったときからコードが変わっていないので省いた）");
// 動かしている間に書き換えられていたら、何が通ったのか分からないので残さない。
if (!process.exitCode && !skipTests && fingerprint(root, config) === before) writeFileSync(passedPath, before);
