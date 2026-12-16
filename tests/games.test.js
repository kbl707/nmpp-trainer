// Run: node --test tests/*.test.js
// games.js attaches NMPPGames to `window`; give it a stub and load it as-is.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "games.js"), "utf8"), sandbox);
const G = sandbox.window.NMPPGames;
const plain = (o) => JSON.parse(JSON.stringify(o)); // vm objects have a foreign prototype

test("scoreEyeTrack: sweep values", () => {
  assert.deepStrictEqual(plain(G.scoreEyeTrack([1000, 5000], [1200, 9000], 1200, 350)), {
    hits: 1, misses: 1, false_taps: 1, rt_ms: [200],
  });
});

test("scoreEyeTrack: empty inputs give zeros", () => {
  assert.deepStrictEqual(plain(G.scoreEyeTrack([], [])), { hits: 0, misses: 0, false_taps: 0, rt_ms: [] });
  assert.deepStrictEqual(plain(G.scoreEyeTrack([1000], [])), { hits: 0, misses: 1, false_taps: 0, rt_ms: [] });
  assert.deepStrictEqual(plain(G.scoreEyeTrack([], [500])), { hits: 0, misses: 0, false_taps: 1, rt_ms: [] });
});

test("scoreEyeTrack: grace window edge and tap used once", () => {
  assert.strictEqual(G.scoreEyeTrack([1000], [2550], 1200, 350).hits, 1); // on + red + grace
  assert.strictEqual(G.scoreEyeTrack([1000], [2551], 1200, 350).hits, 0);
  assert.strictEqual(G.scoreEyeTrack([1000], [999], 1200, 350).hits, 0); // before onset
  const r = G.scoreEyeTrack([1000, 1500], [1600], 1200, 350);
  assert.strictEqual(r.hits, 1);
  assert.strictEqual(r.misses, 1);
});

test("huntOutcome", () => {
  assert.strictEqual(G.huntOutcome(5, 5, 0, 5, 1000).correct, true);
  assert.strictEqual(G.huntOutcome(5, 5, 1, 5, 1000).correct, true);
  assert.strictEqual(G.huntOutcome(5, 5, 2, 5, 1000).correct, false);
  assert.strictEqual(G.huntOutcome(4, 5, 0, 5, 1000).correct, false);
  assert.strictEqual(G.huntOutcome(4, 5, 0, 5, 1000).answer.missed, 1);
  assert.strictEqual(G.huntOutcome(5, 5, 0, undefined, 1000).correct, true); // count defaults to total
});

test("flashOutcome", () => {
  const t = (n, ok) => Array.from({ length: n }, (_, i) => ({ shown: "a", picked: i < ok ? "a" : "b" }));
  assert.strictEqual(G.flashOutcome(t(10, 9)).correct, true);
  assert.strictEqual(G.flashOutcome(t(10, 8)).correct, false);
  assert.strictEqual(G.flashOutcome(t(10, 9)).answer.accuracy, 0.9);
  const empty = G.flashOutcome([]);
  assert.strictEqual(empty.correct, false);
  assert.strictEqual(empty.answer.accuracy, 0);
});

test("traceStats", () => {
  assert.deepStrictEqual(plain(G.traceStats([], 500, 0, 0)), {
    mean_deviation_px: 0, max_deviation_px: 0, ms: 500, lifted_count: 0, laps_done: 0,
  });
  const s = G.traceStats([2, 4, 9], 1200, 1, 2);
  assert.strictEqual(s.mean_deviation_px, 5);
  assert.strictEqual(s.max_deviation_px, 9);
  assert.strictEqual(s.lifted_count, 1);
  assert.strictEqual(s.laps_done, 2);
});

test("pickChangeTimes: n sorted onsets at least 3 s apart", () => {
  const t = G.pickChangeTimes(3, 30);
  assert.strictEqual(t.length, 3);
  for (let i = 1; i < t.length; i++) assert.ok(t[i] - t[i - 1] >= 3);
});

