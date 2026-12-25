// OpenSpec を動かす。利用状況は送らせない。
//   npm run openspec -- <OpenSpec の引数>
// シェルを通さずに Node.js で直接動かすので、OS が違っても同じに動く。
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { main } from "./check.mjs";

main(import.meta.url, (args) => {
  const dir = join(process.cwd(), "node_modules/@fission-ai/openspec");
  if (!existsSync(join(dir, "package.json"))) {
    throw new Error("OpenSpec が入っていない。このフォルダで npm install を行う（git worktree で作った作業フォルダでも、それぞれで要る）");
  }
  const { bin } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const script = join(dir, typeof bin === "string" ? bin : bin.openspec);
  const { status } = spawnSync(process.execPath, [script, ...args], {
    stdio: "inherit",
    env: { ...process.env, OPENSPEC_TELEMETRY: "0" },
  });
  process.exitCode = status ?? 1;
});
