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
  assert.deepStrictEqual(plain(C.readParams("", today)), { who: "h", day: today, mock: null, sound: true });
  assert.deepStrictEqual(plain(C.readParams("?who=l&date=2026-12-07", today)), { who: "l", day: "2026-12-07", mock: null, sound: true });
  assert.deepStrictEqual(plain(C.readParams("?who=x&date=2026-02-30&mock=yes", today)), { who: "h", day: today, mock: null, sound: true });
  assert.deepStrictEqual(plain(C.readParams("?mock=1&who=h&sound=0", today)), { who: "h", day: today, mock: "1", sound: false });
  assert.strictEqual(C.readParams("?mock=stale", today).mock, "stale");
  assert.strictEqual(C.readParams("?who=%E0%A4%A", today).who, "h"); // a broken escape is skipped
});

test("pageUrl: today needs no date; mock is carried along", () => {
  const today = "2026-12-04";
  assert.strictEqual(C.pageUrl({ who: "h", day: today, mock: null }, today), "?who=h");
  assert.strictEqual(C.pageUrl({ who: "l", day: "2026-12-05", mock: null }, today), "?who=l&date=2026-12-05");
  assert.strictEqual(C.pageUrl({ who: "h", day: "2026-12-03", mock: "1" }, today), "?who=h&date=2026-12-03&mock=1");
  // round trip
  assert.strictEqual(C.pageUrl({ who: "l", day: today, mock: null, sound: false }, today), "?who=l&sound=0");
  const p = C.readParams(C.pageUrl({ who: "l", day: "2026-12-09", mock: "1", sound: false }, today), today);
  assert.deepStrictEqual(plain(p), { who: "l", day: "2026-12-09", mock: "1", sound: false });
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

test("pathName: a lesson with a number shows it next to the subject", () => {
  assert.strictEqual(C.pathName({ subject: "matematika", kind: "lesson", lesson_no: "61" }), "Matematika · 61 pamoka");
  assert.strictEqual(C.pathName({ subject: "matematika", kind: "lesson", lesson_no: 72 }), "Matematika · 72 pamoka");
  assert.strictEqual(C.pathName({ subject: "visuomene", kind: "lesson", lesson_no: " 123 " }),
    "Visuomeninis ugdymas · 123 pamoka");
});

test("pathName: a lesson without a number is the task's name", () => {
  assert.strictEqual(C.pathName({ subject: "gamta", kind: "lesson", lesson_no: "" }), "Gamtos mokslai");
  assert.strictEqual(C.pathName({ subject: "anglu", kind: "test", lesson_no: null }), "Anglų kalba");
  assert.strictEqual(C.pathName({ subject: "lietuviu", kind: "homework" }), "Lietuvių kalba");
});

test("pathName: a number given as text stays as given", () => {
  assert.strictEqual(C.pathName({ subject: "šachmatai", kind: "extra", lesson_no: "3 skyrius" }), "Šachmatai · 3 skyrius");
  assert.strictEqual(C.pathName({ subject: "matematika", kind: "lesson", lesson_no: "58–59" }), "Matematika · 58–59");
});

test("pathName: a trainer card is „KBL treniruotė · subject“", () => {
  assert.strictEqual(C.pathName({ subject: "matematika", kind: "trainer", lesson_no: "" }), "KBL treniruotė · Matematika");
});

test("pathName: an unknown or missing subject is „Kita“; a missing lesson too", () => {
  assert.strictEqual(C.pathName({ subject: "kita", kind: "lesson", lesson_no: "4" }), "Kita · 4 pamoka");
  assert.strictEqual(C.pathName({ kind: "lesson", lesson_no: null }), "Kita");
  assert.strictEqual(C.pathName({ subject: "", kind: "lesson" }), "Kita");
  assert.strictEqual(C.pathName(null), "Kita");
  assert.strictEqual(C.pathName(undefined), "Kita");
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
  for (const who of ["h", "l"]) for (const variant of ["1", "later", "free", "returned", "back", "end", "done", "stars", "stale"]) {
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

// ---- one task a screen (brief PLAN-6-page) ----

// compare a value from the vm by its JSON shape
const eq = (a, b, m) => assert.deepStrictEqual(plain(a), b, m);

const L = (id, subject, kind, lane, steps, extra) =>
  Object.assign({ id, subject, kind, lane, minutes: 10, title: id, steps: steps || [] }, extra || {});
const DAYX = "2026-12-09"; // a Wednesday
// a timestamp whose device date is `iso` (noon, local time)
const at = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, 12, 0).toISOString(); };
const done = (id, iso, extra) => step(id, "child", "ticked", Object.assign({ ticked_at: at(iso) }, extra || {}));
const ids = (tasks) => tasks.map((t) => t.id);

test("readParams: the new mock screens", () => {
  for (const m of ["later", "free", "returned", "end", "done", "stars", "yesterday"]) assert.strictEqual(C.readParams("?mock=" + m, DAYX).mock, m);
  assert.strictEqual(C.readParams("?mock=other", DAYX).mock, null);
  assert.strictEqual(C.readParams("?sound=1", DAYX).sound, true);
});

test("plural: Lithuanian number forms", () => {
  const f = ["darbas", "darbai", "darb\u0173"];
  const want = { 0: "darb\u0173", 1: "darbas", 2: "darbai", 9: "darbai", 10: "darb\u0173", 11: "darb\u0173", 12: "darb\u0173",
    19: "darb\u0173", 20: "darb\u0173", 21: "darbas", 22: "darbai", 101: "darbas", 111: "darb\u0173" };
  for (const [n, w] of Object.entries(want)) assert.strictEqual(C.plural(+n, f), w, n);
});

test("laneOf: a lesson without a lane is the day's own work", () => {
  assert.strictEqual(C.laneOf({}), "today");
  assert.strictEqual(C.laneOf({ lane: null }), "today");
  assert.strictEqual(C.laneOf({ lane: "weird" }), "today");
  assert.strictEqual(C.laneOf({ lane: "later" }), "later");
  assert.strictEqual(C.laneOf({ lane: "parent" }), "parent");
});

test("taskKind: trainer, hand-in (card or step), Eduka, lesson", () => {
  assert.strictEqual(C.taskKind(L("t", "matematika", "trainer", "today")), "trainer");
  assert.strictEqual(C.taskKind(L("h", "daile", "homework", "today", [], { hand_in: { where: "C", due: null, state: "open" } })), "handin");
  assert.strictEqual(C.taskKind(L("h2", "anglu", "test", "later", [step("s", "auto", "open", { kind: "hand_in" })])), "handin");
  assert.strictEqual(C.taskKind(L("e", "lietuviu", "lesson", "today", [], { source: "eduka" })), "eduka");
  assert.strictEqual(C.taskKind(L("l", "gamta", "lesson", "today", [step("s", "child", "open")])), "lesson");
  assert.strictEqual(C.taskKind(null), "lesson");
});

test("dayTasks: returned first, the day's own, old done today, then the old tasks asked for", () => {
  const lessons = [
    L("t1", "matematika", "lesson", "today", [step("t1a", "child", "open")]),
    L("p1", "muzika", "homework", "parent", [step("p1a", "auto", "open")]),                  // never the child's
    L("o1", "daile", "lesson", "later", [step("o1a", "child", "open")]),                      // pool, rank 3
    L("t2", "anglu", "lesson", "today", [done("t2a", DAYX)]),
    L("r1", "anglu", "test", "later", [step("r1a", "auto", "open", { kind: "hand_in", returned: true })]),
    L("d1", "gamta", "lesson", "later", [done("d1a", DAYX)]),                                 // old, done today
    L("d2", "gamta", "lesson", "later", [done("d2a", "2026-12-08")]),                         // done yesterday
    L("o2", "matematika", "lesson", "later", [step("o2a", "child", "open")]),                 // pool, rank 2
    L("rp", "muzika", "homework", "parent", [step("rpa", "auto", "open", { returned: true })]), // parent, even returned
    L("rt", "kita", "lesson", "today", [step("rta", "child", "open", { returned: true })]),   // a returned today lesson
  ];
  // the returned r1 is later: it and d1 are old tasks already, so none is added
  let ts = C.dayTasks(lessons, DAYX, 0);
  eq(ids(ts), ["r1", "rt", "t1", "t2", "d1"]);
  eq(ts.map((t) => [t.old, t.returned]), [[true, true], [false, true], [false, false], [false, false], [true, false]]);
  // the end screen's button: extra grows; the pool's best not in the list (maths before art)
  eq(ids(C.dayTasks(lessons, DAYX, 1)), ["r1", "rt", "t1", "t2", "d1"]);
  eq(ids(C.dayTasks(lessons, DAYX, 2)), ["r1", "rt", "t1", "t2", "d1"]);
  eq(ids(C.dayTasks(lessons, DAYX, 3)), ["r1", "rt", "t1", "t2", "d1", "o2"]);
  // each press is one more place, filled in pool order while the pool lasts
  eq(ids(C.dayTasks(lessons, DAYX, 4)), ["r1", "rt", "t1", "t2", "d1", "o2", "o1"]);
  eq(ids(C.dayTasks(lessons, DAYX, 9)), ["r1", "rt", "t1", "t2", "d1", "o2", "o1"]);
  // without the returned one and the one done today: no press, no old task;
  // one press, one; two presses, two
  const fresh = lessons.filter((l) => !["r1", "d1"].includes(l.id));
  ts = C.dayTasks(fresh, DAYX, 0);
  eq(ids(ts), ["rt", "t1", "t2"]);
  assert.ok(ts.every((t) => !t.old));
  ts = C.dayTasks(fresh, DAYX, 1);
  eq(ids(ts), ["rt", "t1", "t2", "o2"]);
  assert.strictEqual(ts[3].old, true);
  eq(ids(C.dayTasks(fresh, DAYX, 2)), ["rt", "t1", "t2", "o2", "o1"]);
  // the press as the page makes it always adds the offered task
  assert.strictEqual(C.extraAfterPress(0, C.dayTasks(lessons, DAYX, 0)), 3);
  eq(ids(C.dayTasks(lessons, DAYX, C.extraAfterPress(0, C.dayTasks(lessons, DAYX, 0)))), ["r1", "rt", "t1", "t2", "d1", "o2"]);
  // a parent lesson never; an old task done on another day is in that day's list
  assert.ok(!ids(C.dayTasks(lessons, DAYX, 9)).some((x) => ["p1", "rp", "d2"].includes(x)));
  eq(ids(C.dayTasks(lessons, "2026-12-08", 0)), ["r1", "rt", "t1", "t2", "d2"]);
  eq(C.dayTasks(null, DAYX, 0), []);
});

test("dayTasks and the screens: a day object without the new keys (no returned, no lane, no passed_days)", () => {
  const old = [
    { id: "a", subject: "matematika", kind: "lesson", steps: [{ id: "a1", state: "open", points: 1 }] },
    { id: "b", subject: "anglu", kind: "lesson", steps: [{ id: "b1", state: "ticked", points: 2 }] },
  ];
  const ts = C.dayTasks(old, DAYX, 0);
  eq(ids(ts), ["a", "b"]);
  assert.ok(ts.every((t) => !t.old && !t.returned));
  assert.strictEqual(C.currentTask(ts, {}), 0);
  const st = C.starsOf({ lessons: old });
  assert.strictEqual(st.week, null);
  eq(plain(C.weekRow(st, DAYX).map((d) => d.got)), [false, false, false, false, false, false]);
  assert.strictEqual(C.oldWeekCount({ lessons: old }, DAYX), 0);
  assert.strictEqual(C.starCount(st), 2);
  assert.strictEqual(C.taskView(ts[0], DAYX, false).returned, false);
  // the server's stars of today, before the migration: no passed_days, no old_week
  const before = { today: 12, week: 40, waiting_week: 2, day_bonus: 10, passed: true };
  eq(plain(C.weekRow(before, DAYX).map((d) => d.got)), [false, false, true, false, false, false]);
  assert.strictEqual(C.oldWeekCount({ stars: before, lessons: old }, DAYX), 0);
});

test("oldPool: dated hand-ins most recent first, then undated hand-ins and Eduka, main subjects, the rest", () => {
  const H = (due) => ({ hand_in: { where: "Classroom", due, state: "open" } });
  const lessons = [
    L("art", "daile", "lesson", "later", [step("1", "child", "open")]),
    L("lt", "lietuviu", "lesson", "later", [step("2", "child", "open")]),
    L("hOld", "visuomene", "homework", "later", [step("3", "auto", "open", { kind: "hand_in" })], H("2026-11-20")),
    L("edu", "matematika", "lesson", "later", [step("4", "auto", "open")], { source: "eduka" }),
    L("hNew", "anglu", "test", "later", [step("5", "auto", "open", { kind: "hand_in" })], H("2026-12-05")),
    L("hNone", "gamta", "homework", "later", [step("6", "auto", "open")], H(null)),
    L("music", "muzika", "lesson", "later", [step("7", "child", "open")]),
    L("en", "anglu", "lesson", "later", [step("8", "child", "open")]),
    L("doneOld", "matematika", "lesson", "later", [step("9", "child", "ticked")]),           // nothing open
    L("today", "matematika", "lesson", "today", [step("10", "child", "open")]),             // not old
    L("par", "muzika", "homework", "parent", [step("11", "auto", "open")], H("2026-12-06")), // parents only
    L("hMid", "daile", "homework", "later", [step("12", "auto", "open", { kind: "hand_in" })], H("2026-11-30")),
  ];
  eq(C.oldPool(lessons).map((l) => l.id),
    ["hNew", "hMid", "hOld", "edu", "hNone", "lt", "en", "art", "music"]);
  eq(lessons.slice(0, 8).map(C.oldRank), [3, 2, 0, 1, 0, 1, 3, 2]);
  eq(C.oldPool([]), []);
});

test("currentTask, taskStates and nextOld: skipped tasks wait; the end's button", () => {
  const lessons = [
    L("a", "matematika", "lesson", "today", [done("a1", DAYX)]),
    L("b", "anglu", "lesson", "today", [step("b1", "child", "open")]),
    L("c", "gamta", "lesson", "today", [step("c1", "child", "open")]),
    L("x", "daile", "lesson", "later", [step("x1", "child", "open")]),
    L("y", "lietuviu", "lesson", "later", [step("y1", "child", "open")]),
  ];
  const ts = C.dayTasks(lessons, DAYX, 0);
  eq(ids(ts), ["a", "b", "c"]);
  assert.strictEqual(C.currentTask(ts, {}), 1);
  eq(plain(C.taskStates(ts, { b: true })), ["done", "skip", "now"]);
  assert.strictEqual(C.currentTask(ts, { b: true, c: true }), -1);
  // the end screen offers the pool's first (Lithuanian before art) ...
  assert.strictEqual(C.nextOld(lessons, ts).id, "y");
  // ... a press puts it in the list, and the next offer is the one after it
  const ts1 = C.dayTasks(lessons, DAYX, C.extraAfterPress(0, ts));
  eq(ids(ts1), ["a", "b", "c", "y"]);
  assert.strictEqual(C.nextOld(lessons, ts1).id, "x");
  assert.strictEqual(C.openPoints(lessons[1]), 1);
});

test("taskView: the main button of each kind, with and without links", () => {
  const post = { label: "\u012Era\u0161as", url: "https://example.org/post", kind: "post" };
  const vid = { label: "Vaizdo pamoka", url: "https://example.org/v", kind: "video" };
  const pdf = { label: "Lapas", url: "https://example.org/l.pdf", kind: "pdf" };
  const v = (lesson, opened, extra) => C.taskView(Object.assign({ id: lesson.id, lesson, old: false, returned: false }, extra || {}), DAYX, opened);
  const S1 = [step("s1", "child", "open", { label: "Vadov\u0117lis, p. 4." }), step("s2", "parent", "open", { label: "Pratybos", points: 3 })];

  // a lesson: the post link (or the first) opens first, then \u201EPadariau\u201C; the rest are small links
  let x = v(L("l", "matematika", "lesson", "today", S1, { links: [vid, post, pdf] }), false);
  eq(plain(x.main), { act: "open", text: "Atidaryti pamok\u0105", url: post.url });
  eq(x.links.map((k) => k.url), [vid.url, pdf.url]);
  eq(plain(x.steps), ["Vadov\u0117lis, p. 4", "Pratybos"]);
  eq(plain(x.second), { act: "done", text: "Padariau" });
  assert.strictEqual(x.points, 4);
  assert.strictEqual(v(L("l", "matematika", "lesson", "today", S1, { links: [vid, pdf] }), false).main.url, vid.url);
  eq(plain(v(L("l", "matematika", "lesson", "today", S1, { links: [vid] }), true).main), { act: "done", text: "Padariau" });
  eq(plain(v(L("l", "matematika", "lesson", "today", S1), false).main), { act: "done", text: "Padariau" });

  // a hand-in: Classroom (its own page, else the to-do list), \u201E\u012Ek\u0117liau\u201C beside it; a Lithuanian
  // hand-in of the day has no \u201ENe \u0161iandien\u201C (SKIP-1: never on a main subject)
  const H = { hand_in: { where: "Classroom", due: "2026-12-10", state: "open" }, note: "Para\u0161yk tekst\u0105." };
  x = v(L("h", "lietuviu", "homework", "today", [step("h1", "auto", "open", { kind: "hand_in" })], Object.assign({ links: [pdf, post] }, H)), false);
  eq(plain(x.main), { act: "open", text: "Atidaryti Classroom", url: post.url });
  eq(plain(x.second), { act: "done", text: "\u012Ek\u0117liau" });
  assert.strictEqual(x.skip, null);
  eq(x.links.map((k) => k.url), [pdf.url]);
  assert.strictEqual(x.note, "Para\u0161yk tekst\u0105.");
  eq(plain(x.steps), []);
  assert.strictEqual(x.due, "iki rytojaus");
  x = v(L("h", "lietuviu", "homework", "today", [], H), false);
  assert.strictEqual(x.main.url, "https://classroom.google.com/a/not-turned-in/all");
  eq(plain(v(L("h", "lietuviu", "homework", "today", [], H), true).main), { act: "done", text: "\u012Ek\u0117liau" });
  assert.strictEqual(v(L("h", "lietuviu", "homework", "today", [], H), false, { returned: true }).returned, true);
  // a returned task that is not a hand-in has no Classroom line
  assert.strictEqual(v(L("l", "matematika", "lesson", "today", S1), false, { returned: true }).returned, false);

  // a trainer task: \u201EPrad\u0117ti\u201C opens its link, before and after (UNIFY-1: no \u201EPadariau\u201C)
  const tr = L("t", "matematika", "trainer", "today", [step("t1", "auto", "open")], { links: [{ label: "x", url: "https://example.org/t", kind: "other" }] });
  eq(plain(v(tr, false).main), { act: "open", text: "Prad\u0117ti", url: "https://example.org/t" });
  eq(plain(v(tr, true).main), { act: "open", text: "Prad\u0117ti", url: "https://example.org/t" });
  eq(plain(v(tr, false).steps), []);
  assert.strictEqual(v(L("t", "matematika", "trainer", "today", []), false).main, null);
  // an Eduka task: \u201EPrad\u0117ti\u201C opens its link, then \u201EPadariau\u201C
  const ed = L("e", "lietuviu", "lesson", "today", [step("e1", "auto", "open", { label: "Eduka: \u201E\u017Dod\u017Eiai\u201C" })], { source: "eduka", links: [vid] });
  eq(plain(v(ed, false).main), { act: "open", text: "Prad\u0117ti", url: vid.url });
  eq(plain(v(ed, false).steps), ["Eduka: \u201E\u017Dod\u017Eiai\u201C"]);
  // a link that is not https is never a button
  eq(plain(v(L("l", "matematika", "lesson", "today", S1, { links: [{ url: "http://example.org/a", kind: "post" }] }), false).main),
    { act: "done", text: "Padariau" });
});

test("taskView: the top line", () => {
  const top = (lesson, old) => plain(C.taskView({ id: "x", lesson, old: !!old, returned: false }, DAYX, false).top);
  eq(top(L("a", "matematika", "lesson", "today", [], { lesson_no: "52", minutes: 20 })), ["Matematika", "52 pamoka", "apie 20 min"]);
  eq(top(L("b", "anglu", "test", "later", [], { minutes: 15 }), true), ["I\u0161 anks\u010Diau", "Angl\u0173 kalba", "Kontrolinis", "apie 15 min"]);
  eq(top(L("c", "lietuviu", "trainer", "today", [], { minutes: null })), ["KBL treniruot\u0117 \u00B7 Lietuvi\u0173 kalba"]);
  eq(top(L("d", "", "homework", "today", [], { minutes: 0 })), ["Kita", "Nam\u0173 darbai"]);
  assert.strictEqual(C.taskView({ id: "x", lesson: L("e", "gamta", "lesson", "today", [], { title: "Vanduo. " }), old: false }, DAYX, false).title, "Vanduo");
});

test("duePill: today, tomorrow, a date; nothing past or missing", () => {
  const H = (due) => ({ hand_in: { where: "C", due, state: "open" } });
  assert.strictEqual(C.duePill(H("2026-12-09"), DAYX), "iki \u0161iandien");
  assert.strictEqual(C.duePill(H("2026-12-10"), DAYX), "iki rytojaus");
  assert.strictEqual(C.duePill(H("2026-12-17"), DAYX), "iki gruod\u017Eio 17 d.");
  assert.strictEqual(C.duePill(H("2027-01-01"), "2026-12-31"), "iki rytojaus");
  assert.strictEqual(C.duePill(H("2026-12-08"), DAYX), "");
  assert.strictEqual(C.duePill(H(null), DAYX), "");
  assert.strictEqual(C.duePill({ hand_in: null }, DAYX), "");
  assert.strictEqual(C.duePill({}, DAYX), "");
});

test("noteLong: six lines or about 300 letters", () => {
  assert.strictEqual(C.noteLong("Trumpas."), false);
  assert.strictEqual(C.noteLong("a\nb\nc\nd\ne\nf"), false);
  assert.strictEqual(C.noteLong("a\nb\nc\nd\ne\nf\ng"), true);
  assert.strictEqual(C.noteLong("x".repeat(301)), true);
  assert.strictEqual(C.noteLong(null), false);
});

test("weekRow: Monday to Saturday from passed_days", () => {
  const row = plain(C.weekRow({ passed_days: ["2026-12-07", "2026-12-09", "2026-12-13"] }, DAYX));
  eq(row.map((d) => d.label), ["Pr", "A", "T", "K", "Pn", "\u0160"]);
  eq(row.map((d) => d.day), ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]);
  eq(row.map((d) => d.got), [true, false, true, false, false, false]);
  eq(row.map((d) => d.today), [false, false, true, false, false, false]);
  eq(row.map((d) => d.future), [false, false, false, true, true, true]);
  // a Sunday belongs to the week before it
  assert.strictEqual(C.weekRow({}, "2026-12-13")[0].day, "2026-12-07");
  assert.strictEqual(C.mondayOf("2027-01-01"), "2026-12-28");
});

test("oldRow and oldWeekCount: five boxes; the server's old_week, or the day's list", () => {
  eq(plain(C.oldRow(2)), [true, true, false, false, false]);
  eq(plain(C.oldRow(0)), [false, false, false, false, false]);
  eq(plain(C.oldRow(7)), [true, true, true, true, true]);
  assert.strictEqual(C.oldWeekCount({ stars: { old_week: 3 }, lessons: [] }, DAYX), 3);
  const lessons = [
    L("a", "daile", "lesson", "later", [done("a1", "2026-12-07")]),
    L("b", "daile", "lesson", "later", [done("b1", "2026-12-06")]),                          // the week before
    L("c", "daile", "lesson", "later", [done("c1", DAYX), step("c2", "child", "open")]),     // one open
    L("d", "daile", "lesson", "today", [done("d1", DAYX)]),                                  // not old
    L("e", "daile", "lesson", "later", [done("e1", "2026-12-08"), done("e2", "2026-12-13")]),
  ];
  assert.strictEqual(C.oldWeekCount({ lessons }, DAYX), 2);
});

test("stickers: subject files, etika shows tikyba's, unknown kita's; characters; rewards go round", () => {
  eq(plain(C.subjectSticker("matematika")), { file: "s-matematika.png", emoji: "\uD83D\uDD22" });
  assert.strictEqual(C.subjectSticker("etika").file, "s-tikyba.png");
  assert.strictEqual(C.subjectSticker("\u0161achmatai").file, "s-kita.png");
  for (const code of ["matematika", "lietuviu", "anglu", "gamta", "pasaulis", "visuomene", "daile", "muzika",
    "technologijos", "fizinis", "informatika", "tikyba", "klase", "kita"]) {
    assert.strictEqual(C.subjectSticker(code).file, "s-" + code + ".png");
    assert.notStrictEqual(C.subjectSticker(code).emoji, C.subjectSticker("ne\u017Einoma").emoji, code);
  }
  eq(plain(C.characterSticker("l", "end")), { file: "l-end.png", emoji: "\uD83D\uDC8D" });
  assert.strictEqual(C.characterSticker("x", "nope").file, "h-hello.png");
  assert.strictEqual(C.characterSticker("h", "stars").emoji, "\u2B50");
  eq([0, 1, 4, 5, 11].map((n) => C.rewardSticker("h", n).file),
    ["h-rew-1.png", "h-rew-2.png", "h-rew-5.png", "h-rew-1.png", "h-rew-2.png"]);
  assert.strictEqual(C.rewardSticker("l", 2).file, "l-rew-3.png");
});

test("stepsToTick and tickSaved: every open step, the server's answers, the day's ten", () => {
  const lessons = [L("a", "matematika", "lesson", "today", [
    step("a1", "child", "open", { points: 2 }), step("a2", "auto", "auto_done", { points: 5 }), step("a3", "parent", "open", { points: 3 })])];
  eq(plain(C.stepsToTick(lessons[0])), ["a1", "a3"]);
  let data = { lessons, stars: { today: 5, week: 30, waiting_week: 0, day_bonus: 10, passed: false } };
  data = C.tickSaved(data, Object.assign({}, lessons[0].steps[0], { state: "ticked", day_passed: false }));
  eq(plain(data.stars), { today: 7, week: 32, waiting_week: 2, day_bonus: 10, passed: false });
  data = C.tickSaved(data, Object.assign({}, lessons[0].steps[2], { state: "ticked", day_passed: true }));
  eq(plain(data.stars), { today: 20, week: 45, waiting_week: 5, day_bonus: 10, passed: true });
  assert.strictEqual(C.taskDone(data.lessons[0]), true);
  assert.strictEqual("day_passed" in data.lessons[0].steps[2], false);
  assert.strictEqual(lessons[0].steps[0].state, "open", "the input is left alone");
  assert.strictEqual(C.tickSaved(data, { id: "nope", state: "ticked" }), data);
});

test("readOutcome: an answer a tick overtook is dropped or read again", () => {
  assert.strictEqual(C.readOutcome(3, 3, 0), "use");
  assert.strictEqual(C.readOutcome(2, 3, 0), "again");
  assert.strictEqual(C.readOutcome(3, 3, 1), "drop");
});

test("extraKey and readExtra: one small number per learner and day", () => {
  assert.strictEqual(C.extraKey("l", DAYX), "plan:extra:l:2026-12-09");
  assert.strictEqual(C.extraKey("zz", DAYX), "plan:extra:h:2026-12-09");
  eq([null, "", "abc", "-1", "0", "2", "99", "100"].map(C.readExtra), [0, 0, 0, 0, 0, 2, 99, 0]);
});

// ---- old work put off (brief FIX-old-task-put-off) ----

const PDAY = "2026-12-07"; // the mock day of h: pool h9 h8 h10 h7 h6
const pday = () => plain(C.mockDay("h", PDAY, "1", Date.parse("2026-12-07T09:00:00Z")).lessons);
// every open step of lesson `id` ticked on `iso`
const tickAll = (lessons, id, iso) => lessons.map((l) => l.id !== id ? l : Object.assign({}, l, {
  steps: l.steps.map((s) => s.state === "open" ? Object.assign({}, s, { state: "ticked", ticked_at: at(iso) }) : s) }));
const olds = (ts) => ts.filter((t) => t.old).map((t) => t.id);
// the page: „Ne šiandien“ on an old task, then „Dar vienas senas darbas“ as plan.js does it
function page(lessons) {
  const S = { extra: 0, skipped: {}, putOff: {} };
  const tasks = () => C.dayTasks(lessons, PDAY, S.extra, S.putOff);
  return {
    S, tasks,
    putOff(id) { S.skipped[id] = true; S.putOff[id] = true; },
    press() {
      const ts = tasks();
      const nx = C.nextOld(lessons, ts);
      if (!nx) return null;
      S.extra = C.extraAfterPress(S.extra, ts);
      return String(nx.id);
    },
  };
}

test("put off: an offered old task put off, one press opens the second of the pool, in the list", () => {
  const ls = pday();
  eq(C.oldPool(ls).map((l) => l.id), ["h9", "h8", "h10", "h7", "h6"]);
  const p = page(ls);
  eq(olds(p.tasks()), []);
  assert.strictEqual(p.press(), "h9");
  eq(olds(p.tasks()), ["h9"]);
  p.putOff("h9");
  const id = p.press();
  assert.strictEqual(id, "h8");
  eq(olds(p.tasks()), ["h9", "h8"]);
  eq(plain(C.taskStates(p.tasks(), p.S.skipped)).slice(-2), ["skip", "next"]);
});

test("put off: three put-offs and presses open three different tasks, in pool order, each in the list", () => {
  const p = page(pday());
  assert.strictEqual(p.press(), "h9");
  p.putOff("h9");
  const opened = [];
  for (let i = 0; i < 3; i++) {
    const id = p.press();
    assert.ok(ids(p.tasks()).includes(id), id);
    opened.push(id);
    p.putOff(id);
  }
  eq(opened, ["h8", "h10", "h7"]);
  eq(olds(p.tasks()), ["h9", "h8", "h10", "h7"]);
  assert.strictEqual(C.nextOld(pday(), p.tasks()).id, "h6");
});

test("put off: an old task done today, then a press opens the next pool task, in the list", () => {
  const ls = tickAll(pday(), "h9", PDAY);
  const p = page(ls);
  eq(olds(p.tasks()), ["h9"]);
  const id = p.press();
  assert.strictEqual(id, "h8");
  eq(olds(p.tasks()), ["h9", "h8"]);
});

test("put off: after the page is opened again the put-off task stays put off, the button gives the next", () => {
  const p = page(pday());
  p.press(); // h9 opened
  p.putOff("h9");
  p.press(); // h8 opened
  // opened again: the stored count and the stored ids, a fresh visit
  const stored = C.readSkip(JSON.stringify(Object.keys(p.S.putOff)));
  const skipped = Object.assign({}, stored);
  const ts = C.dayTasks(pday(), PDAY, p.S.extra, stored);
  eq(olds(ts), ["h9", "h8"]);
  assert.strictEqual(ts[C.currentTask(ts, skipped)].id !== "h9", true);
  eq(plain(C.taskStates(ts, skipped)).slice(-2), ["skip", "next"]);
  // the day's own done: h8 is the current task, h9 stays put off
  let ls = pday();
  for (const t of ["h1", "h2", "h3", "h4", "h5"]) ls = tickAll(ls, t, PDAY);
  const ts2 = C.dayTasks(ls, PDAY, p.S.extra, stored);
  assert.strictEqual(ts2[C.currentTask(ts2, skipped)].id, "h8");
  assert.strictEqual(C.nextOld(ls, ts2).id, "h10");
});

test("put off: another day's list without put-off ids has no old task, a press gives the top of the pool again", () => {
  const ts = C.dayTasks(pday(), "2026-12-08", 0, C.readSkip(null));
  eq(olds(ts), []);
  eq(olds(C.dayTasks(pday(), "2026-12-08", 1)), ["h9"]);
});

test("put off: every pool task put off, nextOld gives nothing", () => {
  const ls = pday();
  const all = { h9: true, h8: true, h10: true, h7: true, h6: true };
  const ts = C.dayTasks(ls, PDAY, 0, all);
  eq(olds(ts), ["h9", "h8", "h10", "h7", "h6"]);
  assert.strictEqual(C.nextOld(ls, ts), null);
  assert.strictEqual(C.currentTask(ts, Object.assign({ h1: true, h2: true, h3: true, h4: true, h5: true }, all)), -1);
});

test("skipKey and readSkip: task ids only, anything unreadable is an empty list", () => {
  assert.strictEqual(C.skipKey("l", PDAY), "plan:skip:l:2026-12-07");
  assert.strictEqual(C.skipKey("zz", PDAY), "plan:skip:h:2026-12-07");
  eq(C.readSkip('["h9","h8"]'), { h9: true, h8: true });
  eq(C.readSkip('["a1b2c3d4-0000-4000-8000-000000000001", 7]'), { "a1b2c3d4-0000-4000-8000-000000000001": true, "7": true });
  for (const bad of [null, undefined, "", "[]", "{}", "abc", "[", '{"h9":true}', "42", '"h9"', "[null, {}, [], \"\"]"]) {
    eq(C.readSkip(bad), {}, String(bad));
  }
});

test("put off: no put-off ids, extra 0, 1 and 2, the list for a child who does every task", () => {
  // the rule: after the returned, own and done-today tasks, one open old task
  // while fewer than extra old tasks are in the list
  const before = (lessons, extra) => {
    const ts = C.dayTasks(lessons, PDAY, 0, {}).filter((t) => !t.old || C.taskDone(t.lesson) || t.returned);
    const n = ts.filter((t) => t.old).length;
    if (n < extra) {
      const next = C.oldPool(lessons).find((l) => !ts.some((t) => t.id === String(l.id)));
      if (next) return plain(ids(ts)).concat(String(next.id));
    }
    return plain(ids(ts));
  };
  let ls = pday();
  eq(ids(C.dayTasks(ls, PDAY, 0)), before(ls, 0));
  eq(ids(C.dayTasks(ls, PDAY, 0, {})), ["h1", "h2", "h3", "h4", "h5"]);
  eq(ids(C.dayTasks(ls, PDAY, 1, {})), ["h1", "h2", "h3", "h4", "h5", "h9"]);
  for (const t of ["h1", "h2", "h3", "h4", "h5", "h9"]) ls = tickAll(ls, t, PDAY);
  eq(ids(C.dayTasks(ls, PDAY, 0)), before(ls, 0));
  eq(ids(C.dayTasks(ls, PDAY, 0)), ["h1", "h2", "h3", "h4", "h5", "h9"]); // done today stays
  eq(ids(C.dayTasks(ls, PDAY, 1)), before(ls, 1));
  eq(ids(C.dayTasks(ls, PDAY, 2, {})), ["h1", "h2", "h3", "h4", "h5", "h9", "h8"]);
  ls = tickAll(ls, "h8", PDAY);
  eq(ids(C.dayTasks(ls, PDAY, 2)), before(ls, 2));
  eq(ids(C.dayTasks(ls, PDAY, 3)), before(ls, 3)); // done ones keep the server's order
  eq(ids(C.dayTasks(ls, PDAY, 3)), ["h1", "h2", "h3", "h4", "h5", "h8", "h9", "h10"]);
});

test("starsOf and starCount: the server's stars, or what the lessons say", () => {
  const server = { today: 5, week: 40, waiting_week: 2, day_bonus: 10, passed: false };
  assert.strictEqual(C.starsOf({ stars: server, lessons: [] }), server);
  assert.strictEqual(C.starCount(server), 40);
  const lessons = [
    L("a", "matematika", "lesson", "today", [step("a1", "child", "ticked", { points: 2 }), step("a2", "auto", "auto_done", { points: 5 })]),
    L("x", "anglu", "test", "later", [step("x1", "child", "open", { points: 9 })]),
  ];
  eq(plain(C.starsOf({ lessons })), { today: 17, week: null, waiting_week: 2, day_bonus: 10, old_bonus: 5, passed: true });
  assert.strictEqual(C.starCount(C.starsOf({ lessons })), 17);
  // an old task done: its points and the old-work bonus
  const withOld = lessons.concat([L("y", "daile", "lesson", "later", [step("y1", "child", "ticked", { points: 3 })])]);
  eq(plain(C.starsOf({ lessons: withOld })), { today: 25, week: null, waiting_week: 5, day_bonus: 10, old_bonus: 5, passed: true });
  assert.strictEqual(C.starsOf(null).today, 0);
  assert.strictEqual(C.starCount(null), 0);
});

test("starsAfter: one step changed, on screen at once", () => {
  const s0 = { today: 10, week: 30, waiting_week: 4, day_bonus: 10, passed: false };
  const open = step("s", "child", "open", { points: 3 });
  const ticked = step("s", "child", "ticked", { points: 3 });
  const okd = step("s", "child", "approved", { points: 3 });
  eq(plain(C.starsAfter(s0, open, ticked, false)), { today: 13, week: 33, waiting_week: 7, day_bonus: 10, passed: false });
  eq(plain(C.starsAfter(s0, ticked, open, false)), { today: 7, week: 27, waiting_week: 1, day_bonus: 10, passed: false });
  eq(plain(C.starsAfter(s0, ticked, okd, false)), { today: 10, week: 30, waiting_week: 1, day_bonus: 10, passed: false });
  const p = C.starsAfter(s0, open, ticked, true);
  eq(plain(p), { today: 23, week: 43, waiting_week: 7, day_bonus: 10, passed: true });
  eq(plain(C.starsAfter(p, ticked, open, false)), s0);
  eq(plain(s0), { today: 10, week: 30, waiting_week: 4, day_bonus: 10, passed: false });
});

// ---- old work is a bonus after the day (brief UNIFY-3-old-work-bonus) ----

test("finIndex: the day's star after the returned tasks and the day's own, before the old ones", () => {
  const lessons = [
    L("t1", "matematika", "lesson", "today", [step("t1a", "child", "open")]),
    L("r1", "anglu", "test", "later", [step("r1a", "auto", "open", { kind: "hand_in", returned: true })]),
    L("d1", "gamta", "lesson", "later", [done("d1a", DAYX)]),
    L("p1", "daile", "lesson", "later", [step("p1a", "child", "open")]),
    L("o1", "lietuviu", "lesson", "later", [step("o1a", "child", "open")]),
  ];
  // a returned old task stays first, before the star; done today and put off after it
  let ts = C.dayTasks(lessons, DAYX, 0, { p1: true });
  eq(ids(ts), ["r1", "t1", "d1", "p1"]);
  assert.strictEqual(C.finIndex(ts), 2);
  // a taken one too
  ts = C.dayTasks(lessons, DAYX, C.extraAfterPress(0, ts), { p1: true });
  eq(ids(ts), ["r1", "t1", "d1", "p1", "o1"]);
  assert.strictEqual(C.finIndex(ts), 2);
  // no old task: the star is last; an empty day: it is the only stop
  ts = C.dayTasks(lessons.slice(0, 1), DAYX, 0);
  assert.strictEqual(C.finIndex(ts), 1);
  assert.strictEqual(C.finIndex([]), 0);
  assert.strictEqual(C.finIndex(null), 0);
});

test("extraAfterPress: one more place, and always more than the old tasks in the list", () => {
  const old = (n) => Array.from({ length: n }, (_, i) => ({ id: "o" + i, old: true }));
  assert.strictEqual(C.extraAfterPress(0, []), 1);
  assert.strictEqual(C.extraAfterPress(1, old(1)), 2);
  assert.strictEqual(C.extraAfterPress(0, old(2)), 3);          // two done today on another device
  assert.strictEqual(C.extraAfterPress(5, old(1)), 6);
  assert.strictEqual(C.extraAfterPress(99, old(1)), 99);
  assert.strictEqual(C.extraAfterPress(0, [{ id: "t", old: false }]), 1);
});

test("starsAfter: an old task done and undone moves the old-work bonus and old_week", () => {
  const s0 = { today: 20, week: 50, waiting_week: 0, day_bonus: 10, old_bonus: 5, passed: true, old_week: 1 };
  const open = step("s", "child", "open", { points: 3 });
  const ticked = step("s", "child", "ticked", { points: 3 });
  const s1 = C.starsAfter(s0, open, ticked, true, 1);
  eq(plain(s1), { today: 28, week: 58, waiting_week: 3, day_bonus: 10, old_bonus: 5, passed: true, old_week: 2 });
  eq(plain(C.starsAfter(s1, ticked, open, true, -1)), plain(s0));
  // a server without old_bonus: 5
  const s2 = { today: 0, week: 0, waiting_week: 0, day_bonus: 10, passed: false };
  eq(plain(C.starsAfter(s2, open, ticked, false, 1)), { today: 8, week: 8, waiting_week: 3, day_bonus: 10, passed: false });
  // the server's own number wins
  assert.strictEqual(C.starsAfter(Object.assign({}, s2, { old_bonus: 7 }), open, ticked, false, 1).today, 10);
  // not an old task's change: as before
  eq(plain(C.starsAfter(s0, open, ticked, true, 0)), { today: 23, week: 53, waiting_week: 3, day_bonus: 10, old_bonus: 5, passed: true, old_week: 1 });
  eq(plain(C.starsAfter(s0, open, ticked, true)), { today: 23, week: 53, waiting_week: 3, day_bonus: 10, old_bonus: 5, passed: true, old_week: 1 });
});

test("tickSaved: the press that finishes an old task adds the bonus once, a today task never", () => {
  const lessons = [
    L("t", "matematika", "lesson", "today", [step("t1", "child", "open", { points: 2 })]),
    L("o", "daile", "lesson", "later", [step("o1", "child", "open", { points: 2 }), step("o2", "parent", "open", { points: 3 })]),
  ];
  let data = { lessons, stars: { today: 0, week: 10, waiting_week: 0, day_bonus: 10, old_bonus: 5, passed: false, old_week: 0 } };
  data = C.tickSaved(data, Object.assign({}, lessons[0].steps[0], { state: "ticked", day_passed: true }));
  eq(plain(data.stars), { today: 12, week: 22, waiting_week: 2, day_bonus: 10, old_bonus: 5, passed: true, old_week: 0 });
  // the old task's first step: not done yet, no bonus
  data = C.tickSaved(data, Object.assign({}, lessons[1].steps[0], { state: "ticked", day_passed: true }));
  eq(plain(data.stars), { today: 14, week: 24, waiting_week: 4, day_bonus: 10, old_bonus: 5, passed: true, old_week: 0 });
  // its last step: done, the bonus and one more old task this week
  data = C.tickSaved(data, Object.assign({}, lessons[1].steps[1], { state: "ticked", day_passed: true }));
  eq(plain(data.stars), { today: 22, week: 32, waiting_week: 7, day_bonus: 10, old_bonus: 5, passed: true, old_week: 1 });
  // opened again (a step unticked): the bonus goes with it
  data = C.tickSaved(data, Object.assign({}, lessons[1].steps[1], { state: "open", day_passed: true }));
  eq(plain(data.stars), { today: 14, week: 24, waiting_week: 4, day_bonus: 10, old_bonus: 5, passed: true, old_week: 0 });
});

test("the reward shown: the end screen's offer and „Puiku!“ carry the old-work bonus", () => {
  const old = L("o", "daile", "lesson", "later", [step("o1", "child", "open", { points: 2 }), step("o2", "parent", "open", { points: 3 }),
    step("o3", "child", "approved", { points: 4 })]);
  assert.strictEqual(C.oldReward(old, { old_bonus: 5 }), 10);
  assert.strictEqual(C.oldReward(old, { old_bonus: 8 }), 13);
  assert.strictEqual(C.oldReward(old, { today: 0 }), 10);      // a server without old_bonus: 5
  assert.strictEqual(C.oldReward(old, null), 10);
  assert.strictEqual(C.oldBonusOf({ old_bonus: 0 }), 0);
  assert.strictEqual(C.donePoints(old, { old_bonus: 5 }), 10);
  // a today task: its points only
  const own = L("t", "matematika", "lesson", "today", [step("t1", "child", "open", { points: 2 })]);
  assert.strictEqual(C.donePoints(own, { old_bonus: 5 }), 2);
  // a returned old task finished again: done again, the bonus again
  const back = L("r", "anglu", "lesson", "later", [step("r1", "child", "open", { points: 2, returned: true })]);
  assert.strictEqual(C.donePoints(back, {}), 7);
  // an old trainer card: the press ticks nothing that finishes it, so no bonus
  const tr = L("x", "matematika", "trainer", "later", [step("x1", "auto", "open", { kind: "trainer", points: 5 })]);
  assert.strictEqual(C.donePoints(tr, {}), 5);
  // ... its result does (finishedByRead)
  const after = { lessons: [L("x", "matematika", "trainer", "later", [step("x1", "auto", "auto_done", { kind: "trainer", points: 5 })])],
    stars: { old_bonus: 5 } };
  assert.strictEqual(C.finishedByRead({ lessons: [tr] }, after, "x"), 10);
  // oldDone: a later lesson with steps and none open
  assert.strictEqual(C.oldDone(L("a", "daile", "lesson", "later", [done("a1", DAYX)])), true);
  assert.strictEqual(C.oldDone(L("b", "daile", "lesson", "later", [])), false);
  assert.strictEqual(C.oldDone(L("c", "daile", "lesson", "today", [done("c1", DAYX)])), false);
  assert.strictEqual(C.oldDone(old), false);
});

// ---- the parents' panel (unchanged) ----

test("approvable: ticked child and parent steps (selected) and open parent steps (not)", () => {
  const lessons = [
    L("a", "matematika", "lesson", "today", [
      step("a1", "child", "open"), step("a2", "child", "ticked", { points: 2 }), step("a3", "parent", "open", { points: 5 }),
      step("a4", "parent", "ticked", { points: 5 }), step("a5", "auto", "ticked"), step("a6", "child", "approved")]),
    L("x", "anglu", "test", "later", [step("x1", "parent", "open", { points: 10 })]),
  ];
  eq(plain(C.approvable(lessons)), [
    { id: "a2", label: "a2", subject: "Matematika", number: "", lesson: "a", points: 2, ticked: true, due: null, link: null },
    { id: "a3", label: "a3", subject: "Matematika", number: "", lesson: "a", points: 5, ticked: false, due: null, link: null },
    { id: "a4", label: "a4", subject: "Matematika", number: "", lesson: "a", points: 5, ticked: true, due: null, link: null },
    { id: "x1", label: "x1", subject: "Angl\u0173 kalba", number: "", lesson: "x", points: 10, ticked: false, due: null, link: null },
  ]);
  eq(plain(C.approvable([])), []);
});

test("approvalGroups: what the child ticked, today's parent steps, the earlier ones folded", () => {
  const lessons = [
    L("a", "matematika", "lesson", "today", [
      step("a1", "child", "open"), step("a2", "child", "ticked"), step("a3", "parent", "open"),
      step("a4", "auto", "open"), step("a5", "auto", "ticked"), step("a6", "parent", "approved")]),
    L("x", "anglu", "test", "later", [
      step("x1", "parent", "open"), step("x2", "parent", "ticked"), step("x3", "child", "ticked"),
      step("x4", "auto", "open"), step("x5", "child", "open")]),
    L("p", "muzika", "homework", "parent", [step("p1", "parent", "open"), step("p2", "auto", "ticked")]),
    L("n", "gamta", "lesson", undefined, [step("n1", "parent", "open")]),
    L("y", "daile", "homework", "later", [step("y1", "parent", "open")]),
  ];
  const g = plain(C.approvalGroups(lessons));
  const rid = (rows) => rows.map((r) => r.id);
  eq(rid(g.ticked), ["a2", "x2", "x3"]);
  eq(rid(g.today), ["a3", "n1"]);
  eq(rid(g.earlier), ["x1", "p1", "y1"]);
  const all = rid(g.ticked).concat(rid(g.today), rid(g.earlier));
  eq(all.slice().sort(), rid(plain(C.approvable(lessons))).sort());
  eq(plain(C.approvalGroups(null)), { ticked: [], today: [], earlier: [] });
  assert.strictEqual(C.earlierTitle(17), "I\u0161 ankstesni\u0173 dien\u0173 (17)");
});

test("approvedOn: steps a parent approved on that date, on the device's clock", () => {
  const t = (y, m, d, h) => new Date(y, m - 1, d, h, 0).toISOString();
  const lessons = [L("a", "matematika", "lesson", "today", [
    step("a1", "child", "approved", { approved_at: t(2026, 12, 4, 9), points: 2 }),
    step("a2", "parent", "approved", { approved_at: t(2026, 12, 3, 23) }),
    step("a3", "child", "approved", { approved_at: null }),
    step("a4", "child", "ticked", { approved_at: t(2026, 12, 4, 9) }),
  ])];
  eq(plain(C.approvedOn(lessons, "2026-12-04")),
    [{ id: "a1", label: "a1", subject: "Matematika", number: "", lesson: "a", points: 2, link: null }]);
});

test("uploadRows: late, due, none; the parent lane apart, unless due later", () => {
  const rows = plain(C.uploadRows([
    { id: 1, subject: "anglu", title: "Senas", where: "Classroom", due: "2026-12-01", lane: "later" },
    { id: 2, subject: "daile", title: "Pie\u0161inys", where: "Classroom \u2192 Dail\u0117", due: "2026-12-04", lane: "today" },
    { id: 3, subject: "gamta", title: "Darbas", where: "Classroom", due: "2026-12-09", lane: "today" },
    { id: 4, subject: "muzika", title: "Labai senas", where: "Classroom", due: "2026-09-10", lane: "parent" },
    { id: 5, subject: "visuomene", title: "Be datos", where: null, due: null, lane: "later" },
    { id: 6, subject: "matematika", title: "Testas", where: "Classroom", due: "2026-12-14", lane: "parent" },
  ], "2026-12-04"));
  eq(rows.main.map((r) => r.when), ["v\u0117luoja nuo gruod\u017Eio 1 d.", "iki \u0161iandien", "iki gruod\u017Eio 9 d.", "be termino", "iki gruod\u017Eio 14 d."]);
  assert.strictEqual(rows.main[3].where, "");
  eq(rows.old.map((r) => [r.subject, r.when]), [["Muzika", "v\u0117luoja nuo rugs\u0117jo 10 d."]]);
});

test("uploadsOf: the server's list, or the day's open hand-ins by due date", () => {
  const server = [{ id: 1 }];
  assert.strictEqual(C.uploadsOf({ uploads: server }), server);
  const lessons = [
    L("a", "anglu", "test", "later", [], { hand_in: { where: "W", due: null, state: "open" } }),
    L("b", "daile", "homework", "today", [], { hand_in: { where: "W", due: "2026-12-08", state: "open" } }),
    L("c", "gamta", "homework", "today", [], { hand_in: { where: "W", due: "2026-12-05", state: "done" } }),
    L("d", "muzika", "homework", "parent", [], { hand_in: { where: "W", due: "2026-11-02", state: "open" } }),
  ];
  eq(plain(C.uploadsOf({ lessons, day: "2026-12-04" }).map((u) => [u.id, u.lane, u.due])),
    [["d", "parent", "2026-11-02"], ["b", "today", "2026-12-08"], ["a", "later", null]]);
});

// ---- the ?mock= screens ----

test("mockDay: every new screen has what it needs", () => {
  const now = Date.parse("2026-12-09T09:00:00Z");
  const day = C.isoFromDate(new Date(now));
  for (const who of ["h", "l"]) {
    // the day at its start: each kind of task, a lesson with links and one without, one old task last
    const d1 = C.mockDay(who, day, "1", now);
    const t1 = C.dayTasks(d1.lessons, day, 0);
    eq([...new Set(t1.map((t) => C.taskKind(t.lesson)))].sort(), ["eduka", "handin", "lesson", "trainer"], who);
    assert.ok(t1.some((t) => C.taskKind(t.lesson) === "lesson" && C.safeLinks(t.lesson.links).length > 1));
    assert.ok(t1.some((t) => C.taskKind(t.lesson) === "lesson" && !C.safeLinks(t.lesson.links).length));
    const hand = t1.find((t) => C.taskKind(t.lesson) === "handin");
    assert.ok(C.noteLong(hand.lesson.note) && C.duePill(hand.lesson, day));
    assert.ok(t1.every((t) => !t.old), "no old task at the start of the day");
    assert.strictEqual(C.finIndex(t1), t1.length);
    assert.strictEqual(C.currentTask(t1, {}), 0);
    assert.ok(d1.lessons.some((l) => l.lane === "parent"));
    assert.strictEqual(d1.stars.old_bonus, 5);
    assert.ok(C.oldPool(d1.lessons).length >= 2, "two old tasks to take one after the other");
    // later: the day's own done: the end screen, an old task offered
    const dl = C.mockDay(who, day, "later", now);
    const tl = C.dayTasks(dl.lessons, day, 0);
    assert.strictEqual(C.currentTask(tl, {}), -1);
    assert.ok(C.nextOld(dl.lessons, tl));
    assert.strictEqual(dl.stars.passed, true);
    // end: the day's own and one old task done (after the day's star), more in the pool
    const de = C.mockDay(who, day, "end", now);
    const te = C.dayTasks(de.lessons, day, 0);
    assert.strictEqual(C.currentTask(te, {}), -1);
    assert.strictEqual(te[C.finIndex(te)].old, true);
    assert.ok(C.nextOld(de.lessons, te));
    assert.ok(de.stars.old_week >= 1);
    assert.strictEqual(de.stars.today - dl.stars.today, C.openPoints(C.oldPool(dl.lessons)[0]) + 5);
    // done: the pool empty too
    const dd = C.mockDay(who, day, "done", now);
    const td = C.dayTasks(dd.lessons, day, 0);
    assert.strictEqual(C.currentTask(td, {}), -1);
    assert.strictEqual(C.nextOld(dd.lessons, td), null);
    // returned: a hand-in first, with the Classroom line
    const dr = C.mockDay(who, day, "returned", now);
    const tr = C.dayTasks(dr.lessons, day, 0);
    assert.strictEqual(tr[0].returned, true);
    assert.strictEqual(C.taskView(tr[0], day, false).returned, true);
    // stars: passed days of the week, old tasks
    const ds = C.mockDay(who, day, "stars", now);
    assert.ok(C.weekRow(ds.stars, day).filter((d) => d.got).length >= 2);
    assert.ok(Array.isArray(ds.stars.passed_days) && typeof ds.stars.old_week === "number");
    // free: no lessons of its own: an empty path, old work only when asked for
    const df = C.mockDay(who, day, "free", now);
    assert.strictEqual(C.dayTasks(df.lessons, day, 0).length, 0);
    assert.ok(C.nextOld(df.lessons, []));
    assert.ok(C.dayTasks(df.lessons, day, 1).length === 1 && C.dayTasks(df.lessons, day, 1)[0].old);
  }
});

// ---- the parents' view (PLAN-9) ----

test("dueLabel: past, today, later, none — the words and the tone", () => {
  const today = "2026-12-04";
  eq(plain(C.dueLabel("2026-11-23", today)), { text: "vėluoja nuo lapkričio 23 d.", tone: "late" });
  eq(plain(C.dueLabel("2026-12-03", today)), { text: "vėluoja nuo gruodžio 3 d.", tone: "late" });
  eq(plain(C.dueLabel(today, today)), { text: "iki šiandien", tone: "today" });
  eq(plain(C.dueLabel("2026-12-09", today)), { text: "iki gruodžio 9 d.", tone: "later" });
  eq(plain(C.dueLabel(null, today)), { text: "be termino", tone: "none" });
  eq(plain(C.dueLabel("2026-02-30", today)), { text: "be termino", tone: "none" });
});

test("uploadRows: each row's label and tone; the late rows first, the oldest date first", () => {
  const today = "2026-12-04";
  const rows = plain(C.uploadRows([
    { id: 1, subject: "gamta", title: "A", where: "Classroom → Gamta", due: "2026-12-09", lane: "today" },
    { id: 2, subject: "anglu", title: "B", where: "Classroom", due: null, lane: "later" },
    { id: 3, subject: "daile", title: "C", where: "Classroom", due: "2026-12-02", lane: "later" },
    { id: 4, subject: "muzika", title: "D", where: "Classroom", due: today, lane: "today" },
    { id: 5, subject: "matematika", title: "E", where: "Classroom", due: "2026-11-23", lane: "later" },
    { id: 6, subject: "pasaulis", title: "F", where: "Classroom", due: "2026-11-23", lane: "today" },
    { id: 7, subject: "tikyba", title: "G", where: "Classroom", due: "2026-10-01", lane: "parent" },
    { id: 8, subject: "kita", title: "H", where: "Classroom", due: "2026-09-01", lane: "parent" },
  ], today));
  eq(rows.main.map((r) => [r.id, r.tone, r.late]), [
    [5, "late", true], [6, "late", true], [3, "late", true],
    [1, "later", false], [2, "none", false], [4, "today", false],
  ]);
  eq(rows.main.map((r) => r.when), ["vėluoja nuo lapkričio 23 d.", "vėluoja nuo lapkričio 23 d.",
    "vėluoja nuo gruodžio 2 d.", "iki gruodžio 9 d.", "be termino", "iki šiandien"]);
  eq(rows.old.map((r) => r.id), [8, 7]);
});

test("approvalGroups: a hand-in's date on its rows; late rows first in each group", () => {
  const today = "2026-12-04";
  const hand = (due) => ({ hand_in: { where: "Classroom", due, state: "open" } });
  const lessons = [
    L("a", "matematika", "lesson", "today", [step("a1", "parent", "open")]),
    L("b", "lietuviu", "homework", "today", [step("b1", "parent", "open")], hand("2026-12-09")),
    L("c", "anglu", "homework", "today", [step("c1", "parent", "open")], hand("2026-12-01")),
    L("d", "gamta", "homework", "today", [step("d1", "parent", "open")], hand("2026-11-20")),
    L("e", "daile", "lesson", "today", [step("e1", "parent", "open")], { hand_in: null }),
  ];
  const g = plain(C.approvalGroups(lessons, today));
  eq(g.today.map((r) => [r.id, r.due]), [["d1", "2026-11-20"], ["c1", "2026-12-01"], ["a1", null], ["b1", "2026-12-09"], ["e1", null]]);
  // without a date the server's order stays
  eq(plain(C.approvalGroups(lessons)).today.map((r) => r.id), ["a1", "b1", "c1", "d1", "e1"]);
});

test("uploadsOf fallback: a hand-in whose steps are all confirmed leaves the list", () => {
  const hand = { where: "W", due: "2026-12-08", state: "open" };
  const lessons = [
    L("approved", "anglu", "homework", "today", [step("a1", "parent", "approved"), step("a2", "auto", "approved")], { hand_in: hand }),
    L("auto", "daile", "homework", "today", [step("b1", "auto", "auto_done")], { hand_in: hand }),
    L("mixed", "gamta", "homework", "today", [step("c1", "parent", "approved"), step("c2", "auto", "auto_done")], { hand_in: hand }),
    L("ticked", "muzika", "homework", "today", [step("d1", "child", "approved"), step("d2", "child", "ticked")], { hand_in: hand }),
    L("open", "pasaulis", "homework", "today", [step("e1", "auto", "auto_done"), step("e2", "auto", "open")], { hand_in: hand }),
    L("none", "tikyba", "homework", "today", [], { hand_in: hand }),
  ];
  eq(plain(C.uploadsOf({ lessons, day: "2026-12-04" }).map((u) => u.id)), ["ticked", "open", "none"]);
  assert.strictEqual(C.uploadOpen(lessons[3]), true);
  assert.strictEqual(C.uploadOpen(lessons[0]), false);
  assert.strictEqual(C.uploadOpen(L("done", "kita", "homework", "today", [step("f1", "auto", "open")],
    { hand_in: { where: "W", due: null, state: "done" } })), false);
});

test("switchUrl: only who changes; date, hash and every other parameter stay", () => {
  assert.strictEqual(C.switchUrl("?who=h&date=2026-12-03", "#patvirtinti", "l"), "?who=l&date=2026-12-03#patvirtinti");
  assert.strictEqual(C.switchUrl("?date=2026-12-03&who=l&mock=1&sound=0", "#patvirtinti", "h"),
    "?date=2026-12-03&who=h&mock=1&sound=0#patvirtinti");
  assert.strictEqual(C.switchUrl("?mock=1&x=%C4%85", "#patvirtinti", "l"), "?who=l&mock=1&x=%C4%85#patvirtinti");
  assert.strictEqual(C.switchUrl("", "#patvirtinti", "l"), "?who=l#patvirtinti");
  assert.strictEqual(C.switchUrl("?who=l&who=h&date=2026-12-03", "#patvirtinti", "h"), "?who=h&date=2026-12-03#patvirtinti");
  assert.strictEqual(C.switchUrl("?who=h", "", "x"), "?who=h");
  // the page reads the same day and the other child from it
  const today = "2026-12-04";
  const p = C.readParams(C.switchUrl("?who=h&date=2026-12-02&sound=0", "#patvirtinti", "l").split("#")[0], today);
  eq(plain(p), { who: "l", day: "2026-12-02", mock: null, sound: false });
});

test("parentsTitle: whose panel, and the date when it is not today", () => {
  assert.strictEqual(C.parentsTitle("h", "2026-12-04", "2026-12-04"), "Tėvams · H");
  assert.strictEqual(C.parentsTitle("l", "2026-12-02", "2026-12-04"), "Tėvams · L · gruodžio 2 d.");
});

test("mockDay: the parents' view has a late row, one due today and a later one; a confirmed hand-in is left out", () => {
  const now = Date.parse("2026-12-09T09:00:00Z");
  const day = C.isoFromDate(new Date(now));
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, day, "1", now);
    const up = C.uploadRows(d.uploads, day);
    const tones = up.main.map((r) => r.tone);
    assert.ok(tones.includes("late") && tones.includes("today") && tones.includes("later"), who);
    assert.strictEqual(up.main[0].tone, "late");
    assert.ok(!d.uploads.some((u) => u.id === who + "13"), "all steps confirmed: not to upload");
    // nothing new for the child: parent-lane lessons are never in the day
    assert.ok(!C.dayTasks(d.lessons, day, 9).some((t) => t.lesson.lane === "parent"));
  }
});

