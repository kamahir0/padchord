// 変更記録の breaks.json に書いた壊し方を1つずつ試し、名指ししたテストが落ちるのを確かめる。
//   npm run break            作業中の変更すべて
//   npm run break -- <名前>  その変更だけ（しまった変更記録でもよい）
// 壊すのは一時フォルダの写しだけで、作業ツリーのソースには触らない。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { breakStamper, changeRecords, isWorking, loadConfig, main, readBreaks, readTests, testBody, toolEnv, walk } from "./check.mjs";

/** 写しの場所。前回のビルド結果が使えるように、いつも同じにする。 */
export const copyPath = (root) =>
  join(tmpdir(), `workflow-break-${createHash("sha256").update(realpathSync(root)).digest("hex").slice(0, 12)}`);

const isInside = (dir, path) => path.startsWith(dir + sep);

/**
 * 写しから、前回のソースを消す。見ないフォルダ（写しの中でできたビルド結果）は、どの深さにあっても残す。
 * ただし、元でフォルダでなくなった場所は、中のビルド結果ごと消す。残すと、次に写すときにぶつかる。
 */
function clear(copy, root, ignore) {
  for (const entry of readdirSync(copy, { withFileTypes: true })) {
    if (ignore.includes(entry.name)) continue;
    const full = join(copy, entry.name);
    const origin = join(root, entry.name);
    const stays = entry.isDirectory() && lstatSync(origin, { throwIfNoEntry: false })?.isDirectory();
    if (stays) clear(full, origin, ignore);
    else rmSync(full, { recursive: true });
  }
}

function copyTree(root, config) {
  const copy = copyPath(root);
  clear(copy, root, config.ignore);
  for (const name of readdirSync(root)) {
    if (config.ignore.includes(name)) continue;
    cpSync(join(root, name), join(copy, name), {
      recursive: true,
      verbatimSymlinks: true,
      filter: (path) => !config.ignore.includes(basename(path)),
    });
  }
  for (const name of config.breakLinks) {
    rmSync(join(copy, name), { recursive: true, force: true });
    if (existsSync(join(root, name))) link(realpathSync(root), copy, name);
  }
  return copy;
}

/** 元のフォルダをそのまま使う。ただし、中に自分のパッケージへのリンク（npm workspaces）があれば、写しのほうへ向ける。 */
function link(root, copy, name) {
  const base = join(root, name);
  const own = new Map();
  const shelves = [base, ...readdirSync(base).filter((entry) => entry.startsWith("@")).map((entry) => join(base, entry))];
  for (const shelf of shelves) {
    for (const entry of readdirSync(shelf, { withFileTypes: true })) {
      if (!entry.isSymbolicLink() || !existsSync(join(shelf, entry.name))) continue;
      const target = realpathSync(join(shelf, entry.name));
      if (isInside(root, target) && !isInside(base, target)) own.set(join(shelf, entry.name), join(copy, relative(root, target)));
    }
  }
  if (own.size === 0) return symlinkSync(base, join(copy, name));
  for (const shelf of shelves) {
    mkdirSync(join(copy, relative(root, shelf)), { recursive: true });
    for (const entry of readdirSync(shelf)) {
      const from = join(shelf, entry);
      if (!shelves.includes(from)) symlinkSync(own.get(from) ?? from, join(copy, relative(root, from)));
    }
  }
}

