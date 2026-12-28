// Run: node --test tests/*.test.js
// The place in a set and the count at its end come from one rule
// (look/results.js), for every item type this trainer's task code can show.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const sandbox = { window: {} };
for (const f of ["games.js", "look/results.js"]) vm.runInNewContext(read(f), sandbox);
const R = sandbox.window.NMPPResults;
const { lookItem } = sandbox.window.NMPPGames; // how app.js hands an item to the look

// every type app.js can show, from its own list of renderers
const TYPES = [...read("app.js").matchAll(/^    (\w+)\(container, item\) \{/gm)].map((m) => m[1]);
const NEITHER = ["open_schema", "passage", "printable", "read_aloud", "sentence_read", "trace"]; // an `open_schema` without a number
const NUMBER = { answer: { value: 1 } };
const LINES = { sentences: [{ lines: ["Lapė norėjo", "obuolio."] }] };
const SENTENCES = [
  { id: "sentence_read", type: "sentence_read", data: LINES }, // a text to read
  { id: "sentence-check", type: "sentence_read", data: { ...LINES, check: { kind: "yes_no" } }, answer: { index: 0 } },
];

test("the place's last number is the count at the end, for every item type", () => {
  assert.equal(TYPES.length, 17);
  assert.ok(NEITHER.every((t) => TYPES.includes(t)));
  const items = [
    ...TYPES.filter((type) => type !== "sentence_read").map((type) => ({ id: type, type })),
    ...SENTENCES.map(lookItem),
    { id: "number", type: "open_schema", ...NUMBER }, // a card that asks for a number
    { id: "unknown", type: "new_type", ...NUMBER }, // drawn as such a card
    { id: "unknown-text", type: "new_type" },
  ];
  const neither = (i) => NEITHER.includes(i.id) || i.id === "unknown-text";
  const tasks = items.filter((i) => !neither(i)).length;
  for (const correct of [true, false]) {
    const done = R.tasksOf(items, items.map((i) => ({ item_id: i.id, answer: neither(i) ? null : {}, correct: neither(i) ? null : correct })));
    const places = items.map((_, n) => R.place(items, n));
    assert.equal(done.length, tasks);
    assert.deepEqual(places.filter(Boolean), done.map((t) => `${t.no} užduotis iš ${tasks}`));
    items.forEach((i, n) => assert.equal(places[n] === "", neither(i), i.id));
    assert.equal(R.countRight(done), correct ? tasks : 0);
  }
  // each kind alone, after one plain task
  for (const i of items) {
    const set = [{ id: "a", type: "number_input", ...NUMBER }, i];
    const n = R.tasksOf(set, [{ item_id: "a", answer: { value: 1 }, correct: true }, { item_id: i.id, answer: null, correct: null }]).length;
    assert.equal(set.map((_, k) => R.place(set, k)).filter(Boolean).at(-1), `${n} užduotis iš ${n}`, i.id);
  }
});

test("a test: a task is right when it got all its points", () => {
  const q = (id) => ({ id, type: "number_input", ...NUMBER });
  const items = [{ id: "s", type: "test_start" }, { id: "p", type: "passage", data: {} }, q("a"), q("b"), q("c")];
  const answers = [
    { item_id: "a", answer: { value: 1 }, correct: true, points: 2, max_points: 2 },
    { item_id: "b", answer: { value: 3 }, correct: false, points: 0, max_points: 1 },
    { item_id: "c", answer: null, correct: false, points: 0, max_points: 1, skipped: true },
  ];
  const done = R.tasksOf(items, answers);
  assert.deepEqual(Array.from(done, (t) => t.mark), ["right", "wrong", "empty"]);
  assert.equal(R.rightLine("atlikai", R.countRight(done), done.length), "Teisingai atlikai 1 užduotį iš 3.");
});
