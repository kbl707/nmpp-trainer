// Run: node --test tests/*.test.js
// Whose the pictures are. The plan page shows stickers: their licence asks for
// a visible credit to Flaticon and to each author (SPEC.md §14). The trainer
// shows the animals of look/animals/ (SPEC.md §7). Both lines are run here with
// a small stand-in for the page.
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

// The source of a function, from its first line to its closing brace.
function source(name, src) {
  const m = new RegExp(`^  function ${name}\\(\\) \\{\\n[\\s\\S]*?^  \\}$`, "m").exec(src);
  assert.ok(m, `${name}() is there`);
  return m[0];
}

// planas/plan.js builds it from elements.
function planCredit() {
  const node = (tag, text) => ({ tag, text: text || "", kids: [], appendChild(k) { this.kids.push(k); return k; } });
  const line = vm.runInNewContext(`(${source("stickerCredit", read("planas", "plan.js"))})()`, {
    el: (tag, className, text) => node(tag, text),
    document: { createTextNode: (text) => node("#text", text) },
  });
  const textOf = (n) => n.text + n.kids.map(textOf).join("");
  return {
    text: textOf(line),
    links: line.kids.filter((k) => k.tag === "a").map((a) => ({ text: a.text, href: a.href, target: a.target, rel: a.rel })),
  };
}

test("credit: the plan page names every author, each a link in a new tab", () => {
  const { text, links } = planCredit();
  assert.strictEqual(text, LINE);
  assert.deepStrictEqual(links, AUTHORS.concat([SITE]).map(([t, href]) => ({ text: t, href, target: "_blank", rel: "noopener" })));
});

test("credit: the trainer links to the animals' licence and shows no sticker", () => {
  const app = read("app.js");
  const html = vm.runInNewContext(`(${source("credit", app)})()`, { el: (h) => h, SITE_BASE: "https://site.test/" });
  assert.strictEqual(html, '<p class="credit"><a href="https://site.test/look/animals/LICENSE.txt" target="_blank" rel="noopener">Gyvūnai: Fluent Emoji</a></p>');
  assert.match(read("look", "animals", "LICENSE.txt"), /MIT License/);
  for (const f of ["app.js", "games.js", "test-mode.js", "styles.css"]) assert.doesNotMatch(read(f), /sticker|flaticon/i, f);
});
