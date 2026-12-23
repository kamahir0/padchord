// 配布する exe に組み込んだライブラリの、著作権表示とライセンスを1つのファイルにまとめる。
//   node scripts/licenses.mjs <出力先>
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const TARGET = "x86_64-pc-windows-gnullvm";
const SHIPPED = ["padchord-daemon", "padchord-settings"];
// ライセンス文を同梱していないライブラリの分。配布元から写して installer/licenses/ に置く。
const COLLECTED = {
  "webview2-com": "webview2-rs.txt",
  "webview2-com-sys": "webview2-rs.txt",
  "webview2-com-macros": "webview2-rs.txt",
  "alloc-stdlib": "alloc-stdlib.txt",
};
const MPL = "Mozilla Public License 2.0 の全文は、このファイルの cssparser の項にある。";

const here = (...path) => join(import.meta.dirname, "..", ...path);
const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n").trim();

const metadata = JSON.parse(
  execFileSync("cargo", ["metadata", "--format-version=1", "--locked", `--filter-platform=${TARGET}`], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  }),
);
const packages = new Map(metadata.packages.map((item) => [item.id, item]));
const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));

// 組み立てのときだけ使うもの（build・dev）は exe に入らないので数えない。
const shipped = new Set();
const queue = metadata.packages.filter(({ name, source }) => !source && SHIPPED.includes(name)).map(({ id }) => id);
while (queue.length > 0) {
  const id = queue.pop();
  if (shipped.has(id)) continue;
  shipped.add(id);
  for (const { pkg, dep_kinds: kinds } of nodes.get(id).deps) {
    if (kinds.some(({ kind }) => kind === null)) queue.push(pkg);
  }
}

const sysroot = execFileSync("rustc", ["--print", "sysroot"], { encoding: "utf8" }).trim();
const sections = [
  { title: "Microsoft Edge WebView2 Loader", text: read(here("installer/licenses/webview2-loader.txt")) },
  {
    title: "MinGW-w64 runtime",
    text: read(here(".toolchain/llvm-mingw/x86_64-w64-mingw32/share/mingw32/COPYING.MinGW-w64-runtime.txt")),
  },
  {
    title: "Rust standard library",
    text: read(join(sysroot, "share/doc/rust/COPYRIGHT-library.html"))
      .replace(/<(style|head)[\s\S]*?<\/\1>/g, "")
      .replace(/<[^>]+>/g, "")
      .replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&")
      .replace(/\n\s*\n(\s*\n)+/g, "\n\n")
      .trim(),
  },
].map(({ title, text }) => ({ title, text: `${title}\n\n${text}` }));
const missing = [];
for (const id of shipped) {
  const { name, version, license, authors, repository, source, manifest_path: manifest } = packages.get(id);
  if (!source) continue;
  const folder = dirname(manifest);
  const texts = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^(licen[cs]e|copying|notice|copyright)/i.test(entry.name))
    .map((entry) => read(join(folder, entry.name)));
  if (texts.length === 0 && COLLECTED[name]) texts.push(read(here("installer/licenses", COLLECTED[name])));
  if (texts.length === 0 && license === "MPL-2.0") texts.push(MPL);
  if (texts.length === 0) missing.push(`${name} ${version} (${license})`);
  const about = [`${name} ${version}`, `License: ${license ?? "?"}`, `Source: https://crates.io/crates/${name}/${version}`];
  if (authors.length > 0) about.push(`Authors: ${authors.join(", ")}`);
  if (repository) about.push(repository);
  sections.push({ title: name, text: [about.join("\n"), ...texts].join("\n\n") });
}
if (missing.length > 0) {
  console.error(`ライセンス文が見つからない。配布元から写して installer/licenses/ に足す:\n${missing.join("\n")}`);
  process.exit(1);
}
sections.sort((a, b) => a.title.localeCompare(b.title));
const intro = "PadChord に組み込んだライブラリの著作権表示とライセンス。";
writeFileSync(process.argv[2], `${[intro, ...sections.map(({ text }) => text)].join(`\n\n${"-".repeat(78)}\n\n`)}\n`);