// ---- missed maths lessons lead the old work (brief ORDER-2-page) ----

const HI = (due) => ({ hand_in: { where: "Classroom", due, state: "open" } });
// a pool with a dated hand-in, an undated hand-in, an Eduka card, two `later`
// maths lessons (server order 62 then 72) and a lesson of another main subject
const orderPool = () => [
  L("lt", "lietuviu", "lesson", "later", [step("o1", "child", "open")]),
  L("hDue", "anglu", "test", "later", [step("o2", "auto", "open", { kind: "hand_in" })], HI("2026-12-05")),
  L("m62", "matematika", "lesson", "later", [step("o3", "child", "open")]),
  L("hNone", "gamta", "homework", "later", [step("o4", "auto", "open")], HI(null)),
  L("edu", "anglu", "lesson", "later", [step("o5", "auto", "open")], { source: "eduka" }),
  L("m72", "matematika", "lesson", "later", [step("o6", "child", "open")]),
  L("own", "gamta", "lesson", "today", [step("o7", "child", "open")]),
];

test("order: missed maths lessons no longer lead the old work; the approved ranks stay (brief DAY-2-page)", () => {
  assert.strictEqual(C.IN_ORDER_SUBJECTS, undefined);
  const ls = orderPool();
  // dated hand-ins, undated hand-ins and Eduka, then Lithuanian, maths, English in the server's order, then the rest
  eq(C.oldPool(ls).map((l) => l.id), ["hDue", "hNone", "edu", "lt", "m62", "m72"]);
  eq(ls.map(C.oldRank), [2, 0, 2, 1, 1, 2, 3]);
  // the server's order holds inside a rank: 72 sent first comes first
  const swapped = [ls[5], ls[0], ls[1], ls[2], ls[3], ls[4]];
  eq(C.oldPool(swapped).map((l) => l.id), ["hDue", "hNone", "edu", "m72", "lt", "m62"]);
  // a `later` maths lesson is rank 2 like a `today` one
  assert.strictEqual(C.oldRank(L("mt", "matematika", "lesson", "today", [])), 2);
});

