// Walks the trainer's screens in a real browser: headless Chrome, driven over its
// debugging protocol; nothing to install, nothing published. The two pages are
// opened as they are, from a small server on this computer; the one library
// (the database's) is answered by the stand-in below, with made-up sets and
// rewards. Fails on the first thing that is not as it should be, on any error a
// page reports, and on any address a page asks for that is not this server or
// the fonts'.
//
//   node tests/look.walk.mjs [folder for the pictures]
//
// CHROME = the browser's path, when it is not found by itself. Needs Node 22+.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LIBRARY = /supabase-js@[\d.]+\/dist\/umd\/supabase\.js$/;
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
// app.js's own list of what it can draw
const TYPES = [...fs.readFileSync(path.join(root, "app.js"), "utf8").matchAll(/^    (\w+)\(container, item\) \{/gm)].map((m) => m[1]);

// ---- made-up sets ----------------------------------------------------------------

const RECT =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120"><rect x="20" y="15" width="140" height="70" fill="#eef3ff" stroke="#335" stroke-width="2"/>' +
  '<text x="90" y="106" font-size="15" text-anchor="middle">9 cm</text><text x="182" y="55" font-size="15" text-anchor="middle">4 cm</text></svg>';
const STORY =
  "Ant kalno prie ežero stovėjo senas žibintas. Kiekvieną vakarą Rokas jį uždegdavo, kad žvejai rastų kelią namo.\n\n" +
  "Vieną rudens vakarą pakilo rūkas ir šviesos nebesimatė. Rokas paėmė varpą ir ėmė skambinti. Žvejai išgirdo garsą ir parplaukė.";

const RULE = { id: "rule", type: "open_schema", prompt: "Stačiakampio perimetras yra visų keturių kraštinių suma.", data: { instruction: "Perskaityk taisyklę. Ją rasi ir prie kitų užduočių." } };
const ITEMS = [
  RULE,
  { id: "quick", type: "quick_math", prompt: "8 × 7", data: { expr: "8 × 7" }, answer: { value: 56 } },
  { id: "number", type: "number_input", prompt: "Koks stačiakampio perimetras centimetrais?", data: { svg: RECT, svg_alt: "Stačiakampis, kurio kraštinės 9 cm ir 4 cm." }, answer: { value: 26 }, hint: "Sudėk visas keturias kraštines.", steps: ["9 + 4 = 13", "13 · 2 = 26"] },
  { id: "choice", type: "choice", prompt: "Kiek minučių yra pusantros valandos?", data: { options: ["60", "75", "90", "150"] }, answer: { index: 2 }, hint: "Valanda yra 60 minučių, pusė valandos yra 30 minučių." },
  { id: "compare", type: "compare", prompt: "", data: { left: 4308, right: 4380 }, answer: { sign: "<" } },
  { id: "match", type: "match", prompt: "Sujunk veiksmą su atsakymu", data: { left: ["6 · 4", "3 · 9", "40 : 5"], right: ["27", "8", "24"] }, answer: { pairs: [[0, 2], [1, 0], [2, 1]] } },
  { id: "schema", type: "open_schema", prompt: "Saulė turėjo 32 lipdukus ir 7 atidavė Benui. Kiek lipdukų jai liko?", data: { instruction: "Nupiešk schemą sąsiuvinyje." }, answer: { value: 25 }, hint: "32 − 7 = 25" },
  { id: "story", type: "passage", data: { title: "Žibintas ant kalno", text: STORY } },
  { id: "about", type: "choice", passage_ref: "story", prompt: "Kodėl Rokas ėmė skambinti varpu?", data: { options: ["Prasidėjo šventė", "Per rūką nesimatė šviesos", "Žibintas sudužo", "Norėjo pažadinti kaimą"] }, answer: { index: 1 } },
  { id: "word", type: "syllable_build", prompt: "Sudėk žodį", data: { syllables: ["ža", "lės", "vė"], target: "vėžalės" }, answer: { word: "vėžalės" } },
  { id: "gap", type: "word_gap", prompt: "Įrašyk žodį", data: { sentence: "Rugilė padėjo knygą ant ___.", options: ["stalo", "stalas", "stalą"] }, answer: { index: 0 } },
  { id: "table", type: "line_find", prompt: "Paliesk trečią skaičių antroje eilutėje.", data: { rows: [[21, 36, 73, 58, 94], [12, 63, 35, 71, 28], [44, 19, 52, 97, 60]], row: 2, col: 3 }, answer: { value: 35 } },
  { id: "hunt", type: "letter_hunt", prompt: "Surask visas raides „s“", data: { grid: ["aosavm", "somasv", "vaseom"], target: "s", seconds: 30 }, answer: { count: 4 } },
  { id: "flash", type: "letter_flash", prompt: "Kokią raidę matei?", data: { options: ["m", "v"], sequence: ["m", "v"], show_ms: 400 }, answer: { sequence: ["m", "v"] } },
  { id: "eyes", type: "eye_track", prompt: "Akys seka tašką. Galva nejuda!", data: { path: "infinity", duration_s: 3, changes: 0 }, answer: { hits: 0 } },
  { id: "line", type: "trace", prompt: "Apvesk pirštu figūrą, lėtai", data: { path: "wave", laps: 2 }, answer: null },
  { id: "sheet", type: "printable", prompt: "Atsispausdink lapą ir atlik jį pieštuku.", data: { title: "Darbo lapas", url: "https://example.com/lapas.html", week_note: "Šis lapas yra visai savaitei." } },
  { id: "aloud", type: "read_aloud", data: { title: "Laivelis", text: "Tomas plukdė laivelį.", syllables: "To-mas pluk-dė lai-ve-lį." } },
  { id: "sentence", type: "sentence_read", data: { sentences: [{ lines: ["Lapė norėjo", "obuolio."] }], check: { kind: "options", question: "Ko norėjo lapė?", options: ["Grybo", "Obuolio", "Riešuto"] } }, answer: { index: 1 } },
];
// L's reading session, a set nobody has: SPEC.md §13.8
const READING = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/l-reading-sample.json"), "utf8"));
const item = (id, more) => ({ ...ITEMS.find((i) => i.id === id), ...more });
const TWO = { id: "two", type: "choice", prompt: "Kuris skaičius didesnis?", data: { options: ["708", "780"] }, answer: { index: 1 }, hint: "Lygink dešimtis: 8 daugiau už 0." };
const sums = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, type: "number_input", prompt: `${12 + i} + ${7 * i + 5} = ?`, data: {}, answer: { value: 17 + 8 * i }, hint: "Sudėk dešimtis, tada vienetus." }));
const TEST = [
  { id: "t0", type: "test_start", prompt: "Bandomasis testas", data: { minutes: 45, text: "Perskaityk tekstą ir atsakyk į klausimus.\n\nGali grįžti prie bet kurios užduoties." } },
  item("story"),
  { ...item("about"), id: "t1", points: 2 },
  { ...item("number"), id: "t2", points: 2 },
  { ...item("compare"), id: "t3", points: 1 },
  { ...item("match"), id: "t4", points: 1 },
];
// the day of a set: a Wednesday, or a Saturday, when the week card comes
const set = (id, subject, items, saturday) => ({ id, subject, scheduled_date: saturday ? "2026-12-19" : "2026-12-16", items });
const ENDING = { set_stars: 4, total_stars: 1250, chest_ready: false, new_badges: [], doubled: false, replay: false };
const WEEK = { total_items: 84, accuracy_pct: 88, best_day: { dow: 3 }, avg_seconds_per_item: 34, stars_earned: 146, by_type: [{ type: "number_input", accuracy_pct: 91 }, { type: "choice", accuracy_pct: 84 }, { type: "match", accuracy_pct: 80 }], by_day: [16, 14, 18, 12, 15, 9].map((total, i) => ({ dow: i + 1, total })) };

