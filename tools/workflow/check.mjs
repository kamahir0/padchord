// docs/workflow.md の「機械が守ること」を検査する。
//   node tools/workflow/check.mjs                    作業ツリー全体
//   node tools/workflow/check.mjs --commit-msg FILE  これから作るコミット
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { delimiter, extname, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

const REQUIRED_SECTIONS = ["お願いの原文", "解釈", "判断", "仮決め", "壊してはいけないこと"];
/** 前の版での呼び名。しまった変更記録は書き換えないので、今も読めるようにする。 */
const FORMER_TITLES = { お願いの原文: "要望の原文" };
const ASSUMPTIONS = "先に確かめること";
const REVIEW = "別の AI のレビュー";
const UNVERIFIED = "確かめていないこと";

const CONFIG = "workflow.config.json";
const DEFAULTS = {
  requirements: "REQUIREMENTS.md",
  manualChecks: "docs/manual-check.md",
  docsPaths: ["\\.md$", "^openspec/", "^LICENSE$"],
  spikePaths: ["^spike/"],
  ignore: ["node_modules", "dist", ".git"],
  breakLinks: [],
  breakTests: [],
  verify: [],
};
const NO_DEFAULT = ["sourceExtensions", "testPaths", "testNamePatterns"];
/** 設定への足し忘れに気づくための、よくあるコードの拡張子。 */
const CODE = /\.(c|cc|cpp|cs|dart|go|java|js|jsx|kt|mjs|php|py|rb|rs|swift|ts|tsx|vue|svelte)$/;

function readJson(root, path, fallback) {
  const text = read(root, path) || fallback;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} を JSON として読めない: ${error.message}`);
  }
}

export function loadConfig(root) {
  const config = { ...DEFAULTS, ...readJson(root, CONFIG, "{}") };
  const missing = NO_DEFAULT.filter((name) => !config[name]);
  if (missing.length > 0) throw new Error(`${CONFIG} に ${missing.join("、")} がない`);
  return config;
}

function read(root, path) {
  const full = join(root, path);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
}

export function walk(root, ignore, { links = false } = {}, dir = root) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (ignore.includes(entry.name)) return [];
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return walk(root, ignore, { links }, full);
    return entry.isFile() || (links && entry.isSymbolicLink()) ? [relative(root, full).split(sep).join("/")] : [];
  });
}

function subdirs(root, path) {
  const full = join(root, path);
  if (!existsSync(full)) return [];
  return readdirSync(full, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

export const isWorking = (dir) => !dir.startsWith("openspec/changes/archive/");

/** 設定に書いたコマンドを動かす環境。npm scripts と同じように、入れた道具を名前だけで呼べる。 */
export const toolEnv = (root) => ({
  ...process.env,
  PATH: [join(root, "node_modules/.bin"), process.env.PATH].join(delimiter),
});

/** 変更記録の名前 → フォルダ。しまった後は日付が前に付くので外して引く。 */
export function changeRecords(root) {
  const records = new Map();
  for (const name of subdirs(root, "openspec/changes/archive")) {
    records.set(name.replace(/^\d{4}-\d{2}-\d{2}-/, ""), `openspec/changes/archive/${name}`);
  }
  for (const name of subdirs(root, "openspec/changes")) {
    if (name !== "archive") records.set(name, `openspec/changes/${name}`);
  }
  return records;
}

const withoutComments = (markdown) => markdown.replace(/<!--[\s\S]*?-->/g, "");

function section(markdown, title) {
  const body = markdown.split(/^## /m).find((part) => part.split("\n")[0].trim() === title);
  if (body === undefined) return undefined;
  return withoutComments(body.slice(body.indexOf("\n")))
    .replace(/^[>\s]+/gm, "")
    .trim();
}

/** 印の付いていない項目。箇条書きの記号と空白の違いは問わない。 */
const unchecked = (markdown) =>
  [...(markdown ?? "").matchAll(/^\s*(?:[-*+]|\d+\.)\s*\[\s*\]\s*(.+)$/gm)].map((m) => m[1]);

/** 変更記録へのリンクで済ませず、報告に直接書くこと。 */
export function toReport(proposal) {
  const lines = (title) => (section(proposal, title) ?? "").split("\n").filter(Boolean);
  return [
    ...lines("仮決め").filter((line) => line.includes("【見える】")),
    ...lines(UNVERIFIED).filter((line) => !/^なし/.test(line)),
  ];
}

const requirementNames = (text) => [...text.matchAll(/^### Requirement: (.+?)\s*$/gm)].map((m) => m[1]);

/** 作業中の変更が、外す・書き換える・名前を変えるとしている要件。 */
function replacedRequirements(root, records, capability) {
  const names = [...records.values()]
    .filter(isWorking)
    .map((dir) => read(root, `${dir}/specs/${capability}/spec.md`))
    .flatMap((delta) => delta.split(/^## /m))
    .flatMap((part) => {
      if (/^(REMOVED|MODIFIED) Requirements/.test(part)) return requirementNames(part);
      if (/^RENAMED Requirements/.test(part)) {
        return [...part.matchAll(/^- FROM: `### Requirement: (.+?)`/gm)].map((m) => m[1]);
      }
      return [];
    });
  return new Set(names);
}