function fakeStorage(init) {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    removeItem: (k) => m.delete(k),
    has: (k) => m.has(k),
  };
}

test("flushAbandoned: keeps the local copy when the insert fails, drops it on success", async () => {
  const saved = JSON.stringify({ answers: [{ correct: true }], lastElapsedMs: 5000 });
  for (const [label, insert, kept] of [
    ["error result", async () => ({ error: { message: "check violation" } }), true],
    ["thrown", async () => { throw new Error("offline"); }, true],
    ["success", async () => ({ error: null }), false],
  ]) {
    const st = fakeStorage({ "p:old": saved, "p:today": saved, "other": "x" });
    await G.flushAbandoned(st, "p:", new Set(["today"]), insert);
    assert.strictEqual(st.has("p:old"), kept, label);
    assert.ok(st.has("p:today") && st.has("other"), label + ": untouched keys");
  }
});

test("flushAbandoned: empty or unparsable copies are dropped without an insert", async () => {
  const st = fakeStorage({ "p:a": JSON.stringify({ answers: [] }), "p:b": "{bad" });
  let calls = 0;
  await G.flushAbandoned(st, "p:", new Set(), async () => { calls++; return {}; });
  assert.strictEqual(calls, 0);
  assert.ok(!st.has("p:a") && !st.has("p:b"));
});

test("flushPending: saves stored rows, keeps them when the insert fails, drops junk", async () => {
  const row = JSON.stringify({ task_set_id: "s1", answers: [], interrupted: false });
  for (const [label, insert, kept, saved] of [
    ["error result", async () => ({ error: { message: "offline" } }), true, []],
    ["thrown", async () => { throw new Error("offline"); }, true, []],
    ["success", async () => ({ error: null }), false, ["s1"]],
  ]) {
    const st = fakeStorage({ "u:s1": row, "u:bad": "{bad", "u:empty": "{}", "other": "x" });
    const got = await G.flushPending(st, "u:", insert);
    assert.deepStrictEqual(plain(got), saved, label);
    assert.strictEqual(st.has("u:s1"), kept, label);
    assert.ok(!st.has("u:bad") && !st.has("u:empty"), label + ": junk dropped");
    assert.ok(st.has("other"), label + ": other keys untouched");
  }
});

test("remainingSets: offers the day's other sets until the server says none are left", () => {
  const day = [{ id: "lt" }, { id: "mat" }];
  const ids = (xs) => plain(xs.map((t) => t.id));
  assert.deepStrictEqual(ids(G.remainingSets(day, "lt", 1, new Set())), ["mat"]);
  assert.deepStrictEqual(ids(G.remainingSets(day, "lt", 0, new Set())), []);
  // offline: trust this device's record
  assert.deepStrictEqual(ids(G.remainingSets(day, "lt", null, new Set())), ["mat"]);
  assert.deepStrictEqual(ids(G.remainingSets(day, "lt", null, new Set(["mat"]))), []);
  // server says one is left but this device thinks it's done: offer it anyway
  assert.deepStrictEqual(ids(G.remainingSets(day, "lt", 1, new Set(["mat"]))), ["mat"]);
  assert.deepStrictEqual(ids(G.remainingSets([{ id: "lt" }], "lt", null, new Set())), []);
});

// ---- §7.3 learning from a mistake: steps, the similar task, resuming -------

const NUM = (extra) => Object.assign({ id: "m1", type: "number_input", prompt: "12 + 9 = ?", data: { text: "" }, answer: { value: 21 } }, extra);
const AGAIN_NUM = { prompt: "14 + 8 = ?", data: { text: "" }, answer: { value: 22 }, steps: ["14 + 6 = 20", "20 + 2 = 22"] };

