// docs/workflow.md の「機械が守ること」を検査する。
//   node tools/workflow/check.mjs                    作業ツリー全体
//   node tools/workflow/check.mjs --commit-msg FILE  これから作るコミット
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

const REQUIRED_SECTIONS = ["要望の原文", "解釈", "判断", "仮決め", "壊してはいけないこと"];

export function loadConfig(root) {
  return JSON.parse(readFileSync(join(root, "workflow.config.json"), "utf8"));
}

function read(root, path) {
  const full = join(root, path);
  return existsSync(full) ? readFileSync(full, "utf8") : "";
}

function walk(root, ignore, dir = root) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (ignore.includes(entry.name)) return [];
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return walk(root, ignore, full);
    return entry.isFile() ? [relative(root, full).split(sep).join("/")] : [];
  });
}

function subdirs(root, path) {
  const full = join(root, path);
  if (!existsSync(full)) return [];
  return readdirSync(full, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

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

function section(markdown, title) {
  const body = markdown.split(/^## /m).find((part) => part.split("\n")[0].trim() === title);
  if (body === undefined) return undefined;
  return body
    .slice(body.indexOf("\n"))
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^[>\s]+/gm, "")
    .trim();
}

const requirementNames = (text) => [...text.matchAll(/^### Requirement: (.+?)\s*$/gm)].map((m) => m[1]);

/** 作業中の変更が、外す・書き換える・名前を変えるとしている要件。 */
function replacedRequirements(root, records, capability) {
  const names = [...records.values()]
    .filter((dir) => !dir.startsWith("openspec/changes/archive/"))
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

const isTestPath = (config, path) => config.testPaths.some((p) => new RegExp(p).test(path));

/** problems は直すまで進めないもの、pending は作業中の変更をしまうまでに埋めるもの。 */
export function checkTree(root) {
  const config = loadConfig(root);
  const files = walk(root, config.ignore);
  const problems = [];
  const pending = [];

  const records = changeRecords(root);
  const working = [...records.values()].some((dir) => !dir.startsWith("openspec/changes/archive/"));
  const manualIds = new Set(
    [...read(root, config.manualChecks).matchAll(/^## (M\d+)\b/gm)].map((m) => m[1]),
  );
  const testSource = files
    .filter((path) => isTestPath(config, path))
    .map((path) => read(root, path))
    .join("\n");
  const testExists = (name) =>
    config.testNamePatterns.some((p) => new RegExp(p.replace("{name}", name)).test(testSource));

  for (const [name, dir] of records) {
    const proposal = read(root, `${dir}/proposal.md`);
    for (const title of REQUIRED_SECTIONS) {
      if (!section(proposal, title)) problems.push(`${dir}/proposal.md: 「${title}」が空（${name}）`);
    }
  }

  // しまった記録の仕様は当時の写しなので、今の仕様と作業中の差分だけを見る。
  const specs = files.filter((path) =>
    /^openspec\/(specs|changes\/(?!archive\/)[^/]+\/specs)\/.*\.md$/.test(path),
  );
  const specText = specs.map((path) => read(root, path)).join("\n");
  for (const [, id] of read(root, config.core).matchAll(/^- \*\*(C\d+)\*\*/gm)) {
    if (!new RegExp(`根幹:[^）)\\n]*\\b${id}\\b`).test(specText)) {
      (working ? pending : problems).push(`${config.core}: ${id} に対応する仕様がない`);
    }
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
      const refs = [...block.split(/^#{1,3} /m)[0].matchAll(/^- \*\*検証\*\*: (自動|手動) (\S+)\s*$/gm)];
      if (refs.length === 0) found.push(`${path}: 「${title}」に検証の行がない`);
      for (const [, kind, ref] of refs) {
        if (kind === "自動" && !testExists(ref)) found.push(`${path}: 「${title}」のテスト ${ref} がない`);
        if (kind === "手動" && !manualIds.has(ref)) found.push(`${path}: 「${title}」の手動項目 ${ref} がない`);
      }
    }
  }

  for (const path of files) {
    if (!config.sourceExtensions.includes(extname(path)) || path.startsWith("tools/workflow/")) continue;
    read(root, path).split("\n").forEach((line, index) => {
      const found = line.match(/経緯:\s*(\S+)(.*)$/);
      if (!found) return;
      const at = `${path}:${index + 1}`;
      const [, change, rest] = found;
      if (!records.has(change)) problems.push(`${at}: 変更記録 ${change} がない`);
      const test = rest.match(/テスト:\s*(\w+)/)?.[1];
      const manual = rest.match(/手動:\s*(M\d+)/)?.[1];
      if (!test && !manual) problems.push(`${at}: 「テスト:」か「手動:」がない`);
      if (test && !testExists(test)) problems.push(`${at}: テスト ${test} がない`);
      if (manual && !manualIds.has(manual)) problems.push(`${at}: 手動項目 ${manual} がない`);
    });
  }
  return { problems, pending };
}

export function checkCommit(root, message) {
  const config = loadConfig(root);
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const hasHead = (() => {
    try {
      execFileSync("git", ["rev-parse", "--verify", "-q", "HEAD"], { cwd: root, stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  })();
  if (!hasHead) return [];

  const problems = [];
  const trailer = (key) => message.match(new RegExp(`^${key}:\\s*(\\S.*)$`, "m"))?.[1].trim();
  // -M なし: 名前を変えただけのテストも「消して足した」と数え、見落とさない。
  const changed = git("diff", "--cached", "--numstat", "--no-renames", "-z")
    .split("\0")
    .filter(Boolean)
    .map((line) => line.split("\t"))
    .map(([, deleted, path]) => ({ deleted, path }));

  if (changed.some(({ path }) => path === config.core) && !trailer("Core-Approved")) {
    problems.push(`${config.core} を変えるには「Core-Approved: <人間の発言>」が要る`);
  }

  const touchedTests = changed.filter(({ deleted, path }) => deleted !== "0" && isTestPath(config, path));
  if (touchedTests.length > 0) {
    const change = trailer("Change");
    const list = touchedTests.map(({ path }) => path).join(", ");
    if (!change) problems.push(`既存テストを変えるには「Change: <変更記録の名前>」が要る: ${list}`);
    else if (!changeRecords(root).has(change)) problems.push(`変更記録 ${change} がない`);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.cwd();
  const [flag, file] = process.argv.slice(2);
  const { problems, pending } =
    flag === "--commit-msg"
      ? { problems: checkCommit(root, readFileSync(file, "utf8")), pending: [] }
      : checkTree(root);
  for (const item of pending) console.log(`… 残り: ${item}`);
  for (const problem of problems) console.error(`✗ ${problem}`);
  if (problems.length > 0) process.exit(1);
  if (!flag) console.log("✓ 経緯・仕様・テストの対応");
}
