// Run: node --test tests/*.test.js
// The stickers' credit (SPEC.md §7, §14): the licence asks for a visible
// credit to Flaticon and to each author. The line is drawn in two places,
// `stickerCredit()` in app.js and in planas/plan.js; both are run here with a
// small stand-in for the page.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const LINE =
  "Lipdukų autoriai: Surfsup.Vector, stickerfolio, MEDZ, Stickers, DinosoftLabs ir Valueinvestor, www.flaticon.com";
const AUTHORS = [
  ["Surfsup.Vector", "https://www.flaticon.com/authors/surfsupvector"],
  ["stickerfolio", "https://www.flaticon.com/authors/stickerfolio"],
  ["MEDZ", "https://www.flaticon.com/authors/medz"],
  ["Stickers", "https://www.flaticon.com/authors/stickers"],
  ["DinosoftLabs", "https://www.flaticon.com/authors/dinosoftlabs"],
  ["Valueinvestor", "https://www.flaticon.com/authors/valueinvestor"],
];
const SITE = ["www.flaticon.com", "https://www.flaticon.com/"];

const read = (...p) => fs.readFileSync(path.join(__dirname, "..", ...p), "utf8");

// The source of `stickerCredit()`, from its first line to its closing brace.
function creditSource(file, src) {
  const m = /^  function stickerCredit\(\) \{\n[\s\S]*?^  \}$/m.exec(src);
  assert.ok(m, `${file} has stickerCredit()`);
  return m[0];
}

// app.js builds the line from HTML text.
function trainerCredit() {
  const html = vm.runInNewContext(`(${creditSource("app.js", read("app.js"))})()`, { el: (h) => h });
  const links = [...html.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map((m) => {
    const attr = (name) => (new RegExp(`${name}="([^"]*)"`).exec(m[1]) || [])[1];
    return { text: m[2], href: attr("href"), target: attr("target"), rel: attr("rel") };
  });
  return { text: html.replace(/<[^>]*>/g, ""), links };
}

// planas/plan.js builds it from elements.
function planCredit() {
  const node = (tag, text) => ({ tag, text: text || "", kids: [], appendChild(k) { this.kids.push(k); return k; } });
  const line = vm.runInNewContext(`(${creditSource("planas/plan.js", read("planas", "plan.js"))})()`, {
    el: (tag, className, text) => node(tag, text),
    document: { createTextNode: (text) => node("#text", text) },
  });
  const textOf = (n) => n.text + n.kids.map(textOf).join("");
  return {
    text: textOf(line),
    links: line.kids.filter((k) => k.tag === "a").map((a) => ({ text: a.text, href: a.href, target: a.target, rel: a.rel })),
  };
}

const PLACES = [["the trainer", trainerCredit], ["the plan page", planCredit]];

test("credit: both places say the same line", () => {
  for (const [place, credit] of PLACES) assert.strictEqual(credit().text, LINE, place);
});

test("credit: six author links and Flaticon's, each in a new tab", () => {
  for (const [place, credit] of PLACES) {
    const want = AUTHORS.concat([SITE]).map(([text, href]) => ({ text, href, target: "_blank", rel: "noopener" }));
    assert.deepStrictEqual(credit().links, want, place);
  }
});
