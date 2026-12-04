// Pure logic of the plan page (/planas/, SPEC.md §14): dates, progress, which
// control a step gets, link filtering, the approval list, the hand-in line and
// the ?mock=1 fixture. No DOM and no network, so node can test it
// (tests/plan.test.js). plan.js does the rendering and the RPC calls.
(function (global) {
  "use strict";

  var WEEKDAYS = ["sekmadienis", "pirmadienis", "antradienis", "trečiadienis",
    "ketvirtadienis", "penktadienis", "šeštadienis"];
  var MONTHS_GEN = ["sausio", "vasario", "kovo", "balandžio", "gegužės", "birželio",
    "liepos", "rugpjūčio", "rugsėjo", "spalio", "lapkričio", "gruodžio"];
  var SUBJECTS = {
    matematika: "Matematika", lietuviu: "Lietuvių kalba", anglu: "Anglų kalba",
    gamta: "Gamtos mokslai", pasaulis: "Pasaulio pažinimas",
    visuomene: "Visuomeninis ugdymas", daile: "Dailė", muzika: "Muzika",
    technologijos: "Technologijos", fizinis: "Fizinis ugdymas",
    informatika: "Informatika", tikyba: "Tikyba", etika: "Etika",
  };
  var KIND_TAGS = { test: "Kontrolinis", homework: "Namų darbai", trainer: "Treniruotė", extra: "Papildomai" };
  var LINK_KINDS = ["video", "pdf", "doc", "post", "other"];
  var SOURCES = { classroom: "Classroom", tamo: "Tamo", eduka: "Eduka", trainer: "Treniruotė" };
  var STALE_MS = 36 * 60 * 60 * 1000;

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  // ---- dates (plain calendar dates, "YYYY-MM-DD"; no clock, no zone) ----

  // The device's own calendar date.
  function isoFromDate(d) {
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  // A real calendar date in "YYYY-MM-DD", or null.
  function parseDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? "" : s));
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
    return m[0];
  }

  function parts(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  }

  // Date stepping: n days forward (or back), across months and years.
  function shiftDate(iso, n) {
    var t = parts(iso);
    t.setUTCDate(t.getUTCDate() + n);
    return t.getUTCFullYear() + "-" + pad(t.getUTCMonth() + 1) + "-" + pad(t.getUTCDate());
  }

  // "gruodžio 4 d."
  function shortDate(iso) {
    var t = parts(iso);
    return MONTHS_GEN[t.getUTCMonth()] + " " + t.getUTCDate() + " d.";
  }

  // "penktadienis, gruodžio 4 d."
  function dateLabel(iso) {
    return WEEKDAYS[parts(iso).getUTCDay()] + ", " + shortDate(iso);
  }

  // ---- the address ----

  // ?who=h|l (default h), ?date=YYYY-MM-DD (default: today), ?mock=…
  function readParams(search, todayIso) {
    var q = {};
    String(search || "").replace(/^\?/, "").split("&").forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf("=");
      var k = i < 0 ? kv : kv.slice(0, i);
      var v = i < 0 ? "" : kv.slice(i + 1);
      try { q[decodeURIComponent(k)] = decodeURIComponent(v); } catch (e) { /* skip a broken pair */ }
    });
    var mock = q.mock;
    return {
      who: q.who === "l" ? "l" : "h",
      day: parseDate(q.date) || todayIso,
      mock: mock === "1" || mock === "stale" || mock === "empty" ? mock : null,
    };
  }

  // The same page for another learner or day. Today needs no date=, so a
  // bookmark keeps opening the current day.
  function pageUrl(p, todayIso) {
    var out = "?who=" + (p.who === "l" ? "l" : "h");
    if (p.day && p.day !== todayIso) out += "&date=" + p.day;
    if (p.mock) out += "&mock=" + p.mock;
    return out;
  }

  // ---- lessons, steps, links ----

  function subjectLabel(subject) {
    var s = String(subject == null ? "" : subject);
    if (SUBJECTS[s]) return SUBJECTS[s];
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
  }

  // {subject, number, tag} for the top line of a lesson card.
  function lessonHeading(lesson) {
    var no = lesson.lesson_no == null ? "" : String(lesson.lesson_no).trim();
    return {
      subject: subjectLabel(lesson.subject),
      number: !no ? "" : (/^\d+$/.test(no) ? no + " pamoka" : no),
      tag: KIND_TAGS[lesson.kind] || "",
    };
  }

  // Material links: https only, each address once, a known kind, a label.
  function safeLinks(links) {
    var seen = {}, out = [];
    (Array.isArray(links) ? links : []).forEach(function (k) {
      if (!k || typeof k.url !== "string") return;
      var url = k.url.trim();
      if (!/^https:\/\/[^\s"'<>]+$/i.test(url)) return;
      var host;
      try { host = new URL(url).hostname; } catch (e) { return; }
      if (!host || seen[url]) return;
      seen[url] = true;
      var label = typeof k.label === "string" && k.label.trim() ? k.label.trim() : host;
      out.push({ url: url, label: label, kind: LINK_KINDS.indexOf(k.kind) >= 0 ? k.kind : "other" });
    });
    return out;
  }

  // Who reports an auto step: the step's own kind first, then the lesson's source.
  function sourceLabel(step, lesson) {
    if (step.kind === "eduka") return SOURCES.eduka;
    if (step.kind === "hand_in") return SOURCES.classroom;
    if (step.kind === "trainer") return SOURCES.trainer;
    return SOURCES[lesson && lesson.source] || "";
  }

  // Which control a step gets.
  //   tick — a checkbox the child may change (confirm = child, open or ticked)
  //   lock — no checkbox for the child: a parent confirms
  //   auto — filled in by a reader, not clickable
  //   done — approved or auto_done: finished, nothing to press
  function stepControl(step, lesson) {
    var src = sourceLabel(step, lesson);
    if (step.state === "approved") {
      return { control: "done", checked: true, done: true, waiting: false, status: "Patvirtinta" };
    }
    if (step.state === "auto_done") {
      return { control: "done", checked: true, done: true, waiting: false,
        status: "Atlikta" + (src ? " · " + src : "") };
    }
    if (step.confirm === "child") {
      var ticked = step.state === "ticked";
      return { control: "tick", checked: ticked, done: false, waiting: ticked,
        status: ticked ? "Laukia tėvų patvirtinimo" : "" };
    }
    if (step.confirm === "parent") {
      return { control: "lock", checked: false, done: false, waiting: false, status: "Tvirtina tėvai" };
    }
    return { control: "auto", checked: false, done: false, waiting: false,
      status: (src ? src + ": " : "") + "pasižymės savaime" };
  }

  function allSteps(lessons) {
    var out = [];
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) { out.push({ step: s, lesson: l }); });
    });
    return out;
  }

  // done = approved or auto_done; a ticked step is not done yet, it waits.
  function progress(lessons) {
    var done = 0, waiting = 0, all = allSteps(lessons);
    all.forEach(function (x) {
      if (x.step.state === "approved" || x.step.state === "auto_done") done++;
      else if (x.step.state === "ticked") waiting++;
    });
    return { done: done, total: all.length, waiting: waiting,
      pct: all.length ? Math.round(100 * done / all.length) : 0 };
  }

  // The approval panel's rows: what the child ticked, and the parent-only
  // steps that are still open. `ticked` rows start selected.
  function approvable(lessons) {
    return allSteps(lessons).filter(function (x) {
      var s = x.step;
      return (s.confirm === "child" && s.state === "ticked") ||
             (s.confirm === "parent" && (s.state === "open" || s.state === "ticked"));
    }).map(function (x) {
      return { id: x.step.id, label: x.step.label, subject: subjectLabel(x.lesson.subject),
        ticked: x.step.state === "ticked" };
    });
  }

  // A lesson list with one step swapped for the server's copy of it.
  function replaceStep(lessons, step) {
    return (lessons || []).map(function (l) {
      if (!(l.steps || []).some(function (s) { return s.id === step.id; })) return l;
      var copy = {};
      Object.keys(l).forEach(function (k) { copy[k] = l[k]; });
      copy.steps = l.steps.map(function (s) { return s.id === step.id ? step : s; });
      return copy;
    });
  }

  // The hand-in line of a card, or null. A test always gets the highlight,
  // with or without an upload place.
  function handIn(lesson, todayIso) {
    var h = lesson.hand_in && typeof lesson.hand_in === "object" ? lesson.hand_in : null;
    var isTest = lesson.kind === "test";
    if (!h && !isTest) return null;
    var due = h ? parseDate(h.due) : null;
    var done = !!h && h.state === "done";
    var late = !!due && !done && !!todayIso && due < todayIso;
    var dueText = "";
    if (due) {
      dueText = late ? "terminas buvo " + shortDate(due)
        : (due === todayIso ? "iki šiandien" : "iki " + shortDate(due));
    }
    return {
      isTest: isTest,
      where: h && typeof h.where === "string" ? h.where : "",
      due: due, dueText: dueText, done: done, late: late,
      stateText: !h ? "" : (done ? "Įkelta ✓" : "Dar neįkelta"),
    };
  }

  // ---- answers from the server ----

  // plan_login answers with a 48-hex token, the word "locked", or null.
  function loginOutcome(v) {
    if (typeof v === "string" && /^[0-9a-f]{48}$/.test(v)) return "token";
    return v === "locked" ? "locked" : "bad";
  }

  // plan_setup answers with one word; anything else is a failed call.
  function setupOutcome(v) {
    return ["ok", "bad", "weak", "locked", "closed"].indexOf(v) >= 0 ? v : "error";
  }

  // The setup form before it calls plan_setup: every field filled, and each
  // new code typed the same twice (spaces around a code do not count, as on
  // the server). Whether a code is long enough is the server's answer ("weak").
  function setupCheck(fields) {
    var v = {};
    ["setup", "family", "family2", "parent", "parent2"].forEach(function (k) {
      v[k] = String(fields && fields[k] != null ? fields[k] : "").trim();
    });
    if (!v.setup || !v.family || !v.family2 || !v.parent || !v.parent2) return "empty";
    if (v.family !== v.family2) return "family";
    if (v.parent !== v.parent2) return "parent";
    return "ok";
  }

  // The one-time setup code as typed or pasted, without the invisible extras
  // a paste can bring: zero-width characters anywhere, and spaces (also
  // non-breaking ones) around it. Everything else is left as it is.
  function cleanSetupCode(s) {
    return String(s == null ? "" : s).replace(/[\u200B\u200C\u200D\uFEFF]/g, "").trim();
  }

  // A plan last written more than 36 hours ago gets a line saying so.
  function isStale(updatedAt, nowMs) {
    if (!updatedAt) return false;
    var t = Date.parse(updatedAt);
    return !isNaN(t) && nowMs - t > STALE_MS;
  }

  // "gruodžio 2 d. 18:40", on the device's own clock.
  function refreshedLabel(d) {
    return MONTHS_GEN[d.getMonth()] + " " + d.getDate() + " d. " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  // ---- the ?mock=1 fixture (made-up lessons, example.org links) ----

  function mockStep(key, kind, label, confirm, points, state) {
    return { id: key, step_key: key, kind: kind, label: label, confirm: confirm, points: points,
      state: state || "open", ticked_at: null, approved_at: null, sort: 0 };
  }

  // variant: "1" a normal day, "stale" the same day last written long ago,
  // "empty" a day with no plan. Sundays have no plan either.
  function mockDay(who, day, variant, nowMs) {
    var now = nowMs == null ? Date.now() : nowMs;
    var lessons = [];
    if (variant !== "empty" && parts(day).getUTCDay() !== 0) {
      lessons = who === "l" ? [
        { id: "l1", subject: "matematika", kind: "lesson", lesson_no: "38",
          title: "Daugyba iš 2", note: "Skaičiuok garsiai.", hand_in: null, source: "classroom",
          links: [{ label: "Vaizdo pamoka", url: "https://example.org/l/daugyba-2", kind: "video" }],
          steps: [
            mockStep("l1-a", "video", "Peržiūrėk vaizdo pamoką", "child", 2, "ticked"),
            mockStep("l1-b", "workbook", "Pratybos, p. 22: 1–3 užduotys", "parent", 5),
            mockStep("l1-c", "eduka", "Eduka: „Daugyba iš 2“", "auto", 5, "auto_done"),
          ] },
        { id: "l2", subject: "pasaulis", kind: "homework", lesson_no: "",
          title: "Mano mėgstamiausias gyvūnas", note: "", source: "classroom",
          hand_in: { where: "Classroom → Pasaulio pažinimas", due: shiftDate(day, 3), state: "open" },
          links: [],
          steps: [
            mockStep("l2-a", "notebook", "Nupiešk ir parašyk tris sakinius", "parent", 5),
            mockStep("l2-b", "hand_in", "Nuotrauka įkelta į Classroom", "auto", 3),
          ] },
      ] : [
        { id: "m1", subject: "matematika", kind: "lesson", lesson_no: "52",
          title: "Dalyba kampu iš dviženklio skaičiaus", note: "Pirma peržiūrėk vaizdo pamoką.",
          hand_in: null, source: "classroom",
          links: [
            { label: "Vaizdo pamoka", url: "https://example.org/video/52", kind: "video" },
            { label: "Užduočių lapas", url: "https://example.org/lapas-52.pdf", kind: "pdf" },
          ],
          steps: [
            mockStep("m1-a", "textbook", "Vadovėlis, p. 46–47: perskaityk taisyklę ir pavyzdžius", "child", 2, "ticked"),
            mockStep("m1-b", "workbook", "Pratybos, p. 31: 1–4 užduotys", "parent", 5),
            mockStep("m1-c", "eduka", "Eduka: „Dalyba kampu“", "auto", 5),
          ] },
        { id: "m2", subject: "anglu", kind: "test", lesson_no: "",
          title: "Unit 6 testas", note: "Rašyk vienas, be žodyno.", source: "classroom",
          hand_in: { where: "Classroom → Anglų kalba → „Unit 6 Test“", due: day, state: "open" },
          links: [{ label: "Testo lapas", url: "https://example.org/unit-6-test.pdf", kind: "pdf" }],
          steps: [
            mockStep("m2-a", "read", "Pakartok Unit 6 žodžius (vadovėlis, p. 58)", "child", 2),
            mockStep("m2-b", "notebook", "Atlik testą ant lapo", "parent", 10),
            mockStep("m2-c", "hand_in", "Testo nuotrauka įkelta į Classroom", "auto", 3),
          ] },
        { id: "m3", subject: "gamta", kind: "lesson", lesson_no: "27",
          title: "Vandens apytakos ratas", note: "", hand_in: null, source: "classroom",
          links: [{ label: "Filmukas", url: "https://example.org/vandens-ratas", kind: "video" }],
          steps: [
            mockStep("m3-a", "video", "Peržiūrėk filmuką", "child", 2, "approved"),
            mockStep("m3-b", "textbook", "Vadovėlis, p. 40–41", "child", 2),
          ] },
        { id: "m4", subject: "daile", kind: "homework", lesson_no: "",
          title: "Žiemos peizažas", note: "", source: "classroom",
          hand_in: { where: "Classroom → Dailė", due: shiftDate(day, 4), state: "done" },
          links: [],
          steps: [mockStep("m4-a", "hand_in", "Darbo nuotrauka įkelta į Classroom", "auto", 3, "auto_done")] },
      ];
    }
    var p = progress(lessons);
    return {
      learner: who, day: day, lessons: lessons,
      progress: { done: p.done, total: p.total }, waiting: p.waiting,
      updated_at: !lessons.length ? null
        : new Date(now - (variant === "stale" ? 60 : 2) * 60 * 60 * 1000).toISOString(),
    };
  }

  global.PlanCore = {
    isoFromDate: isoFromDate, parseDate: parseDate, shiftDate: shiftDate,
    shortDate: shortDate, dateLabel: dateLabel,
    readParams: readParams, pageUrl: pageUrl,
    subjectLabel: subjectLabel, lessonHeading: lessonHeading, safeLinks: safeLinks,
    sourceLabel: sourceLabel, stepControl: stepControl,
    progress: progress, approvable: approvable, replaceStep: replaceStep, handIn: handIn,
    loginOutcome: loginOutcome, setupOutcome: setupOutcome, setupCheck: setupCheck,
    cleanSetupCode: cleanSetupCode,
    isStale: isStale, refreshedLabel: refreshedLabel,
    mockDay: mockDay,
  };
})(window);
