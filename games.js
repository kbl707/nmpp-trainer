// Pure logic for the eye/letter training item types (SPEC.md §5.4–§5.8):
// path geometry, the red-moment scheduler and the scorers; and the rules of
// the retry flow after a mistake (§7.3: steps, the similar task, where a set
// resumes); right or wrong for the scored types (shared by the normal items
// and the test mode), and the test mode's rules (§5.9, §7.5: counting,
// scoring, time left, the row); and the screens of `sentence_read` (§13.8: its
// shape, what each press leads to, what is saved). No DOM, no session state — so it can be
// unit-tested on its own.
// app.js holds the renderers.
//
//   NMPPGames.buildPath(name)            -> sampled path {pts, cum, total, d, closed, W, H}
//   NMPPGames.positionAt(path, dist)     -> [x, y] at arc-length `dist`
//   NMPPGames.project(path, x, y)        -> { idx, dev } nearest sample + distance (path units)
//   NMPPGames.pickChangeTimes(n, dur)    -> n sorted onset times (s), >= 3 s apart
//   NMPPGames.scoreEyeTrack(on, taps)    -> { hits, misses, false_taps, rt_ms }
//   NMPPGames.huntOutcome(...) / flashOutcome(...) / traceStats(...)
(function (global) {
  "use strict";

  var W = 600;
  var H = 300;
  var SAMPLES = 720; // divisible by 6 so the zigzag vertices are exact samples

  // Each fn maps u in [0,1] to a point in the 600x300 viewBox.
  var DEFS = {
    // lemniscate of Bernoulli, starting at the centre and heading right
    infinity: {
      closed: true,
      fn: function (u) {
        var t = u * 2 * Math.PI;
        var d = 1 + Math.cos(t) * Math.cos(t);
        return [W / 2 + (265 * Math.sin(t)) / d, H / 2 + (265 * Math.sin(t) * Math.cos(t)) / d];
      },
    },
    // two full periods, left -> right
    wave: {
      closed: false,
      fn: function (u) {
        return [30 + 540 * u, H / 2 + 80 * Math.sin(2 * Math.PI * 2 * u)];
      },
    },
    // six straight segments, left -> right
    zigzag: {
      closed: false,
      fn: function (u) {
        var seg = Math.min(5, Math.floor(u * 6));
        var f = u * 6 - seg;
        var y0 = seg % 2 === 0 ? 230 : 70;
        var y1 = seg % 2 === 0 ? 70 : 230;
        return [30 + 540 * u, y0 + (y1 - y0) * f];
      },
    },
  };

  function buildPath(name) {
    var def = DEFS[name] || DEFS.wave; // unknown path name -> a safe default
    var pts = [];
    var cum = [0];
    var n = def.closed ? SAMPLES : SAMPLES + 1; // closed: last point == first, added below
    var i;
    for (i = 0; i < n; i++) pts.push(def.fn(def.closed ? i / SAMPLES : i / SAMPLES));
    if (def.closed) pts.push(pts[0]);
    for (i = 1; i < pts.length; i++) {
      var dx = pts[i][0] - pts[i - 1][0];
      var dy = pts[i][1] - pts[i - 1][1];
      cum.push(cum[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    var d = "M" + pts.map(function (p) { return p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" L");
    return { name: DEFS[name] ? name : "wave", closed: def.closed, pts: pts, cum: cum, total: cum[cum.length - 1], d: d, W: W, H: H };
  }

  function positionAt(path, dist) {
    var total = path.total;
    var s = ((dist % total) + total) % total;
    var lo = 0;
    var hi = path.cum.length - 1;
    while (hi - lo > 1) {
      var mid = (lo + hi) >> 1;
      if (path.cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    var seg = path.cum[hi] - path.cum[lo] || 1;
    var f = (s - path.cum[lo]) / seg;
    return [path.pts[lo][0] + (path.pts[hi][0] - path.pts[lo][0]) * f, path.pts[lo][1] + (path.pts[hi][1] - path.pts[lo][1]) * f];
  }

  // Nearest sampled point; `dev` is the distance in path (viewBox) units.
  function project(path, x, y) {
    var best = Infinity;
    var idx = 0;
    for (var i = 0; i < path.pts.length; i++) {
      var dx = path.pts[i][0] - x;
      var dy = path.pts[i][1] - y;
      var dd = dx * dx + dy * dy;
      if (dd < best) {
        best = dd;
        idx = i;
      }
    }
    return { idx: idx, dev: Math.sqrt(best) };
  }

  // n onset times (seconds) inside [lead, durationS - redS - tail], each at
  // least minGap apart. Rejection sampling; falls back to an even spread with
  // jitter if the window is too tight for random placement.
  function pickChangeTimes(n, durationS, opts, rng) {
    opts = opts || {};
    rng = rng || Math.random;
    var minGap = opts.minGap || 3;
    var redS = opts.redS || 1.2;
    var lead = opts.lead === undefined ? 3 : opts.lead;
    var tail = opts.tail === undefined ? 1 : opts.tail;
    var lo = lead;
    var hi = Math.max(lo, durationS - redS - tail);
    var tries, i;
    for (tries = 0; tries < 400; tries++) {
      var t = [];
      for (i = 0; i < n; i++) t.push(lo + rng() * (hi - lo));
      t.sort(function (a, b) { return a - b; });
      var ok = true;
      for (i = 1; i < n; i++) if (t[i] - t[i - 1] < minGap) { ok = false; break; }
      if (ok) return t;
    }
    var step = n > 1 ? (hi - lo) / (n - 1) : 0;
    var out = [];
    for (i = 0; i < n; i++) {
      var jitter = (rng() - 0.5) * Math.max(0, step - minGap) * 0.5;
      out.push(Math.min(hi, Math.max(lo, lo + i * step + jitter)));
    }
    return out;
  }

  // onsets/taps in ms since the start. A tap counts for an onset if it lands
  // while the dot is red (redMs) or within `graceMs` after it (reaction time).
  // Each tap is used at most once; leftover taps are false taps.
  function scoreEyeTrack(onsetsMs, tapsMs, redMs, graceMs) {
    redMs = redMs === undefined ? 1200 : redMs;
    graceMs = graceMs === undefined ? 350 : graceMs;
    var used = {};
    var rt = [];
    onsetsMs.forEach(function (on) {
      for (var i = 0; i < tapsMs.length; i++) {
        if (used[i]) continue;
        if (tapsMs[i] >= on && tapsMs[i] <= on + redMs + graceMs) {
          used[i] = true;
          rt.push(Math.round(tapsMs[i] - on));
          return;
        }
      }
    });
    var hits = rt.length;
    return { hits: hits, misses: onsetsMs.length - hits, false_taps: tapsMs.length - hits, rt_ms: rt };
  }

  // letter_hunt: correct = every target found (== the item's count) with at
  // most one false tap.
  function huntOutcome(found, totalTargets, falseTaps, expectedCount, ms) {
    var count = typeof expectedCount === "number" ? expectedCount : totalTargets;
    return {
      answer: { found: found, missed: Math.max(0, totalTargets - found), false_taps: falseTaps, ms: ms },
      correct: found === count && falseTaps <= 1,
    };
  }

  // letter_flash: correct = accuracy >= 0.9
  function flashOutcome(trials) {
    var right = trials.filter(function (t) { return t.picked === t.shown; }).length;
    var accuracy = trials.length ? right / trials.length : 0;
    return { answer: { trials: trials, accuracy: Math.round(accuracy * 1000) / 1000 }, correct: accuracy >= 0.9, right: right };
  }

  // trace: deviations in screen px (already scaled by the caller)
  function traceStats(devPx, ms, lifted, lapsDone) {
    var n = devPx.length;
    var sum = 0;
    var max = 0;
    for (var i = 0; i < n; i++) {
      sum += devPx[i];
      if (devPx[i] > max) max = devPx[i];
    }
    return {
      mean_deviation_px: n ? Math.round((sum / n) * 10) / 10 : 0,
      max_deviation_px: Math.round(max * 10) / 10,
      ms: ms,
      lifted_count: lifted,
      laps_done: lapsDone,
    };
  }

  // Flush saved sessions that are not among `currentIds` to `results` as
  // interrupted, via the caller's `insert(taskSetId, data)` (resolves to
  // { error } like supabase-js). The local copy is deleted only after the
  // insert succeeded; on failure it stays and is retried on the next load.
  // Unparsable copies are dropped. Storage is any localStorage-like object.
  async function flushAbandoned(storage, prefix, currentIds, insert) {
    var keys = [];
    for (var i = 0; i < storage.length; i++) {
      var k = storage.key(i);
      if (k && k.indexOf(prefix) === 0) keys.push(k);
    }
    for (var j = 0; j < keys.length; j++) {
      var key = keys[j];
      var taskSetId = key.slice(prefix.length);
      if (currentIds.has(taskSetId)) continue;
      var data;
      try {
        data = JSON.parse(storage.getItem(key));
      } catch (e) {
        storage.removeItem(key);
        continue;
      }
      if (data && data.answers && data.answers.length > 0) {
        var ok = false;
        try {
          var res = await insert(taskSetId, data);
          ok = !(res && res.error);
        } catch (e) {
          ok = false;
        }
        if (!ok) continue; // keep the local copy
      }
      storage.removeItem(key);
    }
  }

  // Retry finished sets whose save failed. Each stored value is the complete
  // `results` row. A copy is deleted only after its insert succeeded (same
  // contract as flushAbandoned); unparsable copies are dropped. Resolves to
  // the task_set ids that were saved.
  async function flushPending(storage, prefix, insert) {
    var keys = [];
    for (var i = 0; i < storage.length; i++) {
      var k = storage.key(i);
      if (k && k.indexOf(prefix) === 0) keys.push(k);
    }
    var saved = [];
    for (var j = 0; j < keys.length; j++) {
      var row;
      try {
        row = JSON.parse(storage.getItem(keys[j]));
      } catch (e) {
        storage.removeItem(keys[j]);
        continue;
      }
      if (!row || !row.task_set_id) {
        storage.removeItem(keys[j]);
        continue;
      }
      var ok = false;
      try {
        var res = await insert(row);
        ok = !(res && res.error);
      } catch (e) {
        ok = false;
      }
      if (!ok) continue;
      storage.removeItem(keys[j]);
      saved.push(row.task_set_id);
    }
    return saved;
  }

  // ---- the signed-in device (SPEC.md §6, §14.3) ---------------------------
  // The trainer reads and writes only with the device token the plan page keeps
  // after its sign-in. Null when there is none, or it has not a token's shape.
  function deviceToken(storage) {
    try {
      var t = storage.getItem("plan:token");
      return /^[0-9a-f]{48}$/.test(t || "") ? t : null;
    } catch (e) {
      return null;
    }
  }

  // A trainer_* call's outcome in one shape, { data, error }: a refusal comes
  // from the server as {"error": word} with HTTP 200, so it is turned into an
  // error here. `error.auth` = the device has to sign in (again).
  function serverAnswer(res) {
    if (!res || res.error) return { data: null, error: (res && res.error) || { code: "empty" } };
    var d = res.data;
    if (!isPlainObject(d)) return { data: null, error: { code: "empty" } };
    if (d.error) return { data: null, error: { code: d.error, auth: d.error === "auth" } };
    return { data: d, error: null };
  }

  // The answers that belong to the set as it is now, one per item: the server
  // takes no others (a set can be corrected while a half-done copy waits here).
  function ownAnswers(answers, items) {
    var free = {};
    (Array.isArray(items) ? items : []).forEach(function (it) {
      if (isPlainObject(it) && it.id != null) free["i:" + it.id] = true;
    });
    return (Array.isArray(answers) ? answers : []).filter(function (a) {
      var k = "i:" + (isPlainObject(a) ? a.item_id : "");
      if (!free[k]) return false;
      free[k] = false;
      return true;
    });
  }

  // The plan page's sign-in, told to come back to this trainer page (the plan
  // page builds the way back itself: PlanCore.trainerBack).
  function signInQuery(learner, search) {
    var out = "?who=" + (learner === "l" ? "l" : "h") + "&back=trainer";
    var q = new URLSearchParams(search || "");
    ["date", "subject"].forEach(function (k) {
      if (q.get(k)) out += "&" + k + "=" + encodeURIComponent(q.get(k));
    });
    return out;
  }

  // Which of the day's other sets to offer after one is finished. `left` is
  // the server's count of the day's unfinished sets (null when unknown);
  // `doneLocally` holds ids this device has saved. Server says none left →
  // nothing; otherwise prefer sets not done on this device, falling back to
  // all others (they may have been done elsewhere — a replay earns no stars).
  function remainingSets(daySets, currentId, left, doneLocally) {
    var others = daySets.filter(function (t) { return t.id !== currentId; });
    if (left === 0) return [];
    var fresh = others.filter(function (t) { return !doneLocally.has(t.id); });
    if (left === null || left === undefined) return fresh;
    return fresh.length > 0 ? fresh : others;
  }

  // ---- subjects, and the end of a set (SPEC.md §7) ------------------------
  var SUBJECTS = {
    matematika: "Matematika",
    lietuviu: "Lietuvių kalba",
    pratimai: "Pratimai",
    anglu: "Anglų kalba",
    visuomene: "Visuomeninis ugdymas",
    gamta: "Gamtos mokslai",
  };
  var START = { matematika: "matematiką", lietuviu: "lietuvių kalbą", anglu: "anglų kalbą" };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  function subjectName(subject) { return has(SUBJECTS, subject) ? SUBJECTS[subject] : String(subject); }

  // The end screen's title and its buttons, the main one first. `left`: the
  // subjects of the sets still to do today, in their order.
  function endWords(subject, left) {
    if (!left.length) return { title: "Šiandien atlikta", buttons: ["Baigti"] };
    return {
      title: subjectName(subject) + " atlikta",
      buttons: left.map(function (s) { return has(START, s) ? "Pradėti " + START[s] : "Pradėti: " + subjectName(s); }),
    };
  }

  // ---- learning from a mistake (SPEC.md §7.3) ------------------------------
  // The five anti-guessing types. An item of one of them may carry `steps`
  // (the solution, 1 to 5 short texts) and `again` (a similar task of the same
  // type). A wrong shape is ignored, never an error.

  var SCORED_TYPES = ["quick_math", "number_input", "choice", "compare", "match"];
  var MAX_STEPS = 5;
  var ATTEMPTS_PLAIN = 4; // an item without steps: today's four tries
  var ATTEMPTS_WITH_STEPS = 2; // with steps: the second wrong try ends the item
  var ATTEMPTS_AGAIN = 2; // the similar task: one retry
  var ATTEMPTS_FEW_CHOICES = 1; // two or three choices: a second try is a guess

  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  function isScoredType(type) {
    return SCORED_TYPES.indexOf(type) !== -1;
  }

  // `steps` -> array of 1..5 non-empty strings (numbers become text), or null.
  function validSteps(steps) {
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_STEPS) return null;
    var out = [];
    for (var i = 0; i < steps.length; i++) {
      var s = steps[i];
      if (typeof s === "number" && isFinite(s)) s = String(s);
      if (typeof s !== "string" || s.trim() === "") return null;
      out.push(s.trim());
    }
    return out;
  }

  function isInt(v) {
    return typeof v === "number" && isFinite(v) && Math.floor(v) === v;
  }

  function isTextOrNumber(v) {
    return (typeof v === "string" && v.trim() !== "") || (typeof v === "number" && isFinite(v));
  }

  // Does data/answer have the shape the type's renderer and check need?
  function taskShapeOk(type, data, answer) {
    if (!isPlainObject(data) || !isPlainObject(answer)) return false;
    var i;
    switch (type) {
      case "quick_math":
      case "number_input":
        return typeof answer.value === "number" && isFinite(answer.value);
      case "choice":
        if (!Array.isArray(data.options) || data.options.length < 2) return false;
        for (i = 0; i < data.options.length; i++) if (!isTextOrNumber(data.options[i])) return false;
        return isInt(answer.index) && answer.index >= 0 && answer.index < data.options.length;
      case "compare":
        return isTextOrNumber(data.left) && isTextOrNumber(data.right) &&
          (answer.sign === "<" || answer.sign === ">" || answer.sign === "=");
      case "match":
        if (!Array.isArray(data.left) || !Array.isArray(data.right)) return false;
        if (data.left.length < 1 || data.left.length !== data.right.length) return false;
        for (i = 0; i < data.left.length; i++) if (!isTextOrNumber(data.left[i]) || !isTextOrNumber(data.right[i])) return false;
        if (!Array.isArray(answer.pairs) || answer.pairs.length !== data.left.length) return false;
        for (i = 0; i < answer.pairs.length; i++) {
          var p = answer.pairs[i];
          if (!Array.isArray(p) || p.length !== 2 || !isInt(p[0]) || !isInt(p[1])) return false;
          if (p[0] < 0 || p[0] >= data.left.length || p[1] < 0 || p[1] >= data.right.length) return false;
        }
        return true;
      default:
        return false;
    }
  }

  // The item's similar task, ready to render as an item of the same type, or
  // null when there is none or its shape is wrong. Its own broken `steps` are
  // dropped (the answer is shown instead); `hint` is never carried over.
  function validAgain(item) {
    if (!isPlainObject(item) || !isScoredType(item.type) || !isPlainObject(item.again)) return null;
    var a = item.again;
    if (typeof a.prompt !== "string" || a.prompt.trim() === "") return null;
    if (!taskShapeOk(item.type, a.data, a.answer)) return null;
    return {
      id: String(item.id) + ":again",
      type: item.type,
      prompt: a.prompt,
      data: a.data,
      answer: a.answer,
      steps: validSteps(a.steps),
    };
  }

  // The item's steps, only for the five types (null otherwise).
  function itemSteps(item) {
    if (!isPlainObject(item) || !isScoredType(item.type)) return null;
    return validSteps(item.steps);
  }

  // A `choice` with two or three options (brief REVIEW-1).
  function hasFewChoices(item) {
    if (!isPlainObject(item) || item.type !== "choice" || !isPlainObject(item.data)) return false;
    var o = item.data.options;
    return Array.isArray(o) && (o.length === 2 || o.length === 3);
  }

  // How many tries a task gets: a choice of two or three 1 (the similar task
  // too), the similar task 2, an item with steps 2, every other item 4. A sentence's
  // check: three answers 2, „Taip“ or „Ne“ 1.
  function maxAttempts(item, isAgain) {
    if (isPlainObject(item) && item.type === "sentence_read") return sentenceAnswers(item).length === 3 ? 2 : 1;
    if (hasFewChoices(item)) return ATTEMPTS_FEW_CHOICES;
    if (isAgain) return ATTEMPTS_AGAIN;
    return itemSteps(item) ? ATTEMPTS_WITH_STEPS : ATTEMPTS_PLAIN;
  }

  // What a wrong try leads to: "retry" while tries are left, otherwise
  // "steps" (show the worked solution) when there are steps, else "answer".
  function afterWrong(attempt, max, hasSteps) {
    if (attempt < max) return "retry";
    return hasSteps ? "steps" : "answer";
  }

  // After an item is over (answered, or its solution shown): does its similar
  // task come next? Only when the item ended on its steps.
  function againFollows(item, outcome) {
    return outcome === "steps" && !!validAgain(item);
  }

  // The retry line under a wrong try follows the set's subject: maths sends to
  // the notebook (H) or a sheet (L), a Lithuanian task that belongs to a text
  // to the text, everything else gets the calm line.
  function retryLine(learner, subject, hasText) {
    if (subject === "matematika") {
      return learner === "l" ? "Dar kartą. Skaičiuok ant lapo." : "Dar kartą. Skaičiuok sąsiuvinyje.";
    }
    if (subject === "lietuviu" && hasText) return "Dar kartą. Paskaityk tekstą.";
    return "Dar kartą. Pagalvok ramiai.";
  }

  // The rule card a set opens with: its first item, an `open_schema` that asks
  // for no number (one with `answer.value` is a task). Otherwise null.
  function ruleCard(items) {
    var it = Array.isArray(items) ? items[0] : null;
    if (!isPlainObject(it) || it.type !== "open_schema") return null;
    return isPlainObject(it.answer) && typeof it.answer.value === "number" ? null : it;
  }

  // Where a set restarts after a reload. `answers` holds one entry per
  // finished item, in order; `index` is the saved position. If the item at
  // `index` was already saved (it ended, then the page reloaded before moving
  // on), it is never shown or saved again: either its similar task restarts
  // (when it ended on its steps, has a similar task and that has no outcome
  // yet) or the set moves on to the next item.
  // Returns { index, stage: "item" | "again" }.
  function resumePoint(items, answers, index) {
    items = Array.isArray(items) ? items : [];
    answers = Array.isArray(answers) ? answers : [];
    var i = isInt(index) && index >= 0 ? index : 0;
    if (i >= items.length) return { index: items.length, stage: "item" };
    var last = answers.length ? answers[answers.length - 1] : null;
    var item = items[i];
    // one entry per finished item, so item i saved means at least i + 1 entries
    if (!last || !item || answers.length <= i || last.item_id !== item.id) {
      return { index: i, stage: "item" };
    }
    // with steps an item gets two tries, so a wrong saved answer ended on them
    if (last.correct === false && itemSteps(item) && !("again" in last) && validAgain(item)) {
      return { index: i, stage: "again" };
    }
    return { index: i + 1, stage: "item" };
  }

  // The similar task's outcome as stored inside the first item's answer.
  function againRecord(answer, correct, attempts, seconds) {
    return { answer: answer, correct: !!correct, attempts: attempts, seconds: seconds };
  }

  // ---- right or wrong (shared by the normal items and the test mode) ------
  // The answer shapes the renderers record: {value} for quick_math and
  // number_input (a typed text that Number() cannot read stays text, and is
  // never right), {index} for choice, {sign} for compare, {pairs} for match.
  function checkAnswer(item, answer) {
    if (!isPlainObject(item) || !isPlainObject(item.answer) || !isPlainObject(answer)) return false;
    var want = item.answer;
    switch (item.type) {
      case "quick_math":
      case "number_input":
        return typeof answer.value === "number" && !isNaN(answer.value) && answer.value === want.value;
      case "choice":
      case "sentence_read":
        return answer.index === want.index;
      case "compare":
        return answer.sign === want.sign;
      case "match": {
        var wanted = Array.isArray(want.pairs) ? want.pairs : [];
        var got = Array.isArray(answer.pairs) ? answer.pairs : [];
        var key = function (p) { return Array.isArray(p) ? p[0] + ":" + p[1] : ""; };
        var wantSet = {};
        var gotSet = {};
        var nWant = 0;
        var nGot = 0;
        wanted.forEach(function (p) { if (!wantSet[key(p)]) { wantSet[key(p)] = true; nWant++; } });
        got.forEach(function (p) { if (!gotSet[key(p)]) { gotSet[key(p)] = true; nGot++; } });
        if (nWant !== nGot) return false;
        for (var k in wantSet) if (!gotSet[k]) return false;
        return true;
      }
      default:
        return false;
    }
  }

  // A typed number as the renderers record it: empty -> null, else {value}
  // with what Number() makes of it (text it cannot read stays text).
  function numberAnswer(raw) {
    var t = String(raw === undefined || raw === null ? "" : raw).trim();
    if (t === "") return null;
    var v = Number(t);
    return { value: isNaN(v) ? t : v };
  }

  // ---- test mode (SPEC.md §5.9, §7.5) -----------------------------------
  // A set is a test when its first item is `test_start`. One task a screen,
  // free movement, no right or wrong until the end; then points.

  var TEST_TYPES = ["number_input", "choice", "compare", "match"];
  var TEST_MINUTES = 60;

  function isTest(items) {
    return Array.isArray(items) && items.length > 0 && isPlainObject(items[0]) && items[0].type === "test_start";
  }

  // The start item: title, the few lines, minutes (a whole number 1..600,
  // anything else 60).
  function testStart(items) {
    var it = isTest(items) ? items[0] : {};
    var d = isPlainObject(it.data) ? it.data : {};
    var m = d.minutes;
    return {
      title: typeof it.prompt === "string" ? it.prompt : "",
      text: typeof d.text === "string" ? d.text : "",
      minutes: isInt(m) && m >= 1 && m <= 600 ? m : TEST_MINUTES,
    };
  }

  function itemPoints(item) {
    return isPlainObject(item) && item.points === 2 ? 2 : 1;
  }

  // The test's tasks in order. `passage` items are no screen of their own;
  // any other type, or a task whose data/answer does not fit its type, is
  // left out (its id in `leftOut`, the caller warns).
  function testTasks(items) {
    var tasks = [];
    var leftOut = [];
    if (!isTest(items)) return { tasks: tasks, leftOut: leftOut };
    for (var i = 1; i < items.length; i++) {
      var it = items[i];
      if (isPlainObject(it) && it.type === "passage") continue;
      if (isPlainObject(it) && TEST_TYPES.indexOf(it.type) !== -1 && taskShapeOk(it.type, it.data, it.answer)) {
        tasks.push(it);
      } else {
        leftOut.push(isPlainObject(it) && it.id !== undefined ? String(it.id) : "#" + i);
      }
    }
    return { tasks: tasks, leftOut: leftOut };
  }

  // The passage an item refers to, anywhere in the set.
  function findPassageIn(items, ref) {
    if (!Array.isArray(items) || ref === undefined || ref === null) return null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (isPlainObject(it) && it.type === "passage" && it.id === ref && isPlainObject(it.data)) return it;
    }
    return null;
  }

  // Lithuanian noun after a number: 1, 21, 31… -> one; 2–9, 22–29… -> few;
  // 0, 10–20, 30… -> many.
  function ltForm(n, one, few, many) {
    var t = Math.abs(n) % 100;
    var u = Math.abs(n) % 10;
    if (t >= 11 && t <= 19) return many;
    if (u === 1) return one;
    if (u === 0) return many;
    return few;
  }

  function nUzduotys(n) { return n + " " + ltForm(n, "užduotis", "užduotys", "užduočių"); }
  function nTaskai(n) { return n + " " + ltForm(n, "taškas", "taškai", "taškų"); }

  function maxPoints(tasks) {
    return tasks.reduce(function (s, t) { return s + itemPoints(t); }, 0);
  }

  // „20 užduočių · 30 taškų · 60 minučių“
  function testSummary(tasks, minutes) {
    return nUzduotys(tasks.length) + " · " + nTaskai(maxPoints(tasks)) + " · " +
      minutes + " " + ltForm(minutes, "minutė", "minutės", "minučių");
  }

  // „3 užduotis“ (task number three), in a test „3 užduotis · 2 taškai“
  function taskLabel(n, points) {
    return n + " užduotis" + (points === undefined ? "" : " · " + nTaskai(points));
  }

  // Before the end: how many tasks have no answer.
  function emptyLine(nEmpty) {
    if (nEmpty <= 0) return "Atsakei į visas užduotis.";
    return "Dar " + nUzduotys(nEmpty) + " be atsakymo";
  }

  // Time left in whole minutes, rounded up: „Liko 43 min“; the last five
  // minutes are marked; `over` at zero.
  function timeLeft(minutes, elapsedMs) {
    var left = minutes * 60000 - Math.max(0, elapsedMs || 0);
    var m = Math.max(0, Math.ceil(left / 60000));
    return { minutes: m, last5: left <= 5 * 60000, over: left <= 0, text: "Liko " + m + " min" };
  }

  // Only time with the page open counts: one clock tick adds the real time
  // since the last one, but never more than a minute (a sleeping device).
  function addElapsed(ms, deltaMs) {
    var d = typeof deltaMs === "number" && isFinite(deltaMs) ? deltaMs : 0;
    return (ms || 0) + Math.min(60000, Math.max(0, d));
  }

  // Is there an answer to score? A match counts only with every pair made.
  function isAnswered(item, answer) {
    if (!isPlainObject(item) || !isPlainObject(answer)) return false;
    switch (item.type) {
      case "quick_math":
      case "number_input":
        return isTextOrNumber(answer.value);
      case "choice":
        return isInt(answer.index) && Array.isArray(item.data && item.data.options) &&
          answer.index >= 0 && answer.index < item.data.options.length;
      case "compare":
        return answer.sign === "<" || answer.sign === ">" || answer.sign === "=";
      case "match":
        return Array.isArray(answer.pairs) && isPlainObject(item.data) && Array.isArray(item.data.left) &&
          answer.pairs.length === item.data.left.length;
      default:
        return false;
    }
  }

  // The saved answers: one per task, in the items' order. Empty -> answer
  // null, correct false, skipped. Points = the task's points when right.
  function scoreTest(tasks, responses, msById) {
    responses = isPlainObject(responses) ? responses : {};
    msById = isPlainObject(msById) ? msById : {};
    return tasks.map(function (t) {
      var r = responses[t.id];
      var answered = isAnswered(t, r);
      var correct = answered && checkAnswer(t, r);
      var max = itemPoints(t);
      var points = correct ? max : 0;
      var entry = {
        item_id: t.id,
        answer: answered ? r : null,
        correct: correct,
        seconds: Math.round((Number(msById[t.id]) || 0) / 1000),
        attempts: 1,
        points: points,
        max_points: max,
        stars: points,
      };
      if (!answered) entry.skipped = true;
      return entry;
    });
  }

  // The row of numbers above the task.
  function testRow(tasks, responses, current) {
    responses = isPlainObject(responses) ? responses : {};
    return tasks.map(function (t, i) {
      return { n: i + 1, current: i === current, answered: isAnswered(t, responses[t.id]) };
    });
  }

  function countEmpty(tasks, responses) {
    return testRow(tasks, responses, -1).filter(function (r) { return !r.answered; }).length;
  }

  // „0,5“ for a number; a text stays as it is.
  function numText(v) { return typeof v === "number" ? String(v).replace(".", ",") : String(v); }

  // An answer as plain text (a wrong one in a set, the solutions), or null: none,
  // or a type whose answer is not said in one line (letter_hunt, letter_flash,
  // eye_track, trace) or that has none (passage, printable, read_aloud).
  function answerText(item, answer) {
    if (!isPlainObject(item) || !isPlainObject(answer)) return null;
    var d = isPlainObject(item.data) ? item.data : {};
    switch (item.type) {
      case "quick_math":
      case "number_input":
      case "open_schema":
        return isTextOrNumber(answer.value) ? numText(answer.value) : null;
      case "syllable_build":
        return isTextOrNumber(answer.word) ? String(answer.word) : null;
      case "line_find": {
        // the picked cell, 1-based; the right one may be given by its value
        var row = Array.isArray(d.rows) ? d.rows[answer.picked_row - 1] : null;
        var cell = Array.isArray(row) ? row[answer.picked_col - 1] : answer.value;
        return isTextOrNumber(cell) ? numText(cell) : null;
      }
      case "choice":
      case "word_gap":
        return Array.isArray(d.options) && isInt(answer.index) && d.options[answer.index] !== undefined
          ? String(d.options[answer.index]) : null;
      case "sentence_read": {
        var words = isPlainObject(d.check) ? sentenceAnswers(item)[answer.index] : undefined;
        return words === undefined ? null : words;
      }
      case "compare":
        return typeof answer.sign === "string" ? numText(d.left) + " " + answer.sign + " " + numText(d.right) : null;
      case "match": {
        if (!Array.isArray(answer.pairs) || !Array.isArray(d.left) || !Array.isArray(d.right)) return null;
        var parts = answer.pairs
          .filter(function (p) { return Array.isArray(p) && d.left[p[0]] !== undefined && d.right[p[1]] !== undefined; })
          .sort(function (a, b) { return a[0] - b[0]; })
          .map(function (p) { return d.left[p[0]] + " — " + d.right[p[1]]; });
        return parts.length ? parts.join(", ") : null;
      }
      default:
        return null;
    }
  }

  // ---- sentence_read (SPEC.md §13.8) --------------------------------------
  // One sentence a screen, then an optional check of its meaning. The state `st`
  // is never changed in place: each press gives a new one (or the same one, when
  // the press means nothing). `now` is the clock in ms, from the caller.

  var YES_NO = ["Taip", "Ne"];
  var FAST_MS = 1000; // a pick this soon after the answers appeared

  function isText(v) { return typeof v === "string" && v.trim() !== ""; }

  function allTexts(list, min, max) {
    return Array.isArray(list) && list.length >= min && list.length <= max && list.every(isText);
  }

  // Does the item have the shape its screens need? If not, it is shown as an
  // item of an unknown type.
  function sentenceOk(item) {
    if (!isPlainObject(item) || item.type !== "sentence_read" || !isPlainObject(item.data)) return false;
    var s = item.data.sentences;
    if (!Array.isArray(s) || s.length < 1 || s.length > 12) return false;
    if (!s.every(function (x) { return isPlainObject(x) && allTexts(x.lines, 1, 4); })) return false;
    var c = item.data.check;
    if (c === undefined || c === null) return true;
    if (!isPlainObject(c)) return false;
    if (c.kind === "options" ? !allTexts(c.options, 3, 3) || !isText(c.question) : c.kind !== "yes_no") return false;
    return isPlainObject(item.answer) && isInt(item.answer.index) && item.answer.index >= 0 &&
      item.answer.index < sentenceAnswers(item).length;
  }

  function sentenceCheck(item) { return item.data.check || null; }

  function sentenceAnswers(item) {
    var c = sentenceCheck(item);
    return !c ? [] : c.kind === "yes_no" ? YES_NO : c.options;
  }

  // The sentences as plain text, one a line.
  function sentenceText(item) {
    return item.data.sentences.map(function (s) { return s.lines.join(" "); }).join("\n");
  }

  // The panel above a question about the story.
  function sentencePanel(item) {
    return { title: isText(item.data.title) ? item.data.title : "", text: sentenceText(item) };
  }

  // at: the sentence; asking: level 2's second screen; picks: every pick, in order;
  // since: when the sentence came on the screen (null: it is not on it);
  // askedAt: when the answers first appeared.
  function sentenceStart(item, now) {
    var st = { at: 0, asking: false, picks: [], over: false, ms: item.data.sentences.map(function () { return 0; }), since: now, askedAt: null, pickedAt: null, backs: 0, looks: 0 };
    return withAnswers(item, st, now);
  }

  function isLast(item, st) { return st.at === item.data.sentences.length - 1; }

  // Are the answers on the screen? On level 1 they are under the last sentence.
  function answersShown(item, st) {
    return !!sentenceCheck(item) && !st.over && isLast(item, st) && (item.data.level !== 2 || st.asking);
  }

  function withAnswers(item, st, now) {
    if (st.askedAt === null && answersShown(item, st)) st.askedAt = now;
    return st;
  }

  // The next state, with the time of the sentence on the screen added to it.
  function sentenceStep(item, st, now, change) {
    var next = Object.assign({}, st, { ms: st.ms.slice(), picks: st.picks.slice() });
    if (st.since !== null) next.ms[st.at] += Math.max(0, now - st.since);
    next.since = now;
    change(next);
    return withAnswers(item, next, now);
  }

  // „Toliau“ on a sentence: the next one, the question of level 2, or the end.
  function sentenceNext(item, st, now) {
    if (st.over || answersShown(item, st)) return st;
    return sentenceStep(item, st, now, function (n) {
      if (!isLast(item, st)) n.at += 1;
      else {
        n.since = null;
        if (sentenceCheck(item)) n.asking = true;
        else n.over = true;
      }
    });
  }

  // „Atgal“: the sentence before.
  function sentenceBack(item, st, now) {
    if (!sentenceView(item, st).back) return st;
    return sentenceStep(item, st, now, function (n) {
      n.at -= 1;
      n.backs += 1;
    });
  }

  // „Pažiūrėti sakinį dar kartą“ (level 2).
  function sentenceLook(item, st, now) {
    if (!sentenceView(item, st).look) return st;
    return sentenceStep(item, st, now, function (n) {
      n.asking = false;
      n.looks += 1;
    });
  }

  // A pick is the check. Right, or no try left: the item is over.
  function sentencePick(item, st, index, now) {
    if (!answersShown(item, st) || st.picks.indexOf(index) !== -1 || sentenceAnswers(item)[index] === undefined) return st;
    return sentenceStep(item, st, now, function (n) {
      if (n.pickedAt === null) n.pickedAt = now;
      n.picks.push(index);
      n.over = index === item.answer.index || n.picks.length >= maxAttempts(item);
      if (n.over) n.since = null;
    });
  }

  // What the screen holds. lines: the sentence, or null (level 2's question);
  // wrong: the picked answers that are red and cannot be picked again; again: the
  // line under a wrong pick; given: the last pick of an item that is over.
  function sentenceView(item, st) {
    var check = sentenceCheck(item);
    var shown = answersShown(item, st);
    var tried = st.picks.length > 0;
    return {
      lines: shown && item.data.level === 2 && !tried ? null : item.data.sentences[st.at].lines,
      note: !!check && item.data.level === 2 && !shown && !st.over,
      question: check && (shown || st.over) ? (isText(check.question) ? check.question : "Ar tai tiesa?") : null,
      answers: shown ? sentenceAnswers(item) : null,
      wrong: shown ? st.picks : [],
      again: shown && tried,
      given: st.over && tried ? { index: st.picks[st.picks.length - 1] } : null,
      next: !shown,
      back: st.at > 0 && !st.over && !tried && !st.asking,
      look: shown && item.data.level === 2 && !tried,
      over: st.over,
    };
  }

  // What is saved of an item that is over. `attempt` counts the stars.
  function sentenceEntry(item, st) {
    var checked = !!sentenceCheck(item);
    var words = sentenceText(item).split(/\s+/).filter(function (w) { return /[\p{L}\p{N}]/u.test(w); });
    var extra = { word_count: words.length, sentence_ms: st.ms.map(Math.round), backs: st.backs, looks: st.looks };
    if (!checked) return { answer: null, correct: null, attempt: 0, extra: extra };
    var last = { index: st.picks[st.picks.length - 1] };
    extra.attempts = st.picks.length;
    extra.first_answer = { index: st.picks[0] };
    if (st.pickedAt - st.askedAt < FAST_MS) extra.fast = true;
    return { answer: last, correct: checkAnswer(item, last), attempt: st.picks.length, extra: extra };
  }

  // The item as the shared look's builders read it (look/results.js knows the task
  // types by name, and any other type by a number in its answer): one with a check
  // is a task, its explanation is the `hint`, its text and question are what an
  // opened row of the end screen shows. Every other item is handed on as it is.
  function lookItem(item) {
    if (!sentenceOk(item)) return item;
    var out = { id: item.id, type: item.type, prompt: sentenceText(item), data: {} };
    var c = sentenceCheck(item);
    if (!c) return out;
    out.data = { check: c, text: isText(c.question) ? c.question : "Ar tai tiesa?" };
    out.answer = { index: item.answer.index, value: item.answer.index };
    if (isText(c.why)) out.hint = c.why;
    return out;
  }

  // The sentence_read item a `passage_ref` of the item at `index` means, or null.
  function sentenceRef(items, index) {
    var it = items[index];
    if (!isPlainObject(it) || it.passage_ref === undefined || it.passage_ref === null) return null;
    for (var i = index - 1; i >= 0; i--) {
      if (sentenceOk(items[i]) && items[i].id === it.passage_ref) return items[i];
    }
    return null;
  }

  // A quiet screen (a sentence, or a question about sentences read) has the name
  // of the session's part in the header, "" without one. Any other task: null.
  function quietPart(items, index) {
    var it = items[index];
    if (!sentenceOk(it) && !sentenceRef(items, index)) return null;
    return isPlainObject(it.data) && isText(it.data.part) ? it.data.part : "";
  }

  // The text above a question was opened: counted in `open` until the question is
  // saved, then in its saved entry.
  function textOpened(open, answers, itemId) {
    var last = answers[answers.length - 1];
    var entry = last && last.item_id === itemId ? last : open;
    entry.text_opens = (entry.text_opens || 0) + 1;
  }

  // 2 for a right first try, 1 for a later one, 0 for never.
  function starsFor(correct, attempt) { return correct ? (attempt <= 1 ? 2 : 1) : 0; }

  global.NMPPGames = {
    sentenceOk: sentenceOk,
    sentenceStart: sentenceStart,
    sentenceNext: sentenceNext,
    sentenceBack: sentenceBack,
    sentenceLook: sentenceLook,
    sentencePick: sentencePick,
    sentenceView: sentenceView,
    sentenceEntry: sentenceEntry,
    sentencePanel: sentencePanel,
    sentenceRef: sentenceRef,
    lookItem: lookItem,
    quietPart: quietPart,
    textOpened: textOpened,
    starsFor: starsFor,
    isScoredType: isScoredType,
    validSteps: validSteps,
    itemSteps: itemSteps,
    validAgain: validAgain,
    maxAttempts: maxAttempts,
    afterWrong: afterWrong,
    againFollows: againFollows,
    retryLine: retryLine,
    ruleCard: ruleCard,
    resumePoint: resumePoint,
    againRecord: againRecord,
    checkAnswer: checkAnswer,
    numberAnswer: numberAnswer,
    isTest: isTest,
    testStart: testStart,
    itemPoints: itemPoints,
    testTasks: testTasks,
    findPassageIn: findPassageIn,
    ltForm: ltForm,
    testSummary: testSummary,
    taskLabel: taskLabel,
    emptyLine: emptyLine,
    timeLeft: timeLeft,
    addElapsed: addElapsed,
    isAnswered: isAnswered,
    scoreTest: scoreTest,
    testRow: testRow,
    countEmpty: countEmpty,
    answerText: answerText,
    flushAbandoned: flushAbandoned,
    flushPending: flushPending,
    deviceToken: deviceToken,
    serverAnswer: serverAnswer,
    ownAnswers: ownAnswers,
    signInQuery: signInQuery,
    remainingSets: remainingSets,
    subjectName: subjectName,
    endWords: endWords,
    W: W, H: H,
    buildPath: buildPath, positionAt: positionAt, project: project,
    pickChangeTimes: pickChangeTimes, scoreEyeTrack: scoreEyeTrack,
    huntOutcome: huntOutcome, flashOutcome: flashOutcome, traceStats: traceStats,
  };
})(window);
