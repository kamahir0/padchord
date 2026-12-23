// コミット前にまとめて確かめる。プロジェクト固有のテストは workflow.config.json の verify に足す。
// 配列でまとめたコマンドは同時に動かす。互いに邪魔しないものだけをまとめること。
import { spawn } from "node:child_process";
import { loadConfig } from "./check.mjs";

const groups = [
  ["npm run --silent check", "npm run --silent openspec -- validate --all --strict --no-interactive"],
  ...loadConfig(process.cwd()).verify,
];

function run(command) {
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text) => (output += text));
    child.on("close", (status) => resolve({ command, status, output }));
  });
}

for (const group of groups) {
  const results = await Promise.all([group].flat().map(run));
  for (const { command, status, output } of results) {
    if (status !== 0) {
      console.error(`✗ ${command}\n${output}`);
      process.exitCode = 1;
      continue;
    }
    console.log(`✓ ${command}`);
    const pending = output.split("\n").filter((line) => line.startsWith("… 残り")).length;
    if (pending > 0) console.log(`  … 作業中の残り ${pending} 件（npm run check で一覧）`);
  }
  if (process.exitCode) break;
}