// Runs in the page before anything of its own: the device's token (made up), and in
// place of the library the answers of `scene`. The waits of 6 s are 0.3 s here,
// except in a scene that asks for the real ones.
function standIn(scene) {
  if (location.protocol !== "http:") return;
  if (scene.signedOut) localStorage.removeItem("plan:token");
  else localStorage.setItem("plan:token", "ab".repeat(24));
  const real = window.setTimeout.bind(window);
  if (!scene.waits) window.setTimeout = (run, ms, ...more) => real(run, ms === 6000 ? 300 : ms, ...more);
  const calls = (window.walkCalls = []);
  // a computer without a Lithuanian voice shows no listen button
  if (scene.voice) speechSynthesis.getVoices = () => [{ lang: "lt-LT", name: "voice" }];
  let failures = scene.failures || 0;
  const answers = {
    trainer_sets: () => ({ sets: scene.sets || [] }),
    trainer_stars: () => ({ total_stars: 1228 }),
    trainer_save: () => (failures-- > 0 ? null : { ok: true }),
    trainer_record: () => ({ ...scene.ending }),
    trainer_week_stats: () => scene.week,
    trainer_week_status: () => ({ days: [{ date: scene.sets[0].scheduled_date, total: scene.sets.length, done: calls.filter((c) => c.fn === "trainer_save").length }] }),
    trainer_chest_ready: () => ({ ready: true }),
    trainer_chest_open: () => ({ reward_type: "stars", reward_stars: 5, total_stars: 1255 }),
  };
  window.supabase = {
    createClient: () => ({
      rpc: async (fn, args) => {
        calls.push({ fn, args });
        const data = answers[fn]();
        return data ? { data, error: null } : { data: null, error: { code: "offline" } };
      },
    }),
  };
}

// ---- the server and the browser --------------------------------------------------

const KIND = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".txt": "text/plain" };
const server = http.createServer((req, res) => {
  let where = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (where === "/favicon.ico") return res.writeHead(204).end();
  // where „Baigti“ and „Įvesti kodą“ lead: not this walk's page
  if (where === "/planas/") return res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>dienos planas</title>");
  if (where === "/config.js") where = "/config.example.js";
  if (where.endsWith("/")) where += "index.html";
  const file = path.join(root, where);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": `${KIND[path.extname(file)]}; charset=utf-8`, "cache-control": "no-store" }).end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const AT = `http://127.0.0.1:${server.address().port}`;

const chrome = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => fs.existsSync(p));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "walk-"));
const browser = spawn(chrome, ["--headless=new", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const wsUrl = await new Promise((resolve) => {
  let text = "";
  browser.stderr.on("data", (d) => {
    const m = /ws:\/\/\S+/.exec((text += d));
    if (m) resolve(m[0]);
  });
});
const ws = new WebSocket(wsUrl);
await new Promise((r) => (ws.onopen = r));
let ids = 0;
const waiting = new Map();
const problems = [];
const send = (method, params = {}, sessionId) =>
  new Promise((ok, no) => {
    waiting.set(++ids, { ok, no });
    ws.send(JSON.stringify({ id: ids, method, params, sessionId }));
  });
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) {
    const { ok, no } = waiting.get(m.id);
    return m.error ? no(new Error(m.error.message)) : ok(m.result);
  }
  const p = m.params;
  if (m.method === "Runtime.exceptionThrown") problems.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
  else if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(p.type)) problems.push(p.args.map((a) => a.value).join(" "));
  else if (m.method === "Log.entryAdded" && p.entry.level === "error" && !LIBRARY.test(p.entry.url || "")) problems.push(`${p.entry.text} ${p.entry.url || ""}`);
  else if (m.method === "Fetch.requestPaused") {
    const { url } = p.request;
    if (url.startsWith(AT) || FONTS.test(url)) return send("Fetch.continueRequest", { requestId: p.requestId }, m.sessionId).catch(() => {});
    if (!LIBRARY.test(url)) problems.push(`asked for ${url}`);
    // the stand-in is already in the page; the library itself never comes
    send("Fetch.failRequest", { requestId: p.requestId, errorReason: "BlockedByClient" }, m.sessionId).catch(() => {});
  }
};

// run in the page: points along every shape of the chest, against the picture's box
function chestPast() {
  const svg = document.querySelector(".chest-art svg");
  const box = getComputedStyle(svg); // clientHeight is rounded
  let past = -Infinity;
  for (const shape of svg.querySelectorAll("path, rect, ellipse, circle")) {
    const m = shape.getCTM();
    const css = getComputedStyle(shape);
    const half = css.stroke === "none" ? 0 : (parseFloat(css.strokeWidth) / 2) * Math.hypot(m.a, m.b);
    const length = shape.getTotalLength();
    for (let i = 0; i <= 200; i++) {
      const { x, y } = shape.getPointAtLength((length * i) / 200).matrixTransform(m);
      past = Math.max(past, half - x, half - y, x + half - parseFloat(box.width), y + half - parseFloat(box.height));
    }
  }
  return past;
}

// ---- one child's page ------------------------------------------------------------

const PAGES = {
  h: { address: "/", size: [1280, 800], animal: "penguin.svg", retry: "Dar kartą. Skaičiuok sąsiuvinyje." },
  l: { address: "/l/uzduotys/", size: [820, 1180], animal: "flamingo.svg", retry: "Dar kartą. Skaičiuok ant lapo." },
};
let pictures = 0;