/** 試した結果。落ちるのを見られなかった理由を返し、見られたら undefined。 */
function tryBreak(copy, config, tests, { file, from, to, test }) {
  // 引用符の中に書くか外に書くかで意味が変わる記号は、どう書かれていても安全な入れ方がない。
  if (/['"\\$`]/.test(test)) return "テストの名前に、「'」「\"」「`」「$」「\\」のどれかがある。動かし方の中で別の意味になるので、名前から外す";
  const at = tests.find(([, source]) => testBody(config, source, test) !== undefined)?.[0];
  if (!at) return "そのテストがない";
  const runner = config.breakTests.find(({ tests: pattern }) => new RegExp(pattern).test(at));
  if (!runner) return `${at} の動かし方が workflow.config.json の breakTests にない`;

  const path = join(copy, file);
  if (!existsSync(path) || !isInside(realpathSync(copy), realpathSync(path))) return `${file} が写しの中にない`;
  const original = readFileSync(path, "utf8");
  const count = original.split(from).length - 1;
  if (count !== 1) return `「from」が ${file} に ${count} か所ある。1か所に決まるように書く`;

  // 動かし方も落ちたときの表示も、名前を正規表現として読む。「.」や「(」が、その文字そのものに合うようにする。
  const literal = test.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const fill = (text) => text.replaceAll("{test}", () => literal);
  const run = () => {
    const { status, stdout, stderr } = spawnSync(fill(runner.run), { cwd: copy, env: toolEnv(copy), shell: true, encoding: "utf8" });
    return { status, output: `${stdout}${stderr}` };
  };
  const intact = run();
  if (intact.status !== 0) return `壊す前から通らない\n${intact.output}`;
  writeFileSync(path, original.replace(from, () => to));
  const broken = run();
  writeFileSync(path, original);
  if (broken.status === 0) return "壊してもテストが通った。テストが動作を守れていないか、そのテストが動いていない";
  if (!new RegExp(fill(runner.failed), "m").test(broken.output)) {
    return `そのテストが落ちたのではない（組み立ての失敗など）\n${broken.output}`;
  }
  return undefined;
}

/** 失敗した件数を返す。落ちたものには印を付ける。 */
export function proveBreaks(root, only, log = console.log) {
  const config = loadConfig(root);
  const records = changeRecords(root);
  if (only && !records.has(only)) throw new Error(`変更記録 ${only} がない`);
  const dirs = only ? [records.get(only)] : [...records.values()].filter(isWorking);
  const tests = readTests(root, config, walk(root, config.ignore));
  const stamps = breakStamper(config, tests);
  const plans = dirs.map((dir) => ({ dir, breaks: readBreaks(root, dir) }));
  const rest = plans.flatMap(({ dir, breaks }) =>
    breaks.filter((entry) => !stamps(entry).includes(entry.confirmed)).map((entry) => ({ dir, entry })),
  );
  if (rest.length === 0) {
    const total = plans.reduce((sum, { breaks }) => sum + breaks.length, 0);
    log(total > 0 ? `✓ ${total} 件とも、壊すと落ちるのを確認済み` : "試す壊し方がない（作業中の変更記録に breaks.json がないか、空）");
    return 0;
  }

  // 写しは1つなので、同時に動かすと、相手の壊し方で落ちたのを自分の結果とみなしてしまう。
  const lock = `${copyPath(root)}.lock`;
  try {
    mkdirSync(lock);
  } catch {
    throw new Error(`別の npm run break が動いている。動いていなければ、このフォルダを消す: ${lock}`);
  }
  try {
    mkdirSync(copyPath(root), { recursive: true });
    const copy = copyTree(root, config);
    let failures = 0;
    for (const { dir, entry } of rest) {
      const reason = tryBreak(copy, config, tests, entry);
      if (reason) {
        failures += 1;
        log(`✗ ${entry.test}（${entry.file}）: ${reason}`);
      } else {
        log(`✓ ${entry.test} は、壊すと落ちる（${entry.file}）`);
      }
      // 動かしている間に書き足されていても消さないように、読み直して、この項目だけを変える。
      const same = (other) => ["file", "from", "to", "test"].every((key) => other[key] === entry[key]);
      const latest = readBreaks(root, dir).map((other) =>
        same(other) ? { ...other, confirmed: reason ? undefined : stamps(entry)[0] } : other,
      );
      writeFileSync(join(root, dir, "breaks.json"), `${JSON.stringify(latest, null, 2)}\n`);
    }
    return failures;
  } finally {
    rmSync(lock, { recursive: true });
  }
}

main(import.meta.url, ([only]) => {
  if (proveBreaks(process.cwd(), only) > 0) process.exitCode = 1;
});
