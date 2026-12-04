// Run: node --test tests/*.test.js
// planas/plan-core.js attaches PlanCore to `window`; give it a stub and load it as-is.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sandbox = { window: {}, URL };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "planas", "plan-core.js"), "utf8"), sandbox);
const C = sandbox.window.PlanCore;
const plain = (o) => JSON.parse(JSON.stringify(o)); // vm objects have a foreign prototype

const step = (id, confirm, state, extra) =>
  Object.assign({ id, step_key: id, kind: "other", label: id, confirm, points: 1, state }, extra || {});

const DAY = [
  { id: "a", subject: "matematika", kind: "lesson", source: "classroom", steps: [
    step("a1", "child", "open"),
    step("a2", "child", "ticked"),
    step("a3", "parent", "open"),
    step("a4", "auto", "open", { kind: "eduka" }),
  ] },
  { id: "b", subject: "anglu", kind: "test", source: "classroom", steps: [
    step("b1", "child", "approved"),
    step("b2", "parent", "approved"),
    step("b3", "auto", "auto_done", { kind: "hand_in" }),
  ] },
];

// ---- dates ----

test("parseDate: real calendar dates only", () => {
  assert.strictEqual(C.parseDate("2026-12-04"), "2026-12-04");
  assert.strictEqual(C.parseDate("2028-02-29"), "2028-02-29");
  for (const bad of ["2027-02-29", "2026-13-01", "2026-00-10", "2026-12-32", "2026-1-4", "04.12.2026", "", null, undefined, "2026-12-04T10:00"]) {
    assert.strictEqual(C.parseDate(bad), null, String(bad));
  }
});

test("shiftDate: steps over month, year and leap-day edges", () => {
  assert.strictEqual(C.shiftDate("2026-12-04", 1), "2026-12-05");
  assert.strictEqual(C.shiftDate("2026-12-04", -1), "2026-12-03");
  assert.strictEqual(C.shiftDate("2026-12-31", 1), "2027-01-01");
  assert.strictEqual(C.shiftDate("2027-01-01", -1), "2026-12-31");
  assert.strictEqual(C.shiftDate("2027-02-28", 1), "2027-03-01");
  assert.strictEqual(C.shiftDate("2028-02-28", 1), "2028-02-29");
  assert.strictEqual(C.shiftDate("2026-12-04", 0), "2026-12-04");
  // clock changes inside the range cannot shift a plain calendar date
  assert.strictEqual(C.shiftDate("2027-03-27", 2), "2027-03-29");
  assert.strictEqual(C.shiftDate("2026-10-24", 2), "2026-10-26");
});

test("isoFromDate: the device's own calendar date", () => {
  assert.strictEqual(C.isoFromDate(new Date(2026, 11, 4, 0, 5)), "2026-12-04");
  assert.strictEqual(C.isoFromDate(new Date(2027, 0, 9, 23, 55)), "2027-01-09");
});

test("dateLabel and shortDate: Lithuanian", () => {
  assert.strictEqual(C.dateLabel("2026-12-04"), "penktadienis, gruodžio 4 d.");
  assert.strictEqual(C.dateLabel("2026-12-06"), "sekmadienis, gruodžio 6 d.");
  assert.strictEqual(C.dateLabel("2027-01-11"), "pirmadienis, sausio 11 d.");
  assert.strictEqual(C.shortDate("2027-03-01"), "kovo 1 d.");
});

// ---- the address ----

test("readParams: who, date and mock, with safe defaults", () => {
  const today = "2026-12-04";
  assert.deepStrictEqual(plain(C.readParams("", today)), { who: "h", day: today, mock: null });
  assert.deepStrictEqual(plain(C.readParams("?who=l&date=2026-12-07", today)), { who: "l", day: "2026-12-07", mock: null });
  assert.deepStrictEqual(plain(C.readParams("?who=x&date=2026-02-30&mock=yes", today)), { who: "h", day: today, mock: null });
  assert.deepStrictEqual(plain(C.readParams("?mock=1&who=h", today)), { who: "h", day: today, mock: "1" });
  assert.strictEqual(C.readParams("?mock=stale", today).mock, "stale");
  assert.strictEqual(C.readParams("?who=%E0%A4%A", today).who, "h"); // a broken escape is skipped
});

test("pageUrl: today needs no date; mock is carried along", () => {
  const today = "2026-12-04";
  assert.strictEqual(C.pageUrl({ who: "h", day: today, mock: null }, today), "?who=h");
  assert.strictEqual(C.pageUrl({ who: "l", day: "2026-12-05", mock: null }, today), "?who=l&date=2026-12-05");
  assert.strictEqual(C.pageUrl({ who: "h", day: "2026-12-03", mock: "1" }, today), "?who=h&date=2026-12-03&mock=1");
  // round trip
  const p = C.readParams(C.pageUrl({ who: "l", day: "2026-12-09", mock: "1" }, today), today);
  assert.deepStrictEqual(plain(p), { who: "l", day: "2026-12-09", mock: "1" });
});

// ---- progress ----

test("progress: approved and auto_done count, a ticked step waits", () => {
  assert.deepStrictEqual(plain(C.progress(DAY)), { done: 3, total: 7, waiting: 1, pct: 43 });
});

test("progress: an empty day, a day with no steps, missing fields", () => {
  assert.deepStrictEqual(plain(C.progress([])), { done: 0, total: 0, waiting: 0, pct: 0 });
  assert.deepStrictEqual(plain(C.progress(null)), { done: 0, total: 0, waiting: 0, pct: 0 });
  assert.deepStrictEqual(plain(C.progress([{ id: "x" }, { id: "y", steps: [] }])), { done: 0, total: 0, waiting: 0, pct: 0 });
});

test("progress: all done is 100", () => {
  const all = [{ steps: [step("s1", "child", "approved"), step("s2", "auto", "auto_done")] }];
  assert.deepStrictEqual(plain(C.progress(all)), { done: 2, total: 2, waiting: 0, pct: 100 });
});

// ---- links ----

test("safeLinks: https only", () => {
  const out = C.safeLinks([
    { label: "Vaizdo pamoka", url: "https://example.org/v/1", kind: "video" },
    { label: "http", url: "http://example.org/a", kind: "pdf" },
    { label: "js", url: "javascript:alert(1)", kind: "other" },
    { label: "data", url: "data:text/html,<b>x</b>", kind: "other" },
    { label: "relative", url: "/planas/", kind: "other" },
    { label: "no scheme", url: "example.org", kind: "other" },
    { label: "space", url: "https://example.org/a b", kind: "other" },
    { label: "quote", url: "https://example.org/\"onclick", kind: "other" },
    { label: "upper", url: "HTTPS://example.org/UP", kind: "doc" },
  ]);
  assert.deepStrictEqual(plain(out), [
    { url: "https://example.org/v/1", label: "Vaizdo pamoka", kind: "video" },
    { url: "HTTPS://example.org/UP", label: "upper", kind: "doc" },
  ]);
});

