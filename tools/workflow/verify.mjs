// コミット前にまとめて確かめる。プロジェクト固有のテストは workflow.config.json の verify に足す。
import { spawnSync } from "node:child_process";
import { loadConfig } from "./check.mjs";

const commands = [
  "npm run --silent check",
  "npm run --silent openspec -- validate --all --strict --no-interactive",
  ...loadConfig(process.cwd()).verify,
];

for (const command of commands) {
  const { status, stdout, stderr } = spawnSync(command, { shell: true, encoding: "utf8" });
  if (status !== 0) {
    console.error(`✗ ${command}\n${stdout}${stderr}`);
    process.exit(1);
  }
  console.log(`✓ ${command}`);
  for (const line of stdout.split("\n")) if (line.startsWith("… 残り")) console.log(`  ${line}`);
}