async function page(who) {
  const { address, size, animal, retry } = PAGES[who];
  const { browserContextId } = await send("Target.createBrowserContext");
  const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const s = (method, params) => send(method, params, sessionId);
  let view = size;
  for (const d of ["Page", "Runtime", "Log"]) await s(d + ".enable");
  await s("Fetch.enable", {});
  await s("Emulation.setDeviceMetricsOverride", { width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false });
  let script = null;

  const js = async (expression) => {
    const r = await s("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const p = {
    js, retry,
    async until(test) {
      for (let i = 0; i < 160; i++) {
        if (await js(`!!(${test})`).catch(() => false)) return;
        await sleep(50);
      }
      throw new Error(`${who}: never: ${test}\non the screen: ${await js("document.body.innerText")}`);
    },
    // opens the child's page in `scene`; `kept`: with what the last scene left on the device
    async open(scene, kept) {
      if (!kept) await send("Storage.clearDataForOrigin", { origin: AT, storageTypes: "local_storage" }, sessionId);
      if (script) await s("Page.removeScriptToEvaluateOnNewDocument", { identifier: script });
      script = (await s("Page.addScriptToEvaluateOnNewDocument", { source: `(${standIn})(${JSON.stringify({ ending: ENDING, week: null, ...scene })})` })).identifier;
      await s("Page.navigate", { url: "about:blank" });
      await s("Page.navigate", { url: AT + address });
      await p.until("document.readyState === 'complete' && document.querySelector('#screen') && !document.querySelector('.loading')");
    },
    // one press of a visible, open button with this text
    async press(text) {
      const find = `[...document.querySelectorAll("button")].find((b) => b.offsetParent && !b.disabled && b.textContent.trim() === ${JSON.stringify(text)})`;
      await p.until(find);
      await js(`${find}.click()`);
    },
    async tap(selector, n = 0) {
      const find = `[...document.querySelectorAll(${JSON.stringify(selector)})].filter((b) => b.offsetParent)[${n}]`;
      await p.until(`${find} && !${find}.disabled`);
      await js(`${find}.click()`);
    },
    // a real press of the mouse: the browser itself decides about the focus ring
    async click(selector, n = 0) {
      const at = await js(`(() => { const r = document.querySelectorAll(${JSON.stringify(selector)})[${n}].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await s("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    },
    async size(width, height) {
      view = [width, height];
      await s("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await js("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
    },
    // how far the chest's drawing, its lines' width included, goes past its own box, in px
    async chestWhole() {
      const past = await js(`(${chestPast})()`);
      assert.ok(past < 0.01, `${view}: the chest is outside its picture by ${past}`);
    },
    // the same, measured in every frame while the lid turns
    watchChest: () => js(`(() => { const past = ${chestPast}; window.chestWorst = -Infinity; (function look() { if (!document.querySelector(".chest-art")) return; window.chestWorst = Math.max(window.chestWorst, past()); requestAnimationFrame(look); })(); })()`),
    async chestOpen() {
      const got = await js(`(() => {
        const css = (q) => getComputedStyle(document.querySelector(q)), picks = [...document.querySelectorAll(".chest-pick")], line = css(".chest-reward"), title = css(".chest-title"), next = document.querySelector(".chest-next");
        const inMotion = window.chestWorst < 0.01 || window.chestWorst; // the floor's shadow touches the edge exactly
        return {
          title: document.querySelector(".chest-title").textContent, reward: document.querySelector(".chest-reward").textContent,
          line: [line.color === title.color, line.fontSize === title.fontSize, line.fontWeight],
          rings: [...picks, next].map((b) => getComputedStyle(b).outlineStyle), faded: picks.map((b) => getComputedStyle(b).opacity), shut: picks.every((b) => b.disabled),
          focus: document.activeElement.className, main: next.matches("[data-primary]") && !next.disabled, inMotion,
        };
      })()`);
      assert.deepEqual(got, { title: "Atidaryta", reward: "⭐ +5", line: [true, true, "500"], rings: Array(4).fill("none"), faded: ["0.45", "1", "0.45"], shut: true, focus: "end-title chest-title", main: true, inMotion: true });
      await p.chestWhole();
    },
    // the item's own button, once it is open
    go: () => p.tap("#screen [data-primary]"),
    type: (v) => js(`(() => { const i = document.querySelector("#screen input"); i.value = "${v}"; i.dispatchEvent(new Event("input", { bubbles: true })); })()`),
    async drag(points) {
      const at = await js(`(() => { const r = document.querySelector(".trace-svg").getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
      const mouse = (type, [x, y]) => s("Input.dispatchMouseEvent", { type, x: at[0] + x * at[2], y: at[1] + y * at[3], button: "left", buttons: 1, clickCount: 1 });
      await mouse("mousePressed", points[0]);
      for (const point of points.slice(1)) await mouse("mouseMoved", point);
      await mouse("mouseReleased", points.at(-1));
    },
    async enter(held) {
      for (let i = 0; i < (held ? 5 : 1); i++) await s("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", autoRepeat: held });
      await s("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    },
    sees: (text) => p.until(`document.body.innerText.includes(${JSON.stringify(text)})`),
    // what holds on every screen: one main button at most, buttons with words only, no
    // sticker, nothing wider than the page, no letter heavier than 600, both typefaces
    async holds() {
      const got = await js(`(async () => {
        await document.fonts.ready;
        const seen = [...document.querySelectorAll("body *")].filter((e) => e.offsetParent);
        const style = (e) => getComputedStyle(e);
        const buttons = seen.filter((e) => e.matches(".btn"));
        const probe = document.body.appendChild(document.createElement("i"));
        probe.style.background = "var(--accent)";
        const fill = style(probe).backgroundColor;
        probe.remove();
        const face = (e) => style(e).fontFamily.split(",")[0].replace(/"/g, "");
        return {
          mains: buttons.filter((b) => style(b).backgroundColor === fill && !b.matches(".chest-pick")).length,
          drawn: buttons.filter((b) => b.children.length || /[→←]/.test(b.textContent)).length,
          square: buttons.every((b) => style(b).borderRadius === "16px"),
          stickers: document.querySelectorAll('.stk, [src*="stickers"]').length,
          wide: document.documentElement.scrollWidth - innerWidth,
          heavy: seen.filter((e) => +style(e).fontWeight > 600 || +style(e).fontWeight < 400).length,
          task: seen.filter((e) => e.matches(".prompt, .option-btn, .passage-body") && face(e) !== "Atkinson Hyperlegible Next").length,
          ui: face(document.body),
          ring: document.activeElement.matches('[tabindex="-1"]') && style(document.activeElement).outlineStyle !== "none",
        };
      })()`);
      assert.ok(got.mains <= 1, `main buttons: ${got.mains}`);
      assert.ok(got.wide <= 0, `wider than the page by ${got.wide}`);
      assert.deepEqual([got.drawn, got.square, got.stickers, got.heavy, got.task, got.ui, got.ring], [0, true, 0, 0, 0, "Figtree", false]);
    },
    // the whole page as a picture; `now`: at once, before a band fades
    async shot(name, now) {
      if (!now) {
        await p.until(`document.getElementById("praise-toast").hidden`); // the last answer's band
        await p.holds();
      }
      pictures += 1;
      if (!shots) return;
      const height = await js("Math.max(innerHeight, document.documentElement.scrollHeight)");
      const { data } = await s("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: view[0], height: now ? view[1] : height, scale: 1 } });
      fs.mkdirSync(shots, { recursive: true });
      fs.writeFileSync(path.join(shots, `${who}-${name}.png`), Buffer.from(data, "base64"));
    },
    async sky(where) {
      const pic = `document.querySelector(${JSON.stringify(where + " .sky .animal")})`;
      await p.until(`${pic} && ${pic}.complete && ${pic}.naturalWidth > 0`);
      assert.ok((await js(`${pic}.src`)).endsWith(`/look/animals/${animal}`));
      assert.equal(await js(`document.querySelectorAll(".animal").length`), 1);
    },
    // a wrong try with another one left: the answer is red, one line under it, no ring
    async wrongTry(line, ...answer) {
      const got = await js(`(() => {
        const RED = "rgb(192, 57, 43)", SOFT = "rgb(253, 236, 234)", is = (e) => getComputedStyle(e).borderTopColor === RED && getComputedStyle(e).backgroundColor === SOFT;
        const parts = [...document.querySelectorAll("#screen input, #screen .option-btn, #screen .line-cell, #screen .paired-tile, #screen .word-slot")];
        const line = document.querySelector("#screen .try-wrong");
        const button = document.querySelector("#screen [data-primary]");
        return {
          line: line && line.innerText, word: line && getComputedStyle(line.firstChild).color === RED,
          rings: document.querySelectorAll("#screen .result-sign").length,
          red: parts.filter(is).map((e) => e.value || (e.querySelector(".pair-badge") ? e.lastChild.textContent : e.textContent.trim())),
          shut: button.disabled,
        };
      })()`);
      assert.deepEqual(got, { line: `Neteisingai. ${line}`, word: true, rings: 0, red: answer, shut: true });
    },
    // no try left: the marked answer, the solution without an edge, then the button
    async wrongLast(given, panel) {
      await p.until(`document.querySelector("#screen .marked")`);
      const got = await js(`(() => {
        const mark = document.querySelector("#screen .marked"), box = document.querySelector("#screen .result-solution"), button = document.querySelector("#screen [data-primary]");
        const above = (a, b) => a.getBoundingClientRect().bottom <= b.getBoundingClientRect().top;
        return {
          sign: mark.querySelector(".result-sign").textContent,
          given: mark.querySelector(".marked-given")?.textContent ?? null, word: mark.querySelector(".result-word").textContent,
          panel: box && [...box.children].map((c) => c.className), edge: box && getComputedStyle(box).borderTopWidth,
          order: [mark, box, button].filter(Boolean).every((e, i, all) => !i || above(all[i - 1], e)),
          red: document.querySelectorAll("#screen .try-wrong, #screen .is-wrong").length,
        };
      })()`);
      assert.deepEqual(got, { sign: "✕", given, word: "neteisingai", panel, edge: panel && "0px", order: true, red: 0 });
    },
    // the end of a set; `marks` is a letter a task: r right, w wrong, e no answer
    async end(title, buttons, marks, stars) {
      await p.until(`document.querySelector(".end-title") && document.querySelector(".end-score")`);
      const right = [...marks].filter((m) => m === "r").length;
      const got = await js(`(() => {
        const box = document.querySelector(".end-screen"), text = (q) => [...box.querySelectorAll(q)].map((e) => e.textContent);
        return {
          title: text(".end-title")[0], score: text(".end-score")[0], stars: text(".end-later"), buttons: text(".btn"),
          second: [...box.querySelectorAll(".btn")].map((b) => b.classList.contains("btn-secondary")),
          circles: [...box.querySelectorAll(".nums i")].map((i) => (i.className === "right" ? "r" : "-")).join(""),
          words: text(".result-word").join(), focus: document.activeElement.className, primary: box.querySelectorAll("[data-primary]").length,
          order: [".sky", ".end-title", ".end-score", ".result-circles", ".end-later", ".btn", ".end-answers", ".new-badges", ".week-card", ".credit"].map((q) => box.querySelector(q)).filter(Boolean).every((e, i, all) => !i || all[i - 1].getBoundingClientRect().bottom <= e.getBoundingClientRect().top),
          credit: box.querySelector(".credit a").getAttribute("href"),
        };
      })()`);
      assert.equal(got.title, title);
      assert.match(got.score, new RegExp(`^Teisingai atlikai ${right} užduo(tį|tis|čių) iš ${marks.length}\\.$`));
      assert.deepEqual(got.stars, stars);
      assert.deepEqual([got.buttons, got.second], [buttons, buttons.map((_, i) => i > 0)]);
      assert.equal(got.circles, marks.replace(/[^r]/g, "-"));
      assert.equal(got.words, [...marks].map((m) => ({ r: "teisingai", w: "neteisingai", e: "neatsakyta" })[m]).join());
      assert.deepEqual([got.focus, got.primary, got.order, got.credit], ["end-title", 0, true, `${AT}/look/animals/LICENSE.txt`]);
      await p.sky(".end-screen");
      await sleep(shots ? 1600 : 0); // the confetti falls
    },
    calls: (fn) => js(`window.walkCalls.filter((c) => c.fn === "${fn}").map((c) => c.args)`),
    // what the child does to give the answer `v` of this type
    give: async (it, v) => {
      if (["quick_math", "number_input", "open_schema"].includes(it.type)) await p.type(v);
      else if (it.type === "choice" || it.type === "word_gap") await p.tap("#screen .option-btn", v);
      else if (it.type === "compare") await p.tap("#screen .compare-btn", ["<", ">", "="].indexOf(v) < 0 ? 0 : await js(`[...document.querySelectorAll("#screen .compare-btn")].findIndex((b) => b.textContent === "${v}")`));
      else if (it.type === "match") {
        for (const [l, r] of v) {
          await p.press(it.data.left[l]);
          await p.press(it.data.right[r]);
        }
      } else if (it.type === "syllable_build") for (const part of v) await p.press(part);
      else if (it.type === "line_find") await p.tap("#screen .line-cell", v);
    },
    leave: () => send("Target.disposeBrowserContext", { browserContextId }),
  };
  return p;
}

const RIGHT = { quick: 56, number: 26, choice: 2, compare: "<", match: [[0, 2], [1, 0], [2, 1]], schema: 25, about: 1, word: ["vė", "ža", "lės"], gap: 0, table: 7, two: 1 };
const WAVE = Array.from({ length: 121 }, (_, i) => i);

// ---- the walk --------------------------------------------------------------------

async function everyType(p, who) {
  assert.deepEqual([...new Set(ITEMS.map((i) => i.type))].sort(), TYPES.slice().sort(), "the made-up set has every type app.js draws");
  await p.open({ sets: [set("all", "matematika", ITEMS)], voice: true });
  const tasks = ITEMS.filter((i) => !["passage", "printable", "read_aloud", "trace"].includes(i.type) && i !== RULE);
  for (const it of ITEMS) {
    const no = tasks.indexOf(it) + 1;
    await p.until(`document.getElementById("progress-label").textContent === ${JSON.stringify(no ? `${no} užduotis iš ${tasks.length}` : "")} && document.querySelector("#screen .card")`);
    const name = `type-${it.type}${it.id === "schema" ? "-number" : it.id === "about" ? "-with-story" : ""}`;
    if (it.id === "quick") await p.until(`/^Laikas \\d+:\\d\\d$/.test(document.getElementById("timer").textContent)`);
    if (it.id === "about") assert.ok(await p.js(`!document.querySelector(".passage-body").hidden`));
    // the listen button: on L's page only, at a question with options and at every syllable
    const listen = who === "l" ? { choice: 1, word_gap: 1, syllable_build: 3 }[it.type] || 0 : 0;
    assert.equal(await p.js(`document.querySelectorAll("#screen .speak-btn").length`), listen, it.id);
    if (["letter_hunt", "letter_flash", "eye_track"].includes(it.type)) await p.press("Pradėti");
    if (it.type === "letter_flash") await p.until(`document.querySelector(".flash-opt")?.offsetParent`);
    if (it.type === "trace") {
      const line = await p.js(`(() => { const g = document.querySelector(".trace-guide"), n = g.getTotalLength(), v = document.querySelector(".trace-svg").viewBox.baseVal; return ${JSON.stringify(WAVE)}.map((i) => { const q = g.getPointAtLength((n * i) / 120); return [q.x / v.width, q.y / v.height]; }); })()`);
      await p.drag(line);
    }
    if (it.type === "letter_hunt") await p.tap(".hunt-cell", 2);
    await p.shot(name);
    if (it.id in RIGHT) await p.give(it, RIGHT[it.id]);
    if (it.type === "letter_hunt") for (const n of [6, 10, 14]) await p.tap(".hunt-cell", n);
    if (it.type === "letter_flash") {
      await p.press("m");
      await sleep(400);
      await p.press("v");
    }
    if (it.type === "sentence_read") {
      await p.press("Obuolio"); // the pick is the check
      continue;
    }
    if (it.type === "read_aloud") {
      for (let i = 0; i <= 3; i++) {
        await p.go();
        await sleep(300);
      }
      await p.shot("type-read_aloud-review");
      await p.press("Vidutiniškai");
      continue;
    }
    if (it.type === "trace") await p.go(); // „Baigiau“, then „Toliau“
    if (it.type === "printable") await p.press("Padariau ✔");
    else await p.go();
    if (it.id === "quick") {
      await sleep(250);
      assert.equal(await p.js(`document.getElementById("praise-toast").innerText.replace(/\\s+/g, " ").trim()`), "✓ Teisingai");
      await p.shot("right-answer", true);
    }
  }
  await p.end("Šiandien atlikta", ["Baigti"], "r".repeat(tasks.length), ["⭐ +4"]);
  // what was saved: an answer for every item, none of them without right or wrong but those of no task
  const [saved] = await p.calls("trainer_save");
  assert.deepEqual([saved.p_learner, saved.p_set, saved.p_interrupted], [who, "all", false]);
  assert.deepEqual(saved.p_answers.map((a) => [a.item_id, a.correct]), ITEMS.map((i) => [i.id, tasks.includes(i) ? true : null]));
}

// Every type that ends right or wrong, answered wrong until no try is left.
async function everyWrong(p) {
  const LINE = p.retry;
  const cases = [
    // item, wrong answers in turn, what turns red, the line, the answer in the mark, the panel, picture
    [item("number"), [30, 31], (v) => [String(v)], LINE, "31", ["result-answers", "steps-title", "steps"], "steps"],
    [item("choice"), [0, 1, 3, 0], (v) => [["60", "75", "90", "150"][v]], LINE, "60", ["result-answers", "solution-line"], "line"],
    [TWO, [0], null, "", "708", ["result-answers", "solution-line"], "two-options"],
    [item("quick"), [54, 55, 57, 58], (v) => [String(v)], LINE, "58", ["result-answers"]],
    [item("compare"), [">", "=", ">", "="], (v) => [v], LINE, "4308 = 4380", ["result-answers"]],
    [item("match"), [[[0, 0], [1, 1], [2, 2]], null, null, null], () => ["6 · 4", "27", "3 · 9", "8", "40 : 5", "24"], LINE, "6 · 4 — 27, 3 · 9 — 8, 40 : 5 — 24", ["result-answers"], "match"],
    [item("schema"), [39], null, "", "39", ["result-answers", "solution-line"]],
    [item("word"), [["ža", "vė", "lės"], ["lės", "vė", "ža"]], (v) => [v.join("")], "Pabandyk dar kartą.", "lėsvėža", ["result-answers"], "syllables"],
    [item("gap", { data: { sentence: "Benas stovi prie ___.", options: ["namo", "namas", "namą"] } }), [1, 2], (v) => [["namo", "namas", "namą"][v]], "Pabandyk dar kartą.", "namą", ["result-answers"]],
    [item("table"), [0, 1, 2, 3], (v) => [["21", "36", "73", "58"][v]], "Dar kartą. Vesk pirštu per eilutę.", "58", ["result-answers"], "table"],
  ];
  await p.open({ sets: [set("wrong", "matematika", cases.map(([it]) => it))] });
  for (const [it, wrongs, red, line, given, panel, picture] of cases) {
    for (const [i, v] of wrongs.entries()) {
      if (it.type === "match" && i) {
        // the wrong pairs stay: undo one and make it again
        await p.tap(".pair-undo", 2);
        assert.equal(await p.js(`document.querySelector("#screen .try-wrong")`), null);
        await p.give(it, [[2, 2]]);
      } else {
        if (it.type === "syllable_build" && i) for (const _ of [1, 2, 3]) await p.tap(".word-slot");
        await p.give(it, v);
      }
      if (i) assert.equal(await p.js(`document.querySelectorAll("#screen .is-wrong, #screen .try-wrong").length`), 0, "a changed answer is not red");
      await p.go();
      if (i < wrongs.length - 1) {
        await p.wrongTry(line, ...red(v ?? wrongs[0]));
        if (picture && !i) await p.shot(`wrong-first-${picture}`);
        await p.js("new Promise((r) => setTimeout(r, 350))"); // past the wait
        assert.ok(await p.js(`document.querySelector("#screen [data-primary]").disabled`), "the same answer cannot be sent again");
      }
    }
    if (it.type === "open_schema") await p.until(`document.querySelector("#screen .marked")`);
    await p.wrongLast(given, panel);
    if (picture) await p.shot(`wrong-last-${picture}`);
    await p.press("Toliau");
  }
  await p.end("Šiandien atlikta", ["Baigti"], "w".repeat(cases.length), ["⭐ +4"]);
  const [saved] = await p.calls("trainer_save");
  assert.deepEqual(saved.p_answers.map((a) => [a.correct, a.stars, a.attempts || null]), cases.map(([it, w]) => [false, 0, ["open_schema", "syllable_build", "word_gap"].includes(it.type) ? null : w.length]));
}

// A game that ended wrong keeps its result line, with the mark and the word under it;
// and the similar task after a solution: tried twice, saved inside the first answer.
async function gameAndSimilar(p) {
  const again = { ...item("number"), id: "similar", again: { prompt: "Kiek yra 8 + 5?", data: {}, answer: { value: 13 } } };
  await p.open({ sets: [set("g", "matematika", [item("flash"), again])] });
  await p.press("Pradėti");
  await p.press("v");
  await sleep(500);
  await p.press("m");
  await p.sees("Atpažinta 0 iš 2.");
  await p.wrongLast(null, null);
  await p.shot("wrong-last-game");
  await p.press("Toliau");
  for (const v of [30, 31]) {
    await p.type(v);
    await p.go();
  }
  await p.press("Toliau");
  await p.sees("Dabar pabandyk panašią");
  await p.type(12);
  await p.go();
  await p.wrongTry(p.retry, "12");
  await p.type(14);
  await p.go();
  await p.wrongLast("14", ["result-answers"]);
  await p.shot("similar-task-wrong");
  await p.press("Toliau");
  await p.end("Šiandien atlikta", ["Baigti"], "ww", ["⭐ +4"]);
  const [saved] = await p.calls("trainer_save");
  const { seconds, ...kept } = saved.p_answers[1].again;
  assert.deepEqual([saved.p_answers.length, kept], [2, { answer: { value: 14 }, correct: false, attempts: 2 }]);
}

// A reading session, sentence by sentence: every state of `sentence_read`, the
// questions about the story, and what is saved.
async function sentences(p, who) {
  // the screen in words, and what must hold on it: no line broken or cut, every
  // button inside the first screen, no stars, no listen button, no clock
  const screen = async (want) => {
    const got = await p.js(`(() => {
      const seen = (q) => [...document.querySelectorAll(q)].filter((e) => e.offsetParent), text = (q) => seen(q).map((e) => e.textContent.trim());
      const one = (q) => text(q)[0] ?? null;
      const spans = seen(".sentence-text span");
      return {
        part: one("#part-name"), place: document.getElementById("progress-label").textContent, note: one(".sentence-note"),
        lines: spans.map((e) => e.textContent), question: one(".sentence-question"), answers: text(".sentence-card .option-btn"),
        shut: seen(".sentence-card .option-btn").filter((b) => b.disabled).map((b) => b.textContent), again: one(".try-wrong"),
        given: one(".marked-given"), solution: text(".result-solution dd, .solution-line"), buttons: text(".btn-row button"),
        whole: spans.every((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return r.getClientRects().length === 1 && b.left >= 0 && b.right <= innerWidth; }),
        inside: seen("#screen button").every((b) => b.getBoundingClientRect().bottom <= innerHeight),
        extra: seen("#stars-badge, .speak-btn, #timer, .hint-btn, .rule-btn, .item-svg-wrap").length,
      };
    })()`);
    const none = { note: null, lines: [], question: null, answers: [], shut: [], again: null, given: null, solution: [], buttons: [], whole: true, inside: true, extra: 0 };
    assert.deepEqual(got, { ...none, ...want });
  };
  const part = "Perskaityk ir parodyk";
  const place = (n) => `${n} užduotis iš 7`;
  const AGAIN = "Neteisingai. Perskaityk sakinį dar kartą.";
  await p.open({ sets: [{ ...set("read", READING.subject, READING.items) }], voice: true });

  const one = { part, place: place(1), lines: ["Ežys ėjo", "per mišką."], question: "Ar ežys ėjo per lauką?" };
  await screen({ ...one, answers: ["Taip", "Ne"] });
  await p.shot("read-level1-yes-no");
  await p.press("Taip");
  await screen({ ...one, given: "Taip", solution: ["Ne", "Sakinyje parašyta: ežys ėjo per mišką."], buttons: ["Toliau"] });
  await p.shot("read-yes-no-over");
  await p.press("Toliau");

  const two = { part, place: place(2), lines: ["Po medžiu", "gulėjo obuolys."], question: "Kas gulėjo po medžiu?", answers: ["Grybas", "Obuolys", "Riešutas"] };
  await screen(two);
  await p.shot("read-level1-options");
  await p.size(390, 844);
  await screen(two);
  await p.shot("read-level1-options-390");
  await p.press("Grybas");
  await screen({ ...two, shut: ["Grybas"], again: AGAIN });
  await p.shot("read-first-wrong-390");
  await p.size(...PAGES[who].size);
  assert.deepEqual(await p.js(`(() => { const c = getComputedStyle(document.querySelector(".option-btn:disabled")); return [c.borderTopColor, c.backgroundColor, document.querySelectorAll("#screen .result-sign").length]; })()`), ["rgb(192, 57, 43)", "rgb(253, 236, 234)", 0]);
  await p.shot("read-first-wrong");
  await p.press("Riešutas");
  const { answers, ...twoOver } = two;
  await screen({ ...twoOver, given: "Riešutas", solution: ["Obuolys", "Sakinyje parašyta: gulėjo obuolys."], buttons: ["Toliau"] });
  await p.shot("read-options-over");
  await p.enter(false); // Enter is the button
  await p.press("Lapę");
  assert.equal(await p.js(`document.getElementById("praise-toast").innerText.replace(/\\s+/g, " ").trim()`), "✓ Teisingai");
  await p.shot("read-right", true);

  const four = { part, place: place(4) };
  const sentence = { ...four, note: "Perskaityk:", lines: ["Lapė norėjo", "obuolio."], buttons: ["Toliau"] };
  const question = { ...four, question: "Ko norėjo lapė?", answers: ["Grybo", "Obuolio", "Riešuto"] };
  await screen(sentence);
  await p.shot("read-level2-sentence");
  await p.press("Toliau");
  await screen({ ...question, buttons: ["Pažiūrėti sakinį dar kartą"] });
  await p.shot("read-level2-question");
  await p.press("Pažiūrėti sakinį dar kartą");
  await screen(sentence);
  await p.press("Toliau");
  await p.press("Riešuto");
  await screen({ ...question, lines: sentence.lines, shut: ["Riešuto"], again: AGAIN });
  await p.shot("read-level2-first-wrong");
  await p.press("Obuolio");
  await p.press("Toliau");
  await p.press("Ne");

  const story = READING.items.find((i) => i.id === "story").data.sentences.map((x) => x.lines);
  const tale = (i, buttons = ["Atgal", "Toliau"]) => screen({ part: "Istorija", place: "", lines: story[i], buttons });
  await tale(0, ["Toliau"]);
  await p.press("Toliau");
  await tale(1);
  await p.press("Toliau");
  // a page opened again in the middle of the story starts it from its first sentence
  await p.open({ sets: [{ ...set("read", READING.subject, READING.items) }], voice: true }, true);
  await tale(0, ["Toliau"]);
  await p.press("Toliau");
  await p.shot("read-story-back");
  await p.press("Atgal");
  await tale(0, ["Toliau"]);
  for (let i = 1; i < 8; i++) {
    await p.press("Toliau");
    await tale(i);
  }
  await p.press("Toliau");

  const panel = () => p.js(`(() => { const b = document.querySelector(".passage-body"); return [document.querySelector(".passage-title").textContent, b.hidden, document.querySelectorAll("#screen .speak-btn").length, document.getElementById("part-name").textContent, !!document.getElementById("stars-badge").offsetParent]; })()`);
  assert.deepEqual(await panel(), ["Ežys ir obuolys", true, 0, "Istorija", false]);
  await p.shot("read-question-closed");
  await p.press("Rodyti tekstą");
  assert.deepEqual((await panel())[1], false);
  assert.equal(await p.js(`document.querySelector(".passage-body").innerText`), story.map((l) => l.join(" ")).join("\n"));
  await p.shot("read-question-open");
  await p.press("Suslėpti tekstą");
  await p.press("Rodyti tekstą");
  await p.press("Po medžiu");
  await p.press("Toliau");
  assert.deepEqual((await panel())[1], true);
  await p.press("Ežys pasidalijo obuoliu");
  await p.press("Toliau");

  await p.end("Šiandien atlikta", ["Baigti"], "wwrrrrr", ["⭐ +4"]);
  assert.ok(await p.js(`!!document.getElementById("stars-badge").offsetParent && document.getElementById("part-name").hidden`), "the stars are back");
  await p.shot("read-end");
  await p.tap(".result-row", 1);
  for (const text of ["Po medžiu gulėjo obuolys.", "Kas gulėjo po medžiu?", "Tavo atsakymas", "Riešutas", "Sakinyje parašyta: gulėjo obuolys."]) await p.sees(text);
  await p.shot("read-end-open-row");

  const [saved] = await p.calls("trainer_save");
  assert.deepEqual(saved.p_answers.map((a) => [a.item_id, a.answer?.index ?? null, a.correct, a.stars, a.attempts ?? null, a.first_answer?.index ?? null, a.looks ?? null, a.backs ?? null, a.text_opens ?? null]), [
    ["s1", 0, false, 0, 1, 0, 0, 0, null],
    ["s2", 2, false, 0, 2, 0, 0, 0, null],
    ["s3", 0, true, 2, 1, 0, 0, 0, null],
    ["s4", 1, true, 1, 2, 2, 1, 0, null],
    ["s5", 1, true, 2, 1, 1, 0, 0, null],
    ["story", null, null, 0, null, null, 0, 1, null],
    ["q1", 1, true, 2, 1, 1, null, null, 2],
    ["q2", 0, true, 2, 1, 0, null, null, 0],
  ]);
  const times = saved.p_answers.filter((a) => a.sentence_ms);
  assert.deepEqual(times.map((a) => a.sentence_ms.length), [1, 1, 1, 1, 1, 8]);
  assert.ok(times.every((a) => a.sentence_ms.every((ms) => Number.isInteger(ms) && ms >= 0) && a.word_count > 0));

  // a wrong shape is shown as an unknown type is, and is no task
  await p.open({ sets: [set("bad", "lietuviu", [{ id: "x", type: "sentence_read", prompt: "Perskaityk sakinį.", data: { sentences: [] } }, TWO])] });
  await p.sees("Perskaityk sakinį.");
  assert.equal(await p.js(`document.querySelectorAll(".sentence-card, #part-name:not([hidden])").length`), 0);
  await p.press("Padariau ✔");
  await p.until(`document.getElementById("progress-label").textContent === "1 užduotis iš 1"`);

  if (who === "l") {
    await p.open({ sets: [set("size", "lietuviu", READING.items.slice(1))] });
    await measure(p, [[".sentence-text", "font-size", "42px"], [".sentence-text", "font-weight", "400"], [".sentence-text", "line-height", "63px"], [".sentence-question", "font-size", "32px"], [".sentence-question", "font-weight", "600"], [".sentence-question", "margin-top", "44px"], [".sentence-card .option-btn", "height", 64]]);
    assert.ok((await p.js(`document.querySelector(".sentence-card").offsetWidth`)) <= 660);
    await p.press("Grybas");
    await measure(p, [[".try-wrong", "font-size", "24px"]]);
    await p.size(699, 1000);
    await measure(p, [[".sentence-text", "font-size", "34px"]]);
    await p.size(...PAGES.l.size);
  }
}

async function answerSums(p, n, wrongAt = []) {
  for (let i = 0; i < n; i++) {
    await p.until(`document.getElementById("progress-label").textContent === "${i + 1} užduotis iš ${n}"`);
    for (let t = 0; t < (wrongAt.includes(i) ? 4 : 1); t++) {
      await p.type(wrongAt.includes(i) ? 900 + t : 17 + 8 * i);
      await p.go();
    }
    if (wrongAt.includes(i)) await p.press("Toliau");
  }
}

async function walk(who) {
  const p = await page(who);

  await p.open({ signedOut: true });
  await p.sees("Prijunk šį įrenginį");
  await p.shot("sign-in");
  await p.press("Įvesti kodą");
  await p.until(`location.pathname === "/planas/"`);

  await p.open({ sets: [] });
  await p.sees("Šiandien užduočių nėra. Laisva diena!");
  await p.sky(".empty-day");
  await p.shot("empty-day");

  // the header: the stars alone, on the right
  assert.deepEqual(await p.js(`(() => { const h = document.getElementById("app-header"), b = document.getElementById("stars-badge"), c = getComputedStyle(b); return [h.innerText.trim(), h.offsetHeight >= 36, c.fontSize, c.color, Math.round(h.getBoundingClientRect().right - b.getBoundingClientRect().right)]; })()`), ["⭐ 1228", true, "17px", "rgb(38, 40, 45)", 0]);

  // a day of two sets, from the choice to the plan
  const DAY = [set("d1", "matematika", sums(3)), set("d2", "lietuviu", [item("gap"), item("word")])];
  const chest = { ...ENDING, set_stars: 17, chest_ready: true };
  await p.open({ sets: DAY, ending: chest });
  await p.sees("Šiandien du dalykai. Nuo ko pradėsi?");
  await p.shot("subjects");
  assert.deepEqual(await p.js(`[...document.querySelectorAll(".subject-list .btn")].map((b) => [b.textContent, b.classList.contains("btn-secondary")])`), [["Matematika", false], ["Lietuvių kalba", true]]);
  await p.press("Matematika");
  await answerSums(p, 3, [1]);
  await p.sees("Rinkis skrynią");
  await p.chestWhole();
  await p.shot("chest");
  await p.watchChest();
  await p.click(".chest-pick", 1);
  await p.sees("⭐ +5");
  await p.until(`document.querySelector(".chest-next").offsetParent`);
  await sleep(1500); // the lid has stopped, the confetti is gone
  await p.chestOpen();
  await p.shot("chest-open");
  for (const [width, height] of [[375, 812], PAGES.h.size, PAGES.l.size]) {
    await p.size(width, height);
    await p.chestWhole();
    if (width === 375) await p.shot("chest-open-375");
  }
  await p.size(...PAGES[who].size);
  await p.enter(false); // from the title, „Toliau“ is pressed
  await p.end("Matematika atlikta", ["Pradėti lietuvių kalbą"], "rwr", ["⭐ +22"]);
  await p.shot("end-set-left");
  await p.enter(true);
  await p.enter(false);
  assert.equal(await p.js(`document.querySelector(".end-title").textContent`), "Matematika atlikta", "Enter presses nothing here");
  await p.press("Pradėti lietuvių kalbą");
  await p.give(item("gap"), 0);
  await p.go();
  await p.give(item("word"), RIGHT.word);
  await p.go();
  await p.press("1");
  await p.press("Toliau");
  await p.end("Šiandien atlikta", ["Baigti"], "rr", ["⭐ +22"]);
  await p.press("Baigti");
  await p.until(`location.pathname + location.search === "/planas/?who=${who}"`);

  // the end of the day with an opened row; three sets: two left
  const steps = [item("number"), item("choice"), item("gap")];
  await p.open({ sets: [set("o1", "matematika", steps)] });
  for (const v of [30, 31]) {
    await p.give(steps[0], v);
    await p.go();
  }
  await p.press("Toliau");
  await p.give(steps[1], 2);
  await p.go();
  await p.give(steps[2], 0);
  await p.go();
  await p.end("Šiandien atlikta", ["Baigti"], "wrr", ["⭐ +4"]);
  await p.tap(".result-row", 0);
  for (const text of ["Tavo atsakymas", "31", "Teisingas atsakymas", "26", "Žiūrėk, kaip sprendžiama:"]) await p.sees(text);
  await p.shot("end-of-day-open-row");
  if (who === "l") await sizes(p);

  const THREE = [set("x1", "matematika", sums(1)), set("x2", "anglu", sums(1)), set("x3", "gamta", sums(1))];
  await p.open({ sets: THREE, ending: { ...ENDING, replay: true } });
  await p.press("Matematika");
  await answerSums(p, 1);
  await p.end("Matematika atlikta", ["Pradėti anglų kalbą", "Pradėti: Gamtos mokslai"], "r", ["Šio rinkinio žvaigždutės jau įskaitytos"]);
  await p.shot("end-two-left-replay");

  await p.open({ sets: [set("f1", "matematika", sums(15))], ending: { ...ENDING, set_stars: 26 } });
  await answerSums(p, 15, [3, 9]);
  await p.end("Šiandien atlikta", ["Baigti"], "rrrwrrrrrwrrrrr", ["⭐ +26"]);
  await p.shot("end-15-tasks");

  await p.open({ sets: [set("b1", "matematika", sums(2))], ending: { ...ENDING, new_badges: ["be_klaidu"], doubled: true } });
  await answerSums(p, 2);
  await p.end("Šiandien atlikta", ["Baigti"], "rr", ["⭐ +4", "Dviguba diena ×2"]);
  await p.sees("Naujas ženkliukas: Be klaidų!");
  await p.shot("new-badge");

  await p.open({ sets: [set("w1", "matematika", sums(2), true)], week: WEEK });
  await answerSums(p, 2);
  await p.end("Šiandien atlikta", ["Baigti"], "rr", ["⭐ +4"]);
  await p.sees("Tavo savaitė");
  await p.shot("week-card");

  // a save that failed, then a page opened again, then the save; a chest left for later
  await p.open({ sets: [set("n1", "matematika", sums(2))], failures: 9 });
  await answerSums(p, 2);
  await p.sees("Atsakymai dar neišsaugoti.");
  await p.shot("save-failed");
  await p.open({ sets: [set("n1", "matematika", sums(2))], failures: 1, ending: chest }, true);
  await p.sees("Atsakymai dar neišsaugoti.");
  await p.press("Bandyti dar kartą");
  await p.sees("Rinkis skrynią");
  await p.open({ sets: [set("n1", "matematika", sums(2))] }, true);
  await p.sees("Rinkis skrynią");
  await p.press("3");
  await p.press("Toliau");
  await p.until(`document.querySelector(".end-title")?.textContent === "Šiandien atlikta"`);
  await p.sky(".end-screen");
  await sleep(shots ? 1600 : 0);
  await p.shot("chest-later-end");

  // a test: no stars in sight, no right or wrong until the end
  await p.open({ sets: [set("t", "matematika", TEST)], ending: { ...ENDING, set_stars: 5 } });
  assert.ok(await p.js(`document.getElementById("app-header").hidden`));
  await p.shot("test-start");
  await p.press("Pradėti testą");
  await p.tap(".option-btn", 1);
  await p.shot("test-task");
  await p.press("Toliau");
  await p.type(30);
  await p.press("Toliau");
  await p.press("Toliau"); // left empty
  await p.give(item("match"), RIGHT.match);
  await p.tap("#screen [data-primary]");
  await p.sees("Ar baigti testą?");
  await p.shot("test-confirm");
  await p.press("Baigti");
  await p.end("Šiandien atlikta", ["Baigti"], "rwer", ["⭐ +5"]);
  assert.ok(!(await p.js("document.body.innerText")).includes("tašk"), "no points on the end screen");
  await p.shot("end-of-test");
  assert.deepEqual((await p.calls("trainer_save"))[0].p_answers.map((a) => [a.points, a.max_points]), [[2, 2], [0, 2], [0, 1], [1, 1]]);

  // the wait after a wrong try is still six seconds
  await p.open({ sets: [set("q", "matematika", sums(1))], waits: true });
  if (who === "l") await p.until(`document.querySelector(".think-lock").offsetParent`);
  await p.type(1);
  await p.go();
  await p.type(17);
  await sleep(5000);
  assert.ok(await p.js(`document.querySelector("#screen [data-primary]").disabled`));
  await sleep(1300);
  assert.ok(await p.js(`!document.querySelector("#screen [data-primary]").disabled`));

  await everyType(p, who);
  await everyWrong(p);
  await gameAndSimilar(p);
  await sentences(p, who);
  await p.leave();
}

// L's sizes, read from the screens
const css = (q, name) => `getComputedStyle([...document.querySelectorAll(${JSON.stringify(q)})].find((e) => e.offsetParent || e === document.body)).getPropertyValue("${name}")`;
async function measure(p, want) {
  for (const [q, name, value] of want) {
    const got = await p.js(css(q, name));
    if (name === "height") assert.ok(parseFloat(got) >= value, `${q}: height ${got}`);
    else assert.equal(got, value, `${q}: ${name}`);
  }
}
async function sizes(p) {
  await measure(p, [
    ["body", "font-size", "22px"], [".end-score", "font-size", "24px"], [".end-answers h2", "font-size", "26px"], [".result-n", "font-size", "22px"],
    [".result-word", "font-size", "19px"], [".legend", "font-size", "19px"], [".end-later", "font-size", "19px"], [".result-answers", "font-size", "19px"], [".steps-title", "font-size", "19px"],
    [".steps", "font-size", "22px"], [".result-solution .prompt", "font-size", "22px"], [".result-sign", "width", "40px"], [".result-sign", "font-size", "21px"], [".legend i", "width", "16px"],
    [".btn", "font-size", "22px"], [".btn", "height", 76],
  ]);
  await p.open({ sets: [set("z", "matematika", [item("choice"), item("about"), item("story"), item("word")])] });
  await measure(p, [["#progress-label", "font-size", "19px"], [".prompt", "font-size", "26px"], [".option-btn", "font-size", "24px"], [".option-btn", "height", 64], ["#screen .btn", "font-size", "22px"], ["#screen .btn", "height", 76]]);
  assert.equal(await p.js(`document.getElementById("timer").offsetParent`), null);
  const gap = `document.querySelector("#screen .btn").getBoundingClientRect().top - document.querySelector("#screen .choice-list").getBoundingClientRect().bottom`;
  assert.equal(await p.js(gap), 32);
  await p.give(item("choice"), 0);
  await p.go();
  await measure(p, [[".try-wrong", "font-size", "22px"], [".hint-btn", "font-size", "19px"], [".hint-btn", "height", 56]]);
  await p.press("Užuomina");
  await measure(p, [[".hint-text", "font-size", "22px"]]);
  for (const v of [1, 3, 0]) {
    await p.give(item("choice"), v);
    await p.go();
  }
  await measure(p, [[".marked-given", "font-size", "28px"], [".marked .result-sign", "width", "40px"]]);
}

let failed = null;
try {
  for (const who of Object.keys(PAGES)) {
    await walk(who);
    assert.deepEqual(problems, []);
    console.log(`${who}: walked`);
  }
  console.log(`${TYPES.length} item types, ${pictures} pictures${shots ? "" : " (not kept: no folder given)"}, no error on any page`);
} catch (e) {
  failed = e;
  console.error(e);
  if (problems.length) console.error("reported by the page:", problems);
}
const closed = new Promise((r) => browser.once("exit", r));
browser.kill();
await closed;
server.close();
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(failed ? 1 : 0);
