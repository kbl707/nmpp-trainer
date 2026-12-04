// Plan page (/planas/, SPEC.md §14): one learner's day as a short path of
// stops. It talks only to the plan_* RPCs (supabase/schema.sql); the pure
// logic is in plan-core.js.
//
// Where a code or the device token is held — keep this list true (it is also
// in SPEC.md §14):
//   * family code: the #family-code field until „Atidaryti planą“ is pressed;
//     then one local variable for the plan_login call. The field is emptied
//     before the call is sent.
//   * parent code: the #parent-code field until „Patvirtinti pažymėtus“ or an
//     „Atšaukti“ is pressed; then one local variable for the plan_approve or
//     plan_reopen call. The field is emptied before the call is sent, whatever
//     the answer. A code typed and not sent is emptied too when the panel
//     closes, the tab is hidden or left, and on the way back to the
//     family-code form.
//   * setup code and the two new codes (only at #setup): the five #setup-…
//     fields until „Nustatyti kodus“ is pressed; then one local array for the
//     plan_setup call. Every field is emptied on every press, before the call
//     is sent. Nothing typed there is read from the address or stored.
//   * device token: localStorage["plan:token"], and `memToken` below while
//     the page is open (the only copy when storage is unavailable). Removed
//     when the server refuses it and after a successful plan_setup.
// Nothing else: no code or token goes into the address, the console, another
// storage key or the page text. (localStorage["plan:sound"] holds only "on" or
// "off".)
(function () {
  "use strict";

  var C = window.PlanCore;
  var TOKEN_KEY = "plan:token";
  var SOUND_KEY = "plan:sound";
  var MIN_REFRESH_MS = 5000;
  var TIMEOUT_MS = 10000;

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  }

  function hidden(node) { node.setAttribute("aria-hidden", "true"); return node; }

  var today = C.isoFromDate(new Date());
  var P = C.readParams(location.search, today); // { who, day, mock }
  // /planas/#setup shows the form that sets the codes instead of the plan.
  // Only this one word is read from the address, never a code.
  var SETUP = location.hash === "#setup";
  var S = {
    data: null,       // the last plan_day answer, with the page's own taps on top
    offline: false,   // the last read failed
    loading: false,
    lastAt: 0,        // when the last read succeeded
    failedStep: null, // the step whose tap could not be saved: a calm line next to it
    pending: {},      // step id -> a tap is on its way
    chosen: null,     // the key of the open stop
    view: null,       // {stop: key} or {lesson: id}: opened with „Atgal“
    handOpened: null, // the key of a stop the child opened by hand on this visit
    holdUntil: 0,     // taps on the day are ignored until then (a double tap)
    seq: 0,           // goes up with every tap and every tap's answer
    enough: false,    // „Šiandien užteks“ was pressed on this visit
    sel: {},          // step id -> chosen in the approval list (overrides the default)
    panelOpen: location.hash === "#patvirtinti", // a parent's bookmark opens the panel
    earlierOpen: false, // „Iš ankstesnių dienų“ unfolded; folded each time the panel opens
    busy: false,      // an approval or an undo is on its way
  };

  // ---- the device token ----

  var memToken = null;

  function getToken() {
    var t = memToken;
    try { t = localStorage.getItem(TOKEN_KEY) || memToken; } catch (e) { /* storage blocked */ }
    return C.loginOutcome(t) === "token" ? t : null;
  }

  function setToken(t) {
    memToken = t;
    try { localStorage.setItem(TOKEN_KEY, t); } catch (e) { /* kept in memory only */ }
  }

  function dropToken() {
    memToken = null;
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* nothing stored */ }
  }

  // ---- sound (made in code; the switch is kept in plan:sound) ----

  var soundOn = true;
  try { soundOn = localStorage.getItem(SOUND_KEY) !== "off"; } catch (e) { /* default on */ }
  var audio = null;

  function tone(freqs, gap, len) {
    if (!soundOn) return;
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
    tick: function () { tone([660, 880], 0.07, 0.16); },
    untick: function () { tone([520], 0, 0.14); },
    stop: function () { tone([523, 659, 784], 0.09, 0.22); },
    day: function () { tone([523, 659, 784, 1047], 0.11, 0.3); },
  };

  function renderSound() {
    $("sound").setAttribute("aria-pressed", String(soundOn));
    $("sound-mark").textContent = soundOn ? "🔊" : "🔇";
  }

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
      if (!r.ok) throw new Error("http");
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
    var earlier = day.stars.week - day.stars.today;
    function find(id) {
      var hit = null;
      day.lessons.forEach(function (l) {
        l.steps.forEach(function (s) { if (s.id === id) hit = s; });
      });
      return hit;
    }
    function copy(o) { return JSON.parse(JSON.stringify(o)); }
    function passed() { return C.starsOf({ lessons: day.lessons }).passed; }
    function codeError(code) {
      code = String(code).trim().toLowerCase();
      if (code === "klaida") return { error: "code" };
      if (code === "užrakinta" || code === "uzrakinta") return { error: "locked" };
      return null;
    }
    return {
      plan_day: function () {
        var p = C.progress(day.lessons);
        day.progress = { done: p.done, total: p.total };
        day.waiting = p.waiting;
        day.stars = C.starsOf({ lessons: day.lessons });
        day.stars.week = day.stars.today + earlier;
        day.uploads = C.uploadsOf({ lessons: day.lessons, day: day.day });
        return copy(day);
      },
      plan_tick: function (b) {
        var s = find(b.p_step);
        if (!s) return { error: "not_found" };
        if (b.p_on && s.state === "open") s.state = "ticked";
        else if (!b.p_on && s.state === "ticked") s.state = "open";
        var out = copy(s);
        out.day_passed = passed();
        return out;
      },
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

  // ---- header ----

  function renderHeader() {
    var links = { h: $("who-h"), l: $("who-l") };
    ["h", "l"].forEach(function (w) {
      links[w].href = C.pageUrl({ who: w, day: P.day, mock: P.mock }, today);
      if (w === P.who) links[w].setAttribute("aria-current", "page");
      else links[w].removeAttribute("aria-current");
    });
    $("prev").href = C.pageUrl({ who: P.who, day: C.shiftDate(P.day, -1), mock: P.mock }, today);
    $("next").href = C.pageUrl({ who: P.who, day: C.shiftDate(P.day, 1), mock: P.mock }, today);
    $("date-label").textContent = (P.day === today ? "Šiandien · " : "") + C.dateLabel(P.day);
    var back = $("today-link");
    back.href = C.pageUrl({ who: P.who, day: today, mock: P.mock }, today);
    back.hidden = P.day === today;
    document.title = "Dienos planas · " + P.who.toUpperCase() + " · " + C.shortDate(P.day);
    document.body.classList.add("who-" + P.who);
    renderSound();
  }

  function stars() { return S.data ? C.starsOf(S.data) : null; }

  function renderPill() {
    var pill = $("stars-pill");
    var text = S.data ? C.starsPill(stars()) : "";
    pill.hidden = !text;
    pill.textContent = text;
  }

  // ---- the path ----

  function markerLabel(stop, i) {
    return (i + 1) + ". " + stop.label + (stop.passed ? ", padaryta" : "");
  }

  function renderPath(list, openIdx, mode) {
    var path = $("path");
    path.textContent = "";
    if (!list.length) { path.hidden = true; return; }
    path.hidden = false;
    list.forEach(function (stop, i) {
      var li = el("li", "path-item" + (stop.passed ? " passed" : "") + (i === openIdx ? " open" : ""));
      var b = el("button", "marker");
      b.type = "button";
      b.setAttribute("aria-label", markerLabel(stop, i));
      if (i === openIdx) b.setAttribute("aria-current", "step");
      b.appendChild(hidden(el("span", "marker-face", stop.passed ? "✓" : stop.icon)));
      b.addEventListener("click", function () { openStop(stop.key, mode); });
      li.appendChild(b);
      path.appendChild(li);
    });
    var end = el("li", "path-item path-end" + (mode === "passed" ? " passed" : ""));
    var star = el("span", "marker marker-star", "⭐");
    star.setAttribute("role", "img");
    star.setAttribute("aria-label", mode === "passed" ? "Diena baigta" : "Dienos pabaiga");
    end.appendChild(star);
    path.appendChild(end);
  }

  function openStop(key, mode) {
    if (mode === "passed") S.view = { stop: key };
    else { S.chosen = key; S.handOpened = key; S.view = null; }
    render();
    var box = $("day");
    if (box.firstChild && box.firstChild.scrollIntoView) box.firstChild.scrollIntoView({ block: "nearest" });
  }

  // ---- a stop, a lesson, a step ----

  function linkRow(links) {
    var row = el("div", "links");
    links.forEach(function (k) {
      var v = C.linkButton(k);
      var a = el("a", "link-btn");
      a.href = k.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.appendChild(hidden(el("span", "link-icon", v.icon)));
      a.appendChild(el("span", null, v.text));
      row.appendChild(a);
    });
    return row;
  }

  var MARKS = { empty: "", lock: "🔒", auto: "", tick: "✓", clock: "🕒", done: "✓" };

  function stepRow(step, lesson) {
    var v = C.stepView(step, lesson, today);
    var row = el(v.tappable ? "button" : "div", "step step-" + v.mark);
    if (v.tappable) {
      row.type = "button";
      row.setAttribute("aria-pressed", String(v.pressed));
      row.setAttribute("data-step", step.id);
      row.addEventListener("click", function () { onTap(step.id); });
    }
    row.appendChild(hidden(el("span", "mark", MARKS[v.mark])));
    var text = el("span", "step-text");
    text.appendChild(el("span", "step-label", step.label));
    if (v.sub) text.appendChild(el("span", "step-sub", v.sub));
    if (v.handIn) text.appendChild(el("span", "step-handin", v.handIn));
    row.appendChild(text);
    var pts = el("span", "step-pts", v.points);
    if (v.star) pts.appendChild(hidden(el("span", "pts-star", " ⭐")));
    row.appendChild(pts);
    return row;
  }

  function lessonBlock(lesson) {
    var box = el("section", "lesson");
    var head = C.lessonHeading(lesson);
    var h = el("h3", "lesson-title");
    if (head.number) h.appendChild(el("span", "lesson-no", head.number + " · "));
    h.appendChild(document.createTextNode(lesson.title || ""));
    box.appendChild(h);
    var chips = el("div", "chips");
    // a trainer card's stop already says „Treniruotė“
    if (head.tag && lesson.kind !== "trainer") chips.appendChild(el("span", "chip chip-tag", head.tag));
    if (lesson.note) chips.appendChild(el("span", "chip", lesson.note));
    if (chips.childNodes.length) box.appendChild(chips);
    var links = C.safeLinks(lesson.links);
    if (links.length) box.appendChild(linkRow(links));
    if ((lesson.steps || []).length) {
      var list = el("div", "steps");
      lesson.steps.forEach(function (s) {
        list.appendChild(stepRow(s, lesson));
        if (S.failedStep != null && s.id === S.failedStep) list.appendChild(el("p", "msg calm step-fail", SAVE_FAILED));
      });
      box.appendChild(list);
    }
    return box;
  }

  function stopHead(icon, label, lessons, minutes, points) {
    var head = el("div", "stop-head");
    head.appendChild(hidden(el("span", "stop-icon", icon)));
    var t = el("div", "stop-title");
    t.appendChild(el("h2", null, label));
    var meta = [C.minutesText(minutes), points ? "+" + points + " ⭐" : ""].filter(Boolean).join(" · ");
    if (meta) t.appendChild(el("p", "stop-meta", meta));
    head.appendChild(t);
    return head;
  }

  function backButton(onClick) {
    var b = el("button", "btn back-btn");
    b.type = "button";
    b.appendChild(hidden(el("span", null, "‹ ")));
    b.appendChild(document.createTextNode("Atgal"));
    b.addEventListener("click", onClick);
    return b;
  }

  function stopCard(stop, withBack) {
    var card = el("article", "card stop open-stop" + (stop.trainer ? " trainer" : ""));
    card.setAttribute("data-subject", stop.subject || "");
    if (withBack) card.appendChild(backButton(function () { S.view = null; render(); }));
    card.appendChild(stopHead(stop.icon, stop.label, stop.lessons, stop.minutes, stop.points));
    stop.lessons.forEach(function (l) { card.appendChild(lessonBlock(l)); });
    return card;
  }

  function lessonCard(lesson) {
    var card = el("article", "card stop open-stop");
    card.setAttribute("data-subject", lesson.subject || "");
    card.appendChild(backButton(function () { S.view = null; render(); }));
    card.appendChild(stopHead(C.subjectIcon(lesson.subject, lesson.kind), C.lessonName(lesson),
      [lesson], C.roundMinutes([lesson]), C.sumPoints([lesson])));
    card.appendChild(lessonBlock(lesson));
    return card;
  }

  // the other stops: one line each — the stop's name, what is in it (cut
  // with „…“ by the CSS), „+ n“ for more lessons, the minutes at the right
  function stopLines(list, openIdx, mode) {
    var ul = el("ul", "stop-lines");
    list.forEach(function (stop, i) {
      if (i === openIdx) return;
      var li = el("li");
      var b = el("button", "stop-line" + (stop.passed ? " passed" : ""));
      b.type = "button";
      b.setAttribute("data-subject", stop.subject || "");
      b.appendChild(hidden(el("span", "stop-icon", stop.icon)));
      var text = el("span", "stop-line-label");
      text.appendChild(el("span", "stop-line-name", stop.label));
      if (stop.what) text.appendChild(el("span", "stop-line-what", stop.what));
      b.appendChild(text);
      if (stop.more) b.appendChild(el("span", "stop-line-more", stop.more));
      var meta = C.minutesText(stop.minutes);
      if (meta) b.appendChild(el("span", "stop-line-meta", meta));
      b.appendChild(hidden(el("span", "stop-line-mark", stop.passed ? "✓" : "›")));
      if (stop.passed) {
        b.setAttribute("aria-label", [stop.label, stop.what, stop.more].filter(Boolean).join(" · ") + ", padaryta");
      }
      b.addEventListener("click", function () { openStop(stop.key, mode); });
      li.appendChild(b);
      ul.appendChild(li);
    });
    return ul.childNodes.length ? ul : null;
  }

  // ---- postponed work ----

  function laterCards(lessons) {
    var box = el("div", "later");
    var pick = C.laterOpen(lessons).slice(0, 3);
    if (!pick.length) {
      box.appendChild(el("p", "bye", "Iki rytojaus!"));
      return box;
    }
    box.appendChild(el("h2", "later-title", "Liko iš anksčiau. Pasirink vieną."));
    var ul = el("ul", "later-list");
    pick.forEach(function (l) {
      var li = el("li");
      var b = el("button", "later-card");
      b.type = "button";
      b.setAttribute("data-subject", l.subject || "");
      b.appendChild(hidden(el("span", "stop-icon", C.subjectIcon(l.subject, l.kind))));
      var t = el("span", "later-text");
      t.appendChild(el("span", "later-subject", C.lessonName(l)));
      t.appendChild(el("span", "later-name", l.title || ""));
      var meta = [C.minutesText(C.roundMinutes([l])), "+" + C.sumPoints([l]) + " ⭐"].filter(Boolean).join(" · ");
      t.appendChild(el("span", "later-meta", meta));
      b.appendChild(t);
      b.addEventListener("click", function () {
        S.view = { lesson: String(l.id) };
        render();
        window.scrollTo(0, 0);
      });
      li.appendChild(b);
      ul.appendChild(li);
    });
    box.appendChild(ul);
    var enough = el("button", "btn quiet-btn", "Šiandien užteks");
    enough.type = "button";
    enough.addEventListener("click", function () { S.enough = true; render(); });
    box.appendChild(enough);
    return box;
  }

  function rewardBand() {
    var band = el("div", "reward");
    band.appendChild(hidden(el("span", "reward-star", "⭐")));
    var t = el("div", "reward-text");
    t.appendChild(el("h2", null, "Šiandienos darbai padaryti"));
    t.appendChild(el("p", null, C.rewardLine(stars())));
    band.appendChild(t);
    return band;
  }

  function findLesson(id) {
    var hit = null;
    (S.data ? S.data.lessons : []).forEach(function (l) { if (String(l.id) === id) hit = l; });
    return hit;
  }

  // ---- the child's view ----

  function renderDay() {
    var box = $("day");
    // keep the keyboard on the step that was just used
    var active = document.activeElement && document.activeElement.getAttribute
      ? document.activeElement.getAttribute("data-step") : null;
    box.textContent = "";
    if (!S.data) { renderPath([], -1, "path"); return; }

    var lessons = S.data.lessons;
    var mode = C.dayMode(lessons, stars());
    var list = C.stops(lessons);
    var openIdx = mode === "path" ? C.pickStop(list, S.chosen) : -1;
    if (S.view && S.view.stop) openIdx = C.pickStop(list, S.view.stop);
    renderPath(list, openIdx, mode);

    if (mode === "empty") {
      box.appendChild(el("p", "empty", "Šios dienos planas dar neparuoštas."));
      return;
    }

    var later = S.view && S.view.lesson ? findLesson(S.view.lesson) : null;
    if (later) {
      box.appendChild(lessonCard(later));
    } else if (S.view && S.view.stop && openIdx >= 0) {
      box.appendChild(stopCard(list[openIdx], true));
    } else if (mode === "path") {
      if (openIdx >= 0) box.appendChild(stopCard(list[openIdx], false));
      var lines = stopLines(list, openIdx, mode);
      if (lines) box.appendChild(lines);
      var n = C.laterOpen(lessons).length;
      if (n) box.appendChild(el("p", "quiet", C.waitingLine(n)));
    } else {
      if (mode === "passed") box.appendChild(rewardBand());
      else box.appendChild(el("p", "free", "Šiandien naujų pamokų nėra."));
      if (S.enough) box.appendChild(el("p", "bye", "Iki rytojaus!"));
      else box.appendChild(laterCards(lessons));
    }

    if (active) {
      var again = box.querySelector('[data-step="' + active.replace(/[^\w-]/g, "") + '"]');
      if (again) again.focus();
    }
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

  // ---- taps ----

  // The part of S the tap and read functions of plan-core.js work on.
  function ui() {
    return { data: S.data, chosen: S.chosen, view: S.view, handOpened: S.handOpened,
      holdUntil: S.holdUntil, failedStep: S.failedStep, seq: S.seq };
  }
  function setUi(u) {
    S.data = u.data; S.chosen = u.chosen; S.view = u.view; S.handOpened = u.handOpened;
    S.holdUntil = u.holdUntil; S.failedStep = u.failedStep; S.seq = u.seq;
  }

  var SAVE_FAILED = "Nepavyko išsaugoti. Patikrink internetą ir pažymėk dar kartą.";

  // A tap answers at once on screen; the server's answer replaces it. If it
  // could not be saved, everything the tap did goes back, with a calm line
  // next to the step.
  function onTap(id) {
    if (S.pending[id] || !S.data) return;
    var t = C.tapStart(ui(), id, Date.now());
    if (!t) return;
    S.pending[id] = true;
    setUi(t.ui);
    SOUNDS[t.next === "ticked" ? "tick" : "untick"]();
    if (t.stopPassed || t.lessonClosed) SOUNDS.stop();
    if (t.lessonClosed) window.scrollTo(0, 0);
    render();

    call("plan_tick", { p_token: getToken(), p_step: id, p_on: t.next === "ticked" }).then(function (res) {
      delete S.pending[id];
      if (res && res.error === "auth") { toGate(true); return; }
      if (!res || res.error || !res.id) throw new Error("tick");
      if (!S.data) return;
      var r = C.tapSaved(ui(), res, t.after);
      setUi(r.ui);
      if (r.dayJustPassed) { SOUNDS.day(); window.scrollTo(0, 0); }
      delete S.sel[id];
      render();
      refreshWhenIdle();
    }).catch(function () {
      delete S.pending[id];
      if (!S.data) return;
      setUi(C.tapFailed(ui(), id, t.undo));
      render();
      // the step and its calm line in sight
      var line = $("day").querySelector(".step-fail");
      if (line && line.scrollIntoView) line.scrollIntoView({ block: "nearest" });
    });
  }

  // After the last tap is saved, read the day again (points of the week).
  var refreshTimer = null;
  function refreshWhenIdle() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      if (!Object.keys(S.pending).length && !S.busy) load();
    }, 1500);
  }

  // ---- the parents' panel ----

  function isSelected(row) {
    return S.sel[row.id] == null ? row.ticked : S.sel[row.id];
  }

  function line(main, small) {
    var span = el("span", "line-text");
    span.appendChild(document.createTextNode(main));
    if (small) span.appendChild(el("small", null, small));
    return span;
  }

  function renderParents() {
    var panel = $("parents");
    var toggle = $("parents-toggle");
    toggle.setAttribute("aria-expanded", String(S.panelOpen));
    panel.hidden = !S.panelOpen || !S.data;
    if (panel.hidden) return;
    var lessons = S.data.lessons;

    // Laukia patvirtinimo: what the child ticked, today's parent steps, then
    // the earlier ones folded. A row's choice is kept in S.sel, so folding the
    // group again keeps it, and onApprove sends it like any other.
    var rows = C.approvable(lessons);
    var groups = C.approvalGroups(lessons);
    var approved = C.approvedOn(lessons, today);
    $("approve-hint").textContent = rows.length
      ? "Pažymėkite, ką patikrinote, ir įveskite tėvų kodą."
      : "Šiuo metu nėra ko tvirtinti.";
    function checkRows(ul, list) {
      ul.textContent = "";
      list.forEach(function (row) {
        var li = el("li");
        var label = el("label");
        var box = el("input");
        box.type = "checkbox";
        box.checked = isSelected(row);
        box.addEventListener("change", function () { S.sel[row.id] = box.checked; });
        label.appendChild(box);
        label.appendChild(line(row.label, row.subject + " · " + row.lesson + " · +" + row.points +
          " · " + (row.ticked ? "vaikas pažymėjo" : "tvirtina tėvai")));
        li.appendChild(label);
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
    var up = C.uploadRows(C.uploadsOf(S.data), today);
    function uploadLine(u) {
      var li = el("li", u.late ? "late" : null);
      li.appendChild(line(u.subject + " · " + u.title, [u.when, u.where].filter(Boolean).join(" · ")));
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
      li.appendChild(line(row.label, row.subject + " · " + row.lesson + " · +" + row.points));
      var b = el("button", "btn small", "Atšaukti");
      b.type = "button";
      b.disabled = S.busy;
      b.addEventListener("click", function () { onReopen(row.id); });
      li.appendChild(b);
      al.appendChild(li);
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
    var code = takeCode(); // the field never keeps the code past this press
    msg("reopen-msg", "");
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
    var code = takeCode(); // the field never keeps the code past this press
    msg("approve-msg", "");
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
    renderPill();
    renderNotices();
    renderDay();
    if (S.data && S.failedStep != null &&
        !$("day").querySelector('[data-step="' + String(S.failedStep).replace(/[^\w-]/g, "") + '"]')) {
      $("notices").appendChild(notice(SAVE_FAILED));
    }
    renderParents();
  }

  function gateMsg(text, kind) { msg("gate-msg", text, kind); }

  // Back to the family-code form. `again` = the server refused the token.
  function toGate(again) {
    if (again) dropToken();
    clearParentCode(); // nothing typed and unsent survives the way back
    S.data = null;
    S.sel = {};
    S.panelOpen = false;
    showState("");
    $("stars-pill").hidden = true;
    $("notices").textContent = "";
    $("path").hidden = true;
    $("day").textContent = "";
    $("parents").hidden = true;
    $("parents-toggle").hidden = true;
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
        $("parents-toggle").hidden = false;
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
    ["who-switch", "date-row", "stars-pill", "parents-toggle", "sound", "parents", "path", "state", "gate"].forEach(function (id) {
      $(id).hidden = true;
    });
    $("setup").hidden = false;
    $("setup-done").href = C.pageUrl({ who: P.who, day: P.day, mock: P.mock }, today);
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
      // an answer a tap overtook would put the old state back: drop it
      var r = C.readArrived(ui(), res, sent, Object.keys(S.pending).length);
      if (!r.use) { if (r.again) load(); return; }
      setUi(r.ui);
      S.offline = false;
      S.lastAt = Date.now();
      if (r.advanced) SOUNDS.stop();
      render();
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
    if (Object.keys(S.pending).length || S.busy) return;
    if (Date.now() - S.lastAt < MIN_REFRESH_MS) return;
    load();
  }

  renderHeader();
  $("gate").addEventListener("submit", onLogin);
  $("approve-form").addEventListener("submit", onApprove);
  $("setup").addEventListener("submit", onSetup);
  // the form and the plan are two views of one address: start over on a switch
  window.addEventListener("hashchange", function () {
    if ((location.hash === "#setup") !== SETUP) location.reload();
    else if (location.hash === "#patvirtinti" && !S.panelOpen) { S.panelOpen = true; S.earlierOpen = false; render(); }
  });
  $("approve-earlier").addEventListener("toggle", function () { S.earlierOpen = $("approve-earlier").open; });
  $("state-retry").addEventListener("click", function () { S.offline = false; render(); load(); });
  $("parents-toggle").addEventListener("click", function () {
    S.panelOpen = !S.panelOpen;
    if (!S.panelOpen) clearParentCode();
    else S.earlierOpen = false; // the earlier steps start folded
    msg("approve-msg", "");
    msg("reopen-msg", "");
    renderParents();
    if (S.panelOpen) window.scrollTo(0, 0);
  });
  $("sound").addEventListener("click", function () {
    soundOn = !soundOn;
    try { localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off"); } catch (e) { /* this visit only */ }
    renderSound();
    if (soundOn) SOUNDS.tick();
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") clearParentCode();
    onReturn();
  });
  window.addEventListener("pagehide", clearParentCode);
  // the next stop may appear under the finger: a second tap in that moment
  // must not land on it (steps, lines, cards, links alike)
  $("day").addEventListener("click", function (e) {
    if (C.tapHeld(ui(), Date.now())) { e.preventDefault(); e.stopPropagation(); }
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