test("safeLinks: duplicates, missing labels, unknown kinds, junk", () => {
  const out = C.safeLinks([
    { url: "https://example.org/a", kind: "audio" },
    { url: "https://example.org/a", label: "again" },
    { url: " https://example.org/b ", label: "  " },
    null, 7, { label: "no url" }, { url: 12 },
  ]);
  assert.deepStrictEqual(plain(out), [
    { url: "https://example.org/a", label: "example.org", kind: "other" },
    { url: "https://example.org/b", label: "example.org", kind: "other" },
  ]);
  assert.deepStrictEqual(plain(C.safeLinks(null)), []);
  assert.deepStrictEqual(plain(C.safeLinks("https://example.org")), []);
});

test("replaceStep: swaps one step, leaves the input alone", () => {
  const before = plain(DAY);
  const next = C.replaceStep(DAY, step("a1", "child", "ticked"));
  assert.deepStrictEqual(plain(DAY), before);
  assert.strictEqual(next[0].steps[0].state, "ticked");
  assert.strictEqual(next[0].steps[1].state, "ticked");
  assert.strictEqual(next[1], DAY[1]); // untouched lessons are the same objects
  assert.deepStrictEqual(plain(C.progress(next)), { done: 3, total: 7, waiting: 2, pct: 43 });
  // an id that is not in the day changes nothing
  assert.deepStrictEqual(plain(C.replaceStep(DAY, step("zz", "child", "ticked"))), before);
});

// ---- headings and hand-ins ----

test("lessonHeading: subject name, lesson number, kind tag", () => {
  assert.deepStrictEqual(plain(C.lessonHeading({ subject: "matematika", kind: "lesson", lesson_no: "52" })),
    { subject: "Matematika", number: "52 pamoka", tag: "" });
  assert.deepStrictEqual(plain(C.lessonHeading({ subject: "anglu", kind: "test", lesson_no: null })),
    { subject: "Anglų kalba", number: "", tag: "Kontrolinis" });
  assert.deepStrictEqual(plain(C.lessonHeading({ subject: "šachmatai", kind: "extra", lesson_no: "3 skyrius" })),
    { subject: "Šachmatai", number: "3 skyrius", tag: "Papildomai" });
  assert.strictEqual(C.lessonHeading({ kind: "homework" }).tag, "Namų darbai");
});

// ---- answers from the server ----

test("loginOutcome: token, locked, anything else is a wrong code", () => {
  assert.strictEqual(C.loginOutcome("0123456789abcdef0123456789abcdef0123456789abcdef"), "token");
  assert.strictEqual(C.loginOutcome("locked"), "locked");
  for (const v of [null, undefined, "", "LOCKED", "0123", "0123456789ABCDEF0123456789abcdef0123456789abcdef",
    "0123456789abcdef0123456789abcdef0123456789abcdef0", { error: "x" }, 5]) {
    assert.strictEqual(C.loginOutcome(v), "bad", String(v));
  }
});

test("setupOutcome: the five answers of plan_setup, anything else is a failed call", () => {
  for (const v of ["ok", "bad", "weak", "locked", "closed"]) {
    assert.strictEqual(C.setupOutcome(v), v);
  }
  for (const v of [null, undefined, "", "OK", "error", { error: "auth" }, true, 1]) {
    assert.strictEqual(C.setupOutcome(v), "error", String(v));
  }
});

test("setupCheck: every field filled and each new code typed the same twice", () => {
  const good = { setup: "one-time", family: "seimos-kodas", family2: "seimos-kodas", parent: "tevu-kodas", parent2: "tevu-kodas" };
  assert.strictEqual(C.setupCheck(good), "ok");
  // spaces around a code do not count, as on the server
  assert.strictEqual(C.setupCheck({ ...good, family2: "  seimos-kodas ", parent: "tevu-kodas " }), "ok");
  for (const k of Object.keys(good)) {
    assert.strictEqual(C.setupCheck({ ...good, [k]: "" }), "empty", k);
    assert.strictEqual(C.setupCheck({ ...good, [k]: "   " }), "empty", k);
    assert.strictEqual(C.setupCheck({ ...good, [k]: null }), "empty", k);
  }
  assert.strictEqual(C.setupCheck(null), "empty");
  assert.strictEqual(C.setupCheck({ ...good, family2: "seimos-kodaz" }), "family");
  assert.strictEqual(C.setupCheck({ ...good, family2: "Seimos-kodas" }), "family");
  assert.strictEqual(C.setupCheck({ ...good, parent2: "tevu-koda" }), "parent");
  // both repeats wrong: the family code is named first
  assert.strictEqual(C.setupCheck({ ...good, family2: "x", parent2: "y" }), "family");
  // short or equal codes are the server's answer ("weak"), not this check's
  assert.strictEqual(C.setupCheck({ setup: "s", family: "abc", family2: "abc", parent: "abc", parent2: "abc" }), "ok");
});

test("isStale: older than 36 hours", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  assert.strictEqual(C.isStale("2026-12-03T00:00:01Z", now), false); // just under 36 h
  assert.strictEqual(C.isStale("2026-12-02T23:59:59Z", now), true);  // just over
  assert.strictEqual(C.isStale("2026-12-04T11:00:00+00:00", now), false);
  assert.strictEqual(C.isStale(null, now), false);
  assert.strictEqual(C.isStale("not a date", now), false);
});

test("refreshedLabel: day and time on the device's clock", () => {
  assert.strictEqual(C.refreshedLabel(new Date(2026, 11, 2, 18, 40)), "gruodžio 2 d. 18:40");
  assert.strictEqual(C.refreshedLabel(new Date(2027, 0, 9, 7, 5)), "sausio 9 d. 07:05");
});

// ---- the fixtures ----

