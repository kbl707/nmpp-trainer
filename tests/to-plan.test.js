// Run: node --test tests/*.test.js
// to-plan.js attaches NMPPToPlan to `window`; give it a stub and load it as-is.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const code = fs.readFileSync(path.join(__dirname, "..", "to-plan.js"), "utf8");
function load(window) {
  vm.runInNewContext(code, { window, URLSearchParams });
  return window;
}
const { realDate, planAddress } = load({}).NMPPToPlan;

test("realDate: only a real calendar date in YYYY-MM-DD", () => {
  ["2026-12-29", "2027-01-01", "2028-02-29"].forEach((d) => assert.strictEqual(realDate(d), d));
  ["2026-02-29", "2026-02-30", "2026-13-01", "2026-00-10", "2026-12-00", "2026-12-32", "2026-1-5", "26-12-29",
    "2026-12-29T10:00", " 2026-12-29", "2026-12-29\n", "2026/12/29", "nonsense", "", null, undefined,
  ].forEach((d) => assert.strictEqual(realDate(d), null, JSON.stringify(d)));
});

test("planAddress: each child, without a date", () => {
  assert.strictEqual(planAddress("h", ""), "../planas/?who=h");
  assert.strictEqual(planAddress("l", ""), "../planas/?who=l");
});

test("planAddress: a real date is carried over", () => {
  assert.strictEqual(planAddress("h", "?date=2026-12-29"), "../planas/?who=h&date=2026-12-29");
  assert.strictEqual(planAddress("l", "?date=2026-12-29"), "../planas/?who=l&date=2026-12-29");
});

test("planAddress: a broken date and other parameters are dropped", () => {
  ["?date=nonsense", "?date=2026-02-30", "?date=", "?date", "?date=%E0%A4%A", "?x=1", "?date=2026-12-29%26who%3Dl"]
    .forEach((s) => assert.strictEqual(planAddress("h", s), "../planas/?who=h", s));
  assert.strictEqual(planAddress("h", "?who=l&x=1&date=2026-12-29&mock=day"), "../planas/?who=h&date=2026-12-29");
});

test("the page's script replaces the address, for the child on its tag", () => {
  ["h", "l"].forEach((who) => {
    const went = [];
    load({
      document: { currentScript: { getAttribute: (n) => (n === "data-who" ? who : null) } },
      location: { search: "?date=2026-12-29&x=1", hash: "#abc", replace: (a) => went.push(a) },
    });
    assert.deepStrictEqual(went, [`../planas/?who=${who}&date=2026-12-29`]);
  });
});
