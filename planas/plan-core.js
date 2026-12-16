// Pure logic of the plan page (/planas/, SPEC.md §14): dates, what a day
// holds (one task a screen), the old-work pool, what a task screen shows, the
// day's plan, the stars screen, the parents' lists, and the ?mock= fixtures.
// No DOM and no network, so node can test it (tests/plan.test.js). plan.js
// does the rendering and the RPC calls.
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
  // One picture per subject code (the builder's codes): the fallback when a
  // sticker file is missing.
  var ICONS = {
    matematika: "🔢", lietuviu: "📖", anglu: "🔤", gamta: "🌱", pasaulis: "🌍",
    visuomene: "🏛️", daile: "🎨", muzika: "🎵", technologijos: "🔧", fizinis: "⚽",
    informatika: "💻", tikyba: "🕊️", etika: "🤝", klase: "👥", kita: "📌",
  };
  var ICON_OTHER = "📘";
  // Sticker files in planas/stickers/: s-<code>.png per subject (etika shows
  // tikyba's), and per child <who>-hello, -end, -stars, -back, -rew-1…5.
  var STICKER_SUBJECTS = ["matematika", "lietuviu", "anglu", "gamta", "pasaulis", "visuomene",
    "daile", "muzika", "technologijos", "fizinis", "informatika", "tikyba", "klase", "kita"];
  var CHARACTER = { h: "👽", l: "💍" }; // the site's own marks for H and L
  var REWARD_EMOJI = ["🌟", "🎉", "👏", "🚀", "🏅"];
  var CHARACTER_POSES = ["hello", "end", "stars", "back"];
  var REWARDS = 5;
  var KIND_TAGS = { test: "Kontrolinis", homework: "Namų darbai", trainer: "Treniruotė", extra: "Papildomai" };
  var LINK_KINDS = ["video", "pdf", "doc", "post", "other"];
  var LANES = ["today", "later", "parent"];
  var MAIN_SUBJECTS = ["lietuviu", "matematika", "anglu"];
  var CLASSROOM_TODO = "https://classroom.google.com/a/not-turned-in/all";
  var DAY_BONUS = 10; // only for the mock and for an older server; the server's own is in plan_day
  var OLD_BONUS = 5;  // the same for the old-work bonus; the server's own is plan_day's old_bonus
  var STALE_MS = 36 * 60 * 60 * 1000;
  var REFRESH_HOUR = 8; // from this hour on, today's plan should carry today's refresh
  var WEEK_GOAL = 5; // old tasks a week
  var NOTE_LINES = 6;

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

  // The Monday of the week of `iso`.
  function mondayOf(iso) {
    return shiftDate(iso, -((parts(iso).getUTCDay() + 6) % 7));
  }

  // The device's calendar date of a timestamp, or null.
  function isoOfStamp(s) {
    if (!s) return null;
    var t = new Date(s);
    return isNaN(t.getTime()) ? null : isoFromDate(t);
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

  var MOCKS = ["1", "stale", "empty", "later", "free", "returned", "back", "end", "done", "stars", "yesterday"];

  // ?who=h|l (default h), ?date=YYYY-MM-DD (default: today), ?sound=0 (no
  // sound), ?mock=…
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
      sound: q.sound !== "0",
    };
  }

  // The same page for another learner or day. Today needs no date=, so a
  // bookmark keeps opening the current day.
  function pageUrl(p, todayIso) {
    var out = "?who=" + (p.who === "l" ? "l" : "h");
    if (p.day && p.day !== todayIso) out += "&date=" + p.day;
    if (p.sound === false) out += "&sound=0";
    if (p.mock) out += "&mock=" + p.mock;
    return out;
  }

  // The parents' switch between the children: the same address with only
  // `who` changed. Every other parameter stays as it was typed (date, sound,
  // mock, anything else), and so does the hash (#patvirtinti).
  function switchUrl(search, hash, who) {
    var w = who === "l" ? "l" : "h";
    var pairs = [], put = false;
    String(search || "").replace(/^\?/, "").split("&").forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf("=");
      var k = i < 0 ? kv : kv.slice(0, i);
      var key;
      try { key = decodeURIComponent(k); } catch (e) { key = k; }
      if (key === "who") {
        if (!put) pairs.push("who=" + w);
        put = true;
        return;
      }
      pairs.push(kv);
    });
    if (!put) pairs.unshift("who=" + w);
    return "?" + pairs.join("&") + (hash && hash.charAt(0) === "#" ? hash : "");
  }

  // The parents' title: whose panel it is, and the date when it is not today.
  function parentsTitle(who, dayIso, todayIso) {
    var t = "Tėvams · " + (who === "l" ? "L" : "H");
    return dayIso && dayIso !== todayIso ? t + " · " + shortDate(dayIso) : t;
  }

  // ---- lessons, steps, links ----

  function subjectLabel(subject) {
    var s = String(subject == null ? "" : subject);
    if (SUBJECTS[s]) return SUBJECTS[s];
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
  }

  // The subject's emoji: what a missing sticker falls back to.
  function subjectIcon(subject) {
    return ICONS[subject] || ICON_OTHER;
  }

  // A lesson without a lane (an older server or writer) is the day's own work.
  function laneOf(lesson) {
    return lesson && LANES.indexOf(lesson.lane) >= 0 ? lesson.lane : "today";
  }

  // {subject, number, tag}: "52 pamoka" or the text as given, and the kind's tag.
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

  function isOpen(step) { return !!step && step.state === "open"; }
  function isConfirmed(step) { return !!step && (step.state === "approved" || step.state === "auto_done"); }
  function openSteps(lesson) { return (lesson.steps || []).filter(isOpen).length; }
  // A reader did not find the work: open again. A missing key reads as false.
  function isReturned(step) { return isOpen(step) && step.returned === true; }
  function lessonReturned(lesson) { return (lesson && lesson.steps || []).some(isReturned); }

  function sumPoints(lessons) {
    var n = 0;
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) { n += +s.points || 0; });
    });
    return n;
  }

  // The points of the steps a „Padariau“ would tick now.
  function openPoints(lesson) {
    var n = 0;
    (lesson && lesson.steps || []).forEach(function (s) { if (isOpen(s)) n += +s.points || 0; });
    return n;
  }

  // ---- what kind of task a lesson is ----

  // trainer — the trainer's set; handin — a hand-in (a hand_in card or a
  // hand-in step); eduka — an Eduka task; lesson — everything else.
  function taskKind(lesson) {
    if (!lesson) return "lesson";
    if (lesson.kind === "trainer") return "trainer";
    var h = lesson.hand_in;
    if ((h && typeof h === "object") || (lesson.steps || []).some(function (s) { return s.kind === "hand_in"; })) {
      return "handin";
    }
    if (lesson.source === "eduka") return "eduka";
    return "lesson";
  }

  // The latest ticked_at of a lesson's steps, as the device's date, or null.
  function latestTickDay(lesson) {
    var best = null, bestT = -Infinity;
    (lesson && lesson.steps || []).forEach(function (s) {
      var t = s && s.ticked_at ? Date.parse(s.ticked_at) : NaN;
      if (!isNaN(t) && t > bestT) { bestT = t; best = s.ticked_at; }
    });
    return isoOfStamp(best);
  }

  // A lesson the child has nothing left to do in.
  function taskDone(lesson) { return openSteps(lesson) === 0; }

  // ---- the old-work pool ----

  // 0: a hand-in with a date; 1: a hand-in without one, or an Eduka task;
  // 2: Lithuanian, maths, English; 3: the rest. (The lead of missed maths
  // lessons, rank -1, is gone: maths is on the path every day, brief
  // DAY-2-page.)
  function oldRank(lesson) {
    var kind = taskKind(lesson);
    var hand = kind === "handin";
    var h = lesson.hand_in && typeof lesson.hand_in === "object" ? lesson.hand_in : null;
    if (hand && h && parseDate(h.due)) return 0;
    if (hand || lesson.source === "eduka") return 1;
    if (MAIN_SUBJECTS.indexOf(lesson.subject) >= 0) return 2;
    return 3;
  }

  // The `later` lessons with an open step, ranked: hand-ins with a date, the
  // most recent date first; then ranks 1–3, each in the server's order
  // (decision #14, fourth amendment).
  function oldPool(lessons) {
    var list = [];
    (lessons || []).forEach(function (l, i) {
      if (laneOf(l) !== "later" || openSteps(l) === 0) return;
      list.push({ l: l, i: i, r: oldRank(l), due: l.hand_in && parseDate(l.hand_in.due) });
    });
    list.sort(function (a, b) {
      if (a.r !== b.r) return a.r - b.r;
      if (a.r === 0 && a.due !== b.due) return a.due < b.due ? 1 : -1;
      return a.i - b.i;
    });
    return list.map(function (x) { return x.l; });
  }

  // ---- what a day holds ----

  // In order: returned tasks (any lane but parent); the day's own (`today`,
  // server order); old tasks done on this day (`later`, nothing open, latest
  // ticked_at on `dayIso` by the device's date); then every pool task put off
  // on this day (`putOff`, id -> true), in pool order; then pool tasks not
  // yet in the list, in pool order, while fewer than `extra` old tasks are in
  // the list (`extra`: the presses of „Dar vienas senas darbas“; no press, no
  // open old task: brief UNIFY-3-old-work-bonus). A place taken by a put-off
  // task is not handed out again. `parent` lessons never. A recording puts no
  // lesson on the path: the builder chooses the day a lesson with a recording
  // stands on (brief DAY-2-page). Each item: {id, lesson, old, returned}.
  function dayTasks(lessons, dayIso, extra, putOff) {
    var out = [], seen = {};
    function add(l, old, returned) {
      var id = String(l.id);
      if (seen[id]) return;
      seen[id] = true;
      out.push({ id: id, lesson: l, old: old, returned: returned });
    }
    var mine = (lessons || []).filter(function (l) { return laneOf(l) !== "parent"; });
    mine.forEach(function (l) { if (lessonReturned(l)) add(l, laneOf(l) === "later", true); });
    mine.forEach(function (l) { if (laneOf(l) === "today") add(l, false, false); });
    mine.forEach(function (l) {
      if (laneOf(l) === "later" && (l.steps || []).length && taskDone(l) && latestTickDay(l) === dayIso) add(l, true, false);
    });
    var pool = oldPool(mine);
    pool.forEach(function (l) { if (putOff && putOff[String(l.id)] === true) add(l, true, false); });
    var olds = out.filter(function (t) { return t.old; }).length;
    var places = Math.max(0, +extra || 0);
    pool.forEach(function (l) {
      if (olds < places && !seen[String(l.id)]) { add(l, true, false); olds++; }
    });
    return out;
  }

  // The old task the end screen's button would add, or null: the first pool
  // task not in the list, which is the one dayTasks adds after the press
  // (extraAfterPress).
  function nextOld(lessons, tasks) {
    var seen = {};
    (tasks || []).forEach(function (t) { seen[t.id] = true; });
    return oldPool((lessons || []).filter(function (l) { return laneOf(l) !== "parent"; }))
      .filter(function (l) { return !seen[String(l.id)]; })[0] || null;
  }

  // `extra` after one press of „Dar vienas senas darbas“: one more place, and
  // always one more than the old tasks already in the list (done today, put
  // off, returned, or taken on another device), so the offered task is added.
  function extraAfterPress(extra, tasks) {
    var olds = (tasks || []).filter(function (t) { return !!t && !!t.old; }).length;
    return Math.min(99, Math.max((+extra || 0) + 1, olds + 1));
  }

  // Where the day's star („+10 ⭐ už visą dieną“) stands on the path: after
  // the returned tasks and the day's own, before the old tasks (taken, done
  // today, put off). dayTasks puts those last, so it is the first old task
  // that was not handed back; the list's length when there is none.
  function finIndex(tasks) {
    var ts = tasks || [];
    for (var i = 0; i < ts.length; i++) if (ts[i].old && !ts[i].returned) return i;
    return ts.length;
  }

  // The first task not done and not skipped on this visit; -1 when none.
  function currentTask(tasks, skipped) {
    for (var i = 0; i < (tasks || []).length; i++) {
      var t = tasks[i];
      if (!taskDone(t.lesson) && !(skipped && skipped[t.id])) return i;
    }
    return -1;
  }

  // One state per task, for the path and the dots: done | skip | now | next.
  function taskStates(tasks, skipped) {
    var cur = currentTask(tasks, skipped);
    return (tasks || []).map(function (t, i) {
      if (taskDone(t.lesson)) return "done";
      if (skipped && skipped[t.id]) return "skip";
      return i === cur ? "now" : "next";
    });
  }

  // A stop of the day's path: {opens, name, sub, voice, label}. Every stop
  // whose task is not done opens that task (any order; the path's order is
  // only the suggestion); a done stop does not. `voice`: its lesson has a
  // recording the child is offered and has not heard (`media`, as
  // mediaByLesson makes it; any of the lesson's): the path shows 🎧 before the second line, and a
  // screen reader hears VOICE_MARK there instead. `label` is the button's
  // accessible name: the stop's name, „su įrašu“, its second line, and that
  // it opens the task.
  function stopInfo(task, state, media) {
    var l = task && task.lesson;
    var name = pathName(l);
    var sub = state === "skip" ? "ne šiandien" : (task && task.old ? "Iš anksčiau · " : "") + ((l && l.title) || "");
    var opens = state !== "done";
    var voice = (mediaFor(media, l) || []).some(function (e) { return !!e && !e.heard_at; });
    return { opens: opens, name: name, sub: sub, voice: voice,
      label: opens ? [name, voice ? VOICE_MARK : "", sub, "atidaryti užduotį"].filter(Boolean).join(", ") : "" };
  }

  // ---- a task screen ----

  // A task's name: the subject; a trainer task „KBL treniruotė · Matematika“.
  function taskName(lesson) {
    var subject = subjectLabel(lesson && lesson.subject) || "Kita";
    return lesson && lesson.kind === "trainer" ? "KBL treniruotė · " + subject : subject;
  }

  // A stop's name on the day's path: the task's name and, when the lesson has
  // one, its number („Matematika · 61 pamoka“).
  function pathName(lesson) {
    var number = lesson ? lessonHeading(lesson).number : "";
    return number ? taskName(lesson) + " · " + number : taskName(lesson);
  }

  // The due date as a pill: „iki šiandien“, „iki rytojaus“, „iki gruodžio 7
  // d.“; nothing without a date or once it is past (no overdue dates for the
  // child).
  function duePill(lesson, dayIso) {
    var h = lesson && lesson.hand_in && typeof lesson.hand_in === "object" ? lesson.hand_in : null;
    var due = h && parseDate(h.due);
    if (!due || !dayIso || due < dayIso) return "";
    if (due === dayIso) return "iki šiandien";
    if (due === shiftDate(dayIso, 1)) return "iki rytojaus";
    return "iki " + shortDate(due);
  }

  function noDot(s) { return String(s == null ? "" : s).trim().replace(/\.\s*$/, ""); }

  // A note longer than about six lines gets „Skaityti visą“.
  function noteLong(note) {
    var s = String(note == null ? "" : note);
    return s.length > 300 || s.split("\n").length > NOTE_LINES;
  }

  var BACK_PARENT = "Tėvai grąžino šį darbą. Pabaik jį ir pažymėk dar kartą.";
  var BACK_READER = "Classroom dar nemato tavo darbo. Įkelk dar kartą.";

  // A step a parent gave back with „Grąžinti“ (the server's returned_by; a
  // server without it never says "parent").
  function parentReturned(step) { return isReturned(step) && step.returned_by === "parent"; }

  // The line a returned task shows, or "": a step a parent gave back (any
  // kind of task) — the parents' line; else a hand-in a reader did not find —
  // the Classroom line. When both are true the parents' line wins.
  function backLine(task, kind) {
    var l = task && task.lesson;
    if ((l && l.steps || []).some(parentReturned)) return BACK_PARENT;
    if (task && task.returned && kind === "handin") return BACK_READER;
    return "";
  }

  // Under a trainer task's button once its link was opened (or when it has no
  // link) while a step is still open: the trainer's result marks the stop
  // itself (brief UNIFY-1-trainer-link).
  var TRAINER_WAIT = "Kai baigsi užduotis, sustojimas pasižymės pats.";

  // What a task screen shows. `opened`: one of its links (the main button,
  // the title or a small link) was opened on this visit. main/second:
  // {act: open | done, text, url}, or null for no button; second is the quiet
  // „Padariau“ / „Įkėliau“ beside the main button until a link was opened
  // (brief UNIFY-2-task-buttons). skip: a hand-in's „Ne šiandien“, a small
  // text link under the buttons, or null. again: the address of „Atidaryti dar
  // kartą“ (the main link, once opened), or null. titleUrl: the main link (the
  // same address the main button opens), or null; the title links to it.
  // back: the returned line (backLine), or "". wait: the trainer's line
  // (TRAINER_WAIT), or "". A trainer task never has „Padariau“: its button
  // only opens the trainer, before and after.
  function taskView(task, dayIso, opened) {
    var l = task.lesson;
    var kind = taskKind(l);
    var head = lessonHeading(l);
    var links = safeLinks(l.links);
    var post = links.filter(function (k) { return k.kind === "post"; })[0] || null;
    var top = [];
    if (task.old) top.push("Iš anksčiau");
    top.push(taskName(l));
    if (head.tag && l.kind !== "trainer") top.push(head.tag);
    else if (head.number && l.kind !== "trainer") top.push(head.number);
    var mins = typeof l.minutes === "number" && isFinite(l.minutes) && l.minutes > 0 ? l.minutes : null;
    if (mins != null) top.push("apie " + mins + " min");

    var main = null, second = null, skip = null, again = null, mainLink = null;
    if (kind === "trainer") {
      var tr = post || links[0] || null;
      mainLink = tr ? tr.url : null;
      main = tr ? { act: "open", text: "Pradėti", url: tr.url } : null;
    } else {
      // a lesson, a hand-in, an Eduka task: the link first and „Padariau“ /
      // „Įkėliau“ quiet beside it; once any link was opened, „Padariau“ /
      // „Įkėliau“ is the main button and „Atidaryti dar kartą“ a quiet link
      var first = post || links[0] || null;
      var openText = kind === "handin" ? "Atidaryti Classroom" : kind === "lesson" ? "Atidaryti pamoką" : "Pradėti";
      var done = { act: "done", text: kind === "handin" ? "Įkėliau" : "Padariau" };
      mainLink = kind === "handin" ? (post ? post.url : CLASSROOM_TODO) : first ? first.url : null;
      if (mainLink && !opened) {
        main = { act: "open", text: openText, url: mainLink };
        second = done;
      } else {
        main = done;
        again = mainLink;
      }
      if (kind === "handin") skip = { act: "skip", text: "Ne šiandien" };
    }
    var rest = links.filter(function (k) { return k.url !== mainLink; });
    var steps = kind === "lesson" || kind === "eduka"
      ? (l.steps || []).map(function (s) { return noDot(s.label); }).filter(Boolean) : [];
    var note = typeof l.note === "string" ? l.note.trim() : "";
    var back = backLine(task, kind);
    var wait = kind === "trainer" && (opened || !mainLink) && openSteps(l) > 0 ? TRAINER_WAIT : "";
    return {
      kind: kind, top: top, due: duePill(l, dayIso), title: noDot(l.title),
      titleUrl: mainLink, steps: steps, note: note, noteLong: noteLong(note), links: rest,
      main: main, second: second, skip: skip, again: again, points: openPoints(l),
      returned: !!back, back: back, wait: wait,
    };
  }

  // ---- stickers ----

  // "s-matematika" for a subject (etika shows tikyba's; unknown codes kita's),
  // with the subject's emoji for a missing file. A trainer task shows its
  // subject's sticker.
  function subjectSticker(subject) {
    var s = subject === "etika" ? "tikyba" : subject;
    return { file: "s-" + (STICKER_SUBJECTS.indexOf(s) >= 0 ? s : "kita") + ".png", emoji: subjectIcon(subject) };
  }

  // "h-hello", "l-end", …; the child's mark for a missing file.
  function characterSticker(who, pose) {
    var w = who === "l" ? "l" : "h";
    var p = CHARACTER_POSES.indexOf(pose) >= 0 ? pose : "hello";
    return { file: w + "-" + p + ".png", emoji: p === "stars" ? "⭐" : CHARACTER[w] };
  }

  // The „Puiku!“ band's sticker: the n-th (0, 1, 2, …) goes round 1…5.
  function rewardSticker(who, n) {
    var w = who === "l" ? "l" : "h";
    var k = ((Math.floor(+n || 0) % REWARDS) + REWARDS) % REWARDS;
    return { file: w + "-rew-" + (k + 1) + ".png", emoji: REWARD_EMOJI[k] };
  }

  // ---- points ----

  // The old-work bonus: the server's old_bonus, 5 when it is missing.
  function oldBonusOf(stars) {
    return stars && typeof stars.old_bonus === "number" ? stars.old_bonus : OLD_BONUS;
  }

  // An old task (`later`) with at least one step and none open: it earns the
  // old-work bonus (plan_day's old_done; brief UNIFY-3-old-work-bonus).
  function oldDone(lesson) {
    return !!lesson && laneOf(lesson) === "later" && (lesson.steps || []).length > 0 && taskDone(lesson);
  }

  // The day's stars: the server's, or, from a server without them, what the
  // lessons say (no week numbers then; every old task done counts the
  // old-work bonus).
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
      if (oldDone(l)) today += OLD_BONUS;
    });
    var passed = own > 0 && ownOpen === 0;
    return { today: today + (passed ? DAY_BONUS : 0), week: null, waiting_week: waiting,
      day_bonus: DAY_BONUS, old_bonus: OLD_BONUS, passed: passed };
  }

  // The stars after one step changed from `before` to `after`, on screen at
  // once; `passed` is the day's new state (the server's day_passed); `old` is
  // +1 when the change made an old task done, -1 when it made one not done
  // (the old-work bonus and old_week follow it), else 0 or missing.
  function starsAfter(stars, before, after, passed, old) {
    var s = {};
    Object.keys(stars || {}).forEach(function (k) { s[k] = stars[k]; });
    var p = +after.points || 0;
    var d = (isOpen(before) ? 0 : p) * -1 + (isOpen(after) ? 0 : p);
    var w = (before.state === "ticked" ? -p : 0) + (after.state === "ticked" ? p : 0);
    var bonus = +s.day_bonus || 0;
    var b = passed === !!s.passed ? 0 : (passed ? bonus : -bonus);
    var o = old > 0 ? 1 : old < 0 ? -1 : 0;
    var ob = o * oldBonusOf(stars);
    if (typeof s.today === "number") s.today += d + b + ob;
    if (typeof s.week === "number") s.week += d + b + ob;
    if (typeof s.waiting_week === "number") s.waiting_week += w;
    if (typeof s.old_week === "number") s.old_week = Math.max(0, s.old_week + o);
    s.passed = !!passed;
    return s;
  }

  // The reward the end screen's „Dar vienas senas darbas“ shows for an old
  // task: its open points plus the old-work bonus.
  function oldReward(lesson, stars) {
    return openPoints(lesson) + oldBonusOf(stars);
  }

  // The points „Puiku!“ shows after „Padariau“: the points of the open
  // steps, plus the old-work bonus when the press finishes an old task (every
  // open step is one the press ticks).
  function donePoints(lesson, stars) {
    var n = openPoints(lesson);
    var open = openSteps(lesson);
    if (lesson && laneOf(lesson) === "later" && open > 0 && stepsToTick(lesson).length === open) n += oldBonusOf(stars);
    return n;
  }

  // The star counter: the week's stars, or today's when the week is not known.
  function starCount(stars) {
    if (!stars) return 0;
    if (typeof stars.week === "number") return stars.week;
    return typeof stars.today === "number" ? stars.today : 0;
  }

  // The six day-stars Monday to Saturday of the week of `dayIso`: got when
  // the server lists the day in passed_days (from an older server: only the
  // viewed day, from `passed`).
  function weekRow(stars, dayIso) {
    var mon = mondayOf(dayIso);
    var got = {};
    if (stars && Array.isArray(stars.passed_days)) {
      stars.passed_days.forEach(function (d) { got[String(d)] = true; });
    } else if (stars && stars.passed) {
      got[dayIso] = true;
    }
    return ["Pr", "A", "T", "K", "Pn", "Š"].map(function (label, i) {
      var d = shiftDate(mon, i);
      return { label: label, day: d, got: !!got[d], today: d === dayIso, future: d > dayIso };
    });
  }

  // How many old tasks were finished this week: the server's old_week, or
  // (older server) the old tasks of the day's list finished this week.
  function oldWeekCount(data, dayIso) {
    var st = data && data.stars;
    if (st && typeof st.old_week === "number") return st.old_week;
    var mon = mondayOf(dayIso), sun = shiftDate(mon, 6), n = 0;
    (data && data.lessons || []).forEach(function (l) {
      if (laneOf(l) !== "later" || !(l.steps || []).length || !taskDone(l)) return;
      var d = latestTickDay(l);
      if (d && d >= mon && d <= sun) n++;
    });
    return n;
  }

  // The five boxes of „Seni darbai šią savaitę“.
  function oldRow(n) {
    var out = [];
    for (var i = 0; i < WEEK_GOAL; i++) out.push(i < (+n || 0));
    return out;
  }

  // ---- „Padariau“: the open steps of a task, ticked one by one ----

  // The step ids a „Padariau“ ticks: every open step but a trainer step,
  // which only the trainer's result marks (brief UNIFY-1-trainer-link).
  function stepsToTick(lesson) {
    return (lesson && lesson.steps || []).filter(function (s) { return isOpen(s) && s.kind !== "trainer"; })
      .map(function (s) { return s.id; });
  }

  // After the day was read again: did the task on screen finish without a
  // press? Only a trainer task does (its result marked its step on the
  // server, brief UNIFY-1-trainer-link). Returns the points it brought (the
  // points of its steps that were open before), or null when it did not.
  function finishedByRead(before, after, taskId) {
    function find(data) {
      var hit = null;
      (data && data.lessons || []).forEach(function (l) { if (String(l.id) === String(taskId)) hit = l; });
      return hit;
    }
    var a = find(before), b = find(after);
    if (!a || !b || taskKind(b) !== "trainer") return null;
    if (openSteps(a) === 0 || openSteps(b) > 0) return null;
    return openPoints(a) + (oldDone(b) ? oldBonusOf(after && after.stars) : 0);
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

  function findStep(lessons, id) {
    var hit = null;
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) { if (s.id === id) hit = { step: s, lesson: l }; });
    });
    return hit;
  }

  // The day after the server answered one plan_tick: its step replaces the
  // page's, its day_passed decides the day's ten. Returns a new day object.
  function tickSaved(data, res) {
    var server = {};
    Object.keys(res || {}).forEach(function (k) { if (k !== "day_passed") server[k] = res[k]; });
    var hit = findStep(data.lessons, server.id);
    if (!hit) return data;
    var st = starsOf(data);
    var d = {};
    Object.keys(data).forEach(function (k) { d[k] = data[k]; });
    d.lessons = replaceStep(data.lessons, server);
    var now = findStep(d.lessons, server.id).lesson;
    var old = (oldDone(now) ? 1 : 0) - (oldDone(hit.lesson) ? 1 : 0);
    d.stars = starsAfter(st, hit.step, server, typeof res.day_passed === "boolean" ? res.day_passed : st.passed, old);
    return d;
  }

  // A plan_day answer: use it, drop it, or drop it and read again. An answer
  // sent before a tick (or while one was on its way) would put the old
  // state back.
  function readOutcome(sentSeq, seq, pending) {
    if (pending > 0) return "drop";
    return sentSeq === seq ? "use" : "again";
  }

  // ---- the parents' panel ----

  // The link of a parents' row: the lesson's `post` link, else its first safe
  // link, else null; {url, post: true | false}.
  function rowLink(lesson) {
    var links = safeLinks(lesson && lesson.links);
    var post = links.filter(function (k) { return k.kind === "post"; })[0];
    if (post) return { url: post.url, post: true };
    return links.length ? { url: links[0].url, post: false } : null;
  }

  // The words of a row's link: „Atidaryti Classroom“ for a post link,
  // „Atidaryti pamoką“ otherwise.
  function rowLinkText(link) { return link && link.post ? "Atidaryti Classroom" : "Atidaryti pamoką"; }

  // The small line of a parents' row: subject, the lesson number when there
  // is one, title, points and (in „Laukia patvirtinimo“, where `ticked` is
  // known) who marks it: „Matematika · 61 pamoka · title · +2 · vaikas
  // pažymėjo“. Empty parts are left out.
  function rowSmall(row) {
    var out = [row.subject, row.number, row.lesson, "+" + (+row.points || 0)];
    if (typeof row.ticked === "boolean") out.push(row.ticked ? "vaikas pažymėjo" : "tvirtina tėvai");
    return out.filter(function (x) { return x != null && String(x) !== ""; }).join(" · ");
  }

  // „Laukia patvirtinimo“: the day's ticked child and parent steps (selected)
  // and the open parent steps (not selected).
  // `due`: the date of the row's lesson when it is a hand-in with one, else
  // null (the parents' view labels it). `number`: the lesson's number
  // („61 pamoka“) or "". `link`: rowLink of the lesson.
  function approvable(lessons) {
    var out = [];
    (lessons || []).forEach(function (l) {
      var h = l.hand_in && typeof l.hand_in === "object" ? l.hand_in : null;
      var due = taskKind(l) === "handin" && h ? parseDate(h.due) : null;
      var number = lessonHeading(l).number;
      var link = rowLink(l);
      (l.steps || []).forEach(function (s) {
        var ticked = s.state === "ticked" && (s.confirm === "child" || s.confirm === "parent");
        var open = s.state === "open" && s.confirm === "parent";
        if (!ticked && !open) return;
        out.push({ id: s.id, label: s.label, subject: subjectLabel(l.subject), number: number, lesson: l.title,
          points: +s.points || 0, ticked: ticked, due: due, link: link });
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
  // Every row of approvable() is in exactly one group. With `todayIso`, the
  // late rows of each group come first, the oldest date first (lateFirst).
  function approvalGroups(lessons, todayIso) {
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
    if (todayIso) {
      g.ticked = lateFirst(g.ticked, todayIso);
      g.today = lateFirst(g.today, todayIso);
      g.earlier = lateFirst(g.earlier, todayIso);
    }
    return g;
  }

  // „Iš ankstesnių dienų (3)“
  function earlierTitle(n) { return "Iš ankstesnių dienų (" + n + ")"; }

  // „Patvirtinta šiandien“: the day's steps a parent approved on `iso` (the
  // device's own date of approved_at), with `number` and `link` as above.
  function approvedOn(lessons, iso) {
    var out = [];
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) {
        if (s.state !== "approved" || !s.approved_at) return;
        if (isoOfStamp(s.approved_at) !== iso) return;
        out.push({ id: s.id, label: s.label, subject: subjectLabel(l.subject), number: lessonHeading(l).number,
          lesson: l.title, points: +s.points || 0, link: rowLink(l) });
      });
    });
    return out;
  }

  // A hand-in still to upload: its hand-in is open and at least one of its
  // steps is open or ticked (a lesson with no step at all counts). One whose
  // steps are all approved or auto_done is not listed (as on the server).
  function uploadOpen(lesson) {
    var h = lesson && lesson.hand_in;
    if (!h || h.state !== "open") return false;
    var steps = lesson.steps || [];
    return !steps.length || steps.some(function (s) { return s.state === "open" || s.state === "ticked"; });
  }

  // The server's uploads, or, from a server without them, the day's own
  // lessons still to upload (uploadOpen), in the same order.
  function uploadsOf(data) {
    if (data && Array.isArray(data.uploads)) return data.uploads;
    var out = [];
    (data && data.lessons || []).forEach(function (l) {
      if (!uploadOpen(l)) return;
      var h = l.hand_in;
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
  // Each list with its late rows first, the oldest date first. `link`: with
  // the day's `lessons`, rowLink of the row's lesson when it is among them,
  // else null.
  function uploadRows(uploads, todayIso, lessons) {
    var main = [], old = [];
    var byId = {};
    (lessons || []).forEach(function (l) { if (l && l.id != null) byId[String(l.id)] = l; });
    (uploads || []).forEach(function (u) {
      var due = parseDate(u.due);
      var lab = dueLabel(due, todayIso);
      var own = u.id != null ? byId[String(u.id)] : null;
      var row = { id: u.id, subject: subjectLabel(u.subject), title: u.title || "",
        where: typeof u.where === "string" ? u.where : "", when: lab.text, tone: lab.tone,
        due: due, late: lab.tone === "late", link: own ? rowLink(own) : null };
      (laneOf(u) === "parent" && !(due && due >= todayIso) ? old : main).push(row);
    });
    return { main: lateFirst(main, todayIso), old: lateFirst(old, todayIso) };
  }

  // The label of a row in the parents' view, from its date: {text, tone}.
  //   late  — „vėluoja nuo lapkričio 23 d.“ (a warning colour)
  //   today — „iki šiandien“ (amber)
  //   later — „iki gruodžio 9 d.“ (plain)
  //   none  — „be termino“ (plain)
  // The words always say it; the colour is never the only sign.
  function dueLabel(due, todayIso) {
    var d = parseDate(due);
    if (!d) return { text: "be termino", tone: "none" };
    if (d < todayIso) return { text: "vėluoja nuo " + shortDate(d), tone: "late" };
    if (d === todayIso) return { text: "iki šiandien", tone: "today" };
    return { text: "iki " + shortDate(d), tone: "later" };
  }

  // A list's rows (each with `due`, "YYYY-MM-DD" or null): the late ones
  // first, the oldest date first; the others after them in their own order.
  function lateFirst(rows, todayIso) {
    var late = [], rest = [];
    (rows || []).forEach(function (r, i) {
      var d = r && parseDate(r.due);
      if (d && d < todayIso) late.push({ r: r, d: d, i: i });
      else rest.push(r);
    });
    late.sort(function (a, b) { return a.d === b.d ? a.i - b.i : (a.d < b.d ? -1 : 1); });
    return late.map(function (x) { return x.r; }).concat(rest);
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

  // Today's plan still shows the day as built the evening before: the viewed
  // day (`dayIso`) is the device's today, it is 08:00 or later on the
  // device's clock, and the newest refresh (`updatedAt`, plan_day's
  // updated_at) is of an earlier date on the device's clock. `now`: a Date or
  // milliseconds. No refresh known: false.
  function notRefreshedToday(updatedAt, now, dayIso) {
    if (!updatedAt) return false;
    var n = now instanceof Date ? now : new Date(now);
    if (isNaN(n.getTime())) return false;
    var todayIso = isoFromDate(n);
    if (dayIso !== todayIso || n.getHours() < REFRESH_HOUR) return false;
    var d = isoOfStamp(updatedAt);
    return !!d && d < todayIso;
  }

  var NOT_REFRESHED_PARENTS = "Planas šiandien dar neatnaujintas, rodoma vakar sudaryta diena.";
  var END_NOT_REFRESHED = "Planas šiandien dar neatnaujintas. Papildomos užduotys atsiras vėliau.";
  var END_REST = "Daugiau užduočių šiandien nėra. Gali ilsėtis!";
  var BACK_TO_DAY = "Grįžti į dieną";

  // The end screen's line in the place of „Dar vienas senas darbas“, or "":
  // only when nextOld gives nothing (`next` null) and no task was put off
  // (their list is there). `notRefreshed`: notRefreshedToday.
  function endLine(next, skippedCount, notRefreshed) {
    if (next || +skippedCount > 0) return "";
    return notRefreshed ? END_NOT_REFRESHED : END_REST;
  }

  // "gruodžio 2 d. 18:40", on the device's own clock.
  function refreshedLabel(d) {
    return MONTHS_GEN[d.getMonth()] + " " + d.getDate() + " d. " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  // localStorage key of the end screen's „Dar vienas senas darbas“ count for
  // one learner and day (it holds only a small number).
  function extraKey(who, dayIso) { return "plan:extra:" + (who === "l" ? "l" : "h") + ":" + dayIso; }

  function readExtra(v) {
    var n = parseInt(v, 10);
    return isFinite(n) && n > 0 && n < 100 ? n : 0;
  }

  // localStorage key of the old tasks put off with „Ne šiandien“ for one
  // learner and day (a JSON array of task ids, nothing else).
  function skipKey(who, dayIso) { return "plan:skip:" + (who === "l" ? "l" : "h") + ":" + dayIso; }

  // The stored ids as a map id -> true; anything unreadable is an empty map.
  function readSkip(v) {
    var out = {}, a = null;
    try { a = JSON.parse(v); } catch (e) { a = null; }
    if (!Array.isArray(a)) return out;
    a.forEach(function (id) {
      if ((typeof id === "string" && id && id.length <= 64) || (typeof id === "number" && isFinite(id))) out[String(id)] = true;
    });
    return out;
  }

  // ---- lessons with voice (decision #15, brief VOICE-1) ----
  //
  // plan_media_day answers {"media": [{id, lesson_id, kind, title, url,
  // narration, reason, heard_at, off}]} for the viewed learner and day. It is
  // kept apart from the day (plan_day's answer is never touched by it), so a
  // failed or refused call changes nothing but the „Klausyk“ button not being
  // there. A recording that is off (brief VOICE-4) is in the answer for the
  // parents' view; the child is not offered it.

  var MEDIA_KINDS = ["narration", "intro"];
  var LISTEN = "▶ Klausyk pamoką";
  var LISTEN_INTRO = "▶ Naujos temos paaiškinimas"; // an explanation of a new topic (kind intro)
  var INTRO_OWN = "Mūsų paaiškinimas, ne mokytojos."; // the parents' line of an intro
  var LISTEN_AGAIN = "✓ Išklausyta · klausyti dar kartą";
  var MEDIA_FAILED = "Įrašo dabar atidaryti nepavyko.";
  var MEDIA_TOGGLE = "Tekstas";
  // the parents' switch (brief VOICE-4)
  var MEDIA_OFF_LINE = "Pamoka su balsu: išjungta";
  var MEDIA_SWITCH_OFF = "Išjungti";
  var MEDIA_SWITCH_ON = "Įjungti";
  var MEDIA_SET_OFF = "Įrašas išjungtas.";
  var MEDIA_SET_ON = "Įrašas įjungtas.";
  var MEDIA_SET_FAILED = "Nepavyko. Bandyk dar kartą.";
  // the mock's own clip, next to the page (planas/mock-media.mp4)
  var MOCK_MEDIA_FILE = "mock-media.mp4";

  // A recording's address: https only (a signed storage address), or the
  // mock's own file next to the page; anything else is null.
  function mediaUrl(u) {
    if (typeof u !== "string") return null;
    var s = u.trim();
    if (s === MOCK_MEDIA_FILE) return s;
    if (!/^https:\/\/[^\s"'<>]+$/i.test(s)) return null;
    try { if (!new URL(s).hostname) return null; } catch (e) { return null; }
    return s;
  }

  // plan_media_day's answer (or a list made by this function) as a list of
  // entries in the server's order, the ones that are off included. A failed or
  // refused call (null, {"error": …}, anything without a `media` list) is an
  // empty list; an entry without an id, a lesson or a usable address is left
  // out. `off` is true only when the server says true.
  function mediaList(res) {
    var list = Array.isArray(res) ? res
      : (!res || typeof res !== "object" || res.error || !Array.isArray(res.media)) ? [] : res.media;
    var out = [];
    list.forEach(function (m) {
      if (!m || typeof m !== "object" || m.id == null || m.lesson_id == null) return;
      var url = mediaUrl(m.url);
      if (!url) return;
      out.push({
        id: String(m.id), lesson_id: String(m.lesson_id),
        kind: MEDIA_KINDS.indexOf(m.kind) >= 0 ? m.kind : "narration",
        title: typeof m.title === "string" ? m.title : "",
        url: url,
        narration: typeof m.narration === "string" ? m.narration.trim() : "",
        reason: typeof m.reason === "string" ? m.reason.trim() : "",
        heard_at: m.heard_at || null,
        off: m.off === true,
      });
    });
    return out;
  }

  // What the child is offered, as lesson id -> [entries]: every recording of
  // the lesson that is not off, the intros first (an explanation of a new
  // topic before the narration of the teacher's slides), else in the
  // server's order. A lesson with none is not in the map.
  function mediaByLesson(res) {
    var out = {};
    mediaList(res).forEach(function (m) {
      if (m.off) return;
      var a = out[m.lesson_id] = out[m.lesson_id] || [];
      if (m.kind === "intro") {
        var i = 0;
        while (i < a.length && a[i].kind === "intro") i++;
        a.splice(i, 0, m);
      } else {
        a.push(m);
      }
    });
    return out;
  }

  // What the parents' view shows, as lesson id -> [entries]: every recording
  // of the lesson, on or off, the narrations first, else in the server's order.
  function mediaAllByLesson(res) {
    var out = {};
    mediaList(res).forEach(function (m) {
      var a = out[m.lesson_id] = out[m.lesson_id] || [];
      if (m.kind === "narration") {
        var i = 0;
        while (i < a.length && a[i].kind === "narration") i++;
        a.splice(i, 0, m);
      } else {
        a.push(m);
      }
    });
    return out;
  }

  // The list after plan_media_set answered: that entry's `off` as the server
  // said. A new list; the old one is not changed.
  function mediaSetOff(list, id, off) {
    return (list || []).map(function (m) {
      if (!m || m.id !== String(id)) return m;
      var c = {};
      Object.keys(m).forEach(function (f) { c[f] = m[f]; });
      c.off = off === true;
      return c;
    });
  }

  // plan_media_set's answer, for the parents' view: "ok" with the new state
  // and its notice, "auth" (back to the family-code form), or "failed" with
  // the calm line (a refused or failed call, an unknown id, no answer).
  function mediaSetOutcome(res) {
    if (res && res.error === "auth") return { state: "auth" };
    if (res && res.ok === true && typeof res.off === "boolean") {
      return { state: "ok", off: res.off, text: res.off ? MEDIA_SET_OFF : MEDIA_SET_ON };
    }
    return { state: "failed", text: MEDIA_SET_FAILED };
  }

  // The entries of a lesson (a map of mediaByLesson or mediaAllByLesson), or
  // null.
  function mediaFor(media, lesson) {
    if (!media || !lesson || lesson.id == null) return null;
    return media[String(lesson.id)] || null;
  }

  // The button's words: „▶ Naujos temos paaiškinimas“ for an intro,
  // „▶ Klausyk pamoką“ for a narration, or after it was heard to the end
  // „✓ Išklausyta · klausyti dar kartą“.
  function listenText(entry) {
    if (entry && entry.heard_at) return LISTEN_AGAIN;
    return entry && entry.kind === "intro" ? LISTEN_INTRO : LISTEN;
  }

  // What the task screen shows for one recording of its lesson, or null.
  function listenView(entry) {
    if (!entry) return null;
    return { id: entry.id, url: entry.url, text: listenText(entry), heard: !!entry.heard_at };
  }

  // Every button of a task screen, one per recording the child is offered
  // (mediaFor of mediaByLesson: the intro first); an empty list for none.
  function listenViews(entries) {
    return (Array.isArray(entries) ? entries : entries ? [entries] : []).map(listenView).filter(Boolean);
  }

  // The recording reached its end: should plan_media_heard be called now?
  // Once a recording a visit (`sent`, id -> true, is marked here), and never
  // for one the server already counts as heard.
  function heardToSend(entry, sent) {
    if (!entry || entry.heard_at || !sent || sent[entry.id]) return false;
    sent[entry.id] = true;
    return true;
  }

  // The media after plan_media_heard answered: that entry heard at `at` (the
  // first time only). A new list (for a list) or map (lesson id -> entry or
  // [entries]); the old one is not changed.
  function mediaHeard(media, id, at) {
    var when = at || new Date().toISOString();
    function one(m) {
      if (Array.isArray(m)) return m.map(one);
      if (!m || m.id !== String(id) || m.heard_at) return m;
      var c = {};
      Object.keys(m).forEach(function (f) { c[f] = m[f]; });
      c.heard_at = when;
      return c;
    }
    var out = Array.isArray(media) ? [] : {};
    Object.keys(media || {}).forEach(function (k) { out[k] = one(media[k]); });
    return out;
  }

  // The parents' line of a lesson with voice: „Pamoka su balsu: išklausyta
  // gruodžio 10 d. 18:40“ (the device's clock) or „… dar neišklausyta“; a
  // recording that is off reads „Pamoka su balsu: išjungta“.
  function heardLine(entry) {
    if (entry && entry.off) return MEDIA_OFF_LINE;
    var t = entry && entry.heard_at ? new Date(entry.heard_at) : null;
    if (t && !isNaN(t.getTime())) return "Pamoka su balsu: išklausyta " + refreshedLabel(t);
    return "Pamoka su balsu: dar neišklausyta";
  }

  // The parents' part of a row: the line, the „Tekstas“ toggle and, when it is
  // open, the narration and under it the reason. `own`: an intro is our
  // explanation, not the teacher's: „Mūsų paaiškinimas, ne mokytojos.“, shown
  // under the reason (and under the line while „Tekstas“ is closed); "" for a
  // narration.
  function mediaParentView(entry, open) {
    if (!entry) return null;
    var o = !!open;
    return { id: entry.id, line: heardLine(entry), toggle: MEDIA_TOGGLE, open: o,
      narration: o ? entry.narration : "", reason: o ? entry.reason : "",
      own: entry.kind === "intro" ? INTRO_OWN : "" };
  }

  // The parents' switch beside „Tekstas“: on, a quiet „Išjungti“; off,
  // „Įjungti“. `to` is what the press sends as p_off.
  function mediaSwitch(entry) {
    if (!entry) return null;
    var off = !!entry.off;
    return { id: entry.id, off: off, text: off ? MEDIA_SWITCH_ON : MEDIA_SWITCH_OFF, to: !off };
  }

  // Where the parents' view puts each lesson's line: on the first row of that
  // lesson in the panel's order (`rowIds`: the step ids of its rows, top to
  // bottom). `rows`: step id -> lesson id. `alone`: the lessons with an entry
  // and no row in the panel, in the server's order, which get a row of their
  // own.
  function mediaPlaces(lessons, rowIds, media) {
    var byStep = {};
    (lessons || []).forEach(function (l) {
      (l.steps || []).forEach(function (s) { byStep[s.id] = l; });
    });
    var rows = {}, placed = {};
    (rowIds || []).forEach(function (id) {
      var l = byStep[id];
      if (!l || !mediaFor(media, l)) return;
      var key = String(l.id);
      if (placed[key]) return;
      placed[key] = true;
      rows[id] = key;
    });
    var alone = (lessons || []).filter(function (l) {
      return mediaFor(media, l) && !placed[String(l.id)];
    });
    return { rows: rows, alone: alone };
  }

  // ---- where a recording is played (briefs VOICE-7, UNIFY-4) ----
  //
  // The child plays a recording on its lesson's own task screen, wherever the
  // builder put the lesson (a recording puts no lesson on the path, brief
  // DAY-2-page); its stop on the path carries 🎧 („su įrašu“ for a screen
  // reader) while a recording of it is not heard. The parents' view plays a recording too, on or off; the end of a recording counts as
  // heard only on the child's task screen.

  var VOICE_MARK = "su įrašu";
  var VOICE_SIGN = "🎧";
  var PARENT_LISTEN = "▶ Klausyti";

  // What the end of a recording does, by where it plays: on the child's task
  // screen it is heard (plan_media_heard); in the parents' view nothing —
  // „heard“ means the child heard it.
  function endOf(where) {
    return where === "task" ? "heard" : null;
  }

  // The parents' play button beside „Tekstas“, for a recording on or off.
  function parentListen(entry, playing) {
    if (!entry) return null;
    return { id: entry.id, text: PARENT_LISTEN, playing: !!playing };
  }

  // The mock's answer to plan_media_day, made up, with the mock's own clip:
  // on the day's maths lesson (`<who>1`) an explanation of a new topic
  // (`intro`) and a narration, so both buttons show, the intro first; a
  // narration on the day's nature lesson (`<who>3`); and two on old work
  // (`later`): one on `<who>6`, not heard, and one on `<who>7`, heard the day
  // before `day`. A day without a lesson has none of it. In the variant
  // "back" the nature lesson's starts switched off.
  function mockMedia(lessons, variant, day) {
    var by = {};
    (lessons || []).forEach(function (x) { by[String(x.id).replace(/^[hl]/, "")] = x; });
    var heardAt = (parseDate(day) ? shiftDate(day, -1) : "2026-12-10") + "T15:30:00Z";
    var out = [];
    function add(n, narration, heard, off, kind) {
      var l = by[n];
      if (!l) return;
      var intro = kind === "intro";
      out.push({
        id: (intro ? "i-" : "m-") + l.id, lesson_id: l.id, kind: intro ? "intro" : "narration", title: l.title,
        url: MOCK_MEDIA_FILE, narration: narration,
        reason: intro ? "Pavyzdys: nauja tema, mokytoja prisegė tik vadovėlio puslapius."
          : "Pavyzdys: skaidrėse yra teorija, bet nėra paaiškinimo.",
        heard_at: heard ? heardAt : null, off: !!off,
      });
    }
    add("1", "Šiandien mokysimės dalinti iš vienaženklio skaičiaus. Turime dvylika obuolių ir tris lėkštes. " +
      "Kiek obuolių bus kiekvienoje lėkštėje? Pasakyk garsiai.", false, false, "intro");
    add("1", "Pažiūrėk į skaidrę. Dalyba yra dalijimas po lygiai. Kiek kartų trys telpa dvylikoje?", false, false);
    add("3", "Pažiūrėk į paveikslėlį. Vanduo iš jūros kyla į dangų, ten virsta debesimis, " +
      "o iš debesų vėl krinta lietumi. Kaip manai, kur nuteka lietaus vanduo? Pasakyk garsiai.", false, variant === "back");
    add("6", "Žiemą medžiai stovi be lapų, o laukus dengia sniegas. Pažiūrėk pro langą: " +
      "kokių spalvų matai? Pasakyk garsiai.", false, false);
    add("7", "Šiandien kalbame apie maistą. Pakartok žodžius po manęs. Kurį vaisių mėgsti labiausiai?", true, false);
    return { media: out };
  }

  // The mock's answer to plan_media_set, in memory: `offs` (recording id ->
  // off) is where the mock keeps the switch; `media` is its plan_media_day
  // answer. The same answers as the server's.
  function mockMediaSet(media, offs, b) {
    var known = !!(media && Array.isArray(media.media) && media.media.some(function (m) { return m.id === b.p_media; }));
    if (!known || typeof b.p_off !== "boolean") return { error: "none" };
    offs[b.p_media] = b.p_off;
    return { ok: true, off: b.p_off };
  }

  // ---- the ?mock= fixtures (made-up lessons, example.org links) ----

  function mockStep(key, kind, label, confirm, points, state) {
    return { id: key, step_key: key, kind: kind, label: label, confirm: confirm, points: points,
      state: state || "open", ticked_at: null, approved_at: null, sort: 0, returned: false, returned_by: null };
  }

  function mockLesson(id, subject, kind, lane, minutes, no, title, extra, steps) {
    var l = { id: id, subject: subject, kind: kind, lane: lane, minutes: minutes, lesson_no: no,
      title: title, note: "", hand_in: null, source: "classroom", links: [], steps: steps };
    Object.keys(extra || {}).forEach(function (k) { l[k] = extra[k]; });
    return l;
  }

  function handInAt(where, due) { return { where: where, due: due, state: "open" }; }

  var MOCK_NOTE = "Parašyk trumpą tekstą apie savo mėgstamą metų laiką. Tekste turi būti bent penki sakiniai.\n" +
    "Pirmame sakinyje pasakyk, kuris metų laikas tau patinka labiausiai.\n" +
    "Toliau papasakok, ką tuo metu veiki lauke ir namuose.\n" +
    "Paminėk, kokie būna orai ir kaip atrodo gamta.\n" +
    "Pabaigoje parašyk, kodėl šis metų laikas tau toks mielas.\n" +
    "Nepamiršk didžiųjų raidžių ir taškų sakinių pabaigoje.\n" +
    "Darbą nufotografuok ir įkelk čia.";

  function mockLessons(who, day) {
    var V = function (u) { return "https://example.org/" + u; };
    var tag = who === "l" ? "l" : "h";
    return [
      mockLesson(tag + "1", "matematika", "lesson", "today", 20, "52", "Dalyba iš vienaženklio skaičiaus",
        { links: [
          { label: "Classroom įrašas", url: V(tag + "/post-52"), kind: "post" },
          { label: "Vaizdo pamoka", url: V(tag + "/video-52"), kind: "video" },
          { label: "Užduočių lapas", url: V(tag + "/lapas-52.pdf"), kind: "pdf" }] },
        [mockStep(tag + "1-a", "textbook", "Vadovėlis, p. 46–47", "child", 2),
         mockStep(tag + "1-b", "workbook", "Pratybos, p. 31: 1–4 užduotys", "parent", 5),
         mockStep(tag + "1-c", "eduka", "Eduka: „Dalyba“", "auto", 5)]),
      mockLesson(tag + "2", "matematika", "trainer", "today", 10, "", "Laikas ir lygtys",
        { source: "trainer", links: [{ label: "Treniruotė", url: V(tag + "/treniruote"), kind: "other" }] },
        [mockStep(tag + "2-a", "trainer", "Atlik šios dienos rinkinį", "auto", 5)]),
      mockLesson(tag + "3", "gamta", "lesson", "today", 15, "27", "Vandens apytakos ratas", {},
        [mockStep(tag + "3-a", "textbook", "Vadovėlis, p. 40–41", "child", 2),
         mockStep(tag + "3-b", "notebook", "Sąsiuvinyje nupiešk vandens ratą", "parent", 3)]),
      mockLesson(tag + "4", "lietuviu", "lesson", "today", 10, "", "Žodžių šeimos",
        { source: "eduka", links: [{ label: "Eduka", url: V(tag + "/eduka-1"), kind: "other" }] },
        [mockStep(tag + "4-a", "eduka", "Eduka: „Žodžių šeimos“", "auto", 5)]),
      mockLesson(tag + "5", "lietuviu", "homework", "today", 25, "", "Mano mėgstamas metų laikas",
        { note: MOCK_NOTE, hand_in: handInAt("Classroom → Lietuvių kalba", shiftDate(day, 2)),
          links: [{ label: "Pavyzdys", url: V(tag + "/pavyzdys.pdf"), kind: "pdf" },
            { label: "Užduotis Classroom", url: V(tag + "/post-hand-in"), kind: "post" }] },
        [mockStep(tag + "5-a", "notebook", "Parašyk tekstą", "parent", 5),
         mockStep(tag + "5-b", "hand_in", "Nuotrauka įkelta į Classroom", "auto", 3)]),
      // the old-work pool, in the server's order (the page ranks it)
      mockLesson(tag + "6", "daile", "lesson", "later", 20, "12", "Žiemos peizažas", {},
        [mockStep(tag + "6-a", "notebook", "Nupiešk žiemos peizažą", "child", 3)]),
      mockLesson(tag + "7", "anglu", "lesson", "later", 15, "", "Unit 6: Food", {},
        [mockStep(tag + "7-a", "workbook", "Workbook, p. 50", "child", 3)]),
      mockLesson(tag + "8", "visuomene", "homework", "later", 20, "", "Mano gatvės žemėlapis",
        { note: "Nupiešk savo gatvės žemėlapį ir pažymėk tris svarbias vietas.",
          hand_in: handInAt("Classroom → Visuomeninis ugdymas", shiftDate(day, -3)) },
        [mockStep(tag + "8-a", "hand_in", "Darbas įkeltas į Classroom", "auto", 4)]),
      mockLesson(tag + "9", "anglu", "test", "later", 15, "", "Unit 5 testas",
        { hand_in: handInAt("Classroom → Anglų kalba", shiftDate(day, -1)) },
        [mockStep(tag + "9-a", "hand_in", "Testas įkeltas į Classroom", "auto", 5)]),
      mockLesson(tag + "10", "matematika", "lesson", "later", 10, "", "Uždaviniai apie laiką",
        { source: "eduka", links: [{ label: "Eduka", url: V(tag + "/eduka-2"), kind: "other" }] },
        [mockStep(tag + "10-a", "eduka", "Eduka: „Laikas“", "auto", 4)]),
      mockLesson(tag + "11", "muzika", "homework", "parent", null, "", "Rugsėjo darbai",
        { hand_in: handInAt("Classroom → Muzika", shiftDate(day, -60)) },
        [mockStep(tag + "11-a", "hand_in", "Įkelta į Classroom", "auto", 3)]),
      // for the parents' view only: a hand-in due on the day, and one whose
      // steps are all confirmed (no longer to upload; no points, so the
      // child's star count in the mock stays as it was)
      mockLesson(tag + "12", "technologijos", "homework", "parent", null, "", "Kalėdinis atvirukas",
        { hand_in: handInAt("Classroom → Technologijos", day) },
        [mockStep(tag + "12-a", "hand_in", "Nuotrauka įkelta į Classroom", "auto", 3)]),
      mockLesson(tag + "13", "pasaulis", "homework", "parent", null, "", "Paukščių lesyklėlė",
        { hand_in: handInAt("Classroom → Pasaulio pažinimas", shiftDate(day, -2)) },
        [mockStep(tag + "13-a", "hand_in", "Įkelta į Classroom", "auto", 0, "auto_done")]),
    ];
  }

  // The mock's stand-in for the trigger on `results` (brief
  // UNIFY-1-trainer-link): in the trainer cards whose link was opened
  // (`opened`: task id -> true), the trainer steps that are open or ticked
  // become auto_done; ticked_at stays. Changes `lessons` in place; returns
  // how many steps changed.
  function mockTrainerDone(lessons, opened) {
    var n = 0;
    (lessons || []).forEach(function (l) {
      if (l.kind !== "trainer" || !(opened && opened[String(l.id)])) return;
      (l.steps || []).forEach(function (s) {
        if (s.kind === "trainer" && (s.state === "open" || s.state === "ticked")) {
          s.state = "auto_done"; s.returned = false; s.returned_by = null; n++;
        }
      });
    });
    return n;
  }

  function tickAll(lesson, nowIso) {
    lesson.steps.forEach(function (s) {
      if (s.state === "open") { s.state = "ticked"; s.ticked_at = nowIso; s.returned = false; s.returned_by = null; }
    });
  }

  // The stars the server would give for the mock (the week's earlier days
  // count MOCK_EARLIER points, two passed days, Monday and the day before, and
  // after Monday one old task done earlier in the week with its old-work
  // bonus). The old-work bonus of the day's old tasks done is in starsOf's
  // `today`, as plan_day counts it (old_bonus).
  var MOCK_EARLIER = 24;
  function mockStars(lessons, day, nowMs) {
    var st = starsOf({ lessons: lessons });
    var mon = mondayOf(day);
    var earlierOld = mon < day ? 1 : 0;
    var passed = [];
    if (mon < day) passed.push(mon);
    var prev = shiftDate(day, -1);
    if (prev > mon) passed.push(prev);
    if (st.passed) passed.push(day);
    st.week = st.today + MOCK_EARLIER + 10 * (passed.length - (st.passed ? 1 : 0)) + st.old_bonus * earlierOld;
    st.passed_days = passed;
    st.old_week = oldWeekCount({ lessons: lessons }, day) + earlierOld;
    return st;
  }

  // variant: "1" a day at its start (no old task on the path); "later" its
  // own work done (the end screen, no old task done yet); "end" the day's
  // own work and one old task done, more old work in the pool;
  // "done" the pool empty too; "returned" a hand-in the evening check did not
  // find, first; "back" the day's maths lesson ticked and one of its steps
  // given back by a parent („Grąžinti“), first; "stars" the stars screen;
  // "free" no lessons of its own; "stale" last written long ago; "empty" no plan;
  // "yesterday" as "done" (the day's own and the pool done), last written the
  // evening before at 20:00 on the device's clock (brief DAY-2-page: the plan
  // not refreshed today; from 08:00 the end screen and the parents' view say
  // so). Sundays have no plan.
  function mockDay(who, day, variant, nowMs) {
    var now = nowMs == null ? Date.now() : nowMs;
    var nowIso = new Date(now).toISOString();
    var lessons = [];
    if (variant !== "empty" && parts(day).getUTCDay() !== 0) {
      lessons = mockLessons(who, day);
      var own = lessons.filter(function (l) { return l.lane === "today"; });
      if (variant === "free") {
        lessons = lessons.filter(function (l) { return l.lane !== "today"; });
      } else if (variant === "later" || variant === "end" || variant === "done" || variant === "stars" || variant === "yesterday") {
        own.forEach(function (l) { tickAll(l, nowIso); });
      }
      var pool = oldPool(lessons);
      if (variant === "end" || variant === "stars") tickAll(pool[0], nowIso);
      if (variant === "done" || variant === "yesterday") pool.forEach(function (l) { tickAll(l, nowIso); });
      if (variant === "returned") {
        var back = pool.filter(function (l) { return taskKind(l) === "handin"; })[0];
        back.steps.forEach(function (s) { s.returned = true; s.returned_by = "reader"; });
      }
      if (variant === "back") {
        // the child marked the lesson done; a parent gave its workbook step back
        var given = own.filter(function (l) { return taskKind(l) === "lesson" && l.kind === "lesson"; })[0];
        tickAll(given, nowIso);
        var wb = given.steps.filter(function (s) { return s.confirm === "parent"; })[0];
        wb.state = "open"; wb.ticked_at = null; wb.returned = true; wb.returned_by = "parent";
      }
    }
    var p = progress(lessons);
    var eve = new Date(now);
    eve.setDate(eve.getDate() - 1);
    eve.setHours(20, 0, 0, 0);
    return {
      learner: who, day: day, lessons: lessons,
      progress: { done: p.done, total: p.total }, waiting: p.waiting,
      updated_at: !lessons.length ? null : variant === "yesterday" ? eve.toISOString()
        : new Date(now - (variant === "stale" ? 60 : 2) * 60 * 60 * 1000).toISOString(),
      stars: mockStars(lessons, day, now),
      uploads: uploadsOf({ lessons: lessons, day: day }),
    };
  }

  global.PlanCore = {
    isoFromDate: isoFromDate, parseDate: parseDate, shiftDate: shiftDate,
    shortDate: shortDate, dateLabel: dateLabel, mondayOf: mondayOf, plural: plural,
    readParams: readParams, pageUrl: pageUrl, switchUrl: switchUrl, parentsTitle: parentsTitle,
    subjectLabel: subjectLabel, subjectIcon: subjectIcon, laneOf: laneOf,
    lessonHeading: lessonHeading, safeLinks: safeLinks,
    isOpen: isOpen, isConfirmed: isConfirmed, openSteps: openSteps, isReturned: isReturned,
    lessonReturned: lessonReturned, sumPoints: sumPoints, openPoints: openPoints,
    taskKind: taskKind, latestTickDay: latestTickDay, taskDone: taskDone,
    oldRank: oldRank, oldPool: oldPool, dayTasks: dayTasks, nextOld: nextOld,
    extraAfterPress: extraAfterPress, finIndex: finIndex,
    currentTask: currentTask, taskStates: taskStates, stopInfo: stopInfo, taskName: taskName, pathName: pathName,
    duePill: duePill, noteLong: noteLong, parentReturned: parentReturned, backLine: backLine,
    taskView: taskView, CLASSROOM_TODO: CLASSROOM_TODO, TRAINER_WAIT: TRAINER_WAIT,
    subjectSticker: subjectSticker, characterSticker: characterSticker, rewardSticker: rewardSticker,
    starsOf: starsOf, starsAfter: starsAfter, starCount: starCount, weekRow: weekRow,
    oldWeekCount: oldWeekCount, oldRow: oldRow,
    oldBonusOf: oldBonusOf, oldDone: oldDone, oldReward: oldReward, donePoints: donePoints,
    stepsToTick: stepsToTick, finishedByRead: finishedByRead, replaceStep: replaceStep, tickSaved: tickSaved, readOutcome: readOutcome,
    rowLink: rowLink, rowLinkText: rowLinkText, rowSmall: rowSmall,
    approvable: approvable, approvalGroups: approvalGroups, earlierTitle: earlierTitle,
    approvedOn: approvedOn, uploadOpen: uploadOpen, uploadsOf: uploadsOf, uploadRows: uploadRows,
    dueLabel: dueLabel, lateFirst: lateFirst, progress: progress,
    loginOutcome: loginOutcome, setupOutcome: setupOutcome, setupCheck: setupCheck,
    cleanSetupCode: cleanSetupCode,
    isStale: isStale, notRefreshedToday: notRefreshedToday, refreshedLabel: refreshedLabel,
    NOT_REFRESHED_PARENTS: NOT_REFRESHED_PARENTS, endLine: endLine, BACK_TO_DAY: BACK_TO_DAY, extraKey: extraKey, readExtra: readExtra,
    skipKey: skipKey, readSkip: readSkip,
    LISTEN: LISTEN, LISTEN_INTRO: LISTEN_INTRO, LISTEN_AGAIN: LISTEN_AGAIN, INTRO_OWN: INTRO_OWN, MEDIA_FAILED: MEDIA_FAILED, MOCK_MEDIA_FILE: MOCK_MEDIA_FILE,
    mediaUrl: mediaUrl, mediaByLesson: mediaByLesson, mediaFor: mediaFor, listenText: listenText,
    listenView: listenView, listenViews: listenViews, heardToSend: heardToSend, mediaHeard: mediaHeard, heardLine: heardLine,
    mediaParentView: mediaParentView, mediaPlaces: mediaPlaces, mockMedia: mockMedia,
    mediaList: mediaList, mediaAllByLesson: mediaAllByLesson, mediaSetOff: mediaSetOff,
    mediaSetOutcome: mediaSetOutcome, mediaSwitch: mediaSwitch, mockMediaSet: mockMediaSet,
    VOICE_MARK: VOICE_MARK, VOICE_SIGN: VOICE_SIGN, PARENT_LISTEN: PARENT_LISTEN, endOf: endOf, parentListen: parentListen,
    mockDay: mockDay, mockTrainerDone: mockTrainerDone,
  };
})(typeof window !== "undefined" ? window : this);