test("mockDay: fixture rules the server would also hold", () => {
  for (const [who, variant] of [["h", "1"], ["l", "1"], ["h", "later"], ["l", "later"], ["h", "free"], ["l", "free"]]) {
    const d = C.mockDay(who, "2026-12-04", variant, 0);
    const ids = new Set();
    for (const l of d.lessons) {
      assert.strictEqual(C.safeLinks(l.links).length, l.links.length, "every fixture link is https");
      for (const s of l.steps) {
        assert.ok(!ids.has(s.id), "step ids are unique");
        ids.add(s.id);
        assert.ok(["auto", "child", "parent"].includes(s.confirm));
        assert.ok(["open", "ticked", "approved", "auto_done"].includes(s.state));
        assert.ok(s.points >= 0 && s.points <= 50);
      }
    }
    assert.ok(ids.size > 0);
  }
});

test("mockDay: stale and empty variants, and a Sunday", () => {
  const now = Date.parse("2026-12-04T08:00:00Z");
  assert.strictEqual(C.isStale(C.mockDay("h", "2026-12-04", "stale", now).updated_at, now), true);
  const empty = C.mockDay("h", "2026-12-04", "empty", now);
  assert.deepStrictEqual(plain(empty.lessons), []);
  assert.strictEqual(empty.updated_at, null);
  assert.deepStrictEqual(plain(C.mockDay("l", "2026-12-06", "1", now).lessons), []);
});

test("cleanSetupCode: invisible extras around and inside the code go, the rest stays", () => {
  assert.strictEqual(C.cleanSetupCode("abc-123"), "abc-123");
  assert.strictEqual(C.cleanSetupCode("  abc-123\t\n"), "abc-123");
  assert.strictEqual(C.cleanSetupCode("\u00A0abc-123\u00A0"), "abc-123");
  assert.strictEqual(C.cleanSetupCode("\uFEFF\u200Babc\u200C-12\u200D3"), "abc-123");
  assert.strictEqual(C.cleanSetupCode("Ab C-x_9"), "Ab C-x_9");
  assert.strictEqual(C.cleanSetupCode(null), "");
  assert.strictEqual(C.cleanSetupCode("\u200B \u00A0"), "");
});

// ---- the redesigned page (brief PLAN-3-page) ----

const L = (id, subject, kind, lane, minutes, steps, extra) =>
  Object.assign({ id, subject, kind, lane, minutes, title: id, steps: steps || [] }, extra || {});

test("readParams: the later and free mocks", () => {
  assert.strictEqual(C.readParams("?mock=later", "2026-12-04").mock, "later");
  assert.strictEqual(C.readParams("?mock=free", "2026-12-04").mock, "free");
  assert.strictEqual(C.readParams("?mock=other", "2026-12-04").mock, null);
});

test("plural: Lithuanian number forms", () => {
  const f = ["darbas", "darbai", "darbų"];
  const want = { 0: "darbų", 1: "darbas", 2: "darbai", 9: "darbai", 10: "darbų", 11: "darbų", 12: "darbų",
    19: "darbų", 20: "darbų", 21: "darbas", 22: "darbai", 101: "darbas", 111: "darbų" };
  for (const [n, w] of Object.entries(want)) assert.strictEqual(C.plural(+n, f), w, n);
  assert.strictEqual(C.waitingLine(1), "1 darbas iš anksčiau palauks, kol baigsi šiandienos.");
  assert.strictEqual(C.waitingLine(3), "3 darbai iš anksčiau palauks, kol baigsi šiandienos.");
  assert.strictEqual(C.waitingLine(12), "12 darbų iš anksčiau palauks, kol baigsi šiandienos.");
});

test("subjectLabel and subjectIcon: the builder's codes, a trainer card, an unknown code", () => {
  assert.strictEqual(C.subjectLabel("klase"), "Klasės valandėlė");
  assert.strictEqual(C.subjectLabel("kita"), "Kita");
  for (const code of ["matematika", "lietuviu", "anglu", "gamta", "pasaulis", "visuomene", "daile", "muzika",
    "technologijos", "fizinis", "informatika", "tikyba", "etika", "klase", "kita"]) {
    assert.notStrictEqual(C.subjectIcon(code, "lesson"), C.subjectIcon("nežinoma", "lesson"), code);
  }
  assert.strictEqual(C.subjectIcon("matematika", "trainer"), C.subjectIcon("lietuviu", "trainer"));
  assert.notStrictEqual(C.subjectIcon("matematika", "trainer"), C.subjectIcon("matematika", "lesson"));
});

test("laneOf: a lesson without a lane is the day's own work", () => {
  assert.strictEqual(C.laneOf({}), "today");
  assert.strictEqual(C.laneOf({ lane: null }), "today");
  assert.strictEqual(C.laneOf({ lane: "weird" }), "today");
  assert.strictEqual(C.laneOf({ lane: "later" }), "later");
  assert.strictEqual(C.laneOf({ lane: "parent" }), "parent");
});

test("roundMinutes and minutesText: sum, up to 5, unknown left out", () => {
  assert.strictEqual(C.roundMinutes([{ minutes: 12 }]), 15);
  assert.strictEqual(C.roundMinutes([{ minutes: 10 }, { minutes: 10 }]), 20);
  assert.strictEqual(C.roundMinutes([{ minutes: 7 }, { minutes: null }]), 10);
  assert.strictEqual(C.roundMinutes([{ minutes: 0 }]), 0);
  assert.strictEqual(C.roundMinutes([{ minutes: null }, {}]), null);
  assert.strictEqual(C.roundMinutes([]), null);
  assert.strictEqual(C.minutesText(15), "apie 15 min");
  assert.strictEqual(C.minutesText(null), "");
});

test("stops: neighbours of one subject are one stop; a trainer card is its own; server order kept", () => {
  const lessons = [
    L("a", "matematika", "lesson", "today", 20, [step("a1", "child", "approved", { points: 2 })]),
    L("b", "matematika", "lesson", "today", 8, [step("b1", "child", "open", { points: 3 })]),
    L("t", "matematika", "trainer", "today", 15, [step("t1", "auto", "open", { points: 5 })]),
    L("c", "matematika", "lesson", undefined, null, []),          // no lane: today
    L("x", "anglu", "homework", "later", 10, [step("x1", "child", "open")]),
    L("d", "anglu", "lesson", "today", null, [step("d1", "parent", "ticked")]),
    L("p", "anglu", "homework", "parent", 5, [step("p1", "auto", "open")]),
    L("e", "anglu", "lesson", "today", 5, [step("e1", "auto", "auto_done")]),
    L("f", "matematika", "lesson", "today", 5, []),
  ];
  const s = plain(C.stops(lessons));
  assert.deepStrictEqual(s.map((x) => x.lessons.map((l) => l.id)), [["a", "b"], ["t"], ["c"], ["d", "e"], ["f"]]);
  assert.deepStrictEqual(s.map((x) => x.key), ["a", "t", "c", "d", "f"]);
  assert.deepStrictEqual(s.map((x) => x.label), ["Matematika", "Treniruotė · Matematika", "Matematika", "Anglų kalba", "Matematika"]);
  assert.deepStrictEqual(s.map((x) => x.minutes), [30, 15, null, 5, 5]);
  assert.deepStrictEqual(s.map((x) => x.points), [5, 5, 0, 2, 0]);
  // a stop is passed when none of its steps is open: ticked counts
  assert.deepStrictEqual(s.map((x) => x.passed), [false, false, true, true, true]);
  assert.strictEqual(s[1].trainer, true);
  assert.deepStrictEqual(plain(C.stops(null)), []);
});

