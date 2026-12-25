// コミットのときに検査が動くように、git のフックの置き場所を .githooks にする。
// npm install のたびに動く（package.json の prepare）。入れられないときも、npm install は止めない。
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** フックを入れる。入れなかったら、その理由を返す。 */
export function installHooks(root, platform = process.platform) {
  // GIT_DIR などがあると、git はこのフォルダではなく、別のリポジトリについて答える。
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    const top = realpathSync(git("rev-parse", "--show-toplevel"));
    // 別のリポジトリの中に置かれている。入れると、外側のリポジトリのフックが変わる。
    if (top !== realpathSync(root)) return `ここは git リポジトリ（${top}）の途中のフォルダ`;
  } catch {
    // ソースの zip を展開した場合など。
    return "ここは git リポジトリではない";
  }
  // 入れた後で検査が動かないと、コミットがすべて止まる。
  if (platform === "win32") return "Windows では、検査が動くことをまだ実機で確かめていない";
  try {
    git("config", "core.hooksPath", ".githooks");
  } catch {
    return "git の設定を書けなかった";
  }
  return undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const reason = installHooks(process.cwd());
    if (reason) console.log(`コミットのときの検査は入れなかった: ${reason}`);
  } catch (error) {
    console.log(`コミットのときの検査は入れなかった: ${error.message}`);
  }
}
