// Run: node --test tests/*.test.js
// links.js attaches NMPPLinks to `window`; give it a stub and load it as-is.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sandbox = { window: { location: { href: "https://site.example/trainer/" } }, URL };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "links.js"), "utf8"), sandbox);
const { safeLink } = sandbox.window.NMPPLinks;
const HERE = "https://site.example/trainer/l/uzduotys/?date=2026-12-21";

test("safeLink: an https address is used", () => {
  assert.strictEqual(safeLink("https://other.example/a.pdf?x=1#y", HERE), "https://other.example/a.pdf?x=1#y");
  assert.strictEqual(safeLink("  HTTPS://other.example/a.pdf ", HERE), "https://other.example/a.pdf");
});

test("safeLink: a path on this site is used, from the page's own address", () => {
  assert.strictEqual(safeLink("printables/a.html"), "https://site.example/trainer/printables/a.html");
  assert.strictEqual(safeLink("../../printables/a.html", HERE), "https://site.example/trainer/printables/a.html");
  assert.strictEqual(safeLink("/trainer/printables/a.html", HERE), "https://site.example/trainer/printables/a.html");
  assert.strictEqual(safeLink("printables/a.html", "http://localhost:8123/"), "http://localhost:8123/printables/a.html");
});

test("safeLink: anything else gives no link", () => {
  [
    "javascript:alert(1)", " JavaScript:alert(1)", "java\nscript:alert(1)", "\u0001javascript:alert(1)",
    "data:text/html,x", "vbscript:x", "blob:https://site.example/1", "file:///a.html", "mailto:a@b.example",
    "http://other.example/a.html", "http://site.example/a.html", "//other.example/a.html", "/\\other.example/a.html",
    "\\\\other.example\\a.html", "https:a.html", "https://", "", "   ", null, undefined, 5, {}, ["https://a.example"],
  ].forEach((v) => assert.strictEqual(safeLink(v, HERE), null, JSON.stringify(v)));
  assert.strictEqual(safeLink("a.html", "about:blank"), null);
  assert.strictEqual(safeLink("a.html", "file:///site/index.html"), null);
});