test("order: a maths hand-in and a maths Eduka card keep their ranks", () => {
  const ls = [
    L("mEdu", "matematika", "lesson", "later", [step("e1", "auto", "open")], { source: "eduka" }),
    L("mHandDue", "matematika", "homework", "later", [step("e2", "auto", "open", { kind: "hand_in" })], HI("2026-12-04")),
    L("mHandStep", "matematika", "test", "later", [step("e3", "auto", "open", { kind: "hand_in" })]),
    L("m62", "matematika", "lesson", "later", [step("e4", "child", "open")]),
  ];
  eq(ls.map(C.oldRank), [1, 0, 1, 2]);
  eq(C.oldPool(ls).map((l) => l.id), ["mHandDue", "mEdu", "mHandStep", "m62"]);
  // two dated hand-ins: the most recent date first
  const two = [L("a", "anglu", "test", "later", [step("a1", "auto", "open", { kind: "hand_in" })], HI("2026-11-20")),
    L("b", "anglu", "test", "later", [step("b1", "auto", "open", { kind: "hand_in" })], HI("2026-12-01"))];
  eq(C.oldPool(two).map((l) => l.id), ["b", "a"]);
});

test("order: the end screen offers the pool in that order, one press at a time", () => {
  const ls = orderPool();
  const ts0 = C.dayTasks(ls, DAYX, 0);
  eq(ids(ts0), ["own"]);
  assert.strictEqual(C.nextOld(ls, ts0).id, "hDue");
  const ts = C.dayTasks(ls, DAYX, 1);
  eq(ids(ts), ["own", "hDue"]);
  assert.strictEqual(C.nextOld(ls, ts).id, "hNone");
  const ts1 = C.dayTasks(ls, DAYX, 2);
  eq(ids(ts1), ["own", "hDue", "hNone"]);
  assert.strictEqual(C.nextOld(ls, ts1).id, "edu");
});

test("order: a put-off task keeps its place, the button gives the next", () => {
  const ls = orderPool();
  const S = { extra: 0, putOff: { hDue: true } };
  const tasks = () => C.dayTasks(ls, DAYX, S.extra, S.putOff);
  eq(ids(tasks()), ["own", "hDue"]);
  const ts = tasks();
  assert.strictEqual(C.nextOld(ls, ts).id, "hNone");
  S.extra = C.extraAfterPress(S.extra, ts);
  eq(ids(tasks()), ["own", "hDue", "hNone"]);
  eq(plain(C.taskStates(tasks(), { hDue: true })), ["now", "skip", "next"]);
  assert.strictEqual(C.nextOld(ls, tasks()).id, "edu");
});

test("order: the mock's pool", () => {
  eq(C.oldPool(pday()).map((l) => l.id), ["h9", "h8", "h10", "h7", "h6"]);
});


// ---- USE-1: stops that open, any order, titles that link ----

test("stopInfo: every stop not done opens its task, with a name that says so", () => {
  const lessons = [
    L("a", "matematika", "lesson", "today", [done("a1", DAYX)], { lesson_no: "61", title: "Trupmenos" }),
    L("b", "anglu", "lesson", "today", [step("b1", "child", "open")], { title: "Unit 6" }),
    L("c", "gamta", "lesson", "today", [step("c1", "child", "open")], { lesson_no: "27", title: "Vanduo" }),
    L("y", "lietuviu", "lesson", "later", [step("y1", "child", "open")], { title: "Žodžiai" }),
  ];
  const ts = C.dayTasks(lessons, DAYX, 1); // the old one taken from the end screen
  const states = C.taskStates(ts, { c: true });
  eq(plain(states), ["done", "now", "skip", "next"]);
  const info = ts.map((t, i) => plain(C.stopInfo(t, states[i])));
  eq(info.map((x) => x.opens), [false, true, true, true]);
  eq(info[0], { opens: false, name: "Matematika · 61 pamoka", sub: "Trupmenos", voice: false, label: "" });
  eq(info[1].label, "Anglų kalba, Unit 6, atidaryti užduotį");
  eq(info[2], { opens: true, name: "Gamtos mokslai · 27 pamoka", sub: "ne šiandien", voice: false,
    label: "Gamtos mokslai · 27 pamoka, ne šiandien, atidaryti užduotį" });
  eq(info[3].sub, "Iš anksčiau · Žodžiai");
  eq(info[3].label, "Lietuvių kalba, Iš anksčiau · Žodžiai, atidaryti užduotį");
  // no title: the name alone and the verb
  eq(C.stopInfo({ id: "z", lesson: L("z", "daile", "lesson", "today", [step("z1", "child", "open")], { title: "" }), old: false }, "next").label,
    "Dailė, atidaryti užduotį");
});

test("any order: opening a later stop first changes nothing in the day's list or the suggestion", () => {
  const lessons = [
    L("a", "matematika", "lesson", "today", [step("a1", "child", "open")]),
    L("b", "anglu", "lesson", "today", [step("b1", "child", "open")]),
    L("c", "gamta", "lesson", "today", [step("c1", "child", "open")]),
    L("y", "lietuviu", "lesson", "later", [step("y1", "child", "open")]),
  ];
  const before = plain(ids(C.dayTasks(lessons, DAYX, 1)));
  // the child opens the third stop and does it
  lessons[2].steps[0] = done("c1", DAYX);
  const ts = C.dayTasks(lessons, DAYX, 1);
  eq(ids(ts), before);
  eq(plain(C.taskStates(ts, {})), ["now", "next", "done", "next"]);
  assert.strictEqual(C.currentTask(ts, {}), 0); // „Toliau“ still opens the first not done
});

test("taskView: titleUrl is the main button's address, or null", () => {
  const post = { label: "Įrašas", url: "https://example.org/post", kind: "post" };
  const vid = { label: "Vaizdo pamoka", url: "https://example.org/v", kind: "video" };
  const v = (lesson, opened) => C.taskView({ id: lesson.id, lesson, old: false, returned: false }, DAYX, opened);
  const S1 = [step("s1", "child", "open")];
  // a lesson: its post link, else its first link; the same after it was opened
  assert.strictEqual(v(L("l", "matematika", "lesson", "today", S1, { links: [vid, post] }), false).titleUrl, post.url);
  assert.strictEqual(v(L("l", "matematika", "lesson", "today", S1, { links: [vid, post] }), true).titleUrl, post.url);
  assert.strictEqual(v(L("l", "matematika", "lesson", "today", S1, { links: [vid] }), false).titleUrl, vid.url);
  assert.strictEqual(v(L("l", "matematika", "lesson", "today", S1), false).titleUrl, null);
  assert.strictEqual(v(L("l", "matematika", "lesson", "today", S1, { links: [{ url: "http://example.org/a", kind: "post" }] }), false).titleUrl, null);
  // a hand-in: its post link, else the Classroom to-do list
  const H = { hand_in: { where: "Classroom", due: "2026-12-10", state: "open" } };
  assert.strictEqual(v(L("h", "lietuviu", "homework", "today", [], Object.assign({ links: [vid, post] }, H)), false).titleUrl, post.url);
  assert.strictEqual(v(L("h", "lietuviu", "homework", "today", [], H), false).titleUrl, C.CLASSROOM_TODO);
  // a trainer or Eduka task: its link
  const tr = L("t", "matematika", "trainer", "today", [step("t1", "auto", "open")], { links: [{ label: "x", url: "https://example.org/t", kind: "other" }] });
  assert.strictEqual(v(tr, false).titleUrl, "https://example.org/t");
  // whenever the main button opens a link, it is the title's
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, DAYX, "1", Date.parse("2026-12-09T09:00:00Z"));
    for (const t of C.dayTasks(d.lessons, DAYX, 0)) {
      const x = C.taskView(t, DAYX, false);
      if (x.main.act === "open") assert.strictEqual(x.titleUrl, x.main.url, t.id);
      else assert.strictEqual(x.titleUrl, null, t.id);
    }
  }
});

// ---- USE-1: the parents' rows name the lesson and link to it ----

test("rowLink: the post link, else the first safe link, else none", () => {
  const post = { label: "Įrašas", url: "https://example.org/post", kind: "post" };
  const vid = { label: "Vaizdo pamoka", url: "https://example.org/v", kind: "video" };
  eq(C.rowLink({ links: [vid, post] }), { url: post.url, post: true });
  eq(C.rowLink({ links: [vid] }), { url: vid.url, post: false });
  assert.strictEqual(C.rowLink({ links: [] }), null);
  assert.strictEqual(C.rowLink({}), null);
  assert.strictEqual(C.rowLink(null), null);
  // an unsafe link is never one: not https, or a script
  assert.strictEqual(C.rowLink({ links: [{ url: "http://example.org/p", kind: "post" }, { url: "javascript:alert(1)", kind: "other" }] }), null);
  eq(C.rowLink({ links: [{ url: "http://example.org/p", kind: "post" }, vid] }), { url: vid.url, post: false });
  assert.strictEqual(C.rowLinkText({ url: post.url, post: true }), "Atidaryti Classroom");
  assert.strictEqual(C.rowLinkText({ url: vid.url, post: false }), "Atidaryti pamoką");
});

test("approvable and approvedOn: each row carries the lesson's number and link", () => {
  const post = { label: "Įrašas", url: "https://example.org/post-61", kind: "post" };
  const pdf = { label: "Lapas", url: "https://example.org/l.pdf", kind: "pdf" };
  const t = new Date(2026, 11, 9, 9, 0).toISOString();
  const lessons = [
    L("m", "matematika", "lesson", "today", [step("m1", "child", "ticked", { points: 2 }), step("m2", "child", "approved", { approved_at: t })],
      { lesson_no: "61", title: "Trupmenos", links: [pdf, post] }),
    L("g", "gamta", "lesson", "today", [step("g1", "parent", "open")], { lesson_no: "Kartojimas", links: [pdf] }),
    L("d", "daile", "lesson", "later", [step("d1", "child", "ticked")], { lesson_no: null, links: [{ url: "http://example.org/x", kind: "post" }] }),
  ];
  const rows = plain(C.approvable(lessons));
  eq(rows.map((r) => [r.id, r.number, r.link]), [
    ["m1", "61 pamoka", { url: post.url, post: true }],
    ["g1", "Kartojimas", { url: pdf.url, post: false }],
    ["d1", "", null],
  ]);
  const g = plain(C.approvalGroups(lessons, DAYX));
  eq(g.ticked.map((r) => [r.id, r.number, r.link && r.link.url]), [["m1", "61 pamoka", post.url], ["d1", "", null]]);
  eq(g.today.map((r) => r.number), ["Kartojimas"]);
  eq(plain(C.approvedOn(lessons, "2026-12-09")).map((r) => [r.id, r.number, r.link]), [["m2", "61 pamoka", { url: post.url, post: true }]]);
});

test("rowSmall: subject, number, title, points, who marks it; empty parts left out", () => {
  assert.strictEqual(C.rowSmall({ subject: "Matematika", number: "61 pamoka", lesson: "Trupmenos", points: 2, ticked: true }),
    "Matematika · 61 pamoka · Trupmenos · +2 · vaikas pažymėjo");
  assert.strictEqual(C.rowSmall({ subject: "Gamtos mokslai", number: "", lesson: "Vanduo", points: 3, ticked: false }),
    "Gamtos mokslai · Vanduo · +3 · tvirtina tėvai");
  // „Patvirtinta šiandien“: no `ticked`, so no who
  assert.strictEqual(C.rowSmall({ subject: "Matematika", number: "61 pamoka", lesson: "Trupmenos", points: 2 }),
    "Matematika · 61 pamoka · Trupmenos · +2");
  assert.strictEqual(C.rowSmall({ subject: "Dailė", number: "", lesson: null, points: 0, ticked: true }), "Dailė · +0 · vaikas pažymėjo");
});

test("uploadRows: a row whose lesson is among the day's lessons gets its link", () => {
  const post = { label: "Užduotis", url: "https://example.org/hand-in", kind: "post" };
  const lessons = [
    L("a", "lietuviu", "homework", "today", [], { links: [post] }),
    L("b", "daile", "homework", "later", [], { links: [] }),
  ];
  const uploads = [
    { id: "a", subject: "lietuviu", title: "Tekstas", due: "2026-12-10", lane: "today" },
    { id: "b", subject: "daile", title: "Piešinys", due: null, lane: "later" },
    { id: "z", subject: "muzika", title: "Kitos dienos", due: "2026-12-11", lane: "today" },
  ];
  const rows = plain(C.uploadRows(uploads, DAYX, lessons));
  eq(rows.main.map((r) => [r.id, r.link]), [["a", { url: post.url, post: true }], ["b", null], ["z", null]]);
  // without the lessons (as before): no links
  eq(plain(C.uploadRows(uploads, DAYX)).main.map((r) => r.link), [null, null, null]);
  // the mock: the day's hand-in links to its Classroom post
  const d = C.mockDay("h", DAYX, "1", Date.parse("2026-12-09T09:00:00Z"));
  const mine = plain(C.uploadRows(d.uploads, DAYX, d.lessons)).main.find((r) => r.id === "h5");
  eq(mine.link, { url: "https://example.org/h/post-hand-in", post: true });
});

// ---- USE-1: „Grąžinti“, the child's side ----

test("taskView: the returned line — parent, reader, both, neither, and an older server", () => {
  const PARENT = "Tėvai grąžino šį darbą. Pabaik jį ir pažymėk dar kartą.";
  const READER = "Classroom dar nemato tavo darbo. Įkelk dar kartą.";
  const back = (by) => (by === undefined ? { returned: true } : { returned: true, returned_by: by });
  const H = { hand_in: { where: "Classroom", due: "2026-12-10", state: "open" } };
  const view = (lesson) => {
    const t = C.dayTasks([lesson], DAYX, 0)[0];
    return C.taskView(t, DAYX, false);
  };
  const pick = (v) => [v.returned, v.back];
  // a parent gave a step back: any kind of task
  eq(pick(view(L("l", "matematika", "lesson", "today", [step("a", "parent", "open", back("parent")), step("b", "child", "ticked")]))), [true, PARENT]);
  eq(pick(view(L("e", "lietuviu", "lesson", "today", [step("a", "child", "open", back("parent"))], { source: "eduka" }))), [true, PARENT]);
  eq(pick(view(L("t", "matematika", "trainer", "today", [step("a", "child", "open", back("parent"))]))), [true, PARENT]);
  eq(pick(view(L("h", "lietuviu", "homework", "today", [step("a", "parent", "open", back("parent"))], H))), [true, PARENT]);
  // a hand-in a reader did not find keeps its line
  eq(pick(view(L("h", "lietuviu", "homework", "today", [step("a", "auto", "open", Object.assign({ kind: "hand_in" }, back("reader")))], H))), [true, READER]);
  // both: the parents' line wins
  eq(pick(view(L("h", "lietuviu", "homework", "today", [
    step("a", "parent", "open", back("parent")),
    step("b", "auto", "open", Object.assign({ kind: "hand_in" }, back("reader")))], H))), [true, PARENT]);
  // neither
  eq(pick(view(L("l", "matematika", "lesson", "today", [step("a", "child", "open")]))), [false, ""]);
  eq(pick(view(L("h", "lietuviu", "homework", "today", [step("a", "auto", "open", { kind: "hand_in" })], H))), [false, ""]);
  // a lesson a reader returned is first in the day, but has no line (no Classroom line for a lesson)
  eq(pick(view(L("l", "matematika", "lesson", "today", [step("a", "child", "open", back("reader"))]))), [false, ""]);
  // an older server: no returned_by — a returned hand-in reads as before, never as the parents'
  eq(pick(view(L("h", "lietuviu", "homework", "today", [step("a", "parent", "open", back())], H))), [true, READER]);
  eq(pick(view(L("l", "matematika", "lesson", "today", [step("a", "parent", "open", back())]))), [false, ""]);
  // "parent" on a step that is not open again says nothing
  eq(pick(view(L("l", "matematika", "lesson", "today", [step("a", "parent", "ticked", { returned: false, returned_by: "parent" }), step("b", "child", "open")]))), [false, ""]);
  assert.strictEqual(C.parentReturned({ state: "open", returned: true, returned_by: "parent" }), true);
  assert.strictEqual(C.parentReturned({ state: "open", returned: true }), false);
  assert.strictEqual(C.parentReturned(null), false);
});