test("validSteps: 1 to 5 non-empty texts, anything else ignored", () => {
  assert.deepStrictEqual(plain(G.validSteps(["a"])), ["a"]);
  assert.deepStrictEqual(plain(G.validSteps([" a ", 2, "c"])), ["a", "2", "c"]);
  assert.strictEqual(G.validSteps(["1", "2", "3", "4", "5"]).length, 5);
  for (const bad of [undefined, null, "a", 3, {}, [], ["1", "2", "3", "4", "5", "6"], ["a", ""], ["a", "  "], ["a", null], [{}], [NaN]]) {
    assert.strictEqual(G.validSteps(bad), null, JSON.stringify(bad));
  }
});

test("itemSteps: only the five anti-guessing types", () => {
  assert.deepStrictEqual(plain(G.itemSteps(NUM({ steps: ["x"] }))), ["x"]);
  for (const type of ["quick_math", "number_input", "choice", "compare", "match"]) {
    assert.ok(G.itemSteps({ type, steps: ["x"] }), type);
  }
  for (const type of ["open_schema", "line_find", "word_gap", "passage", undefined]) {
    assert.strictEqual(G.itemSteps({ type, steps: ["x"] }), null, String(type));
  }
  assert.strictEqual(G.itemSteps(NUM()), null);
  assert.strictEqual(G.itemSteps(null), null);
});

test("maxAttempts: 4 without steps, 2 with steps, 2 for the similar task", () => {
  assert.strictEqual(G.maxAttempts(NUM()), 4);
  assert.strictEqual(G.maxAttempts(NUM({ steps: "not an array" })), 4); // broken steps: old flow
  assert.strictEqual(G.maxAttempts(NUM({ steps: ["a", "b"] })), 2);
  assert.strictEqual(G.maxAttempts({ type: "number_input" }, true), 2);
});

test("afterWrong: retry while tries are left, then steps or the answer", () => {
  assert.strictEqual(G.afterWrong(1, 2, true), "retry");
  assert.strictEqual(G.afterWrong(2, 2, true), "steps");
  assert.strictEqual(G.afterWrong(1, 4, false), "retry");
  assert.strictEqual(G.afterWrong(3, 4, false), "retry");
  assert.strictEqual(G.afterWrong(4, 4, false), "answer");
});

test("validAgain: a similar task of the same type, shape checked per type", () => {
  const a = plain(G.validAgain(NUM({ steps: ["s"], again: AGAIN_NUM })));
  assert.deepStrictEqual(a, { id: "m1:again", type: "number_input", prompt: "14 + 8 = ?", data: { text: "" }, answer: { value: 22 }, steps: ["14 + 6 = 20", "20 + 2 = 22"] });
  // its own broken steps are dropped, the task stays
  assert.strictEqual(G.validAgain(NUM({ again: Object.assign({}, AGAIN_NUM, { steps: [""] }) })).steps, null);
  // a hint is never carried over
  assert.strictEqual("hint" in G.validAgain(NUM({ again: Object.assign({ hint: "x" }, AGAIN_NUM) })), false);

  const ok = [
    { type: "quick_math", again: { prompt: "3 × 4", data: { expr: "3 × 4" }, answer: { value: 12 } } },
    { type: "choice", again: { prompt: "Kuris?", data: { options: ["a", "b"] }, answer: { index: 1 } } },
    { type: "compare", again: { prompt: "Palygink", data: { left: 2340, right: 2430 }, answer: { sign: "<" } } },
    { type: "match", again: { prompt: "Sujunk", data: { left: ["a", "b"], right: ["1", "2"] }, answer: { pairs: [[0, 1], [1, 0]] } } },
  ];
  ok.forEach((it) => assert.ok(G.validAgain(Object.assign({ id: "x" }, it)), it.type));

  const bad = [
    NUM({ again: "x" }),
    NUM({ again: [] }),
    NUM({ again: { data: {}, answer: { value: 1 } } }), // no prompt
    NUM({ again: { prompt: " ", data: {}, answer: { value: 1 } } }),
    NUM({ again: { prompt: "p", answer: { value: 1 } } }), // no data
    NUM({ again: { prompt: "p", data: {}, answer: { value: "1" } } }), // value not a number
    NUM({ again: { prompt: "p", data: {}, answer: { value: Infinity } } }),
    { id: "c", type: "choice", again: { prompt: "p", data: { options: ["a", "b"] }, answer: { index: 2 } } },
    { id: "c", type: "choice", again: { prompt: "p", data: { options: ["a"] }, answer: { index: 0 } } },
    { id: "c", type: "choice", again: { prompt: "p", data: { options: ["a", {}] }, answer: { index: 0 } } },
    { id: "k", type: "compare", again: { prompt: "p", data: { left: 1, right: 2 }, answer: { sign: "≤" } } },
    { id: "k", type: "compare", again: { prompt: "p", data: { left: 1 }, answer: { sign: "<" } } },
    { id: "s", type: "match", again: { prompt: "p", data: { left: ["a"], right: ["1", "2"] }, answer: { pairs: [[0, 0]] } } },
    { id: "s", type: "match", again: { prompt: "p", data: { left: ["a"], right: ["1"] }, answer: { pairs: [[0, 5]] } } },
    { id: "s", type: "match", again: { prompt: "p", data: { left: ["a"], right: ["1"] }, answer: { pairs: [] } } },
    { id: "o", type: "open_schema", again: { prompt: "p", data: {}, answer: { value: 1 } } }, // not one of the five
  ];
  bad.forEach((it, i) => assert.strictEqual(G.validAgain(it), null, "bad #" + i));
});

