// Plan page (/planas/, SPEC.md §14): one learner's day. It talks only to the
// plan_* RPCs (supabase/schema.sql); the pure logic is in plan-core.js.
//
// Where a code or the device token is held — keep this list true (it is also
// in SPEC.md §14):
//   * family code: the #family-code field until „Atidaryti planą“ is pressed;
//     then one local variable for the plan_login call. The field is emptied
//     before the call is sent.
//   * parent code: the #parent-code field until „Patvirtinti pažymėtus“ is
//     pressed; then one local variable for the plan_approve call. The field
//     is emptied before the call is sent, whatever the answer.
//   * setup code and the two new codes (only at #setup): the five #setup-…
//     fields until „Nustatyti kodus“ is pressed; then one local array for the
//     plan_setup call. Every field is emptied on every press, before the call
//     is sent. Nothing typed there is read from the address or stored.
//   * device token: localStorage["plan:token"], and `memToken` below while
//     the page is open (the only copy when storage is unavailable). Removed
//     when the server refuses it and after a successful plan_setup.
// Nothing else: no code or token goes into the address, the console, another
// storage key or the page text.
(function () {
  "use strict";

  var C = window.PlanCore;
  var TOKEN_KEY = "plan:token";
  var MIN_REFRESH_MS = 5000;
  var TIMEOUT_MS = 10000;

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  }

  var today = C.isoFromDate(new Date());
  var P = C.readParams(location.search, today); // { who, day, mock }
  // /planas/#setup shows the form that sets the codes instead of the plan.
  // Only this one word is read from the address, never a code.
  var SETUP = location.hash === "#setup";
  var S = {
    data: null,      // the last plan_day answer
    offline: false,  // the last read failed
    loading: false,
    lastAt: 0,       // when the last read succeeded
    saveFailed: false,
    pending: {},     // step id -> a tick is on its way
    sel: {},         // step id -> chosen in the approval panel (overrides the default)
    panelOpen: location.hash === "#patvirtinti", // a parent's bookmark opens the panel
    approving: false,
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

  // ?mock=1: the same calls answered from the fixture, in memory.
  // „klaida“ plays a wrong parent (or setup) code and „užrakinta“ a lock-out;
  // the setup code „uždaryta“ plays a closed setup; any other code is accepted.
  var mock = !P.mock ? null : (function () {
    var day = C.mockDay(P.who, P.day, P.mock);
    function find(id) {
      var hit = null;
      day.lessons.forEach(function (l) {
        l.steps.forEach(function (s) { if (s.id === id) hit = s; });
      });
      return hit;
    }
    function copy(o) { return JSON.parse(JSON.stringify(o)); }
    return {
      plan_day: function () {
        var p = C.progress(day.lessons);
        day.progress = { done: p.done, total: p.total };
        day.waiting = p.waiting;
        return copy(day);
      },
      plan_tick: function (b) {
        var s = find(b.p_step);
        if (!s) return { error: "not_found" };
        if (s.confirm === "child") {
          if (b.p_on && s.state === "open") s.state = "ticked";
          else if (!b.p_on && s.state === "ticked") s.state = "open";
        }
        return copy(s);
      },
      plan_approve: function (b) {
        var code = String(b.p_parent).trim().toLowerCase();
        if (code === "klaida") return { error: "code" };
        if (code === "užrakinta" || code === "uzrakinta") return { error: "locked" };
        var n = 0;
        b.p_steps.forEach(function (id) {
          var s = find(id);
          if (s && s.confirm !== "auto" && (s.state === "open" || s.state === "ticked")) {
            s.state = "approved";
            n++;
          }
        });
        return { ok: true, approved: n };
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
    return new Promise(function (resolve) { resolve(mock[fn](body)); });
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
  }

  function renderProgress() {
    var box = $("progress");
    var p = S.data ? C.progress(S.data.lessons) : { total: 0 };
    if (!p.total) { box.hidden = true; return; }
    box.hidden = false;
    $("progress-fill").style.width = p.pct + "%";
    var track = $("progress-track");
    track.setAttribute("aria-valuenow", String(p.done));
    track.setAttribute("aria-valuemax", String(p.total));
    var label = $("progress-label");
    label.textContent = "";
    label.appendChild(el("b", null, p.done + " iš " + p.total + " žingsnių"));
    if (p.waiting) label.appendChild(el("span", "progress-wait", " · " + p.waiting + " laukia tėvų patvirtinimo"));
  }

  // ---- lessons ----

  var LINK_MARK = { video: "▶", pdf: "📄", doc: "📄", post: "💬", other: "↗" };
  var MARKS = { lock: ["mark mark-lock", "🔒"], auto: ["mark mark-auto", "…"], done: ["mark mark-done", "✓"] };

  function stepRow(step, lesson) {
    var v = C.stepControl(step, lesson);
    var li = el("li", "step" + (v.done ? " done" : "") + (v.waiting ? " waiting" : ""));
    var row, box;
    if (v.control === "tick") {
      row = el("label", "step-row");
      box = el("input", "tick");
      box.type = "checkbox";
      box.checked = v.checked;
      box.disabled = !!S.pending[step.id];
      box.setAttribute("data-step", step.id);
      box.addEventListener("change", function () { onTick(step, box); });
    } else {
      row = el("div", "step-row");
      box = el("span", MARKS[v.control][0], MARKS[v.control][1]);
      box.setAttribute("aria-hidden", "true");
    }
    var text = el("span", "step-text");
    text.appendChild(el("span", "step-label", step.label));
    if (v.status) text.appendChild(el("span", "step-status", v.status));
    row.appendChild(box);
    row.appendChild(text);
    li.appendChild(row);
    return li;
  }

  function handInBox(h) {
    var box = el("div", "handin-box" + (h.done ? " done" : ""));
    if (h.where) {
      var where = el("div", "handin-where");
      where.appendChild(el("span", null, "📤 "));
      where.firstChild.setAttribute("aria-hidden", "true");
      where.appendChild(document.createTextNode("Įkelti: " + h.where));
      box.appendChild(where);
      var line = el("div");
      if (h.dueText) {
        var due = el("span", h.late ? "handin-late" : null,
          h.dueText.charAt(0).toUpperCase() + h.dueText.slice(1));
        line.appendChild(due);
        line.appendChild(document.createTextNode(" · "));
      }
      line.appendChild(el("span", "handin-state", h.stateText));
      box.appendChild(line);
    } else {
      box.appendChild(el("div", "handin-where", "Kontrolinis darbas: dirbk vienas ir neskubėdamas."));
    }
    return box;
  }

  function lessonCard(lesson) {
    var h = C.handIn(lesson, today);
    var head = C.lessonHeading(lesson);
    var card = el("article", "card" + (h ? " handin" + (h.done ? " handin-done" : "") : ""));

    var meta = el("div", "card-meta");
    if (head.subject) meta.appendChild(el("span", "chip", head.subject));
    if (head.tag) meta.appendChild(el("span", "tag", head.tag));
    if (head.number) meta.appendChild(el("span", null, head.number));
    card.appendChild(meta);
    card.appendChild(el("h2", null, lesson.title));
    if (lesson.note) card.appendChild(el("p", "note", lesson.note));
    if (h) card.appendChild(handInBox(h));

    var links = C.safeLinks(lesson.links);
    if (links.length) {
      var row = el("div", "links");
      links.forEach(function (k) {
        var a = el("a", "link-btn");
        a.href = k.url;
        a.target = "_blank";
        a.rel = "noopener";
        var mark = el("span", null, LINK_MARK[k.kind]);
        mark.setAttribute("aria-hidden", "true");
        a.appendChild(mark);
        a.appendChild(el("span", null, k.label));
        row.appendChild(a);
      });
      card.appendChild(row);
    }

    if ((lesson.steps || []).length) {
      var list = el("ul", "steps");
      lesson.steps.forEach(function (s) { list.appendChild(stepRow(s, lesson)); });
      card.appendChild(list);
    }
    return card;
  }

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
    if (S.saveFailed) {
      box.appendChild(notice("Nepavyko išsaugoti varnelės. Patikrink internetą ir pažymėk dar kartą."));
    }
    if (C.isStale(S.data.updated_at, Date.now())) {
      box.appendChild(notice("Planas paskutinį kartą atnaujintas " +
        C.refreshedLabel(new Date(S.data.updated_at)) + ". Gali būti, kad kas nors pasikeitė."));
    }
  }

  function renderLessons() {
    var box = $("lessons");
    // keep the keyboard on the checkbox that was just used
    var active = document.activeElement && document.activeElement.getAttribute
      ? document.activeElement.getAttribute("data-step") : null;
    box.textContent = "";
    if (!S.data) return;
    if (!S.data.lessons.length) {
      box.appendChild(el("p", "empty", "Šios dienos planas dar neparuoštas."));
      return;
    }
    S.data.lessons.forEach(function (l) { box.appendChild(lessonCard(l)); });
    if (active) {
      var again = box.querySelector('[data-step="' + active.replace(/[^\w-]/g, "") + '"]');
      if (again) again.focus();
    }
  }

  // ---- the approval panel ----

  function isSelected(row) {
    return S.sel[row.id] == null ? row.ticked : S.sel[row.id];
  }

  function renderApprove() {
    var section = $("approve");
    if (!S.data || !S.data.lessons.length) { section.hidden = true; return; }
    section.hidden = false;

    var rows = C.approvable(S.data.lessons);
    var toggle = $("approve-toggle");
    toggle.textContent = "Patvirtinti" + (rows.length ? " (" + rows.length + ")" : "");
    toggle.setAttribute("aria-expanded", String(S.panelOpen));
    $("approve-panel").hidden = !S.panelOpen;

    $("approve-hint").textContent = rows.length
      ? "Pažymėkite, ką patikrinote, ir įveskite tėvų kodą."
      : "Šiuo metu nėra ko tvirtinti.";
    $("approve-form").hidden = !rows.length;

    var list = $("approve-list");
    list.textContent = "";
    rows.forEach(function (row) {
      var li = el("li");
      var label = el("label");
      var box = el("input");
      box.type = "checkbox";
      box.checked = isSelected(row);
      box.addEventListener("change", function () { S.sel[row.id] = box.checked; });
      var text = el("span");
      text.appendChild(document.createTextNode(row.label));
      text.appendChild(el("small", null,
        row.subject + " · " + (row.ticked ? "vaikas pažymėjo" : "tvirtina tėvai")));
      label.appendChild(box);
      label.appendChild(text);
      li.appendChild(label);
      list.appendChild(li);
    });
    $("approve-go").disabled = S.approving;
  }

  function approveMsg(text, kind) {
    var m = $("approve-msg");
    m.textContent = text || "";
    m.className = "msg" + (kind ? " " + kind : "");
  }

  function onApprove(e) {
    e.preventDefault();
    if (S.approving) return;
    var field = $("parent-code");
    var code = field.value;
    field.value = ""; // the field never keeps the code past this press
    var ids = C.approvable(S.data ? S.data.lessons : []).filter(isSelected)
      .map(function (r) { return r.id; });
    if (!ids.length) { approveMsg("Pažymėkite bent vieną žingsnį.", "calm"); return; }
    if (!code.trim()) { approveMsg("Įveskite tėvų kodą.", "calm"); return; }

    S.approving = true;
    $("approve-go").disabled = true;
    approveMsg("Tvirtinama…");
    call("plan_approve", { p_token: getToken(), p_parent: code, p_steps: ids }).then(function (res) {
      S.approving = false;
      if (res && res.error === "auth") { toGate(true); return; }
      if (res && res.error === "code") {
        approveMsg("Kodas netiko. Pabandykite dar kartą.", "calm");
      } else if (res && res.error === "locked") {
        approveMsg("Per daug bandymų. Pabandykite dar kartą po 15 minučių.", "calm");
      } else if (res && res.ok) {
        S.sel = {};
        approveMsg("Patvirtinta žingsnių: " + res.approved + ".", "ok");
        load();
      } else {
        approveMsg("Nepavyko patvirtinti. Pabandykite dar kartą.", "calm");
      }
      renderApprove();
    }).catch(function () {
      S.approving = false;
      approveMsg("Nepavyko patvirtinti. Patikrinkite internetą ir pabandykite dar kartą.", "calm");
      renderApprove();
    });
    code = null;
  }

  // ---- ticks ----

  function onTick(step, box) {
    if (S.pending[step.id]) return;
    var on = box.checked;
    S.pending[step.id] = true;
    S.saveFailed = false;
    box.disabled = true;
    call("plan_tick", { p_token: getToken(), p_step: step.id, p_on: on }).then(function (res) {
      delete S.pending[step.id];
      if (res && res.error === "auth") { toGate(true); return; }
      if (!res || res.error || !res.id) throw new Error("tick");
      delete S.sel[res.id];
      S.data.lessons = C.replaceStep(S.data.lessons, res);
      render();
    }).catch(function () {
      delete S.pending[step.id];
      S.saveFailed = true;
      render(); // back to the last state the server confirmed
    });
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
    renderProgress();
    renderNotices();
    renderLessons();
    renderApprove();
  }

  function gateMsg(text, kind) {
    var m = $("gate-msg");
    m.textContent = text || "";
    m.className = "msg" + (kind ? " " + kind : "");
  }

  // Back to the family-code form. `again` = the server refused the token.
  function toGate(again) {
    if (again) dropToken();
    S.data = null;
    S.sel = {};
    S.panelOpen = false;
    showState("");
    $("progress").hidden = true;
    $("notices").textContent = "";
    $("lessons").textContent = "";
    $("approve").hidden = true;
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
    var m = $("setup-msg");
    m.textContent = key ? SETUP_TEXT[key] || key : "";
    m.className = "msg" + (kind ? " " + kind : "");
  }

  function showSetup() {
    ["who-switch", "date-row", "progress", "state", "gate", "approve"].forEach(function (id) {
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
    call("plan_day", { p_token: token, p_learner: P.who, p_day: P.day }).then(function (res) {
      S.loading = false;
      if (res && res.error === "auth") { toGate(true); return; }
      if (!res || res.error || !Array.isArray(res.lessons)) throw new Error("shape");
      S.data = res;
      S.offline = false;
      S.saveFailed = false;
      S.lastAt = Date.now();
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
    if (Object.keys(S.pending).length || S.approving) return;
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
  });
  $("state-retry").addEventListener("click", function () { S.offline = false; render(); load(); });
  $("approve-toggle").addEventListener("click", function () {
    S.panelOpen = !S.panelOpen;
    approveMsg("");
    renderApprove();
    if (S.panelOpen) $("approve-panel").scrollIntoView({ block: "nearest" });
  });
  document.addEventListener("visibilitychange", onReturn);
  window.addEventListener("focus", onReturn);
  window.addEventListener("pageshow", function (e) { if (e.persisted) onReturn(); });

  if (SETUP) {
    showSetup();
  } else {
    render();
    load();
  }
})();