test("lessonName: a trainer stop says its subject; other stops the subject alone", () => {
  assert.strictEqual(C.lessonName({ subject: "matematika", kind: "trainer" }), "Treniruotė · Matematika");
  assert.strictEqual(C.lessonName({ subject: "lietuviu", kind: "trainer" }), "Treniruotė · Lietuvių kalba");
  assert.strictEqual(C.lessonName({ subject: "", kind: "trainer" }), "Treniruotė");
  assert.strictEqual(C.lessonName({ subject: "anglu", kind: "lesson" }), "Anglų kalba");
  assert.strictEqual(C.lessonName({ subject: "daile", kind: "homework" }), "Dailė");
  // two trainer stops of one day can be told apart
  const s = C.stops([
    L("t1", "matematika", "trainer", "today", 5, [step("t1a", "auto", "open")]),
    L("t2", "lietuviu", "trainer", "today", 10, [step("t2a", "auto", "open")]),
  ]);
  assert.deepStrictEqual(plain(s.map((x) => x.label)), ["Treniruotė · Matematika", "Treniruotė · Lietuvių kalba"]);
});

test("stopWhat: a closed stop's line: number and title, + n for more lessons, the title alone without a number", () => {
  const one = C.stops([L("a", "matematika", "lesson", "today", 20, [], { lesson_no: "12", title: "Nykštuko kepurė" })]);
  assert.deepStrictEqual([one[0].label, one[0].what, one[0].more], ["Matematika", "12 pamoka · Nykštuko kepurė", ""]);
  const several = C.stops([
    L("a", "matematika", "lesson", "today", 20, [], { lesson_no: 52, title: "Dalyba kampu" }),
    L("b", "matematika", "lesson", "today", 10, [], { lesson_no: "53", title: "Patikrinimas" }),
    L("c", "matematika", "homework", "today", 10, [], { title: "Uždaviniai" }),
  ]);
  assert.strictEqual(several.length, 1);
  assert.deepStrictEqual([several[0].what, several[0].more], ["52 pamoka · Dalyba kampu", "+ 2"]);
  const noNumber = C.stops([
    L("u", "anglu", "lesson", "today", 15, [], { lesson_no: "", title: "Unit 7: My day" }),
    L("t", "matematika", "trainer", "today", 15, [], { lesson_no: null, title: "Laikas ir lygtys" }),
  ]);
  assert.deepStrictEqual(plain(noNumber.map((x) => [x.label, x.what, x.more])), [
    ["Anglų kalba", "Unit 7: My day", ""],
    ["Treniruotė · Matematika", "Laikas ir lygtys", ""],
  ]);
  // a title that only repeats the stop's name is not said twice
  const same = C.stops([L("k", "klase", "lesson", "today", 5, [], { title: "Klasės valandėlė" })]);
  assert.deepStrictEqual([same[0].label, same[0].what], ["Klasės valandėlė", ""]);
  // a number written as text is kept as written; no title, no number: nothing
  assert.deepStrictEqual(plain(C.stopWhat({ lessons: [{ lesson_no: "5–6", title: " Kartojimas " }] })),
    { what: "5–6 · Kartojimas", more: "" });
  assert.deepStrictEqual(plain(C.stopWhat({ lessons: [{ lesson_no: "", title: null }] })), { what: "", more: "" });
  assert.deepStrictEqual(plain(C.stopWhat({ lessons: [] })), { what: "", more: "" });
});

test("pickStop and nextStop: one open stop; the child's choice wins; next goes round", () => {
  const list = [{ key: "a", passed: true }, { key: "b", passed: false }, { key: "c", passed: true }, { key: "d", passed: false }];
  assert.strictEqual(C.pickStop(list, null), 1);
  assert.strictEqual(C.pickStop(list, "c"), 2);        // the child may open a passed stop
  assert.strictEqual(C.pickStop(list, "gone"), 1);
  assert.strictEqual(C.nextStop(list, 1), 3);
  assert.strictEqual(C.nextStop(list, 3), 1);          // round to the first not passed
  const done = list.map((x) => ({ key: x.key, passed: true }));
  assert.strictEqual(C.pickStop(done, null), -1);
  assert.strictEqual(C.nextStop(done, 0), -1);
  assert.strictEqual(C.pickStop([], null), -1);
});

test("laterOpen: later lessons with an open step, in server order", () => {
  const lessons = [
    L("t", "matematika", "lesson", "today", 5, [step("t1", "child", "open")]),
    L("x1", "anglu", "test", "later", 5, [step("x11", "parent", "open")]),
    L("x2", "daile", "homework", "later", 5, [step("x21", "child", "ticked")]),   // nothing open
    L("x3", "gamta", "homework", "later", 5, [step("x31", "auto", "open")]),
    L("p", "muzika", "homework", "parent", 5, [step("p1", "auto", "open")]),
    L("x4", "anglu", "homework", "later", 5, [step("x41", "child", "approved"), step("x42", "child", "open")]),
    L("x5", "anglu", "homework", "later", 5, []),
  ];
  assert.deepStrictEqual(C.laterOpen(lessons).map((l) => l.id), ["x1", "x3", "x4"]);
});

test("dayMode: empty, free, path, passed; parent lessons are never the child's", () => {
  const today = L("t", "matematika", "lesson", "today", 5, [step("t1", "child", "open")]);
  const later = L("x", "anglu", "test", "later", 5, [step("x1", "child", "open")]);
  const parent = L("p", "muzika", "homework", "parent", 5, [step("p1", "auto", "open")]);
  assert.strictEqual(C.dayMode([], null), "empty");
  assert.strictEqual(C.dayMode([parent], null), "empty");
  assert.strictEqual(C.dayMode([later, parent], { passed: false }), "free");
  assert.strictEqual(C.dayMode([today, later], { passed: false }), "path");
  assert.strictEqual(C.dayMode([today, later], { passed: true }), "passed");
  assert.strictEqual(C.dayMode([{ id: "old", steps: [] }], null), "path"); // a lesson without a lane
});