test("againFollows: only after the steps, only with a valid similar task", () => {
  const item = NUM({ steps: ["s"], again: AGAIN_NUM });
  assert.strictEqual(G.againFollows(item, "steps"), true);
  assert.strictEqual(G.againFollows(item, "answer"), false);
  assert.strictEqual(G.againFollows(NUM({ steps: ["s"] }), "steps"), false);
  assert.strictEqual(G.againFollows(NUM({ steps: ["s"], again: { prompt: "p" } }), "steps"), false);
});

test("retryLine: maths line for H, reading line for L, calm line for the three new subjects", () => {
  assert.strictEqual(G.retryLine("h", "matematika"), "Dar kartą. Skaičiuok sąsiuvinyje.");
  assert.strictEqual(G.retryLine("h", "lietuviu"), "Dar kartą. Skaičiuok sąsiuvinyje.");
  assert.strictEqual(G.retryLine("l", "lietuviu"), "Dar kartą. Paskaityk tekstą.");
  assert.strictEqual(G.retryLine("l", undefined), "Dar kartą. Paskaityk tekstą.");
  for (const s of ["anglu", "visuomene", "gamta"]) {
    assert.strictEqual(G.retryLine("h", s), "Dar kartą. Pagalvok ramiai.");
    assert.strictEqual(G.retryLine("l", s), "Dar kartą. Pagalvok ramiai.");
  }
});

test("againRecord: the shape kept inside the first item's answer", () => {
  assert.deepStrictEqual(plain(G.againRecord({ value: 22 }, true, 1, 7)), { answer: { value: 22 }, correct: true, attempts: 1, seconds: 7 });
  assert.strictEqual(G.againRecord({ value: 3 }, 0, 2, 9).correct, false);
});