test("dayTasks: a task a parent gave back comes first; Grąžinti rows are the ticked ones", () => {
  const lessons = [
    L("a", "anglu", "lesson", "today", [step("a1", "child", "open")]),
    L("b", "matematika", "lesson", "today", [step("b1", "child", "ticked"), step("b2", "parent", "open", { returned: true, returned_by: "parent" })]),
  ];
  const ts = C.dayTasks(lessons, DAYX, 0);
  eq(ids(ts), ["b", "a"]);
  assert.strictEqual(ts[0].returned, true);
  // in the parents' view the child's ticked step can be given back, the returned one waits for a parent's approval again
  const g = plain(C.approvalGroups(lessons, DAYX));
  eq(g.ticked.map((r) => r.id), ["b1"]);
  eq(g.today.map((r) => r.id), ["b2"]);
});

test("mockDay back: a parent-returned step first, with the parents' line; the parents' view has a row to give back", () => {
  const now = Date.parse("2026-12-09T09:00:00Z");
  assert.strictEqual(C.readParams("?mock=back", DAYX).mock, "back");
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, DAYX, "back", now);
    const ts = C.dayTasks(d.lessons, DAYX, 0);
    assert.strictEqual(ts[0].returned, true, who);
    const v = C.taskView(ts[0], DAYX, false);
    assert.strictEqual(v.back, "Tėvai grąžino šį darbą. Pabaik jį ir pažymėk dar kartą.");
    assert.strictEqual(v.kind, "lesson");
    const given = ts[0].lesson.steps.filter((s) => s.returned_by === "parent");
    assert.strictEqual(given.length, 1);
    assert.strictEqual(given[0].confirm, "parent");
    assert.ok(C.approvalGroups(d.lessons, DAYX).ticked.length >= 1);
    assert.strictEqual(d.stars.passed, false);
  }
  // the other variants never say "parent"
  for (const variant of ["1", "later", "returned", "end", "done", "stars"]) {
    const d = C.mockDay("h", DAYX, variant, now);
    assert.ok(d.lessons.every((l) => l.steps.every((s) => s.returned_by !== "parent")), variant);
  }
});

// ---- VOICE-1: a lesson with voice plays on the plan page ----

const MEDIA = (extra) => ({ media: [Object.assign({
  id: "m1", lesson_id: "a", kind: "narration", title: "a", url: "https://example.supabase.co/storage/v1/object/sign/plan-media/x.mp4?token=t",
  narration: "Ką girdi vaikas.", reason: "Kodėl padaryta.", heard_at: null }, extra || {})] });

test("media: a lesson with an entry shows the button, one without does not", () => {
  const lessons = [
    L("a", "gamta", "lesson", "today", [step("a1", "child", "open")]),
    L("b", "matematika", "lesson", "today", [step("b1", "child", "open")]),
  ];
  const media = C.mediaByLesson(MEDIA());
  const ts = C.dayTasks(lessons, DAYX, 0);
  const lv = (t) => plain(C.listenViews(C.mediaFor(media, t.lesson)));
  eq(lv(ts[0]), [{ id: "m1", url: MEDIA().media[0].url, text: "▶ Klausyk pamoką", heard: false }]);
  eq(lv(ts[1]), []);
  // the button is there whatever the step: the same after the lesson is done
  const doneLesson = L("a", "gamta", "lesson", "today", [step("a1", "child", "ticked")]);
  assert.strictEqual(C.listenViews(C.mediaFor(media, doneLesson)).length, 1);
  // the lesson's id as a number or a string finds it the same way
  assert.ok(C.mediaFor(C.mediaByLesson(MEDIA({ lesson_id: 7 })), { id: 7 }));
});

test("media: a failed or refused plan_media_day is an empty list and leaves the day unchanged", () => {
  const now = Date.parse("2026-12-09T09:00:00Z");
  const day = C.mockDay("h", DAYX, "1", now);
  const before = JSON.stringify(day);
  for (const res of [null, undefined, "x", { error: "auth" }, { error: "http" }, {}, { media: null }, { media: "x" }]) {
    const media = C.mediaByLesson(res);
    eq(media, {}, JSON.stringify(res));
    const ts = C.dayTasks(day.lessons, DAYX, 0);
    ts.forEach((t) => eq(C.listenViews(C.mediaFor(media, t.lesson)), []));
  }
  // with or without recordings, the day, its tasks and their screens are the same
  const withMedia = C.mediaByLesson(C.mockMedia(day.lessons));
  eq(Object.keys(withMedia), ["h1", "h3", "h6", "h7"]);
  assert.strictEqual(JSON.stringify(day), before);
  const ts = C.dayTasks(day.lessons, DAYX, 0);
  eq(ts.map((t) => C.taskView(t, DAYX, false)), plain(C.dayTasks(JSON.parse(before).lessons, DAYX, 0).map((t) => C.taskView(t, DAYX, false))));
  // entries the page cannot use are left out: no id, no lesson, an address that is not https
  for (const bad of [{ id: null }, { lesson_id: null }, { url: "http://example.org/x.mp4" }, { url: "javascript:alert(1)" }, { url: "" }]) {
    eq(C.mediaByLesson(MEDIA(bad)), {}, JSON.stringify(bad));
  }
  assert.strictEqual(C.mediaUrl("mock-media.mp4"), "mock-media.mp4");
  assert.strictEqual(C.mediaUrl("other.mp4"), null);
});

test("media: every recording of a lesson the child is offered, the intros first (brief DAY-2-page)", () => {
  const rec = (id, kind) => MEDIA({ id, kind }).media[0];
  const by = (list) => C.mediaByLesson({ media: list }).a.map((e) => e.id);
  eq(by([rec("i", "intro"), rec("n", "narration"), rec("n2", "narration")]), ["i", "n", "n2"]);
  eq(by([rec("n", "narration"), rec("i", "intro")]), ["i", "n"]);
  eq(by([rec("n", "narration"), rec("i", "intro"), rec("i2", "intro")]), ["i", "i2", "n"]);
  eq(by([rec("i", "intro")]), ["i"]);
  // an unknown kind reads as a narration
  eq(by([rec("x", "weird"), rec("i", "intro")]), ["i", "x"]);
});

test("media: an intro's button says „Naujos temos paaiškinimas“, a narration's „Klausyk pamoką“; both shown, the intro first", () => {
  const list = { media: [MEDIA({ id: "n", kind: "narration" }).media[0], MEDIA({ id: "i", kind: "intro" }).media[0]] };
  const views = plain(C.listenViews(C.mediaFor(C.mediaByLesson(list), { id: "a" })));
  eq(views.map((v) => [v.id, v.text]), [["i", "▶ Naujos temos paaiškinimas"], ["n", "▶ Klausyk pamoką"]]);
  assert.strictEqual(C.LISTEN_INTRO, "▶ Naujos temos paaiškinimas");
  assert.strictEqual(C.LISTEN, "▶ Klausyk pamoką");
  // heard to the end: either reads „✓ Išklausyta · klausyti dar kartą“
  const heard = C.mediaHeard(C.mediaByLesson(list), "i", "2026-12-09T16:40:00Z");
  eq(plain(C.listenViews(heard.a)).map((v) => [v.id, v.text, v.heard]),
    [["i", C.LISTEN_AGAIN, true], ["n", "▶ Klausyk pamoką", false]]);
  // one of them off: only the other one
  const oneOff = { media: [MEDIA({ id: "n", kind: "narration" }).media[0], MEDIA({ id: "i", kind: "intro", off: true }).media[0]] };
  eq(plain(C.listenViews(C.mediaFor(C.mediaByLesson(oneOff), { id: "a" }))).map((v) => v.text), ["▶ Klausyk pamoką"]);
  // nothing, one entry or a list
  eq(C.listenViews(null), []);
  eq(plain(C.listenViews(MEDIA({ kind: "intro" }).media[0])).map((v) => v.text), ["▶ Naujos temos paaiškinimas"]);
});

test("media: the end of the recording calls plan_media_heard once and only once", () => {
  const media = C.mediaByLesson(MEDIA());
  const entry = media.a[0];
  const sent = {};
  let calls = 0;
  const ended = () => { if (C.heardToSend(entry, sent)) calls++; };
  ended(); ended(); ended(); // played to the end three times on this visit
  assert.strictEqual(calls, 1);
  // a recording the server already counts as heard is never sent again
  const heard = C.mediaByLesson(MEDIA({ heard_at: "2026-12-09T16:40:00Z" })).a[0];
  assert.strictEqual(C.heardToSend(heard, {}), false);
  assert.strictEqual(C.heardToSend(null, {}), false);
});

test("media: the heard state changes the button's text", () => {
  const media = C.mediaByLesson(MEDIA());
  const lesson = { id: "a" };
  assert.strictEqual(C.listenViews(C.mediaFor(media, lesson))[0].text, "▶ Klausyk pamoką");
  const after = C.mediaHeard(media, "m1", "2026-12-09T16:40:00Z");
  const lv = C.listenViews(C.mediaFor(after, lesson))[0];
  assert.strictEqual(lv.text, "✓ Išklausyta · klausyti dar kartą");
  assert.strictEqual(lv.heard, true);
  // the old map is not changed, and a second answer keeps the first time
  assert.strictEqual(media.a[0].heard_at, null);
  assert.strictEqual(C.mediaHeard(after, "m1", "2026-12-09T18:00:00Z").a[0].heard_at, "2026-12-09T16:40:00Z");
  // a list (the page's mediaRows) and a single entry work the same
  assert.strictEqual(C.mediaHeard(C.mediaList(MEDIA()), "m1", "2026-12-09T16:40:00Z")[0].heard_at, "2026-12-09T16:40:00Z");
  assert.strictEqual(C.mediaHeard({ x: C.mediaList(MEDIA())[0] }, "m1", "2026-12-09T16:40:00Z").x.heard_at, "2026-12-09T16:40:00Z");
  // from the server: heard_at set reads the same
  assert.strictEqual(C.listenText(C.mediaByLesson(MEDIA({ heard_at: "2026-12-08T10:00:00Z" })).a[0]), C.LISTEN_AGAIN);
});

test("media: the parents' line in both states", () => {
  const not = C.mediaByLesson(MEDIA()).a[0];
  assert.strictEqual(C.heardLine(not), "Pamoka su balsu: dar neišklausyta");
  const t = new Date(2026, 11, 9, 18, 5).toISOString(); // device clock
  const yes = C.mediaByLesson(MEDIA({ heard_at: t })).a[0];
  assert.strictEqual(C.heardLine(yes), "Pamoka su balsu: išklausyta gruodžio 9 d. 18:05");
  assert.strictEqual(C.heardLine(C.mediaByLesson(MEDIA({ heard_at: "not a time" })).a[0]), "Pamoka su balsu: dar neišklausyta");
});

test("media: the „Tekstas“ toggle shows the narration and under it the reason", () => {
  const e = C.mediaByLesson(MEDIA()).a[0];
  eq(C.mediaParentView(e, false), { id: "m1", line: "Pamoka su balsu: dar neišklausyta", toggle: "Tekstas", open: false, narration: "", reason: "", own: "" });
  eq(C.mediaParentView(e, true), { id: "m1", line: "Pamoka su balsu: dar neišklausyta", toggle: "Tekstas", open: true, narration: "Ką girdi vaikas.", reason: "Kodėl padaryta.", own: "" });
  assert.strictEqual(C.mediaParentView(null, true), null);
});

test("media: the parents' view of an intro says it is our explanation, not the teacher's (brief DAY-2-page)", () => {
  const i = C.mediaList(MEDIA({ kind: "intro" }))[0];
  eq(C.mediaParentView(i, true), { id: "m1", line: "Pamoka su balsu: dar neišklausyta", toggle: "Tekstas", open: true,
    narration: "Ką girdi vaikas.", reason: "Kodėl padaryta.", own: "Mūsų paaiškinimas, ne mokytojos." });
  // closed „Tekstas“: the line is still there
  assert.strictEqual(C.mediaParentView(i, false).own, "Mūsų paaiškinimas, ne mokytojos.");
  assert.strictEqual(C.INTRO_OWN, "Mūsų paaiškinimas, ne mokytojos.");
  // on or off alike; a narration never
  assert.strictEqual(C.mediaParentView(C.mediaSetOff([i], "m1", true)[0], true).own, C.INTRO_OWN);
  assert.strictEqual(C.mediaParentView(C.mediaList(MEDIA({ kind: "narration" }))[0], true).own, "");
  // in the page it stands after the reason
  const src = fs.readFileSync(path.join(__dirname, "..", "planas", "plan.js"), "utf8");
  const a = src.indexOf('box.appendChild(el("p", "pmedia-reason", v.reason));');
  const b = src.indexOf('if (v.own) box.appendChild(el("p", "pmedia-own", v.own));');
  assert.ok(a > 0 && b > a);
});

test("media: the parents' line goes on the lesson's first row, or a row of its own", () => {
  const lessons = [
    L("a", "gamta", "lesson", "today", [step("a1", "child", "ticked"), step("a2", "parent", "open")]),
    L("b", "matematika", "lesson", "today", [step("b1", "child", "open")]),
    L("c", "tikyba", "lesson", "today", [step("c1", "child", "open")]),
  ];
  const media = C.mediaByLesson({ media: [MEDIA().media[0], MEDIA({ id: "m3", lesson_id: "c" }).media[0]] });
  const p = plain(C.mediaPlaces(lessons, ["a1", "a2"], media));
  eq(p.rows, { a1: "a" });
  eq(p.alone.map((l) => l.id), ["c"]);
  eq(plain(C.mediaPlaces(lessons, ["a1"], {})), { rows: {}, alone: [] });
});

test("mockDay: the mock has one lesson with voice, its clip next to the page, and a row for the parents", () => {
  const now = Date.parse("2026-12-09T09:00:00Z");
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, DAYX, "1", now);
    const media = C.mediaByLesson(C.mockMedia(d.lessons));
    const ts = C.dayTasks(d.lessons, DAYX, 0);
    const withVoice = ts.filter((t) => C.mediaFor(media, t.lesson));
    eq(withVoice.map((t) => t.id), [who + "1", who + "3"]);
    assert.ok(C.mediaFor(media, withVoice[1].lesson).every((e) => e.url === "mock-media.mp4"));
    // the maths lesson has an intro and a narration: both buttons, the intro first
    eq(plain(C.listenViews(C.mediaFor(media, withVoice[0].lesson))).map((v) => v.text),
      ["▶ Naujos temos paaiškinimas", "▶ Klausyk pamoką"]);
    const g = C.approvalGroups(d.lessons, DAYX);
    const order = g.ticked.concat(g.today, g.earlier).map((r) => r.id);
    eq(Object.values(plain(C.mediaPlaces(d.lessons, order, media).rows)), [who + "1", who + "3"]);
    // the parents see the intro's own line
    const all = C.mediaAllByLesson(C.mockMedia(d.lessons));
    eq(all[who + "1"].map((e) => [e.kind, C.mediaParentView(e, false).own]), [["narration", ""], ["intro", C.INTRO_OWN]]);
  }
  assert.ok(fs.statSync(path.join(__dirname, "..", "planas", C.MOCK_MEDIA_FILE)).size < 20000);
  eq(plain(C.mockMedia([])), { media: [] });
});

// ---- VOICE-4: the parents can switch a lesson's recording off ----

test("media off: the child is not offered a recording that is off, and takes the lesson's other one", () => {
  const lesson = { id: "a" };
  // one recording, off: no „Klausyk“
  const one = C.mediaByLesson(MEDIA({ off: true }));
  eq(one, {});
  eq(C.listenViews(C.mediaFor(one, lesson)), []);
  // two recordings, the first (the narration) off: the intro is offered alone
  const two = { media: [MEDIA({ id: "n", kind: "narration", off: true }).media[0], MEDIA({ id: "i", kind: "intro" }).media[0]] };
  eq(plain(C.listenViews(C.mediaFor(C.mediaByLesson(two), lesson))).map((v) => v.id), ["i"]);
  // both on: both, the intro first (brief DAY-2-page); only `off: true` is off
  const both = { media: [MEDIA({ id: "n", kind: "narration", off: false }).media[0], MEDIA({ id: "i", kind: "intro" }).media[0]] };
  eq(C.mediaByLesson(both).a.map((e) => e.id), ["i", "n"]);
  assert.strictEqual(C.mediaByLesson(MEDIA({ off: "true" })).a[0].id, "m1");
  // after the switch the same list gives the other answer, and the old list is not changed
  const list = C.mediaList(MEDIA());
  const offList = C.mediaSetOff(list, "m1", true);
  eq(C.mediaByLesson(offList), {});
  assert.strictEqual(list[0].off, false);
  assert.strictEqual(C.mediaByLesson(C.mediaSetOff(offList, "m1", false)).a[0].id, "m1");
  // the day's tasks do not change with the switch
  const day = C.mockDay("h", DAYX, "1", Date.parse("2026-12-09T09:00:00Z"));
  const before = JSON.stringify(day);
  C.mediaByLesson(C.mockMedia(day.lessons, "back"));
  assert.strictEqual(JSON.stringify(day), before);
});

test("media off: the parents' view shows every recording, on or off, with the switch", () => {
  const two = { media: [MEDIA({ id: "i", kind: "intro" }).media[0], MEDIA({ id: "n", kind: "narration", off: true }).media[0]] };
  const all = C.mediaAllByLesson(two);
  eq(all.a.map((e) => [e.id, e.off]), [["n", true], ["i", false]]);
  eq(C.mediaAllByLesson(null), {});
  // a lesson whose only recording is off still gets its place in the panel
  const lessons = [L("a", "gamta", "lesson", "today", [step("a1", "child", "ticked")]), L("c", "tikyba", "lesson", "today", [step("c1", "child", "open")])];
  const offOnly = C.mediaAllByLesson({ media: [MEDIA({ off: true }).media[0], MEDIA({ id: "m3", lesson_id: "c", off: true }).media[0]] });
  const p = plain(C.mediaPlaces(lessons, ["a1"], offOnly));
  eq(p.rows, { a1: "a" });
  eq(p.alone.map((l) => l.id), ["c"]);
});

test("media off: the parents' line and button in both states", () => {
  const on = C.mediaList(MEDIA())[0];
  eq(C.mediaSwitch(on), { id: "m1", off: false, text: "Išjungti", to: true });
  assert.strictEqual(C.mediaParentView(on, false).line, "Pamoka su balsu: dar neišklausyta");
  const off = C.mediaSetOff([on], "m1", true)[0];
  eq(C.mediaSwitch(off), { id: "m1", off: true, text: "Įjungti", to: false });
  assert.strictEqual(C.heardLine(off), "Pamoka su balsu: išjungta");
  // „Tekstas“ and the reason work the same on or off
  eq(C.mediaParentView(off, true), { id: "m1", line: "Pamoka su balsu: išjungta", toggle: "Tekstas", open: true, narration: "Ką girdi vaikas.", reason: "Kodėl padaryta.", own: "" });
  // a heard recording that is off reads off; switched on, it reads heard again
  const t = new Date(2026, 11, 9, 18, 5).toISOString();
  const heardOff = C.mediaList(MEDIA({ heard_at: t, off: true }))[0];
  assert.strictEqual(C.heardLine(heardOff), "Pamoka su balsu: išjungta");
  assert.strictEqual(C.heardLine(C.mediaSetOff([heardOff], "m1", false)[0]), "Pamoka su balsu: išklausyta gruodžio 9 d. 18:05");
  assert.strictEqual(C.mediaSwitch(null), null);
});

test("media off: plan_media_set's answer becomes a notice, a failure line or the way back to the code", () => {
  eq(C.mediaSetOutcome({ ok: true, off: true }), { state: "ok", off: true, text: "Įrašas išjungtas." });
  eq(C.mediaSetOutcome({ ok: true, off: false }), { state: "ok", off: false, text: "Įrašas įjungtas." });
  eq(C.mediaSetOutcome({ error: "auth" }), { state: "auth" });
  for (const res of [null, undefined, { error: "none" }, { ok: true }, "x", {}]) {
    eq(C.mediaSetOutcome(res), { state: "failed", text: "Nepavyko. Bandyk dar kartą." }, JSON.stringify(res));
  }
});

test("mock: plan_media_set answers in memory, and mock=back starts with the recording off", () => {
  const now = Date.parse("2026-12-09T09:00:00Z");
  const d = C.mockDay("h", DAYX, "1", now);
  const m = C.mockMedia(d.lessons, "1");
  const h3 = (r) => r.media.find((x) => x.id === "m-h3");
  assert.strictEqual(h3(m).off, false);
  const offs = {};
  eq(plain(C.mockMediaSet(m, offs, { p_token: "mock", p_media: "m-h3", p_off: true })), { ok: true, off: true });
  eq(plain(offs), { "m-h3": true });
  eq(plain(C.mockMediaSet(m, offs, { p_token: "mock", p_media: "m-h3", p_off: false })), { ok: true, off: false });
  eq(plain(C.mockMediaSet(m, offs, { p_token: "mock", p_media: "nope", p_off: true })), { error: "none" });
  eq(plain(C.mockMediaSet(m, offs, { p_token: "mock", p_media: "m-h3", p_off: null })), { error: "none" });
  eq(plain(offs), { "m-h3": false });
  // mock=back: the same recording, off from the start; the child is not offered it
  const b = C.mockDay("h", DAYX, "back", now);
  const mb = C.mockMedia(b.lessons, "back");
  assert.strictEqual(h3(mb).off, true);
  eq(Object.keys(C.mediaByLesson(mb)), ["h1", "h6", "h7"]);
  eq(Object.keys(C.mediaAllByLesson(mb)), ["h1", "h3", "h6", "h7"]);
});

// ---- VOICE-7 (the parents' part) ----

const REC = (id, extra) => MEDIA(Object.assign({ id, lesson_id: "l-" + id, title: "Įrašas " + id }, extra || {})).media[0];
const HEARD = "2026-12-10T15:30:00Z";

test("voice: the parents' play path cannot reach plan_media_heard", () => {
  // the end of a recording counts as heard on the child's task screen only
  // (the child's list of VOICE-7 is gone)
  assert.strictEqual(C.endOf("task"), "heard");
  for (const w of ["parents", "list", "", null, undefined, "x"]) assert.strictEqual(C.endOf(w), null, String(w));
  // the parents' button: the same words on or off
  eq(C.parentListen(C.mediaList(MEDIA())[0], false), { id: "m1", text: "▶ Klausyti", playing: false });
  eq(C.parentListen(C.mediaList(MEDIA({ off: true }))[0], true), { id: "m1", text: "▶ Klausyti", playing: true });
  assert.strictEqual(C.parentListen(null), null);
  // in the page: plan_media_heard is called only from onEnded; onEnded only
  // from an "ended" listener that is added when endOf(where) says "heard";
  // and the parents' press makes its player with where = "parents"
  const src = fs.readFileSync(path.join(__dirname, "..", "planas", "plan.js"), "utf8");
  const body = (name) => {
    const i = src.indexOf("function " + name + "(");
    assert.ok(i >= 0, name);
    const j = src.indexOf("\n  }\n", i);
    return src.slice(i, j);
  };
  const calls = src.split('call("plan_media_heard"').length - 1;
  assert.strictEqual(calls, 1);
  assert.ok(body("onEnded").includes('call("plan_media_heard"'));
  const uses = src.split("onEnded(").length - 1; // the definition and one use
  assert.strictEqual(uses, 2);
  assert.ok(body("makePlayer").includes('if (C.endOf(where) === "heard") video.addEventListener("ended", function () { onEnded(entry.id); });'));
  const parents = body("onParentListen");
  assert.ok(parents.includes('makePlayer(entry, "parents")'));
  for (const bad of ["onEnded", "plan_media_heard", "heardToSend", "onListen"]) assert.ok(!parents.includes(bad), bad);
  assert.ok(!body("mediaBlock").includes("onListen("));
  // the parents' player keeps playing through any render of the view: no
  // render "of its own" any more, and the view stops it only when it is
  // closed or the recording's row is gone
  assert.ok(src.includes("function renderParents() {"));
  assert.ok(!src.includes("renderParents(true)"));
  const rp = body("renderParents");
  assert.ok(rp.includes('if (S.player && S.player.where === "parents" && (!S.panelOpen || !S.data)) stopPlayer();'));
  assert.ok(rp.includes('if (S.player && S.player.where === "parents" && !parentsPlayerPut) stopPlayer();'));
  assert.strictEqual(rp.split("stopPlayer()").length - 1, 2);
});

// ---- a recording lives in its lesson (brief UNIFY-4-recording-in-lesson) ----

// a recording on lesson `lesson_id` as the page keeps it (mediaByLesson)
const VMEDIA = (list) => C.mediaByLesson({ media: list.map((x) => REC(x.id || "m-" + x.lesson_id, x)) });
const VDAY = () => [
  L("t1", "matematika", "lesson", "today", [step("t1a", "child", "open")]),
  L("t2", "gamta", "lesson", "today", [step("t2a", "child", "open")]),
  L("v1", "tikyba", "lesson", "later", [step("v1a", "child", "open")]),     // old, with a recording
  L("o1", "lietuviu", "lesson", "later", [step("o1a", "child", "open")]),   // old, without
  L("o2", "daile", "lesson", "later", [step("o2a", "child", "open")]),      // old, without
];

test("dayTasks: a recording puts no old lesson on the path; it is old work like any other (brief DAY-2-page)", () => {
  const ls = VDAY();
  assert.strictEqual(C.voiceHeld, undefined);
  assert.strictEqual(C.oldPlace, undefined);
  // not heard, heard today, heard earlier, off: the same path, no old task
  for (const list of [[{ lesson_id: "v1" }], [{ lesson_id: "v1", heard_at: at(DAYX) }], [{ lesson_id: "v1", heard_at: at("2026-12-08") }],
    [{ lesson_id: "v1", off: true }], []]) {
    const media = VMEDIA(list);
    const ts = C.dayTasks(ls, DAYX, 0, {}, media); // a fifth argument changes nothing
    eq(ids(ts), ["t1", "t2"], JSON.stringify(list));
    assert.ok(ts.every((t) => !("voice" in t)));
    assert.strictEqual(C.finIndex(ts), 2);
    // the end screen comes once the day's own are done, whatever the recording
    const done2 = ls.map((l) => l.lane === "today" ? Object.assign({}, l, { steps: l.steps.map((x) => done(x.id, DAYX)) }) : l);
    assert.strictEqual(C.currentTask(C.dayTasks(done2, DAYX, 0, {}, media), {}), -1);
  }
  // the end screen offers it in pool order (Lithuanian first, then the rest in the server's order)
  const media = VMEDIA([{ lesson_id: "v1" }]);
  let ts = C.dayTasks(ls, DAYX, 0, {});
  assert.strictEqual(C.nextOld(ls, ts).id, "o1");
  assert.strictEqual(C.extraAfterPress(0, ts), 1);
  ts = C.dayTasks(ls, DAYX, 2, {});
  eq(ids(ts), ["t1", "t2", "o1", "v1"]);
  eq(ts.map((t) => [t.old, t.returned]), [[false, false], [false, false], [true, false], [true, false]]);
  assert.strictEqual(C.finIndex(ts), 2); // after the day's star, like any old task
  // its stop carries 🎧 while it is not heard, and „Iš anksčiau“
  eq(plain(C.stopInfo(ts[3], "next", media)), { opens: true, name: "Tikyba", sub: "Iš anksčiau · v1", voice: true,
    label: "Tikyba, su įrašu, Iš anksčiau · v1, atidaryti užduotį" });
  assert.strictEqual(C.nextOld(ls, ts).id, "o2");
  // the builder put it on the day (lane today): it is the day's own, with its recording
  const own = ls.map((l) => l.id === "v1" ? Object.assign({}, l, { lane: "today" }) : l);
  ts = C.dayTasks(own, DAYX, 0, {});
  eq(ids(ts), ["t1", "t2", "v1"]);
  assert.strictEqual(C.finIndex(ts), 3);
  eq(plain(C.listenViews(C.mediaFor(media, ts[2].lesson))).map((v) => v.text), ["▶ Klausyk pamoką"]);
  // the page no longer passes the recordings to dayTasks
  const src = fs.readFileSync(path.join(__dirname, "..", "planas", "plan.js"), "utf8");
  assert.ok(src.includes("C.dayTasks(lessons(), P.day, S.extra, S.putOff)"));
  assert.ok(!src.includes("S.putOff, S.media"));
});