test("stepView: the table of the brief", () => {
  const lesson = { hand_in: null };
  const v = (confirm, state) => {
    const x = plain(C.stepView(step("s", confirm, state, { points: 2 }), lesson, "2026-12-04"));
    return [x.mark, x.sub, x.star, x.tappable, x.pressed];
  };
  assert.deepStrictEqual(v("child", "open"), ["empty", "", false, true, false]);
  assert.deepStrictEqual(v("child", "ticked"), ["tick", "", false, true, true]);
  assert.deepStrictEqual(v("child", "approved"), ["done", "", true, false, true]);
  assert.deepStrictEqual(v("parent", "open"), ["lock", "Parodyk tėvams", false, true, false]);
  assert.deepStrictEqual(v("parent", "ticked"), ["clock", "Laukia tėvų", false, true, true]);
  assert.deepStrictEqual(v("parent", "approved"), ["done", "", true, false, true]);
  assert.deepStrictEqual(v("auto", "open"), ["auto", "Pasižymės savaime", false, true, false]);
  assert.deepStrictEqual(v("auto", "ticked"), ["clock", "Laukia patikrinimo", false, true, true]);
  assert.deepStrictEqual(v("auto", "auto_done"), ["done", "", true, false, true]);
  assert.strictEqual(C.stepView(step("s", "child", "open", { points: 7 }), lesson, "2026-12-04").points, "+7");
  assert.strictEqual(C.stepView(step("s", "child", "open", { points: undefined }), lesson, "2026-12-04").points, "+0");
});

test("stepView: a hand-in step says where and by when", () => {
  const lesson = { hand_in: { where: "Classroom → Dailė", due: "2026-12-08", state: "open" } };
  assert.strictEqual(C.stepView(step("s", "auto", "open", { kind: "hand_in" }), lesson, "2026-12-04").handIn,
    "Classroom → Dailė · iki gruodžio 8 d.");
  assert.strictEqual(C.stepView(step("s", "auto", "open", { kind: "notebook" }), lesson, "2026-12-04").handIn, "");
});

test("handInLine: today or later shows the date; an overdue date is not shown to the child", () => {
  const at = (due, where) => ({ hand_in: { where: where == null ? "Classroom" : where, due, state: "open" } });
  assert.strictEqual(C.handInLine(at("2026-12-08"), "2026-12-04"), "Classroom · iki gruodžio 8 d.");
  assert.strictEqual(C.handInLine(at("2026-12-04"), "2026-12-04"), "Classroom · iki šiandien");
  assert.strictEqual(C.handInLine(at("2026-12-01"), "2026-12-04"), "Classroom");
  assert.strictEqual(C.handInLine(at(null), "2026-12-04"), "Classroom");
  assert.strictEqual(C.handInLine(at("2026-12-08", ""), "2026-12-04"), "iki gruodžio 8 d.");
  assert.strictEqual(C.handInLine({ hand_in: null }, "2026-12-04"), "");
  assert.strictEqual(C.handInLine({}, "2026-12-04"), "");
});

test("tapState: open <-> ticked on every step; a confirmed step does not move", () => {
  for (const c of ["child", "parent", "auto"]) {
    assert.strictEqual(C.tapState(step("s", c, "open")), "ticked");
    assert.strictEqual(C.tapState(step("s", c, "ticked")), "open");
  }
  assert.strictEqual(C.tapState(step("s", "child", "approved")), null);
  assert.strictEqual(C.tapState(step("s", "auto", "auto_done")), null);
});

test("linkButton: a picture by kind; a Classroom post says so", () => {
  assert.strictEqual(C.linkButton({ kind: "post", label: "Įrašas" }).text, "Atidaryti Classroom");
  assert.strictEqual(C.linkButton({ kind: "video", label: "Vaizdo pamoka" }).text, "Vaizdo pamoka");
  const icons = ["video", "pdf", "post", "other"].map((k) => C.linkButton({ kind: k, label: "x" }).icon);
  assert.strictEqual(new Set(icons).size, 4);
  assert.strictEqual(C.linkButton({ kind: "doc", label: "x" }).icon, C.linkButton({ kind: "pdf", label: "x" }).icon);
});

test("starsOf: the server's stars, or what the lessons say", () => {
  const server = { today: 5, week: 40, waiting_week: 2, day_bonus: 10, passed: false };
  assert.strictEqual(C.starsOf({ stars: server, lessons: [] }), server);
  const lessons = [
    L("a", "matematika", "lesson", "today", 5, [step("a1", "child", "ticked", { points: 2 }), step("a2", "auto", "auto_done", { points: 5 })]),
    L("x", "anglu", "test", "later", 5, [step("x1", "child", "open", { points: 9 })]),
  ];
  assert.deepStrictEqual(plain(C.starsOf({ lessons })), { today: 17, week: null, waiting_week: 2, day_bonus: 10, passed: true });
  assert.strictEqual(C.starsOf({ lessons: [lessons[1]] }).passed, false); // no today step: not passed
  assert.strictEqual(C.starsOf(null).today, 0);
});

test("starsAfter: one step changed, on screen at once", () => {
  const s0 = { today: 10, week: 30, waiting_week: 4, day_bonus: 10, passed: false };
  const open = step("s", "child", "open", { points: 3 });
  const ticked = step("s", "child", "ticked", { points: 3 });
  const done = step("s", "child", "approved", { points: 3 });
  assert.deepStrictEqual(plain(C.starsAfter(s0, open, ticked, false)), { today: 13, week: 33, waiting_week: 7, day_bonus: 10, passed: false });
  assert.deepStrictEqual(plain(C.starsAfter(s0, ticked, open, false)), { today: 7, week: 27, waiting_week: 1, day_bonus: 10, passed: false });
  assert.deepStrictEqual(plain(C.starsAfter(s0, ticked, done, false)), { today: 10, week: 30, waiting_week: 1, day_bonus: 10, passed: false });
  // the day turns passed with this tap: the bonus comes with it, and goes back with it
  const p = C.starsAfter(s0, open, ticked, true);
  assert.deepStrictEqual(plain(p), { today: 23, week: 43, waiting_week: 7, day_bonus: 10, passed: true });
  assert.deepStrictEqual(plain(C.starsAfter(p, ticked, open, false)), s0);
  assert.strictEqual(C.starsAfter({ today: 1, week: null, day_bonus: 10 }, open, ticked, false).week, null);
  assert.deepStrictEqual(plain(s0), { today: 10, week: 30, waiting_week: 4, day_bonus: 10, passed: false }); // input untouched
});

