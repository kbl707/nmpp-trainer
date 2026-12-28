// Run: node --test tests/*.test.js
// games.js attaches NMPPGames to `window`; give it a stub and load it as-is.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sandbox = { window: {}, URLSearchParams };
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

test("maxAttempts: one try for two or three choices, the others as before", () => {
  const C = (n, more) => Object.assign({ id: "c", type: "choice", data: { options: ["a", "b", "c", "d", "e"].slice(0, n) }, answer: { index: 0 } }, more);
  for (const n of [2, 3]) {
    assert.strictEqual(G.maxAttempts(C(n)), 1);
    assert.strictEqual(G.maxAttempts(C(n, { steps: ["s"] })), 1);
    assert.strictEqual(G.maxAttempts(C(n), true), 1); // as the similar task
  }
  for (const n of [4, 5]) {
    assert.strictEqual(G.maxAttempts(C(n, { steps: ["s"] })), 2);
    assert.strictEqual(G.maxAttempts(C(n), true), 2);
    assert.strictEqual(G.maxAttempts(C(n)), 4); // without steps: as before
  }
  // the one wrong answer leads where the last wrong one did
  assert.strictEqual(G.afterWrong(1, 1, true), "steps");
  assert.strictEqual(G.afterWrong(1, 1, false), "answer");
  // three signs or a short match are other kinds of task
  assert.strictEqual(G.maxAttempts({ type: "compare", data: { left: 1, right: 2 }, answer: { sign: "<" }, steps: ["s"] }), 2);
  assert.strictEqual(G.maxAttempts({ type: "match", data: { left: ["a", "b"], right: ["1", "2"] }, steps: ["s"] }), 2);
  assert.strictEqual(G.maxAttempts({ type: "choice" }), 4); // no options: never an error
});

