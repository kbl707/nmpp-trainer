// The shared look is a copy: every file as its manifest says, nothing else in
// the folder but SOURCE, the commit it was copied from.
// Run: node --test tests/*.test.js
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const look = path.join(__dirname, "../look");
const files = fs.readdirSync(look, { recursive: true })
  .map((f) => f.split(path.sep).join("/"))
  .filter((f) => path.basename(f) !== ".DS_Store" && fs.statSync(path.join(look, f)).isFile())
  .sort();
const read = (f) => fs.readFileSync(path.join(look, f));
const listed = read("MANIFEST").toString().trimEnd().split("\n").map((line) => {
  const m = /^([0-9a-f]{64})  (\S+)$/.exec(line);
  assert.ok(m, `a line of the manifest: ${line}`);
  return { digest: m[1], file: m[2] };
});

test("the copy: every listed file is there and unchanged", () => {
  assert.ok(listed.length > 5);
  for (const { digest, file } of listed) {
    assert.ok(files.includes(file), `${file} is missing`);
    assert.equal(crypto.createHash("sha256").update(read(file)).digest("hex"), digest, `${file} differs from the manifest`);
  }
});

test("the copy: nothing is unlisted but the manifest itself and SOURCE", () => {
  assert.deepEqual(files, [...listed.map((l) => l.file), "MANIFEST", "SOURCE"].sort());
});

test("SOURCE is one line of 40 hex characters", () => {
  assert.match(read("SOURCE").toString(), /^[0-9a-f]{40}\n$/);
});

test("the copy names no repo and no site address", () => {
  for (const f of files) assert.doesNotMatch(read(f).toString(), /nmpp-|pages\.dev|github\.io/, f);
});