test("starsPill and rewardLine", () => {
  assert.strictEqual(C.starsPill({ today: 12, week: 34 }), "⭐ 34 šią savaitę");
  assert.strictEqual(C.starsPill({ today: 12, week: null }), "⭐ 12 šiandien");
  assert.strictEqual(C.starsPill(null), "");
  assert.strictEqual(C.rewardLine({ today: 37, day_bonus: 10 }), "+10 už visą dieną · šiandien iš viso 37");
});

test("approvable: ticked child and parent steps (selected) and open parent steps (not)", () => {
  const lessons = [
    L("a", "matematika", "lesson", "today", 5, [
      step("a1", "child", "open"), step("a2", "child", "ticked", { points: 2 }), step("a3", "parent", "open", { points: 5 }),
      step("a4", "parent", "ticked", { points: 5 }), step("a5", "auto", "ticked"), step("a6", "child", "approved")]),
    L("x", "anglu", "test", "later", 5, [step("x1", "parent", "open", { points: 10 })]),
  ];
  assert.deepStrictEqual(plain(C.approvable(lessons)), [
    { id: "a2", label: "a2", subject: "Matematika", lesson: "a", points: 2, ticked: true },
    { id: "a3", label: "a3", subject: "Matematika", lesson: "a", points: 5, ticked: false },
    { id: "a4", label: "a4", subject: "Matematika", lesson: "a", points: 5, ticked: true },
    { id: "x1", label: "x1", subject: "Anglų kalba", lesson: "x", points: 10, ticked: false },
  ]);
  assert.deepStrictEqual(plain(C.approvable([])), []);
});

test("approvalGroups: what the child ticked, today's parent steps, the earlier ones folded", () => {
  const lessons = [
    L("a", "matematika", "lesson", "today", 5, [
      step("a1", "child", "open"), step("a2", "child", "ticked"), step("a3", "parent", "open"),
      step("a4", "auto", "open"), step("a5", "auto", "ticked"), step("a6", "parent", "approved")]),
    L("x", "anglu", "test", "later", 5, [
      step("x1", "parent", "open"), step("x2", "parent", "ticked"), step("x3", "child", "ticked"),
      step("x4", "auto", "open"), step("x5", "child", "open")]),
    L("p", "muzika", "homework", "parent", null, [step("p1", "parent", "open"), step("p2", "auto", "ticked")]),
    L("n", "gamta", "lesson", undefined, 5, [step("n1", "parent", "open")]),   // no lane: today
    L("y", "daile", "homework", "later", 5, [step("y1", "parent", "open")]),
  ];
  const g = plain(C.approvalGroups(lessons));
  const ids = (rows) => rows.map((r) => r.id);
  // a ticked step of a later lesson is in the first group
  assert.deepStrictEqual(ids(g.ticked), ["a2", "x2", "x3"]);
  assert.ok(g.ticked.every((r) => r.ticked));
  assert.deepStrictEqual(ids(g.today), ["a3", "n1"]);
  // an open parent step of a later (or parents-only) lesson is only in the folded group
  assert.deepStrictEqual(ids(g.earlier), ["x1", "p1", "y1"]);
  assert.ok(g.today.concat(g.earlier).every((r) => !r.ticked));
  // an auto step is in none; together the groups are exactly the approvable rows
  const all = ids(g.ticked).concat(ids(g.today), ids(g.earlier));
  for (const auto of ["a4", "a5", "x4", "p2"]) assert.ok(!all.includes(auto), auto);
  assert.deepStrictEqual(all.slice().sort(), ids(plain(C.approvable(lessons))).sort());
  assert.strictEqual(new Set(all).size, all.length);
  // the rows are the same rows as before
  assert.deepStrictEqual(g.today[0], { id: "a3", label: "a3", subject: "Matematika", lesson: "a", points: 1, ticked: false });
  assert.deepStrictEqual(plain(C.approvalGroups([])), { ticked: [], today: [], earlier: [] });
  assert.deepStrictEqual(plain(C.approvalGroups(null)), { ticked: [], today: [], earlier: [] });
});

test("earlierTitle", () => {
  assert.strictEqual(C.earlierTitle(17), "Iš ankstesnių dienų (17)");
});

test("approvedOn: steps a parent approved on that date, on the device's clock", () => {
  const at = (y, m, d, h) => new Date(y, m - 1, d, h, 0).toISOString();
  const lessons = [L("a", "matematika", "lesson", "today", 5, [
    step("a1", "child", "approved", { approved_at: at(2026, 12, 4, 9), points: 2 }),
    step("a2", "parent", "approved", { approved_at: at(2026, 12, 3, 23) }),
    step("a3", "child", "approved", { approved_at: null }),
    step("a4", "child", "ticked", { approved_at: at(2026, 12, 4, 9) }),
  ])];
  assert.deepStrictEqual(plain(C.approvedOn(lessons, "2026-12-04")),
    [{ id: "a1", label: "a1", subject: "Matematika", lesson: "a", points: 2 }]);
});

test("uploadRows: late, due, none; the parent lane apart", () => {
  const rows = plain(C.uploadRows([
    { id: 1, subject: "anglu", title: "Senas", where: "Classroom", due: "2026-12-01", lane: "later" },
    { id: 2, subject: "daile", title: "Piešinys", where: "Classroom → Dailė", due: "2026-12-04", lane: "today" },
    { id: 3, subject: "gamta", title: "Darbas", where: "Classroom", due: "2026-12-09", lane: "today" },
    { id: 4, subject: "muzika", title: "Labai senas", where: "Classroom", due: "2026-09-10", lane: "parent" },
    { id: 5, subject: "visuomene", title: "Be datos", where: null, due: null, lane: "later" },
  ], "2026-12-04"));
  assert.deepStrictEqual(rows.main.map((r) => r.when), ["vėluoja nuo gruodžio 1 d.", "iki šiandien", "iki gruodžio 9 d.", "be termino"]);
  assert.deepStrictEqual(rows.main.map((r) => r.late), [true, false, false, false]);
  assert.strictEqual(rows.main[3].where, "");
  assert.deepStrictEqual(rows.old.map((r) => [r.subject, r.when]), [["Muzika", "vėluoja nuo rugsėjo 10 d."]]);
});

