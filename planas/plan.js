// Plan page (/planas/, SPEC.md §14): one learner's day, one task a screen,
// the day's plan as a path between tasks. It talks only to the plan_* RPCs
// (supabase/schema.sql); the pure logic is in plan-core.js. A lesson with
// voice (plan_media_day) plays in the page from a signed storage address.
//
// Where a code or the device token is held — keep this list true (it is also
// in SPEC.md §14):
//   * family code: the #family-code field until „Atidaryti planą“ is pressed;
//     then one local variable for the plan_login call. The field is emptied
//     before the call is sent.
//   * parent code: the #parent-code field until „Patvirtinti pažymėtus“ or an
//     „Atšaukti“ is pressed; then one local variable for the plan_approve or
//     plan_reopen call. The field is emptied before the call is sent, whatever
//     the answer. „Grąžinti“ takes no code (plan_return with the device token
//     only): it neither reads nor empties the field. A code typed and not sent
//     is emptied when the panel closes, the tab is hidden or left, and on the
//     way back to the family-code form.
//   * setup code and the two new codes (only at #setup): the five #setup-…
//     fields until „Nustatyti kodus“ is pressed; then one local array for the
//     plan_setup call. Every field is emptied on every press, before the call
//     is sent. Nothing typed there is read from the address or stored.
//   * device token: localStorage["plan:token"], and `memToken` below while
//     the page is open (the only copy when storage is unavailable). Removed
//     when the server refuses it and after a successful plan_setup. The
//     trainer (/ and /l/uzduotys/) reads the same key and sends the token with
//     its calls.
// Nothing else: no code or token goes into the address, the console, another
// storage key or the page text. (localStorage["plan:extra:<who>:<day>"] holds
// only a small number: how many more old tasks the child asked for that day.)
(function () {
  "use strict";

  var C = window.PlanCore;
  var TOKEN_KEY = "plan:token";
  var MIN_REFRESH_MS = 5000;
  var TIMEOUT_MS = 10000;
  var BAND_MS = 1300;   // „Puiku!“ stays this long, then the day's plan
  var HOLD_MS = 600;    // after a screen changes, taps on it wait this long

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  }

  function hidden(node) { node.setAttribute("aria-hidden", "true"); return node; }

  var today = C.isoFromDate(new Date());
  var P = C.readParams(location.search, today); // { who, day, mock, sound }
  // /planas/#setup shows the form that sets the codes instead of the plan.
  // Only this one word is read from the address, never a code.
  var SETUP = location.hash === "#setup";
  var S = {
    data: null,       // the last plan_day answer, with the page's own ticks on top
    offline: false,   // the last read failed
    loading: false,
    lastAt: 0,        // when the last read succeeded
    seq: 0,           // goes up with every saved tick
    pending: 0,       // ticks on their way
    screen: P.mock === "stars" ? "stars" : "plan", // plan | path | task | stars; path: the day's path
                      // even when nothing is left (from the end screen's „Grįžti į dieną“)
    back: "plan",     // where „Atgal“ on the stars screen goes
    cur: null,        // the id of the task on screen
    opened: {},       // task id -> its main link was opened on this visit
    skipped: {},      // task id -> „Ne šiandien“ on this visit (with the server's put_off: skippedNow())
    noteOpen: {},     // task id -> „Skaityti visą“ pressed
    extra: 0,         // „Dar vienas senas darbas“ presses, for this learner and day
    putOff: {},       // old task id -> „Ne šiandien“ on this day (kept on the device)
    saving: false,    // „Padariau“ is on its way
    failed: null,     // the task whose „Padariau“ could not be saved
    band: null,       // {points, n}: „Puiku!“ on screen
    rewards: 0,       // how many bands this visit (the next sticker)
    holdUntil: 0,
    sel: {},          // step id -> chosen in the approval list (overrides the default)
    panelOpen: C.tabOf(location.hash) != null, // a parent's bookmark opens the panel
    tab: C.tabOf(location.hash) || "approve", // the parents' tab: overview (#apzvalga) | approve (#patvirtinti)
    // the parents' overview (plan_overview; kept apart from the day)
    ov: null,         // the last overview read
    ovState: null,    // the last read's outcome: ok | failed | missing (PlanCore.overviewOutcome)
    ovLoading: false,
    ovOpen: { matematika: true }, // subject code -> its topics unfolded
    // the practice tests on the overview (plan_tests; kept apart, like the overview)
    tests: null,      // the last plan_tests answer that came back right
    testsState: null, // ok | failed | missing (PlanCore.testsOutcome)
    testsLoading: false,
    testOpen: {},     // "ts-<i>" -> the test unfolded
    taskOpen: {},     // "ts-<i>-<j>" -> the task unfolded (practice: "pr-<set>-s<j>", "pr-<set>-a<j>")
    // the practice sets on the overview (plan_practice; kept apart, like the tests)
    prac: null,       // {first, asked, older, sets} (PlanCore.practiceAdd)
    pracState: null,  // ok | failed | missing (PlanCore.practiceOutcome)
    pracAsked: null,  // the p_day of the last call, for a retry
    pracLoading: false,
    pracOpen: {},     // "pr-<set>" -> the set unfolded, "pr-<set>-all" -> „Visos užduotys“
    earlierOpen: false, // „Iš ankstesnių dienų“ unfolded; folded each time the panel opens
    busy: false,      // an approval or an undo is on its way
    // lessons with voice (plan_media_day; kept apart from the day, so a failed
    // call changes nothing else)
    mediaRows: [],    // every recording of the day, off ones too (PlanCore.mediaList)
    media: {},        // lesson id -> [the recordings the child is offered] (PlanCore.mediaByLesson)
    mediaLoading: false,
    heardSent: {},    // recording id -> plan_media_heard sent on this visit
    heardAt: {},      // recording id -> when the server said it was heard
    player: null,     // {id, where, taskId, entry, node, video, failed}: the one player on screen;
                      // where: "task" (a task screen), "parents"
    mediaOpen: {},    // recording id -> „Tekstas“ unfolded in the parents' view
    mediaMsg: null,   // {id, text, kind}: the notice under a recording's line after „Išjungti“ / „Įjungti“
  };

  // ---- the device token ----

  var memToken = null;

  function getToken() {
    var t = memToken;
    try { t = localStorage.getItem(TOKEN_KEY) || memToken; } catch (e) { /* storage blocked */ }
    return C.loginOutcome(t) === "token" ? t : null;
  }

  function storedToken() {
    try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; }
  }

  function setToken(t) {
    memToken = t;
    try { localStorage.setItem(TOKEN_KEY, t); } catch (e) { /* kept in memory only */ }
  }

  function dropToken() {
    memToken = null;
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* nothing stored */ }
  }

  // ---- the old tasks asked for today (kept on the device) ----

  try { S.extra = C.readExtra(localStorage.getItem(C.extraKey(P.who, P.day))); } catch (e) { /* 0 */ }

  function saveExtra() {
    try { localStorage.setItem(C.extraKey(P.who, P.day), String(S.extra)); } catch (e) { /* this visit only */ }
  }

  // ---- the old tasks put off today (ids only, kept on the device) ----

  try { S.putOff = C.readSkip(localStorage.getItem(C.skipKey(P.who, P.day))); } catch (e) { /* none */ }
  Object.keys(S.putOff).forEach(function (id) { S.skipped[id] = true; });

  function savePutOff() {
    try { localStorage.setItem(C.skipKey(P.who, P.day), JSON.stringify(Object.keys(S.putOff))); } catch (e) { /* this visit only */ }
  }

  // „Ne šiandien“: put off for this visit at once; an old task also on the
  // device for the day; a task of the day the server takes
  // (PlanCore.putOffOnServer) also on the server, so it stays put off on every
  // visit and device and the day's ten count without it (decision #16, third
  // amendment).
  function putOff(task) {
    S.skipped[task.id] = true;
    if (task.old) { S.putOff[task.id] = true; savePutOff(); }
    else if (C.putOffOnServer(task)) sendPutOff(task.id, true);
  }

  // „Daryti dabar“, or a press on a put-off stop: taken back first; a lesson
  // the server has put off is taken back there too (at once on the page).
  function takeBack(id) {
    delete S.skipped[id];
    if (S.putOff[id]) { delete S.putOff[id]; savePutOff(); }
    var l = lessons().filter(function (x) { return String(x.id) === String(id); })[0];
    if (l && C.lessonPutOff(l)) {
      S.data = C.setPutOff(S.data, id, false);
      sendPutOff(id, false);
    }
  }

  // plan_put_off; its answer sets the lesson and the day's ten at once, as
  // after a tick. Not in the database yet (404), refused or failed: nothing
  // is shown, the task stays put off for the visit.
  function sendPutOff(id, on) {
    S.pending++;
    call("plan_put_off", { p_token: getToken(), p_lesson: id, p_on: on }).then(function (res) {
      S.pending--;
      if (!res || res.error || !S.data) return;
      var wasPassed = !!(stars() && stars().passed);
      S.data = C.putOffSaved(S.data, res);
      S.seq++;
      if (!wasPassed && stars() && stars().passed) SOUNDS.day();
      render();
      load(); // the week's stars, as after „Padariau“
    }, function () {
      S.pending--;
    });
  }

  // ---- sound (made in code; ?sound=0 turns it off) ----

  var audio = null;

  function tone(freqs, gap, len) {
    if (!P.sound) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audio = audio || new AC();
      if (audio.state === "suspended") audio.resume();
      var t0 = audio.currentTime;
      freqs.forEach(function (f, i) {
        var o = audio.createOscillator(), g = audio.createGain();
        var at = t0 + i * gap;
        o.type = "sine";
        o.frequency.setValueAtTime(f, at);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, at + len);
        o.connect(g);
        g.connect(audio.destination);
        o.start(at);
        o.stop(at + len + 0.02);
      });
    } catch (e) { /* no sound, nothing else changes */ }
  }

  var SOUNDS = {
    done: function () { tone([660, 880], 0.12, 0.22); },
    day: function () { tone([523, 659, 784, 1047], 0.11, 0.3); },
  };

  // ---- the server ----

  function rpc(fn, body) {
    var cfg = window.NMPP_CONFIG;
    if (!cfg || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return Promise.reject(new Error("config"));
    var ac = new AbortController();
    var timer = setTimeout(function () { ac.abort(); }, TIMEOUT_MS);
    return fetch(cfg.SUPABASE_URL + "/rest/v1/rpc/" + fn, {
      method: "POST",
      signal: ac.signal,
      cache: "no-store",
      headers: {
        apikey: cfg.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) { var err = new Error("http"); err.status = r.status; throw err; }
      return r.json();
    }, function (e) {
      clearTimeout(timer);
      throw e;
    });
  }

  // ?mock=…: the same calls answered from a fixture, in memory.
  // „klaida“ plays a wrong parent (or setup) code and „užrakinta“ a lock-out;
  // the setup code „uždaryta“ plays a closed setup; any other code is accepted.
  var mock = !P.mock ? null : (function () {
    var day = C.mockDay(P.who, P.day, P.mock);
    var base = day.stars;
    var earlier = base.week - base.today;
    var earlierOld = base.old_week - C.oldWeekCount({ lessons: day.lessons }, P.day);
    function find(id) {
      var hit = null;
      day.lessons.forEach(function (l) {
        l.steps.forEach(function (s) { if (s.id === id) hit = s; });
      });
      return hit;
    }
    function copy(o) { return JSON.parse(JSON.stringify(o)); }
    function stars() {
      var st = C.starsOf({ lessons: day.lessons }); // with old_bonus, counted as plan_day does
      st.week = st.today + earlier;
      st.passed_days = base.passed_days.filter(function (d) { return d !== P.day; });
      if (st.passed) st.passed_days.push(P.day);
      st.old_week = earlierOld + C.oldWeekCount({ lessons: day.lessons }, P.day);
      return st;
    }
    var trainerOpened = {}; // task id -> its trainer link was opened (markOpened)
    var heard = {}; // recording id -> heard_at, in memory
    var offs = {};  // recording id -> switched off, in memory (plan_media_set)
    function codeError(code) {
      code = String(code).trim().toLowerCase();
      if (code === "klaida") return { error: "code" };
      if (code === "užrakinta" || code === "uzrakinta") return { error: "locked" };
      return null;
    }
    return {
      // not a call: the page tells the mock a trainer link was opened, so
      // the next plan_day answers as if the set was finished (the trigger)
      opened: function (id) { trainerOpened[String(id)] = true; },
      plan_day: function () {
        C.mockTrainerDone(day.lessons, trainerOpened);
        var p = C.progress(day.lessons);
        day.progress = { done: p.done, total: p.total };
        day.waiting = p.waiting;
        day.stars = stars();
        day.uploads = C.uploadsOf({ lessons: day.lessons, day: day.day });
        return copy(day);
      },
      plan_tick: function (b) {
        var s = find(b.p_step);
        if (!s) return { error: "not_found" };
        if (b.p_on && s.state === "open") { s.state = "ticked"; s.ticked_at = new Date().toISOString(); s.returned = false; s.returned_by = null; }
        else if (!b.p_on && s.state === "ticked") { s.state = "open"; s.ticked_at = null; }
        var out = copy(s);
        out.day_passed = stars().passed;
        return out;
      },
      plan_put_off: function (b) { return C.mockPutOff(day.lessons, b); },
      plan_approve: function (b) {
        var err = codeError(b.p_parent);
        if (err) return err;
        var n = 0;
        b.p_steps.forEach(function (id) {
          var s = find(id);
          if (s && s.confirm !== "auto" && (s.state === "open" || s.state === "ticked")) {
            s.state = "approved";
            s.approved_at = new Date().toISOString();
            n++;
          }
        });
        return { ok: true, approved: n };
      },
      plan_reopen: function (b) {
        var err = codeError(b.p_parent);
        if (err) return err;
        var s = find(b.p_step);
        if (!s || s.state !== "approved") return { ok: true, reopened: 0 };
        s.state = "open";
        s.approved_at = null;
        return { ok: true, reopened: 1 };
      },
      plan_return: function (b) { // no parent code: { p_token, p_step }
        var s = find(b.p_step);
        if (!s || s.state !== "ticked" || (s.confirm !== "child" && s.confirm !== "parent")) return { ok: true, returned: 0 };
        s.state = "open";
        s.ticked_at = null;
        s.returned = true;
        s.returned_by = "parent";
        return { ok: true, returned: 1 };
      },
      // one made-up recording on the day's nature lesson, the clip next to the
      // page; in mock=back it starts switched off
      plan_media_day: function () {
        var r = C.mockMedia(day.lessons, P.mock, P.day);
        r.media.forEach(function (m) {
          m.heard_at = heard[m.id] || m.heard_at || null;
          if (offs[m.id] != null) m.off = offs[m.id];
        });
        return copy(r);
      },
      plan_media_set: function (b) {
        return C.mockMediaSet(C.mockMedia(day.lessons, P.mock, P.day), offs, b);
      },
      plan_media_heard: function (b) {
        var known = C.mockMedia(day.lessons, P.mock, P.day).media.some(function (m) { return m.id === b.p_media; });
        if (!known) return { error: "none" };
        heard[b.p_media] = heard[b.p_media] || new Date().toISOString();
        return { ok: true, heard_at: heard[b.p_media] };
      },
      plan_overview: function () { return C.mockOverview(P.who, P.day, P.mock); },
      plan_tests: function () { return C.mockTests(P.who, P.day, P.mock); },
      plan_practice: function (b) { return C.mockPractice(P.day, b.p_day, P.mock); },
      plan_setup: function (b) {
        var code = String(b.p_setup).trim().toLowerCase();
        var family = String(b.p_family).trim();
        var parent = String(b.p_parent).trim();
        if (code === "uždaryta" || code === "uzdaryta") return "closed";
        if (family.length < 6 || parent.length < 6 || family === parent) return "weak";
        if (code === "užrakinta" || code === "uzrakinta") return "locked";
        return code === "klaida" ? "bad" : "ok";
      },
    };
  })();

  function call(fn, body) {
    if (!mock) return rpc(fn, body);
    return new Promise(function (resolve) { setTimeout(function () { resolve(mock[fn](body)); }, 120); });
  }

  // ---- stickers: local files; a missing one falls back to an emoji ----

  var missing = {}; // file -> it failed once on this visit

  function sticker(st, cls) {
    if (missing[st.file]) return hidden(el("span", "stk stk-emoji " + (cls || ""), st.emoji));
    var img = el("img", "stk " + (cls || ""));
    img.alt = "";
    // no onerror attribute under the page's CSP: a listener does the same
    img.addEventListener("error", function () {
      missing[st.file] = true;
      if (img.parentNode) img.parentNode.replaceChild(hidden(el("span", "stk stk-emoji " + (cls || ""), st.emoji)), img);
    });
    img.src = "stickers/" + st.file;
    return img;
  }

  // ---- the day ----

  function stars() { return S.data ? C.starsOf(S.data) : null; }
  function lessons() { return S.data ? S.data.lessons || [] : []; }
  // the day's tasks; a recording puts no lesson on the path (brief DAY-2-page)
  function tasks() { return C.dayTasks(lessons(), P.day, S.extra, S.putOff); }
  // the tasks put off: on this visit or the device, and the server's put_off
  function skippedNow() { return C.skippedOf(lessons(), S.skipped); }

  function findTask(id) {
    var hit = null;
    tasks().forEach(function (t) { if (t.id === id) hit = t; });
    if (hit) return hit;
    // a task that left the list (a reader moved it): show it as it is
    lessons().forEach(function (l) {
      if (String(l.id) === id) hit = { id: id, lesson: l, old: C.laneOf(l) === "later", returned: C.lessonReturned(l) };
    });
    return hit;
  }

  function hold() { S.holdUntil = Date.now() + HOLD_MS; }

  function go(screen, cur) {
    S.screen = screen;
    if (cur !== undefined) S.cur = cur;
    S.failed = null;
    hold();
    render();
    window.scrollTo(0, 0);
  }

  // ---- header: the day's dots and the star counter ----

  function renderTop() {
    var dots = $("dots");
    var star = $("star-btn");
    // the parents' view is a view of its own: no header of the child's
    $("top").hidden = S.panelOpen;
    if (!S.data || S.panelOpen) { dots.hidden = true; star.hidden = true; return; }
    star.hidden = false;
    $("star-count").textContent = String(C.starCount(stars()));
    var ts = tasks();
    dots.hidden = S.screen !== "task" || !ts.length;
    if (dots.hidden) return;
    dots.textContent = "";
    var states = C.taskStates(ts, skippedNow());
    ts.forEach(function (t, i) {
      var cls = states[i] === "done" ? "done" : t.id === S.cur ? "now" : "";
      dots.appendChild(hidden(el("i", cls)));
    });
  }

  // ---- the day's plan ----

  var NS = "http://www.w3.org/2000/svg";

  function pathSvg(n) {
    // the row and ring sizes of the CSS (--rh, --ring), which change with the
    // child and the screen's height
    var cs = window.getComputedStyle(document.body);
    var RH = parseFloat(cs.getPropertyValue("--rh")) || 86;
    var R = parseFloat(cs.getPropertyValue("--ring")) || 68;
    var d = "", px = 0, py = 0;
    for (var i = 0; i < n; i++) {
      var x = R / 2 + (i % 2 ? 44 : 0), y = i * RH + RH / 2;
      d += i ? " C" + px + " " + (py + RH / 2) + "," + x + " " + (y - RH / 2) + "," + x + " " + y : "M" + x + " " + y;
      px = x; py = y;
    }
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", String(R + 50));
    svg.setAttribute("height", String(n * RH));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "dline");
    var p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
    return svg;
  }

  function planScreen(box, ts) {
    var sk = skippedNow();
    var states = C.taskStates(ts, sk);
    var cur = C.currentTask(ts, sk);
    var head = el("div", "dhead");
    head.appendChild(sticker(C.characterSticker(P.who, "hello"), "big"));
    var ht = el("div");
    ht.appendChild(el("h1", "qtitle", "Šiandienos planas"));
    if (P.day !== today) ht.appendChild(el("p", "dsub", C.dateLabel(P.day)));
    head.appendChild(ht);
    box.appendChild(head);

    var list = el("ol", "dpath");
    list.setAttribute("aria-label", "Dienos kelias");
    list.appendChild(pathSvg(ts.length + 1));
    // the day's star stands after the returned tasks and the day's own; the
    // old tasks (taken, done today, put off) come after it
    var finAt = C.finIndex(ts);
    function finStop() {
      var fin = el("li", "dstop fin" + (finAt % 2 ? " odd" : "") + (stars() && stars().passed ? " got" : ""));
      fin.appendChild(hidden(el("span", "dring", "⭐")));
      var fl = el("span", "dlab");
      fl.appendChild(el("b", null, "+" + ((stars() && stars().day_bonus) || 10) + " ⭐"));
      fl.appendChild(el("i", null, "už visą dieną"));
      fin.appendChild(fl);
      return fin;
    }
    ts.forEach(function (t, i) {
      if (i === finAt) list.appendChild(finStop());
      var row = i < finAt ? i : i + 1; // the row on the path, the day's star counted
      var st = states[i];
      var info = C.stopInfo(t, st, S.media);
      var li = el("li", "dstop " + st + (row % 2 ? " odd" : ""));
      // a stop whose task is not done is one button (ring and label) that
      // opens that task: any order, the path's order is only the suggestion
      var hit = li;
      if (info.opens) {
        hit = el("button", "dgo");
        hit.type = "button";
        hit.setAttribute("aria-label", info.label);
        hit.addEventListener("click", function () {
          if (st === "skip") takeBack(t.id); // put off on this visit: taken back first
          go("task", t.id);
        });
        li.appendChild(hit);
      }
      var ring = el("span", "dring");
      ring.appendChild(sticker(C.subjectSticker(t.lesson.subject), "ring"));
      if (st === "done") ring.appendChild(hidden(el("b", "dok", "✓")));
      hit.appendChild(ring);
      var lab = el("span", "dlab");
      lab.appendChild(el("b", null, info.name));
      var sub = el("i");
      if (info.voice) {
        // 🎧 before the second line; a screen reader hears „su įrašu“ there
        sub.appendChild(hidden(el("span", "dmark-voice", C.VOICE_SIGN)));
        sub.appendChild(el("span", "sr-only", C.VOICE_MARK + ", "));
      }
      sub.appendChild(document.createTextNode(info.sub));
      lab.appendChild(sub);
      if (st === "done") lab.appendChild(el("span", "sr-only", ", padaryta"));
      hit.appendChild(lab);
      list.appendChild(li);
    });
    if (finAt >= ts.length) list.appendChild(finStop());
    box.appendChild(list);

    var first = !states.some(function (s) { return s === "done" || s === "skip"; });
    var acts = el("div", "dacts");
    var b = el("button", "dbtn", first && cur >= 0 ? "Pradėti" : "Toliau");
    b.type = "button";
    // nothing left (the path seen from the end screen): „Toliau“ leads back there
    b.addEventListener("click", function () { if (cur >= 0) go("task", ts[cur].id); else go("plan", null); });
    acts.appendChild(b);
    box.appendChild(acts);
  }

  // ---- the end of the day ----

  function oldRowEl() {
    var row = el("div", "oldrow");
    row.appendChild(el("span", null, "Seni darbai šią savaitę"));
    var n = C.oldWeekCount(S.data, P.day);
    C.oldRow(n).forEach(function (on) { row.appendChild(hidden(el("i", on ? "on" : null, on ? "✓" : ""))); });
    row.appendChild(el("span", "sr-only", ": " + Math.min(n, 5) + " iš 5"));
    return row;
  }

  function endScreen(box, ts) {
    var sk = skippedNow();
    var skipped = ts.filter(function (t) { return sk[t.id] && !C.taskDone(t.lesson); });
    var st = stars();
    // put off on a day whose ten count: the finished day, the list quiet under „Atidėta:“
    var v = C.endView(skipped.length, !!(st && st.passed), st && st.day_bonus);
    var head = el("div", "dhead");
    if (v.finished) head.appendChild(sticker(C.characterSticker(P.who, "end"), "big"));
    head.appendChild(el("h1", "qtitle", v.title));
    box.appendChild(head);
    if (v.bonus) box.appendChild(el("p", "dsub", v.bonus));
    if (skipped.length) {
      if (v.listTitle) box.appendChild(el("h2", "qrest-title", v.listTitle));
      var rest = el("ul", v.listTitle ? "qrest quiet" : "qrest");
      skipped.forEach(function (t) {
        var li = el("li", "row");
        li.appendChild(el("b", null, C.taskName(t.lesson)));
        var due = C.duePill(t.lesson, P.day);
        if (due) li.appendChild(el("span", "qdue", due));
        var b = el("button", "dbtn sec", "Daryti dabar");
        b.type = "button";
        b.addEventListener("click", function () { takeBack(t.id); go("task", t.id); });
        li.appendChild(b);
        rest.appendChild(li);
      });
      box.appendChild(rest);
    }
    box.appendChild(oldRowEl());
    var nx = C.nextOld(lessons(), ts);
    // no old task to offer and none put off: say why, in the button's place
    var why = C.endLine(nx, skipped.length, C.notRefreshedToday(S.data.updated_at, new Date(), P.day));
    if (why) {
      var calm = el("div", "dacts");
      calm.appendChild(el("p", "dend", why));
      box.appendChild(calm);
    }
    if (nx) {
      var acts = el("div", "dacts");
      var b = el("button", "dbtn");
      b.type = "button";
      b.appendChild(document.createTextNode("Dar vienas senas darbas"));
      // its open points plus the old-work bonus
      var pts = C.oldReward(nx, stars());
      if (pts) b.appendChild(el("small", null, "+" + pts + " ⭐"));
      b.addEventListener("click", function () {
        // one more place for an old task, so nx is in the list (always more
        // places than old tasks already there: done today, put off, or taken
        // on another device)
        S.extra = C.extraAfterPress(S.extra, ts);
        saveExtra();
        go("task", String(nx.id));
      });
      acts.appendChild(b);
      box.appendChild(acts);
    }
    // a quiet way back to the day's path (brief DAY-2-page)
    var more = el("div", "dmore");
    var back = el("button", "qskip", C.BACK_TO_DAY);
    back.type = "button";
    back.addEventListener("click", function () { go("path", null); });
    more.appendChild(back);
    box.appendChild(more);
  }

  // ---- a task ----

  var SAVE_FAILED = "Nepavyko išsaugoti. Patikrink internetą ir paspausk dar kartą.";

  // One of the task's links was opened (the main button, the title or, on a
  // task that is not a trainer, a small link): „Padariau“ / „Įkėliau“ becomes
  // the main button (after the link has opened); a trainer task keeps
  // „Pradėti“ and shows its line (PlanCore.taskView).
  function markOpened(task) {
    S.opened[task.id] = true;
    if (mock) mock.opened(task.id);
    setTimeout(function () { hold(); render(); }, 0);
  }

  // A task's button: `quiet` is the second one, beside the main button.
  function actButton(task, act, quiet) {
    var b;
    if (act.act === "open") {
      b = el("a", quiet ? "dbtn sec" : "dbtn", act.text);
      b.href = act.url;
      b.target = "_blank";
      b.rel = "noopener";
      b.addEventListener("click", function () { markOpened(task); });
      return b;
    }
    b = el("button", quiet ? "dbtn sec" : "dbtn", act.text);
    b.type = "button";
    b.disabled = S.saving;
    b.addEventListener("click", function () { onDone(task); });
    return b;
  }

  // „← Šiandienos planas“ at the top left of a task and of the stars screen:
  // the day's path, as a press on the dots (brief UNIFY-2-task-buttons).
  function backToDay(box) {
    var b = el("button", "dback");
    b.type = "button";
    b.appendChild(hidden(el("span", "dback-arrow", "←")));
    b.appendChild(document.createTextNode("Šiandienos planas"));
    b.addEventListener("click", function () { go("plan", null); });
    box.appendChild(b);
  }

  function taskScreen(box, task) {
    var v = C.taskView(task, P.day, !!S.opened[task.id]);
    backToDay(box);
    var stage = el("div", "stage");
    var meta = el("p", "qmeta", v.top.join(" · "));
    if (v.due) meta.appendChild(el("span", "qdue", v.due));
    stage.appendChild(meta);
    var head = el("div", "dhead");
    head.appendChild(sticker(v.returned ? C.characterSticker(P.who, "back") : C.subjectSticker(task.lesson.subject), "big"));
    var h1 = el("h1", "qtitle");
    if (v.titleUrl) {
      // the title opens the main link too, and counts as opened the same way
      var tl = el("a", "qtitle-link", v.title);
      tl.href = v.titleUrl;
      tl.target = "_blank";
      tl.rel = "noopener";
      tl.addEventListener("click", function () { markOpened(task); });
      h1.appendChild(tl);
    } else {
      h1.textContent = v.title;
    }
    head.appendChild(h1);
    stage.appendChild(head);
    listenPart(stage, task);
    if (v.back) stage.appendChild(el("p", "qdo", v.back));
    if (v.steps.length > 1) {
      var ol = el("ol", "dlist");
      v.steps.forEach(function (s) { ol.appendChild(el("li", "qdo", s)); });
      stage.appendChild(ol);
    } else if (v.steps.length) {
      stage.appendChild(el("p", "qdo", v.steps[0] + "."));
    }
    if (v.note) {
      var open = !!S.noteOpen[task.id];
      var note = el("p", "dnote-text" + (v.kind === "handin" ? " handin" : "") + (v.noteLong && !open ? " clamp" : ""), v.note);
      stage.appendChild(note);
      if (v.noteLong && !open) {
        var more = el("button", "qskip", "Skaityti visą");
        more.type = "button";
        more.addEventListener("click", function () { S.noteOpen[task.id] = true; render(); });
        stage.appendChild(more);
      }
    }
    if (v.links.length) {
      var row = el("div", "dlinks");
      v.links.forEach(function (k) {
        var a = el("a", "dlink", k.label);
        a.href = k.url;
        a.target = "_blank";
        a.rel = "noopener";
        // any link of the task counts as opened; a trainer task's stays as
        // UNIFY-1 left it (only its button and title)
        if (v.kind !== "trainer") a.addEventListener("click", function () { markOpened(task); });
        row.appendChild(a);
      });
      stage.appendChild(row);
    }
    box.appendChild(stage);

    if (S.band) {
      var band = el("div", "dfb");
      band.setAttribute("role", "status");
      band.appendChild(sticker(C.rewardSticker(P.who, S.band.n), "rew"));
      band.appendChild(el("b", null, "Puiku!"));
      if (S.band.points) band.appendChild(el("span", "dfb-pts", "+" + S.band.points + " ⭐"));
      box.appendChild(band);
      return;
    }
    if (S.failed === task.id) box.appendChild(el("p", "msg calm", SAVE_FAILED));
    if (v.main || v.second) {
      var acts = el("div", "dacts");
      if (v.main) acts.appendChild(actButton(task, v.main));
      if (v.second) acts.appendChild(actButton(task, v.second, true));
      box.appendChild(acts);
    }
    // a trainer task: the stop marks itself when the set is finished
    if (v.wait) box.appendChild(el("p", "qwait", v.wait));
    // quiet links under the buttons: „Atidaryti dar kartą“, „Ne šiandien“
    if (v.again || v.skip) {
      var more = el("div", "dmore");
      if (v.again) {
        var again = el("a", "qskip", "Atidaryti dar kartą");
        again.href = v.again;
        again.target = "_blank";
        again.rel = "noopener";
        more.appendChild(again);
      }
      if (v.skip) {
        var skip = el("button", "qskip", v.skip.text);
        skip.type = "button";
        skip.addEventListener("click", function () { putOff(task); go("plan", null); });
        more.appendChild(skip);
      }
      box.appendChild(more);
    }
  }

  // ---- a lesson with voice: „Klausyk“ and the player (decision #15) ----
  //
  // The buttons stand under the title of every task screen of a lesson that
  // has a recording (the child's list of VOICE-7 is gone; the builder chooses
  // the day such a lesson stands on, brief DAY-2-page). Its press opens a <video> with the browser's own controls
  // in the page and starts it. On the child's screens the end of the
  // recording calls plan_media_heard once. The parents' view plays a
  // recording with the same player, but its player has no "ended" listener at
  // all (PlanCore.endOf("parents") is null), so it cannot count as heard.
  // Nothing here touches the day: if the call, the file or the player fails,
  // the task works as it does without a recording. One player at a time.

  function mediaEntry(id) {
    var hit = null;
    S.mediaRows.forEach(function (m) { if (m.id === id) hit = m; });
    return hit || (S.player && S.player.id === id ? S.player.entry : null);
  }

  function stopPlayer() {
    var p = S.player;
    S.player = null;
    if (!p || !p.video) return;
    try {
      p.video.pause();
      p.video.removeAttribute("src");
      p.video.load(); // lets the file go
    } catch (e) { /* nothing more to stop */ }
  }

  // Is the player's place still on screen? A task's player on its own task
  // screen; the parents' one is checked in
  // renderParents (it stays while the view is open and its row is there).
  function playerShown(p) {
    if (S.panelOpen || !S.data) return false;
    if (p.where === "task") return S.screen === "task" && S.cur === p.taskId;
    return false;
  }

  function playerFailed(id) {
    if (!S.player || S.player.id !== id || S.player.failed) return;
    S.player.failed = true;
    try { S.player.video.pause(); } catch (e) { /* already stopped */ }
    if (S.player.where === "parents") renderParents();
    else render();
  }

  // The end of a recording on the child's screens (never the parents'):
  // plan_media_heard once, and from then on the item reads heard.
  function onEnded(id) {
    var entry = mediaEntry(id);
    if (!C.heardToSend(entry, S.heardSent)) return;
    call("plan_media_heard", { p_token: mock ? "mock" : getToken(), p_media: id }).then(function (res) {
      if (!res || !res.ok) { delete S.heardSent[id]; return; } // the next end tries again
      S.heardAt[id] = res.heard_at || new Date().toISOString();
      S.mediaRows = C.mediaHeard(S.mediaRows, id, S.heardAt[id]);
      S.media = C.mediaByLesson(S.mediaRows);
      if (S.player && S.player.id === id) S.player.entry = C.mediaHeard({ x: S.player.entry }, id, S.heardAt[id]).x;
      render();
    }).catch(function () { delete S.heardSent[id]; });
  }

  // `where`: "task" or "parents" (PlanCore.endOf says what its end does).
  function makePlayer(entry, where, taskId) {
    var parents = where === "parents";
    var box = el("div", parents ? "dplayer pplayer" : "dplayer");
    var video = document.createElement("video");
    video.controls = true;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.preload = "auto";
    video.setAttribute("aria-label", "Pamokos įrašas");
    if (C.endOf(where) === "heard") video.addEventListener("ended", function () { onEnded(entry.id); });
    video.addEventListener("error", function () { playerFailed(entry.id); });
    video.src = entry.url;
    box.appendChild(video);
    var close = el("button", parents ? "btn small" : "dbtn sec", "Uždaryti");
    close.type = "button";
    close.addEventListener("click", function () {
      stopPlayer();
      if (parents) renderParents(); else render();
    });
    box.appendChild(close);
    return { id: entry.id, where: where, taskId: taskId || null, entry: entry, node: box, video: video, failed: false };
  }

  // Start what is on screen from this same press (a phone or a tablet plays
  // only what a tap started).
  function startPlayer(p, id) {
    var played;
    try { played = p.video.play(); } catch (e) { played = null; }
    if (played && played.catch) {
      played.catch(function (e) {
        // a file the browser cannot play; a refused start leaves the controls
        if (e && e.name === "NotSupportedError") playerFailed(id);
      });
    }
  }

  // The child's press („Klausyk“ on a task screen): a new
  // player, put on the screen and started by this same press. A second press
  // on an open player starts it again from the beginning.
  function onListen(entry, where, taskId) {
    if (!entry) return;
    var p = S.player;
    if (!p || p.id !== entry.id || p.where !== where || p.failed) {
      stopPlayer();
      p = S.player = makePlayer(entry, where, taskId);
      render();
    } else {
      try { p.video.currentTime = 0; } catch (e) { /* plays from where it is */ }
    }
    startPlayer(p, entry.id);
  }

  // One button per recording of the lesson the child is offered: „▶ Naujos
  // temos paaiškinimas“ for an intro, „▶ Klausyk pamoką“ for a narration, the
  // intro first (PlanCore.mediaByLesson, listenViews); one player under them.
  function listenPart(stage, task) {
    var entries = (C.mediaFor(S.media, task.lesson) || []).slice();
    var p = S.player && S.player.where === "task" && S.player.taskId === task.id ? S.player : null;
    // a newer answer must not take away what plays
    if (p && !entries.some(function (e) { return e.id === p.id; })) entries.push(p.entry);
    var views = C.listenViews(entries);
    if (!views.length) return;
    var row = el("div", "dlisten");
    views.forEach(function (lv, i) {
      var b = el("button", "dbtn listen" + (lv.heard ? " heard" : ""), lv.text);
      b.type = "button";
      b.addEventListener("click", function () { onListen(mediaEntry(lv.id) || entries[i], "task", task.id); });
      row.appendChild(b);
    });
    stage.appendChild(row);
    if (!p) return;
    if (p.failed) stage.appendChild(el("p", "msg calm", C.MEDIA_FAILED));
    else stage.appendChild(p.node); // the same element each time, so it keeps playing
  }

  // The parents' „▶ Klausyti“ (on or off alike): a player under that row,
  // started by this press; a second press on the same row starts it again;
  // another row's press (or any other player) closes the first; it keeps
  // playing through every other render of the view. This path never calls
  // plan_media_heard: the player is made with where = "parents", which has no
  // "ended" listener.
  function onParentListen(entry) {
    var p = S.player;
    if (!p || p.where !== "parents" || p.id !== entry.id || p.failed) {
      stopPlayer();
      p = S.player = makePlayer(entry, "parents");
      renderParents();
    } else {
      try { p.video.currentTime = 0; } catch (e) { /* plays from where it is */ }
    }
    startPlayer(p, entry.id);
  }

  // plan_media_day for the learner and day on screen, after the day is read.
  // A failed or refused call counts as no recordings: the button is not there.
  function loadMedia() {
    if (S.mediaLoading) return;
    var token = mock ? "mock" : getToken();
    if (!token) return;
    S.mediaLoading = true;
    var apply = function (res) {
      S.mediaLoading = false;
      var m = C.mediaList(res);
      Object.keys(S.heardAt).forEach(function (id) { m = C.mediaHeard(m, id, S.heardAt[id]); });
      S.mediaRows = m;
      S.media = C.mediaByLesson(m); // a recording that is off is not offered
      render();
    };
    call("plan_media_day", { p_token: token, p_learner: P.who, p_day: P.day })
      .then(apply, function () { apply(null); });
  }

  // A task just finished: „Puiku!“ with its points for a moment, the sounds,
  // then the day's plan.
  function celebrate(points, wasPassed) {
    S.band = { points: points, n: S.rewards++ };
    SOUNDS.done();
    if (!wasPassed && stars() && stars().passed) setTimeout(SOUNDS.day, 350);
    render();
    setTimeout(function () {
      S.band = null;
      go("plan", null);
    }, BAND_MS);
  }

  // „Padariau“ / „Įkėliau“: plan_tick on every open step of the task, one by
  // one; then „Puiku!“ for a moment and the day's plan. A failed save says so
  // and keeps the task open; the day is read again to show what was saved.
  function onDone(task) {
    if (S.saving || !S.data) return;
    var ids = C.stepsToTick(task.lesson);
    var points = C.donePoints(task.lesson, stars()); // an old task finished: with its bonus
    var wasPassed = !!(stars() && stars().passed);
    S.saving = true;
    S.failed = null;
    S.pending++;
    render();
    var AUTH = {};
    ids.reduce(function (p, id) {
      return p.then(function () {
        return call("plan_tick", { p_token: getToken(), p_step: id, p_on: true }).then(function (res) {
          if (res && res.error === "auth") throw AUTH;
          if (!res || res.error || !res.id) throw new Error("tick");
          if (S.data) S.data = C.tickSaved(S.data, res);
          S.seq++;
        });
      });
    }, Promise.resolve()).then(function () {
      S.saving = false;
      S.pending--;
      celebrate(points, wasPassed);
      load(); // the week's stars, the old tasks, the day's ten
    }).catch(function (e) {
      S.saving = false;
      S.pending--;
      if (e === AUTH) { toGate(true); return; }
      S.failed = task.id;
      render();
      load();
    });
  }

  // ---- the stars screen ----

  function starsScreen(box) {
    backToDay(box);
    var head = el("div", "dhead");
    head.appendChild(sticker(C.characterSticker(P.who, "stars"), "big"));
    head.appendChild(el("h1", "qtitle", "Mano žvaigždutės"));
    box.appendChild(head);
    var st = stars();
    var big = el("p", "dbig", "⭐ " + C.starCount(st) + " ");
    big.appendChild(el("span", null, st && typeof st.week === "number" ? "šią savaitę" : "šiandien"));
    box.appendChild(big);
    var week = el("ol", "week");
    week.setAttribute("aria-label", "Dienos žvaigždutės šią savaitę");
    C.weekRow(st, P.day).forEach(function (d) {
      var li = el("li", "wd" + (d.got ? " got" : "") + (d.today ? " today" : "") + (d.future ? " next" : ""));
      li.appendChild(hidden(el("i", null, "★")));
      li.appendChild(el("span", null, d.label));
      if (d.got) li.appendChild(el("span", "sr-only", ", gauta"));
      week.appendChild(li);
    });
    box.appendChild(week);
    box.appendChild(oldRowEl());
    var acts = el("div", "dacts");
    var b = el("button", "dbtn", "Atgal");
    b.type = "button";
    b.addEventListener("click", function () { go(S.back === "task" && S.cur ? "task" : "plan"); });
    acts.appendChild(b);
    box.appendChild(acts);
    box.appendChild(stickerCredit());
  }

  // The stickers' licence asks for a visible credit, to Flaticon and to each
  // author (stickers/CREDITS.md; the same line is in the trainer's app.js).
  function stickerCredit() {
    var credit = el("p", "credit");
    [
      // the text before the link, the link's text, its page
      ["Lipdukų autoriai: ", "Surfsup.Vector", "authors/surfsupvector"],
      [", ", "stickerfolio", "authors/stickerfolio"],
      [", ", "MEDZ", "authors/medz"],
      [", ", "Stickers", "authors/stickers"],
      [", ", "DinosoftLabs", "authors/dinosoftlabs"],
      [" ir ", "Valueinvestor", "authors/valueinvestor"],
      [", ", "www.flaticon.com", ""],
    ].forEach(function (part) {
      credit.appendChild(document.createTextNode(part[0]));
      var a = el("a", null, part[1]);
      a.href = "https://www.flaticon.com/" + part[2];
      a.target = "_blank";
      a.rel = "noopener";
      credit.appendChild(a);
    });
    return credit;
  }

  // ---- the child's view ----

  function renderDay() {
    var box = $("day");
    box.textContent = "";
    // leaving a task (or opening another task, or the parents' view) stops
    // the child's player
    if (S.player && S.player.where !== "parents" && !playerShown(S.player)) stopPlayer();
    document.body.classList.toggle("on-task", S.screen === "task" && !S.panelOpen);
    // the parents' view shows none of the child's screens; S.screen and S.cur
    // stay, so „Uždaryti“ brings the child's page back as it was
    if (!S.data || S.panelOpen) return;
    if (S.screen === "stars") { starsScreen(box); return; }
    var mine = lessons().filter(function (l) { return C.laneOf(l) !== "parent"; });
    if (!mine.length) {
      box.appendChild(el("p", "empty", "Šios dienos planas dar neparuoštas."));
      return;
    }
    var ts = tasks();
    if (S.screen === "task" && S.cur) {
      var t = findTask(S.cur);
      if (t) { taskScreen(box, t); return; }
      S.screen = "plan";
    }
    if (C.currentTask(ts, skippedNow()) < 0 && S.screen !== "path") endScreen(box, ts);
    else planScreen(box, ts);
  }

  // ---- notices ----

  function notice(text, buttonText, onClick) {
    var n = el("div", "notice");
    n.appendChild(el("span", null, text));
    if (buttonText) {
      var b = el("button", "btn", buttonText);
      b.type = "button";
      b.addEventListener("click", onClick);
      n.appendChild(b);
    }
    return n;
  }

  function renderNotices() {
    var box = $("notices");
    box.textContent = "";
    if (!S.data) return;
    if (S.offline) {
      box.appendChild(notice("Nėra ryšio. Rodomas anksčiau įkeltas planas.", "Bandyti dar kartą",
        function () { load(); }));
    }
    if (C.isStale(S.data.updated_at, Date.now())) {
      box.appendChild(notice("Planas paskutinį kartą atnaujintas " +
        C.refreshedLabel(new Date(S.data.updated_at)) + ". Gali būti, kad kas nors pasikeitė."));
    }
  }

  // ---- the parents' panel (#patvirtinti) ----

  function isSelected(row) {
    return S.sel[row.id] == null ? row.ticked : S.sel[row.id];
  }

  function line(main, small, label) {
    var span = el("span", "line-text");
    span.appendChild(document.createTextNode(main));
    if (small || label) {
      var sm = el("small");
      // the date's label in front of the rest: words and a colour
      if (label) sm.appendChild(el("span", "due-tag " + label.tone, label.text));
      if (small) sm.appendChild(document.createTextNode((label ? " · " : "") + small));
      span.appendChild(sm);
    }
    return span;
  }

  // A row's link to its lesson („Atidaryti Classroom“ for a post link,
  // „Atidaryti pamoką“ otherwise), or null. It always stands outside the
  // row's <label>, so opening it never changes a checkbox.
  function rowLinkEl(link) {
    if (!link) return null;
    var a = el("a", "plink", C.rowLinkText(link));
    a.href = link.url;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  }

  // „H“ / „L“ at the top of the panel: the other child's panel for the same
  // day. Only `who` in the address changes; the page loads again, so nothing
  // typed into the parent-code field survives.
  function switchTo(who) {
    if (who === P.who) return;
    clearParentCode();
    location.assign(location.pathname + C.switchUrl(location.search, location.hash || "#patvirtinti", who));
  }

  // The parents' player, like the child's, keeps playing through any render of
  // the view („Tekstas“, the switch, approvals, the re-read on return): its
  // same node is put back under its row. It stops when the view is closed, or
  // when its recording has no row in the view any more (see the end).
  function renderParents() {
    if (S.player && S.player.where === "parents" && (!S.panelOpen || !S.data)) stopPlayer();
    parentsPlayerPut = false;
    var panel = $("parents");
    panel.hidden = !S.panelOpen || !S.data;
    if (panel.hidden) { document.body.classList.remove("p-wide"); return; }
    var lessons = S.data.lessons;

    $("parents-title").textContent = C.parentsTitle(P.who, P.day, today);
    // today's plan not refreshed this morning: one calm line (the child's
    // screens say nothing; the 36-hour notice stays as it is)
    var fresh = $("parents-fresh");
    var notFresh = C.notRefreshedToday(S.data.updated_at, new Date(), P.day);
    fresh.hidden = !notFresh;
    fresh.textContent = notFresh ? C.NOT_REFRESHED_PARENTS : "";
    ["h", "l"].forEach(function (w) {
      $("switch-" + w).setAttribute("aria-pressed", w === P.who ? "true" : "false");
    });
    // the two tabs: the one shown is marked; the other's part is hidden
    var onOverview = S.tab === "overview";
    $("tab-overview").setAttribute("aria-current", onOverview ? "page" : "false");
    $("tab-approve").setAttribute("aria-current", onOverview ? "false" : "page");
    $("p-overview").hidden = !onOverview;
    $("p-approve").hidden = onOverview;
    document.body.classList.toggle("p-wide", onOverview);
    if (onOverview) renderOverview($("p-overview"));

    // Laukia patvirtinimo: what the child ticked, today's parent steps, then
    // the earlier ones folded. A row's choice is kept in S.sel, so folding the
    // group again keeps it, and onApprove sends it like any other.
    var rows = C.approvable(lessons);
    var groups = C.approvalGroups(lessons, today);
    var approved = C.approvedOn(lessons, today);
    $("approve-hint").textContent = rows.length
      ? "Pažymėkite, ką patikrinote, ir įveskite tėvų kodą."
      : "Šiuo metu nėra ko tvirtinti.";
    // a lesson with voice: its line on its first row in the panel, or a row of
    // its own under „Pamokos su balsu“ when it has none
    var rowOrder = groups.ticked.concat(groups.today, groups.earlier, approved)
      .map(function (r) { return r.id; });
    // every recording, on or off: a parent switches it off and on here
    var all = C.mediaAllByLesson(S.mediaRows);
    var places = C.mediaPlaces(lessons, rowOrder, all);
    function withMedia(li, stepId) {
      var key = places.rows[stepId];
      if (key && all[key]) all[key].forEach(function (e) { li.appendChild(mediaBlock(e)); });
    }
    function checkRows(ul, list) {
      ul.textContent = "";
      list.forEach(function (row) {
        var li = el("li", "crow");
        var label = el("label");
        var box = el("input");
        box.type = "checkbox";
        box.checked = isSelected(row);
        box.addEventListener("change", function () { S.sel[row.id] = box.checked; });
        label.appendChild(box);
        label.appendChild(line(row.label, C.rowSmall(row), row.due ? C.dueLabel(row.due, today) : null));
        li.appendChild(label);
        var acts = el("span", "row-acts");
        var a = rowLinkEl(row.link);
        if (a) acts.appendChild(a);
        if (row.ticked) {
          // „Grąžinti“: give a step the child marked back to the child
          var back = el("button", "btn small", "Grąžinti");
          back.type = "button";
          back.disabled = S.busy;
          back.setAttribute("aria-label", "Grąžinti vaikui: " + row.label);
          back.addEventListener("click", function () { onGiveBack(row.id); });
          acts.appendChild(back);
        }
        if (acts.firstChild) li.appendChild(acts);
        withMedia(li, row.id);
        ul.appendChild(li);
      });
    }
    checkRows($("approve-list"), groups.ticked.concat(groups.today));
    var earlier = $("approve-earlier");
    earlier.hidden = !groups.earlier.length;
    earlier.open = S.earlierOpen && groups.earlier.length > 0;
    $("approve-earlier-title").textContent = C.earlierTitle(groups.earlier.length);
    checkRows($("approve-earlier-list"), groups.earlier);
    $("approve-form").hidden = !rows.length && !approved.length;
    $("approve-go").hidden = !rows.length;
    $("approve-go").disabled = S.busy;

    // Įkelti į Classroom
    var up = C.uploadRows(C.uploadsOf(S.data), today, lessons);
    function uploadLine(u) {
      var li = el("li", "with-btn" + (u.late ? " late" : ""));
      li.appendChild(line(u.subject + " · " + u.title, u.where, { text: u.when, tone: u.tone }));
      var a = rowLinkEl(u.link);
      if (a) li.appendChild(a);
      return li;
    }
    var ul = $("uploads-list");
    ul.textContent = "";
    if (!up.main.length) ul.appendChild(el("li", "none", "Nieko įkelti nereikia."));
    up.main.forEach(function (u) { ul.appendChild(uploadLine(u)); });
    var old = $("uploads-old");
    old.hidden = !up.old.length;
    $("uploads-old-title").textContent = "Seni darbai (" + up.old.length + ")";
    var ol = $("uploads-old-list");
    ol.textContent = "";
    up.old.forEach(function (u) { ol.appendChild(uploadLine(u)); });

    // Taškai
    var st = stars();
    var parts = ["Šiandien " + st.today + " ⭐"];
    if (typeof st.week === "number") parts.push("šią savaitę " + st.week + " ⭐");
    if (typeof st.waiting_week === "number") parts.push("laukia patvirtinimo " + st.waiting_week + " ⭐");
    $("points-line").textContent = parts.join(" · ");

    // Patvirtinta šiandien
    var al = $("approved-list");
    al.textContent = "";
    if (!approved.length) al.appendChild(el("li", "none", "Šiandien dar nieko nepatvirtinta."));
    approved.forEach(function (row) {
      var li = el("li", "with-btn");
      li.appendChild(line(row.label, C.rowSmall(row)));
      var a = rowLinkEl(row.link);
      if (a) li.appendChild(a);
      var b = el("button", "btn small", "Atšaukti");
      b.type = "button";
      b.disabled = S.busy;
      b.addEventListener("click", function () { onReopen(row.id); });
      li.appendChild(b);
      withMedia(li, row.id);
      al.appendChild(li);
    });

    // Pamokos su balsu: only the lessons with voice that have no row above
    var ml = $("media-list");
    ml.textContent = "";
    $("media-sec").hidden = !places.alone.length;
    places.alone.forEach(function (l) {
      var li = el("li", "with-btn");
      li.appendChild(line(C.subjectLabel(l.subject) + " · " + (l.title || ""), C.lessonHeading(l).number));
      var a = rowLinkEl(C.rowLink(l));
      if (a) li.appendChild(a);
      C.mediaFor(all, l).forEach(function (e) { li.appendChild(mediaBlock(e)); });
      ml.appendChild(li);
    });

    // the playing recording is no longer in the view's rows: stop it
    if (S.player && S.player.where === "parents" && !parentsPlayerPut) stopPlayer();
  }

  var parentsPlayerPut = false; // the parents' player was put under its row in this render

  // A lesson with voice in the parents' view: „Pamoka su balsu: išklausyta …“
  // or „… dar neišklausyta“ (or „… išjungta“), „Tekstas“, which shows what the
  // child hears and, under it, why the recording was made, and beside it the
  // switch „Išjungti“ / „Įjungti“. No code is needed for any of it.
  function mediaBlock(entry) {
    var v = C.mediaParentView(entry, !!S.mediaOpen[entry.id]);
    var sw = C.mediaSwitch(entry);
    var box = el("div", "pmedia");
    var row = el("div", "pmedia-row");
    row.appendChild(el("span", "pmedia-line" + (entry.heard_at && !entry.off ? " heard" : ""), v.line));
    // „▶ Klausyti“: plays it here, on or off; never counts as heard
    var pl = C.parentListen(entry, S.player && S.player.where === "parents" && S.player.id === entry.id);
    var play = el("button", "btn small", pl.text);
    play.type = "button";
    play.addEventListener("click", function () { onParentListen(entry); });
    row.appendChild(play);
    var t = el("button", "btn small", v.toggle);
    t.type = "button";
    t.setAttribute("aria-expanded", v.open ? "true" : "false");
    t.addEventListener("click", function () {
      S.mediaOpen[entry.id] = !S.mediaOpen[entry.id];
      renderParents();
    });
    row.appendChild(t);
    var b = el("button", "btn small quiet", sw.text);
    b.type = "button";
    b.disabled = S.busy;
    b.addEventListener("click", function () { onMediaSet(entry.id, sw.to); });
    row.appendChild(b);
    box.appendChild(row);
    if (pl.playing) {
      // the same element each time, so it keeps playing
      box.appendChild(S.player.failed ? el("p", "msg calm", C.MEDIA_FAILED) : S.player.node);
      parentsPlayerPut = true;
    }
    if (v.open) {
      box.appendChild(el("p", "pmedia-text", v.narration || "—"));
      if (v.reason) box.appendChild(el("p", "pmedia-reason", v.reason));
    }
    // an explanation of a new topic: ours, not the teacher's (under the reason)
    if (v.own) box.appendChild(el("p", "pmedia-own", v.own));
    var mm = S.mediaMsg && S.mediaMsg.id === entry.id ? S.mediaMsg : null;
    if (mm) {
      var n = el("p", "msg" + (mm.kind ? " " + mm.kind : ""), mm.text);
      n.setAttribute("role", "status");
      box.appendChild(n);
    }
    return box;
  }

  // „Išjungti“ / „Įjungti“: plan_media_set with the device token only — a
  // recording moves no stars, so the switch needs no parent code (decision
  // #15, third amendment). One press, no question; every button of the panel
  // is off while it runs. On success the line changes at once and the child is
  // no longer (or again) offered it; on failure nothing changes.
  function onMediaSet(id, off) {
    if (S.busy) return;
    msg("approve-msg", "");
    msg("reopen-msg", "");
    msg("return-msg", "");
    S.mediaMsg = null;
    S.busy = true;
    renderParents();
    call("plan_media_set", { p_token: mock ? "mock" : getToken(), p_media: id, p_off: off }).then(function (res) {
      S.busy = false;
      var o = C.mediaSetOutcome(res);
      if (o.state === "auth") { toGate(true); return; }
      if (o.state === "ok") {
        S.mediaRows = C.mediaSetOff(S.mediaRows, id, o.off);
        S.media = C.mediaByLesson(S.mediaRows);
        S.mediaMsg = { id: id, text: o.text, kind: "ok" };
      } else {
        S.mediaMsg = { id: id, text: o.text, kind: "calm" };
      }
      render();
    }).catch(function () {
      S.busy = false;
      S.mediaMsg = { id: id, text: C.mediaSetOutcome(null).text, kind: "calm" };
      renderParents();
    });
  }

  function msg(id, text, kind) {
    var m = $(id);
    m.textContent = text || "";
    m.className = "msg" + (kind ? " " + kind : "");
  }

  // The parent code: read once and the field emptied, whatever happens next.
  function clearParentCode() { $("parent-code").value = ""; }

  function takeCode() {
    var field = $("parent-code");
    var code = field.value;
    field.value = "";
    return code;
  }

  function codeAnswer(res, okText, failText, target) {
    if (res && res.error === "auth") { toGate(true); return false; }
    if (res && res.error === "code") msg(target, "Kodas netiko. Pabandykite dar kartą.", "calm");
    else if (res && res.error === "locked") msg(target, "Per daug bandymų. Pabandykite dar kartą po 15 minučių.", "calm");
    else if (res && res.ok) { msg(target, okText(res), "ok"); return true; }
    else msg(target, failText, "calm");
    return false;
  }

  function onApprove(e) {
    e.preventDefault();
    if (S.busy) return;
    S.mediaMsg = null;
    var code = takeCode(); // the field never keeps the code past this press
    msg("reopen-msg", "");
    msg("return-msg", "");
    var ids = C.approvable(S.data ? S.data.lessons : []).filter(isSelected)
      .map(function (r) { return r.id; });
    if (!ids.length) { msg("approve-msg", "Pažymėkite bent vieną žingsnį.", "calm"); return; }
    if (!code.trim()) { msg("approve-msg", "Įveskite tėvų kodą.", "calm"); return; }

    S.busy = true;
    msg("approve-msg", "Tvirtinama…");
    renderParents();
    call("plan_approve", { p_token: getToken(), p_parent: code, p_steps: ids }).then(function (res) {
      S.busy = false;
      if (codeAnswer(res, function (r) { return "Patvirtinta žingsnių: " + r.approved + "."; },
        "Nepavyko patvirtinti. Pabandykite dar kartą.", "approve-msg")) {
        S.sel = {};
        load();
      }
      renderParents();
    }).catch(function () {
      S.busy = false;
      msg("approve-msg", "Nepavyko patvirtinti. Patikrinkite internetą ir pabandykite dar kartą.", "calm");
      renderParents();
    });
    code = null;
  }

  function onReopen(id) {
    if (S.busy) return;
    S.mediaMsg = null;
    var code = takeCode(); // the field never keeps the code past this press
    msg("approve-msg", "");
    msg("return-msg", "");
    if (!code.trim()) { msg("reopen-msg", "Įveskite tėvų kodą laukelyje viršuje.", "calm"); $("parent-code").focus(); return; }

    S.busy = true;
    msg("reopen-msg", "Atšaukiama…");
    renderParents();
    call("plan_reopen", { p_token: getToken(), p_parent: code, p_step: id }).then(function (res) {
      S.busy = false;
      if (codeAnswer(res, function (r) { return r.reopened ? "Atšaukta." : "Šis žingsnis jau nebuvo patvirtintas."; },
        "Nepavyko atšaukti. Pabandykite dar kartą.", "reopen-msg")) {
        load();
      }
      renderParents();
    }).catch(function () {
      S.busy = false;
      msg("reopen-msg", "Nepavyko atšaukti. Patikrinkite internetą ir pabandykite dar kartą.", "calm");
      renderParents();
    });
    code = null;
  }

  // „Grąžinti“: plan_return with the device token only — giving back moves no
  // stars, so it needs no parent code (decision #14, tenth amendment). The
  // code field is not read and not emptied: what a parent typed there for
  // approving stays. The step is open again and the child sees it first with
  // the parents' line; the message stands under the list it belongs to.
  function onGiveBack(id) {
    if (S.busy) return;
    S.mediaMsg = null;
    msg("approve-msg", "");
    msg("reopen-msg", "");

    S.busy = true;
    msg("return-msg", "Grąžinama…");
    renderParents();
    call("plan_return", { p_token: getToken(), p_step: id }).then(function (res) {
      S.busy = false;
      if (codeAnswer(res, function (r) { return r.returned ? "Grąžinta vaikui." : "Šis žingsnis jau nebuvo pažymėtas."; },
        "Nepavyko grąžinti. Pabandykite dar kartą.", "return-msg")) {
        delete S.sel[id];
        load();
      }
      renderParents();
    }).catch(function () {
      // also a database without plan_return(p_token, p_step) yet: the same calm line
      S.busy = false;
      msg("return-msg", "Nepavyko grąžinti. Patikrinkite internetą ir pabandykite dar kartą.", "calm");
      renderParents();
    });
  }

  // ---- the parents' overview (#apzvalga; decision #18) ----
  //
  // Read when its tab opens and when the page comes back to the front (with
  // the day). Kept apart from the day: a failed read shows the last one with
  // the usual notice, or a retry; a database without plan_overview yet
  // answers 404 and the tab says „Apžvalga dar neparuošta.“ Every number and
  // word comes from PlanCore; text goes in as text, a bar's width through
  // element.style (the page's CSP allows no inline style).

  function loadOverview() {
    loadTests();
    loadPractice(P.day);
    if (S.ovLoading) return;
    var token = mock ? "mock" : getToken();
    if (!token) return;
    S.ovLoading = true;
    var who = P.who;
    var done = function (res, err) {
      S.ovLoading = false;
      if (who !== P.who) return;
      var out = C.overviewOutcome(res, err);
      if (out === "auth") { toGate(true); return; }
      if (out === "ok") S.ov = res;
      S.ovState = out;
      if (S.panelOpen && S.tab === "overview") renderParents();
    };
    call("plan_overview", {
      p_token: token, p_learner: P.who, p_day: P.day,
      p_offset: -new Date().getTimezoneOffset(), // the device's minutes east of UTC
    }).then(function (res) { done(res, null); }, function (e) { done(null, e || new Error("failed")); });
  }

  // The practice tests (brief TEST-2-parents-result): read with the overview.
  // A database without plan_tests (404) shows no card and no error.
  function loadTests() {
    if (S.testsLoading) return;
    var token = mock ? "mock" : getToken();
    if (!token) return;
    S.testsLoading = true;
    var who = P.who;
    var done = function (res, err) {
      S.testsLoading = false;
      if (who !== P.who) return;
      var out = C.testsOutcome(res, err);
      if (out === "auth") { toGate(true); return; }
      if (out === "ok") S.tests = res;
      S.testsState = out;
      if (S.panelOpen && S.tab === "overview") renderParents();
    };
    call("plan_tests", { p_token: token, p_learner: P.who })
      .then(function (res) { done(res, null); }, function (e) { done(null, e || new Error("failed")); });
  }

  // The practice sets (brief PROGRESS-4-practice-days): the seven days up to
  // `day`, read with the overview; `after` runs once the rows are drawn. A
  // database without plan_practice (404) shows no card and no error.
  function loadPractice(day, after) {
    if (S.pracLoading) return;
    var token = mock ? "mock" : getToken();
    if (!token) return;
    S.pracLoading = true;
    S.pracAsked = day;
    var who = P.who, first = P.day;
    var done = function (res, err) {
      S.pracLoading = false;
      if (who !== P.who || first !== P.day) return;
      var out = C.practiceOutcome(res, err);
      if (out === "auth") { toGate(true); return; }
      if (out === "ok") S.prac = C.practiceAdd(S.prac, res, day, first);
      S.pracState = out;
      if (S.panelOpen && S.tab === "overview") {
        renderParents();
        if (after) after();
      }
    };
    call("plan_practice", { p_token: token, p_learner: P.who, p_day: day })
      .then(function (res) { done(res, null); }, function (e) { done(null, e || new Error("failed")); });
  }

  function bar(pct, label) {
    var b = el("div", "ov-bar");
    b.setAttribute("role", "img");
    b.setAttribute("aria-label", label);
    var i = el("i");
    i.style.width = pct + "%";
    b.appendChild(i);
    return b;
  }

  function chip(state) {
    var c = el("span", "ov-chip " + state.key);
    c.appendChild(hidden(el("span", null, state.sign)));
    c.appendChild(document.createTextNode(" " + state.text.slice(state.sign.length + 1)));
    return c;
  }

  function renderOverview(box) {
    box.textContent = "";
    var v = C.overviewView(S.ovState, S.ov);
    if (v.notice) {
      box.appendChild(notice(C.OV_OLD, "Bandyti dar kartą", function () { S.ovState = null; renderParents(); loadOverview(); }));
    }
    if (!v.show) {
      var p = el("p", "ov-line", v.line);
      box.appendChild(p);
      if (v.retry) {
        var r = el("button", "btn small", "Bandyti dar kartą");
        r.type = "button";
        r.addEventListener("click", function () { S.ovState = null; renderParents(); loadOverview(); });
        box.appendChild(r);
      }
      return;
    }
    var ov = v.show;

    // 1. the week
    var wk = C.weekCard(ov, P.who, P.day, today);
    var card = el("div", "ov-card");
    card.appendChild(el("h3", "ov-big", wk.title));
    card.appendChild(bar(wk.pct, wk.done + " iš " + wk.goal + " min"));
    card.appendChild(el("p", "ov-small", wk.line));
    box.appendChild(card);

    // 2. the subjects
    var tc = el("div", "ov-card ov-tcard");
    var table = el("table", "ov-table");
    var thead = el("thead");
    var hr = el("tr");
    ["Dalykas", "Laikas šią savaitę", "Liko darbų", "Temos"].forEach(function (h) {
      var th = el("th", null, h);
      th.scope = "col";
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = el("tbody");
    C.subjectRows(ov, P.who, P.day).forEach(function (row) {
      var tr = el("tr", "ov-row");
      var has = row.topics.length > 0;
      var open = has && !!S.ovOpen[row.code];
      var td1 = el("td", "ov-subj");
      var tid = "ov-topics-" + row.code;
      if (has) {
        var b = el("button", "ov-toggle");
        b.type = "button";
        b.setAttribute("aria-expanded", open ? "true" : "false");
        b.setAttribute("aria-controls", tid);
        b.appendChild(document.createTextNode(row.label + " "));
        b.appendChild(hidden(el("span", "ov-caret", open ? "▴" : "▾")));
        b.addEventListener("click", function (e) {
          e.stopPropagation();
          S.ovOpen[row.code] = !S.ovOpen[row.code];
          renderParents();
          var again = document.querySelector("#p-overview tr.ov-row[data-code='" + row.code + "'] .ov-toggle");
          if (again) again.focus();
        });
        td1.appendChild(b);
        // the whole row opens it too (the button is what keyboards use)
        tr.classList.add("ov-has");
        tr.addEventListener("click", function () { b.click(); });
      } else {
        td1.appendChild(el("span", "ov-name", row.label));
      }
      tr.setAttribute("data-code", row.code);
      tr.appendChild(td1);

      var td2 = el("td", "ov-time");
      td2.appendChild(bar(row.pct, row.label + ": " + row.done + " iš " + row.goal + " min"));
      td2.appendChild(el("span", "ov-num", row.timeText));
      tr.appendChild(td2);

      var td3 = el("td", "ov-left");
      td3.appendChild(el("span", "ov-num", row.leftText));
      tr.appendChild(td3);

      var td4 = el("td", "ov-chips");
      if (!row.chips.length) td4.appendChild(el("span", "ov-none", "dar nematuojame"));
      row.chips.forEach(function (c) {
        var s = el("span", "ov-chip " + c.key);
        s.appendChild(hidden(el("span", null, c.label)));
        s.appendChild(el("span", "sr-only", c.aria));
        td4.appendChild(s);
      });
      tr.appendChild(td4);
      tbody.appendChild(tr);

      if (has) {
        var tr2 = el("tr", "ov-topics");
        tr2.id = tid;
        tr2.hidden = !open;
        var td = el("td");
        td.colSpan = 4;
        var ul = el("ul", "ov-tlist");
        row.topics.forEach(function (t) {
          var li = el("li");
          li.appendChild(el("span", "ov-tname", t.label));
          li.appendChild(chip(t.state));
          ul.appendChild(li);
        });
        td.appendChild(ul);
        tr2.appendChild(td);
        tbody.appendChild(tr2);
      }
    });
    table.appendChild(tbody);
    tc.appendChild(table);
    box.appendChild(tc);

    // 2a. the practice sets day by day, then the practice tests (each only
    // once there is a finished one)
    renderPractice(box);
    renderTests(box, ov);

    // 2b. what is left of this week (none: the older function, no card)
    var wl = C.weekLeft(ov, today);
    if (wl) {
      var lc = el("div", "ov-card ov-wl");
      lc.appendChild(el("h3", null, wl.title));
      if (wl.line) lc.appendChild(el("p", "ov-small", wl.line));
      var rows = wl.lessons.map(function (x) { return { text: x.text, mins: x.minutesText, cls: null }; })
        .concat(wl.handIns.map(function (x) { return { text: x.text, mins: x.minutesText, cls: x.late ? "late" : null }; }));
      if (rows.length) {
        var ul2 = el("ul", "ov-wlist");
        rows.forEach(function (r) {
          var li = el("li", r.cls);
          li.appendChild(el("span", "ov-wtext", r.text));
          li.appendChild(el("span", "ov-wmins", r.mins));
          ul2.appendChild(li);
        });
        lc.appendChild(ul2);
      }
      if (wl.later.length) {
        lc.appendChild(el("h4", "ov-wlater", wl.laterTitle));
        var ul3 = el("ul", "ov-wlist quiet");
        wl.later.forEach(function (x) {
          var li = el("li");
          li.appendChild(el("span", "ov-wtext", x.text));
          ul3.appendChild(li);
        });
        lc.appendChild(ul3);
      }
      box.appendChild(lc);
    }

    // 3. the coming days
    var dc = el("div", "ov-card");
    dc.appendChild(el("h3", null, "Artimiausios dienos"));
    var days = C.outlookDays(ov.outlook, P.day, 5);
    if (!days || !days.length) {
      dc.appendChild(el("p", "ov-small", C.OV_NO_OUTLOOK));
    } else {
      var grid = el("ul", "ov-days");
      days.forEach(function (d) {
        var li = el("li", "ov-day");
        li.appendChild(el("b", null, d.label));
        d.lines.forEach(function (ln) { li.appendChild(el("span", null, ln)); });
        li.appendChild(el("span", "ov-mins", d.minutesText));
        if (d.missingLine) li.appendChild(el("span", "ov-miss", d.missingLine));
        grid.appendChild(li);
      });
      dc.appendChild(grid);
    }
    box.appendChild(dc);

    // 4. H only: the quiet line to the tests
    var tv = P.who === "h" ? C.testsView(today) : null;
    if (tv) {
      var tcard = el("div", "ov-card ov-calm");
      tcard.appendChild(el("h3", null, "Iki testų"));
      var ln = el("div", "ov-path");
      ln.setAttribute("role", "img");
      ln.setAttribute("aria-label", "Nuo šiandien iki kovo 1 dienos; pakeliui bandomieji testai: " +
        tv.dots.map(function (d) { return d.label + (d.past ? " (praėjo)" : ""); }).join("; "));
      var now = el("i", "now");
      now.style.left = "0%";
      ln.appendChild(now);
      tv.dots.forEach(function (d) {
        var dot = el("i", d.past ? "past" : null);
        dot.style.left = d.left + "%";
        ln.appendChild(dot);
      });
      var end = el("i", "end");
      end.style.left = "100%";
      ln.appendChild(end);
      tcard.appendChild(ln);
      var ends = el("div", "ov-ends");
      ends.appendChild(el("span", null, "Šiandien"));
      var right = el("span", "ov-right");
      tv.ends.forEach(function (e, i) {
        if (i) right.appendChild(el("br"));
        right.appendChild(el("b", null, e.date));
        right.appendChild(document.createTextNode(" " + e.what));
      });
      ends.appendChild(right);
      tcard.appendChild(ends);
      tcard.appendChild(el("p", "ov-next", tv.next));
      box.appendChild(tcard);
    }

    // 5. the note
    box.appendChild(el("p", "ov-note", C.OV_NOTE));
  }

  // Re-draw the overview and put the focus back on the button pressed.
  function toggleAndFocus(map, key, id) {
    map[key] = !map[key];
    renderParents();
    var again = document.getElementById(id);
    if (again) again.focus();
  }

  function markNode(task) {
    var m = el("span", "ts-mark ts-" + task.mark);
    if (task.sign) {
      m.appendChild(hidden(el("span", null, task.sign)));
      if (task.showWord) m.appendChild(document.createTextNode(" " + task.markText));
      else m.appendChild(el("span", "sr-only", task.markText));
    } else {
      m.textContent = task.markText;
    }
    return m;
  }

  function renderTask(li, task, key) {
    var b = el("button", "ts-task");
    b.type = "button";
    b.id = "b-" + key;
    var open = !!S.taskOpen[key];
    b.setAttribute("aria-expanded", open ? "true" : "false");
    b.setAttribute("aria-controls", key);
    b.appendChild(el("span", "ts-no", task.no + "."));
    b.appendChild(el("span", "ts-prompt", task.short || "—"));
    var meta = el("span", "ts-meta");
    meta.appendChild(markNode(task));
    if (task.pointsText) meta.appendChild(el("span", "ts-pts", task.pointsText));
    if (task.seconds) meta.appendChild(el("span", "ts-sec", task.seconds));
    b.appendChild(meta);
    b.addEventListener("click", function () { toggleAndFocus(S.taskOpen, key, b.id); });
    li.appendChild(b);
    var d = el("div", "ts-detail");
    d.id = key;
    d.hidden = !open;
    if (open) {
      if (task.svg && window.NMPPSvg) {
        var svg = null;
        try { svg = window.NMPPSvg.build(task.svg, task.svgAlt); } catch (e) { svg = null; }
        if (svg) { var w = el("div", "ts-svg"); w.appendChild(svg); d.appendChild(w); }
      }
      d.appendChild(el("p", "ts-full", task.prompt));
      if (task.text) d.appendChild(el("p", "ts-full", task.text));
      // a practice task brings its own lines (none for a type without words)
      var lines = task.lines || [
        { label: "Atsakė", text: task.given, wrong: task.mark !== "right" },
        { label: "Teisingai", text: task.right, wrong: false },
      ];
      if (lines.length) {
        var dl = el("dl", "ts-ans");
        lines.forEach(function (l) {
          dl.appendChild(el("dt", null, l.label));
          dl.appendChild(el("dd", l.wrong ? "ts-no-ok" : null, l.text));
        });
        d.appendChild(dl);
      }
      if (task.steps.length) {
        d.appendChild(el("p", "ts-steps-h", "Sprendimas"));
        var ol = el("ol", "ts-steps");
        task.steps.forEach(function (s) { ol.appendChild(el("li", null, s)); });
        d.appendChild(ol);
      }
    }
    li.appendChild(d);
  }

  // A list of tasks; `open`: each one unfolded until it is pressed.
  function taskList(tasks, key, open) {
    var ul = el("ul", "ts-tasks");
    tasks.forEach(function (task) {
      var k = key + task.no;
      if (open && S.taskOpen[k] === undefined) S.taskOpen[k] = true;
      var li = el("li");
      renderTask(li, task, k);
      ul.appendChild(li);
    });
    return ul;
  }

  function renderPracticeSet(ul, s) {
    var key = "pr-" + s.id;
    var open = !!S.pracOpen[key];
    var li = el("li", "ts-test");
    var b = el("button", "ts-row");
    b.type = "button";
    b.id = "b-" + key;
    b.setAttribute("aria-expanded", open ? "true" : "false");
    b.setAttribute("aria-controls", key);
    b.appendChild(el("span", "ts-date", s.date));
    b.appendChild(el("span", "ts-subj", s.subject));
    b.appendChild(el("span", "ts-score", s.score));
    var br = bar(s.pct, s.score);
    br.classList.add("ts-bar");
    b.appendChild(br);
    b.appendChild(el("span", "ts-min", s.minutesText));
    b.appendChild(hidden(el("span", "ov-caret", open ? "▴" : "▾")));
    b.addEventListener("click", function () { toggleAndFocus(S.pracOpen, key, b.id); });
    li.appendChild(b);
    var body = el("div", "ts-body");
    body.id = key;
    body.hidden = !open;
    if (open) {
      if (s.slips.length) {
        body.appendChild(el("h4", "ts-h", "Suklydo"));
        body.appendChild(el("p", "pr-line", s.slipLine));
        body.appendChild(taskList(s.slips, key + "-s", true));
      } else if (s.clean) {
        body.appendChild(el("p", "pr-line", s.clean));
      }
      var allKey = key + "-all";
      var allOpen = !!S.pracOpen[allKey];
      var a = el("button", "ts-task pr-all");
      a.type = "button";
      a.id = "b-" + allKey;
      a.setAttribute("aria-expanded", allOpen ? "true" : "false");
      a.setAttribute("aria-controls", allKey);
      a.appendChild(el("span", null, s.allText));
      a.appendChild(hidden(el("span", "ov-caret", allOpen ? "▴" : "▾")));
      a.addEventListener("click", function () { toggleAndFocus(S.pracOpen, allKey, a.id); });
      body.appendChild(a);
      var all = el("div");
      all.id = allKey;
      all.hidden = !allOpen;
      if (allOpen) all.appendChild(taskList(s.tasks, key + "-a", false));
      body.appendChild(all);
    }
    li.appendChild(body);
    ul.appendChild(li);
  }

  function renderPractice(box) {
    var list = C.practiceList(S.prac);
    var next = C.practiceNext(S.prac);
    var card = C.practiceCard(S.pracState, list, next != null);
    if (!card) return;
    var c = el("div", "ov-card ts-card pr-card");
    c.appendChild(el("h3", null, "Treniruotės"));
    if (card.line) c.appendChild(el("p", "ov-small ts-line", card.line));
    if (card.retry) {
      var r = el("button", "btn small", "Bandyti dar kartą");
      r.type = "button";
      r.addEventListener("click", function () { loadPractice(S.pracAsked || P.day); });
      c.appendChild(r);
    }
    var ul = el("ul", "ts-list");
    card.show.forEach(function (s) { renderPracticeSet(ul, s); });
    c.appendChild(ul);
    if (card.older) {
      var m = el("button", "pr-older", "Rodyti senesnes");
      m.type = "button";
      m.id = "pr-older";
      m.addEventListener("click", function () {
        loadPractice(next, function () {
          // the keyboard stays where it was: the link, or the last row once it is gone
          var rows = document.querySelectorAll(".pr-card .ts-row");
          var at = document.getElementById("pr-older") || rows[rows.length - 1];
          if (at) at.focus();
        });
      });
      c.appendChild(m);
    }
    box.appendChild(c);
  }

  function renderTests(box, ov) {
    var list = S.tests ? C.testsList(S.tests, ov.topics) : null;
    var card = C.testsCard(S.testsState, list);
    if (!card) return;
    var c = el("div", "ov-card ts-card");
    c.appendChild(el("h3", null, "Bandomieji testai"));
    if (card.line) {
      c.appendChild(el("p", "ov-small ts-line", card.line));
      if (card.retry) {
        var r = el("button", "btn small", "Bandyti dar kartą");
        r.type = "button";
        r.addEventListener("click", function () { S.testsState = null; renderParents(); loadTests(); });
        c.appendChild(r);
      }
    }
    var ul = el("ul", "ts-list");
    card.show.forEach(function (t, i) {
      var key = "ts-" + i;
      var open = !!S.testOpen[key];
      var li = el("li", "ts-test");
      var b = el("button", "ts-row");
      b.type = "button";
      b.id = "b-" + key;
      b.setAttribute("aria-expanded", open ? "true" : "false");
      b.setAttribute("aria-controls", key);
      b.appendChild(el("span", "ts-date", t.date));
      b.appendChild(el("span", "ts-subj", t.subject));
      b.appendChild(el("span", "ts-score", t.score));
      var br = bar(t.pct, t.score);
      br.classList.add("ts-bar");
      b.appendChild(br);
      b.appendChild(el("span", "ts-min", t.minutesText));
      b.appendChild(hidden(el("span", "ov-caret", open ? "▴" : "▾")));
      b.addEventListener("click", function () { toggleAndFocus(S.testOpen, key, b.id); });
      li.appendChild(b);
      var body = el("div", "ts-body");
      body.id = key;
      body.hidden = !open;
      if (open) {
        if (t.topics.length) {
          body.appendChild(el("h4", "ts-h", "Temos"));
          var tl = el("ul", "ts-topics");
          t.topics.forEach(function (tp) {
            var tli = el("li");
            tli.appendChild(el("span", "ts-tname", tp.label));
            tli.appendChild(el("span", "ts-tpts", tp.text));
            tl.appendChild(tli);
          });
          body.appendChild(tl);
        }
        body.appendChild(el("h4", "ts-h", "Užduotys"));
        var ol = el("ul", "ts-tasks");
        t.tasks.forEach(function (task, j) {
          var tli = el("li");
          renderTask(tli, task, key + "-" + j);
          ol.appendChild(tli);
        });
        body.appendChild(ol);
      }
      li.appendChild(body);
      ul.appendChild(li);
    });
    c.appendChild(ul);
    box.appendChild(c);
  }

  function closePanel() {
    S.panelOpen = false;
    clearParentCode();
    msg("approve-msg", "");
    msg("reopen-msg", "");
    msg("return-msg", "");
    S.mediaMsg = null;
    if (C.tabOf(location.hash) && window.history && history.replaceState) {
      history.replaceState(null, "", location.pathname + location.search);
    }
    // the child's page comes back as it was (S.screen and S.cur were kept)
    render();
    window.scrollTo(0, 0);
  }

  // ---- views ----

  function showState(text, withRetry) {
    $("state").hidden = !text;
    $("state-text").textContent = text || "";
    $("state-retry").hidden = !withRetry;
  }

  function render() {
    $("gate").hidden = true;
    if (!S.data) {
      showState(S.offline ? "Nėra ryšio — plano parodyti nepavyko." : "Kraunama…", S.offline);
    } else {
      showState("");
    }
    renderTop();
    renderNotices();
    renderDay();
    renderParents();
  }

  function gateMsg(text, kind) { msg("gate-msg", text, kind); }

  // Back to the family-code form. `again` = the server refused the token.
  function toGate(again) {
    if (again) dropToken();
    clearParentCode(); // nothing typed and unsent survives the way back
    S.data = null;
    S.sel = {};
    stopPlayer();
    S.mediaRows = [];
    S.media = {};
    S.mediaMsg = null;
    // a parent's #patvirtinti opens the panel again once the device is in
    S.panelOpen = C.tabOf(location.hash) != null;
    S.ov = null;
    S.ovState = null;
    S.tests = null;
    S.testsState = null;
    S.prac = null;
    S.pracState = null;
    showState("");
    $("top").hidden = false;
    $("dots").hidden = true;
    $("star-btn").hidden = true;
    $("notices").textContent = "";
    $("day").textContent = "";
    $("parents").hidden = true;
    $("gate").hidden = false;
    $("gate-hint").textContent = again
      ? "Šį įrenginį reikia prijungti iš naujo. Įvesk šeimos kodą."
      : "Įvesk šeimos kodą, kad atsidarytų planas. Šiame įrenginyje jo reikės tik vieną kartą.";
    gateMsg("");
  }

  function onLogin(e) {
    e.preventDefault();
    var field = $("family-code");
    var code = field.value;
    field.value = ""; // the field never keeps the code past this press
    if (!code.trim()) { gateMsg("Įrašyk kodą.", "calm"); return; }
    var go = $("gate-go");
    go.disabled = true;
    gateMsg("Tikrinama…");
    var label = P.who + " " + (window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? "touch" : "desktop");
    call("plan_login", { p_family: code, p_label: label }).then(function (res) {
      go.disabled = false;
      var out = C.loginOutcome(res);
      if (out === "token") {
        setToken(res);
        gateMsg("");
        // the trainer sent this device here to sign in: back to it (only when
        // the token was kept, or the trainer would send it here again)
        var back = mock ? null : C.trainerBack(location.search);
        if (back && storedToken() === res) { location.replace(back); return; }
        render();
        load();
      } else if (out === "locked") {
        gateMsg("Per daug bandymų. Palauk 15 minučių ir pabandyk dar kartą.", "calm");
      } else {
        gateMsg("Kodas netiko. Pabandyk dar kartą.", "calm");
      }
    }).catch(function () {
      go.disabled = false;
      gateMsg("Nepavyko prisijungti. Patikrink internetą ir pabandyk dar kartą.", "calm");
    });
    code = null;
  }

  // ---- setting the codes (#setup) ----

  var SETUP_FIELDS = ["setup-code", "setup-family", "setup-family2", "setup-parent", "setup-parent2"];
  var SETUP_TEXT = {
    empty: "Užpildykite visus penkis laukus.",
    family: "Šeimos kodas abu kartus įvestas skirtingai. Įveskite kodus iš naujo.",
    parent: "Tėvų kodas abu kartus įvestas skirtingai. Įveskite kodus iš naujo.",
    weak: "Naujas kodas per trumpas arba abu kodai vienodi. Kiekvienam reikia bent 6 ženklų, ir jie turi skirtis.",
    bad: "Nustatymo kodas netiko. Patikrinkite jį ir pabandykite dar kartą.",
    locked: "Per daug bandymų. Pabandykite dar kartą po 15 minučių.",
    closed: "Nustatymas dabar uždarytas: vienkartinis kodas jau panaudotas arba dar neparuoštas. Reikia naujo nustatymo kodo.",
    error: "Nepavyko nustatyti kodų. Pabandykite dar kartą.",
    offline: "Nepavyko nustatyti kodų. Patikrinkite internetą ir pabandykite dar kartą.",
    ok: "Kodai nustatyti. Visi įrenginiai atjungti: kiekviename iš naujo įveskite šeimos kodą.",
  };
  var settingUp = false;

  function setupMsg(key, kind) {
    msg("setup-msg", key ? SETUP_TEXT[key] || key : "", kind);
  }

  function showSetup() {
    ["top", "parents", "state", "gate"].forEach(function (id) {
      $(id).hidden = true;
    });
    $("setup").hidden = false;
    $("setup-done").href = C.pageUrl({ who: P.who, day: P.day, mock: P.mock, sound: P.sound }, today);
    document.title = "Kodų nustatymas · Dienos planas";
  }

  function onSetup(e) {
    e.preventDefault();
    if (settingUp) return;
    // the fields never keep a code past this press
    var v = SETUP_FIELDS.map(function (id) {
      var f = $(id);
      var x = f.value;
      f.value = "";
      return x;
    });
    v[0] = C.cleanSetupCode(v[0]);
    var check = C.setupCheck({ setup: v[0], family: v[1], family2: v[2], parent: v[3], parent2: v[4] });
    if (check !== "ok") {
      setupMsg(check, "calm");
      $(SETUP_FIELDS[0]).focus();
      return;
    }

    settingUp = true;
    $("setup-go").disabled = true;
    setupMsg("Nustatoma…");
    call("plan_setup", { p_setup: v[0], p_family: v[1], p_parent: v[3] }).then(function (res) {
      settingUp = false;
      $("setup-go").disabled = false;
      var out = C.setupOutcome(res);
      if (out === "ok") {
        if (!mock) dropToken(); // this device was signed out with the others
        $("setup-fields").hidden = true;
        $("setup-done").hidden = false;
        setupMsg("ok", "ok");
        $("setup-done").focus();
      } else {
        setupMsg(out, "calm");
        $(SETUP_FIELDS[0]).focus();
      }
    }).catch(function () {
      settingUp = false;
      $("setup-go").disabled = false;
      setupMsg("offline", "calm");
    });
    v = null;
  }

  // ---- loading ----

  function load() {
    if (S.loading) return;
    var token = mock ? "mock" : getToken();
    if (!token) { toGate(false); return; }
    S.loading = true;
    var sent = S.seq;
    call("plan_day", { p_token: token, p_learner: P.who, p_day: P.day }).then(function (res) {
      S.loading = false;
      if (res && res.error === "auth") { toGate(true); return; }
      if (!res || res.error || !Array.isArray(res.lessons)) throw new Error("shape");
      // an answer a tick overtook would put the old state back: drop it
      var out = C.readOutcome(sent, S.seq, S.pending);
      if (out === "again") { load(); return; }
      if (out === "drop") return; // the tick's own flow reads again
      // a trainer task on screen whose set was finished meanwhile: it is done
      // now, and the child moves on as after „Padariau“
      var fin = S.screen === "task" && S.cur && !S.panelOpen && !S.band ? C.finishedByRead(S.data, res, S.cur) : null;
      var wasPassed = !!(stars() && stars().passed);
      S.data = res;
      S.offline = false;
      S.lastAt = Date.now();
      if (fin != null) celebrate(fin, wasPassed);
      else render();
      loadMedia(); // after the day: whatever it answers, the day stays as it is
      if (S.panelOpen && S.tab === "overview") loadOverview();
    }).catch(function () {
      S.loading = false;
      S.offline = true;
      if (!$("gate").hidden) return;
      render();
    });
  }

  // The materials open in other tabs, so the page stays open while the child
  // works: read again on every return (auto steps and approvals may have moved).
  function onReturn() {
    if (SETUP || document.visibilityState !== "visible" || !$("gate").hidden) return;
    // left open overnight on "today": the day has moved, start over
    if (C.isoFromDate(new Date()) !== today) {
      if (navigator.onLine !== false) location.reload();
      return;
    }
    if (S.pending || S.busy || S.band) return;
    if (Date.now() - S.lastAt < MIN_REFRESH_MS) return;
    load();
  }

  document.body.classList.add("who-" + P.who);
  document.title = "Dienos planas · " + P.who.toUpperCase() + " · " + C.shortDate(P.day);
  $("gate").addEventListener("submit", onLogin);
  $("approve-form").addEventListener("submit", onApprove);
  $("setup").addEventListener("submit", onSetup);
  // the form and the plan are two views of one address: start over on a switch
  window.addEventListener("hashchange", function () {
    if ((location.hash === "#setup") !== SETUP) location.reload();
    else if (C.tabOf(location.hash)) {
      var tab = C.tabOf(location.hash);
      var opening = !S.panelOpen;
      if (tab !== S.tab) {
        // the parent code lives on the approvals tab: leaving it empties the field
        if (tab !== "approve") clearParentCode();
        // the parents' player lives under a row of the approvals tab
        if (tab !== "approve" && S.player && S.player.where === "parents") stopPlayer();
        S.mediaMsg = null;
      }
      S.tab = tab;
      if (opening) { S.panelOpen = true; S.earlierOpen = false; }
      render();
      if (opening) window.scrollTo(0, 0);
      if (tab === "overview" && S.data) loadOverview();
    }
    else if (S.panelOpen) closePanel();
  });
  $("parents-close").addEventListener("click", closePanel);
  $("switch-h").addEventListener("click", function () { switchTo("h"); });
  $("switch-l").addEventListener("click", function () { switchTo("l"); });
  $("approve-earlier").addEventListener("toggle", function () { S.earlierOpen = $("approve-earlier").open; });
  $("state-retry").addEventListener("click", function () { S.offline = false; render(); load(); });
  $("dots").addEventListener("click", function () { go("plan", null); });
  $("star-btn").addEventListener("click", function () {
    if (S.screen === "stars") { go(S.back === "task" && S.cur ? "task" : "plan"); return; }
    S.back = S.screen;
    go("stars");
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") clearParentCode();
    onReturn();
  });
  window.addEventListener("pagehide", clearParentCode);
  // a new screen may put a button under the finger: a second tap in that
  // moment must not land on it
  $("day").addEventListener("click", function (e) {
    if (Date.now() < S.holdUntil) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  window.addEventListener("focus", onReturn);
  window.addEventListener("pageshow", function (e) { if (e.persisted) onReturn(); });

  if (SETUP) {
    showSetup();
  } else {
    render();
    load();
  }
})();