const matches = (patterns, path) => patterns.some((p) => new RegExp(p).test(path));
const isTestPath = (config, path) => matches(config.testPaths, path);
/** 進め方の道具そのもの。プロジェクトのコードとしては扱わない。 */
const isWorkflowTool = (path) => path.startsWith("tools/workflow/");

/** テストの置き場所にある全ファイルの中身。 */
export const readTests = (root, config, files) =>
  files.filter((path) => isTestPath(config, path)).map((path) => [path, read(root, path)]);
export const joinTests = (tests) => tests.map(([, source]) => source).join("\n");

/**
 * 名指ししたテストの中身。すぐ上の印（#[ignore] など）から、次のテストの手前まで。
 * 終わりの見分け方は言語で違うので、短く切って変更を見逃すより、長めに取る。
 */
export function testBody(config, testSource, name) {
  const find = (source, text) =>
    config.testNamePatterns.map((p) => new RegExp(p.replace("{name}", () => text)).exec(source)).find(Boolean);
  const found = find(testSource, name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!found) return undefined;
  const lines = testSource.split("\n");
  const depth = (line) => line.match(/^\s*/)[0].length;
  const isMark = (line) => /^\s*(#\[|\[|@|\/\/|\/?\*)/.test(line);
  let start = testSource.slice(0, found.index).split("\n").length - 1;
  const own = depth(lines[start]);
  const next = lines.findIndex((line, index) => index > start && depth(line) <= own && find(line, ".+?"));
  let end = next < 0 ? lines.length : next;
  // 次のテストの印や、外側を閉じるかっこは含めない。含めると、後ろにテストを足しただけで変わってしまう。
  while (end > start + 1 && (!lines[end - 1].trim() || isMark(lines[end - 1]) || depth(lines[end - 1]) < own)) end -= 1;
  while (start > 0 && isMark(lines[start - 1])) start -= 1;
  return lines.slice(start, end).join("\n");
}

/** 壊し方かテストの中身が、後から変わったら合わなくなる印。 */
export const breakStamp = ({ file, from, to, test }, body) =>
  createHash("sha256").update(JSON.stringify([file, from, to, test, body])).digest("hex").slice(0, 12);

export const readBreaks = (root, dir) => readJson(root, `${dir}/breaks.json`, "[]");

/** テストの結果を左右するファイルの印。文書と、見ないフォルダは含めない。 */
export function fingerprint(root, config) {
  const hash = createHash("sha256");
  for (const path of walk(root, config.ignore, { links: true }).sort()) {
    if (matches(config.docsPaths, path) && !isTestPath(config, path)) continue;
    const full = join(root, path);
    const stat = lstatSync(full);
    hash.update(`${path}\0${stat.mode}\0`).update(stat.isSymbolicLink() ? readlinkSync(full) : readFileSync(full)).update("\0");
  }
  return hash.digest("hex");
}

/** この決まりができる前にしまった変更記録には、後から足した節がない。新しくしまうときは checkCommit が求める。 */
const isOldRecord = (dir, proposal) => !isWorking(dir) && section(proposal, ASSUMPTIONS) === undefined;

/** problems は直すまで進めないもの、pending は作業中の変更をしまうまでに埋めるもの。 */
export function checkTree(root) {
  const config = loadConfig(root);
  const files = walk(root, config.ignore);
  const problems = [];
  const pending = [];

  const records = changeRecords(root);
  const dirs = [...records.values()];
  const working = dirs.some(isWorking);
  const manualIds = new Set(
    [...withoutComments(read(root, config.manualChecks)).matchAll(/^## (M\d+)\b/gm)].map((m) => m[1]),
  );
  const testSource = joinTests(readTests(root, config, files));
  const testExists = (name) => testBody(config, testSource, name) !== undefined;

  const unknown = files.filter(
    (path) =>
      CODE.test(path) && !config.sourceExtensions.includes(extname(path)) && !isTestPath(config, path) && !isWorkflowTool(path),
  );
  for (const extension of new Set(unknown.map((path) => extname(path)))) {
    problems.push(`${CONFIG}: ${extension} のコードを検査していない。sourceExtensions に足すか、見なくてよいフォルダなら ignore に足す: ${unknown.find((path) => extname(path) === extension)}`);
  }

  for (const [name, dir] of records) {
    const proposal = read(root, `${dir}/proposal.md`);
    for (const title of REQUIRED_SECTIONS) {
      if (section(proposal, title) || section(proposal, FORMER_TITLES[title] ?? title)) continue;
      problems.push(`${dir}/proposal.md: 「${title}」が空（${name}）`);
    }
    if (isOldRecord(dir, proposal)) continue;
    const found = isWorking(dir) ? pending : problems;
    if (!section(proposal, ASSUMPTIONS)) problems.push(`${dir}/proposal.md: 「${ASSUMPTIONS}」が空（${name}）`);
    for (const title of [REVIEW, UNVERIFIED]) {
      if (!section(proposal, title)) found.push(`${dir}/proposal.md: 「${title}」が空（${name}）`);
    }
    for (const item of unchecked(section(proposal, ASSUMPTIONS))) {
      found.push(`${dir}/proposal.md: まだ確かめていない: ${item}`);
    }
  }

  // しまった変更記録の仕様は当時の写しなので、今の仕様と作業中の差分だけを見る。
  const specs = files.filter((path) =>
    /^openspec\/(specs|changes\/(?!archive\/)[^/]+\/specs)\/.*\.md$/.test(path),
  );
  // 「根幹」は、前の版での要件の呼び名。
  const covers = (paths, id) => new RegExp(`(?:要件|根幹):[^）)\\n]*\\b${id}\\b`).test(paths.map((path) => read(root, path)).join("\n"));
  const archived = files.filter((path) => /^openspec\/changes\/archive\/[^/]+\/specs\/.*\.md$/.test(path));
  const required = [...withoutComments(read(root, config.requirements)).matchAll(/^- \*\*(C\d+)\*\*/gm)].map(([, id]) => id);
  const hasRequirements = existsSync(join(root, config.requirements));
  if (!hasRequirements) problems.push(`要件のファイル ${config.requirements} がない`);
  // 書き方が崩れた要件は、数えられないまま検査から外れる。仕様が指す番号と比べて見つける。
  const cited = new Map(
    specs.flatMap((path) =>
      [...read(root, path).matchAll(/(?:要件|根幹):[^）)\n]*/g)].flatMap(([list]) => (list.match(/\bC\d+\b/g) ?? []).map((id) => [id, path])),
    ),
  );
  for (const [id, path] of hasRequirements ? cited : []) {
    if (required.includes(id)) continue;
    (working ? pending : problems).push(`${config.requirements}: ${id} が見つからない（${path} が指している）。「- **${id}** 〜」の形で書く。やめた要件なら、仕様からも外す`);
  }
  for (const id of required) {
    if (covers(specs, id)) continue;
    // 一度も作っていない要件は、これから作るもの。前にあった仕様が消えたときだけ止める。
    if (!covers(archived, id)) pending.push(`${config.requirements}: ${id} はまだ作っていない`);
    else (working ? pending : problems).push(`${config.requirements}: ${id} に対応する仕様がなくなった`);
  }
  for (const path of specs) {
    const capability = path.match(/^openspec\/specs\/(.+)\/spec\.md$/)?.[1];
    const replaced = capability ? replacedRequirements(root, records, capability) : new Set();
    const active = read(root, path).replace(/^## REMOVED Requirements$[\s\S]*?(?=^## |(?![\s\S]))/m, "");
    let requirement;
    for (const block of active.split(/^(?=### Requirement: |#### Scenario: )/m)) {
      requirement = requirementNames(block)[0] ?? requirement;
      if (!block.startsWith("#### Scenario: ")) continue;
      const found = !capability || replaced.has(requirement) ? pending : problems;
      const title = block.split("\n")[0].replace("#### Scenario: ", "").trim();
      const refs = [...block.split(/^#{1,3} /m)[0].matchAll(/^- \*\*検証\*\*: (自動|手動) (.+?)\s*$/gm)];
      if (refs.length === 0) found.push(`${path}: 「${title}」に検証の行がない`);
      for (const [, kind, ref] of refs) {
        if (kind === "自動" && !testExists(ref)) found.push(`${path}: 「${title}」のテスト ${ref} がない`);
        if (kind === "手動" && !manualIds.has(ref)) found.push(`${path}: 「${title}」の手動項目 ${ref} がない`);
      }
    }
  }

  // 実際に壊して、今の中身のテストが落ちるのを見た箇所。1つの壊し方は、1か所の「経緯:」にだけ数える。
  const site = (file, test) => `${file}\0${test}`;
  const breaks = dirs.flatMap((dir) => readBreaks(root, dir).map((entry) => ({ dir, entry })));
  const proven = breaks
    .filter(({ entry }) => entry.confirmed === breakStamp(entry, testBody(config, testSource, entry.test)))
    .map(({ entry }) => site(entry.file, entry.test));
  const planned = new Set(breaks.filter(({ dir }) => isWorking(dir)).map(({ entry }) => site(entry.file, entry.test)));

  for (const path of files) {
    if (!config.sourceExtensions.includes(extname(path)) || isWorkflowTool(path)) continue;
    read(root, path).split("\n").forEach((line, index) => {
      const found = line.replace(/\s*(\*\/|-->).*$/, "").match(/経緯:\s*(\S+)(.*)$/);
      if (!found) return;
      const at = `${path}:${index + 1}`;
      const [, change, rest] = found;
      const record = records.get(change);
      if (!record) problems.push(`${at}: 変更記録 ${change} がない`);
      const tests = (rest.match(/テスト:\s*(.+?)\s*(?:\/ 手動:.*)?$/)?.[1] ?? "")
        .split(/\s*,\s*/)
        .filter(Boolean)
        // 「、」は名前の中にも使われる。そのままの名前のテストがなければ、区切りとみなす。
        .flatMap((test) => (testExists(test) ? [test] : test.split(/\s*、\s*/)));
      const manual = rest.match(/手動:\s*(M\d+)/)?.[1];
      if (tests.length === 0 && !manual) problems.push(`${at}: 「テスト:」か「手動:」がない`);
      for (const test of tests) {
        if (!testExists(test)) problems.push(`${at}: テスト ${test} がない`);
        if (!record || isOldRecord(record, read(root, `${record}/proposal.md`))) continue;
        const seen = proven.indexOf(site(path, test));
        if (seen >= 0) {
          proven.splice(seen, 1);
          continue;
        }
        const target = isWorking(record) || !working ? change : "<作業中の変更記録>";
        (isWorking(record) || planned.has(site(path, test)) ? pending : problems).push(
          `${at}: ${test} が落ちるのをまだ見ていない。${target} の breaks.json に壊し方を書き、npm run break -- ${target}`,
        );
      }
      if (manual && !manualIds.has(manual)) problems.push(`${at}: 手動項目 ${manual} がない`);
    });
  }
  return { problems, pending };
}

export function checkCommit(root, message) {
  const config = loadConfig(root);
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const exists = (ref) => {
    try {
      git("rev-parse", "--verify", "-q", ref);
      return true;
    } catch {
      return false;
    }
  };
  // 枝の合流では、それぞれのコミットで見終わっている。
  if (!exists("HEAD") || exists("MERGE_HEAD")) return [];

  const problems = [];
  // 値は同じ行にあるものだけ。改行をまたぐと、空でも次の行を値とみなしてしまう。
  const trailer = (key) => message.match(new RegExp(`^${key}:[ \\t]*(\\S.*)$`, "m"))?.[1].trim();
  // --no-renames: 名前を変えただけのテストも「消して足した」と数え、見落とさない。
  const staged = (...args) => git("diff", "--cached", "--no-renames", "-z", ...args).split("\0").filter(Boolean);
  const changed = staged("--name-only").filter((path) => !isWorkflowTool(path));
  const records = changeRecords(root);
  const change = trailer("Change");

  if (changed.includes(config.requirements) && !trailer("Requirements-Approved")) {
    problems.push(`${config.requirements} を変えるには「Requirements-Approved: <人間の発言>」が要る`);
  }

  const touchedTests = staged("--numstat", "--diff-filter=a")
    .map((line) => line.split("\t"))
    .filter(([, deleted, path]) => deleted !== "0" && isTestPath(config, path) && !isWorkflowTool(path))
    .map(([, , path]) => path);
  if (touchedTests.length > 0) {
    if (!change) problems.push(`既存テストを変えるには「Change: <変更記録の名前>」が要る: ${touchedTests.join(", ")}`);
    else if (!records.has(change)) problems.push(`変更記録 ${change} がない`);
  }

  const builds = changed.some(
    (path) =>
      config.sourceExtensions.includes(extname(path)) && !isTestPath(config, path) && !matches(config.spikePaths, path),
  );
  if (builds && !trailer("Unrelated")) {
    // 変更の名前があればその変更記録だけを見る。なければ、作業中のどれの続きか分からないので全部を見る。
    const dirs = records.has(change) ? [records.get(change)] : [...records.values()];
    const waiting = dirs
      .filter(isWorking)
      .flatMap((dir) => unchecked(section(read(root, `${dir}/proposal.md`), ASSUMPTIONS)).map((item) => `${dir}/proposal.md: ${item}`));
    if (waiting.length > 0) {
      problems.push(
        `確かめる前に作り始めている:\n    ${waiting.join("\n    ")}\n  この作業と関係のない変更なら「Unrelated: <理由>」を付ける`,
      );
    }
  }

  for (const path of newlyArchived(root)) {
    const dir = path.slice(0, path.lastIndexOf("/"));
    if (section(read(root, path), ASSUMPTIONS) === undefined) problems.push(`${path}: 「${ASSUMPTIONS}」がない`);
    const testSource = joinTests(readTests(root, config, walk(root, config.ignore)));
    for (const entry of readBreaks(root, dir)) {
      if (entry.confirmed === breakStamp(entry, testBody(config, testSource, entry.test))) continue;
      problems.push(`${dir}/breaks.json: ${entry.test} が落ちるのをまだ見ていない`);
    }
    for (const item of unchecked(read(root, `${dir}/tasks.md`))) problems.push(`${dir}/tasks.md: 終わっていない: ${item}`);
  }
  return problems;
}

/** このコミットでしまう変更記録。 */
function newlyArchived(root) {
  return execFileSync("git", ["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=A", "-z"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter((path) => /^openspec\/changes\/archive\/[^/]+\/proposal\.md$/.test(path));
}

/** コマンドとして動かす。例外は、読む人が直せるように1行で出す。 */
export function main(url, body) {
  if (!process.argv[1] || url !== pathToFileURL(process.argv[1]).href) return;
  try {
    body(process.argv.slice(2));
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exitCode = 1;
  }
}

main(import.meta.url, ([flag, file]) => {
  const root = process.cwd();
  const { problems, pending } =
    flag === "--commit-msg"
      ? { problems: checkCommit(root, readFileSync(file, "utf8")), pending: [] }
      : checkTree(root);
  for (const item of pending) console.log(`… 残り: ${item}`);
  for (const problem of problems) console.error(`✗ ${problem}`);
  if (problems.length > 0) process.exitCode = 1;
  else if (!flag) console.log("✓ 変更記録・仕様・テストの対応");
  else {
    for (const line of newlyArchived(root).flatMap((path) => toReport(read(root, path)))) console.log(`→ 報告に直接書く: ${line}`);
  }
});
