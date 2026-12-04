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

// ---- which control a step gets ----

test("stepControl: a child step is a checkbox, open or ticked", () => {
  const open = C.stepControl(step("s", "child", "open"), DAY[0]);
  assert.deepStrictEqual(plain(open), { control: "tick", checked: false, done: false, waiting: false, status: "" });
  const ticked = C.stepControl(step("s", "child", "ticked"), DAY[0]);
  assert.deepStrictEqual(plain(ticked), { control: "tick", checked: true, done: false, waiting: true, status: "Laukia tėvų patvirtinimo" });
});

test("stepControl: a parent step has no checkbox for the child", () => {
  const v = C.stepControl(step("s", "parent", "open"), DAY[0]);
  assert.strictEqual(v.control, "lock");
  assert.strictEqual(v.status, "Tvirtina tėvai");
  assert.strictEqual(v.done, false);
  // a state the server never gives a parent step still shows no checkbox
  assert.strictEqual(C.stepControl(step("s", "parent", "ticked"), DAY[0]).control, "lock");
});

test("stepControl: an auto step is not clickable and names its source", () => {
  const eduka = C.stepControl(step("s", "auto", "open", { kind: "eduka" }), { source: "classroom" });
  assert.strictEqual(eduka.control, "auto");
  assert.strictEqual(eduka.status, "Eduka: pasižymės savaime");
  const upload = C.stepControl(step("s", "auto", "open", { kind: "hand_in" }), { source: "tamo" });
  assert.strictEqual(upload.status, "Classroom: pasižymės savaime");
  const bySource = C.stepControl(step("s", "auto", "open"), { source: "tamo" });
  assert.strictEqual(bySource.status, "Tamo: pasižymės savaime");
  const unknown = C.stepControl(step("s", "auto", "open"), { source: "manual" });
  assert.strictEqual(unknown.status, "pasižymės savaime");
  assert.strictEqual(C.stepControl(step("s", "auto", "ticked"), {}).control, "auto");
});

test("stepControl: approved and auto_done are finished whatever the confirm", () => {
  for (const confirm of ["child", "parent", "auto"]) {
    const a = C.stepControl(step("s", confirm, "approved"), DAY[0]);
    assert.strictEqual(a.control, "done");
    assert.strictEqual(a.done, true);
    assert.strictEqual(a.status, "Patvirtinta");
    const d = C.stepControl(step("s", confirm, "auto_done", { kind: "eduka" }), DAY[0]);
    assert.strictEqual(d.control, "done");
    assert.strictEqual(d.status, "Atlikta · Eduka");
  }
  assert.strictEqual(C.stepControl(step("s", "auto", "auto_done"), { source: "manual" }).status, "Atlikta");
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

// ---- the approval list ----

test("approvable: ticked child steps and open parent steps, nothing else", () => {
  assert.deepStrictEqual(plain(C.approvable(DAY)), [
    { id: "a2", label: "a2", subject: "Matematika", ticked: true },
    { id: "a3", label: "a3", subject: "Matematika", ticked: false },
  ]);
  assert.deepStrictEqual(plain(C.approvable([DAY[1]])), []);
  assert.deepStrictEqual(plain(C.approvable([])), []);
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

test("handIn: none for a plain lesson", () => {
  assert.strictEqual(C.handIn({ kind: "lesson", hand_in: null }, "2026-12-04"), null);
  assert.strictEqual(C.handIn({ kind: "homework" }, "2026-12-04"), null);
});

test("handIn: where, due date and state", () => {
  const open = C.handIn({ kind: "homework", hand_in: { where: "Classroom → Dailė", due: "2026-12-08", state: "open" } }, "2026-12-04");
  assert.deepStrictEqual(plain(open), { isTest: false, where: "Classroom → Dailė", due: "2026-12-08",
    dueText: "iki gruodžio 8 d.", done: false, late: false, stateText: "Dar neįkelta" });
  const todayDue = C.handIn({ kind: "test", hand_in: { where: "Classroom", due: "2026-12-04", state: "open" } }, "2026-12-04");
  assert.strictEqual(todayDue.dueText, "iki šiandien");
  assert.strictEqual(todayDue.isTest, true);
  assert.strictEqual(todayDue.late, false);
});

test("handIn: late only while open; done is never late", () => {
  const late = C.handIn({ kind: "homework", hand_in: { where: "Classroom", due: "2026-12-02", state: "open" } }, "2026-12-04");
  assert.strictEqual(late.late, true);
  assert.strictEqual(late.dueText, "terminas buvo gruodžio 2 d.");
  const done = C.handIn({ kind: "homework", hand_in: { where: "Classroom", due: "2026-12-02", state: "done" } }, "2026-12-04");
  assert.strictEqual(done.late, false);
  assert.strictEqual(done.done, true);
  assert.strictEqual(done.stateText, "Įkelta ✓");
  assert.strictEqual(done.dueText, "iki gruodžio 2 d.");
});

test("handIn: a test without an upload place is still highlighted; a bad due date is dropped", () => {
  const t = C.handIn({ kind: "test", hand_in: null }, "2026-12-04");
  assert.deepStrictEqual(plain(t), { isTest: true, where: "", due: null, dueText: "", done: false, late: false, stateText: "" });
  const bad = C.handIn({ kind: "homework", hand_in: { where: "Classroom", due: "soon", state: "open" } }, "2026-12-04");
  assert.strictEqual(bad.due, null);
  assert.strictEqual(bad.dueText, "");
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

// ---- the fixture ----

test("mockDay: the screenshot day has a lesson, a test with its hand-in, and something to approve", () => {
  const now = Date.parse("2026-12-04T08:00:00Z");
  const d = C.mockDay("h", "2026-12-04", "1", now);
  assert.strictEqual(d.learner, "h");
  assert.ok(d.lessons.some((l) => l.kind === "lesson"));
  const t = d.lessons.find((l) => l.kind === "test");
  assert.ok(t && C.handIn(t, "2026-12-04").where);
  assert.ok(C.approvable(d.lessons).some((r) => r.ticked));
  assert.ok(C.approvable(d.lessons).some((r) => !r.ticked));
  const p = C.progress(d.lessons);
  assert.deepStrictEqual(plain(d.progress), { done: p.done, total: p.total });
  assert.strictEqual(d.waiting, p.waiting);
  assert.strictEqual(C.isStale(d.updated_at, now), false);
});

test("mockDay: fixture rules the server would also hold", () => {
  for (const who of ["h", "l"]) {
    const d = C.mockDay(who, "2026-12-04", "1", 0);
    const ids = new Set();
    for (const l of d.lessons) {
      assert.strictEqual(C.safeLinks(l.links).length, l.links.length, "every fixture link is https");
      for (const s of l.steps) {
        assert.ok(!ids.has(s.id), "step ids are unique");
        ids.add(s.id);
        assert.ok(["auto", "child", "parent"].includes(s.confirm));
        assert.ok(["open", "ticked", "approved", "auto_done"].includes(s.state));
        if (s.state === "ticked") assert.strictEqual(s.confirm, "child");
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
