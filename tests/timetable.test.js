// Run: node --test tests/*.test.js
// timetable/<who>.json holds the week's lesson times, taken from the DAYS and
// DATA constants of the old weekly pages (h/index.html, l/index.html at commit
// d588b7b). CI checks out one commit only, so the old pages cannot be read
// there: the test compares with a SHA-256 of
// JSON.stringify([DAYS, DATA]) computed from those pages. When a timetable is
// changed on purpose, change its hash here too.
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OLD = {
  // the old page of H had seven days, the one of L six (no Sunday)
  h: { days: 7, sha256: "423a1cbc8e1724727b6db6e9d414a596e8bb2190aba160bb16dda83330056aab" },
  l: { days: 6, sha256: "e25d7b60220d106b451f82a5319dab2f85cf1401216f948adf9db7bcfb86de8f" },
};

for (const who of ["h", "l"]) {
  const read = () => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "timetable", `${who}.json`), "utf8"));

  test(`timetable/${who}.json: a note, the days and a slot list for each`, () => {
    const t = read();
    assert.deepStrictEqual(Object.keys(t), ["note", "days", "slots"]);
    assert.match(t.note, /Vilnius times/);
    assert.strictEqual(t.days.length, OLD[who].days);
    assert.strictEqual(t.slots.length, OLD[who].days);
    assert.ok(t.slots.every(Array.isArray));
  });

  test(`timetable/${who}.json: equal to the constants of the old page`, () => {
    const t = read();
    const hash = crypto.createHash("sha256").update(JSON.stringify([t.days, t.slots])).digest("hex");
    assert.strictEqual(hash, OLD[who].sha256);
  });
}
