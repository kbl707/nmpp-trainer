(() => {
  "use strict";

  const CONFIG = window.NMPP_CONFIG;
  const client = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);

  // Which learner this page is for (SPEC.md §13) — set by an inline script
  // before app.js loads (l/uzduotys/index.html); "/" leaves it unset, defaulting
  // to H so index.html needs no change. Ids are "h" and "l" (decision #8).
  // A cached old page may still set a legacy long id; its first letter is the id.
  const LEARNER = String(window.NMPP_LEARNER || "h").slice(0, 1);
  const TTS_ENABLED = LEARNER === "l";

  // Build version, stamped into this file (and into the page's footer) by the
  // deploy workflow — scripts/stamp-version.py. The footer shows what is really
  // RUNNING: if a stale app.js is served next to a fresh page, the two differ.
  const APP_VERSION = "__APP_VERSION__";
  // The plan page's stickers (planas/stickers/, brief LOOK-1), found from the
  // address this file was loaded from, so the path works from / and from
  // /l/uzduotys/ alike.
  const STICKER_BASE = (() => {
    try {
      return new URL("planas/stickers/", (document.currentScript && document.currentScript.src) || location.href).href;
    } catch (e) {
      return "planas/stickers/";
    }
  })();

  const screenEl = document.getElementById("screen");
  const topbarEl = document.getElementById("topbar");
  const progressFillEl = document.getElementById("progress-fill");
  const progressLabelEl = document.getElementById("progress-label");
  const timerEl = document.getElementById("timer");
  const headerEl = document.getElementById("app-header");
  const starsBadgeEl = document.getElementById("stars-badge");
  const praiseToastEl = document.getElementById("praise-toast");

  (function showVersion() {
    const foot = document.getElementById("app-version");
    if (!foot) return;
    const stamped = (v) => (v && !v.startsWith("__") ? v : "dev"); // unstamped = local development
    const js = stamped(APP_VERSION);
    const page = stamped(foot.dataset.htmlVersion);
    foot.textContent =
      js === page ? `Versija ${js}` : `Versija ${js} (puslapis ${page}) — perkrauk puslapį`;
  })();

  const PROGRESS_PREFIX = `nmpp:progress:${LEARNER}:`;
  // A finished set's `results` row, kept until the server has it (§7: save).
  const UNSAVED_PREFIX = `nmpp:unsaved:${LEARNER}:`;
  // Sets this device saved, so a two-subject day can offer the other one.
  const DONE_PREFIX = `nmpp:done:${LEARNER}:`;
  const SUBJECT_LABELS = {
    matematika: "Matematika",
    lietuviu: "Lietuvių kalba",
    pratimai: "Pratimai",
    anglu: "Anglų kalba",
    visuomene: "Visuomeninis ugdymas",
    gamta: "Gamtos mokslai",
  };
  const PRAISE_WORDS = ["Puiku!", "Taip!", "Šaunu!", "Tiksliai!"];
  // A new badge is shown by its name with the child's stars sticker; the
  // badges' own emoji are no longer shown (brief LOOK-1).
  const BADGES = {
    pirma_savaite: { label: "Pirma savaitė" },
    daugybos_meistras: { label: "Daugybos meistras" },
    be_klaidu: { label: "Be klaidų" },
    savaites_ugnis: { label: "Savaitės ugnis" },
  };

  let timerHandle = null;
  let praiseToastTimer = null;
  // The header holds only the stars badge: shown once a number is known, and
  // hidden during a test (SPEC.md §7.5) so nothing but the test is on screen.
  let headerInTest = false;

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  // ?date=YYYY-MM-DD opens a past day's set instead of today's (catch-up).
  // Anything that isn't a real calendar date is ignored.
  function requestedDate() {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(new URLSearchParams(location.search).get("date") || "");
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const real = d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
    return real ? `${m[1]}-${m[2]}-${m[3]}` : null;
  }

  function fmtTime(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function el(html) {
    const wrap = document.createElement("div");
    wrap.innerHTML = html.trim();
    return wrap.firstElementChild;
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---- text-to-speech (SPEC.md §13.3, L only) ------------------------
  // Lithuanian only. Resolved once at boot (see init()); every read-aloud button in
  // every renderer checks `ttsVoice` and simply isn't rendered if it's null.

  let ttsVoice = null;

  function pickLtVoice() {
    if (!window.speechSynthesis) return null;
    const voices = window.speechSynthesis.getVoices();
    return voices.find((v) => /^lt(-|_|$)/i.test(v.lang)) || null;
  }

  function initTTS() {
    if (!TTS_ENABLED || !window.speechSynthesis) return Promise.resolve(null);
    return new Promise((resolve) => {
      let v = pickLtVoice();
      if (v) return resolve(v);
      const handle = () => {
        v = pickLtVoice();
        if (v) {
          window.speechSynthesis.removeEventListener("voiceschanged", handle);
          resolve(v);
        }
      };
      window.speechSynthesis.addEventListener("voiceschanged", handle);
      setTimeout(() => {
        window.speechSynthesis.removeEventListener("voiceschanged", handle);
        resolve(pickLtVoice());
      }, 1200);
    });
  }

  function speak(text) {
    if (!ttsVoice || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = ttsVoice;
    u.lang = "lt-LT";
    u.rate = 0.8;
    window.speechSynthesis.speak(u);
  }

  // One inline speaker (brief LOOK-1): 24 px, the button's own colour.
  const SPEAKER_SVG =
    `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false">` +
    `<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>` +
    `<path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.4a8 8 0 0 1 0 11.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>` +
    `</svg>`;

  function speakButton(text, label) {
    const btn = el(`<button type="button" class="speak-btn" aria-label="${escapeHtml(label || "Ištarti")}">${SPEAKER_SVG}</button>`);
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      speak(text);
    });
    return btn;
  }

  // Appends a read-aloud button next to a rendered `.prompt` element (choice/word_gap, and
  // comprehension questions after a read_aloud) — no-op with no LT voice.
  function attachSpeakToPrompt(container, text, label) {
    if (!ttsVoice) return;
    const prompt = container.querySelector(".prompt");
    if (!prompt) return;
    prompt.classList.add("prompt-with-speak");
    prompt.appendChild(speakButton(text, label));
  }

  // ---- stickers (brief LOOK-1) ----------------------------------------------
  // An <img alt=""> built in code; a picture that does not load is replaced by
  // its emoji (an `error` listener, as the plan page's sticker()), and a file
  // that failed once is not asked for again on this visit.

  const missingStickers = {};

  function stickerEmoji(st, cls) {
    const span = document.createElement("span");
    span.className = `stk stk-emoji ${cls}`;
    span.setAttribute("aria-hidden", "true");
    span.textContent = st.emoji;
    return span;
  }

  function stickerEl(st, cls) {
    if (!st.file || missingStickers[st.file]) return stickerEmoji(st, cls);
    const img = document.createElement("img");
    img.className = `stk ${cls}`;
    img.alt = "";
    img.addEventListener("error", () => {
      missingStickers[st.file] = true;
      if (img.parentNode) img.parentNode.replaceChild(stickerEmoji(st, cls), img);
    });
    img.src = STICKER_BASE + st.file;
    return img;
  }

  // (A stale cached games.js without NMPPGames.sticker shows the child's mark.)
  const sticker = (kind, arg) =>
    window.NMPPGames.sticker
      ? window.NMPPGames.sticker(kind, LEARNER, arg)
      : { file: "", emoji: kind === "character" && arg !== "stars" ? (LEARNER === "l" ? "💍" : "👽") : "⭐" };

  // The praise band shows for under a second: fetch its five pictures early.
  function preloadRewardStickers() {
    for (let n = 0; n < 5; n++) {
      const st = sticker("reward", n);
      if (!st.file || missingStickers[st.file]) continue;
      const img = new Image();
      img.addEventListener("error", () => (missingStickers[st.file] = true));
      img.src = STICKER_BASE + st.file;
    }
  }

  // A subject's button (the picker, „Dar liko:“): its sticker left of the label.
  function subjectButton(subject, text) {
    const btn = el(`<button type="button" class="btn btn-subject"><span>${escapeHtml(text)}</span></button>`);
    btn.insertBefore(stickerEl(sticker("subject", subject), "subj"), btn.firstChild);
    return btn;
  }

  // ---- rewards (SPEC.md §7.1) --------------------------------------------

  function syncHeader() {
    headerEl.hidden = headerInTest || starsBadgeEl.hidden;
  }

  function setHeaderInTest(on) {
    headerInTest = !!on;
    syncHeader();
  }

  // Never shows "undefined": without a number the badge stays as it is.
  function updateStarsBadge(total) {
    if (typeof total !== "number" || !isFinite(total)) return;
    starsBadgeEl.textContent = `⭐ ${total}`;
    starsBadgeEl.hidden = false;
    syncHeader();
  }

  // The praise band takes the next reward sticker each time (round 1…5).
  let praiseCount = 0;

  function showPraiseToast(stars) {
    const word = PRAISE_WORDS[Math.floor(Math.random() * PRAISE_WORDS.length)];
    praiseToastEl.textContent = "";
    praiseToastEl.appendChild(stickerEl(sticker("reward", praiseCount++), "rew"));
    praiseToastEl.appendChild(el(`<span>${escapeHtml(word)}</span>`));
    praiseToastEl.hidden = false;
    praiseToastEl.classList.remove("show");
    // restart the CSS animation even if a toast is already mid-fade
    void praiseToastEl.offsetWidth;
    praiseToastEl.classList.add("show");
    if (praiseToastTimer) clearTimeout(praiseToastTimer);
    praiseToastTimer = setTimeout(() => {
      praiseToastEl.classList.remove("show");
      praiseToastEl.hidden = true;
    }, 800);
  }

  function renderConfetti(container) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const burst = el(`<div class="confetti" aria-hidden="true"></div>`);
    for (let i = 0; i < 16; i++) {
      burst.appendChild(el(`<span class="confetti-piece"></span>`));
    }
    container.appendChild(burst);
    setTimeout(() => burst.remove(), 1500);
  }

  // ---- weekly stats card (SPEC.md §7.2) ------------------------------------

  const DOW_NAMES = ["pirmadienis", "antradienis", "trečiadienis", "ketvirtadienis", "penktadienis", "šeštadienis", "sekmadienis"];
  const DAY_LABELS = ["Pr", "An", "Tr", "Kt", "Pe", "Še"];
  const TYPE_NAMES = {
    quick_math: "Greita matematika",
    number_input: "Skaičių užduotys",
    choice: "Pasirinkimai",
    compare: "Palyginimai",
    match: "Poros",
    open_schema: "Uždaviniai",
    syllable_build: "Skiemenų dėliojimas",
    word_gap: "Žodžio spraga",
    letter_hunt: "Raidžių medžioklė",
    letter_flash: "Raidžių blyksniai",
    eye_track: "Akių sekimas",
    line_find: "Eilučių paieška",
  };

  function isSaturday(dateStr) {
    const [y, m, d] = String(dateStr).split("-").map(Number);
    return new Date(y, m - 1, d).getDay() === 6;
  }

  // Lithuanian noun after a count (accusative, as after "Išsprendei …"):
  // 1 → one, 2–9 → few, 0 and 10–19 (and tens) → many.
  function ltCount(n, one, few, many) {
    const t = n % 100;
    const u = n % 10;
    if (t >= 11 && t <= 19) return many;
    if (u === 1) return one;
    if (u === 0) return many;
    return few;
  }

  function buildWeekChart(byDay) {
    const counts = [0, 0, 0, 0, 0, 0];
    (byDay || []).forEach((d) => {
      if (d.dow >= 1 && d.dow <= 6) counts[d.dow - 1] += d.total;
    });
    const max = Math.max(...counts, 1);
    const W = 300;
    const base = 112;
    const maxH = 80;
    const bw = 34;
    const gap = 14;
    const x0 = (W - (6 * bw + 5 * gap)) / 2;
    const bars = counts
      .map((n, i) => {
        const h = n ? Math.max(6, Math.round((n / max) * maxH)) : 3;
        const x = x0 + i * (bw + gap);
        const y = base - h;
        return (
          `<rect class="${n ? "chart-bar" : "chart-bar empty"}" x="${x}" y="${y}" width="${bw}" height="${h}" rx="5"/>` +
          (n ? `<text class="chart-count" x="${x + bw / 2}" y="${y - 7}" text-anchor="middle">${n}</text>` : "") +
          `<text class="chart-day" x="${x + bw / 2}" y="${base + 24}" text-anchor="middle">${DAY_LABELS[i]}</text>`
        );
      })
      .join("");
    const label = "Užduotys per dieną: " + DAY_LABELS.map((d, i) => `${d} ${counts[i]}`).join(", ");
    return `<svg class="week-chart" viewBox="0 0 ${W} 146" role="img" aria-label="${label}">${bars}</svg>`;
  }

  // Aggregates only — weekly_stats() never returns raw answers.
  function buildWeekCard(s) {
    if (!s || !s.total_items) return null;
    const facts = [];
    facts.push(`Išsprendei <b>${s.total_items}</b> ${ltCount(s.total_items, "užduotį", "užduotis", "užduočių")}`);
    if (s.accuracy_pct !== null && s.accuracy_pct !== undefined) {
      facts.push(`Teisingai — <b>${s.accuracy_pct} %</b>`);
    }
    if (s.best_day) facts.push(`Tiksliausia diena — <b>${DOW_NAMES[s.best_day.dow - 1]}</b>`);
    if (s.avg_seconds_per_item !== null && s.avg_seconds_per_item !== undefined) {
      facts.push(`Vienai užduočiai skyrei vidutiniškai <b>${Math.round(s.avg_seconds_per_item)} s</b>`);
    }
    facts.push(`Savaitės žvaigždutės — <b>⭐ ${s.stars_earned || 0}</b>`);

    const types = (s.by_type || [])
      .map(
        (t) =>
          `<li><span>${escapeHtml(TYPE_NAMES[t.type] || t.type)}</span><b>${t.accuracy_pct} %</b></li>`
      )
      .join("");

    return el(`
      <section class="week-card" aria-labelledby="week-title">
        <h2 id="week-title" class="week-title">Tavo savaitė</h2>
        <ul class="week-facts">${facts.map((f) => `<li>${f}</li>`).join("")}</ul>
        <p class="week-sub">Užduotys per dieną</p>
        ${buildWeekChart(s.by_day)}
        ${types ? `<p class="week-sub">Kaip sekėsi pagal tipą</p><ul class="week-types">${types}</ul>` : ""}
      </section>
    `);
  }

  // ---- the server ---------------------------------------------------------
  function deviceToken() {
    try {
      return window.NMPPGames.deviceToken(localStorage);
    } catch (e) {
      return null; // storage blocked
    }
  }

  // Everything goes through the trainer_* functions with the plan page's device
  // token (SPEC.md §6). Resolves to { data, error }; error.auth = no token, or
  // the server refused it.
  async function call(fn, args) {
    const token = deviceToken();
    if (!token) return { data: null, error: { code: "auth", auth: true } };
    const answer = window.NMPPGames.serverAnswer(await client.rpc(fn, Object.assign({ p_token: token }, args)));
    if (answer.error && answer.error.auth) dropToken(token);
    return answer;
  }

  // A refused token is removed, as on the plan page, unless another tab has
  // signed in anew meanwhile.
  function dropToken(refused) {
    try {
      if (localStorage.getItem("plan:token") === refused) localStorage.removeItem("plan:token");
    } catch (e) {}
  }

  // One result; `row` is the shape kept on the device (counts and learner are
  // worked out again on the server).
  function sendResult(row) {
    const set = dayTaskSets.find((t) => t.id === row.task_set_id);
    return call("trainer_save", {
      p_learner: row.learner || LEARNER,
      p_set: row.task_set_id,
      p_answers: set ? window.NMPPGames.ownAnswers(row.answers, set.items) : row.answers,
      p_duration: row.duration_seconds,
      p_interrupted: !!row.interrupted,
    });
  }

  // The device is not signed in: one calm screen and the way to the plan page's
  // sign-in, which leads back here. `why`: "again" = the token was refused,
  // "kept" = refused while saving, the answers wait on the device.
  function renderSignIn(why) {
    stopTimer();
    setHeaderInTest(false);
    topbarEl.hidden = true;
    const text = {
      first: ["Prijunk šį įrenginį", "Kad atsidarytų užduotys, reikia šeimos kodo. Paprašyk tėvų jį įvesti. Šiame įrenginyje jo reikės tik vieną kartą."],
      again: ["Šį įrenginį reikia prijungti iš naujo", "Paprašyk tėvų įvesti šeimos kodą. Tada užduotys vėl atsidarys."],
      kept: ["Šį įrenginį reikia prijungti iš naujo", "Atsakymai saugomi šiame įrenginyje, niekas nedingo. Paprašyk tėvų įvesti šeimos kodą, ir jie bus išsaugoti."],
    }[why];
    screenEl.innerHTML = `
      <div class="card">
        <p class="prompt">${text[0]}</p>
        <p class="instruction">${text[1]}</p>
        <button type="button" class="btn" data-primary data-action="sign-in">Įvesti kodą</button>
      </div>
    `;
    screenEl.querySelector('[data-action="sign-in"]').addEventListener("click", () => {
      // signed in meanwhile (another tab, or „Atgal“ from the plan page)
      if (deviceToken()) location.reload();
      else location.assign(new URL("../" + window.NMPPGames.signInQuery(LEARNER, location.search), new URL(STICKER_BASE, location.href)).href);
    });
  }

  // ---- one-time localStorage key migration (decision #8) ----------------
  // Keys used to embed the old, longer learner ids. Carry this learner's keys
  // over to the new id so a half-done set survives the switch: read the old
  // key, write the new one, delete the old. Old ids are matched by their first
  // letter (the new ids are "h" and "l"), so no old id is spelled out here.
  (function migrateStorageKeys() {
    try {
      const moves = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const m = k && /^(nmpp:(?:progress|chest)):([^:]+)(.*)$/.exec(k);
        if (m && m[2] !== LEARNER && m[2].charAt(0) === LEARNER && m[2].length > 1) {
          moves.push([k, `${m[1]}:${LEARNER}${m[3]}`]);
        }
      }
      for (const [oldKey, newKey] of moves) {
        const v = localStorage.getItem(oldKey);
        if (v !== null && localStorage.getItem(newKey) === null) localStorage.setItem(newKey, v);
        localStorage.removeItem(oldKey);
      }
    } catch (e) {
      /* storage unavailable — nothing to migrate */
    }
  })();

  // ---- localStorage progress -------------------------------------------

  function progressKey(taskSetId) {
    return PROGRESS_PREFIX + taskSetId;
  }

  function saveProgress(taskSetId, data) {
    try {
      localStorage.setItem(progressKey(taskSetId), JSON.stringify(data));
    } catch (e) {
      /* storage unavailable — session just won't survive a reload */
    }
  }

  function loadProgress(taskSetId) {
    try {
      const raw = localStorage.getItem(progressKey(taskSetId));
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function clearProgress(taskSetId) {
    try {
      localStorage.removeItem(progressKey(taskSetId));
    } catch (e) {}
  }

  // Any saved session that isn't one of today's candidate task_sets was
  // necessarily abandoned (a new day started before it was finished).
  // Flush it to `results` as interrupted; the local copy is dropped only once
  // the insert succeeded (NMPPGames.flushAbandoned), so a failed insert keeps
  // the half-done set for the next load.
  function flushAbandonedSessions(currentIds) {
    return window.NMPPGames.flushAbandoned(localStorage, PROGRESS_PREFIX, currentIds, (taskSetId, data) =>
      sendResult({
        task_set_id: taskSetId,
        answers: data.answers,
        duration_seconds: Math.round((data.lastElapsedMs || 0) / 1000),
        interrupted: true,
        learner: LEARNER,
      })
    );
  }

  // ---- saving a finished set ---------------------------------------------

  // "ok", "auth" (the device has to sign in) or "failed".
  async function insertResult(row) {
    try {
      const { error } = await sendResult(row);
      return !error ? "ok" : error.auth ? "auth" : "failed";
    } catch (e) {
      return "failed";
    }
  }

  function keepUnsaved(row) {
    try {
      localStorage.setItem(UNSAVED_PREFIX + row.task_set_id, JSON.stringify(row));
    } catch (e) {}
  }

  function markSaved(taskSetId) {
    try {
      localStorage.removeItem(UNSAVED_PREFIX + taskSetId);
      localStorage.setItem(DONE_PREFIX + taskSetId, "1");
    } catch (e) {}
  }

  function doneLocally() {
    const ids = new Set();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf(DONE_PREFIX) === 0) ids.add(k.slice(DONE_PREFIX.length));
      }
    } catch (e) {}
    return ids;
  }

  // Finished sets whose save failed earlier (offline, closed tab): save them
  // now, then credit stars/streak. The server guards double-crediting.
  async function flushUnsavedResults() {
    let saved = [];
    try {
      saved = await window.NMPPGames.flushPending(localStorage, UNSAVED_PREFIX, sendResult);
    } catch (e) {
      return;
    }
    for (const id of saved) {
      markSaved(id);
      try {
        const { data: reward } = await call("trainer_record", { p_set: id });
        if (reward && reward.chest_ready) rememberChest(id); // init's chest block shows it
      } catch (e) {}
    }
  }

  // A finished set of this day that is still unsaved after the flush: show its
  // retry screen instead of starting the set again (the answers are kept).
  function unsavedRowFor(taskSets) {
    for (const ts of taskSets) {
      try {
        const raw = localStorage.getItem(UNSAVED_PREFIX + ts.id);
        if (raw) return { taskSet: ts, row: JSON.parse(raw) };
      } catch (e) {}
    }
    return null;
  }

  // ---- app state ----------------------------------------------------------

  let dayTaskSets = []; // all of the loaded day's sets (subject picker, "Dar liko")

  let session = null; // { taskSet, index, answers, sessionStartMs, itemStartMs, attempts }

  function updateTopbar() {
    if (!session || session.test) {
      topbarEl.hidden = true;
      return;
    }
    topbarEl.hidden = false;
    const total = session.taskSet.items.length;
    const current = Math.min(session.index + 1, total);
    progressLabelEl.textContent = `${current} / ${total}`;
    progressFillEl.style.width = `${(session.index / total) * 100}%`;
  }

  function startTimer() {
    stopTimer();
    timerHandle = setInterval(() => {
      if (!session) return;
      const elapsed = Date.now() - session.sessionStartMs;
      timerEl.textContent = fmtTime(elapsed / 1000);
    }, 1000);
  }

  function stopTimer() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  function persistSession() {
    saveProgress(session.taskSet.id, {
      index: session.index,
      answers: session.answers,
      sessionStartMs: session.sessionStartMs,
      lastElapsedMs: Date.now() - session.sessionStartMs,
    });
  }

  // ---- rendering ------------------------------------------------------

  // `gated`: the five anti-guessing types (§7.3) keep the button hidden until
  // the first wrong try (revealHintAfterWrong).
  function renderHintBlock(item, gated) {
    if (!item.hint) return "";
    return `
      <button type="button" class="hint-btn" data-action="hint"${gated ? " hidden" : ""}>Užuomina</button>
      <p class="hint-text" hidden></p>
    `;
  }

  function wireHint(container, item) {
    const btn = container.querySelector('[data-action="hint"]');
    if (!btn) return;
    const textEl = container.querySelector(".hint-text");
    btn.addEventListener("click", () => {
      textEl.textContent = item.hint;
      textEl.hidden = false;
      btn.hidden = true;
    });
  }

  // After a wrong try: the hint may now be opened (unless it already is).
  function revealHintAfterWrong(container) {
    if (!container) return;
    const btn = container.querySelector('[data-action="hint"]');
    const text = container.querySelector(".hint-text");
    if (btn && (!text || text.hidden)) btn.hidden = false;
  }

  function finalizeItem(item, answerValue, correct, extra) {
    const seconds = Math.round((Date.now() - session.itemStartMs) / 1000);
    const stars = correct ? (session.attempt <= 1 ? 2 : 1) : 0;
    const entry = { item_id: item.id, answer: answerValue, correct: correct, seconds, stars };
    if (extra) Object.assign(entry, extra);
    session.answers.push(entry);
    persistSession();
    if (stars > 0) showPraiseToast(stars);
  }

  // One "Toliau" press per attempt. Correct → record and advance at once.
  // Wrong on the first press → stay, nudge, keep the answer editable; the
  // second press is final (recorded correct or not) and advances.
  function submitAttempt(item, retryMsg, evaluate) {
    if (!session || session.submitting) return false;
    session.attempt += 1;
    const { answer, correct } = evaluate();
    if (correct || session.attempt >= 2) {
      finalizeItem(item, answer, correct);
      nextItem();
      return true;
    }
    retryMsg.textContent = "Pabandyk dar kartą";
    retryMsg.hidden = false;
    return false;
  }

  // ---- anti-guessing retry flow (SPEC.md §7.3) -----------------------------
  // quick_math, number_input, choice, compare, match only (tries: attemptsFor);
  // correct → advance immediately. Wrong with attempts left → caller clears
  // its own UI and (for the three locked types) re-applies the think-lock.
  // Wrong on the last → recorded incorrect and reported "exhausted" so the
  // caller can reveal the answer + hint instead of advancing.

  const THINK_LOCK_MS = 6000;

  // Adaptive think-lock (H only, SPEC.md §7.3): while nothing in the set
  // has gone wrong on a first attempt the lock on a fresh item is 0 s; from the
  // first wrong first attempt on, every remaining item gets the full 6 s.
  // Derived from the saved answers, so a reload mid-set keeps the same state.
  // (A retry after a wrong attempt always re-locks for the full 6 s.)
  function setHasWrongFirst() {
    return !!session && session.answers.some((a) => a.correct === false || (a.attempts || 1) > 1);
  }

  function freshItemLockMs() {
    return LEARNER === "h" && !setHasWrongFirst() ? 0 : THINK_LOCK_MS;
  }
  const RUSHED_THRESHOLD_MS = 4000;
  // The wording follows the subject and whether the task has its text on the
  // screen (NMPPGames.retryLine); a similar task shares its first item's text.
  function scoredRetryMsg(item) {
    const ref = (session.stage === "again" ? session.againParent : item).passage_ref;
    return window.NMPPGames.retryLine(LEARNER, session.taskSet.subject, !!(ref && findPassage(ref)));
  }

  // How many tries this task gets (§7.3): 1 for a choice of two or three, 4
  // for an item without steps, 2 for one with steps and for the similar task.
  function attemptsFor(item) {
    return window.NMPPGames.maxAttempts(item, session.stage === "again");
  }

  // The similar task's outcome goes inside the first item's saved answer; it
  // adds no answer of its own, no stars and changes no count.
  function recordAgain(answer, correct) {
    const entry = session.answers[session.answers.length - 1];
    const parent = session.againParent;
    if (!entry || !parent || entry.item_id !== parent.id) return;
    const seconds = Math.round((Date.now() - session.itemStartMs) / 1000);
    entry.again = window.NMPPGames.againRecord(answer, correct, session.attempt, seconds);
    persistSession();
  }

  function submitScoredAttempt(item, retryMsg, evaluate) {
    if (!session || session.submitting || session.solutionShown) return "retry";
    const now = Date.now();
    session.attempt += 1;
    const { answer, correct } = evaluate();
    if (session.stage === "again") {
      if (correct) {
        recordAgain(answer, true);
        showPraiseToast(0);
        nextItem();
        return "correct";
      }
      if (session.attempt >= attemptsFor(item)) {
        recordAgain(answer, false);
        return "exhausted";
      }
      retryMsg.textContent = scoredRetryMsg(item);
      retryMsg.hidden = false;
      return "retry";
    }
    if (session.attempt === 1) {
      session.firstAnswer = answer;
      session.firstRushed = !correct && now - session.itemStartMs < RUSHED_THRESHOLD_MS;
    }
    const extra = {
      attempts: session.attempt,
      first_answer: session.firstAnswer,
      ...(session.firstRushed ? { rushed: true } : {}),
    };
    if (correct) {
      finalizeItem(item, answer, true, extra);
      nextItem();
      return "correct";
    }
    if (session.attempt >= attemptsFor(item)) {
      finalizeItem(item, answer, false, extra);
      return "exhausted";
    }
    retryMsg.textContent = scoredRetryMsg(item);
    retryMsg.hidden = false;
    revealHintAfterWrong(retryMsg.parentElement);
    return "retry";
  }

  // (Re)starts the 6s think-lock: the fill animates via a CSS transition
  // (no countdown numbers), `onUnlock` fires once, after which the caller
  // decides whether the button can actually enable (e.g. is there still a
  // typed value / selection).
  function startThinkLock(fillEl, onUnlock, durationMs = THINK_LOCK_MS) {
    const bar = fillEl.closest ? fillEl.closest(".think-lock") : null;
    if (durationMs <= 0) {
      // no lock for this item: no bar, the button is usable at once
      if (bar) bar.hidden = true;
      fillEl.style.transition = "none";
      fillEl.style.width = "0%";
      onUnlock();
      return;
    }
    if (bar) bar.hidden = false;
    fillEl.style.transition = "none";
    fillEl.style.width = "0%";
    void fillEl.offsetWidth; // force reflow so the reset above isn't animated
    requestAnimationFrame(() => {
      fillEl.style.transition = `width ${durationMs}ms linear`;
      fillEl.style.width = "100%";
    });
    setTimeout(onUnlock, durationMs);
  }

  function revealBlock(answerHtml, hint) {
    return `
      <div class="reveal">
        <p class="reveal-answer">Teisingas atsakymas: <b>${answerHtml}</b></p>
        ${hint ? `<p class="reveal-hint">${escapeHtml(hint)}</p>` : ""}
      </div>
    `;
  }

  // The reveal block already shows `hint` as the explanation — hide the
  // now-redundant on-demand "Užuomina" toggle (and its text, if already open).
  function hideHintOnReveal(container) {
    const btn = container.querySelector('[data-action="hint"]');
    if (btn) btn.hidden = true;
    const text = container.querySelector(".hint-text");
    if (text) text.hidden = true;
  }

  // The item is over after its last wrong try (§7.3). With steps: „Žiūrėk,
  // kaip sprendžiama:“, the steps one under the other, the answer, and
  // „Toliau“ opens after 6 s (both learners). Without steps: today's reveal,
  // the answer plus `hint`, „Toliau“ at once. The similar task shows its own
  // steps or, without them, its answer; it has no hint.
  function showSolution(container, item, answerHtml, nextBtn) {
    const isAgain = session.stage === "again";
    const steps = isAgain ? item.steps : window.NMPPGames.itemSteps(item);
    session.solutionShown = true;
    if (!steps) {
      container.insertAdjacentHTML("beforeend", revealBlock(answerHtml, isAgain ? null : item.hint));
      nextBtn.disabled = false;
      return;
    }
    nextBtn.insertAdjacentHTML(
      "beforebegin",
      `<div class="reveal reveal-steps">
        <p class="steps-title">Žiūrėk, kaip sprendžiama:</p>
        <ol class="steps">${steps.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ol>
        <p class="reveal-answer">Teisingas atsakymas: <b>${answerHtml}</b></p>
      </div>`
    );
    const bar = el(`<div class="think-lock" aria-hidden="true"><div class="think-lock-fill"></div></div>`);
    nextBtn.insertAdjacentElement("afterend", bar);
    nextBtn.disabled = true;
    startThinkLock(bar.firstElementChild, () => {
      if (!nextBtn.isConnected) return;
      nextBtn.disabled = false;
      bar.hidden = true;
      nextBtn.focus({ preventScroll: true });
    });
  }

  // „Toliau“ after the solution: the similar task when the item ended on its
  // steps and has one, otherwise the next item.
  function afterSolution(item) {
    if (session.stage !== "again" && window.NMPPGames.againFollows(item, window.NMPPGames.itemSteps(item) ? "steps" : "answer")) {
      renderAgain(item);
      return;
    }
    nextItem();
  }

  // Enter = the item's primary button, unless focus is already on a
  // button/link (native Enter clicks it) or in an input (which handles
  // Enter itself so an empty field can show its own nudge).
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.repeat) return;
    const tag = e.target && e.target.tagName;
    if (tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "TEXTAREA") return;
    const primary = screenEl.querySelector("[data-primary]:not([disabled])");
    if (primary) {
      e.preventDefault();
      primary.click();
    }
  });

  function nextItem() {
    session.index += 1;
    if (session.index >= session.taskSet.items.length) {
      submitSession();
    } else {
      persistSession();
      renderCurrentItem();
    }
  }

  function renderCurrentItem() {
    session.stage = "item";
    session.againParent = null;
    session.solutionShown = false;
    session.itemStartMs = Date.now();
    session.attempt = 0;
    session.firstAnswer = undefined;
    session.firstRushed = false;
    updateTopbar();
    const item = session.taskSet.items[session.index];
    const type = item.type || "open_schema";
    const renderer = RENDERERS[type] || RENDERERS.open_schema;
    screenEl.innerHTML = "";
    const card = el(`<div class="card"></div>`);
    screenEl.appendChild(card);
    const hasRule = session.index > 0 && attachRuleButton(card);

    let target = card;
    const passage = item.passage_ref ? findPassage(item.passage_ref) : null;
    if (passage) card.appendChild(buildPassagePanel(passage));
    if (passage || hasRule) {
      // a renderer rewrites its whole container: these two stay outside it
      target = el(`<div class="question-wrap"></div>`);
      card.appendChild(target);
    }
    renderer(target, item);
    attachItemSvg(target, item);
  }

  // The similar task (§7.3): rendered by the item's own renderer as an item of
  // the same type, under „Dabar pabandyk panašią“. Its outcome is kept in the
  // first item's answer (recordAgain); a broken one is skipped.
  function renderAgain(parent) {
    const again = window.NMPPGames.validAgain(parent);
    const renderer = again && RENDERERS[again.type];
    if (!renderer) {
      nextItem();
      return;
    }
    session.stage = "again";
    session.againParent = parent;
    session.solutionShown = false;
    session.itemStartMs = Date.now();
    session.attempt = 0;
    session.firstAnswer = undefined;
    session.firstRushed = false;
    updateTopbar();
    screenEl.innerHTML = "";
    const card = el(`<div class="card card-again"></div>`);
    card.appendChild(el(`<p class="again-title">Dabar pabandyk panašią</p>`));
    screenEl.appendChild(card);
    attachRuleButton(card);
    if (parent.passage_ref) {
      const passage = findPassage(parent.passage_ref);
      if (passage) card.appendChild(buildPassagePanel(passage));
    }
    const target = el(`<div class="question-wrap"></div>`);
    card.appendChild(target);
    renderer(target, again);
    attachItemSvg(target, again);
  }

  // „Taisyklė“ (§7.3): a set that opens with a rule card keeps it within reach
  // on its later tasks. The task is only hidden meanwhile, so what was typed or
  // chosen stays; nothing is saved or counted for looking. True when added.
  function attachRuleButton(card) {
    const rule = window.NMPPGames.ruleCard && window.NMPPGames.ruleCard(session.taskSet.items);
    if (!rule) return false;
    const btn = el(`<button type="button" class="rule-btn">Taisyklė</button>`);
    btn.addEventListener("click", () => {
      const scrollY = window.scrollY;
      const view = el(`<section class="card rule-card" aria-label="Taisyklė"></section>`);
      view.innerHTML = `
        ${schemaTextHtml(rule)}
        <button type="button" class="btn" data-primary>Grįžti</button>
      `;
      attachItemSvg(view, rule);
      card.hidden = true;
      screenEl.insertBefore(view, card); // before the task: Enter finds „Grįžti“ first
      const back = view.querySelector("[data-primary]");
      back.addEventListener("click", () => {
        view.remove();
        card.hidden = false;
        window.scrollTo(0, scrollY);
        (card.querySelector("input:not([disabled])") || btn).focus({ preventScroll: true });
      });
      window.scrollTo(0, 0);
      back.focus({ preventScroll: true });
    });
    card.insertBefore(btn, card.firstChild);
    return true;
  }

  // The words of an `open_schema` card: the text and the instruction.
  function schemaTextHtml(item) {
    const text = item.prompt || (item.data && item.data.text) || "";
    const instruction = item.data && item.data.instruction;
    return `
        <p class="prompt">${escapeHtml(text)}</p>
        ${instruction ? `<p class="instruction">${escapeHtml(instruction)}</p>` : ""}`;
  }

  // Optional `data.svg` on ANY item (SPEC.md §5.3): sanitised by svg.js and put
  // above the prompt. Needs `data.svg_alt`; without it (or if the markup is
  // rejected) nothing is shown and the item still works.
  function attachItemSvg(target, item) {
    const d = item.data;
    if (!d || typeof d.svg !== "string" || !window.NMPPSvg) return;
    const svg = window.NMPPSvg.build(d.svg, d.svg_alt);
    if (!svg) {
      console.warn(`item ${item.id}: data.svg ignored (needs svg_alt, ≤ ${window.NMPPSvg.MAX_BYTES} bytes, valid <svg>)`);
      return;
    }
    const wrap = el(`<div class="item-svg-wrap"></div>`);
    wrap.appendChild(svg);
    const prompt = target.querySelector(".prompt");
    if (prompt && prompt.parentNode) prompt.parentNode.insertBefore(wrap, prompt);
    else target.insertBefore(wrap, target.firstChild);
  }

  // Only looks at items already shown before this one — a passage is meant
  // to precede the questions that reference it. A `read_aloud` item (§13.4)
  // is also a valid passage_ref target, for comprehension questions after it.
  function findPassage(refId) {
    for (let i = session.index - 1; i >= 0; i--) {
      const candidate = session.taskSet.items[i];
      if ((candidate.type === "passage" || candidate.type === "read_aloud") && candidate.id === refId) return candidate;
    }
    return null;
  }

  function paragraphsHtml(text) {
    return String(text || "")
      .split(/\n\n+/)
      .map((p) => `<p>${escapeHtml(p)}</p>`)
      .join("");
  }

  // `opts.open`: start open on any screen (the test mode); otherwise open
  // except on a phone.
  function buildPassagePanel(passage, opts) {
    const isMobile = window.matchMedia("(max-width: 559px)").matches;
    let expanded = opts && opts.open ? true : !isMobile;
    const panel = el(`
      <section class="passage-panel" role="region" aria-label="Tekstas">
        <div class="passage-panel-header">
          <h2 class="passage-title">${escapeHtml(passage.data.title || "")}</h2>
          <button type="button" class="passage-toggle" aria-expanded="${expanded}">${
      expanded ? "Suslėpti tekstą" : "Rodyti tekstą"
    }</button>
        </div>
        <div class="passage-body">${paragraphsHtml(passage.data.text)}</div>
      </section>
    `);
    const body = panel.querySelector(".passage-body");
    const toggle = panel.querySelector(".passage-toggle");
    body.hidden = !expanded;
    toggle.addEventListener("click", () => {
      expanded = !expanded;
      body.hidden = !expanded;
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.textContent = expanded ? "Suslėpti tekstą" : "Rodyti tekstą";
    });
    return panel;
  }

  // ---- shared by the eye / letter training types ---------------------------

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // End of a game item: show the (calm) result line, then a "Toliau" that
  // records the answer and moves on — recorded only when the child presses it,
  // exactly like the other item types.
  function gameFinish(container, item, resultEl, text, answer, correct) {
    resultEl.textContent = text;
    resultEl.hidden = false;
    const btn = el(`<button type="button" class="btn" data-primary>Toliau</button>`);
    container.appendChild(btn);
    btn.addEventListener(
      "click",
      () => {
        if (session.submitting) return;
        btn.disabled = true;
        finalizeItem(item, answer, correct);
        nextItem();
      },
      { once: true }
    );
  }

  const RENDERERS = {
    quick_math(container, item) {
      renderNumericItem(container, item, item.data.expr || item.prompt);
    },

    number_input(container, item) {
      renderNumericItem(container, item, item.prompt || item.data.text);
    },

    choice(container, item) {
      container.innerHTML = `
        <p class="prompt">${escapeHtml(item.prompt)}</p>
        <div class="choice-list"></div>
        <button type="button" class="btn" data-primary disabled>Toliau</button>
        <p class="retry-msg" hidden></p>
        ${renderHintBlock(item, true)}
      `;
      attachSpeakToPrompt(container, item.prompt, "Ištarti klausimą");
      const list = container.querySelector(".choice-list");
      const nextBtn = container.querySelector("[data-primary]");
      const retryMsg = container.querySelector(".retry-msg");
      let selected = null;
      let revealed = false;
      (item.data.options || []).forEach((opt, idx) => {
        const btn = el(`<button type="button" class="option-btn" aria-pressed="false">${escapeHtml(opt)}</button>`);
        btn.addEventListener("click", () => {
          if (revealed) return;
          selected = idx;
          Array.from(list.children).forEach((b, i) => {
            b.classList.toggle("selected", i === idx);
            b.setAttribute("aria-pressed", String(i === idx));
          });
          nextBtn.disabled = false;
        });
        list.appendChild(btn);
      });
      wireHint(container, item);

      nextBtn.addEventListener("click", () => {
        if (revealed) {
          afterSolution(item);
          return;
        }
        if (selected === null) return;
        const result = submitScoredAttempt(item, retryMsg, () => {
          const answer = { index: selected };
          return { answer, correct: window.NMPPGames.checkAnswer(item, answer) };
        });
        if (result === "exhausted") {
          revealed = true;
          hideHintOnReveal(container);
          retryMsg.hidden = true;
          Array.from(list.children).forEach((b) => (b.disabled = true));
          const correctText =
            item.data.options && item.answer ? item.data.options[item.answer.index] : "";
          showSolution(container, item, escapeHtml(correctText), nextBtn);
        } else if (result === "retry") {
          selected = null;
          nextBtn.disabled = true;
          Array.from(list.children).forEach((b) => {
            b.classList.remove("selected");
            b.setAttribute("aria-pressed", "false");
          });
        }
      });
    },

    compare(container, item) {
      container.innerHTML = `
        <p class="prompt">${escapeHtml(item.data.left)} &nbsp;&nbsp;?&nbsp;&nbsp; ${escapeHtml(item.data.right)}</p>
        <div class="compare-row"></div>
        <button type="button" class="btn" data-primary disabled>Toliau</button>
        <div class="think-lock" aria-hidden="true"><div class="think-lock-fill"></div></div>
        <p class="retry-msg" hidden></p>
        ${renderHintBlock(item, true)}
      `;
      const row = container.querySelector(".compare-row");
      const nextBtn = container.querySelector("[data-primary]");
      const retryMsg = container.querySelector(".retry-msg");
      const lockBar = container.querySelector(".think-lock");
      const lockFill = container.querySelector(".think-lock-fill");
      let selected = null;
      let locked = true;
      let revealed = false;

      function reapplyLock(ms = THINK_LOCK_MS) {
        locked = true;
        nextBtn.disabled = true;
        startThinkLock(lockFill, () => {
          locked = false;
          nextBtn.disabled = selected === null;
        }, ms);
      }

      ["<", ">", "="].forEach((sign) => {
        const btn = el(
          `<button type="button" class="option-btn compare-btn" aria-pressed="false" aria-label="${
            sign === "<" ? "mažiau" : sign === ">" ? "daugiau" : "lygu"
          }">${sign}</button>`
        );
        btn.addEventListener("click", () => {
          if (revealed) return;
          selected = sign;
          Array.from(row.children).forEach((b) => {
            const on = b === btn;
            b.classList.toggle("selected", on);
            b.setAttribute("aria-pressed", String(on));
          });
          if (!locked) nextBtn.disabled = false;
        });
        row.appendChild(btn);
      });
      wireHint(container, item);
      reapplyLock(freshItemLockMs());

      nextBtn.addEventListener("click", () => {
        if (revealed) {
          afterSolution(item);
          return;
        }
        if (locked || selected === null) return;
        const result = submitScoredAttempt(item, retryMsg, () => {
          const answer = { sign: selected };
          return { answer, correct: window.NMPPGames.checkAnswer(item, answer) };
        });
        if (result === "exhausted") {
          revealed = true;
          hideHintOnReveal(container);
          lockBar.hidden = true;
          retryMsg.hidden = true;
          Array.from(row.children).forEach((b) => (b.disabled = true));
          showSolution(
            container,
            item,
            escapeHtml(`${item.data.left} ${item.answer.sign} ${item.data.right}`),
            nextBtn
          );
        } else if (result === "retry") {
          selected = null;
          Array.from(row.children).forEach((b) => {
            b.classList.remove("selected");
            b.setAttribute("aria-pressed", "false");
          });
          reapplyLock();
        }
      });
    },

    match(container, item) {
      const left = item.data.left || [];
      const right = item.data.right || [];
      container.innerHTML = `
        <p class="prompt">${escapeHtml(item.prompt || "Sujunk poras")}</p>
        <div class="match-cols">
          <div class="match-col" data-side="left"></div>
          <div class="match-col" data-side="right"></div>
        </div>
        <div class="paired-section" hidden>
          <p class="paired-title">Sujungta</p>
          <div class="paired-list"></div>
        </div>
        <button type="button" class="btn" data-primary disabled>Toliau</button>
        <p class="retry-msg" hidden></p>
        ${renderHintBlock(item, true)}
      `;
      const leftCol = container.querySelector('[data-side="left"]');
      const rightCol = container.querySelector('[data-side="right"]');
      const pairedSection = container.querySelector(".paired-section");
      const pairedList = container.querySelector(".paired-list");
      const checkBtn = container.querySelector("[data-primary]");
      const retryMsg = container.querySelector(".retry-msg");
      wireHint(container, item);

      let pairs = []; // [[leftIdx, rightIdx], ...] in the order they were made
      let pendingLeft = null;
      let revealed = false;

      function render() {
        const pairedLeft = new Set(pairs.map((p) => p[0]));
        const pairedRight = new Set(pairs.map((p) => p[1]));

        leftCol.innerHTML = "";
        left.forEach((text, idx) => {
          if (pairedLeft.has(idx)) return;
          const b = el(`<button type="button" class="match-item">${escapeHtml(text)}</button>`);
          b.classList.toggle("selected", pendingLeft === idx);
          b.addEventListener("click", () => onLeftClick(idx));
          leftCol.appendChild(b);
        });

        rightCol.innerHTML = "";
        right.forEach((text, idx) => {
          if (pairedRight.has(idx)) return;
          const b = el(`<button type="button" class="match-item">${escapeHtml(text)}</button>`);
          b.addEventListener("click", () => onRightClick(idx));
          rightCol.appendChild(b);
        });

        pairedSection.hidden = pairs.length === 0;
        pairedList.innerHTML = "";
        pairs.forEach(([lIdx, rIdx], i) => {
          const n = i + 1;
          const row = el(`
            <div class="paired-row">
              <div class="match-item paired-tile"><span class="pair-badge">${n}</span>${escapeHtml(left[lIdx])}</div>
              <div class="match-item paired-tile"><span class="pair-badge">${n}</span>${escapeHtml(right[rIdx])}</div>
              <button type="button" class="pair-undo" aria-label="Anuliuoti ${n} porą">✕</button>
            </div>
          `);
          row.querySelector(".pair-undo").addEventListener("click", () => onUndo(lIdx, rIdx));
          pairedList.appendChild(row);
        });

        checkBtn.disabled = pairs.length !== left.length;
      }

      function onLeftClick(idx) {
        pendingLeft = pendingLeft === idx ? null : idx;
        render();
      }

      function onRightClick(idx) {
        if (pendingLeft === null) return;
        pairs.push([pendingLeft, idx]);
        pendingLeft = null;
        render();
      }

      function onUndo(lIdx, rIdx) {
        pairs = pairs.filter((p) => !(p[0] === lIdx && p[1] === rIdx));
        render();
      }

      checkBtn.addEventListener("click", () => {
        if (revealed) {
          afterSolution(item);
          return;
        }
        if (pairs.length !== left.length) return;
        const result = submitScoredAttempt(item, retryMsg, () => {
          const answer = { pairs };
          return { answer, correct: window.NMPPGames.checkAnswer(item, answer) };
        });
        if (result === "exhausted") {
          revealed = true;
          hideHintOnReveal(container);
          retryMsg.hidden = true;
          leftCol.querySelectorAll("button").forEach((b) => (b.disabled = true));
          rightCol.querySelectorAll("button").forEach((b) => (b.disabled = true));
          pairedList.querySelectorAll("button").forEach((b) => (b.disabled = true));
          const wanted = (item.answer && item.answer.pairs) || [];
          const correctText = wanted
            .map(([l, r]) => `${escapeHtml(left[l])} — ${escapeHtml(right[r])}`)
            .join(", ");
          showSolution(container, item, correctText, checkBtn);
        } else if (result === "retry") {
          pairs = [];
          pendingLeft = null;
          render();
        }
      });
      render();
    },

    open_schema(container, item) {
      const hasNumericAnswer = item.answer && typeof item.answer.value === "number";
      container.innerHTML = `
        ${schemaTextHtml(item)}
        ${hasNumericAnswer ? `<input type="number" inputmode="numeric" placeholder="Atsakymas" aria-label="Atsakymas" />` : ""}
        <button type="button" class="btn" data-primary data-action="done">Padariau ✔</button>
        ${renderHintBlock(item)}
      `;
      wireHint(container, item);
      const input = container.querySelector("input");
      const doneBtn = container.querySelector('[data-action="done"]');
      doneBtn.addEventListener(
        "click",
        () => {
          if (session.submitting) return;
          let correct = null;
          let answerValue = {};
          if (hasNumericAnswer && input && input.value.trim() !== "") {
            const val = Number(input.value);
            answerValue = { value: val };
            correct = val === item.answer.value;
          }
          doneBtn.disabled = true;
          finalizeItem(item, answerValue, correct);
          nextItem();
        },
        { once: true }
      );
      if (input) {
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") doneBtn.click();
        });
      }
    },

    passage(container, item) {
      container.innerHTML = `
        <h2 class="passage-title">${escapeHtml((item.data && item.data.title) || "")}</h2>
        <div class="passage-body standalone">${paragraphsHtml(item.data && item.data.text)}</div>
      `;
      const btn = el(`<button type="button" class="btn" data-primary>Toliau</button>`);
      btn.addEventListener(
        "click",
        () => {
          if (session.submitting) return;
          finalizeItem(item, null, null);
          nextItem();
        },
        { once: true }
      );
      container.appendChild(btn);
    },

    printable(container, item) {
      const data = item.data || {};
      container.innerHTML = `
        ${data.title ? `<h2 class="passage-title">${escapeHtml(data.title)}</h2>` : ""}
        <p class="prompt">${escapeHtml(item.prompt || "")}</p>
        ${data.week_note ? `<p class="week-note">${escapeHtml(data.week_note)}</p>` : ""}
        ${renderHintBlock(item)}
      `;
      wireHint(container, item);
      // only an https address or a path on this site; anything else: no link
      const printUrl = window.NMPPLinks ? window.NMPPLinks.safeLink(data.url) : null;
      if (printUrl) {
        container.appendChild(
          el(`<a class="btn" href="${escapeHtml(printUrl)}" target="_blank" rel="noopener">Atsispausdinti lapą</a>`)
        );
      } else {
        console.warn(`item ${item.id}: data.url ignored (needs an https address or a path on this site)`);
      }
      const doneBtn = el(`<button type="button" class="btn btn-secondary" data-action="done">Padariau ✔</button>`);
      container.appendChild(doneBtn);
      doneBtn.addEventListener(
        "click",
        () => {
          finalizeItem(item, null, null);
          nextItem();
        },
        { once: true }
      );
    },

    // SPEC.md §13.4 — L: syllable tiles assembled into a word slot.
    syllable_build(container, item) {
      const syllables = item.data.syllables || [];
      const target = item.data.target || "";
      container.innerHTML = `
        <p class="prompt">${escapeHtml(item.prompt || "Sudėk žodį")}</p>
        <div class="word-slot" data-action="slot" role="button" tabindex="0" aria-label="Ištrinti paskutinį skiemenį"><span></span></div>
        <div class="syllable-tiles"></div>
        <button type="button" class="btn" data-primary disabled>Toliau</button>
        <p class="retry-msg" hidden></p>
        ${renderHintBlock(item)}
      `;
      const slot = container.querySelector(".word-slot");
      const slotText = slot.querySelector("span");
      const tilesWrap = container.querySelector(".syllable-tiles");
      const nextBtn = container.querySelector("[data-primary]");
      const retryMsg = container.querySelector(".retry-msg");
      wireHint(container, item);

      const order = shuffle(syllables.map((s, i) => i));
      let built = []; // indices into `syllables`, in the order tapped
      let attempts = 0;
      let errors = 0; // tile taps that put a syllable in a wrong position

      // `data.syllables` is not necessarily in word order (the real sets list
      // them pre-scrambled), so the right syllable for each position comes
      // from `target`: every ordering of the syllables that spells it.
      const expectedAt = (() => {
        const orders = [];
        (function walk(used, pos, seq) {
          if (seq.length === syllables.length) {
            if (pos === target.length) orders.push(seq);
            return;
          }
          syllables.forEach((s, i) => {
            if (!used.has(i) && target.startsWith(s, pos)) {
              walk(new Set(used).add(i), pos + s.length, [...seq, s]);
            }
          });
        })(new Set(), 0, []);
        return orders.length
          ? syllables.map((_, p) => new Set(orders.map((o) => o[p])))
          : null; // syllables don't spell the target — author error
      })();

      function isWrongPosition(i) {
        const pos = built.length;
        if (expectedAt) return !expectedAt[pos].has(syllables[i]);
        const sofar = built.map((b) => syllables[b]).join("");
        return !target.startsWith(sofar + syllables[i]);
      }

      function isUsed(i) {
        return built.includes(i);
      }

      function render() {
        tilesWrap.innerHTML = "";
        order.forEach((i) => {
          const used = isUsed(i);
          const wrap = el(`<div class="syllable-tile-wrap"></div>`);
          const tile = el(
            `<button type="button" class="syllable-tile" aria-label="Skiemuo ${escapeHtml(syllables[i])}"${used ? " disabled" : ""}>${escapeHtml(syllables[i])}</button>`
          );
          if (!used) {
            tile.addEventListener("click", () => {
              if (isWrongPosition(i)) errors += 1;
              built.push(i);
              attempts += 1;
              render();
            });
          }
          wrap.appendChild(tile);
          if (ttsVoice) wrap.appendChild(speakButton(syllables[i], `Ištarti skiemenį ${syllables[i]}`));
          tilesWrap.appendChild(wrap);
        });
        slotText.textContent = built.map((i) => syllables[i]).join("");
        nextBtn.disabled = built.length === 0;
      }

      slot.addEventListener("click", () => {
        if (built.length === 0) return;
        built.pop();
        attempts += 1;
        render();
      });
      slot.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          slot.click();
        }
      });
      render();

      nextBtn.addEventListener("click", () => {
        if (built.length === 0) return;
        submitAttempt(item, retryMsg, () => {
          const word = built.map((i) => syllables[i]).join("");
          return { answer: { word, attempts, errors }, correct: word === target };
        });
      });
    },

    // SPEC.md §13.4 — L: tap-to-advance reading aloud. The text is shown
    // with the current word highlighted; each tap (on the text or "Toliau")
    // moves exactly one word on, so there is no skipping ahead. The clock runs
    // from the first tap to the last word, and every word's time is kept.
    // Then the review screen: difficulty rating + optional parent error-marking.
    // Non-scored (like `passage`/`open_schema`): correct is always null.
    read_aloud(container, item) {
      const data = item.data || {};
      const MIN_TAP_GAP_MS = 250; // swallows an accidental double-tap
      const RUSHED_MEDIAN_MS = 500; // median per word: tapped through, not read aloud (stats guard)

      renderReading();

      function renderReading() {
        container.innerHTML = `
          <h2 class="passage-title">${escapeHtml(data.title || "")}</h2>
          <div class="reading-head">
            <span class="reading-progress" aria-hidden="true"></span>
            <label class="plain-toggle"><input type="checkbox" /> Paprastas tekstas</label>
          </div>
          <p class="reading-hint">Skaityk garsiai. Palieski „Pradėti“ ir skaityk pirmą žodį, o paskui palieski po kiekvieno žodžio.</p>
          <div class="reading-text tap-area"></div>
          <button type="button" class="btn" data-primary data-action="advance">Pradėti</button>
        `;
        const textEl = container.querySelector(".reading-text");
        const plainToggle = container.querySelector(".plain-toggle input");
        const progressEl = container.querySelector(".reading-progress");
        const hintEl = container.querySelector(".reading-hint");
        const advanceBtn = container.querySelector('[data-action="advance"]');
        textEl.appendChild(buildReadingText(data.syllables || data.text || ""));
        const tiles = Array.from(textEl.querySelectorAll(".word-tile"));
        const wordCount = tiles.length;
        plainToggle.addEventListener("change", () => {
          textEl.classList.toggle("plain", plainToggle.checked);
        });

        if (wordCount === 0) {
          renderReview([], textEl.cloneNode(true));
          return;
        }

        let current = 0; // index of the highlighted word
        let started = false; // first tap starts the clock
        let wordStartMs = 0;
        let lastTapMs = 0;
        const wordTimes = []; // ms spent on each word, in order

        function mark() {
          tiles.forEach((tile, i) => {
            tile.classList.toggle("current", i === current);
            tile.classList.toggle("read", i < current);
          });
          progressEl.textContent = `${current + 1} / ${wordCount}`;
          if (typeof tiles[current].scrollIntoView === "function") {
            tiles[current].scrollIntoView({ block: "nearest" });
          }
        }

        function advance() {
          if (session.submitting) return;
          const now = Date.now();
          if (now - lastTapMs < MIN_TAP_GAP_MS) return;
          lastTapMs = now;
          if (!started) {
            started = true;
            wordStartMs = now;
            advanceBtn.textContent = "Toliau";
            hintEl.hidden = true;
            return;
          }
          wordTimes.push(now - wordStartMs);
          wordStartMs = now;
          current += 1;
          if (current >= wordCount) {
            renderReview(wordTimes, textEl.cloneNode(true));
            return;
          }
          mark();
        }

        mark();
        textEl.addEventListener("click", advance);
        advanceBtn.addEventListener("click", advance);
        // A held Enter/Space must not repeat-fire the button and run ahead.
        advanceBtn.addEventListener("keydown", (e) => {
          if (e.repeat) e.preventDefault();
        });
      }

      // Splits "Ma-ma vi-rė ko-šę." into word tiles; within each word,
      // syllables alternate between the two brand colors (reset per word).
      function buildReadingText(syllableText) {
        const wrap = el(`<div></div>`);
        syllableText.split(/\s+/).filter(Boolean).forEach((word, wi) => {
          if (wi > 0) wrap.appendChild(document.createTextNode(" "));
          const plain = word.replace(/-/g, "");
          const tile = el(`<span class="word-tile" data-word="${escapeHtml(plain)}"></span>`);
          word.split("-").forEach((syl, si) => {
            const span = el(`<span class="syl ${si % 2 === 0 ? "syl-a" : "syl-b"}"></span>`);
            span.textContent = syl;
            tile.appendChild(span);
          });
          wrap.appendChild(tile);
        });
        return wrap;
      }

      function median(values) {
        if (values.length === 0) return 0;
        const sorted = values.slice().sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      }

      function renderReview(wordTimes, textNode) {
        const wordCount = wordTimes.length;
        const totalMs = wordTimes.reduce((a, b) => a + b, 0);
        const seconds = Math.round(totalMs / 1000);
        const words_per_minute = totalMs > 0 ? Math.round(wordCount / (totalMs / 60000)) : 0;
        // "slow" = more than twice this read's median word time
        const slowCut = 2 * median(wordTimes);
        const slowWords = [];
        const slowIdx = new Set();
        Array.from(textNode.querySelectorAll(".word-tile")).forEach((tile, i) => {
          tile.classList.remove("current", "read");
          if (wordTimes[i] > slowCut) {
            slowIdx.add(i);
            if (!slowWords.includes(tile.dataset.word)) slowWords.push(tile.dataset.word);
          }
        });
        const rushed = wordCount > 0 && median(wordTimes) < RUSHED_MEDIAN_MS;

        container.innerHTML = `
          <div class="reading-text review"></div>
          <label class="parent-toggle"><input type="checkbox" /> Tėvai: pažymėti klaidas</label>
          <p class="prompt">Ar buvo sunku?</p>
          <div class="difficulty-row"></div>
        `;
        container.querySelector(".reading-text").appendChild(textNode);
        const parentToggle = container.querySelector(".parent-toggle input");
        const errorWords = new Set();
        const tiles = Array.from(container.querySelectorAll(".word-tile"));
        tiles.forEach((tile, i) => tile.classList.toggle("slow", slowIdx.has(i)));

        function refreshTiles() {
          tiles.forEach((tile) => {
            if (parentToggle.checked) {
              tile.setAttribute("role", "button");
              tile.setAttribute("tabindex", "0");
              tile.classList.add("taggable");
            } else {
              tile.removeAttribute("role");
              tile.removeAttribute("tabindex");
              tile.classList.remove("taggable");
            }
          });
        }
        parentToggle.addEventListener("change", refreshTiles);
        refreshTiles();

        tiles.forEach((tile) => {
          tile.addEventListener("click", () => {
            if (!parentToggle.checked) return;
            const word = tile.dataset.word;
            const isError = tile.classList.toggle("error");
            if (isError) errorWords.add(word);
            else errorWords.delete(word);
          });
        });

        const row = container.querySelector(".difficulty-row");
        [
          ["lengva", "Lengva"],
          ["vidutiniskai", "Vidutiniškai"],
          ["sunku", "Sunku"],
        ].forEach(([value, label]) => {
          const btn = el(`<button type="button" class="btn btn-secondary difficulty-btn">${label}</button>`);
          btn.addEventListener(
            "click",
            () => {
              if (session.submitting) return;
              finalizeItem(
                item,
                {
                  seconds,
                  word_count: wordCount,
                  words_per_minute,
                  self_rating: value,
                  error_words: Array.from(errorWords),
                },
                null,
                Object.assign({ word_times: wordTimes, slow_words: slowWords }, rushed ? { rushed: true } : {})
              );
              nextItem();
            },
            { once: true }
          );
          row.appendChild(btn);
        });
      }
    },

    // ---- eye / letter training types (SPEC.md §5.4–§5.8) -------------------
    // The pure parts (paths, scheduling, scoring) live in games.js.

    // SPEC.md §5.4 — find every target letter in a grid before the bar runs out.
    letter_hunt(container, item) {
      const d = item.data || {};
      const rows = (d.grid || []).map((r) => Array.from(String(r)));
      const cols = Math.max(1, ...rows.map((r) => r.length));
      const target = String(d.target || "").toLowerCase();
      const seconds = Number(d.seconds) > 0 ? Number(d.seconds) : 30;
      container.innerHTML = `
        <p class="prompt">${escapeHtml(item.prompt || "")}</p>
        <div class="hunt" hidden>
          <div class="hunt-bar" aria-hidden="true"><div class="hunt-bar-fill"></div></div>
          <div class="hunt-grid" role="group" aria-label="Raidžių lentelė"></div>
          <p class="game-result" role="status" hidden></p>
        </div>
        <button type="button" class="btn" data-primary data-action="start">Pradėti</button>
        ${renderHintBlock(item)}
      `;
      wireHint(container, item);
      const hunt = container.querySelector(".hunt");
      const gridEl = container.querySelector(".hunt-grid");
      gridEl.style.setProperty("--cols", cols);
      const fill = container.querySelector(".hunt-bar-fill");
      const resultEl = container.querySelector(".game-result");
      const startBtn = container.querySelector('[data-action="start"]');

      const cells = [];
      rows.forEach((r) =>
        r.forEach((letter) => {
          const btn = el(`<button type="button" class="hunt-cell" aria-pressed="false">${escapeHtml(letter)}</button>`);
          const cell = { btn, isTarget: letter.toLowerCase() === target, found: false };
          cells.push(cell);
          gridEl.appendChild(btn);
        })
      );
      const totalTargets = cells.filter((c) => c.isTarget).length;
      let falseTaps = 0;
      let ended = false;
      let t0 = 0;
      let timer = null;

      const foundCount = () => cells.filter((c) => c.found).length;

      function end() {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        const ms = Math.round(performance.now() - t0);
        const found = foundCount();
        cells.forEach((c) => {
          c.btn.disabled = true;
          if (c.isTarget && !c.found) c.btn.classList.add("missed");
        });
        const out = window.NMPPGames.huntOutcome(found, totalTargets, falseTaps, item.answer && item.answer.count, ms);
        gameFinish(
          container,
          item,
          resultEl,
          `Rasta ${found} iš ${totalTargets}.${falseTaps > 0 ? ` Netikslių palietimų: ${falseTaps}.` : ""}`,
          out.answer,
          out.correct
        );
      }

      cells.forEach((c) =>
        c.btn.addEventListener("click", () => {
          if (ended) return;
          if (c.isTarget) {
            // a tap toggles a target cell (so an accidental tap can be undone)
            c.found = !c.found;
            c.btn.classList.toggle("found", c.found);
            c.btn.setAttribute("aria-pressed", String(c.found));
            if (foundCount() === totalTargets) end();
          } else {
            falseTaps += 1;
            c.btn.classList.remove("shake");
            void c.btn.offsetWidth; // restart the animation on a repeated tap
            c.btn.classList.add("shake");
            setTimeout(() => c.btn.classList.remove("shake"), 400);
          }
        })
      );

      startBtn.addEventListener(
        "click",
        () => {
          startBtn.remove();
          hunt.hidden = false;
          t0 = performance.now();
          // countdown BAR only — no numbers
          fill.style.transition = "none";
          fill.style.width = "100%";
          void fill.offsetWidth;
          requestAnimationFrame(() => {
            fill.style.transition = `width ${seconds}s linear`;
            fill.style.width = "0%";
          });
          timer = setTimeout(end, seconds * 1000);
          if (totalTargets === 0) end();
        },
        { once: true }
      );
    },

    // SPEC.md §5.5 — one letter flashes, then the child picks which it was.
    letter_flash(container, item) {
      const d = item.data || {};
      const options = (d.options || []).slice(0, 2);
      const sequence = d.sequence || [];
      const showMs = Number(d.show_ms) > 0 ? Number(d.show_ms) : 800;
      container.innerHTML = `
        <p class="prompt">${escapeHtml(item.prompt || "")}</p>
        <div class="flash" hidden>
          <div class="flash-stage" aria-hidden="true"><span class="flash-letter"></span></div>
          <div class="flash-options" role="group" aria-label="Kuri raidė blykstelėjo?" hidden></div>
          <p class="flash-progress" aria-hidden="true"></p>
          <p class="game-result" role="status" hidden></p>
        </div>
        <button type="button" class="btn" data-primary data-action="start">Pradėti</button>
        ${renderHintBlock(item)}
      `;
      wireHint(container, item);
      const flash = container.querySelector(".flash");
      const letterEl = container.querySelector(".flash-letter");
      const optionsEl = container.querySelector(".flash-options");
      const progressEl = container.querySelector(".flash-progress");
      const resultEl = container.querySelector(".game-result");
      const startBtn = container.querySelector('[data-action="start"]');
      let pick = null; // resolver for the current trial

      options.forEach((opt) => {
        const b = el(`<button type="button" class="option-btn flash-opt">${escapeHtml(opt)}</button>`);
        b.addEventListener("click", () => pick && pick(opt));
        optionsEl.appendChild(b);
      });

      async function run() {
        const trials = [];
        for (let i = 0; i < sequence.length; i++) {
          if (!container.isConnected) return;
          progressEl.textContent = `${i + 1} / ${sequence.length}`;
          letterEl.textContent = sequence[i];
          await sleep(showMs);
          letterEl.textContent = "";
          optionsEl.hidden = false;
          const shownAt = performance.now();
          const picked = await new Promise((resolve) => {
            pick = resolve;
          });
          pick = null;
          trials.push({ shown: sequence[i], picked, rt_ms: Math.round(performance.now() - shownAt) });
          optionsEl.hidden = true;
          await sleep(300);
        }
        if (!container.isConnected) return;
        const out = window.NMPPGames.flashOutcome(trials);
        progressEl.textContent = "";
        gameFinish(container, item, resultEl, `Atpažinta ${out.right} iš ${trials.length}.`, out.answer, out.correct);
      }

      startBtn.addEventListener(
        "click",
        () => {
          startBtn.remove();
          flash.hidden = false;
          run();
        },
        { once: true }
      );
    },

    // SPEC.md §5.6 — follow a moving dot; tap when it turns red.
    eye_track(container, item) {
      const d = item.data || {};
      const G = window.NMPPGames;
      const path = G.buildPath(d.path);
      const durationS = Number(d.duration_s) > 0 ? Number(d.duration_s) : 40;
      const changes = Number.isFinite(Number(d.changes)) ? Math.max(0, Math.round(Number(d.changes))) : 6;
      const lapS = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 12 : 6; // halved speed
      const RED_MS = 1200;
      container.innerHTML = `
        <p class="prompt">${escapeHtml(item.prompt || "")}</p>
        <div class="eye" hidden>
          <div class="eye-stage">
            <svg viewBox="0 0 ${G.W} ${G.H}" aria-hidden="true" focusable="false">
              <path class="eye-guide" d="${path.d}" fill="none"></path>
              <circle class="eye-ring" r="30" cx="${path.pts[0][0]}" cy="${path.pts[0][1]}" visibility="hidden"></circle>
              <circle class="eye-dot" r="14" cx="${path.pts[0][0]}" cy="${path.pts[0][1]}"></circle>
            </svg>
          </div>
          <p class="eye-note" role="status"></p>
          <p class="game-result" role="status" hidden></p>
        </div>
        <button type="button" class="btn" data-primary data-action="start">Pradėti</button>
        ${renderHintBlock(item)}
      `;
      wireHint(container, item);
      const eye = container.querySelector(".eye");
      const dot = container.querySelector(".eye-dot");
      const ring = container.querySelector(".eye-ring");
      const note = container.querySelector(".eye-note");
      const resultEl = container.querySelector(".game-result");
      const startBtn = container.querySelector('[data-action="start"]');

      startBtn.addEventListener(
        "click",
        () => {
          startBtn.remove();
          eye.hidden = false;
          const t0 = performance.now();
          const onsets = []; // actual red-onset times, ms since start
          const taps = []; // tap times, ms since start
          let running = true;
          let raf = 0;

          // "Galva nejuda!" — once, at the start
          note.textContent = "Galva nejuda!";
          setTimeout(() => {
            if (note.textContent === "Galva nejuda!") note.textContent = "";
          }, 3500);

          // Positions come from the clock (not from frame counting), so a slow
          // frame never changes where the dot is.
          const speed = path.total / lapS;
          function frame() {
            if (!running) return;
            const dist = ((performance.now() - t0) / 1000) * speed;
            const [x, y] = G.positionAt(path, dist);
            dot.setAttribute("cx", x);
            dot.setAttribute("cy", y);
            ring.setAttribute("cx", x);
            ring.setAttribute("cy", y);
            if (!path.closed) {
              // open paths: fade at the right edge, reappear at the left
              const phase = (dist % path.total) / path.total;
              dot.style.opacity = phase < 0.02 ? phase / 0.02 : phase > 0.98 ? (1 - phase) / 0.02 : 1;
            }
            raf = requestAnimationFrame(frame);
          }
          raf = requestAnimationFrame(frame);

          // the red moments run on timers, independent of animation frames
          G.pickChangeTimes(changes, durationS, { redS: RED_MS / 1000 }).forEach((sec) => {
            setTimeout(() => {
              if (!running) return;
              onsets.push(Math.round(performance.now() - t0));
              dot.classList.add("red");
              ring.setAttribute("visibility", "visible");
              setTimeout(() => {
                dot.classList.remove("red");
                ring.setAttribute("visibility", "hidden");
              }, RED_MS);
            }, sec * 1000);
          });

          function onTap(e) {
            if (!running || (e.target.closest && e.target.closest("button"))) return;
            taps.push(Math.round(performance.now() - t0));
          }
          container.addEventListener("pointerdown", onTap);

          setTimeout(() => {
            running = false;
            cancelAnimationFrame(raf);
            container.removeEventListener("pointerdown", onTap);
            dot.classList.remove("red");
            ring.setAttribute("visibility", "hidden");
            note.textContent = "";
            const s = G.scoreEyeTrack(onsets, taps, RED_MS, 350);
            gameFinish(
              container,
              item,
              resultEl,
              `Pastebėta ${s.hits} iš ${onsets.length}.`,
              { hits: s.hits, misses: s.misses, false_taps: s.false_taps, rt_ms: s.rt_ms },
              s.hits >= changes - 1
            );
          }, durationS * 1000);
        },
        { once: true }
      );
    },

    // SPEC.md §5.7 — a table of numbers; tap the one in row r, column c.
    line_find(container, item) {
      const d = item.data || {};
      const rows = d.rows || [];
      const cols = Math.max(1, ...rows.map((r) => r.length));
      container.innerHTML = `
        <p class="prompt">${escapeHtml(item.prompt || "")}</p>
        <div class="line-grid" role="group" aria-label="Skaičių lentelė"></div>
        <button type="button" class="btn" data-primary disabled>Toliau</button>
        <p class="retry-msg" hidden></p>
        ${renderHintBlock(item)}
      `;
      wireHint(container, item);
      const grid = container.querySelector(".line-grid");
      const nextBtn = container.querySelector("[data-primary]");
      const retryMsg = container.querySelector(".retry-msg");
      const t0 = performance.now();
      const cellEls = [];
      let selected = null;
      let revealed = false;

      // no row / column labels: the prompt names the row and the place
      rows.forEach((row, r) => {
        const rowEl = el(`<div class="line-row" role="group" aria-label="Eilutė ${r + 1}"></div>`);
        rowEl.style.setProperty("--cols", cols);
        row.forEach((val, c) => {
          const b = el(`<button type="button" class="line-cell" aria-pressed="false">${escapeHtml(String(val))}</button>`);
          b.addEventListener("click", () => {
            if (revealed) return;
            selected = { r, c };
            cellEls.forEach((x) => {
              const on = x === b;
              x.classList.toggle("selected", on);
              x.setAttribute("aria-pressed", String(on));
            });
            nextBtn.disabled = false;
          });
          cellEls.push(b);
          rowEl.appendChild(b);
        });
        grid.appendChild(rowEl);
      });

      // row / col are 1-based, as the prompt reads them ("5-oje eilutėje 2-ą skaičių")
      const hasPos = Number.isInteger(d.row) && Number.isInteger(d.col);
      const isRight = (r, c) =>
        hasPos ? r === d.row - 1 && c === d.col - 1 : !!item.answer && rows[r][c] === item.answer.value;

      nextBtn.addEventListener("click", () => {
        if (revealed) {
          nextItem();
          return;
        }
        if (!selected) return;
        const { r, c } = selected;
        const ms = Math.round(performance.now() - t0);
        const result = submitScoredAttempt(item, retryMsg, () => ({
          answer: { picked_row: r + 1, picked_col: c + 1, ms },
          correct: isRight(r, c),
        }));
        if (result === "exhausted") {
          revealed = true;
          hideHintOnReveal(container);
          retryMsg.hidden = true;
          cellEls.forEach((b) => (b.disabled = true));
          let ar = hasPos ? d.row - 1 : rows.findIndex((row) => row.includes(item.answer && item.answer.value));
          let ac = hasPos ? d.col - 1 : ar >= 0 ? rows[ar].indexOf(item.answer.value) : -1;
          const shown = ar >= 0 && rows[ar] ? rows[ar][ac] : item.answer && item.answer.value;
          if (ar >= 0 && ac >= 0) {
            const idx = rows.slice(0, ar).reduce((n, row) => n + row.length, 0) + ac;
            if (cellEls[idx]) cellEls[idx].classList.add("answer-cell");
          }
          container.insertAdjacentHTML("beforeend", revealBlock(escapeHtml(String(shown ?? "")), item.hint));
          nextBtn.disabled = false;
        } else if (result === "retry") {
          retryMsg.textContent = "Dar kartą. Vesk pirštu per eilutę."; // overrides the generic maths wording
          selected = null;
          nextBtn.disabled = true;
          cellEls.forEach((b) => {
            b.classList.remove("selected");
            b.setAttribute("aria-pressed", "false");
          });
        }
      });
    },

    // SPEC.md §5.8 — trace a path with a finger. Not scored: only the
    // quality of the stroke is recorded.
    trace(container, item) {
      const d = item.data || {};
      const G = window.NMPPGames;
      const path = G.buildPath(d.path);
      const laps = Number(d.laps) > 0 ? Math.round(Number(d.laps)) : 3;
      container.innerHTML = `
        <p class="prompt">${escapeHtml(item.prompt || "")}</p>
        <div class="trace-stage">
          <svg class="trace-svg" viewBox="0 0 ${G.W} ${G.H}" role="img" aria-label="Figūra, kurią reikia apvesti pirštu">
            <path class="trace-guide" d="${path.d}" fill="none" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"></path>
            <circle class="trace-start" r="11" cx="${path.pts[0][0]}" cy="${path.pts[0][1]}"></circle>
            <g class="trace-strokes"></g>
          </svg>
        </div>
        <p class="trace-status" role="status">Apvesk ${laps} kartus. Pradėk nuo žalio taško.</p>
        <button type="button" class="btn" data-primary data-action="done" disabled>Baigiau</button>
        ${renderHintBlock(item)}
      `;
      wireHint(container, item);
      const svg = container.querySelector(".trace-svg");
      const strokesG = container.querySelector(".trace-strokes");
      const status = container.querySelector(".trace-status");
      const doneBtn = container.querySelector('[data-action="done"]');
      const NS = "http://www.w3.org/2000/svg";
      const N = path.pts.length - 1;

      const devs = []; // deviation of every sample from the guide, in screen px
      let lifted = 0;
      let travelled = 0; // samples moved forward along the path, all strokes together
      let lastIdx = 0;
      let startedAt = 0;
      let current = null; // { poly, pts, pointerId }
      let finished = false;

      function toSvg(e) {
        const r = svg.getBoundingClientRect();
        return { x: ((e.clientX - r.left) * G.W) / r.width, y: ((e.clientY - r.top) * G.H) / r.height, scale: r.width / G.W };
      }

      function sample(e) {
        const p = toSvg(e);
        const prj = G.project(path, p.x, p.y);
        devs.push(prj.dev * p.scale);
        let delta = prj.idx - lastIdx;
        if (delta < -N / 2) delta += N; // wrapped around the loop / back to the start
        if (delta > N / 2) delta -= N;
        if (delta > 0) travelled += delta;
        lastIdx = prj.idx;
        current.pts.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
        current.poly.setAttribute("points", current.pts.join(" "));
      }

      // A lap counts once ~90 % of it has been traced: a finger never starts or
      // ends exactly on the first/last sample of the path.
      function lapsDone() {
        return Math.floor(travelled / (0.9 * N));
      }

      function finish() {
        if (finished) return;
        finished = true;
        const ms = startedAt ? Math.round(performance.now() - startedAt) : 0;
        const stats = G.traceStats(devs, ms, lifted, lapsDone());
        status.textContent = "Puiku!";
        doneBtn.textContent = "Toliau";
        doneBtn.disabled = false;
        doneBtn.addEventListener(
          "click",
          () => {
            if (session.submitting) return;
            doneBtn.disabled = true;
            finalizeItem(item, stats, null); // non-scored: correct is null
            nextItem();
          },
          { once: true }
        );
      }

      svg.addEventListener("pointerdown", (e) => {
        if (finished || current) return;
        e.preventDefault();
        if (!startedAt) startedAt = performance.now();
        const poly = document.createElementNS(NS, "polyline");
        poly.setAttribute("class", "trace-stroke");
        strokesG.appendChild(poly);
        current = { poly, pts: [], pointerId: e.pointerId };
        try {
          svg.setPointerCapture(e.pointerId);
        } catch (err) {
          /* synthetic events have no active pointer to capture */
        }
        lastIdx = G.project(path, toSvg(e).x, toSvg(e).y).idx; // a new stroke does not count as a jump
        sample(e);
      });

      svg.addEventListener("pointermove", (e) => {
        if (!current || e.pointerId !== current.pointerId) return;
        e.preventDefault();
        const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
        (events.length ? events : [e]).forEach(sample);
      });

      function lift(e) {
        if (!current || e.pointerId !== current.pointerId) return;
        current = null;
        lifted += 1;
        doneBtn.disabled = false;
        status.textContent = `Ratų: ${Math.min(lapsDone(), laps)} iš ${laps}`;
        if (lapsDone() >= laps) finish();
      }
      svg.addEventListener("pointerup", lift);
      svg.addEventListener("pointercancel", lift);

      doneBtn.addEventListener("click", () => {
        if (!finished) finish();
      });
    },

    // SPEC.md §13.4 — L: fill-the-gap sentence, same shape/check as `choice`.
    word_gap(container, item) {
      container.innerHTML = `
        <p class="prompt">${escapeHtml(item.data.sentence || item.prompt || "")}</p>
        <div class="choice-list"></div>
        <button type="button" class="btn" data-primary disabled>Toliau</button>
        <p class="retry-msg" hidden></p>
        ${renderHintBlock(item)}
      `;
      attachSpeakToPrompt(container, item.data.sentence || item.prompt || "", "Ištarti sakinį");
      const list = container.querySelector(".choice-list");
      const nextBtn = container.querySelector("[data-primary]");
      const retryMsg = container.querySelector(".retry-msg");
      let selected = null;
      (item.data.options || []).forEach((opt, idx) => {
        const btn = el(`<button type="button" class="option-btn" aria-pressed="false">${escapeHtml(opt)}</button>`);
        btn.addEventListener("click", () => {
          selected = idx;
          Array.from(list.children).forEach((b, i) => {
            b.classList.toggle("selected", i === idx);
            b.setAttribute("aria-pressed", String(i === idx));
          });
          nextBtn.disabled = false;
        });
        list.appendChild(btn);
      });
      wireHint(container, item);

      nextBtn.addEventListener("click", () => {
        if (selected === null) return;
        submitAttempt(item, retryMsg, () => ({
          answer: { index: selected },
          correct: !!(item.answer && selected === item.answer.index),
        }));
      });
    },
  };

  function renderNumericItem(container, item, promptText) {
    container.innerHTML = `
      <p class="prompt">${escapeHtml(promptText)}</p>
      <input type="number" inputmode="numeric" autocomplete="off" aria-label="Atsakymas" />
      <button type="button" class="btn" data-primary disabled>Toliau</button>
      <div class="think-lock" aria-hidden="true"><div class="think-lock-fill"></div></div>
      <p class="retry-msg" hidden></p>
      ${renderHintBlock(item, true)}
    `;
    wireHint(container, item);
    const input = container.querySelector("input");
    const nextBtn = container.querySelector("[data-primary]");
    const retryMsg = container.querySelector(".retry-msg");
    const lockBar = container.querySelector(".think-lock");
    const lockFill = container.querySelector(".think-lock-fill");
    input.focus();

    let locked = true;
    let revealed = false;

    function reapplyLock(ms = THINK_LOCK_MS) {
      locked = true;
      nextBtn.disabled = true;
      startThinkLock(lockFill, () => {
        locked = false;
        nextBtn.disabled = input.value.trim() === "";
      }, ms);
    }

    input.addEventListener("input", () => {
      if (!locked) nextBtn.disabled = input.value.trim() === "";
      if (input.value.trim() !== "") retryMsg.hidden = true;
    });
    reapplyLock(freshItemLockMs());

    // Never record an answer the child did not type: an empty field only
    // nudges, it doesn't consume an attempt (and does nothing while locked).
    function press() {
      if (revealed) {
        afterSolution(item);
        return;
      }
      if (locked) return;
      const raw = input.value.trim();
      if (raw === "") {
        retryMsg.textContent = "Įrašyk atsakymą";
        retryMsg.hidden = false;
        return;
      }
      const result = submitScoredAttempt(item, retryMsg, () => {
        const answer = window.NMPPGames.numberAnswer(raw);
        return { answer, correct: window.NMPPGames.checkAnswer(item, answer) };
      });
      if (result === "exhausted") {
        revealed = true;
        hideHintOnReveal(container);
        lockBar.hidden = true;
        retryMsg.hidden = true;
        input.disabled = true;
        showSolution(container, item, escapeHtml(String(item.answer.value)), nextBtn);
      } else if (result === "retry") {
        input.value = "";
        reapplyLock();
        input.focus();
      }
    }

    nextBtn.addEventListener("click", press);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.repeat) press();
    });
  }

  // ---- treasure chest (SPEC.md §7.4) ---------------------------------------

  // The three rewards are rolled server-side when the set is completed
  // (trainer_record); this screen only picks which of them to open. Nothing
  // here decides or writes a reward — trainer_chest_open() does, and is idempotent.
  const CHEST_KEY = `nmpp:chest:${LEARNER}`;
  const DOW_ACCUSATIVE = ["pirmadienį", "antradienį", "trečiadienį", "ketvirtadienį", "penktadienį", "šeštadienį", "sekmadienį"];

  const CHEST_SVG = `
    <svg viewBox="0 0 200 150" aria-hidden="true" focusable="false">
      <ellipse cx="100" cy="144" rx="82" ry="6" fill="#21242b" opacity="0.12"/>
      <rect x="20" y="70" width="160" height="72" rx="8" fill="#9b6a35" stroke="#21242b" stroke-width="4"/>
      <rect x="22" y="94" width="156" height="9" fill="#6d4720"/>
      <path d="M46 72 V140 M154 72 V140" stroke="#d9a21b" stroke-width="12"/>
      <g class="chest-glow">
        <path d="M52 70 L34 20 M100 70 L100 6 M148 70 L166 20" stroke="#ffd23f" stroke-width="7" stroke-linecap="round"/>
        <ellipse cx="100" cy="71" rx="70" ry="9" fill="#ffe27a"/>
      </g>
      <rect x="87" y="66" width="26" height="28" rx="4" fill="#ffd23f" stroke="#21242b" stroke-width="3"/>
      <circle cx="100" cy="77" r="3.5" fill="#21242b"/>
      <g class="chest-lid">
        <path d="M20 72 V54 Q20 22 100 22 Q180 22 180 54 V72 Z" fill="#b5803f" stroke="#21242b" stroke-width="4" stroke-linejoin="round"/>
        <path d="M46 29 V70 M154 29 V70" stroke="#d9a21b" stroke-width="12"/>
        <path d="M20 72 H180" stroke="#21242b" stroke-width="4"/>
      </g>
    </svg>`;

  function rememberChest(taskSetId) {
    try {
      localStorage.setItem(CHEST_KEY, taskSetId);
    } catch (e) {}
  }

  function forgetChest() {
    try {
      localStorage.removeItem(CHEST_KEY);
    } catch (e) {}
  }

  function pendingChestId() {
    try {
      return localStorage.getItem(CHEST_KEY);
    } catch (e) {
      return null;
    }
  }

  // "Dviguba diena rytoj" — or the weekday, when the next scheduled day is not
  // tomorrow (a Saturday chest points at Monday: there are no Sunday sets).
  function doubleDayText(doubleOn) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(doubleOn || "");
    if (m) {
      const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      const t = new Date();
      t.setDate(t.getDate() + 1);
      const sameDay = d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth() && d.getDate() === t.getDate();
      if (!sameDay) return `Dviguba diena ${DOW_ACCUSATIVE[(d.getDay() + 6) % 7]}`;
    }
    return "Dviguba diena rytoj";
  }

  function chestRewardText(chest) {
    return chest.reward_type === "double" ? doubleDayText(chest.double_on) : `+${chest.reward_stars} ⭐`;
  }

  // Shows the chest and resolves with trainer_chest_open's answer once the child has
  // opened it and pressed "Toliau" — or null if opening failed and they skipped.
  function runChest(taskSetId) {
    return new Promise((resolve) => {
      topbarEl.hidden = true;
      screenEl.innerHTML = `
        <div class="chest-screen">
          <p class="end-title chest-title" tabindex="-1">Rinkis skrynią!</p>
          <div class="chest-art">${CHEST_SVG}</div>
          <div class="chest-picks" role="group" aria-label="Skrynios pasirinkimas">
            <button type="button" class="btn chest-pick" data-pick="1" aria-label="Pasirinkti skrynią 1">1</button>
            <button type="button" class="btn chest-pick" data-pick="2" aria-label="Pasirinkti skrynią 2">2</button>
            <button type="button" class="btn chest-pick" data-pick="3" aria-label="Pasirinkti skrynią 3">3</button>
          </div>
          <p class="chest-reward" role="status" hidden></p>
          <p class="chest-error" role="alert" hidden>Nepavyko atidaryti. Bandyk dar kartą.</p>
          <button type="button" class="btn chest-skip btn-secondary" hidden>Praleisti</button>
          <button type="button" class="btn chest-next" data-primary hidden>Toliau</button>
        </div>
      `;
      const root = screenEl.querySelector(".chest-screen");
      const titleEl = root.querySelector(".chest-title");
      const artEl = root.querySelector(".chest-art");
      const picks = [...root.querySelectorAll(".chest-pick")];
      const rewardEl = root.querySelector(".chest-reward");
      const errorEl = root.querySelector(".chest-error");
      const skipBtn = root.querySelector(".chest-skip");
      const nextBtn = root.querySelector(".chest-next");
      // Not a pick button: a held Enter from the last item must not open it.
      titleEl.focus({ preventScroll: true });

      let busy = false;
      async function pick(btn) {
        if (busy) return;
        busy = true;
        errorEl.hidden = true;
        picks.forEach((b) => (b.disabled = true));
        let chest;
        try {
          const { data, error } = await call("trainer_chest_open", {
            p_set: taskSetId,
            p_pick: Number(btn.dataset.pick),
          });
          if (error) throw error;
          chest = data;
        } catch (e) {
          busy = false;
          picks.forEach((b) => (b.disabled = false));
          errorEl.hidden = false;
          skipBtn.hidden = false;
          return;
        }
        forgetChest();
        btn.classList.add("chosen");
        artEl.classList.add("opening");
        // The lid lifts via CSS; reduced-motion users get the open state at once.
        requestAnimationFrame(() => artEl.classList.add("open"));
        titleEl.textContent = "Atidaryta!";
        rewardEl.textContent = chestRewardText(chest);
        rewardEl.hidden = false;
        skipBtn.hidden = true;
        if (typeof chest.total_stars === "number") updateStarsBadge(chest.total_stars);
        if (chest.reward_type === "double" || chest.reward_stars >= 3) renderConfetti(root);
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        setTimeout(
          () => {
            nextBtn.hidden = false;
            nextBtn.focus({ preventScroll: true });
          },
          reduced ? 0 : 700
        );
        nextBtn.addEventListener("click", () => resolve(chest), { once: true });
      }
      picks.forEach((b) => b.addEventListener("click", () => pick(b)));
      skipBtn.addEventListener("click", () => resolve(null), { once: true });
    });
  }

  // ---- session lifecycle ------------------------------------------------

  // The test mode (SPEC.md §7.5) draws its own screens (test-mode.js) and
  // hands the finished answers back to the same save path as any set.
  // (A stale cached page without test-mode.js still runs normal sets.)
  const testMode = window.NMPPTestMode && window.NMPPTestMode.create({
    screenEl,
    appEl: document.getElementById("app"),
    topbarEl,
    setHeaderInTest,
    saveProgress,
    loadProgress,
    buildPassagePanel,
    attachItemSvg,
    submit(answers, elapsedMs) {
      if (!session || !session.test) return;
      session.answers = answers;
      session.index = session.taskSet.items.length;
      session.sessionStartMs = Date.now() - elapsedMs;
      submitSession();
    },
  });

  function beginSession(taskSet) {
    setHeaderInTest(false);
    if (window.NMPPGames.isTest(taskSet.items)) {
      stopTimer();
      if (!testMode) {
        screenEl.innerHTML = `<p class="empty">Perkrauk puslapį.</p>`;
        return;
      }
      session = { taskSet, index: 0, answers: [], sessionStartMs: Date.now(), itemStartMs: Date.now(), attempt: 0, test: true };
      testMode.start(taskSet);
      return;
    }
    const saved = loadProgress(taskSet.id);
    if (saved) {
      session = {
        taskSet,
        index: saved.index,
        answers: saved.answers,
        sessionStartMs: saved.sessionStartMs,
        itemStartMs: Date.now(),
        attempt: 0,
      };
    } else {
      session = {
        taskSet,
        index: 0,
        answers: [],
        sessionStartMs: Date.now(),
        itemStartMs: Date.now(),
        attempt: 0,
      };
      persistSession();
    }
    startTimer();
    // An item whose answer is already saved is never shown or saved again
    // (§7.3): a reload after it ended moves on, or restarts its similar task.
    const resume = window.NMPPGames.resumePoint(taskSet.items, session.answers, session.index);
    session.index = resume.index;
    if (session.index >= taskSet.items.length) {
      submitSession();
    } else if (resume.stage === "again") {
      renderAgain(taskSet.items[session.index]);
    } else {
      renderCurrentItem();
    }
  }

  async function submitSession() {
    // The last press advances straight into this async save; swap the item
    // out at once so a second tap can't record or submit twice.
    session.submitting = true;
    screenEl.innerHTML = `<p class="loading">Kraunama…</p>`;
    stopTimer();
    updateTopbar();
    const duration_seconds = Math.round((Date.now() - session.sessionStartMs) / 1000);
    session.answers = window.NMPPGames.ownAnswers(session.answers, session.taskSet.items);
    const correct_count = session.answers.filter((a) => a.correct === true).length;
    const total_autochecked = session.answers.filter((a) => a.correct !== null).length;
    const setStars = session.answers.reduce((sum, a) => sum + (a.stars || 0), 0);

    const row = {
      task_set_id: session.taskSet.id,
      answers: session.answers,
      correct_count,
      total_autochecked,
      duration_seconds,
      interrupted: false,
      learner: LEARNER,
    };
    // The answers stay on this device until the server has them: a failed
    // save says so and retries (button, reconnect, next page load). Never
    // show "atlikta" for work that was not saved.
    keepUnsaved(row);
    clearProgress(session.taskSet.id);
    const saved = await insertResult(row);
    if (saved === "auth") {
      renderSignIn("kept");
      return;
    }
    if (saved !== "ok") {
      renderSaveFailed(row, setStars);
      return;
    }
    markSaved(row.task_set_id);
    await finishSaved(correct_count, total_autochecked, setStars);
  }

  function renderSaveFailed(row, setStars) {
    topbarEl.hidden = true;
    screenEl.innerHTML = `
      <div class="card">
        <p class="prompt">Atsakymai dar neišsaugoti.</p>
        <p class="instruction">Patikrink internetą ir paspausk „Bandyti dar kartą“. Atsakymai saugomi šiame įrenginyje, niekas nedingo.</p>
        <button type="button" class="btn" data-primary data-action="retry-save">Bandyti dar kartą</button>
      </div>
    `;
    const btn = screenEl.querySelector('[data-action="retry-save"]');
    let busy = false;
    const retry = async () => {
      if (busy || !btn.isConnected) return;
      busy = true;
      btn.disabled = true;
      btn.textContent = "Saugoma…";
      const saved = await insertResult(row);
      if (saved === "auth") {
        window.removeEventListener("online", retry);
        renderSignIn("kept");
        return;
      }
      if (saved === "ok") {
        window.removeEventListener("online", retry);
        markSaved(row.task_set_id);
        await finishSaved(row.correct_count, row.total_autochecked, setStars);
        return;
      }
      busy = false;
      btn.disabled = false;
      btn.textContent = "Bandyti dar kartą";
    };
    btn.addEventListener("click", retry);
    window.addEventListener("online", retry);
  }

  async function finishSaved(correct_count, total_autochecked, setStars) {
    // Both are bonuses: a failure in either must never block the finish
    // screen. They run in parallel; the results row is already saved.
    const onSaturday = isSaturday(session.taskSet.scheduled_date);
    let [reward, weekly, dayLeft] = await Promise.all([
      (async () => {
        try {
          // The server recomputes everything from the saved results row.
          const { data, error } = await call("trainer_record", { p_set: session.taskSet.id });
          if (error) throw error;
          return data;
        } catch (e) {
          return null;
        }
      })(),
      (async () => {
        if (!onSaturday) return null;
        try {
          const { data, error } = await call("trainer_week_stats", { p_learner: LEARNER });
          if (error) throw error;
          return data;
        } catch (e) {
          return null;
        }
      })(),
      (async () => {
        // How many of this day's sets are still unfinished (null = unknown).
        if (dayTaskSets.length < 2) return 0;
        try {
          const { data, error } = await call("trainer_week_status", { p_learner: LEARNER });
          if (error) throw error;
          const day = (data.days || []).find((d) => d.date === session.taskSet.scheduled_date);
          return day ? Math.max(0, day.total - day.done) : null;
        } catch (e) {
          return null;
        }
      })(),
    ]);
    const leftSets = window.NMPPGames.remainingSets(dayTaskSets, session.taskSet.id, dayLeft, doneLocally());

    // One chest per completed set, shown before the stats. The server rolled
    // it already (chest_ready); a failed/skipped open just leaves it unopened.
    let chest = null;
    if (reward && reward.chest_ready) {
      rememberChest(session.taskSet.id);
      chest = await runChest(session.taskSet.id);
      if (chest && onSaturday) {
        // the week card was fetched before the chest stars existed
        try {
          const { data, error } = await call("trainer_week_stats", { p_learner: LEARNER });
          if (!error && data) weekly = data;
        } catch (e) {}
      }
    }

    // Prefer the server's figure; fall back to the local count offline.
    const shownStars = reward && typeof reward.set_stars === "number" ? reward.set_stars : setStars;
    const isReplay = !!(reward && reward.replay);
    const totalStars = chest && typeof chest.total_stars === "number" ? chest.total_stars : reward && reward.total_stars;
    // A test (§7.5) shows its points instead of the count, and every task below.
    const isTest = window.NMPPGames.isTest(session.taskSet.items);
    const testPts = window.NMPPGames.testPoints(session.answers);

    // Under the character sticker three things and no more (brief LOOK-1,
    // amendment): the title, one big „+N ⭐“ (the set's stars plus the chest's
    // stars) and one quiet score line. The chest line, the total (the header
    // shows it) and the streak line are not on this screen.
    const chestStars = chest && chest.reward_type !== "double" ? Number(chest.reward_stars) || 0 : 0;
    screenEl.innerHTML = `
      <div class="end-screen">
        <p class="end-title">${leftSets.length > 0 ? `${escapeHtml(SUBJECT_LABELS[session.taskSet.subject] || session.taskSet.subject)} — atlikta!` : "Šiandien — atlikta!"}</p>
        <div class="end-stars-wrap">${
          isReplay
            ? `<p class="end-replay">⭐ Šio rinkinio žvaigždutės jau įskaitytos</p>`
            : `<p class="end-stars">+${shownStars + chestStars} ⭐</p>${reward && reward.doubled ? `<p class="end-double">Dviguba diena ×2</p>` : ""}`
        }</div>
        <p class="end-score">${isTest ? escapeHtml(window.NMPPGames.pointsLine(testPts.got, testPts.max)) : `Teisingai: ${correct_count} iš ${total_autochecked}`}</p>
      </div>
    `;
    topbarEl.hidden = true;

    const endScreen = screenEl.querySelector(".end-screen");
    endScreen.insertBefore(stickerEl(sticker("character", "end"), "char"), endScreen.firstChild);
    if (leftSets.length > 0) {
      // Two-subject day: the day is not done until the other set is.
      const next = el(`<div class="next-subject"><p class="end-next">Dar liko:</p></div>`);
      leftSets.forEach((ts) => {
        const label = SUBJECT_LABELS[ts.subject] || ts.subject;
        // No data-primary: a second Enter after the last item must not skip
        // the end screen and start the next set.
        const btn = subjectButton(ts.subject, `${label} →`);
        btn.addEventListener("click", () => beginSession(ts));
        next.appendChild(btn);
      });
      const scoreLine = endScreen.querySelector(".end-score");
      endScreen.insertBefore(next, scoreLine ? scoreLine.nextSibling : null);
    }
    if (shownStars > 0 && !isReplay) renderConfetti(endScreen);

    if (reward) {
      updateStarsBadge(totalStars);
      const newBadges = reward.new_badges || [];
      if (newBadges.length > 0) {
        const badgesWrap = el(`<div class="new-badges"></div>`);
        newBadges.forEach((key) => {
          const b = BADGES[key];
          if (!b) return;
          const band = el(`<p class="new-badge"><span>Naujas ženkliukas: ${escapeHtml(b.label)}!</span></p>`);
          band.insertBefore(stickerEl(sticker("character", "stars"), "badge"), band.firstChild);
          badgesWrap.appendChild(band);
        });
        endScreen.appendChild(badgesWrap);
      }
    }

    if (isTest && testMode) endScreen.appendChild(testMode.resultSection(session.taskSet.items, session.answers));

    const weekCard = buildWeekCard(weekly);
    if (weekCard) endScreen.appendChild(weekCard);

    endScreen.appendChild(stickerCredit());
  }

  // The stickers' licence asks for a visible credit, to Flaticon and to each
  // author, on a page that shows them (planas/stickers/CREDITS.md; the same
  // line is in planas/plan.js).
  function stickerCredit() {
    const link = (name, page) => `<a href="https://www.flaticon.com/${page}" target="_blank" rel="noopener">${name}</a>`;
    const authors = [
      link("Surfsup.Vector", "authors/surfsupvector"),
      link("stickerfolio", "authors/stickerfolio"),
      link("MEDZ", "authors/medz"),
      link("Stickers", "authors/stickers"),
      link("DinosoftLabs", "authors/dinosoftlabs"),
      link("Valueinvestor", "authors/valueinvestor"),
    ];
    const last = authors.pop();
    return el(`<p class="credit">Lipdukų autoriai: ${authors.join(", ")} ir ${last}, ${link("www.flaticon.com", "")}</p>`);
  }

  // Finish screen after a resumed chest: the set's stats were already shown
  // before the reload, so this is just the reward and the way out.
  function renderChestFinish(chest) {
    topbarEl.hidden = true;
    screenEl.innerHTML = `
      <div class="end-screen">
        <p class="end-title">Šiandien — atlikta!</p>
        ${chest ? `<p class="end-stars">${escapeHtml(chestRewardText(chest))}</p>` : ""}
      </div>
    `;
    const endScreen = screenEl.querySelector(".end-screen");
    endScreen.insertBefore(stickerEl(sticker("character", "end"), "char"), endScreen.firstChild);
    endScreen.appendChild(stickerCredit());
  }

  // ---- boot ---------------------------------------------------------------

  function renderEmpty(catchUp) {
    screenEl.innerHTML = `<div class="empty-day">${
      catchUp ? `<p class="empty">Šiai dienai užduočių nėra.</p>` : `<p class="empty">Šiandien užduočių nėra. Laisva diena!</p>`
    }</div>`;
    const box = screenEl.querySelector(".empty-day");
    box.insertBefore(stickerEl(sticker("character", "hello"), "char"), box.firstChild);
  }

  function renderSubjectPicker(taskSets) {
    screenEl.innerHTML = `
      <div class="card">
        <p class="prompt">Šiandien du dalykai. Nuo ko pradėsi?</p>
        <div class="subject-list"></div>
      </div>
    `;
    const list = screenEl.querySelector(".subject-list");
    taskSets.forEach((ts) => {
      const label = SUBJECT_LABELS[ts.subject] || ts.subject;
      const btn = subjectButton(ts.subject, label);
      btn.addEventListener("click", () => beginSession(ts));
      list.appendChild(btn);
    });
  }

  async function loadStarsBadge() {
    try {
      const { data, error } = await call("trainer_stars", { p_learner: LEARNER });
      if (error) throw error;
      updateStarsBadge(data.total_stars);
    } catch (e) {
      /* badge just won't show a number yet — non-critical */
    }
  }

  async function init() {
    if (!deviceToken()) {
      renderSignIn("first");
      return;
    }
    loadStarsBadge();
    preloadRewardStickers();
    const today = todayStr();
    const wanted = requestedDate();
    const day = wanted || today;
    // Catch-up = a past date. Today's own in-progress session / pending chest
    // belong to a different set, so the housekeeping below must leave them be.
    const catchUp = day < today;
    if (catchUp) {
      const banner = el(`<p id="catchup-banner" role="note">Praleista diena: ${day}</p>`);
      headerEl.after(banner);
    }
    let taskSets = [];
    try {
      const [{ data, error }] = await Promise.all([
        call("trainer_sets", { p_learner: LEARNER, p_day: day }),
        initTTS().then((v) => (ttsVoice = v)),
      ]);
      if (error && error.auth) {
        renderSignIn("again");
        return;
      }
      if (error) throw error;
      taskSets = data.sets || [];
    } catch (e) {
      screenEl.innerHTML = `<p class="empty">Nepavyko įkelti užduočių. Patikrink interneto ryšį.</p>`;
      return;
    }

    dayTaskSets = taskSets;
    await flushUnsavedResults();
    const unsaved = unsavedRowFor(taskSets);
    if (unsaved) {
      const { taskSet, row } = unsaved;
      session = {
        taskSet,
        index: taskSet.items.length,
        answers: row.answers || [],
        sessionStartMs: Date.now() - (row.duration_seconds || 0) * 1000,
        itemStartMs: Date.now(),
        attempt: 0,
        submitting: true,
        test: window.NMPPGames.isTest(taskSet.items),
      };
      renderSaveFailed(row, session.answers.reduce((sum, a) => sum + (a.stars || 0), 0));
      return;
    }
    if (!catchUp) await flushAbandonedSessions(new Set(taskSets.map((t) => t.id)));

    // A chest that was rolled but not opened yet (reload on the chest screen):
    // show the same chest again — its contents were fixed at completion.
    const pendingId = pendingChestId();
    if (pendingId) {
      if (!taskSets.some((t) => t.id === pendingId)) {
        if (!catchUp && taskSets.length > 0) forgetChest(); // never on an empty/failed list
      } else {
        let ready = null;
        try {
          const { data, error } = await call("trainer_chest_ready", { p_set: pendingId });
          if (error) throw error;
          ready = data.ready === true;
        } catch (e) {
          /* offline: keep the marker and carry on as normal */
        }
        if (ready === false) forgetChest();
        if (ready) {
          const chest = await runChest(pendingId);
          renderChestFinish(chest);
          return;
        }
      }
    }

    if (taskSets.length === 0) {
      renderEmpty(catchUp);
    } else if (taskSets.length === 1) {
      beginSession(taskSets[0]);
    } else {
      // ?subject= (the timetable's per-subject button) skips the picker.
      const wantedSubject = new URLSearchParams(location.search).get("subject");
      const direct = wantedSubject && taskSets.find((t) => t.subject === wantedSubject);
      if (direct) beginSession(direct);
      else renderSubjectPicker(taskSets);
    }
  }

  init();
})();