test("stopInfo: 🎧 before the second line of a stop whose recording is not heard, „su įrašu“ for a screen reader", () => {
  const ls = VDAY();
  const media = VMEDIA([{ lesson_id: "v1" }, { lesson_id: "t2" }, { lesson_id: "o1", heard_at: at(DAYX) }]);
  const ts = C.dayTasks(ls, DAYX, 0, {}, media);
  const info = (id, st) => plain(C.stopInfo(ts.find((t) => t.id === id) || { id, lesson: ls.find((l) => l.id === id), old: true }, st || "next", media));
  // today's lesson with a recording too
  eq(info("t2"), { opens: true, name: "Gamtos mokslai", sub: "t2", voice: true, label: "Gamtos mokslai, su įrašu, t2, atidaryti užduotį" });
  eq(info("v1"), { opens: true, name: "Tikyba", sub: "Iš anksčiau · v1", voice: true, label: "Tikyba, su įrašu, Iš anksčiau · v1, atidaryti užduotį" });
  // no recording, or heard: no mark
  eq(info("t1").voice, false);
  eq(info("t1").label, "Matematika, t1, atidaryti užduotį");
  eq(info("o1").voice, false);
  // a recording that is off is not in the page's media
  eq(plain(C.stopInfo(ts[1], "next", VMEDIA([{ lesson_id: "t2", off: true }]))).voice, false);
  // no media at all: as before
  eq(plain(C.stopInfo(ts[1], "next")), { opens: true, name: "Gamtos mokslai", sub: "t2", voice: false, label: "Gamtos mokslai, t2, atidaryti užduotį" });
  // done: no button, the mark is still there while the recording is not heard
  eq(info("t2", "done"), { opens: false, name: "Gamtos mokslai", sub: "t2", voice: true, label: "" });
  assert.strictEqual(C.VOICE_SIGN, "🎧");
  assert.strictEqual(C.VOICE_MARK, "su įrašu");
});

test("no list left: the child's „Pamokos su balsu“ row and screen are gone", () => {
  for (const name of ["voiceList", "voiceRowText", "voiceItem", "VOICE_TITLE"]) assert.strictEqual(C[name], undefined, name);
  const src = fs.readFileSync(path.join(__dirname, "..", "planas", "plan.js"), "utf8");
  for (const bad of ["voiceRow", "voiceScreen", 'go("voice")', '"voice"', "dvoice", '"list"']) assert.ok(!src.includes(bad), bad);
  // the mark on the path is there, hidden from screen readers, with its words
  assert.ok(src.includes('sub.appendChild(hidden(el("span", "dmark-voice", C.VOICE_SIGN)));'));
  assert.ok(src.includes('sub.appendChild(el("span", "sr-only", C.VOICE_MARK + ", "));'));
  // the path's marks use the recordings the child is offered
  assert.ok(src.includes("C.stopInfo(t, st, S.media)"));
  const css = fs.readFileSync(path.join(__dirname, "..", "planas", "plan.css"), "utf8");
  assert.ok(!css.includes("dvoice"));
});

test("mock: an intro and a narration on the maths lesson, a narration on nature and on two old ones; none on the path because of it", () => {
  const now = Date.parse("2026-12-09T09:00:00Z");
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, DAYX, "1", now);
    const m = C.mockMedia(d.lessons, "1", DAYX);
    eq(m.media.map((x) => [x.lesson_id, x.kind, x.off, !!x.heard_at]), [
      [who + "1", "intro", false, false], [who + "1", "narration", false, false], [who + "3", "narration", false, false],
      [who + "6", "narration", false, false], [who + "7", "narration", false, true]]);
    eq(m.media.map((x) => x.id), ["i-" + who + "1", "m-" + who + "1", "m-" + who + "3", "m-" + who + "6", "m-" + who + "7"]);
    const lane = (id) => C.laneOf(d.lessons.find((l) => l.id === id));
    assert.strictEqual(lane(who + "1"), "today");
    assert.strictEqual(lane(who + "3"), "today");
    assert.strictEqual(lane(who + "6"), "later");
    assert.strictEqual(lane(who + "7"), "later");
    assert.strictEqual(m.media[4].heard_at, "2026-12-08T15:30:00Z");
    // made up: the mock's own clip, nothing from outside
    assert.ok(m.media.every((x) => x.url === C.MOCK_MEDIA_FILE));
    // the day's own only; the old ones wait in the pool
    const media = C.mediaByLesson(m);
    const ts = C.dayTasks(d.lessons, DAYX, 0, {});
    eq(ids(ts), [who + "1", who + "2", who + "3", who + "4", who + "5"]);
    assert.strictEqual(C.finIndex(ts), 5);
    eq(ts.map((t) => C.stopInfo(t, "next", media).voice), [true, false, true, false, false]);
    assert.strictEqual(C.nextOld(d.lessons, ts).id, who + "9");
  }
  // mock=back: the nature lesson's is off: no mark there
  const b = C.mockDay("h", DAYX, "back", now);
  const mb = C.mediaByLesson(C.mockMedia(b.lessons, "back", DAYX));
  eq(Object.keys(mb), ["h1", "h6", "h7"]);
  const tb = C.dayTasks(b.lessons, DAYX, 0, {});
  assert.ok(!ids(tb).includes("h6"));
  assert.strictEqual(C.stopInfo(tb.find((t) => t.id === "h3"), "next", mb).voice, false);
  eq(Object.keys(C.mediaAllByLesson(C.mockMedia(b.lessons, "back", DAYX))), ["h1", "h3", "h6", "h7"]);
  eq(plain(C.mockMedia([], "1", DAYX)), { media: [] });
});

test("stopInfo: 🎧 while any recording of the lesson is not heard", () => {
  const l = { id: "a", subject: "matematika", title: "x" };
  const t = { id: "a", lesson: l, old: false };
  const rec = (id, kind, heard) => MEDIA({ id, kind, heard_at: heard ? "2026-12-09T10:00:00Z" : null }).media[0];
  const v = (list) => C.stopInfo(t, "next", C.mediaByLesson({ media: list })).voice;
  assert.strictEqual(v([rec("i", "intro", true), rec("n", "narration", false)]), true);
  assert.strictEqual(v([rec("i", "intro", false), rec("n", "narration", true)]), true);
  assert.strictEqual(v([rec("i", "intro", true), rec("n", "narration", true)]), false);
});

// ---- a finished set marks its plan stop (brief UNIFY-1-trainer-link) ----

const TLINK = { label: "Treniruotė", url: "https://example.org/t", kind: "other" };
const trainerStep = (id, state, extra) => step(id, "auto", state, Object.assign({ kind: "trainer", points: 5 }, extra || {}));

test("stepsToTick: a trainer step is never ticked; every other open step is, auto ones too", () => {
  // a trainer step alone
  eq(plain(C.stepsToTick(L("t", "matematika", "trainer", "today", [trainerStep("t1", "open")]))), []);
  // a trainer step beside other steps
  eq(plain(C.stepsToTick(L("t", "matematika", "trainer", "today", [
    trainerStep("t1", "open"), step("t2", "child", "open"), trainerStep("t3", "ticked"), step("t4", "auto", "open")]))), ["t2", "t4"]);
  // hand-in and Eduka auto steps are still ticked
  const H = { hand_in: { where: "Classroom", due: "2026-12-10", state: "open" } };
  eq(plain(C.stepsToTick(L("h", "lietuviu", "homework", "today", [
    step("h1", "parent", "open"), step("h2", "auto", "open", { kind: "hand_in" })], H))), ["h1", "h2"]);
  eq(plain(C.stepsToTick(L("e", "lietuviu", "lesson", "today", [step("e1", "auto", "open", { kind: "eduka" })], { source: "eduka" }))), ["e1"]);
  // the mock's day: only the trainer card loses its tick
  const d = C.mockDay("h", DAYX, "1", Date.parse("2026-12-09T09:00:00Z"));
  for (const l of d.lessons) {
    const want = l.steps.filter((s) => s.state === "open" && s.kind !== "trainer").map((s) => s.id);
    eq(plain(C.stepsToTick(l)), plain(want), l.id);
  }
  eq(plain(C.stepsToTick(d.lessons.find((l) => l.kind === "trainer"))), []);
});

test("taskView: a trainer task opens the trainer, never „Padariau“, and says the stop marks itself", () => {
  const v = (lesson, opened) => C.taskView({ id: lesson.id, lesson, old: false, returned: false }, DAYX, opened);
  const open = { act: "open", text: "Pradėti", url: TLINK.url };
  const tr = L("t", "matematika", "trainer", "today", [trainerStep("t1", "open")], { links: [TLINK] });
  // not opened yet: the button, no line
  let x = v(tr, false);
  eq(plain(x.main), open);
  assert.strictEqual(x.second, null);
  assert.strictEqual(x.wait, "");
  assert.strictEqual(x.titleUrl, TLINK.url);
  // opened on this visit, the step still open: the same button and the line
  x = v(tr, true);
  eq(plain(x.main), open);
  assert.strictEqual(x.wait, "Kai baigsi užduotis, sustojimas pasižymės pats.");
  assert.strictEqual(x.wait, C.TRAINER_WAIT);
  // opened, and the step was marked by the result (or ticked before): no line
  for (const st of ["auto_done", "ticked", "approved"]) {
    x = v(L("t", "matematika", "trainer", "today", [trainerStep("t1", st)], { links: [TLINK] }), true);
    eq(plain(x.main), open, st);
    assert.strictEqual(x.wait, "", st);
  }
  // no link: the title and the line, no button
  x = v(L("t", "matematika", "trainer", "today", [trainerStep("t1", "open")]), false);
  assert.strictEqual(x.main, null);
  assert.strictEqual(x.second, null);
  assert.strictEqual(x.titleUrl, null);
  assert.strictEqual(x.wait, C.TRAINER_WAIT);
  // never a done act, opened or not, on every mock trainer
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, DAYX, "1", Date.parse("2026-12-09T09:00:00Z"));
    for (const t of C.dayTasks(d.lessons, DAYX, 0).filter((t) => C.taskKind(t.lesson) === "trainer")) {
      for (const opened of [false, true]) {
        const y = C.taskView(t, DAYX, opened);
        assert.notStrictEqual(y.main && y.main.act, "done");
        assert.strictEqual(y.second, null);
      }
    }
  }
});

test("taskView: a lesson, a hand-in and an Eduka task have no trainer line", () => {
  const v = (lesson, opened) => C.taskView({ id: lesson.id, lesson, old: false, returned: false }, DAYX, opened);
  const post = { label: "Įrašas", url: "https://example.org/post", kind: "post" };
  const S1 = [step("s1", "child", "open"), step("s2", "parent", "open")];
  const lesson = L("l", "matematika", "lesson", "today", S1, { links: [post] });
  eq(plain(v(lesson, false).main), { act: "open", text: "Atidaryti pamoką", url: post.url });
  eq(plain(v(lesson, true).main), { act: "done", text: "Padariau" });
  const H = { hand_in: { where: "Classroom", due: "2026-12-10", state: "open" } };
  const hand = L("h", "lietuviu", "homework", "today", [step("h1", "auto", "open", { kind: "hand_in" })], Object.assign({ links: [post] }, H));
  eq(plain(v(hand, false).main), { act: "open", text: "Atidaryti Classroom", url: post.url });
  eq(plain(v(hand, true).main), { act: "done", text: "Įkėliau" });
  assert.strictEqual(v(hand, true).skip, null);
  const ed = L("e", "lietuviu", "lesson", "today", [step("e1", "auto", "open", { kind: "eduka" })], { source: "eduka", links: [post] });
  eq(plain(v(ed, false).main), { act: "open", text: "Pradėti", url: post.url });
  eq(plain(v(ed, true).main), { act: "done", text: "Padariau" });
  for (const l of [lesson, hand, ed]) for (const o of [false, true]) assert.strictEqual(v(l, o).wait, "", l.id);
});

test("finishedByRead: a trainer task on screen that the re-read shows done moves on with its points", () => {
  const day = (state, extra) => ({ lessons: [
    L("t", "matematika", "trainer", "today", [trainerStep("t1", state)], { links: [TLINK] }),
    L("a", "matematika", "lesson", "today", [step("a1", "child", "open", { points: 2 })]),
  ].concat(extra || []) });
  assert.strictEqual(C.finishedByRead(day("open"), day("auto_done"), "t"), 5);
  assert.strictEqual(C.finishedByRead(day("open"), day("open"), "t"), null);
  // already done before (ticked before this change, or marked earlier): nothing to move on
  assert.strictEqual(C.finishedByRead(day("ticked"), day("auto_done"), "t"), null);
  assert.strictEqual(C.finishedByRead(day("auto_done"), day("auto_done"), "t"), null);
  // only a trainer task: another task that changed on the server is left as it is
  const before = day("open"), after = day("open");
  after.lessons[1] = L("a", "matematika", "lesson", "today", [step("a1", "child", "approved", { points: 2 })]);
  assert.strictEqual(C.finishedByRead(before, after, "a"), null);
  // a task that is gone, or no day yet
  assert.strictEqual(C.finishedByRead(day("open"), { lessons: [] }, "t"), null);
  assert.strictEqual(C.finishedByRead(null, day("auto_done"), "t"), null);
});

test("the mock's re-read: a trainer stop whose link was opened comes back auto_done", () => {
  const now = Date.parse("2026-12-09T09:00:00Z");
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, DAYX, "1", now);
    const tr = d.lessons.find((l) => l.kind === "trainer");
    const others = JSON.stringify(d.lessons.filter((l) => l !== tr));
    // nothing opened: nothing changes
    assert.strictEqual(C.mockTrainerDone(d.lessons, {}), 0);
    assert.strictEqual(tr.steps[0].state, "open");
    // another task opened: nothing changes
    assert.strictEqual(C.mockTrainerDone(d.lessons, { [who + "1"]: true }), 0);
    // the trainer's link opened: its step is auto_done, the rest as it was
    const before = { lessons: JSON.parse(JSON.stringify(d.lessons)) };
    const pathBefore = C.taskStates(C.dayTasks(d.lessons, DAYX, 0), {});
    assert.strictEqual(C.mockTrainerDone(d.lessons, { [tr.id]: true }), 1);
    eq(tr.steps.map((s) => s.state), ["auto_done"]);
    assert.strictEqual(tr.steps[0].ticked_at, null);
    assert.strictEqual(JSON.stringify(d.lessons.filter((l) => l !== tr)), others);
    // the path shows the stop done, the child moves on, its points count
    const ts = C.dayTasks(d.lessons, DAYX, 0);
    const i = ts.findIndex((t) => t.id === tr.id);
    assert.strictEqual(pathBefore[i], "next");
    assert.strictEqual(C.taskStates(ts, {})[i], "done");
    assert.strictEqual(C.stopInfo(ts[i], "done").opens, false);
    assert.notStrictEqual(ts[C.currentTask(ts, {})].id, tr.id);
    assert.strictEqual(C.starsOf({ lessons: d.lessons }).today, C.starsOf(before).today + 5);
    assert.strictEqual(C.finishedByRead(before, { lessons: d.lessons }, tr.id), 5);
    // a second re-read changes nothing more
    assert.strictEqual(C.mockTrainerDone(d.lessons, { [tr.id]: true }), 0);
  }
  // a ticked trainer step (from before) also becomes auto_done, ticked_at kept
  const t = [L("t", "matematika", "trainer", "today", [trainerStep("t1", "ticked", { ticked_at: "2026-12-09T08:00:00Z" })])];
  assert.strictEqual(C.mockTrainerDone(t, { t: true }), 1);
  assert.strictEqual(t[0].steps[0].state, "auto_done");
  assert.strictEqual(t[0].steps[0].ticked_at, "2026-12-09T08:00:00Z");
});

// ---- UNIFY-2-task-buttons: „Padariau“ always there, a hand-in's „Ne šiandien“ as a link ----

test("taskView: each task kind, opened and not opened, with and without links", () => {
  const v = (lesson, opened) => C.taskView({ id: lesson.id, lesson, old: false, returned: false }, DAYX, opened);
  const post = { label: "Įrašas", url: "https://example.org/post", kind: "post" };
  const vid = { label: "Vaizdo pamoka", url: "https://example.org/v", kind: "video" };
  const S1 = [step("s1", "child", "open"), step("s2", "parent", "open")];
  const H = { hand_in: { where: "Classroom", due: "2026-12-10", state: "open" } };
  const HS = [step("h1", "auto", "open", { kind: "hand_in" })];
  const ES = [step("e1", "auto", "open", { kind: "eduka" })];
  const view = (x) => plain({ main: x.main, second: x.second, skip: x.skip, again: x.again });
  const done = { act: "done", text: "Padariau" };
  const upl = { act: "done", text: "Įkėliau" };
  const skip = { act: "skip", text: "Ne šiandien" };
  const cases = [
    // [name, lesson, not opened, opened]
    ["lesson with links", L("l", "matematika", "lesson", "today", S1, { links: [vid, post] }),
      { main: { act: "open", text: "Atidaryti pamoką", url: post.url }, second: done, skip: null, again: null },
      { main: done, second: null, skip: null, again: post.url }],
    ["lesson, one link", L("l", "matematika", "lesson", "today", S1, { links: [vid] }),
      { main: { act: "open", text: "Atidaryti pamoką", url: vid.url }, second: done, skip: null, again: null },
      { main: done, second: null, skip: null, again: vid.url }],
    ["lesson, no link", L("l", "matematika", "lesson", "today", S1),
      { main: done, second: null, skip: null, again: null },
      { main: done, second: null, skip: null, again: null }],
    ["hand-in with links", L("h", "lietuviu", "homework", "today", HS, Object.assign({ links: [vid, post] }, H)),
      { main: { act: "open", text: "Atidaryti Classroom", url: post.url }, second: upl, skip: null, again: null },
      { main: upl, second: null, skip: null, again: post.url }],
    ["hand-in, no link", L("h", "lietuviu", "homework", "today", HS, H),
      { main: { act: "open", text: "Atidaryti Classroom", url: C.CLASSROOM_TODO }, second: upl, skip: null, again: null },
      { main: upl, second: null, skip: null, again: C.CLASSROOM_TODO }],
    ["hand-in, not a main subject", L("h", "gamta", "homework", "today", HS, Object.assign({ links: [post] }, H)),
      { main: { act: "open", text: "Atidaryti Classroom", url: post.url }, second: upl, skip: skip, again: null },
      { main: upl, second: null, skip: skip, again: post.url }],
    ["lesson, not a main subject", L("l", "gamta", "lesson", "today", S1, { links: [post] }),
      { main: { act: "open", text: "Atidaryti pamoką", url: post.url }, second: done, skip: skip, again: null },
      { main: done, second: null, skip: skip, again: post.url }],
    ["eduka", L("e", "lietuviu", "lesson", "today", ES, { source: "eduka", links: [vid] }),
      { main: { act: "open", text: "Pradėti", url: vid.url }, second: done, skip: null, again: null },
      { main: done, second: null, skip: null, again: vid.url }],
    ["eduka, no link", L("e", "lietuviu", "lesson", "today", ES, { source: "eduka" }),
      { main: done, second: null, skip: null, again: null },
      { main: done, second: null, skip: null, again: null }],
  ];
  for (const [name, lesson, before, after] of cases) {
    eq(view(v(lesson, false)), before, name + " not opened");
    eq(view(v(lesson, true)), after, name + " opened");
  }
  // „Ne šiandien“ is never a button beside the main one, and only a task of a
  // subject that is not main has it (SKIP-1)
  for (const [name, lesson] of cases) for (const o of [false, true]) {
    const x = v(lesson, o);
    assert.notStrictEqual(x.main && x.main.act, "skip", name);
    assert.notStrictEqual(x.second && x.second.act, "skip", name);
    assert.strictEqual(!!x.skip, !["lietuviu", "matematika", "anglu"].includes(lesson.subject), name);
  }
});

test("taskView: a trainer task is unchanged — no „Padariau“, no „Ne šiandien“, no „Atidaryti dar kartą“", () => {
  const v = (lesson, opened) => C.taskView({ id: lesson.id, lesson, old: false, returned: false }, DAYX, opened);
  for (const lesson of [
    L("t", "matematika", "trainer", "today", [trainerStep("t1", "open")], { links: [TLINK] }),
    L("t", "matematika", "trainer", "today", [trainerStep("t1", "open")]),
  ]) {
    for (const o of [false, true]) {
      const x = v(lesson, o);
      assert.strictEqual(x.second, null);
      assert.strictEqual(x.skip, null);
      assert.strictEqual(x.again, null);
      assert.notStrictEqual(x.main && x.main.act, "done");
    }
  }
});

test("taskView: the mock day holds a lesson with two links, a hand-in, an Eduka task and a task with no link", () => {
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, DAYX, "1", Date.parse("2026-12-09T09:00:00Z"));
    const ts = C.dayTasks(d.lessons, DAYX, 0);
    const kinds = ts.map((t) => [C.taskKind(t.lesson), C.safeLinks(t.lesson.links).length]);
    assert.ok(kinds.some(([k, n]) => k === "lesson" && n >= 2), who);
    assert.ok(kinds.some(([k]) => k === "handin"), who);
    assert.ok(kinds.some(([k]) => k === "eduka"), who);
    assert.ok(kinds.some(([k, n]) => k !== "trainer" && n === 0), who);
    // every task that is not a trainer can be marked done before any link was opened
    for (const t of ts) {
      if (C.taskKind(t.lesson) === "trainer") continue;
      const x = C.taskView(t, DAYX, false);
      assert.ok((x.main && x.main.act === "done") || (x.second && x.second.act === "done"), t.id);
    }
  }
});

// ---- the plan page follows the fixed day (brief DAY-2-page) ----

const local = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi || 0); // the device's clock

test("notRefreshedToday: today's plan, from 08:00, last refreshed on an earlier date", () => {
  const eve = local(2026, 12, 8, 20).toISOString();
  const morning = local(2026, 12, 9, 6, 30).toISOString();
  // from 08:00 on the viewed day that is today: an evening build is not today's refresh
  assert.strictEqual(C.notRefreshedToday(eve, local(2026, 12, 9, 8, 0), "2026-12-09"), true);
  assert.strictEqual(C.notRefreshedToday(eve, local(2026, 12, 9, 13, 0), "2026-12-09"), true);
  assert.strictEqual(C.notRefreshedToday(eve, local(2026, 12, 9, 23, 59).getTime(), "2026-12-09"), true); // milliseconds too
  // before 08:00: nothing yet
  assert.strictEqual(C.notRefreshedToday(eve, local(2026, 12, 9, 7, 59), "2026-12-09"), false);
  // refreshed this morning
  assert.strictEqual(C.notRefreshedToday(morning, local(2026, 12, 9, 9, 0), "2026-12-09"), false);
  // another viewed day (yesterday's or tomorrow's plan): never
  assert.strictEqual(C.notRefreshedToday(eve, local(2026, 12, 9, 9, 0), "2026-12-08"), false);
  assert.strictEqual(C.notRefreshedToday(eve, local(2026, 12, 9, 9, 0), "2026-12-10"), false);
  assert.strictEqual(C.notRefreshedToday(eve, local(2026, 12, 9, 9, 0)), false);
  // much older: still true (the 36-hour notice is the other line)
  assert.strictEqual(C.notRefreshedToday(local(2026, 12, 6, 20).toISOString(), local(2026, 12, 9, 9, 0), "2026-12-09"), true);
  // nothing known
  for (const bad of [null, undefined, "", "not a time"]) {
    assert.strictEqual(C.notRefreshedToday(bad, local(2026, 12, 9, 9, 0), "2026-12-09"), false, String(bad));
  }
  assert.strictEqual(C.notRefreshedToday(eve, NaN, "2026-12-09"), false);
  assert.strictEqual(C.NOT_REFRESHED_PARENTS, "Planas šiandien dar neatnaujintas, rodoma vakar sudaryta diena.");
});

test("endLine: why there is no old task to offer, in the button's place", () => {
  assert.strictEqual(C.endLine(null, 0, false), "Daugiau užduočių šiandien nėra. Gali ilsėtis!");
  assert.strictEqual(C.endLine(null, 0, true), "Planas šiandien dar neatnaujintas. Papildomos užduotys atsiras vėliau.");
  // an old task to offer: the button, no line
  assert.strictEqual(C.endLine({ id: "x" }, 0, false), "");
  assert.strictEqual(C.endLine({ id: "x" }, 0, true), "");
  // tasks put off: their list is there, nothing is added
  assert.strictEqual(C.endLine(null, 2, false), "");
  assert.strictEqual(C.endLine(null, 1, true), "");
});

