import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { copyPath, proveBreaks } from "./break.mjs";

const BREAKS = "openspec/changes/x/breaks.json";
const SOURCE = "export const limit = 3;\n";

let root;
let logs;
const write = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const read = (path) => readFileSync(join(root, path), "utf8");
const prove = (entry) => {
  write(BREAKS, JSON.stringify([{ file: "src/a.mjs", from: "limit = 3", to: "limit = 9", test: "stops_at_three", ...entry }]));
  logs = [];
  return proveBreaks(root, undefined, (line) => logs.push(line));
};

beforeEach(() => {
  // 外側のテストの中で node --test を動かすと、結果が外側に混ざる。
  delete process.env.NODE_TEST_CONTEXT;
  root = realpathSync(mkdtempSync(join(tmpdir(), "break-")));
  write(
    "workflow.config.json",
    JSON.stringify({
      sourceExtensions: [".mjs"],
      testPaths: ["^tests/"],
      testNamePatterns: ['test\\("{name}"'],
      ignore: [".git", "node_modules"],
      breakLinks: ["node_modules"],
      breakTests: [
        { tests: "^tests/", run: "node --test --test-reporter=spec --test-name-pattern='^{test}$' tests/*.mjs", failed: "^✖ {test} " },
      ],
    }),
  );
  write("src/a.mjs", SOURCE);
  write(
    "tests/a.mjs",
    `import assert from "node:assert"; import { test } from "node:test"; import { limit } from "../src/a.mjs";
test("stops_at_three", () => assert.equal(limit, 3));
test("weak", () => assert.ok(limit));
`,
  );
});
afterEach(() => {
  for (const path of [root, copyPath(root)]) rmSync(path, { recursive: true, force: true });
});

test("壊すと落ちるテストには印を付け、元のソースには触らない", () => {
  assert.equal(prove({}), 0, logs?.join("\n"));
  assert.ok(JSON.parse(read(BREAKS))[0].confirmed);
  assert.equal(read("src/a.mjs"), SOURCE);
  // 印があれば、もう動かさない。
  logs = [];
  assert.equal(proveBreaks(root, "x", (line) => logs.push(line)), 0);
  assert.deepEqual(logs, ["✓ 1 件とも、壊すと落ちるのを確認済み"]);
});

test("壊しても通るテストは認めない", () => {
  assert.equal(prove({ test: "weak" }), 1);
  assert.match(logs[0], /テストが動作を守れていない/);
  assert.equal(JSON.parse(read(BREAKS))[0].confirmed, undefined);
});

test("組み立てられない壊し方は認めない", () => {
  assert.equal(prove({ to: "limit = " }), 1);
  assert.match(logs[0], /そのテストが落ちたのではない/);
});

test("壊す場所が1つに決まらなければ試さない", () => {
  assert.equal(prove({ from: "gone" }), 1);
  assert.match(logs[0], /0 か所ある/);
});

test("リンク越しのファイルを壊しても、元は変わらない", () => {
  write("real/a.mjs", SOURCE);
  rmSync(join(root, "src/a.mjs"));
  symlinkSync("../real/a.mjs", join(root, "src/a.mjs"));
  // 壊した中身を、壊している最中の元のファイルと比べる。
  write(
    "tests/a.mjs",
    `import assert from "node:assert"; import { readFileSync } from "node:fs"; import { test } from "node:test"; import { limit } from "../src/a.mjs";
test("stops_at_three", () => { assert.match(readFileSync(${JSON.stringify(join(root, "real/a.mjs"))}, "utf8"), /limit = 3/, "元が変わった"); assert.equal(limit, 3, "壊れた"); });
`,
  );
  const config = JSON.parse(read("workflow.config.json"));
  config.breakTests[0].failed = "壊れた";
  write("workflow.config.json", JSON.stringify(config));
  assert.equal(prove({}), 0, logs?.join("\n"));
});

test("写しの外は壊さない", () => {
  write("node_modules/dep/a.mjs", SOURCE);
  assert.equal(prove({ file: "node_modules/dep/a.mjs" }), 1);
  assert.match(logs[0], /写しの中にない/);
});

test("自分のパッケージへのリンクは、写しのほうを読む", () => {
  write("packages/core/package.json", '{ "name": "@app/core", "type": "module", "exports": "./a.mjs" }');
  write("packages/core/a.mjs", SOURCE);
  mkdirSync(join(root, "node_modules/@app"), { recursive: true });
  symlinkSync("../../packages/core", join(root, "node_modules/@app/core"));
  write("tests/a.mjs", read("tests/a.mjs").replace("../src/a.mjs", "@app/core"));
  assert.equal(prove({ file: "packages/core/a.mjs" }), 0, logs?.join("\n"));
});

test("同時に2つは動かさない", () => {
  mkdirSync(`${copyPath(root)}.lock`);
  try {
    assert.throws(() => prove({}), /別の npm run break が動いている/);
  } finally {
    rmSync(`${copyPath(root)}.lock`, { recursive: true });
  }
});

test("ない変更記録の名前は、成功にしない", () => {
  assert.throws(() => proveBreaks(root, "gone"), /gone がない/);
});

test("動かしている間に書き足した壊し方を消さない", () => {
  const added = { file: "src/a.mjs", from: "x", to: "y", test: "weak" };
  const entry = { file: "src/a.mjs", from: "limit = 3", to: "limit = 9", test: "stops_at_three" };
  write(BREAKS, JSON.stringify([entry]));
  // 知らせるのは書き込む直前なので、そこで書き足す。
  proveBreaks(root, undefined, () => write(BREAKS, JSON.stringify([entry, added])));
  const breaks = JSON.parse(read(BREAKS));
  assert.ok(breaks[0].confirmed);
  assert.deepEqual(breaks[1], added);
});
