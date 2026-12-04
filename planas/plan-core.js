// Pure logic of the plan page (/planas/, SPEC.md §14): dates, the stops of a
// day, which stop is open, what a step shows, the postponed work, minutes and
// points, the parents' lists, and the ?mock= fixtures. No DOM and no network,
// so node can test it (tests/plan.test.js). plan.js does the rendering and the
// RPC calls.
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
    klase: "Klasės valandėlė", kita: "Kita",
  };
  // One picture per subject code (the builder's codes); a trainer card gets
  // its own, whatever its subject.
  var ICONS = {
    matematika: "🔢", lietuviu: "📖", anglu: "🔤", gamta: "🌱", pasaulis: "🌍",
    visuomene: "🏛️", daile: "🎨", muzika: "🎵", technologijos: "🔧", fizinis: "⚽",
    informatika: "💻", tikyba: "🕊️", etika: "🤝", klase: "👥", kita: "📌",
  };
  var ICON_TRAINER = "🎯";
  var ICON_OTHER = "📘";
  var KIND_TAGS = { test: "Kontrolinis", homework: "Namų darbai", trainer: "Treniruotė", extra: "Papildomai" };
  var LINK_KINDS = ["video", "pdf", "doc", "post", "other"];
  var LANES = ["today", "later", "parent"];
  var DAY_BONUS = 10; // only for the mock and for an older server; the server's own is in plan_day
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

  // ---- words ----

  // Lithuanian number forms: forms = [1, 2–9, 0 and 10–20] e.g.
  // ["darbas", "darbai", "darbų"].
  function plural(n, forms) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (b === 1 && a !== 11) return forms[0];
    if (b >= 2 && b <= 9 && (a < 10 || a > 20)) return forms[1];
    return forms[2];
  }

  // ---- the address ----

  var MOCKS = ["1", "stale", "empty", "later", "free"];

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
    return {
      who: q.who === "l" ? "l" : "h",
      day: parseDate(q.date) || todayIso,
      mock: MOCKS.indexOf(q.mock) >= 0 ? q.mock : null,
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

  function subjectIcon(subject, kind) {
    if (kind === "trainer") return ICON_TRAINER;
    return ICONS[subject] || ICON_OTHER;
  }

  // A lesson without a lane (an older server or writer) is the day's own work.
  function laneOf(lesson) {
    return lesson && LANES.indexOf(lesson.lane) >= 0 ? lesson.lane : "today";
  }

  // {number, tag}: "52 pamoka" or the text as given, and the kind's tag.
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

  // The large link button: a picture by kind; a Classroom post says what it is.
  var LINK_ICONS = { video: "🎬", pdf: "📄", doc: "📄", post: "🏫", other: "🔗" };
  function linkButton(link) {
    return { icon: LINK_ICONS[link.kind] || LINK_ICONS.other,
      text: link.kind === "post" ? "Atidaryti Classroom" : link.label };
  }

  function isOpen(step) { return !!step && step.state === "open"; }
  function isConfirmed(step) { return !!step && (step.state === "approved" || step.state === "auto_done"); }
  function openSteps(lesson) { return (lesson.steps || []).filter(isOpen).length; }

  function sumPoints(lessons) {
    var n = 0;
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) { n += +s.points || 0; });
    });
    return n;
  }

  // The sum of the lessons' minutes, rounded up to 5; null when none is known.
  function roundMinutes(lessons) {
    var sum = 0, known = false;
    (lessons || []).forEach(function (l) {
      var m = l && l.minutes;
      if (typeof m === "number" && isFinite(m) && m >= 0) { sum += m; known = true; }
    });
    return known ? Math.ceil(sum / 5) * 5 : null;
  }

  function minutesText(m) { return m == null ? "" : "apie " + m + " min"; }

  // ---- the stops of a day ----

  // A stop's (or a postponed card's) name: the subject's name; a trainer
  // card „Treniruotė · Matematika“, so two trainer stops can be told apart.
  function lessonName(lesson) {
    var subject = subjectLabel(lesson && lesson.subject);
    if (!lesson || lesson.kind !== "trainer") return subject;
    return subject ? KIND_TAGS.trainer + " · " + subject : KIND_TAGS.trainer;
  }

  // What a closed stop's line says after its name: the first lesson's number
  // and title („12 pamoka · Nykštuko kepurė“; the title alone for a card
  // without a number) and „+ n“ when the stop holds more lessons.
  function stopWhat(stop) {
    var ls = stop && stop.lessons || [];
    if (!ls.length) return { what: "", more: "" };
    var first = ls[0];
    var title = first.title == null ? "" : String(first.title).trim();
    return {
      what: [lessonHeading(first).number, title].filter(Boolean).join(" · "),
      more: ls.length > 1 ? "+ " + (ls.length - 1) : "",
    };
  }

  // The `today` lessons, in server order, as stops: neighbouring lessons of
  // one subject are one stop; every trainer lesson is a stop of its own.
  // The page never re-sorts.
  function stops(lessons) {
    var out = [];
    (lessons || []).forEach(function (l) {
      if (laneOf(l) !== "today") return;
      var last = out[out.length - 1];
      if (last && !last.trainer && l.kind !== "trainer" && last.subject === l.subject) {
        last.lessons.push(l);
      } else {
        out.push({ key: String(l.id), subject: l.subject, trainer: l.kind === "trainer", lessons: [l] });
      }
    });
    out.forEach(function (s) {
      s.icon = subjectIcon(s.subject, s.trainer ? "trainer" : "");
      s.label = lessonName(s.lessons[0]);
      var w = stopWhat(s);
      s.what = w.what === s.label ? "" : w.what; // „Klasės valandėlė“ once, not twice
      s.more = w.more;
      s.minutes = roundMinutes(s.lessons);
      s.points = sumPoints(s.lessons);
      s.passed = s.lessons.every(function (l) { return openSteps(l) === 0; });
    });
    return out;
  }

  // Which stop is open: the chosen one if it is still there, else the first
  // that is not passed; -1 when every stop is passed (or there is none).
  function pickStop(list, chosenKey) {
    var i;
    if (chosenKey != null) {
      for (i = 0; i < list.length; i++) if (list[i].key === chosenKey) return i;
    }
    for (i = 0; i < list.length; i++) if (!list[i].passed) return i;
    return -1;
  }

  // The next stop that is not passed after `from`, going round; -1 if none.
  function nextStop(list, from) {
    for (var k = 1; k <= list.length; k++) {
      var i = (from + k) % list.length;
      if (!list[i].passed) return i;
    }
    return -1;
  }

  // ---- postponed work ----

  // The `later` lessons that still have an open step, in server order.
  function laterOpen(lessons) {
    return (lessons || []).filter(function (l) { return laneOf(l) === "later" && openSteps(l) > 0; });
  }

  // "3 darbai iš anksčiau palauks, kol baigsi šiandienos."
  function waitingLine(n) {
    return n + " " + plural(n, ["darbas", "darbai", "darbų"]) + " iš anksčiau palauks, kol baigsi šiandienos.";
  }

  // What the child's view of a day is:
  //   empty  — nothing for the child (no today and no later lesson)
  //   free   — no today lesson: straight to the postponed list
  //   path   — the stops
  //   passed — the day's own work is finished: reward, then postponed work
  function dayMode(lessons, stars) {
    var mine = (lessons || []).filter(function (l) { return laneOf(l) !== "parent"; });
    if (!mine.length) return "empty";
    if (!mine.some(function (l) { return laneOf(l) === "today"; })) return "free";
    return stars && stars.passed ? "passed" : "path";
  }

  // ---- what a step shows ----

  // mark: empty | lock | auto (open), tick (the child's tap on a child step),
  // clock (the child's tap on a parent or auto step), done (confirmed).
  function stepView(step, lesson, todayIso) {
    var c = step.confirm, st = step.state, v;
    if (isConfirmed(step)) v = { mark: "done", sub: "", star: true };
    else if (st === "ticked") {
      v = c === "child" ? { mark: "tick", sub: "" }
        : { mark: "clock", sub: c === "parent" ? "Laukia tėvų" : "Laukia patikrinimo" };
    } else if (c === "parent") v = { mark: "lock", sub: "Parodyk tėvams" };
    else if (c === "auto") v = { mark: "auto", sub: "Pasižymės savaime" };
    else v = { mark: "empty", sub: "" };
    v.star = !!v.star;
    v.tappable = st === "open" || st === "ticked";
    v.pressed = st !== "open";
    v.points = "+" + (+step.points || 0);
    v.handIn = step.kind === "hand_in" ? handInLine(lesson, todayIso) : "";
    return v;
  }

  // The state a tap asks for (open <-> ticked), or null for a confirmed step.
  function tapState(step) {
    if (step.state === "open") return "ticked";
    if (step.state === "ticked") return "open";
    return null;
  }

  // "Classroom → Dailė · iki gruodžio 8 d." for the child: where, and the
  // date only while it is today or later (no overdue numbers for the child).
  function handInLine(lesson, todayIso) {
    var h = lesson && lesson.hand_in && typeof lesson.hand_in === "object" ? lesson.hand_in : null;
    if (!h) return "";
    var where = typeof h.where === "string" ? h.where : "";
    var due = parseDate(h.due);
    var when = !due || !todayIso || due < todayIso ? ""
      : (due === todayIso ? "iki šiandien" : "iki " + shortDate(due));
    return [where, when].filter(Boolean).join(" · ");
  }

  // ---- points ----

  // The day's stars: the server's, or, from a server without them, what the
  // lessons say (no week numbers then).
  function starsOf(data) {
    if (data && data.stars && typeof data.stars === "object") return data.stars;
    var lessons = data && data.lessons || [];
    var today = 0, waiting = 0, own = 0, ownOpen = 0;
    lessons.forEach(function (l) {
      (l.steps || []).forEach(function (s) {
        if (!isOpen(s)) today += +s.points || 0;
        if (s.state === "ticked") waiting += +s.points || 0;
        if (laneOf(l) === "today") { own++; if (isOpen(s)) ownOpen++; }
      });
    });
    var passed = own > 0 && ownOpen === 0;
    return { today: today + (passed ? DAY_BONUS : 0), week: null, waiting_week: waiting,
      day_bonus: DAY_BONUS, passed: passed };
  }

  // The stars after one step changed from `before` to `after`, on screen at
  // once; `passed` is the day's new state (the server's day_passed).
  function starsAfter(stars, before, after, passed) {
    var s = {};
    Object.keys(stars || {}).forEach(function (k) { s[k] = stars[k]; });
    var p = +after.points || 0;
    var d = (isOpen(before) ? 0 : p) * -1 + (isOpen(after) ? 0 : p);
    var w = (before.state === "ticked" ? -p : 0) + (after.state === "ticked" ? p : 0);
    var bonus = +s.day_bonus || 0;
    var b = passed === !!s.passed ? 0 : (passed ? bonus : -bonus);
    if (typeof s.today === "number") s.today += d + b;
    if (typeof s.week === "number") s.week += d + b;
    if (typeof s.waiting_week === "number") s.waiting_week += w;
    s.passed = !!passed;
    return s;
  }

  // "⭐ 34 šią savaitę"; "⭐ 12 šiandien" when the week is not known.
  function starsPill(stars) {
    if (!stars) return "";
    if (typeof stars.week === "number") return "⭐ " + stars.week + " šią savaitę";
    return typeof stars.today === "number" ? "⭐ " + stars.today + " šiandien" : "";
  }

  // "+10 už visą dieną · šiandien iš viso 37"
  function rewardLine(stars) {
    return "+" + (stars && stars.day_bonus || 0) + " už visą dieną · šiandien iš viso " + (stars && stars.today || 0);
  }

  // ---- the parents' panel ----

  // „Laukia patvirtinimo“: the day's ticked child and parent steps (selected)
  // and the open parent steps (not selected).
  function approvable(lessons) {
    var out = [];
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) {
        var ticked = s.state === "ticked" && (s.confirm === "child" || s.confirm === "parent");
        var open = s.state === "open" && s.confirm === "parent";
        if (!ticked && !open) return;
        out.push({ id: s.id, label: s.label, subject: subjectLabel(l.subject), lesson: l.title,
          points: +s.points || 0, ticked: ticked });
      });
    });
    return out;
  }

  // The same rows in the three groups of the list, each in server order:
  //   ticked  — what the child says is done, from any lesson of the day,
  //             whatever its lane (selected);
  //   today   — the open parent steps of the `today` lessons (not selected);
  //   earlier — the open parent steps of the `later` and `parent` lessons,
  //             folded under „Iš ankstesnių dienų (n)“ (not selected).
  // Every row of approvable() is in exactly one group.
  function approvalGroups(lessons) {
    var g = { ticked: [], today: [], earlier: [] };
    var lane = {};
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) { lane[s.id] = laneOf(l); });
    });
    approvable(lessons).forEach(function (row) {
      if (row.ticked) g.ticked.push(row);
      else if (lane[row.id] === "today") g.today.push(row);
      else g.earlier.push(row);
    });
    return g;
  }

  // „Iš ankstesnių dienų (3)“
  function earlierTitle(n) { return "Iš ankstesnių dienų (" + n + ")"; }

  // „Patvirtinta šiandien“: the day's steps a parent approved on `iso` (the
  // device's own date of approved_at).
  function approvedOn(lessons, iso) {
    var out = [];
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) {
        if (s.state !== "approved" || !s.approved_at) return;
        var t = new Date(s.approved_at);
        if (isNaN(t.getTime()) || isoFromDate(t) !== iso) return;
        out.push({ id: s.id, label: s.label, subject: subjectLabel(l.subject), lesson: l.title,
          points: +s.points || 0 });
      });
    });
    return out;
  }

  // The server's uploads, or, from a server without them, the day's own
  // lessons with an open hand-in, in the same order.
  function uploadsOf(data) {
    if (data && Array.isArray(data.uploads)) return data.uploads;
    var out = [];
    (data && data.lessons || []).forEach(function (l) {
      var h = l.hand_in;
      if (!h || h.state !== "open") return;
      out.push({ id: l.id, subject: l.subject, kind: l.kind, title: l.title, where: h.where,
        due: parseDate(h.due), lane: laneOf(l), day: data.day });
    });
    return out.sort(function (a, b) {
      if (a.due === b.due) return 0;
      if (!a.due) return 1;
      if (!b.due) return -1;
      return a.due < b.due ? -1 : 1;
    });
  }

  // „Įkelti į Classroom“: one line each; the `parent` lane ones apart (they
  // are folded under „Seni darbai (n)“). A parent-lane hand-in due today or
  // later is not old: the builder gives that lane also to work whose do day is
  // past the built days, and it stays in the main list.
  function uploadRows(uploads, todayIso) {
    var main = [], old = [];
    (uploads || []).forEach(function (u) {
      var due = parseDate(u.due);
      var when = !due ? "be termino"
        : (due < todayIso ? "vėluoja nuo " + shortDate(due)
          : (due === todayIso ? "iki šiandien" : "iki " + shortDate(due)));
      var row = { id: u.id, subject: subjectLabel(u.subject), title: u.title || "",
        where: typeof u.where === "string" ? u.where : "", when: when, late: !!due && due < todayIso };
      (laneOf(u) === "parent" && !(due && due >= todayIso) ? old : main).push(row);
    });
    return { main: main, old: old };
  }

  // A lesson list with one step swapped for another copy of it.
  function replaceStep(lessons, step) {
    return (lessons || []).map(function (l) {
      if (!(l.steps || []).some(function (s) { return s.id === step.id; })) return l;
      var copy = {};
      Object.keys(l).forEach(function (k) { copy[k] = l[k]; });
      copy.steps = l.steps.map(function (s) { return s.id === step.id ? step : s; });
      return copy;
    });
  }

  // done = approved or auto_done; a ticked step is not done yet, it waits.
  function progress(lessons) {
    var done = 0, waiting = 0, total = 0;
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) {
        total++;
        if (isConfirmed(s)) done++;
        else if (s.state === "ticked") waiting++;
      });
    });
    return { done: done, total: total, waiting: waiting, pct: total ? Math.round(100 * done / total) : 0 };
  }

  // ---- the child's screen: what a tap and a read do ----
  //
  // `ui` is the part of the page's state these functions need:
  //   data        the plan_day answer with the page's own taps on top
  //   chosen      the key of the open stop (null: the first not passed)
  //   view        {stop: key} or {lesson: id}, opened with „Atgal“
  //   handOpened  the key of a stop the child opened by hand on this visit
  //   holdUntil   taps on the day are ignored until this time (ms)
  //   failedStep  the step whose tap could not be saved (its calm line)
  //   seq         goes up with every tap and every tap's answer
  // None of them changes its input; each returns a new `ui`.

  var TAP_HOLD_MS = 600;

  function copyOf(o) {
    var c = {};
    Object.keys(o || {}).forEach(function (k) { c[k] = o[k]; });
    return c;
  }

  function findStep(lessons, id) {
    var hit = null;
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) { if (s.id === id) hit = { step: s, lesson: l }; });
    });
    return hit;
  }

  // A second tap that lands on what has just appeared under the finger.
  function tapHeld(ui, nowMs) { return nowMs < (+ui.holdUntil || 0); }

  // A tap, on screen at once. Null when the step cannot be tapped.
  // `undo` is what a failed save puts back.
  function tapStart(ui, id, nowMs) {
    var data = ui.data;
    var hit = data && findStep(data.lessons, id);
    var next = hit && tapState(hit.step);
    if (!next) return null;
    var before = hit.step;
    var after = copyOf(before);
    after.state = next;

    var listBefore = stops(data.lessons);
    var st = starsOf(data);
    var d = copyOf(data);
    d.lessons = replaceStep(data.lessons, after);
    d.stars = starsAfter(st, before, after, st.passed);
    var out = copyOf(ui);
    out.data = d;
    out.failedStep = null;
    out.seq = (+ui.seq || 0) + 1;

    // a stop that has just been passed opens the next one by itself
    var stopPassed = false, lessonClosed = false;
    var listAfter = stops(d.lessons);
    for (var i = 0; i < listAfter.length; i++) {
      var was = listBefore[i];
      if (was && was.key === listAfter[i].key && !was.passed && listAfter[i].passed) {
        stopPassed = true;
        var nx = nextStop(listAfter, i);
        out.chosen = nx >= 0 ? listAfter[nx].key : null;
        if (out.view && out.view.stop === listAfter[i].key) out.view = null;
        break;
      }
    }
    // a postponed lesson with nothing open left goes back to the list
    if (out.view && out.view.lesson === String(hit.lesson.id) && laneOf(hit.lesson) !== "today") {
      var now = findStep(d.lessons, id);
      if (now && openSteps(now.lesson) === 0) { lessonClosed = true; out.view = null; }
    }
    if (stopPassed || lessonClosed) out.holdUntil = nowMs + TAP_HOLD_MS;

    return { ui: out, before: before, after: after, next: next,
      stopPassed: stopPassed, lessonClosed: lessonClosed,
      undo: { before: before, chosen: ui.chosen, view: ui.view } };
  }

  // The server's answer to a tap: its step replaces the page's, its
  // day_passed decides the reward. dayJustPassed: the reward appears now.
  function tapSaved(ui, res, sent) {
    var server = {};
    Object.keys(res).forEach(function (k) { if (k !== "day_passed") server[k] = res[k]; });
    var data = ui.data;
    var st = starsOf(data);
    var hit = findStep(data.lessons, server.id);
    var cur = hit ? hit.step : sent;
    var d = copyOf(data);
    d.lessons = replaceStep(data.lessons, server);
    d.stars = starsAfter(st, cur, server, typeof res.day_passed === "boolean" ? res.day_passed : st.passed);
    var out = copyOf(ui);
    out.data = d;
    out.seq = (+ui.seq || 0) + 1;
    var dayJustPassed = !st.passed && d.stars.passed;
    if (dayJustPassed) out.view = null;
    return { ui: out, dayJustPassed: dayJustPassed };
  }

  // A tap that could not be saved: everything it did on screen goes back
  // (the mark, the points, the stop or lesson that was open), and the
  // calm line stands next to that step.
  function tapFailed(ui, id, undo) {
    var out = copyOf(ui);
    var hit = ui.data && findStep(ui.data.lessons, id);
    if (hit) {
      var st = starsOf(ui.data);
      var d = copyOf(ui.data);
      d.lessons = replaceStep(ui.data.lessons, undo.before);
      d.stars = starsAfter(st, hit.step, undo.before, st.passed);
      out.data = d;
    }
    out.chosen = undo.chosen;
    out.view = undo.view;
    out.failedStep = id;
    out.seq = (+ui.seq || 0) + 1;
    return out;
  }

  // A plan_day answer. `sentSeq` is ui.seq when the read was sent; `pending`
  // the number of taps still on their way. An answer that a tap overtook
  // is dropped (again: read once more; with a tap pending, its own answer
  // reads again). A fresh answer replaces the day; if the open stop turns
  // out finished and the child did not open it by hand, the next opens.
  function readArrived(ui, res, sentSeq, pending) {
    if (pending > 0) return { use: false, again: false };
    if (sentSeq !== (+ui.seq || 0)) return { use: false, again: true };
    var out = copyOf(ui);
    out.data = res;
    out.failedStep = null;
    var advanced = false;
    var list = stops(res.lessons);
    if (out.chosen != null && out.chosen !== out.handOpened && dayMode(res.lessons, starsOf(res)) === "path") {
      for (var i = 0; i < list.length; i++) {
        if (list[i].key !== out.chosen) continue;
        if (list[i].passed) {
          var nx = nextStop(list, i);
          out.chosen = nx >= 0 ? list[nx].key : null;
          advanced = true;
        }
        break;
      }
    }
    return { use: true, ui: out, advanced: advanced };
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
    return String(s == null ? "" : s).replace(/[​‌‍﻿]/g, "").trim();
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

  // ---- the ?mock= fixtures (made-up lessons, example.org links) ----

  function mockStep(key, kind, label, confirm, points, state) {
    return { id: key, step_key: key, kind: kind, label: label, confirm: confirm, points: points,
      state: state || "open", ticked_at: null, approved_at: null, sort: 0 };
  }

  function mockLesson(id, subject, kind, lane, minutes, no, title, extra, steps) {
    var l = { id: id, subject: subject, kind: kind, lane: lane, minutes: minutes, lesson_no: no,
      title: title, note: "", hand_in: null, source: "classroom", links: [], steps: steps };
    Object.keys(extra || {}).forEach(function (k) { l[k] = extra[k]; });
    return l;
  }

  function handInAt(where, due) { return { where: where, due: due, state: "open" }; }

  function mockLessons(who, day) {
    var V = function (u) { return "https://example.org/" + u; };
    if (who === "l") {
      return [
        mockLesson("l1", "matematika", "lesson", "today", 15, "38", "Daugyba iš 2",
          { note: "Skaičiuok garsiai.", links: [
            { label: "Vaizdo pamoka", url: V("l/daugyba-2"), kind: "video" },
            { label: "Užduočių lapas", url: V("l/daugyba-2.pdf"), kind: "pdf" }] },
          [mockStep("l1-a", "video", "Peržiūrėk vaizdo pamoką", "child", 2),
           mockStep("l1-b", "workbook", "Pratybos, p. 22: 1–3 užduotys", "parent", 5),
           mockStep("l1-c", "eduka", "Eduka: „Daugyba iš 2“", "auto", 5)]),
        mockLesson("l2", "lietuviu", "lesson", "today", 15, "41", "Gyvūno aprašymas",
          { links: [{ label: "Pavyzdys: „Ežys“", url: V("l/ezys"), kind: "doc" }] },
          [mockStep("l2-a", "read", "Perskaityk pavyzdį „Ežys“", "child", 2),
           mockStep("l2-b", "notebook", "Parašyk tris sakinius apie voverę", "parent", 5)]),
        mockLesson("l3", "lietuviu", "trainer", "today", 10, "", "Skiemenų treniruotė", {},
          [mockStep("l3-a", "trainer", "Atlik šios dienos rinkinį", "auto", 5)]),
        mockLesson("l11", "matematika", "trainer", "today", 5, "", "Daugybos lentelė", {},
          [mockStep("l11-a", "trainer", "Atlik šios dienos rinkinį", "auto", 3)]),
        mockLesson("l4", "pasaulis", "lesson", "today", 10, "19", "Žiemos paukščiai",
          { links: [{ label: "Classroom įrašas", url: V("classroom/l-pasaulis-19"), kind: "post" }] },
          [mockStep("l4-a", "video", "Peržiūrėk filmuką", "child", 2)]),
        mockLesson("l5", "klase", "lesson", "today", 5, "", "Klasės valandėlė", {},
          [mockStep("l5-a", "other", "Pasakyk mokytojai, kaip sekasi", "child", 1)]),
        mockLesson("l6", "pasaulis", "homework", "later", 20, "", "Kur aš gyvenu?",
          { hand_in: handInAt("Classroom → Pasaulio pažinimas", shiftDate(day, -6)) },
          [mockStep("l6-a", "notebook", "Nupiešk savo gatvę", "parent", 5),
           mockStep("l6-b", "hand_in", "Piešinys įkeltas į Classroom", "auto", 3)]),
        mockLesson("l7", "anglu", "test", "later", 15, "", "Unit 3: žodžių testas",
          { hand_in: handInAt("Classroom → Anglų kalba", shiftDate(day, -1)) },
          [mockStep("l7-a", "notebook", "Atlik testą ant lapo", "parent", 10),
           mockStep("l7-b", "hand_in", "Testo nuotrauka įkelta", "auto", 3)]),
        mockLesson("l8", "matematika", "homework", "later", 10, "", "Uždaviniai apie gyvūnus",
          { hand_in: handInAt("Classroom → Matematika", shiftDate(day, 2)) },
          [mockStep("l8-a", "workbook", "Pratybos, p. 18", "parent", 5)]),
        mockLesson("l9", "lietuviu", "homework", "later", 15, "", "Bailusis Liūtas", {},
          [mockStep("l9-a", "read", "Perskaityk pasaką", "child", 3)]),
        mockLesson("l10", "anglu", "test", "parent", null, "", "Unit 2 testas",
          { hand_in: handInAt("Classroom → Anglų kalba", shiftDate(day, -45)) },
          [mockStep("l10-a", "hand_in", "Įkelta į Classroom", "auto", 3)]),
      ];
    }
    return [
      mockLesson("m1", "matematika", "lesson", "today", 20, "52", "Dalyba kampu iš dviženklio skaičiaus",
        { note: "Pirma peržiūrėk vaizdo pamoką.", links: [
          { label: "Vaizdo pamoka", url: V("video/52"), kind: "video" },
          { label: "Užduočių lapas", url: V("lapas-52.pdf"), kind: "pdf" }] },
        [mockStep("m1-a", "textbook", "Vadovėlis, p. 46–47: perskaityk taisyklę ir pavyzdžius", "child", 2),
         mockStep("m1-b", "workbook", "Pratybos, p. 31: 1–4 užduotys", "parent", 5),
         mockStep("m1-c", "eduka", "Eduka: „Dalyba kampu“", "auto", 5)]),
      mockLesson("m2", "matematika", "lesson", "today", 10, "53", "Dalybos patikrinimas", {},
        [mockStep("m2-a", "notebook", "Sąsiuvinyje išspręsk 3 dalybos pavyzdžius", "child", 2)]),
      mockLesson("m3", "matematika", "trainer", "today", 15, "", "Laikas ir lygtys", {},
        [mockStep("m3-a", "trainer", "Atlik šios dienos rinkinį", "auto", 5)]),
      mockLesson("m4", "anglu", "lesson", "today", 15, "", "Unit 7: My day",
        { links: [{ label: "Classroom įrašas", url: V("classroom/unit-7"), kind: "post" }] },
        [mockStep("m4-a", "video", "Peržiūrėk vaizdo įrašą", "child", 2),
         mockStep("m4-b", "workbook", "Pratybos, p. 60: 1–2 užduotys", "parent", 3)]),
      mockLesson("m11", "lietuviu", "trainer", "today", 10, "", "Skaitymas ir supratimas", {},
        [mockStep("m11-a", "trainer", "Atlik šios dienos rinkinį", "auto", 5)]),
      mockLesson("m5", "gamta", "lesson", "today", 15, "27", "Vandens apytakos ratas",
        { links: [{ label: "Filmukas", url: V("vandens-ratas"), kind: "video" }] },
        [mockStep("m5-a", "video", "Peržiūrėk filmuką", "child", 2),
         mockStep("m5-b", "textbook", "Vadovėlis, p. 40–41", "child", 2)]),
      mockLesson("m6", "visuomene", "homework", "later", 25, "", "Verslo planas",
        { hand_in: handInAt("Classroom → Visuomeninis ugdymas", shiftDate(day, -3)) },
        [mockStep("m6-a", "notebook", "Užrašyk savo verslo idėją", "child", 3),
         mockStep("m6-b", "hand_in", "Planas įkeltas į Classroom", "auto", 3)]),
      mockLesson("m7", "anglu", "test", "later", 20, "", "Unit 6 testas",
        { hand_in: handInAt("Classroom → Anglų kalba → „Unit 6 Test“", shiftDate(day, -1)) },
        [mockStep("m7-a", "notebook", "Atlik testą ant lapo", "parent", 10),
         mockStep("m7-b", "hand_in", "Testo nuotrauka įkelta į Classroom", "auto", 3)]),
      mockLesson("m8", "daile", "homework", "later", 30, "", "Žiemos peizažas",
        { hand_in: handInAt("Classroom → Dailė", shiftDate(day, 4)) },
        [mockStep("m8-a", "notebook", "Nupiešk žiemos peizažą", "parent", 5),
         mockStep("m8-b", "hand_in", "Darbo nuotrauka įkelta į Classroom", "auto", 3)]),
      mockLesson("m9", "technologijos", "homework", "later", 20, "", "Kalėdinis žaisliukas", {},
        [mockStep("m9-a", "other", "Pagamink žaisliuką iš popieriaus", "parent", 5)]),
      mockLesson("m10", "muzika", "homework", "parent", null, "", "Rugsėjo darbai",
        { hand_in: handInAt("Classroom → Muzika", shiftDate(day, -60)) },
        [mockStep("m10-a", "hand_in", "Įkelta į Classroom", "auto", 3)]),
    ];
  }

  // variant: "1" a day at its start, "later" the same day with its own work
  // done, "free" a day with no lessons of its own, "stale" a day last written
  // long ago, "empty" a day with no plan. Sundays have no plan either.
  // The week's earlier days count MOCK_EARLIER points.
  var MOCK_EARLIER = 24;
  function mockDay(who, day, variant, nowMs) {
    var now = nowMs == null ? Date.now() : nowMs;
    var lessons = [];
    if (variant !== "empty" && parts(day).getUTCDay() !== 0) {
      lessons = mockLessons(who, day);
      if (variant === "free") {
        lessons = lessons.filter(function (l) { return l.lane !== "today"; });
      } else if (variant === "later") {
        lessons.forEach(function (l) {
          if (l.lane !== "today") return;
          l.steps.forEach(function (s) {
            s.state = s.confirm === "auto" ? "auto_done" : (s.confirm === "parent" ? "approved" : "ticked");
            if (s.state === "approved") s.approved_at = new Date(now - 30 * 60 * 1000).toISOString();
          });
        });
      }
    }
    var p = progress(lessons);
    var stars = starsOf({ lessons: lessons });
    stars.week = stars.today + MOCK_EARLIER;
    return {
      learner: who, day: day, lessons: lessons,
      progress: { done: p.done, total: p.total }, waiting: p.waiting,
      updated_at: !lessons.length ? null
        : new Date(now - (variant === "stale" ? 60 : 2) * 60 * 60 * 1000).toISOString(),
      stars: stars,
      uploads: uploadsOf({ lessons: lessons, day: day }),
    };
  }

  global.PlanCore = {
    isoFromDate: isoFromDate, parseDate: parseDate, shiftDate: shiftDate,
    shortDate: shortDate, dateLabel: dateLabel, plural: plural,
    readParams: readParams, pageUrl: pageUrl,
    subjectLabel: subjectLabel, subjectIcon: subjectIcon, laneOf: laneOf,
    lessonHeading: lessonHeading, safeLinks: safeLinks, linkButton: linkButton,
    isOpen: isOpen, isConfirmed: isConfirmed, openSteps: openSteps, sumPoints: sumPoints,
    roundMinutes: roundMinutes, minutesText: minutesText,
    lessonName: lessonName, stopWhat: stopWhat,
    stops: stops, pickStop: pickStop, nextStop: nextStop,
    laterOpen: laterOpen, waitingLine: waitingLine, dayMode: dayMode,
    stepView: stepView, tapState: tapState, handInLine: handInLine,
    starsOf: starsOf, starsAfter: starsAfter, starsPill: starsPill, rewardLine: rewardLine,
    approvable: approvable, approvalGroups: approvalGroups, earlierTitle: earlierTitle,
    approvedOn: approvedOn, uploadsOf: uploadsOf, uploadRows: uploadRows,
    replaceStep: replaceStep, progress: progress,
    TAP_HOLD_MS: TAP_HOLD_MS, tapHeld: tapHeld, tapStart: tapStart, tapSaved: tapSaved,
    tapFailed: tapFailed, readArrived: readArrived,
    loginOutcome: loginOutcome, setupOutcome: setupOutcome, setupCheck: setupCheck,
    cleanSetupCode: cleanSetupCode,
    isStale: isStale, refreshedLabel: refreshedLabel,
    mockDay: mockDay,
  };
})(typeof window !== "undefined" ? window : this);