test("the end screen: the line when nextOld gives nothing, the way back to the path", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "planas", "plan.js"), "utf8");
  const body = (name) => {
    const i = src.indexOf("function " + name + "(");
    assert.ok(i >= 0, name);
    return src.slice(i, src.indexOf("\n  }\n", i));
  };
  const end = body("endScreen");
  assert.ok(end.includes("C.endLine(nx, skipped.length, C.notRefreshedToday(S.data.updated_at, new Date(), P.day))"));
  assert.ok(end.includes('el("p", "dend", why)'));
  // „Grįžti į dieną“: a quiet link to the day's path
  assert.strictEqual(C.BACK_TO_DAY, "Grįžti į dieną");
  assert.ok(end.includes('el("button", "qskip", C.BACK_TO_DAY)'));
  assert.ok(end.includes('go("path", null)'));
  // the path is drawn even when nothing is left, and its button leads back to the end
  assert.ok(body("renderDay").includes('if (C.currentTask(ts, skippedNow()) < 0 && S.screen !== "path") endScreen(box, ts);'));
  assert.ok(body("planScreen").includes('if (cur >= 0) go("task", ts[cur].id); else go("plan", null);'));
  // the parents' line, and nothing on the child's screens
  assert.ok(body("renderParents").includes("C.notRefreshedToday(S.data.updated_at, new Date(), P.day)"));
  assert.ok(body("renderParents").includes("C.NOT_REFRESHED_PARENTS"));
  assert.ok(!body("renderNotices").includes("notRefreshedToday"));
  assert.ok(!body("planScreen").includes("notRefreshedToday"));
  const html = fs.readFileSync(path.join(__dirname, "..", "planas", "index.html"), "utf8");
  assert.ok(html.includes('<p id="parents-fresh" class="msg calm" hidden></p>'));
  // the 36-hour notice stays
  assert.ok(body("renderNotices").includes("C.isStale(S.data.updated_at, Date.now())"));
});

test("mock=yesterday: the day and the pool done, the plan built the evening before", () => {
  const now = local(2026, 12, 9, 9, 30);
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, "2026-12-09", "yesterday", now.getTime());
    assert.strictEqual(d.updated_at, local(2026, 12, 8, 20).toISOString());
    const ts = C.dayTasks(d.lessons, "2026-12-09", 0, {});
    assert.strictEqual(C.currentTask(ts, {}), -1);
    const nx = C.nextOld(d.lessons, ts);
    assert.strictEqual(nx, null);
    const nr = C.notRefreshedToday(d.updated_at, now, "2026-12-09");
    assert.strictEqual(nr, true);
    assert.strictEqual(C.endLine(nx, 0, nr), "Planas šiandien dar neatnaujintas. Papildomos užduotys atsiras vėliau.");
    // not stale: only the new line
    assert.strictEqual(C.isStale(d.updated_at, now.getTime()), false);
    // mock=done: refreshed two hours ago, the calm rest line
    const dd = C.mockDay(who, "2026-12-09", "done", now.getTime());
    const tsd = C.dayTasks(dd.lessons, "2026-12-09", 0, {});
    assert.strictEqual(C.notRefreshedToday(dd.updated_at, now, "2026-12-09"), false);
    assert.strictEqual(C.endLine(C.nextOld(dd.lessons, tsd), 0, false), "Daugiau užduočių šiandien nėra. Gali ilsėtis!");
  }
});

// ---- the parents' overview (brief PROGRESS-1-overview) ----

test("tabOf: the two tabs of the parents' view and their hashes", () => {
  assert.strictEqual(C.tabOf("#apzvalga"), "overview");
  assert.strictEqual(C.tabOf("#patvirtinti"), "approve");
  for (const h of ["", "#", "#setup", "#Apzvalga", null, undefined]) assert.strictEqual(C.tabOf(h), null, String(h));
  // the switch between the children keeps the tab
  assert.strictEqual(C.switchUrl("?who=h&mock=1", "#apzvalga", "l"), "?who=l&mock=1#apzvalga");
});

test("week goals: one constant, H 150/150/60/90 and L 90/120/45/45", () => {
  assert.deepStrictEqual(plain(C.WEEK_GOALS), {
    h: { matematika: 150, lietuviu: 150, anglu: 60, kiti: 90 },
    l: { matematika: 90, lietuviu: 120, anglu: 45, kiti: 45 },
  });
});

test("hoursText: hours and minutes", () => {
  assert.strictEqual(C.hoursText(175), "2 val. 55 min");
  assert.strictEqual(C.hoursText(450), "7 val. 30 min");
  assert.strictEqual(C.hoursText(55), "55 min");
  assert.strictEqual(C.hoursText(120), "2 val.");
  assert.strictEqual(C.hoursText(0), "0 min");
  assert.strictEqual(C.hoursText(null), "0 min");
  assert.strictEqual(C.hoursText(-5), "0 min");
});

test("barPct: never past 100, 0 without a goal", () => {
  assert.strictEqual(C.barPct(60, 150), 40);
  assert.strictEqual(C.barPct(105, 90), 100);
  assert.strictEqual(C.barPct(5, 0), 0);
  assert.strictEqual(C.barPct(0, 90), 0);
  assert.strictEqual(C.barPct("x", 90), 0);
});

test("weekCard: the title, the bar and the day's line", () => {
  const ov = { today: { done: 55, total: 95, left: 4 },
    week: { subjects: { matematika: 60, lietuviu: 75, anglu: 0, kiti: 40 } } };
  const w = plain(C.weekCard(ov, "h", "2026-12-17", "2026-12-17"));
  assert.strictEqual(w.title, "Ši savaitė: 2 val. 55 min iš 7 val. 30 min");
  assert.strictEqual(w.done, 175);
  assert.strictEqual(w.goal, 450);
  assert.strictEqual(w.pct, 39);
  assert.strictEqual(w.line, "Šiandien 55 iš 95 min. Liko darbų: 4");
  assert.strictEqual(C.weekCard({ today: { done: 95, total: 95, left: 0 }, week: ov.week }, "h", "2026-12-17", "2026-12-17").line, "Šiandien viskas padaryta.");
  assert.strictEqual(C.weekCard({ today: { done: 0, total: 0, left: 0 }, week: ov.week }, "h", "2026-12-17", "2026-12-17").line, "Šiandien užduočių nėra.");
  // another day: its date stands instead of „Šiandien“
  assert.strictEqual(C.weekCard(ov, "h", "2026-12-04", "2026-12-17").line, "Gruodžio 4 d.: 55 iš 95 min. Liko darbų: 4");
  assert.strictEqual(C.weekCard({ today: { total: 0 }, week: {} }, "l", "2026-12-04", "2026-12-17").line, "Gruodžio 4 d.: užduočių nėra.");
  // L's goal; the bar stops at 100 while the numbers go on
  const big = C.weekCard({ today: {}, week: { subjects: { matematika: 400 } } }, "l", "2026-12-17", "2026-12-17");
  assert.strictEqual(big.goal, 300);
  assert.strictEqual(big.pct, 100);
  assert.strictEqual(big.title, "Ši savaitė: 6 val. 40 min iš 5 val.");
  assert.strictEqual(C.weekCard(null, "h", "2026-12-17", "2026-12-17").title, "Ši savaitė: 0 min iš 7 val. 30 min");
});

test("topicState: can, learning, cannot yet, too few — sign and word always", () => {
  const s = (n, right, days) => plain(C.topicState({ n, right, days }));
  assert.deepStrictEqual(s(50, 49, 3), { key: "good", sign: "✔", word: "Moka", pct: 98, text: "✔ Moka · 98 %" });
  assert.strictEqual(s(20, 17, 2).key, "good"); // exactly 85 %, 2 days
  assert.strictEqual(s(20, 17, 1).key, "mid"); // ≥ 85 % on one day only
  assert.strictEqual(s(20, 20, 1).text, "◐ Mokosi · 100 %");
  assert.strictEqual(s(10, 7, 3).text, "◐ Mokosi · 70 %");
  assert.strictEqual(s(10, 6, 3).key, "mid"); // exactly 60 %
  assert.strictEqual(s(23, 10, 3).text, "✖ Dar nemoka · 43 %");
  assert.strictEqual(s(10, 5, 4).key, "bad");
  assert.deepStrictEqual(s(9, 9, 5), { key: "few", sign: "?", word: "Per mažai užduočių", pct: null, text: "? Per mažai užduočių" });
  assert.strictEqual(s(0, 0, 0).key, "few");
  assert.strictEqual(plain(C.topicState(null)).key, "few");
  // 85 % is rounded: 84.6 % is 85 %
  assert.strictEqual(s(13, 11, 2).key, "good");
});

test("subjectRows: four rows in order, time, work left, chips per state", () => {
  const ov = {
    week: { subjects: { matematika: 60, lietuviu: 105, anglu: 0 } },
    school: { matematika: { done: 11, total: 13 }, lietuviu: { done: 3, total: 3 }, kiti: { done: 9, total: 4 } },
    topics: [
      { subject: "matematika", slug: "a", label: "A", n: 30, right: 29, days: 3 },
      { subject: "matematika", slug: "b", label: "B", n: 30, right: 20, days: 3 },
      { subject: "matematika", slug: "c", label: "C", n: 3, right: 3, days: 1 },
      { subject: "matematika", slug: "d", label: "D", n: 30, right: 21, days: 3 },
      { subject: "lietuviu", slug: "e", label: "E", n: 10, right: 1, days: 2 },
    ],
  };
  const rows = plain(C.subjectRows(ov, "l"));
  assert.deepStrictEqual(rows.map((r) => r.label), ["Matematika", "Lietuvių", "Anglų", "Kiti dalykai"]);
  assert.strictEqual(rows[0].timeText, "60 / 90 min");
  assert.strictEqual(rows[1].timeText, "105 / 120 min");
  assert.strictEqual(rows[0].leftText, "2 iš 13");
  assert.strictEqual(rows[1].leftText, "0 iš 3");
  assert.strictEqual(rows[2].leftText, "0 iš 0");
  assert.strictEqual(rows[3].leftText, "0 iš 4"); // done never above total
  assert.deepStrictEqual(rows[0].chips.map((c) => c.label), ["✔ 1", "◐ 2", "? 1"]);
  assert.strictEqual(rows[0].chips[1].aria, "2 mokosi");
  assert.deepStrictEqual(rows[1].chips.map((c) => c.key), ["bad"]);
  assert.deepStrictEqual(rows[2].chips, []); // „dar nematuojame“
  assert.deepStrictEqual(rows[0].topics.map((t) => t.label), ["A", "B", "C", "D"]);
  assert.strictEqual(rows[0].topics[0].state.text, "✔ Moka · 97 %");
  // nothing at all: zeros, no chips
  const none = plain(C.subjectRows({}, "h"));
  assert.strictEqual(none[0].timeText, "0 / 150 min");
  assert.strictEqual(none[3].pct, 0);
});

test("weekGoals: the holiday weeks are a share of the normal goals, rounded to 5 minutes; any other week unchanged", () => {
  const g = (who, mon) => plain(C.weekGoals(who, mon));
  const sum = (o) => Object.values(o).reduce((t, v) => t + v, 0);
  assert.deepStrictEqual(plain(C.LIGHT_WEEKS), { "2026-12-21": 0.3, "2026-12-28": 0.4 });
  assert.deepStrictEqual(g("h", "2026-12-21"), { matematika: 45, lietuviu: 45, anglu: 20, kiti: 25 });
  assert.strictEqual(sum(g("h", "2026-12-21")), 135);
  assert.deepStrictEqual(g("h", "2026-12-28"), { matematika: 60, lietuviu: 60, anglu: 25, kiti: 35 });
  assert.strictEqual(sum(g("h", "2026-12-28")), 180);
  assert.deepStrictEqual(g("l", "2026-12-21"), { matematika: 25, lietuviu: 35, anglu: 15, kiti: 15 });
  assert.strictEqual(sum(g("l", "2026-12-21")), 90);
  assert.deepStrictEqual(g("l", "2026-12-28"), { matematika: 35, lietuviu: 50, anglu: 20, kiti: 20 });
  assert.strictEqual(sum(g("l", "2026-12-28")), 125);
  // a normal week, or none: the normal goals, which stay as they are
  assert.deepStrictEqual(g("h", "2026-12-14"), plain(C.WEEK_GOALS.h));
  assert.deepStrictEqual(g("l", "2027-01-04"), plain(C.WEEK_GOALS.l));
  assert.deepStrictEqual(g("l", null), plain(C.WEEK_GOALS.l));
  assert.strictEqual(sum(g("h", "2027-01-04")), 450);
  assert.strictEqual(sum(g("l", "2027-01-04")), 300);
  assert.strictEqual(C.WEEK_GOALS.h.matematika, 150);
});

test("the week card and the table follow the week: the overview's own (week.from), else the shown day's Monday", () => {
  const ov = { today: {}, week: { from: "2026-12-21", subjects: { matematika: 30 } } };
  assert.strictEqual(C.overviewWeek(ov, "2026-12-30"), "2026-12-21", "the overview's own week wins");
  assert.strictEqual(C.overviewWeek({ week: {} }, "2026-12-30"), "2026-12-28");
  assert.strictEqual(C.overviewWeek(null, null), null);
  const h = plain(C.weekCard(ov, "h", "2026-12-22", "2026-12-22"));
  assert.strictEqual(h.goal, 135);
  assert.strictEqual(h.title, "Ši savaitė: 30 min iš 2 val. 15 min");
  assert.strictEqual(h.pct, 22);
  assert.strictEqual(plain(C.weekCard({ today: {}, week: {} }, "l", "2026-12-31", "2026-12-31")).goal, 125);
  assert.strictEqual(plain(C.weekCard({ today: {}, week: {} }, "h", "2027-01-04", "2027-01-04")).goal, 450);
  const rows = plain(C.subjectRows(ov, "h", "2026-12-22"));
  assert.deepStrictEqual(rows.map((r) => r.timeText), ["30 / 45 min", "0 / 45 min", "0 / 20 min", "0 / 25 min"]);
  assert.strictEqual(rows[0].pct, 67);
  const l = plain(C.subjectRows({ week: {} }, "l", "2026-12-29"));
  assert.deepStrictEqual(l.map((r) => r.goal), [35, 50, 20, 20]);
  // a normal week: as before
  assert.deepStrictEqual(plain(C.subjectRows({ week: {} }, "h", "2026-12-17")).map((r) => r.goal), [150, 150, 60, 90]);
});

test("lessonNumbers: numbers and ranges merged, two or more in a row a range, gaps with commas", () => {
  assert.strictEqual(C.lessonNumbers(["81", "82", "83"]), "81–83");
  assert.strictEqual(C.lessonNumbers(["81", "82", "83–84"]), "81–84");
  assert.strictEqual(C.lessonNumbers(["84", "85"]), "84–85");
  assert.strictEqual(C.lessonNumbers(["13", "14"]), "13–14");
  assert.strictEqual(C.lessonNumbers(["13", "15"]), "13, 15");
  assert.strictEqual(C.lessonNumbers(["91", "84", "85", "92", "93"]), "84–85, 91–93");
  // a range with a hyphen, an en dash or spaces; overlapping and backwards ones
  assert.strictEqual(C.lessonNumbers(["58-59", "60"]), "58–60");
  assert.strictEqual(C.lessonNumbers(["58 – 59", "57"]), "57–59");
  assert.strictEqual(C.lessonNumbers(["10-12", "11", "14–13"]), "10–14");
  assert.strictEqual(C.lessonNumbers(["7", "7"]), "7");
  // anything else as given, in its place by its first number, else at the end
  assert.strictEqual(C.lessonNumbers(["7a", "5", "9", "x", "6–7"]), "5–7, 7a, 9, x");
  assert.strictEqual(C.lessonNumbers(["10 dalis", "3", "12"]), "3, 10 dalis, 12");
  assert.strictEqual(C.lessonNumbers(["x", "x", null, ""]), "x");
  assert.strictEqual(C.lessonNumbers([]), "");
  assert.strictEqual(C.lessonNumbers(null), "");
});

test("dayLines: a line per subject, tests and trainers by name", () => {
  const st = (subject, lesson_no, kind) => ({ subject, lesson_no, kind: kind || "lesson", minutes: 10 });
  assert.deepStrictEqual(plain(C.dayLines([
    st("lietuviu", "81"), st("gamta", "13"), st("lietuviu", "83"), st("matematika", null, "trainer"),
    st("lietuviu", "82"), st("gamta", "14"), st("daile", null),
  ])), ["Lietuvių 81–83", "Gamta 13–14", "Treniruotė", "Dailė"]);
  assert.deepStrictEqual(plain(C.dayLines([
    st("matematika", "5", "test"), st("matematika", null, "trainer"), st("lietuviu", null, "trainer"), st("matematika", "6"),
  ])), ["Matematikos kontrolinis", "Treniruotės", "Matematika 6"]);
  assert.deepStrictEqual(plain(C.dayLines([st("visuomene", "12"), st("anglu", null)])), ["Visuomeninis 12", "Anglų"]);
  assert.deepStrictEqual(plain(C.dayLines(null)), []);
});

test("outlookDays: the next five days after the viewed day, minutes and our own tasks", () => {
  const d = (day, minutes, missing, stops) => ({ day, kind: "study", minutes, missing, stops: stops || [] });
  const out = plain(C.outlookDays({ updated_at: "x", days: [
    d("2026-12-17", 80, 10), d("2026-12-24", 0, 0), d("2026-12-18", 50, 40, [{ subject: "gamta", lesson_no: "13", kind: "lesson" }]),
    d("2026-12-21", 85, 9), d("2026-12-22", 60, 10), d("2026-12-23", 90, 0), d("2026-12-28", 90, 0), d("bad", 1, 1),
  ] }, "2026-12-17", 5));
  assert.deepStrictEqual(out.map((x) => x.label), ["Penkt. 18", "Pirm. 21", "Antr. 22", "Treč. 23", "Ketv. 24"]);
  assert.strictEqual(out[0].minutesText, "50 min");
  assert.strictEqual(out[0].missingLine, "+ 40 min mūsų užduočių");
  assert.deepStrictEqual(out[0].lines, ["Gamta 13"]);
  assert.strictEqual(out[1].missingLine, null); // under 10
  assert.strictEqual(out[2].missingLine, "+ 10 min mūsų užduočių");
  assert.strictEqual(C.outlookDays(null, "2026-12-17"), null);
  assert.strictEqual(C.outlookDays({ days: "x" }, "2026-12-17"), null);
  // the day kinds: study, saturday, rest; a rest day without lines is „Laisva diena“
  const kinds = plain(C.outlookDays({ days: [
    { day: "2026-12-19", kind: "saturday", minutes: 30, missing: 0, stops: [{ subject: "lietuviu", lesson_no: "58-59", kind: "lesson" }] },
    { day: "2026-12-20", kind: "rest", minutes: 0, missing: 0, stops: [] },
    { day: "2026-12-21", kind: "study", minutes: 0, missing: 0, stops: [] },
    { day: "2026-12-22", kind: "saturday", minutes: 0, missing: 0, stops: [] },
    { day: "2026-12-23", kind: "rest", minutes: 10, missing: 0, stops: [{ subject: "muzika", lesson_no: null, kind: "lesson" }] },
  ] }, "2026-12-17"));
  assert.deepStrictEqual(kinds.map((x) => x.lines), [["Lietuvių 58–59"], ["Laisva diena"], [], [], ["Muzika"]]);
});

test("testsView: dots by their real dates, the next step, hidden after the last test", () => {
  const v = plain(C.testsView("2026-12-17"));
  assert.strictEqual(v.next, "Kitas žingsnis: pirmas bandomasis testas, gruodžio 22–23 d.");
  // 74 days from 2026-12-17 to 2027-03-01: the dots at 5, 41, 55, 67 days
  assert.deepStrictEqual(v.dots.map((d) => d.left), [6.8, 55.4, 74.3, 90.5]);
  assert.ok(v.dots.every((d) => !d.past));
  assert.deepStrictEqual(v.ends, [{ date: "Kovo 1", what: "skaitymas" }, { date: "Kovo 3", what: "matematika" }]);
  // on the second day of the first test it is still the next step
  assert.strictEqual(C.testsView("2026-12-23").next, "Kitas žingsnis: pirmas bandomasis testas, gruodžio 22–23 d.");
  const after = plain(C.testsView("2026-12-24"));
  assert.strictEqual(after.next, "Kitas žingsnis: antras bandomasis testas, sausio 27 d.");
  assert.deepStrictEqual(after.dots.map((d) => d.past), [true, false, false, false]);
  assert.strictEqual(after.dots[0].left, 0); // a past dot stays at the start of the line
  assert.strictEqual(C.testsView("2027-02-23").next, "Kitas žingsnis: skaitymo testas, kovo 1 d.");
  assert.strictEqual(C.testsView("2027-03-02").next, "Kitas žingsnis: matematikos testas, kovo 3 d.");
  assert.ok(C.testsView("2027-03-03"));
  assert.strictEqual(C.testsView("2027-03-04"), null);
  // the dates come from one constant
  assert.deepStrictEqual(plain(C.TEST_DATES), {
    practice: [["2026-12-22", "2026-12-23"], ["2027-01-27"], ["2027-02-10"], ["2027-02-22"]],
    reading: "2027-03-01", maths: "2027-03-03",
  });
  const own = { practice: [["2026-12-20"]], reading: "2026-12-30", maths: "2026-12-31" };
  assert.deepStrictEqual(plain(C.testsView("2026-12-10", own)).dots.map((d) => d.left), [50]);
});

test("overviewOutcome and overviewView: what a read comes to and what the tab shows", () => {
  const ok = { today: {}, week: {} };
  assert.strictEqual(C.overviewOutcome(ok, null), "ok");
  assert.strictEqual(C.overviewOutcome({ error: "auth" }, null), "auth");
  assert.strictEqual(C.overviewOutcome(null, Object.assign(new Error("http"), { status: 404 })), "missing");
  assert.strictEqual(C.overviewOutcome(null, Object.assign(new Error("http"), { status: 500 })), "failed");
  assert.strictEqual(C.overviewOutcome(null, new Error("timeout")), "failed");
  assert.strictEqual(C.overviewOutcome({ error: "x" }, null), "failed");
  assert.strictEqual(C.overviewOutcome({ today: {} }, null), "failed");
  assert.strictEqual(C.overviewOutcome(null, null), "failed");

  assert.deepStrictEqual(plain(C.overviewView("ok", ok)), { show: ok, line: null, notice: false, retry: false });
  assert.deepStrictEqual(plain(C.overviewView("missing", ok)), { show: null, line: "Apžvalga dar neparuošta.", notice: false, retry: false });
  assert.deepStrictEqual(plain(C.overviewView("failed", ok)), { show: ok, line: null, notice: true, retry: true });
  assert.deepStrictEqual(plain(C.overviewView("failed", null)), { show: null, line: "Apžvalgos įkelti nepavyko.", notice: false, retry: true });
  assert.deepStrictEqual(plain(C.overviewView(null, null)), { show: null, line: "Kraunama…", notice: false, retry: false });
});

test("mockOverview: both children, made-up numbers; mock=empty has no outlook and no answers", () => {
  for (const who of ["h", "l"]) {
    const o = plain(C.mockOverview(who, "2026-12-17", "1"));
    assert.strictEqual(C.overviewOutcome(o, null), "ok");
    assert.strictEqual(o.learner, who);
    assert.ok(o.topics.length >= 9);
    assert.ok(o.topics.some((t) => t.n >= 10));
    const days = C.outlookDays(o.outlook, "2026-12-17", 5);
    assert.strictEqual(days.length, 5);
    assert.ok(days.every((d) => d.day > "2026-12-17"));
    // the mock's days use the outlook's kinds; its Sunday is a rest day
    assert.ok(o.outlook.days.every((d) => ["study", "saturday", "rest"].indexOf(d.kind) >= 0));
    assert.deepStrictEqual(new Set(o.outlook.days.map((d) => d.kind)).size, 3);
    const rest = days.find((d) => d.day === "2026-12-20");
    assert.deepStrictEqual(plain(rest.lines), ["Laisva diena"]);
    const e = plain(C.mockOverview(who, "2026-12-17", "empty"));
    assert.strictEqual(e.outlook, null);
    assert.ok(e.topics.every((t) => t.n === 0));
    assert.strictEqual(C.weekCard(e, who, "2026-12-17", "2026-12-17").line, "Šiandien užduočių nėra.");
  }
  // the seeded labels
  assert.deepStrictEqual(plain(C.mockOverview("l", "2026-12-17", "1")).topics.slice(0, 3).map((t) => t.label),
    ["Daugyba iš 2, 3, 4, 5", "Atimtis išardant dešimtį", "Skaičių sekos"]);
});

// ---- what is left of this week (brief PROGRESS-3-week-left) ----

test("weekLeft: no key, no card; an empty list, the done line", () => {
  assert.strictEqual(C.weekLeft(null, "2026-12-17"), null);
  assert.strictEqual(C.weekLeft({ today: {}, week: {} }, "2026-12-17"), null);
  assert.strictEqual(C.weekLeft({ week_left: "x" }, "2026-12-17"), null);
  const e = plain(C.weekLeft({ week_left: [] }, "2026-12-17"));
  assert.strictEqual(e.title, "Liko iš šios savaitės");
  assert.strictEqual(e.line, "Šios savaitės mokyklos darbai padaryti.");
  assert.deepStrictEqual([e.lessons, e.handIns, e.later], [[], [], []]);
});

test("weekLeft: lessons one line per subject, hand-ins with their dates, later ones apart", () => {
  const L = (subject, lesson_no, minutes) => ({ subject, lesson_no, title: "Pamoka", kind: "lesson", minutes, due: null, later: false });
  const H = (subject, title, minutes, due, later) => ({ subject, lesson_no: null, title, kind: "hand_in", minutes, due, later: !!later });
  const v = plain(C.weekLeft({ week_left: [
    L("gamta", "12", 15), L("lietuviu", "48", 30), L("matematika", null, 15), L("lietuviu", "49-51", 60),
    L("matematika", "52", 20), H("matematika", "Lapas", 20, "2026-12-18"), H("lietuviu", "Laiškas", 30, "2026-12-15"),
    H("anglu", "Kortelės", 10, null), L("anglu", null, 15), H("pasaulis", "Projektas", 30, "2027-01-08", true), null,
  ] }, "2026-12-17"));
  // 15+30+15+60+20+20+30+10+15 = 215; the later one is not counted
  assert.strictEqual(v.total, 215);
  assert.strictEqual(v.title, "Liko iš šios savaitės: 3 val. 35 min");
  assert.strictEqual(v.line, null);
  assert.deepStrictEqual(v.lessons.map((x) => [x.text, x.minutesText]), [
    ["Matematika 52", "35 min"], ["Lietuvių 48–51", "90 min"], ["Anglų", "15 min"], ["Gamta 12", "15 min"],
  ]);
  assert.deepStrictEqual(v.handIns.map((x) => [x.text, x.minutesText, x.late]), [
    ["Matematika: Lapas, iki gruodžio 18 d.", "20 min", false],
    ["Lietuvių: Laiškas, vėluoja, buvo iki gruodžio 15 d.", "30 min", true],
    ["Anglų: Kortelės", "10 min", false],
  ]);
  assert.deepStrictEqual(v.later, [{ text: "Pasaulio pažinimas: Projektas, iki sausio 8 d." }]);
  assert.strictEqual(v.laterTitle, "Galima ir vėliau");
});