test("uploadRows: a parent-lane hand-in due later is not old work", () => {
  // the builder gives the parent lane to work whose do day is past the built days
  const rows = plain(C.uploadRows([
    { id: 1, subject: "matematika", title: "Testas", where: "Classroom", due: "2026-12-14", lane: "parent" },
    { id: 2, subject: "muzika", title: "Labai senas", where: "Classroom", due: "2026-09-10", lane: "parent" },
    { id: 3, subject: "daile", title: "Be datos", where: "Classroom", due: null, lane: "parent" },
  ], "2026-12-04"));
  assert.deepStrictEqual(rows.main.map((r) => [r.id, r.when]), [[1, "iki gruodžio 14 d."]]);
  assert.deepStrictEqual(rows.old.map((r) => r.id), [2, 3]);
});

test("uploadsOf: the server's list, or the day's open hand-ins by due date", () => {
  const server = [{ id: 1 }];
  assert.strictEqual(C.uploadsOf({ uploads: server }), server);
  const lessons = [
    L("a", "anglu", "test", "later", 5, [], { hand_in: { where: "W", due: null, state: "open" } }),
    L("b", "daile", "homework", "today", 5, [], { hand_in: { where: "W", due: "2026-12-08", state: "open" } }),
    L("c", "gamta", "homework", "today", 5, [], { hand_in: { where: "W", due: "2026-12-05", state: "done" } }),
    L("d", "muzika", "homework", "parent", 5, [], { hand_in: { where: "W", due: "2026-11-02", state: "open" } }),
    L("e", "gamta", "lesson", "today", 5, []),
  ];
  assert.deepStrictEqual(plain(C.uploadsOf({ lessons, day: "2026-12-04" }).map((u) => [u.id, u.lane, u.due])),
    [["d", "parent", "2026-11-02"], ["b", "today", "2026-12-08"], ["a", "later", null]]);
});

test("mockDay: the six screens have what they need", () => {
  const now = Date.parse("2026-12-04T08:00:00Z");
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, "2026-12-04", "1", now);
    const st = C.stops(d.lessons);
    assert.strictEqual(C.dayMode(d.lessons, d.stars), "path", who);
    assert.ok(st.length >= 4, who + ": a short path");
    assert.ok(st.some((s) => s.trainer), who + ": a trainer stop");
    // two trainer stops of different subjects, told apart by name
    const tr = st.filter((s) => s.trainer);
    assert.ok(tr.length >= 2 && new Set(tr.map((s) => s.label)).size === tr.length, who + ": two trainer names");
    // all three groups of the parents' list, once something is ticked
    const g = C.approvalGroups(d.lessons);
    assert.ok(g.today.length > 0 && g.earlier.length > 0, who + ": today's and earlier parent steps");
    assert.ok(d.lessons.some((l) => l.lane === "later" && l.steps.some((s) => s.confirm === "parent" && s.state === "open")));
    assert.ok(st.every((s) => !s.passed), who + ": the day at its start");
    assert.ok(C.laterOpen(d.lessons).length > 3, who + ": more postponed work than three");
    assert.ok(d.lessons.some((l) => l.lane === "parent"), who + ": a parents-only lesson");
    assert.ok(C.uploadRows(d.uploads, "2026-12-04").old.length === 1);
    assert.strictEqual(d.stars.week - d.stars.today, 24);
    for (const l of d.lessons) assert.ok(C.handInLine(l, "2026-12-04") !== undefined);
    const later = C.mockDay(who, "2026-12-04", "later", now);
    assert.strictEqual(C.dayMode(later.lessons, later.stars), "passed", who);
    assert.ok(C.approvable(later.lessons).some((r) => r.ticked));
    assert.ok(C.approvedOn(later.lessons, C.isoFromDate(new Date(now))).length > 0);
    const free = C.mockDay(who, "2026-12-04", "free", now);
    assert.strictEqual(C.dayMode(free.lessons, free.stars), "free", who);
  }
  // l at 768 × 1024: the first stop is one lesson with two links and three steps
  const first = C.stops(C.mockDay("l", "2026-12-04", "1", now).lessons)[0];
  assert.strictEqual(first.lessons.length, 1);
  assert.strictEqual(C.safeLinks(first.lessons[0].links).length, 2);
  assert.strictEqual(first.lessons[0].steps.length, 3);
  // h's first stop is two lessons of one subject
  assert.strictEqual(C.stops(C.mockDay("h", "2026-12-04", "1", now).lessons)[0].lessons.length, 2);
});

// ---- the child's screen: taps and reads (plan.js keeps no other logic) ----

const PATH = () => [
  { id: "s1", subject: "matematika", kind: "lesson", lane: "today", steps: [step("x1", "child", "open", { points: 2 })] },
  { id: "s2", subject: "anglu", kind: "lesson", lane: "today", steps: [step("y1", "child", "open"), step("y2", "parent", "open")] },
  { id: "s3", subject: "gamta", kind: "lesson", lane: "today", steps: [step("z1", "auto", "open")] },
  { id: "L", subject: "daile", kind: "homework", lane: "later", steps: [step("w1", "child", "open", { points: 5 })] },
];
const uiOf = (lessons, extra) => Object.assign({
  data: { lessons, stars: C.starsOf({ lessons }) },
  chosen: null, view: null, handOpened: null, holdUntil: 0, failedStep: null, seq: 0,
}, extra || {});
const stateOf = (ui, id) => {
  let st = null;
  ui.data.lessons.forEach((l) => l.steps.forEach((s) => { if (s.id === id) st = s.state; }));
  return st;
};

test("tapStart and tapHeld: a tap that finishes a stop opens the next and holds taps for a moment", () => {
  const ui = uiOf(PATH());
  const t = C.tapStart(ui, "x1", 1000);
  assert.strictEqual(t.stopPassed, true);
  assert.strictEqual(t.ui.chosen, "s2");
  assert.strictEqual(stateOf(t.ui, "x1"), "ticked");
  assert.strictEqual(stateOf(ui, "x1"), "open", "the input is left alone");
  assert.strictEqual(t.ui.holdUntil, 1000 + C.TAP_HOLD_MS);
  assert.strictEqual(C.TAP_HOLD_MS, 600);
  // the second tap of a double tap lands on the next stop's step: ignored
  assert.strictEqual(C.tapHeld(t.ui, 1250), true);
  assert.strictEqual(C.tapHeld(t.ui, 1599), true);
  assert.strictEqual(C.tapHeld(t.ui, 1600), false);
  // a tap that finishes nothing sets no hold
  const t2 = C.tapStart(t.ui, "y1", 2000);
  assert.strictEqual(t2.stopPassed, false);
  assert.strictEqual(C.tapHeld(t2.ui, 2001), false);
  assert.strictEqual(t2.ui.chosen, "s2");
  assert.strictEqual(t2.ui.seq, 2);
  // a confirmed step cannot be tapped
  const done = PATH(); done[2].steps[0].state = "auto_done";
  assert.strictEqual(C.tapStart(uiOf(done), "z1", 0), null);
  assert.strictEqual(C.tapStart(uiOf(PATH()), "nope", 0), null);
});

