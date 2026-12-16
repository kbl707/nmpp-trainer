// Pure logic for the eye/letter training item types (SPEC.md §5.4–§5.8):
// path geometry, the red-moment scheduler and the scorers; and the rules of
// the retry flow after a mistake (§7.3: steps, the similar task, where a set
// resumes). No DOM, no session state — so it can be unit-tested on its own.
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

  // ---- learning from a mistake (SPEC.md §7.3) ------------------------------
  // The five anti-guessing types. An item of one of them may carry `steps`
  // (the solution, 1 to 5 short texts) and `again` (a similar task of the same
  // type). A wrong shape is ignored, never an error.

  var SCORED_TYPES = ["quick_math", "number_input", "choice", "compare", "match"];
  var MAX_STEPS = 5;
  var ATTEMPTS_PLAIN = 4; // an item without steps: today's four tries
  var ATTEMPTS_WITH_STEPS = 2; // with steps: the second wrong try ends the item
  var ATTEMPTS_AGAIN = 2; // the similar task: one retry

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

  // How many tries a task gets: the similar task 2, an item with steps 2,
  // every other item 4.
  function maxAttempts(item, isAgain) {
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

  // The retry line under a wrong try. The three newer subjects share a calm
  // line; otherwise H gets the maths line and L the reading line.
  var CALM_SUBJECTS = ["anglu", "visuomene", "gamta"];
  function retryLine(learner, subject) {
    if (CALM_SUBJECTS.indexOf(subject) !== -1) return "Dar kartą. Pagalvok ramiai.";
    return learner === "l" ? "Dar kartą. Paskaityk tekstą." : "Dar kartą. Skaičiuok sąsiuvinyje.";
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

  global.NMPPGames = {
    isScoredType: isScoredType,
    validSteps: validSteps,
    itemSteps: itemSteps,
    validAgain: validAgain,
    maxAttempts: maxAttempts,
    afterWrong: afterWrong,
    againFollows: againFollows,
    retryLine: retryLine,
    resumePoint: resumePoint,
    againRecord: againRecord,
    flushAbandoned: flushAbandoned,
    flushPending: flushPending,
    remainingSets: remainingSets,
    W: W, H: H,
    buildPath: buildPath, positionAt: positionAt, project: project,
    pickChangeTimes: pickChangeTimes, scoreEyeTrack: scoreEyeTrack,
    huntOutcome: huntOutcome, flashOutcome: flashOutcome, traceStats: traceStats,
  };
})(window);