test("weekLeft: only later ones left is the done line with the later list; due today is not late", () => {
  const v = plain(C.weekLeft({ week_left: [
    { subject: "anglu", lesson_no: null, title: "Projektas", kind: "hand_in", minutes: 30, due: "2027-01-08", later: true },
  ] }, "2026-12-17"));
  assert.strictEqual(v.title, "Liko iš šios savaitės");
  assert.strictEqual(v.line, "Šios savaitės mokyklos darbai padaryti.");
  assert.strictEqual(v.later.length, 1);
  const t = plain(C.weekLeft({ week_left: [
    { subject: "matematika", title: "Lapas", kind: "hand_in", minutes: null, due: "2026-12-17", later: false },
    { subject: "matematika", title: "Senas", kind: "hand_in", minutes: 5, due: "bad", later: false },
  ] }, "2026-12-17"));
  assert.deepStrictEqual(t.handIns.map((x) => [x.text, x.minutesText, x.late]), [
    ["Matematika: Lapas, iki gruodžio 17 d.", "0 min", false], ["Matematika: Senas", "5 min", false]]);
  assert.strictEqual(t.title, "Liko iš šios savaitės: 5 min");
});

test("mockOverview: week_left made up, mock=empty an empty list", () => {
  const h = plain(C.mockOverview("h", "2026-12-17"));
  assert.ok(Array.isArray(h.week_left) && h.week_left.length > 0);
  assert.ok(h.week_left.some((x) => x.later) && h.week_left.some((x) => x.kind === "hand_in" && !x.later));
  const l = plain(C.mockOverview("l", "2026-12-17"));
  assert.ok(l.week_left.length > 0);
  assert.deepStrictEqual(plain(C.mockOverview("h", "2026-12-17", "empty")).week_left, []);
  assert.strictEqual(plain(C.weekLeft(C.mockOverview("h", "2026-12-17"), "2026-12-17")).lessons[1].text, "Lietuvių 48–51");
});

test("wlTitle: week label, „Tema:“ and one trailing full stop dropped; nothing left keeps the title", () => {
  assert.strictEqual(C.wlTitle("15 savaitė (gruodžio 14-20 d) Tema: Mano kambarys."), "Mano kambarys");
  assert.strictEqual(C.wlTitle("15 savaitė ( gruodžio 14-20d.) Lapas su uždaviniais"), "Lapas su uždaviniais");
  assert.strictEqual(C.wlTitle("15savaitė (gruodžio 14-20 d.) Tema: Žiemos žodžiai"), "Žiemos žodžiai");
  assert.strictEqual(C.wlTitle("Tema: Kas yra vanduo?"), "Kas yra vanduo?");
  assert.strictEqual(C.wlTitle("Piešinys!"), "Piešinys!");
  assert.strictEqual(C.wlTitle("Laiškas.."), "Laiškas.");
  assert.strictEqual(C.wlTitle("15 savaitė (gruodžio 14-20 d)"), "15 savaitė (gruodžio 14-20 d)");
  assert.strictEqual(C.wlTitle("Tema:"), "Tema:");
  assert.strictEqual(C.wlTitle(null), "");
  const v = plain(C.weekLeft({ week_left: [
    { subject: "lietuviu", title: "15 savaitė (gruodžio 14-20 d) Tema: Laiškas draugui.", kind: "hand_in", minutes: 20, due: "2026-12-18", later: false },
    { subject: "anglu", title: "16savaitė (gruodžio 21-27 d.) Tema: Kortelės.", kind: "hand_in", minutes: 10, due: "2027-01-08", later: true },
  ] }, "2026-12-17"));
  assert.strictEqual(v.handIns[0].text, "Lietuvių: Laiškas draugui, iki gruodžio 18 d.");
  assert.deepStrictEqual(v.later, [{ text: "Anglų: Kortelės, iki sausio 8 d." }]);
});

// ---- the practice tests on the overview (brief TEST-2-parents-result) ----

const T_ITEMS = [
  { id: "s", type: "test_start", prompt: "Bandomasis testas", data: { minutes: 60 } },
  { id: "p", type: "passage", prompt: "Tekstas", data: { text: "…" } },
  { id: "1", type: "number_input", prompt: "Apskaičiuok: 7 · 8", data: {}, answer: { value: 56 }, points: 1, topic: "daugyba", steps: ["7 · 8 = 56"] },
  { id: "2", type: "choice", prompt: "Kuri trupmena didžiausia?", data: { options: ["1/4", "1/3", "1/2"] }, answer: { index: 2 }, points: 2, topic: "trupmenos" },
  { id: "3", type: "compare", prompt: "Palygink.", data: { left: 2340, right: 2430 }, answer: { sign: "<" }, points: 2, topic: "daugyba" },
  { id: "4", type: "match", prompt: "Sujunk.", data: { left: ["6 · 4", "3 · 9"], right: ["27", "24"] }, answer: { pairs: [[0, 1], [1, 0]] }, points: 7, topic: "nera" },
];
const T_ANSWERS = [
  { item_id: "1", answer: { value: 56 }, correct: true, seconds: 35, attempts: 1, points: 1, max_points: 1, stars: 1 },
  { item_id: "2", answer: { index: 0 }, correct: false, seconds: 80, attempts: 1, points: 0, max_points: 2, stars: 0 },
  { item_id: "3", answer: null, correct: false, skipped: true, seconds: 4, attempts: 1, points: 0, max_points: 2, stars: 0 },
  { item_id: "4", answer: { pairs: [[1, 0], [0, 1]] }, correct: true, seconds: 120, attempts: 1, points: 1, max_points: 1, stars: 1 },
];
const T_TOPICS = [
  { subject: "matematika", slug: "daugyba", label: "Daugybos lentelė" },
  { subject: "matematika", slug: "trupmenos", label: "Trupmenos ir dešimtainiai" },
];
const T_TEST = { set_id: "x", day: "2099-01-05", subject: "matematika", title: "T", items: T_ITEMS, answers: T_ANSWERS, duration_seconds: 52 * 60 + 29 };

test("pointsGen and scoreText: „taško“ after a number ending in 1 (not 11), else „taškų“", () => {
  assert.strictEqual(C.scoreText(21, 30), "21 iš 30 taškų");
  assert.strictEqual(C.scoreText(15, 21), "15 iš 21 taško");
  assert.strictEqual(C.scoreText(0, 11), "0 iš 11 taškų");
  assert.strictEqual(C.scoreText(1, 1), "1 iš 1 taško");
  assert.strictEqual(C.scoreText(3, 25), "3 iš 25 taškų");
});

test("secondsText, minutesUsed, promptShort", () => {
  assert.strictEqual(C.secondsText(35), "35 s");
  assert.strictEqual(C.secondsText(80), "1 min 20 s");
  assert.strictEqual(C.secondsText(120), "2 min");
  assert.strictEqual(C.secondsText(null), "");
  assert.strictEqual(C.secondsText("x"), "");
  assert.strictEqual(C.minutesUsed(52 * 60 + 29), 52);
  assert.strictEqual(C.minutesUsed(10), 1);
  assert.strictEqual(C.minutesUsed(0), 0);
  assert.strictEqual(C.minutesUsed(undefined), 0);
  assert.strictEqual(C.promptShort("Trumpa."), "Trumpa.");
  const long = "Parduotuvėje buvo 120 obuolių. Pirmą dieną pardavė 40, antrą dieną dvigubai mažiau nei pirmą.";
  const s = C.promptShort(long);
  assert.ok(s.length <= 61 && s.endsWith("…") && long.startsWith(s.slice(0, -1)), s);
  assert.strictEqual(C.promptShort(null), "");
});

test("answerText: every type; broken answers give an empty text", () => {
  assert.strictEqual(C.answerText(T_ITEMS[2], { value: 56 }), "56");
  assert.strictEqual(C.answerText(T_ITEMS[2], { value: 2.5 }), "2,5");
  assert.strictEqual(C.answerText(T_ITEMS[3], { index: 2 }), "1/2");
  assert.strictEqual(C.answerText(T_ITEMS[3], { index: 9 }), "");
  assert.strictEqual(C.answerText(T_ITEMS[4], { sign: "<" }), "2340 < 2430");
  assert.strictEqual(C.answerText(T_ITEMS[4], { sign: "?" }), "");
  assert.strictEqual(C.answerText(T_ITEMS[5], { pairs: [[1, 0], [0, 1]] }), "6 · 4 – 24; 3 · 9 – 27");
  assert.strictEqual(C.answerText(T_ITEMS[5], { pairs: "x" }), "");
  assert.strictEqual(C.answerText(T_ITEMS[5], { pairs: [[5, 5], null] }), "");
  assert.strictEqual(C.answerText(null, { value: 1 }), "");
  assert.strictEqual(C.answerText(T_ITEMS[2], null), "");
  assert.strictEqual(C.answerText({ id: "q", type: "weird" }, { value: 1 }), "");
});

test("testTasks: scored items in order, marks, points, the texts and the steps", () => {
  const t = plain(C.testTasks(T_TEST));
  assert.deepStrictEqual(t.map((k) => [k.no, k.id, k.mark, k.sign, k.markText, k.pointsText, k.seconds]), [
    [1, "1", "right", "✓", "teisingai", "1 iš 1 tšk.", "35 s"],
    [2, "2", "wrong", "✗", "neteisingai", "0 iš 2 tšk.", "1 min 20 s"],
    [3, "3", "empty", "", "neatsakyta", "0 iš 2 tšk.", "4 s"],
    [4, "4", "right", "✓", "teisingai", "1 iš 1 tšk.", "2 min"],
  ]);
  assert.strictEqual(t[0].given, "56");
  assert.deepStrictEqual(t[0].steps, ["7 · 8 = 56"]);
  assert.strictEqual(t[1].given, "1/4");
  assert.strictEqual(t[1].right, "1/2");
  assert.strictEqual(t[2].given, "neatsakyta");
  assert.strictEqual(t[2].right, "2340 < 2430");
  assert.deepStrictEqual(t[1].steps, []);
});

test("testTasks: a broken item or answer never breaks it", () => {
  const items = [null, 5, { type: "number_input" }, { id: "a", type: "number_input", prompt: 7, data: "x", answer: "y", points: 3, steps: ["", "x"] },
    { id: "b", type: "choice", prompt: "B", data: { options: ["x"] }, answer: { index: 0 } }, { id: "c", type: "open_schema", prompt: "C" }];
  const answers = [null, "x", { item_id: "a", answer: { value: "zz" }, correct: true, points: 99 }, { item_id: "a", answer: { value: 1 }, correct: false }];
  const t = plain(C.testTasks({ items, answers }));
  assert.deepStrictEqual(t.map((k) => [k.id, k.mark, k.got, k.max, k.given, k.right]), [
    ["a", "right", 1, 1, "zz", "—"],
    ["b", "empty", 0, 1, "neatsakyta", "x"],
  ]);
  assert.deepStrictEqual(t[0].steps, []);
  assert.deepStrictEqual(plain(C.testTasks(null)), []);
  assert.deepStrictEqual(plain(C.testTasks({ items: "x", answers: 5 })), []);
});

test("testTopics: in the overview's labels, points got of possible, weakest first; unknown ones together", () => {
  const tp = plain(C.testTopics(C.testTasks(T_TEST), T_TOPICS));
  assert.deepStrictEqual(tp.map((x) => [x.label, x.text]), [
    ["Trupmenos ir dešimtainiai", "0 iš 2 tšk."],
    ["Daugybos lentelė", "1 iš 3 tšk."],
    ["Kitos užduotys", "1 iš 1 tšk."],
  ]);
  // without the overview's topics everything is „Kitos užduotys“
  assert.deepStrictEqual(plain(C.testTopics(C.testTasks(T_TEST), null)).map((x) => x.text), ["2 iš 6 tšk."]);
  // equal shares: more points at stake first, then a named topic before the others
  const tasks = [{ topic: "a", got: 0, max: 1 }, { topic: "b", got: 0, max: 2 }, { topic: null, got: 0, max: 2 }];
  assert.deepStrictEqual(plain(C.testTopics(tasks, [{ slug: "a", label: "A" }, { slug: "b", label: "B" }])).map((x) => x.label), ["B", "Kitos užduotys", "A"]);
});

test("testView and testsList: the row's texts; broken tests left out", () => {
  const v = plain(C.testView(T_TEST, T_TOPICS));
  assert.strictEqual(v.date, "Sausio 5 d.");
  assert.strictEqual(v.subject, "Matematika");
  assert.strictEqual(v.score, "2 iš 6 taškų");
  assert.strictEqual(v.pct, 33);
  assert.strictEqual(v.minutesText, "52 min");
  assert.strictEqual(v.tasks.length, 4);
  const l = plain(C.testsList({ tests: [T_TEST, null, { title: "no id" }, { set_id: "y", day: "bad", items: null }] }, T_TOPICS));
  assert.deepStrictEqual(l.map((x) => [x.id, x.date, x.score]), [["x", "Sausio 5 d.", "2 iš 6 taškų"], ["y", "", "0 iš 0 taškų"]]);
  assert.deepStrictEqual(plain(C.testsList(null)), []);
});

test("testsOutcome and testsCard: no card without a test or without the function; failed: the calm line and retry", () => {
  assert.strictEqual(C.testsOutcome({ tests: [] }, null), "ok");
  assert.strictEqual(C.testsOutcome({ error: "auth" }, null), "auth");
  assert.strictEqual(C.testsOutcome(null, { status: 404 }), "missing");
  assert.strictEqual(C.testsOutcome(null, { status: 500 }), "failed");
  assert.strictEqual(C.testsOutcome(null, new Error("x")), "failed");
  assert.strictEqual(C.testsOutcome({ nope: 1 }, null), "failed");
  const some = [{ id: "x" }];
  assert.strictEqual(C.testsCard("ok", []), null);
  assert.strictEqual(C.testsCard(null, null), null);
  assert.strictEqual(C.testsCard("missing", some), null);
  assert.deepStrictEqual(plain(C.testsCard("ok", some)), { show: some, line: null, retry: false });
  assert.deepStrictEqual(plain(C.testsCard("failed", some)), { show: some, line: C.TESTS_OLD, retry: true });
  assert.deepStrictEqual(plain(C.testsCard("failed", null)), { show: [], line: C.TESTS_FAILED, retry: true });
});

test("mockTests: two made-up tests for H, newest first; L and mock=empty none", () => {
  const m = plain(C.mockTests("h", "2099-01-10", "1"));
  assert.strictEqual(m.tests.length, 2);
  assert.deepStrictEqual(m.tests.map((t) => t.day), ["2099-01-08", "2099-01-07"]);
  const v = m.tests.map((t) => plain(C.testView(t, C.mockOverview("h", "2099-01-10", "1").topics)));
  v.forEach((x) => assert.ok(x.max > 0 && x.tasks.length > 0 && x.topics.length > 0));
  assert.ok(v[1].tasks.some((k) => k.svg && k.svgAlt), "a picture");
  assert.ok(v[1].tasks.some((k) => k.mark === "empty") && v[1].tasks.some((k) => k.mark === "wrong") && v[1].tasks.some((k) => k.mark === "right"));
  assert.ok(v.every((x) => x.tasks.every((k) => k.right !== "—")), "every right answer readable");
  m.tests.forEach((t) => t.items.forEach((it) => { if (it.data && it.data.svg) assert.ok(Buffer.byteLength(it.data.svg) <= 4096); }));
  assert.deepStrictEqual(plain(C.mockTests("l", "2099-01-10", "1")), { tests: [] });
  assert.deepStrictEqual(plain(C.mockTests("h", "2099-01-10", "empty")), { tests: [] });
});

test("testTasks: data.text that only repeats the prompt is dropped; a different one is kept", () => {
  const items = [
    { id: "a", type: "number_input", prompt: "Kiek yra  7 · 8?", data: { text: " Kiek yra 7 · 8? " }, answer: { value: 56 } },
    { id: "b", type: "number_input", prompt: "Kiek liko?", data: { text: "Buvo 10 obuolių, 3 suvalgė." }, answer: { value: 7 } },
  ];
  const t = plain(C.testTasks({ items, answers: [] }));
  assert.strictEqual(t[0].text, "");
  assert.strictEqual(t[1].text, "Buvo 10 obuolių, 3 suvalgė.");
});

// ---- the practice sets on the overview (brief PROGRESS-4-practice-days) ----

const P_ITEMS = [
  { id: "r", type: "open_schema", prompt: "Taisyklė", data: { text: "Skaityk." } },
  { id: "1", type: "quick_math", prompt: "Apšilimas", data: { expr: "6 × 7" }, answer: { value: 42 } },
  { id: "p", type: "passage", data: { title: "Tekstas", text: "…" } },
  { id: "2", type: "choice", prompt: "Kuri trupmena didžiausia?", data: { options: ["1/4", "1/3", "1/2", "1/5"] }, answer: { index: 2 }, steps: ["1/2 yra pusė."] },
  { id: "3", type: "number_input", prompt: "Kiek liko?", data: { text: "Rokas turėjo 9 obuolius, 4 suvalgė." }, answer: { value: 5 } },
  { id: "4", type: "letter_flash", prompt: "Kuri raidė blykstelėjo?", data: { options: ["n", "u"] }, answer: { sequence: ["n", "u"] } },
];
const P_ANSWERS = [
  { item_id: "r", answer: {}, correct: null, seconds: 9 },
  { item_id: "1", answer: { value: 42 }, first_answer: { value: 48 }, attempts: 2, correct: true, seconds: 21 },
  { item_id: "p", answer: null, correct: null, seconds: 60 },
  { item_id: "2", answer: { index: 1 }, first_answer: { index: 0 }, attempts: 2, correct: false, seconds: 80 },
  { item_id: "3", answer: { value: 5 }, correct: true, seconds: 30 },
  { item_id: "4", answer: { trials: [], accuracy: 0.5 }, correct: false, seconds: 12 },
];
const P_SET = { set_id: "s1", day: "2099-01-05", subject: "matematika", title: "T", items: P_ITEMS, answers: P_ANSWERS,
  correct_count: 2, total_autochecked: 4, duration_seconds: 600, submitted_at: "2099-01-05T10:00:00Z" };
const pOne = (item, answer) => plain(C.practiceTasks({ items: [Object.assign({}, item, { id: "q" })], answers: [Object.assign({ item_id: "q", correct: true }, answer)] }))[0];
const pSet = (id, day) => Object.assign({}, P_SET, { set_id: id, day });

test("practiceTasks: only items with a boolean correct are tasks, numbered in the set's order", () => {
  const t = plain(C.practiceTasks(P_SET));
  assert.deepStrictEqual(t.map((k) => [k.no, k.id]), [[1, "1"], [2, "2"], [3, "3"], [4, "4"]]);
  // the order is the set's, not the answers'; an item without an answer is no task
  const back = plain(C.practiceTasks({ items: P_ITEMS, answers: P_ANSWERS.slice(1, 4).reverse() }));
  assert.deepStrictEqual(back.map((k) => [k.no, k.id]), [[1, "1"], [2, "2"]]);
});

test("practiceTasks: right, a later try, wrong; without `attempts` the stars tell; the word says which try", () => {
  const mark = (answer) => { const k = pOne({ type: "number_input" }, answer); return [k.mark, k.sign, k.markText, k.showWord]; };
  assert.deepStrictEqual(mark({ correct: true, attempts: 1 }), ["right", "✓", "teisingai", false]);
  assert.deepStrictEqual(mark({ correct: true }), ["right", "✓", "teisingai", false]);
  assert.deepStrictEqual(mark({ correct: true, stars: 2 }), ["right", "✓", "teisingai", false]);
  assert.deepStrictEqual(mark({ correct: true, stars: 1 }), ["later", "✓", "ne iš pirmo karto", true]);
  assert.deepStrictEqual(mark({ correct: true, attempts: null, stars: 1 }), ["later", "✓", "ne iš pirmo karto", true]);
  // the counted tries come before the stars
  assert.deepStrictEqual(mark({ correct: true, attempts: 1, stars: 1 }), ["right", "✓", "teisingai", false]);
  assert.deepStrictEqual(mark({ correct: true, attempts: 2, stars: 1 }), ["later", "✓", "iš antro karto", true]);
  assert.deepStrictEqual(mark({ correct: true, attempts: 3 }), ["later", "✓", "iš trečio karto", true]);
  assert.deepStrictEqual(mark({ correct: true, attempts: 4 }), ["later", "✓", "iš ketvirto karto", true]);
  assert.deepStrictEqual(mark({ correct: true, attempts: 5 }), ["later", "✓", "ne iš pirmo karto", true]);
  assert.deepStrictEqual(mark({ correct: false, stars: 0 }), ["wrong", "✗", "neteisingai", true]);
  assert.deepStrictEqual(mark({ correct: false, attempts: 1 }), ["wrong", "✗", "neteisingai", true]);
  assert.deepStrictEqual(mark({ correct: false }), ["wrong", "✗", "neteisingai", true]);
});

test("practiceView: the slips in the set's order; a set without one says so", () => {
  const v = plain(C.practiceView(P_SET));
  assert.deepStrictEqual(v.slips.map((k) => [k.no, k.mark]), [[1, "later"], [2, "wrong"], [4, "wrong"]]);
  assert.strictEqual(v.slipLine, "2 užduotys neteisingai, 1 teisingai ne iš pirmo karto.");
  assert.strictEqual(v.clean, null);
  assert.strictEqual(v.allText, "Visos užduotys (4)");
  assert.deepStrictEqual([v.date, v.subject, v.score, v.pct, v.minutesText], ["Sausio 5 d.", "Matematika", "teisingai 2 iš 4 užduočių", 50, "10 min"]);
  const good = Object.assign({}, P_SET, { answers: [P_ANSWERS[4]], correct_count: 1, total_autochecked: 1 });
  const g = plain(C.practiceView(good));
  assert.deepStrictEqual([g.slips, g.slipLine, g.clean], [[], "", "Visos užduotys išspręstos teisingai iš pirmo karto."]);
  // a later try of the trainer's older flow (no `attempts`, one star) is a slip
  const old = plain(C.practiceView(Object.assign({}, good, { answers: [Object.assign({}, P_ANSWERS[4], { stars: 1 })] })));
  assert.deepStrictEqual([old.slips.length, old.slipLine, old.clean], [1, "1 užduotis teisingai ne iš pirmo karto.", null]);
  // never claimed when the page has no task to show, or the trainer counted a wrong one
  assert.strictEqual(C.practiceView(Object.assign({}, good, { answers: [] })).clean, null);
  assert.strictEqual(C.practiceView(Object.assign({}, good, { total_autochecked: 2 })).clean, null);
});

test("practiceScore and slipLine: the number words", () => {
  assert.strictEqual(C.practiceScore(8, 10), "teisingai 8 iš 10 užduočių");
  assert.strictEqual(C.practiceScore(8, 12), "teisingai 8 iš 12 užduočių");
  assert.strictEqual(C.practiceScore(1, 1), "teisingai 1 iš 1 užduoties");
  assert.strictEqual(C.practiceScore(8, 11), "teisingai 8 iš 11 užduočių");
  assert.strictEqual(C.practiceScore(8, 21), "teisingai 8 iš 21 užduoties");
  assert.strictEqual(C.slipLine(1, 1), "1 užduotis neteisingai, 1 teisingai ne iš pirmo karto.");
  assert.strictEqual(C.slipLine(2, 1), "2 užduotys neteisingai, 1 teisingai ne iš pirmo karto.");
  assert.strictEqual(C.slipLine(11, 2), "11 užduočių neteisingai, 2 teisingai ne iš pirmo karto.");
  assert.strictEqual(C.slipLine(21, 2), "21 užduotis neteisingai, 2 teisingai ne iš pirmo karto.");
  assert.strictEqual(C.slipLine(2, 0), "2 užduotys neteisingai.");
  // with nothing wrong the noun goes to the part that is left
  assert.strictEqual(C.slipLine(0, 1), "1 užduotis teisingai ne iš pirmo karto.");
  assert.strictEqual(C.slipLine(0, 12), "12 užduočių teisingai ne iš pirmo karto.");
  assert.strictEqual(C.slipLine(0, 0), "");
});

test("practiceTasks: „Antras bandymas“ at two tries, „Paskutinis bandymas“ above; which answer is the first", () => {
  const num = { type: "number_input", prompt: "Kiek?", answer: { value: 5 } };
  const lines = (a) => pOne(num, a).lines.map((l) => [l.label, l.text, l.wrong]);
  assert.deepStrictEqual(lines({ answer: { value: 7 }, first_answer: { value: 6 }, attempts: 2, correct: false }),
    [["Atsakė", "6", true], ["Antras bandymas", "7", true], ["Teisingai", "5", false]]);
  assert.deepStrictEqual(lines({ answer: { value: 5 }, first_answer: { value: 6 }, attempts: 2, correct: true }),
    [["Atsakė", "6", true], ["Antras bandymas", "5", false], ["Teisingai", "5", false]]);
  assert.deepStrictEqual(lines({ answer: { value: 7 }, first_answer: { value: 7 }, attempts: 1, correct: false }),
    [["Atsakė", "7", true], ["Teisingai", "5", false]]);
  assert.deepStrictEqual(lines({ answer: { value: 7 }, correct: false }), [["Atsakė", "7", true], ["Teisingai", "5", false]]);
  assert.deepStrictEqual(lines({ answer: { value: 5 }, correct: true }), [["Atsakė", "5", false], ["Teisingai", "5", false]]);
  assert.deepStrictEqual(lines({ answer: { value: 5 }, first_answer: { value: 6 }, attempts: 3, correct: true }),
    [["Atsakė", "6", true], ["Paskutinis bandymas", "5", false], ["Teisingai", "5", false]]);
  assert.deepStrictEqual(lines({ answer: { value: 7 }, first_answer: { value: 6 }, attempts: 4, correct: false }),
    [["Atsakė", "6", true], ["Paskutinis bandymas", "7", true], ["Teisingai", "5", false]]);
  // the older flow: neither the first answer nor the number of the last try is known
  assert.deepStrictEqual(lines({ answer: { value: 5 }, stars: 1, correct: true }), [["Teisingai", "5", false]]);
  // two tries and the first not kept: the last answer is not passed off as the first
  assert.deepStrictEqual(lines({ answer: { value: 5 }, attempts: 2, correct: true }), [["Antras bandymas", "5", false], ["Teisingai", "5", false]]);
});