test("ruleCard: only a first open_schema that asks for no number", () => {
  const rule = { id: "r", type: "open_schema", prompt: "Taisyklė", data: {} };
  assert.strictEqual(G.ruleCard([rule, NUM()]), rule);
  assert.strictEqual(G.ruleCard([NUM(), rule]), null);
  assert.strictEqual(G.ruleCard([Object.assign({}, rule, { answer: { value: 21 } })]), null);
  assert.strictEqual(G.ruleCard([{ type: "test_start" }, rule]), null);
  assert.strictEqual(G.ruleCard([]), null);
  assert.strictEqual(G.ruleCard(null), null);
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

test("retryLine: follows the subject, and the text in Lithuanian", () => {
  assert.strictEqual(G.retryLine("h", "matematika", false), "Dar kartą. Skaičiuok sąsiuvinyje.");
  assert.strictEqual(G.retryLine("l", "matematika", false), "Dar kartą. Skaičiuok ant lapo.");
  assert.strictEqual(G.retryLine("h", "matematika", true), "Dar kartą. Skaičiuok sąsiuvinyje."); // a text changes nothing in maths
  for (const who of ["h", "l"]) {
    assert.strictEqual(G.retryLine(who, "lietuviu", true), "Dar kartą. Paskaityk tekstą.");
    assert.strictEqual(G.retryLine(who, "lietuviu", false), "Dar kartą. Pagalvok ramiai.");
    for (const s of ["anglu", "visuomene", "gamta", "pratimai", undefined]) {
      assert.strictEqual(G.retryLine(who, s, false), "Dar kartą. Pagalvok ramiai.");
      assert.strictEqual(G.retryLine(who, s, true), "Dar kartą. Pagalvok ramiai.");
    }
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

// ---- right or wrong, shared by the normal items and the test mode ---------

test("checkAnswer: the same rules as the normal items", () => {
  const num = { type: "number_input", data: {}, answer: { value: 21 } };
  assert.strictEqual(G.checkAnswer(num, { value: 21 }), true);
  assert.strictEqual(G.checkAnswer(num, { value: 20 }), false);
  assert.strictEqual(G.checkAnswer(num, { value: "21" }), false); // text is never right
  assert.strictEqual(G.checkAnswer({ ...num, type: "quick_math" }, { value: 21 }), true);
  const ch = { type: "choice", data: { options: ["a", "b"] }, answer: { index: 1 } };
  assert.strictEqual(G.checkAnswer(ch, { index: 1 }), true);
  assert.strictEqual(G.checkAnswer(ch, { index: 0 }), false);
  const cmp = { type: "compare", data: { left: 1, right: 2 }, answer: { sign: "<" } };
  assert.strictEqual(G.checkAnswer(cmp, { sign: "<" }), true);
  assert.strictEqual(G.checkAnswer(cmp, { sign: ">" }), false);
  const m = { type: "match", data: { left: ["a", "b"], right: ["1", "2"] }, answer: { pairs: [[0, 1], [1, 0]] } };
  assert.strictEqual(G.checkAnswer(m, { pairs: [[1, 0], [0, 1]] }), true); // order of making pairs does not matter
  assert.strictEqual(G.checkAnswer(m, { pairs: [[0, 0], [1, 1]] }), false);
  assert.strictEqual(G.checkAnswer(m, { pairs: [[0, 1]] }), false);
  // junk never throws
  assert.strictEqual(G.checkAnswer(null, { value: 1 }), false);
  assert.strictEqual(G.checkAnswer(num, null), false);
  assert.strictEqual(G.checkAnswer({ type: "number_input" }, { value: 1 }), false);
  assert.strictEqual(G.checkAnswer({ type: "open_schema", answer: { value: 1 } }, { value: 1 }), false);
});

test("numberAnswer: what Number() takes, as the normal field records it", () => {
  assert.strictEqual(G.numberAnswer(""), null);
  assert.strictEqual(G.numberAnswer("  "), null);
  assert.strictEqual(G.numberAnswer(null), null);
  assert.deepStrictEqual(plain(G.numberAnswer(" 42 ")), { value: 42 });
  assert.deepStrictEqual(plain(G.numberAnswer("3.5")), { value: 3.5 });
  assert.deepStrictEqual(plain(G.numberAnswer("1e3")), { value: 1000 });
  assert.deepStrictEqual(plain(G.numberAnswer("abc")), { value: "abc" });
});

// ---- the test mode (SPEC.md §5.9, §7.5) -----------------------------------

const START = { id: "t0", type: "test_start", prompt: "Bandomasis testas", data: { minutes: 60, text: "Sėkmės." } };
const TEST_ITEMS = [
  START,
  { id: "p1", type: "passage", data: { title: "Tekstas", text: "A.\n\nB." } },
  { id: "q1", type: "number_input", prompt: "2 + 3 = ?", data: {}, answer: { value: 5 }, points: 1 },
  { id: "q2", type: "choice", prompt: "Kuris?", passage_ref: "p1", data: { options: ["a", "b", "c"] }, answer: { index: 2 }, points: 2 },
  { id: "q3", type: "compare", data: { left: 10, right: 9 }, answer: { sign: ">" } },
  { id: "q4", type: "match", prompt: "Sujunk", data: { left: ["x", "y"], right: ["1", "2"] }, answer: { pairs: [[0, 0], [1, 1]] }, points: 2 },
  { id: "q5", type: "quick_math", data: { expr: "1 + 1" }, answer: { value: 2 } }, // not a test type
  { id: "q6", type: "open_schema", data: { text: "x" } },
  { id: "q7", type: "choice", data: { options: ["a"] }, answer: { index: 0 } }, // broken shape
  { id: "q8", type: "number_input", data: {}, answer: { value: 7 }, points: 3 }, // 3 -> 1
];

test("isTest / testStart: the first item decides; minutes default to 60", () => {
  assert.strictEqual(G.isTest(TEST_ITEMS), true);
  assert.strictEqual(G.isTest(TEST_ITEMS.slice(1)), false);
  assert.strictEqual(G.isTest([]), false);
  assert.strictEqual(G.isTest(null), false);
  assert.strictEqual(G.isTest([{ id: "a", type: "choice" }, START]), false); // only the first item
  assert.deepStrictEqual(plain(G.testStart(TEST_ITEMS)), { title: "Bandomasis testas", text: "Sėkmės.", minutes: 60 });
  assert.strictEqual(G.testStart([{ type: "test_start", data: { minutes: 45 } }]).minutes, 45);
  for (const bad of [0, -5, 2.5, "60", null, 601]) {
    assert.strictEqual(G.testStart([{ type: "test_start", data: { minutes: bad } }]).minutes, 60, String(bad));
  }
  assert.deepStrictEqual(plain(G.testStart([{ type: "test_start" }])), { title: "", text: "", minutes: 60 });
});

test("testTasks: the four types in order; passages no screen; the rest left out", () => {
  const { tasks, leftOut } = G.testTasks(TEST_ITEMS);
  assert.deepStrictEqual(plain(tasks.map((t) => t.id)), ["q1", "q2", "q3", "q4", "q8"]);
  assert.deepStrictEqual(plain(leftOut), ["q5", "q6", "q7"]);
  assert.deepStrictEqual(plain(G.testTasks([{ id: "a", type: "choice" }])), { tasks: [], leftOut: [] }); // not a test
});

test("itemPoints: 1 or 2, anything else 1", () => {
  assert.strictEqual(G.itemPoints({ points: 2 }), 2);
  assert.strictEqual(G.itemPoints({ points: 1 }), 1);
  for (const p of [undefined, 0, 3, "2", 1.5, null]) assert.strictEqual(G.itemPoints({ points: p }), 1);
});

test("findPassageIn: anywhere in the set, before or after", () => {
  assert.strictEqual(G.findPassageIn(TEST_ITEMS, "p1").id, "p1");
  const later = [START, { id: "q", type: "choice", passage_ref: "p9" }, { id: "p9", type: "passage", data: { text: "t" } }];
  assert.strictEqual(G.findPassageIn(later, "p9").id, "p9");
  assert.strictEqual(G.findPassageIn(TEST_ITEMS, "nope"), null);
  assert.strictEqual(G.findPassageIn(TEST_ITEMS, undefined), null);
  assert.strictEqual(G.findPassageIn(TEST_ITEMS, "q1"), null); // not a passage
});

test("Lithuanian number forms", () => {
  const f = (n) => G.ltForm(n, "užduotis", "užduotys", "užduočių");
  assert.deepStrictEqual([1, 2, 9, 10, 11, 15, 19, 20, 21, 22, 30, 101, 111].map(f), [
    "užduotis", "užduotys", "užduotys", "užduočių", "užduočių", "užduočių", "užduočių", "užduočių",
    "užduotis", "užduotys", "užduočių", "užduotis", "užduočių",
  ]);
});

test("the test's lines", () => {
  const twenty = Array.from({ length: 20 }, (_, i) => ({ points: i < 10 ? 2 : 1 }));
  assert.strictEqual(G.testSummary(twenty, 60), "20 užduočių · 30 taškų · 60 minučių");
  assert.strictEqual(G.testSummary([{ points: 2 }], 1), "1 užduotis · 2 taškai · 1 minutė");
  assert.strictEqual(G.testSummary(twenty.slice(0, 3), 45), "3 užduotys · 6 taškai · 45 minutės");
  assert.strictEqual(G.testSummary(twenty.slice(10, 11), 21), "1 užduotis · 1 taškas · 21 minutė");
  assert.strictEqual(G.taskLabel(3, 2), "3 užduotis · 2 taškai");
  assert.strictEqual(G.taskLabel(12, 1), "12 užduotis · 1 taškas");
  assert.strictEqual(G.taskLabel(5), "5 užduotis"); // outside a test: no points
  assert.strictEqual(G.emptyLine(3), "Dar 3 užduotys be atsakymo");
  assert.strictEqual(G.emptyLine(1), "Dar 1 užduotis be atsakymo");
  assert.strictEqual(G.emptyLine(12), "Dar 12 užduočių be atsakymo");
  assert.strictEqual(G.emptyLine(0), "Atsakei į visas užduotis.");
});

test("timeLeft: whole minutes rounded up, the last five marked, over at zero", () => {
  const T = (ms) => plain(G.timeLeft(60, ms));
  assert.deepStrictEqual(T(0), { minutes: 60, last5: false, over: false, text: "Liko 60 min" });
  assert.strictEqual(T(17 * 60000).text, "Liko 43 min");
  assert.strictEqual(T(17 * 60000 + 1).text, "Liko 43 min");
  assert.strictEqual(T(54 * 60000 + 59000).last5, false); // 5:01 left
  assert.deepStrictEqual(T(55 * 60000), { minutes: 5, last5: true, over: false, text: "Liko 5 min" });
  assert.strictEqual(T(59 * 60000 + 30000).text, "Liko 1 min");
  assert.deepStrictEqual(T(60 * 60000), { minutes: 0, last5: true, over: true, text: "Liko 0 min" });
  assert.strictEqual(T(99 * 60000).minutes, 0);
  assert.strictEqual(T(-5).text, "Liko 60 min");
});

test("addElapsed: real time between ticks, never more than a minute at once", () => {
  assert.strictEqual(G.addElapsed(1000, 1000), 2000);
  assert.strictEqual(G.addElapsed(0, 3600000), 60000); // a sleeping device
  assert.strictEqual(G.addElapsed(500, -2000), 500); // a clock set back
  assert.strictEqual(G.addElapsed(undefined, NaN), 0);
});

test("isAnswered: empty fields, a match only with every pair", () => {
  const { tasks } = G.testTasks(TEST_ITEMS);
  const [num, ch, cmp, m] = tasks;
  assert.strictEqual(G.isAnswered(num, null), false);
  assert.strictEqual(G.isAnswered(num, { value: 0 }), true);
  assert.strictEqual(G.isAnswered(num, { value: "abc" }), true); // typed, wrong
  assert.strictEqual(G.isAnswered(num, { value: "" }), false);
  assert.strictEqual(G.isAnswered(ch, { index: 0 }), true);
  assert.strictEqual(G.isAnswered(ch, { index: 5 }), false);
  assert.strictEqual(G.isAnswered(cmp, { sign: "=" }), true);
  assert.strictEqual(G.isAnswered(cmp, {}), false);
  assert.strictEqual(G.isAnswered(m, { pairs: [[0, 1]] }), false);
  assert.strictEqual(G.isAnswered(m, { pairs: [[0, 1], [1, 0]] }), true);
});

test("scoreTest: one answer per task in order, points only when right", () => {
  const { tasks } = G.testTasks(TEST_ITEMS);
  const responses = {
    q1: { value: 5 }, // right, 1 point
    q2: { index: 0 }, // wrong, worth 2
    q3: null, // empty
    q4: { pairs: [[1, 1], [0, 0]] }, // right, 2 points
    // q8 never touched
  };
  const ms = { q1: 12400, q2: 61000, q3: 2000 };
  const out = plain(G.scoreTest(tasks, responses, ms));
  assert.deepStrictEqual(out, [
    { item_id: "q1", answer: { value: 5 }, correct: true, seconds: 12, attempts: 1, points: 1, max_points: 1, stars: 1 },
    { item_id: "q2", answer: { index: 0 }, correct: false, seconds: 61, attempts: 1, points: 0, max_points: 2, stars: 0 },
    { item_id: "q3", answer: null, correct: false, seconds: 2, attempts: 1, points: 0, max_points: 1, stars: 0, skipped: true },
    { item_id: "q4", answer: { pairs: [[1, 1], [0, 0]] }, correct: true, seconds: 0, attempts: 1, points: 2, max_points: 2, stars: 2 },
    { item_id: "q8", answer: null, correct: false, seconds: 0, attempts: 1, points: 0, max_points: 1, stars: 0, skipped: true },
  ]);
  // a half-made match is saved as empty
  const half = plain(G.scoreTest([tasks[3]], { q4: { pairs: [[0, 0]] } }, {}));
  assert.strictEqual(half[0].answer, null);
  assert.strictEqual(half[0].skipped, true);
  // the counts the save path reads
  assert.strictEqual(out.filter((a) => a.correct === true).length, 2); // correct_count
  assert.strictEqual(out.filter((a) => a.correct !== null).length, 5); // total_autochecked
});

test("testRow and countEmpty: current, answered, empty", () => {
  const { tasks } = G.testTasks(TEST_ITEMS);
  const row = plain(G.testRow(tasks, { q1: { value: 1 }, q4: { pairs: [[0, 0]] } }, 1));
  assert.deepStrictEqual(row, [
    { n: 1, current: false, answered: true },
    { n: 2, current: true, answered: false },
    { n: 3, current: false, answered: false },
    { n: 4, current: false, answered: false },
    { n: 5, current: false, answered: false },
  ]);
  assert.strictEqual(G.countEmpty(tasks, { q1: { value: 1 }, q3: { sign: "<" } }), 3);
  assert.strictEqual(G.countEmpty(tasks, undefined), 5);
});

test("answerText: the answers as plain text for the solutions", () => {
  const { tasks } = G.testTasks(TEST_ITEMS);
  const [num, ch, cmp, m] = tasks;
  assert.strictEqual(G.answerText(num, { value: 5 }), "5");
  assert.strictEqual(G.answerText(num, { value: "abc" }), "abc");
  assert.strictEqual(G.answerText(num, { value: 0.5 }), "0,5");
  assert.strictEqual(G.answerText(ch, ch.answer), "c");
  assert.strictEqual(G.answerText(ch, { index: 9 }), null);
  assert.strictEqual(G.answerText(cmp, cmp.answer), "10 > 9");
  assert.strictEqual(G.answerText(m, m.answer), "x — 1, y — 2");
  assert.strictEqual(G.answerText(m, { pairs: [[1, 1], [0, 0]] }), "x — 1, y — 2"); // in the order of the left side
  assert.strictEqual(G.answerText(m, { pairs: [[0, 9]] }), null);
  assert.strictEqual(G.answerText(num, null), null);
  const of = (type, data, answer) => G.answerText({ type, data }, answer);
  assert.strictEqual(of("quick_math", {}, { value: 42 }), "42");
  assert.strictEqual(of("open_schema", {}, { value: 1.5 }), "1,5");
  assert.strictEqual(of("open_schema", {}, {}), null); // the field was left empty
  assert.strictEqual(of("word_gap", { options: ["a", "b"] }, { index: 1 }), "b");
  assert.strictEqual(of("syllable_build", { syllables: ["ma", "ma"] }, { word: "mama", attempts: 2, errors: 0 }), "mama");
  const rows = { rows: [[1, 2], [3, 4.5]] };
  assert.strictEqual(of("line_find", rows, { picked_row: 2, picked_col: 2, ms: 9 }), "4,5");
  assert.strictEqual(of("line_find", rows, { value: 3 }), "3");
  assert.strictEqual(of("line_find", rows, { picked_row: 9, picked_col: 1 }), null);
  // not said in one line, or no answer at all
  assert.strictEqual(of("letter_hunt", {}, { found: 3, missed: 1, false_taps: 0, ms: 9 }), null);
  assert.strictEqual(of("letter_flash", {}, { trials: [], accuracy: 0.5 }), null);
  assert.strictEqual(of("eye_track", {}, { hits: 3, misses: 1, false_taps: 0, rt_ms: [] }), null);
  assert.strictEqual(of("trace", {}, { laps_done: 3 }), null);
  assert.strictEqual(of("read_aloud", {}, { seconds: 30 }), null);
  for (const type of ["passage", "printable"]) assert.strictEqual(of(type, {}, null), null);
});

test("endWords: one set left, two left, none left", () => {
  const W = (subject, left) => plain(G.endWords(subject, left));
  assert.deepStrictEqual(W("matematika", ["lietuviu"]), { title: "Matematika atlikta", buttons: ["Pradėti lietuvių kalbą"] });
  assert.deepStrictEqual(W("lietuviu", ["matematika", "gamta"]), { title: "Lietuvių kalba atlikta", buttons: ["Pradėti matematiką", "Pradėti: Gamtos mokslai"] });
  for (const s of ["matematika", "lietuviu", "naujas"]) assert.deepStrictEqual(W(s, []), { title: "Šiandien atlikta", buttons: ["Baigti"] });
  assert.deepStrictEqual(W("anglu", ["anglu"]).buttons, ["Pradėti anglų kalbą"]);
  // a subject the list does not know shows its code, also one with an object's own name
  assert.deepStrictEqual(W("toString", ["constructor"]), { title: "toString atlikta", buttons: ["Pradėti: constructor"] });
});

// ---- the signed-in device (SPEC.md §6) ----------------------------------------

const TOKEN = "ab".repeat(24);

test("deviceToken: only a token's shape, null without one or without storage", () => {
  const st = (v) => ({ getItem: (k) => (k === "plan:token" ? v : null) });
  assert.equal(G.deviceToken(st(TOKEN)), TOKEN);
  for (const v of [null, "", "locked", "null", TOKEN + "0", TOKEN.toUpperCase()]) assert.equal(G.deviceToken(st(v)), null);
  assert.equal(G.deviceToken({ getItem() { throw new Error("blocked"); } }), null);
});

test("serverAnswer: a refusal with HTTP 200 is an error; auth is told apart", () => {
  assert.deepEqual(G.serverAnswer({ data: { sets: [] }, error: null }), { data: { sets: [] }, error: null });
  assert.deepEqual(G.serverAnswer({ data: { error: "auth" }, error: null }).error, { code: "auth", auth: true });
  assert.deepEqual(G.serverAnswer({ data: { error: "limit" }, error: null }).error, { code: "limit", auth: false });
  assert.deepEqual(G.serverAnswer({ data: null, error: { message: "x" } }).error, { message: "x" });
  for (const res of [null, undefined, { data: null }, { data: [] }, { data: true }]) {
    assert.ok(G.serverAnswer(res).error);
    assert.ok(!G.serverAnswer(res).error.auth);
  }
});

test("ownAnswers: one answer per item of the set, in the order given", () => {
  const items = [{ id: "a" }, { id: "b" }, { type: "x" }];
  const answers = [{ item_id: "b", n: 1 }, { item_id: "gone" }, { item_id: "a" }, { item_id: "b", n: 2 }, {}, null];
  assert.deepEqual(G.ownAnswers(answers, items), [{ item_id: "b", n: 1 }, { item_id: "a" }]);
  assert.deepEqual(G.ownAnswers(null, items), []);
});

test("a result refused by the server stays on the device; once taken it goes", async () => {
  const make = () => {
    const m = new Map([["u:s1", JSON.stringify({ task_set_id: "s1", answers: [] })]]);
    return { m, get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, removeItem: (k) => m.delete(k) };
  };
  const st = make();
  assert.deepEqual(await G.flushPending(st, "u:", async () => G.serverAnswer({ data: { error: "auth" } })), []);
  assert.equal(st.m.size, 1);
  assert.deepEqual(await G.flushPending(st, "u:", async () => G.serverAnswer({ data: { ok: true } })), ["s1"]);
  assert.equal(st.m.size, 0);
});

test("signInQuery: whose page it is, the day and the subject; no other part", () => {
  assert.equal(G.signInQuery("h", ""), "?who=h&back=trainer");
  assert.equal(G.signInQuery("l", "?subject=gamta&date=2099-01-05&x=1"), "?who=l&back=trainer&date=2099-01-05&subject=gamta");
});

// ---- sentence_read (SPEC.md §13.8) --------------------------------------------

const SAMPLE = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "l-reading-sample.json"), "utf8")).items;
const sampleItem = (id) => SAMPLE.find((i) => i.id === id);
const [YES_NO, OPTIONS, OPTIONS_2, YES_NO_2, TALE] = ["s1", "s2", "s4", "s5", "story"].map(sampleItem);
const view = (it, st) => plain(G.sentenceView(it, st));
// the item with `change` made on its copy
const changed = (it, change) => {
  const copy = JSON.parse(JSON.stringify(it));
  change(copy);
  return copy;
};

test("sentenceOk: every kind of the sample passes, each wrong shape fails", () => {
  for (const it of SAMPLE.filter((i) => i.type === "sentence_read")) assert.ok(G.sentenceOk(it), it.id);
  assert.ok(G.sentenceOk(changed(YES_NO, (i) => { delete i.data.check.question; delete i.data.level; delete i.data.check.why; })));
  const wrong = {
    "no data": (i) => { delete i.data; },
    "no sentences": (i) => { i.data.sentences = []; },
    "13 sentences": (i) => { i.data.sentences = Array(13).fill({ lines: ["Lyja."] }); },
    "a sentence without lines": (i) => { i.data.sentences = [{ lines: [] }]; },
    "five lines": (i) => { i.data.sentences = [{ lines: ["a", "b", "c", "d", "e"] }]; },
    "an empty line": (i) => { i.data.sentences[0].lines[1] = "  "; },
    "a line that is no text": (i) => { i.data.sentences[0].lines[1] = 5; },
    "a text for a sentence": (i) => { i.data.sentences = ["Lyja."]; },
    "no answer": (i) => { delete i.answer; },
    "an answer outside": (i) => { i.answer.index = 3; },
    "an answer that is no index": (i) => { i.answer = { index: "1" }; },
    "an unknown kind": (i) => { i.data.check.kind = "pictures"; },
    "two options": (i) => { i.data.check.options.pop(); },
    "four options": (i) => { i.data.check.options.push("Kriaušė"); },
    "an empty option": (i) => { i.data.check.options[0] = ""; },
    "no question": (i) => { delete i.data.check.question; },
    "another type": (i) => { i.type = "choice"; },
  };
  for (const [name, change] of Object.entries(wrong)) assert.equal(G.sentenceOk(changed(OPTIONS, change)), false, name);
  assert.equal(G.sentenceOk(changed(YES_NO, (i) => { i.answer.index = 2; })), false);
  assert.equal(G.sentenceOk(null), false);
});

test("sentence_read: yes_no has one try, options two", () => {
  assert.equal(G.maxAttempts(YES_NO), 1);
  assert.equal(G.maxAttempts(OPTIONS), 2);
  assert.ok(G.checkAnswer(OPTIONS, { index: 1 }));
  assert.ok(!G.checkAnswer(OPTIONS, { index: 0 }));
});

test("sentence_read, level 1: the sentence, the question and the answers at once", () => {
  assert.deepEqual(view(YES_NO, G.sentenceStart(YES_NO, 0)), {
    lines: ["Ežys ėjo", "per mišką."], note: false, question: "Ar ežys ėjo per lauką?", answers: ["Taip", "Ne"],
    wrong: [], again: false, given: null, next: false, back: false, look: false, over: false,
  });
  const plainOne = changed(YES_NO, (i) => { delete i.data.check.question; });
  assert.equal(view(plainOne, G.sentenceStart(plainOne, 0)).question, "Ar tai tiesa?");
});

test("sentence_read, level 2: the sentence, then the question without it, and the way back", () => {
  let st = G.sentenceStart(OPTIONS_2, 0);
  const first = view(OPTIONS_2, st);
  assert.deepEqual([first.lines, first.note, first.question, first.answers, first.next, first.look], [["Lapė norėjo", "obuolio."], true, null, null, true, false]);
  st = G.sentenceNext(OPTIONS_2, st, 1000);
  const second = view(OPTIONS_2, st);
  assert.deepEqual([second.lines, second.note, second.question, second.answers.length, second.next, second.look], [null, false, "Ko norėjo lapė?", 3, false, true]);
  st = G.sentenceLook(OPTIONS_2, st, 2000);
  assert.deepEqual(view(OPTIONS_2, st), first);
  assert.deepEqual(view(OPTIONS_2, G.sentenceNext(OPTIONS_2, st, 3000)), second);
});

test("sentence_read, options: the first wrong pick leaves two answers, the second ends the item", () => {
  for (const it of [OPTIONS, OPTIONS_2]) {
    let st = G.sentenceStart(it, 0);
    if (it === OPTIONS_2) st = G.sentenceNext(it, st, 1000);
    st = G.sentencePick(it, st, 0, 5000);
    const lines = it.data.sentences[0].lines;
    const again = view(it, st);
    assert.deepEqual([again.lines, again.answers.length, again.wrong, again.again, again.look, again.next, again.over], [lines, 3, [0], true, false, false, false]);
    assert.equal(G.sentencePick(it, st, 0, 6000), st, "the same one cannot be picked again");
    st = G.sentencePick(it, st, 2, 7000);
    const over = view(it, st);
    assert.deepEqual([over.lines, over.answers, over.again, over.given, over.next, over.over], [lines, null, false, { index: 2 }, true, true]);
    assert.equal(G.sentencePick(it, st, 1, 8000), st, "nothing is picked after the end");
    // what the shared look's panel reads: the right answer in words, `why` as its line
    assert.equal(G.answerText(it, over.given), it.data.check.options[2]);
    assert.equal(G.answerText(G.lookItem(it), G.lookItem(it).answer), it.data.check.options[1]);
    assert.equal(G.lookItem(it).hint, it.data.check.why);
  }
});

test("sentence_read, yes_no: the first wrong pick ends the item, with the sentence on the screen", () => {
  const st = G.sentencePick(YES_NO_2, G.sentenceNext(YES_NO_2, G.sentenceStart(YES_NO_2, 0), 1000), 0, 4000);
  const over = view(YES_NO_2, st);
  assert.deepEqual([over.lines, over.over, over.given, over.look], [["Ežys davė jai", "pusę."], true, { index: 0 }, false]);
});

test("sentence_read: what is saved after a right first, a right second and no right pick", () => {
  const saved = (it, ...picks) => plain(G.sentenceEntry(it, picks.reduce((st, p, i) => G.sentencePick(it, st, p, 3000 * (i + 1)), G.sentenceStart(it, 0))));
  const rest = { word_count: 4, backs: 0, looks: 0 };
  assert.deepEqual(saved(OPTIONS, 1), { answer: { index: 1 }, correct: true, attempt: 1, extra: { attempts: 1, first_answer: { index: 1 }, ...rest, sentence_ms: [3000] } });
  assert.deepEqual(saved(OPTIONS, 0, 1), { answer: { index: 1 }, correct: true, attempt: 2, extra: { attempts: 2, first_answer: { index: 0 }, ...rest, sentence_ms: [6000] } });
  assert.deepEqual(saved(OPTIONS, 0, 2), { answer: { index: 2 }, correct: false, attempt: 2, extra: { attempts: 2, first_answer: { index: 0 }, ...rest, sentence_ms: [6000] } });
  assert.deepEqual([saved(YES_NO, 0).correct, saved(YES_NO, 0).extra.attempts], [false, 1]);
  assert.deepEqual([G.starsFor(true, 1), G.starsFor(true, 2), G.starsFor(false, 2), G.starsFor(null, 0)], [2, 1, 0, 0]);
});

test("sentence_read without a check: paged, not scored, no task", () => {
  let st = G.sentenceStart(TALE, 0);
  assert.deepEqual([view(TALE, st).back, view(TALE, st).next, view(TALE, st).note], [false, true, false]);
  st = G.sentenceNext(TALE, st, 1000);
  assert.deepEqual([view(TALE, st).lines, view(TALE, st).back], [["Po medžiu", "gulėjo obuolys."], true]);
  for (let i = 2; i <= 8; i++) st = G.sentenceNext(TALE, st, 1000 * i);
  assert.ok(view(TALE, st).over);
  const entry = plain(G.sentenceEntry(TALE, st));
  assert.deepEqual(entry, { answer: null, correct: null, attempt: 0, extra: { word_count: 28, sentence_ms: Array(8).fill(1000), backs: 0, looks: 0 } });
  assert.equal([entry, { correct: true }].filter((a) => a.correct !== null).length, 1); // as app.js counts total_autochecked
  assert.equal(G.lookItem(TALE).answer, undefined);
});

test("sentence_read: time comes back to the same sentence; backs, looks and fast are counted", () => {
  let st = G.sentenceStart(TALE, 0);
  st = G.sentenceNext(TALE, st, 1000);
  st = G.sentenceBack(TALE, st, 1500);
  assert.equal(st.at, 0);
  assert.equal(G.sentenceBack(TALE, st, 1600), st, "nothing before the first");
  st = G.sentenceNext(TALE, st, 3500);
  st = G.sentenceNext(TALE, st, 4500);
  assert.deepEqual([plain(st.ms).slice(0, 3), st.backs], [[3000, 1500, 0], 1]);

  st = G.sentenceNext(OPTIONS_2, G.sentenceStart(OPTIONS_2, 0), 2000);
  st = G.sentenceNext(OPTIONS_2, G.sentenceLook(OPTIONS_2, st, 5000), 5700); // 3 s at the question do not count
  st = G.sentencePick(OPTIONS_2, st, 0, 6000);
  st = G.sentencePick(OPTIONS_2, st, 1, 7000); // the sentence was back for 1 s
  const { extra } = plain(G.sentenceEntry(OPTIONS_2, st));
  assert.deepEqual([extra.sentence_ms, extra.looks, "fast" in extra], [[3700], 1, false]);

  const pickedAt = (ms) => plain(G.sentenceEntry(OPTIONS, G.sentencePick(OPTIONS, G.sentenceStart(OPTIONS, 0), 1, ms))).extra;
  assert.equal(pickedAt(999).fast, true);
  assert.ok(!("fast" in pickedAt(1000)));
  // on level 2 the clock of `fast` starts with the answers, not with the sentence
  st = G.sentencePick(OPTIONS_2, G.sentenceNext(OPTIONS_2, G.sentenceStart(OPTIONS_2, 0), 9000), 1, 9500);
  assert.equal(G.sentenceEntry(OPTIONS_2, st).extra.fast, true);
});

test("sentence_read: earlier sentences of a checked item are paged through first", () => {
  const two = changed(OPTIONS, (i) => { i.data.sentences.unshift({ lines: ["Buvo ruduo."] }); });
  let st = G.sentenceStart(two, 0);
  assert.deepEqual([view(two, st).question, view(two, st).next], [null, true]);
  st = G.sentenceNext(two, st, 1000);
  assert.deepEqual([view(two, st).question, view(two, st).next, view(two, st).back], ["Kas gulėjo po medžiu?", false, true]);
  assert.equal(view(two, G.sentencePick(two, st, 0, 2000)).back, false);
});

test("sentence_read: a reload in the middle starts the item from its first sentence", () => {
  const items = [YES_NO, TALE];
  const at = plain(G.resumePoint(items, [{ item_id: YES_NO.id, answer: { index: 1 }, correct: true }], 1));
  assert.deepEqual(at, { index: 1, stage: "item" });
  assert.deepEqual([G.sentenceStart(TALE, 0).at, plain(G.sentenceStart(TALE, 0).ms)], [0, Array(8).fill(0)]);
  // one that ended wrong and was saved is not shown again
  assert.deepEqual(plain(G.resumePoint(items, [{ item_id: YES_NO.id, answer: { index: 0 }, correct: false }], 0)), { index: 1, stage: "item" });
});

test("sentencePanel: the title, then a sentence a line, its lines joined by a space", () => {
  assert.deepEqual(plain(G.sentencePanel(TALE)), {
    title: "Ežys ir obuolys",
    text: "Ežys ėjo per mišką.\nPo medžiu gulėjo obuolys.\nEžys labai apsidžiaugė.\nJis nešė obuolį namo.\nKelyje sutiko lapę.\nLapė norėjo obuolio.\nEžys davė jai pusę.\nAbu buvo sotūs.",
  });
  assert.equal(G.sentencePanel(YES_NO).title, "");
});

test("textOpened: each opening of the text is counted, before the question is saved and after", () => {
  const count = { text_opens: 0 };
  G.textOpened(count, [], "q1");
  G.textOpened(count, [{ item_id: "story" }], "q1");
  assert.equal(count.text_opens, 2);
  const answers = [{ item_id: "story" }, { item_id: "q1", text_opens: 2 }];
  G.textOpened(count, answers, "q1");
  assert.deepEqual([answers[1].text_opens, answers[0].text_opens], [3, undefined]);
});

test("quietPart: a sentence and a question about one; null on every other task", () => {
  const items = [...SAMPLE, { id: "p", type: "passage", data: { text: "x" } }, { id: "z", type: "choice", passage_ref: "p" }, changed(YES_NO, (i) => { delete i.data.part; })];
  assert.deepEqual(items.map((_, i) => G.quietPart(items, i)), [...Array(5).fill("Perskaityk ir parodyk"), ...Array(3).fill("Istorija"), null, null, ""]);
  assert.equal(G.quietPart(items, items.length), null);
});

test("answerText: sentence_read gives the option's words, „Taip“ and „Ne“", () => {
  assert.equal(G.answerText(OPTIONS, { index: 0 }), "Grybas");
  assert.equal(G.answerText(OPTIONS, { index: 3 }), null);
  assert.deepEqual([G.answerText(YES_NO, { index: 0 }), G.answerText(YES_NO, { index: 1 })], ["Taip", "Ne"]);
  assert.equal(G.answerText(TALE, { index: 0 }), null);
});