test("resumePoint: a saved item is never shown or saved twice", () => {
  const items = [
    { id: "a", type: "quick_math", data: { expr: "2 × 3" }, answer: { value: 6 } },
    NUM({ id: "b", steps: ["s1", "s2"], again: AGAIN_NUM }),
    NUM({ id: "c", steps: ["s1"] }),
    { id: "d", type: "quick_math", data: { expr: "1 + 1" }, answer: { value: 2 } },
  ];
  const ans = (id, correct, more) => Object.assign({ item_id: id, answer: {}, correct, seconds: 3, stars: correct ? 2 : 0, attempts: 2 }, more);
  const R = (answers, index) => plain(G.resumePoint(items, answers, index));

  // fresh and normal positions: nothing saved for the item at index
  assert.deepStrictEqual(R([], 0), { index: 0, stage: "item" });
  assert.deepStrictEqual(R([ans("a", true)], 1), { index: 1, stage: "item" });
  // reload mid-item (first wrong try not saved): the item starts again
  assert.deepStrictEqual(R([ans("a", true)], 1), { index: 1, stage: "item" });
  // reload on the steps screen: the item is saved, its similar task starts
  assert.deepStrictEqual(R([ans("a", true), ans("b", false)], 1), { index: 1, stage: "again" });
  // reload during the similar task: the same, the similar task starts again
  assert.deepStrictEqual(R([ans("a", true), ans("b", false)], 1), { index: 1, stage: "again" });
  // similar task already recorded: move on
  assert.deepStrictEqual(R([ans("a", true), ans("b", false, { again: { correct: true } })], 1), { index: 2, stage: "item" });
  // right at the second try (saved correct): no similar task, move on
  assert.deepStrictEqual(R([ans("a", true), ans("b", true)], 1), { index: 2, stage: "item" });
  // steps without a similar task: move on
  assert.deepStrictEqual(R([ans("a", true), ans("b", false, { again: {} }), ans("c", false)], 2), { index: 3, stage: "item" });
  // an old item revealed after 4 tries then reloaded: move on, never saved twice
  assert.deepStrictEqual(R([ans("a", false, { attempts: 4 })], 0), { index: 1, stage: "item" });
  // the last item saved: the set is over
  assert.deepStrictEqual(R([ans("a", true), ans("b", true), ans("c", true), ans("d", false)], 3), { index: 4, stage: "item" });
  assert.deepStrictEqual(R([], 9), { index: 4, stage: "item" });
  // the last answer belongs to an earlier item: the item at index is not saved
  assert.deepStrictEqual(R([ans("a", true)], 2), { index: 2, stage: "item" });
  // the same id twice in a set: the second is not taken as saved
  const dup = [{ id: "x", type: "quick_math" }, { id: "x", type: "quick_math" }];
  assert.deepStrictEqual(plain(G.resumePoint(dup, [ans("x", true)], 1)), { index: 1, stage: "item" });
  // a broken similar task is skipped
  const broken = [NUM({ id: "b", steps: ["s"], again: { prompt: "p" } })];
  assert.deepStrictEqual(plain(G.resumePoint(broken, [ans("b", false)], 0)), { index: 1, stage: "item" });
  // junk in storage never throws
  assert.deepStrictEqual(plain(G.resumePoint(null, null, "x")), { index: 0, stage: "item" });
});

test("a whole item: the similar task adds no answer, no stars, no count", () => {
  // what app.js does, step by step, with the pure rules
  const item = NUM({ steps: ["12 + 8 = 20", "20 + 1 = 21"], again: AGAIN_NUM });
  const answers = [];
  const max = G.maxAttempts(item);
  assert.strictEqual(G.afterWrong(1, max, !!G.itemSteps(item)), "retry");
  const outcome = G.afterWrong(2, max, !!G.itemSteps(item));
  assert.strictEqual(outcome, "steps");
  answers.push({ item_id: "m1", answer: { value: 20 }, correct: false, seconds: 14, stars: 0, attempts: 2, first_answer: { value: 19 } });
  assert.strictEqual(G.againFollows(item, outcome), true);
  const again = G.validAgain(item);
  assert.strictEqual(G.maxAttempts(again, true), 2);
  answers[0].again = G.againRecord({ value: 22 }, true, 1, 6);
  assert.strictEqual(answers.length, 1);
  assert.strictEqual(answers.filter((a) => a.correct === true).length, 0); // correct_count
  assert.strictEqual(answers.filter((a) => a.correct !== null).length, 1); // total_autochecked
  assert.strictEqual(answers.reduce((s, a) => s + (a.stars || 0), 0), 0); // stars
  assert.deepStrictEqual(plain(G.resumePoint([item], answers, 0)), { index: 1, stage: "item" });
});