test("answerText: the practice types; an unknown type gives no answer lines", () => {
  assert.strictEqual(C.answerText({ type: "quick_math", data: { expr: "6 × 7" } }, { value: 42 }), "42");
  assert.strictEqual(C.answerText({ type: "syllable_build" }, { word: "kamara", attempts: 3, errors: 0 }), "kamara");
  assert.strictEqual(C.answerText({ type: "syllable_build" }, { word: {} }), "");
  const gap = { type: "word_gap", data: { sentence: "Katė guli ant ___.", options: ["stalo", "stalas"] } };
  assert.strictEqual(C.answerText(gap, { index: 0 }), "stalo");
  assert.strictEqual(C.answerText(gap, { index: 5 }), "");
  assert.strictEqual(C.answerText({ type: "open_schema" }, { value: 3 }), "3");
  const table = { type: "line_find", data: { rows: [[1, 2], [3, 4]], row: 2, col: 1 } };
  assert.strictEqual(C.answerText(table, { picked_row: 1, picked_col: 2 }), "2");
  assert.strictEqual(C.answerText(table, { value: 3 }), "3");
  assert.strictEqual(C.answerText(table, { picked_row: 9, picked_col: 2 }), "");

  const flash = plain(C.practiceTasks(P_SET))[3];
  assert.deepStrictEqual([flash.lines, flash.mark, flash.seconds, flash.prompt], [[], "wrong", "12 s", "Kuri raidė blykstelėjo?"]);
  assert.deepStrictEqual(pOne({ type: "weird", answer: { value: 1 } }, { answer: { value: 1 } }).lines, []);
});

test("practiceTasks: never a wrong or half answer", () => {
  const pairs = { type: "match", data: { left: ["a", "b"], right: ["1", "2"] }, answer: { pairs: [[0, 0], [1, 1]] } };
  assert.deepStrictEqual(pOne(pairs, { answer: { pairs: [[0, 1], [1, 0]] }, correct: false }).lines.map((l) => l.text), ["a – 2; b – 1", "a – 1; b – 2"]);
  // one pair that cannot be read: not the other half alone
  assert.deepStrictEqual(pOne(pairs, { answer: { pairs: [[0, 1], [7, 0]] }, correct: false }).lines.map((l) => l.label), ["Teisingai"]);
  assert.deepStrictEqual(pOne({ type: "compare", data: { left: 3 }, answer: { sign: "<" } }, { answer: { sign: ">" }, correct: false }).lines, []);
  assert.deepStrictEqual(pOne({ type: "number_input", answer: { value: 5 } }, { answer: { value: { a: 1 } }, correct: false }).lines.map((l) => l.label), ["Teisingai"]);
  // a wrong cell with the right cell's number: the words cannot tell them apart
  const table = { type: "line_find", data: { rows: [[4, 4]], row: 1, col: 2 }, answer: { value: 4 } };
  assert.deepStrictEqual(pOne(table, { answer: { picked_row: 1, picked_col: 1 }, correct: false }).lines, []);
});

test("practiceTasks: the line shows what the child saw", () => {
  const seen = (item) => { const k = pOne(item, {}); return [k.short, k.prompt, k.text]; };
  assert.deepStrictEqual(seen(P_ITEMS[1]), ["6 × 7", "6 × 7", ""]);
  assert.deepStrictEqual(seen({ type: "quick_math", prompt: "3 + 4", data: {} }), ["3 + 4", "3 + 4", ""]);
  assert.deepStrictEqual(seen({ type: "word_gap", prompt: "Įrašyk", data: { sentence: "Katė guli ant ___." } }), ["Katė guli ant ___.", "Katė guli ant ___.", ""]);
  assert.deepStrictEqual(seen({ type: "number_input", data: { text: "Kiek yra 2 + 2?" } }), ["Kiek yra 2 + 2?", "Kiek yra 2 + 2?", ""]);
  assert.deepStrictEqual(seen(P_ITEMS[4]), ["Kiek liko?", "Kiek liko?", "Rokas turėjo 9 obuolius, 4 suvalgė."]);
  assert.deepStrictEqual(seen({ type: "compare", data: { left: 2.5, right: 3 } }), ["2,5 ? 3", "2,5 ? 3", ""]);
  assert.deepStrictEqual(seen({ type: "syllable_build", data: {} }), ["Sudėk žodį", "Sudėk žodį", ""]);
});

test("practiceList: a broken item, a broken answer, no answers: the row stays, the others untouched", () => {
  const items = [null, 5, { type: "choice" }, { id: "a", type: "choice", prompt: { x: 1 }, data: "x", answer: "y", steps: ["", 3] }, P_ITEMS[1]];
  const answers = [null, "x", { item_id: "a", answer: "zz", correct: false }, P_ANSWERS[1]];
  const l = plain(C.practiceList({ sets: [
    Object.assign({}, P_SET, { set_id: "b1", items, answers }),
    Object.assign({}, P_SET, { set_id: "b2", answers: undefined }),
    Object.assign({}, P_SET, { set_id: "b3", items: "x", answers: 5, day: "bad", correct_count: null, duration_seconds: null }),
    null, { title: "no id" }, P_SET,
  ] }));
  assert.deepStrictEqual(l.map((v) => [v.id, v.date, v.score, v.tasks.length]), [
    ["b1", "Sausio 5 d.", "teisingai 2 iš 4 užduočių", 2],
    ["b2", "Sausio 5 d.", "teisingai 2 iš 4 užduočių", 0],
    ["b3", "", "teisingai 0 iš 4 užduočių", 0],
    ["s1", "Sausio 5 d.", "teisingai 2 iš 4 užduočių", 4],
  ]);
  assert.deepStrictEqual([l[0].tasks[0].prompt, l[0].tasks[0].lines, l[0].tasks[0].steps], ["", [], []]);
  assert.deepStrictEqual(l[3], plain(C.practiceView(P_SET)));
  assert.deepStrictEqual(plain(C.practiceList(null)), []);
});

test("practiceOutcome and practiceCard: what a call came to and what the card shows", () => {
  assert.strictEqual(C.practiceOutcome({ sets: [], older: false }, null), "ok");
  assert.strictEqual(C.practiceOutcome({ error: "auth" }, null), "auth");
  assert.strictEqual(C.practiceOutcome(null, { status: 404 }), "missing");
  assert.strictEqual(C.practiceOutcome(null, { status: 500 }), "failed");
  assert.strictEqual(C.practiceOutcome(null, new Error("x")), "failed");
  assert.strictEqual(C.practiceOutcome({ nope: 1 }, null), "failed");
  const some = [{ id: "x" }];
  const card = (state, list, older) => plain(C.practiceCard(state, list, older));
  assert.strictEqual(card(null, [], false), null);
  assert.strictEqual(card("ok", [], false), null);
  assert.strictEqual(card("missing", some, true), null);
  assert.deepStrictEqual(card("ok", some, false), { show: some, line: null, retry: false, older: false });
  assert.deepStrictEqual(card("ok", some, true), { show: some, line: null, retry: false, older: true });
  assert.deepStrictEqual(card("ok", [], true), { show: [], line: "Per paskutines 7 dienas treniruočių nebuvo.", retry: false, older: true });
  assert.deepStrictEqual(card("failed", some, true), { show: some, line: C.PRACTICE_OLD, retry: true, older: false });
  assert.deepStrictEqual(card("failed", [], false), { show: [], line: C.PRACTICE_FAILED, retry: true, older: false });
});

test("practiceAdd and practiceNext: „Rodyti senesnes“ asks 7 days earlier and adds each row once", () => {
  const ids = (s) => s.sets.map((x) => x.set_id);
  let s = plain(C.practiceAdd(null, { sets: [pSet("a", "2099-01-20"), pSet("b", "2099-01-14")], older: true }, "2099-01-20", "2099-01-20"));
  assert.deepStrictEqual([ids(s), s.older, C.practiceNext(s)], [["a", "b"], true, "2099-01-13"]);
  s = plain(C.practiceAdd(s, { sets: [pSet("b", "2099-01-14"), pSet("c", "2099-01-10")], older: true }, "2099-01-13", "2099-01-20"));
  assert.deepStrictEqual([ids(s), s.older, C.practiceNext(s)], [["a", "b", "c"], true, "2099-01-06"]);
  // an empty week in between: the link stays and goes on from there
  s = plain(C.practiceAdd(s, { sets: [], older: true }, "2099-01-06", "2099-01-20"));
  assert.deepStrictEqual([ids(s), s.older, C.practiceNext(s)], [["a", "b", "c"], true, "2098-12-30"]);
  s = plain(C.practiceAdd(s, { sets: [pSet("d", "2098-12-28")], older: false }, "2098-12-30", "2099-01-20"));
  assert.deepStrictEqual([ids(s), s.older, C.practiceNext(s)], [["a", "b", "c", "d"], false, null]);
  assert.strictEqual(C.practiceCard("ok", C.practiceList(s), s.older).older, false);
  // the page read again (it came back to the front): the newest days fresh, the older rows kept
  s = plain(C.practiceAdd(s, { sets: [pSet("n", "2099-01-20"), pSet("a", "2099-01-20")], older: true }, "2099-01-20", "2099-01-20"));
  assert.deepStrictEqual([ids(s), s.older, C.practiceNext(s)], [["n", "a", "c", "d"], false, null]);
  // another day of the page starts over
  s = plain(C.practiceAdd(s, { sets: [], older: true }, "2099-01-21", "2099-01-21"));
  assert.deepStrictEqual([ids(s), s.older, C.practiceNext(s)], [[], true, "2099-01-14"]);
});

test("mockPractice: three made-up sets, one more behind „Rodyti senesnes“; mock=empty none", () => {
  const day = "2099-01-20";
  const m = plain(C.mockPractice(day, day, "1"));
  assert.strictEqual(C.practiceOutcome(m, null), "ok");
  const v = plain(C.practiceList(m));
  assert.strictEqual(v.length, 3);
  assert.deepStrictEqual(v[0].slips.map((k) => k.mark).sort(), ["later", "wrong", "wrong"]);
  assert.strictEqual(v[0].score, "teisingai 8 iš 10 užduočių");
  assert.ok(v[1].clean && !v[1].slips.length);
  assert.ok(v[2].slips.some((k) => !k.lines.length), "a type without words");
  assert.deepStrictEqual(v[2].slips.map((k) => k.markText), ["neteisingai", "iš trečio karto", "ne iš pirmo karto"]);
  m.sets.forEach((s, i) => {
    assert.strictEqual(v[i].tasks.length, s.total_autochecked);
    assert.strictEqual(v[i].tasks.filter((k) => k.mark !== "wrong").length, s.correct_count);
  });
  assert.strictEqual(m.older, true);
  const o = plain(C.mockPractice(day, "2099-01-13", "1"));
  assert.strictEqual(o.sets.length, 1);
  assert.ok(o.sets[0].day <= "2099-01-13" && o.sets[0].day >= "2099-01-07");
  assert.strictEqual(o.older, false);
  assert.deepStrictEqual(plain(C.mockPractice(day, day, "empty")), { sets: [], older: false });
});

// ---- SKIP-1-not-today: „Ne šiandien“ on the other subjects, never on the main three ----

test("taskView: „Ne šiandien“ on a task of a subject that is not main, never on lietuviu, matematika, anglu", () => {
  const skip = { act: "skip", text: "Ne šiandien" };
  const v = (lesson, old, opened) => C.taskView({ id: lesson.id, lesson, old: !!old, returned: false }, DAYX, !!opened);
  const post = { label: "Įrašas", url: "https://example.org/post", kind: "post" };
  const H = { hand_in: { where: "Classroom", due: "2026-12-10", state: "open" }, links: [post] };
  const lesson = (subject) => L("l", subject, "lesson", "today", [step("l1", "child", "open")], { links: [post] });
  const eduka = (subject) => L("e", subject, "lesson", "today", [step("e1", "auto", "open", { kind: "eduka" })], { source: "eduka", links: [post] });
  const handin = (subject) => L("h", subject, "homework", "today", [step("h1", "auto", "open", { kind: "hand_in" })], H);
  const trainer = (subject) => L("t", subject, "trainer", "today", [trainerStep("t1", "open")], { links: [TLINK] });
  const has = (x) => x.skip !== null && JSON.stringify(plain(x.skip)) === JSON.stringify(skip);
  for (const o of [false, true]) {
    // a lesson, an Eduka task and a hand-in of a subject that is not main: with the link
    for (const make of [lesson, eduka, handin]) {
      for (const subject of ["gamta", "daile", "muzika"]) {
        assert.ok(has(v(make(subject), false, o)), make.name + " " + subject);
        assert.ok(has(v(make(subject), true, o)), make.name + " " + subject + " old");
      }
      // the same in each main subject, of the day: without
      for (const subject of ["lietuviu", "matematika", "anglu"]) {
        assert.strictEqual(v(make(subject), false, o).skip, null, make.name + " " + subject);
      }
    }
    // a trainer task: never, of any subject, of the day or old
    for (const subject of ["matematika", "gamta", undefined]) {
      assert.strictEqual(v(trainer(subject), false, o).skip, null, "trainer " + subject);
      assert.strictEqual(v(trainer(subject), true, o).skip, null, "trainer " + subject + " old");
    }
    // an old hand-in of a main subject: with (the queue of old work still moves on)
    for (const subject of ["lietuviu", "matematika", "anglu"]) {
      assert.ok(has(v(handin(subject), true, o)), "old hand-in " + subject);
      // an old lesson or Eduka task of a main subject: without
      assert.strictEqual(v(lesson(subject), true, o).skip, null, "old lesson " + subject);
      assert.strictEqual(v(eduka(subject), true, o).skip, null, "old eduka " + subject);
    }
    // a missing or unknown subject counts as not main
    assert.ok(has(v(lesson(undefined), false, o)), "missing subject");
    assert.ok(has(v(lesson(null), false, o)), "null subject");
    assert.ok(has(v(lesson("zzz"), false, o)), "unknown subject");
  }
  // the rule on its own
  assert.strictEqual(C.canPutOff(null, "lesson"), false);
  assert.strictEqual(C.canPutOff({ old: true, lesson: lesson("gamta") }, "trainer"), false);
});

test("the mock day: the gamta lesson has „Ne šiandien“, the maths lesson and the Lithuanian hand-in do not", () => {
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, DAYX, "1", Date.parse("2026-12-09T09:00:00Z"));
    const ts = C.dayTasks(d.lessons, DAYX, 0);
    const find = (subject, kind) => ts.find((t) => t.lesson.subject === subject && C.taskKind(t.lesson) === kind);
    for (const o of [false, true]) {
      assert.ok(C.taskView(find("gamta", "lesson"), DAYX, o).skip, who);
      assert.strictEqual(C.taskView(find("matematika", "lesson"), DAYX, o).skip, null, who);
      assert.strictEqual(C.taskView(find("lietuviu", "handin"), DAYX, o).skip, null, who);
    }
  }
});

// ---- a task of the day put off on the server (decision #16, third amendment; brief SKIP-2-stars-anyway) ----

test("lessonPutOff and putOffOnServer: the server's put_off on a lesson of the day; which „Ne šiandien“ is sent", () => {
  const t = (subject, kind, lane, old, extra) =>
    ({ id: "x", old: !!old, lesson: L("x", subject, kind, lane, [step("x1", "child", "open")], extra) });
  // the server's flag, only on a lesson of the day
  assert.strictEqual(C.lessonPutOff(L("a", "gamta", "lesson", "today", [], { put_off: true })), true);
  assert.strictEqual(C.lessonPutOff(L("a", "gamta", "lesson", "today", [], { put_off: false })), false);
  assert.strictEqual(C.lessonPutOff(L("a", "gamta", "lesson", "today", [])), false, "an older server");
  assert.strictEqual(C.lessonPutOff(L("a", "gamta", "lesson", "later", [], { put_off: true })), false);
  assert.strictEqual(C.lessonPutOff(L("a", "gamta", "lesson", "today", [], { put_off: "2026-12-09" })), false);
  assert.strictEqual(C.lessonPutOff(null), false);
  // sent: a task of the day, not main, not a trainer task, a hand-in or an Eduka task alike
  assert.strictEqual(C.putOffOnServer(t("gamta", "lesson", "today")), true);
  assert.strictEqual(C.putOffOnServer(t("muzika", "homework", "today", false, { hand_in: { where: "x", state: "open" } })), true);
  assert.strictEqual(C.putOffOnServer(t("daile", "lesson", "today", false, { source: "eduka" })), true);
  assert.strictEqual(C.putOffOnServer(t(undefined, "lesson", "today")), true, "a missing subject is not main");
  // not sent: a main subject, a trainer task, an old task (the device keeps it), no task
  for (const s of ["lietuviu", "matematika", "anglu"]) assert.strictEqual(C.putOffOnServer(t(s, "lesson", "today")), false, s);
  assert.strictEqual(C.putOffOnServer(t("gamta", "trainer", "today")), false);
  assert.strictEqual(C.putOffOnServer(t("gamta", "lesson", "later", true)), false);
  assert.strictEqual(C.putOffOnServer(t("gamta", "homework", "later", true, { hand_in: { where: "x", state: "open" } })), false);
  assert.strictEqual(C.putOffOnServer(t("gamta", "lesson", "parent", false)), false);
  assert.strictEqual(C.putOffOnServer(null), false);
});

test("skippedOf: put off on this visit or device, and every lesson the server says is put off", () => {
  const lessons = [
    L("a", "matematika", "lesson", "today", [step("a1", "child", "open")]),
    L("b", "gamta", "lesson", "today", [step("b1", "child", "open")], { put_off: true }),
    L("c", "daile", "lesson", "later", [step("c1", "child", "open")], { put_off: true }),
  ];
  eq(C.skippedOf(lessons, {}), { b: true });
  eq(C.skippedOf(lessons, { c: true, z: false }), { c: true, b: true });
  eq(C.skippedOf(null, null), {});
  // on every visit: the put-off lesson is not the suggested task, its stop reads „ne šiandien“
  const ts = C.dayTasks(lessons, DAYX, 0);
  const sk = C.skippedOf(lessons, {});
  eq(C.taskStates(ts, sk), ["now", "skip"]);
  assert.strictEqual(C.stopInfo(ts[1], "skip").sub, "ne šiandien");
  // maths done: nothing is suggested, the end screen comes
  const ls2 = [Object.assign({}, lessons[0], { steps: [step("a1", "child", "ticked")] }), lessons[1]];
  assert.strictEqual(C.currentTask(C.dayTasks(ls2, DAYX, 0), C.skippedOf(ls2, {})), -1);
});

test("setPutOff, starsPassed and putOffSaved: the lesson and the day's ten follow the answer at once", () => {
  const lessons = [
    L("a", "matematika", "lesson", "today", [step("a1", "child", "ticked", { points: 2 })]),
    L("b", "gamta", "lesson", "today", [step("b1", "child", "open", { points: 3 })]),
  ];
  const data = { day: DAYX, lessons, stars: { today: 2, week: 30, waiting_week: 2, day_bonus: 10, passed: false, passed_days: ["2026-12-07"] } };
  // optimistic: only the lesson's flag, nothing else, the input left alone
  const d0 = C.setPutOff(data, "b", true);
  assert.strictEqual(d0.lessons[1].put_off, true);
  assert.strictEqual(lessons[1].put_off, undefined);
  assert.strictEqual(d0.stars, data.stars);
  assert.strictEqual(C.setPutOff(data, "nope", true), data);
  // the server's answer: put off, the day's ten count
  const d1 = C.putOffSaved(data, { id: "b", put_off: true, day_passed: true });
  assert.strictEqual(d1.lessons[1].put_off, true);
  eq(d1.stars, { today: 12, week: 40, waiting_week: 2, day_bonus: 10, passed: true, passed_days: ["2026-12-07", DAYX] });
  assert.strictEqual(C.starCount(d1.stars), 40);
  assert.strictEqual(C.weekRow(d1.stars, DAYX).find((x) => x.day === DAYX).got, true);
  // taken back: the ten go
  const d2 = C.putOffSaved(d1, { id: "b", put_off: false, day_passed: false });
  assert.strictEqual(d2.lessons[1].put_off, false);
  eq(d2.stars, { today: 2, week: 30, waiting_week: 2, day_bonus: 10, passed: false, passed_days: ["2026-12-07"] });
  // the same answer twice changes nothing more
  eq(C.putOffSaved(d1, { id: "b", put_off: true, day_passed: true }).stars, plain(d1.stars));
  // an error, an unknown lesson or a broken answer leave the day as it is
  for (const bad of [null, { error: "not_allowed" }, { error: "none" }, { id: "nope", put_off: true, day_passed: true }, { id: "b" }]) {
    assert.strictEqual(C.putOffSaved(data, bad), data, JSON.stringify(bad));
  }
  // without day_passed the stars stay as they were
  eq(C.putOffSaved(data, { id: "b", put_off: true }).stars, plain(data.stars));
  // starsPassed on its own: no passed_days (an older server), no change when it is the same
  eq(C.starsPassed({ today: 5, day_bonus: 10, passed: false }, true, DAYX), { today: 15, day_bonus: 10, passed: true });
  eq(C.starsPassed({ today: 15, day_bonus: 10, passed: true }, true, DAYX), { today: 15, day_bonus: 10, passed: true });
});

test("starsOf (an older server or the mock): a put-off lesson is left out of the day's ten", () => {
  const ls = (putOff) => [
    L("a", "matematika", "lesson", "today", [step("a1", "child", "ticked")]),
    L("b", "gamta", "lesson", "today", [step("b1", "child", "open")], { put_off: putOff }),
  ];
  assert.strictEqual(C.starsOf({ lessons: ls(false) }).passed, false);
  assert.strictEqual(C.starsOf({ lessons: ls(true) }).passed, true);
  assert.strictEqual(C.starsOf({ lessons: ls(true) }).today, 11);
  // every lesson put off: no ten
  const all = [L("b", "gamta", "lesson", "today", [step("b1", "child", "open")], { put_off: true })];
  assert.strictEqual(C.starsOf({ lessons: all }).passed, false);
});

test("endView: put off on a day whose ten count is the finished day with „Atidėta:“; otherwise „Beveik viskas.“", () => {
  eq(C.endView(1, true, 10), { finished: true, title: "Šiandienos užduotys padarytos!", bonus: "Gavai +10 ⭐ už dieną.", listTitle: "Atidėta:" });
  eq(C.endView(2, false, 10), { finished: false, title: "Beveik viskas.", bonus: "", listTitle: "" });
  eq(C.endView(0, true, 10), { finished: true, title: "Šiandienos užduotys padarytos!", bonus: "Gavai +10 ⭐ už dieną.", listTitle: "" });
  eq(C.endView(0, false, 10), { finished: true, title: "Šiandienos užduotys padarytos!", bonus: "", listTitle: "" });
  assert.strictEqual(C.endView(1, true).bonus, "Gavai +10 ⭐ už dieną.", "the day bonus when the server gives none");
  assert.strictEqual(C.END_PUT_OFF, "Atidėta:");
});

test("rowSmall and approvable: a row of a lesson put off today ends „ne šiandien“", () => {
  const lessons = [
    L("b", "gamta", "lesson", "today", [step("b1", "parent", "open", { points: 3 })], { put_off: true }),
    L("c", "daile", "lesson", "today", [step("c1", "parent", "open", { points: 1 })]),
  ];
  const rows = C.approvable(lessons);
  assert.strictEqual(rows[0].putOff, true);
  assert.strictEqual("putOff" in rows[1], false, "no key on other rows");
  assert.strictEqual(C.rowSmall(rows[0]), "Gamtos mokslai · b · +3 · tvirtina tėvai · ne šiandien");
  assert.strictEqual(C.rowSmall(rows[1]), "Dailė · c · +1 · tvirtina tėvai");
});

test("mockPutOff and ?mock=skip: the server's rule; the nature lesson put off finishes the day", () => {
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, DAYX, "skip", Date.parse("2026-12-09T09:00:00Z"));
    assert.ok(d.lessons.every((l) => l.put_off === false), "every lesson says put_off");
    const ts = C.dayTasks(d.lessons, DAYX, 0);
    const cur = ts[C.currentTask(ts, {})];
    assert.strictEqual(cur.lesson.subject, "gamta", who);
    assert.strictEqual(C.putOffOnServer(cur), true);
    assert.strictEqual(C.starsOf({ lessons: d.lessons }).passed, false);
    // refused as on the server
    const id = (pred) => d.lessons.find(pred).id;
    eq(C.mockPutOff(d.lessons, { p_lesson: id((l) => l.subject === "matematika" && l.kind === "lesson"), p_on: true }), { error: "not_allowed" });
    eq(C.mockPutOff(d.lessons, { p_lesson: id((l) => l.kind === "trainer"), p_on: true }), { error: "not_allowed" });
    eq(C.mockPutOff(d.lessons, { p_lesson: id((l) => l.lane === "later"), p_on: true }), { error: "not_allowed" });
    eq(C.mockPutOff(d.lessons, { p_lesson: "nope", p_on: true }), { error: "none" });
    // the nature lesson put off: the day's ten count, the end screen is the finished day with the list
    eq(C.mockPutOff(d.lessons, { p_lesson: cur.id, p_on: true }), { id: cur.id, put_off: true, day_passed: true });
    const sk = C.skippedOf(d.lessons, {});
    assert.strictEqual(C.currentTask(C.dayTasks(d.lessons, DAYX, 0), sk), -1);
    assert.strictEqual(C.endView(1, C.starsOf({ lessons: d.lessons }).passed).listTitle, "Atidėta:");
    // taken back: not passed again
    eq(C.mockPutOff(d.lessons, { p_lesson: cur.id, p_on: false }), { id: cur.id, put_off: false, day_passed: false });
  }
  assert.strictEqual(C.readParams("?mock=skip", DAYX).mock, "skip");
});

test("the page: „Ne šiandien“ calls plan_put_off; „Daryti dabar“ and the put-off stop take it back first", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "planas", "plan.js"), "utf8");
  const body = (name) => {
    const i = src.indexOf("function " + name + "(");
    assert.ok(i >= 0, name);
    return src.slice(i, src.indexOf("\n  }\n", i));
  };
  assert.ok(body("putOff").includes("else if (C.putOffOnServer(task)) sendPutOff(task.id, true);"));
  assert.ok(body("takeBack").includes("sendPutOff(id, false);"));
  assert.ok(body("sendPutOff").includes('call("plan_put_off", { p_token: getToken(), p_lesson: id, p_on: on })'));
  assert.ok(body("sendPutOff").includes("S.data = C.putOffSaved(S.data, res);"));
  // „Daryti dabar“ and a press on a put-off stop
  assert.ok(body("endScreen").includes("takeBack(t.id); go(\"task\", t.id);"));
  assert.ok(body("planScreen").includes('if (st === "skip") takeBack(t.id);'));
  assert.ok(body("endScreen").includes("C.endView(skipped.length, !!(st && st.passed), st && st.day_bonus)"));
  assert.ok(src.includes("plan_put_off: function (b) { return C.mockPutOff(day.lessons, b); },"));
});

test("trainerBack: only the trainer's own two addresses, with a real day and subject", () => {
  assert.equal(C.trainerBack("?who=h&back=trainer"), "../");
  assert.equal(C.trainerBack("?who=l&back=trainer&date=2099-01-05&subject=gamta"), "../l/uzduotys/?date=2099-01-05&subject=gamta");
  assert.equal(C.trainerBack("?who=h&back=trainer&date=2099-02-31&subject=//evil.test"), "../");
  for (const q of ["", "?who=h", "?back=https://evil.test/", "?back=//evil.test", "?back="]) assert.equal(C.trainerBack(q), null);
});