test("tapStart: a postponed lesson with nothing open closes back to the list and holds taps", () => {
  const ui = uiOf(PATH(), { view: { lesson: "L" } });
  const t = C.tapStart(ui, "w1", 5000);
  assert.strictEqual(t.lessonClosed, true);
  assert.strictEqual(t.ui.view, null);
  assert.strictEqual(C.tapHeld(t.ui, 5400), true);
  assert.strictEqual(C.tapHeld(t.ui, 5600), false);
});

test("tapFailed: everything the tap did goes back, the calm line by that step", () => {
  const ui = uiOf(PATH(), { chosen: "s1" });
  const t = C.tapStart(ui, "x1", 1000);
  assert.strictEqual(t.ui.chosen, "s2");
  const f = C.tapFailed(t.ui, "x1", t.undo);
  assert.strictEqual(stateOf(f, "x1"), "open");
  assert.strictEqual(f.chosen, "s1", "the stop that was open is open again");
  assert.strictEqual(f.view, null);
  assert.strictEqual(f.failedStep, "x1");
  assert.deepStrictEqual(plain(f.data.stars), plain(ui.data.stars), "the points go back");
  assert.strictEqual(f.seq, 2);
  // the stop as it was chosen: null (first not passed) comes back as null
  const t0 = C.tapStart(uiOf(PATH()), "x1", 0);
  assert.strictEqual(C.tapFailed(t0.ui, "x1", t0.undo).chosen, null);
  // a postponed lesson that closed opens again
  const tl = C.tapStart(uiOf(PATH(), { view: { lesson: "L" } }), "w1", 0);
  assert.deepStrictEqual(plain(C.tapFailed(tl.ui, "w1", tl.undo).view), { lesson: "L" });
  // a ticked step taken back that fails is ticked again
  const ticked = PATH(); ticked[1].steps[0].state = "ticked";
  const tu = C.tapStart(uiOf(ticked, { chosen: "s2" }), "y1", 0);
  assert.strictEqual(stateOf(tu.ui, "y1"), "open");
  assert.strictEqual(stateOf(C.tapFailed(tu.ui, "y1", tu.undo), "y1"), "ticked");
  // the next tap clears the line
  assert.strictEqual(C.tapStart(f, "y1", 0).ui.failedStep, null);
});

test("tapSaved: the server's step and day_passed; the reward appears once", () => {
  const lessons = PATH().slice(0, 1);
  const t = C.tapStart(uiOf(lessons), "x1", 0);
  assert.strictEqual(t.ui.data.stars.passed, false, "only the server says the day is passed");
  const server = Object.assign({}, plain(t.after), { day_passed: true });
  const r = C.tapSaved(t.ui, server, t.after);
  assert.strictEqual(r.dayJustPassed, true);
  assert.strictEqual(r.ui.data.stars.passed, true);
  assert.strictEqual(r.ui.data.stars.today, 2 + 10);
  assert.strictEqual(r.ui.seq, 2);
  assert.strictEqual("day_passed" in r.ui.data.lessons[0].steps[0], false, "day_passed is not kept on the step");
  assert.strictEqual(C.tapSaved(r.ui, server, t.after).dayJustPassed, false);
});

test("readArrived: an answer a tap overtook is dropped and the day read again", () => {
  const ui = uiOf(PATH());
  const old = plain(ui.data); // what the server had when the read was sent
  const sent = ui.seq;
  const t = C.tapStart(ui, "x1", 0);
  // answered while the tap is on its way: dropped, the tap's answer reads again
  assert.deepStrictEqual(plain(C.readArrived(t.ui, old, sent, 1)), { use: false, again: false });
  // answered after the tap's answer: dropped, read again
  const saved = C.tapSaved(t.ui, Object.assign(plain(t.after), { day_passed: false }), t.after).ui;
  assert.deepStrictEqual(plain(C.readArrived(saved, old, sent, 0)), { use: false, again: true });
  // a read sent while the tap was on its way, answered after it: dropped too
  assert.deepStrictEqual(plain(C.readArrived(saved, old, t.ui.seq, 0)), { use: false, again: true });
  // a read sent after the tap's answer is used; the failed line goes
  const fresh = plain(saved.data);
  const r = C.readArrived(Object.assign({}, saved, { failedStep: "y1" }), fresh, saved.seq, 0);
  assert.strictEqual(r.use, true);
  assert.strictEqual(r.ui.data, fresh);
  assert.strictEqual(r.ui.failedStep, null);
  assert.strictEqual(stateOf(r.ui, "x1"), "ticked");
});

test("readArrived: the open stop finished elsewhere opens the next, unless the child opened it", () => {
  const finished = PATH(); finished[1].steps.forEach((s) => { s.state = "approved"; });
  const res = { lessons: finished, stars: C.starsOf({ lessons: finished }) };
  // s2 was opened by itself (after a tap): a parent approved it, s3 opens
  let r = C.readArrived(uiOf(PATH(), { chosen: "s2" }), res, 0, 0);
  assert.strictEqual(r.advanced, true);
  assert.strictEqual(r.ui.chosen, "s3");
  // opened by hand on this visit: it stays open
  r = C.readArrived(uiOf(PATH(), { chosen: "s2", handOpened: "s2" }), res, 0, 0);
  assert.strictEqual(r.advanced, false);
  assert.strictEqual(r.ui.chosen, "s2");
  // a stop that is not finished stays
  r = C.readArrived(uiOf(PATH(), { chosen: "s1" }), res, 0, 0);
  assert.strictEqual(r.advanced, false);
  assert.strictEqual(r.ui.chosen, "s1");
  // nothing chosen: the first stop not passed is open anyway
  r = C.readArrived(uiOf(PATH()), res, 0, 0);
  assert.strictEqual(r.ui.chosen, null);
  // the next goes round to an earlier stop not passed
  const tail = PATH(); tail[2].steps[0].state = "auto_done";
  r = C.readArrived(uiOf(PATH(), { chosen: "s3" }), { lessons: tail, stars: C.starsOf({ lessons: tail }) }, 0, 0);
  assert.strictEqual(r.ui.chosen, "s1");
});
