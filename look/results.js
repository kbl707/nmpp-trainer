// Right and wrong, drawn in one place: a task's marks and solution inside a set, and
// what a finished set comes to, for the child's end screen and for the parent's page
// alike: the counting rule, the row of numbered circles and the list of every task
// with its solution. Texts go in as text, never as HTML. The rules above the drawing
// use no DOM (tests/results.test.js).
//
//   NMPPResults.isTask(item)            -> is it a task, or a text, a rule, an exercise without right and wrong
//   NMPPResults.place(items, index)     -> „5 užduotis iš 12“; "" when that item is no task
//   NMPPResults.tasksOf(items, answers) -> [{ no, item, answer, mark }] in task order
//   NMPPResults.circles(tasks)          -> the circles and their legend
//   NMPPResults.list(tasks, words)      -> the list; a press opens a task
//   NMPPResults.right()                 -> the band „Teisingai“
//   NMPPResults.again(line)             -> the words of a wrong try, no mark: „Neteisingai.“ and the task's own line
//   NMPPResults.wrong(given)            -> the child's answer, marked wrong; null: the mark and the word
//   NMPPResults.solution(item, title)   -> the solution's panel, or null when there is nothing to say
(function (global) {
  "use strict";

  const G = global.NMPPGames;
  const WORDS = { right: "teisingai", part: "iš dalies teisingai", wrong: "neteisingai", empty: "neatsakyta" };
  const SIGNS = { right: "✓", part: "½", wrong: "✕", empty: "–" };

  const capital = (s) => s[0].toUpperCase() + s.slice(1);
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

  // Right only when the saved points equal the most points; some of them: partly.
  // A practice set keeps no points: there the saved right or wrong counts.
  function mark(a) {
    if (!isObj(a) || a.skipped === true || a.answer === null || a.answer === undefined || a.correct === null) return "empty";
    if (a.max_points > 0 && Number.isFinite(a.points)) return a.points >= a.max_points ? "right" : a.points > 0 ? "part" : "wrong";
    return a.correct === true ? "right" : "wrong";
  }

  // The one rule of what counts as a task, for the place in a set and for its result:
  // an item that ends right or wrong. A text to read, a rule card, a sheet to print,
  // reading aloud and tracing do not. A card with no other type (`open_schema`, and
  // any type the task code does not know) is a task when it asks for a number.
  const TASK_TYPES = ["quick_math", "number_input", "choice", "compare", "match", "word_gap", "syllable_build", "line_find", "letter_hunt", "letter_flash", "eye_track"];
  const OTHER_TYPES = ["test_start", "passage", "printable", "read_aloud", "trace"];

  function isTask(item) {
    if (!isObj(item) || item.id == null) return false;
    if (TASK_TYPES.includes(item.type)) return true;
    return !OTHER_TYPES.includes(item.type) && isObj(item.answer) && typeof item.answer.value === "number";
  }

  function place(items, index) {
    if (!isTask(items[index])) return "";
    return `${G.taskLabel(items.slice(0, index + 1).filter(isTask).length)} iš ${items.filter(isTask).length}`;
  }

  // A test: every task the child was shown. A practice set: every task in it, once
  // there are answers.
  function tasksOf(items, answers) {
    const list = Array.isArray(items) ? items : [];
    const byId = new Map();
    (Array.isArray(answers) ? answers : []).forEach((a) => {
      if (isObj(a) && a.item_id != null && !byId.has(a.item_id)) byId.set(a.item_id, a);
    });
    const shown = new Set(G.testTasks(list).tasks);
    if (!G.isTest(list) && !byId.size) return [];
    const counts = G.isTest(list) ? (it) => isObj(it) && it.id != null && (byId.has(it.id) ? byId.get(it.id).correct !== null : shown.has(it)) : isTask;
    return list
      .filter(counts)
      .map((item, i) => ({ no: i + 1, item, answer: byId.get(item.id) || null, mark: mark(byId.get(item.id)) }));
  }

  const countRight = (tasks) => tasks.filter((t) => t.mark === "right").length;

  // „Teisingai atlikai 2 užduotis iš 6.“; `did` is „atlikai“ or „atliko“.
  function rightLine(did, n, all) {
    return `Teisingai ${did} ${n} ${G.ltForm(n, "užduotį", "užduotis", "užduočių")} iš ${all}.`;
  }

  // „Teisingai: 1 ir 3 užduotys. Neteisingai: 2 užduotis.“
  function circlesLabel(tasks) {
    return Object.keys(WORDS)
      .map((m) => {
        const no = tasks.filter((t) => t.mark === m).map((t) => t.no);
        if (!no.length) return "";
        const numbers = no.length === 1 ? no[0] : `${no.slice(0, -1).join(", ")} ir ${no[no.length - 1]}`;
        return `${capital(WORDS[m])}: ${numbers} ${no.length === 1 ? "užduotis" : "užduotys"}.`;
      })
      .filter(Boolean)
      .join(" ");
  }

  // ---- drawing ------------------------------------------------------------------

  function h(tag, cls, ...kids) {
    const n = global.document.createElement(tag);
    if (cls) n.className = cls;
    n.append(...kids.filter((k) => k !== null && k !== undefined && k !== ""));
    return n;
  }

  // The ring with its sign. The word beside it says the same.
  function sign(m) {
    const ring = h("span", "result-sign" + (m === "right" || m === "wrong" ? ` ${m}` : ""), SIGNS[m]);
    ring.setAttribute("aria-hidden", "true");
    return ring;
  }

  const right = () => h("div", "marked marked-right", sign("right"), h("span", "", capital(WORDS.right)));
  const again = (line) => h("p", "try-wrong", h("b", "", `${capital(WORDS.wrong)}.`), ` ${line}`);
  const wrong = (given) =>
    h("div", "marked", sign("wrong"), h("span", "result-text", given === null ? null : h("span", "marked-given", given), h("span", "result-word", WORDS.wrong)));

  function circles(tasks) {
    const row = h("div", "nums", ...tasks.map((t) => h("i", t.mark === "right" ? "right" : "", String(t.no))));
    row.setAttribute("role", "img");
    row.setAttribute("aria-label", circlesLabel(tasks));
    const legend = h("p", "legend", h("span", "", h("i", "right"), WORDS.right), h("span", "", h("i"), WORDS.wrong));
    legend.setAttribute("aria-hidden", "true"); // the row's label says it
    return h("div", "result-circles", row, legend);
  }

  // The task as it was asked.
  function question(item) {
    const d = isObj(item.data) ? item.data : {};
    const box = h("div", "question-wrap");
    const svg = typeof d.svg === "string" && global.NMPPSvg ? global.NMPPSvg.build(d.svg, d.svg_alt) : null;
    if (svg) box.append(h("div", "item-svg-wrap", svg));
    // a missing word: the sentence with its gap stands for the question, as in the set
    const prompt = String((item.type === "word_gap" && d.sentence) || item.prompt || (item.type === "match" ? "Sujunk poras" : ""));
    const texts = [prompt];
    // a text beside the question, unless it says the same
    const extra = item.type === "quick_math" ? d.expr : item.type === "compare" && d.left != null && d.right != null ? `${d.left}   ?   ${d.right}` : d.text;
    const squash = (s) => s.replace(/\s+/g, " ").trim();
    if ((typeof extra === "string" || typeof extra === "number") && squash(String(extra)) !== squash(prompt)) texts.push(String(extra));
    texts.filter(Boolean).forEach((t) => box.append(h("p", "prompt", t)));
    return box;
  }

  // The right answer as text, or null. Two types keep it in their data.
  function rightText(item) {
    const d = isObj(item.data) ? item.data : {};
    if (item.type === "syllable_build") return G.answerText(item, { word: d.target });
    if (item.type === "line_find" && Number.isInteger(d.row) && Number.isInteger(d.col)) return G.answerText(item, { picked_row: d.row, picked_col: d.col });
    return G.answerText(item, item.answer);
  }

  // What the panel says: the answers ([label, text] pairs), then the steps, or without
  // them the explanation line.
  function solutionParts(item, title, ...answers) {
    const rows = [...answers, ["Teisingas atsakymas", rightText(item)]].filter(([, text]) => text !== null);
    const steps = G.validSteps(item.steps);
    const hint = !steps && typeof item.hint === "string" ? item.hint.trim() : "";
    return [
      rows.length ? h("dl", "result-answers", ...rows.flatMap(([label, text]) => [h("dt", "", label), h("dd", "", text)])) : null,
      steps ? h("p", "steps-title", title) : null,
      steps ? h("ol", "steps", ...steps.map((s) => h("li", "", s))) : null,
      hint ? h("p", "solution-line", hint) : null,
    ].filter(Boolean);
  }

  function solution(item, title) {
    const parts = solutionParts(item, title);
    return parts.length ? h("div", "result-solution", ...parts) : null;
  }

  let ids = 0;

  // words: { given, steps, more(item) } — „Tavo atsakymas“, the title of the
  // steps, and one more small line in a row, if any.
  function row(task, words) {
    const more = words.more ? words.more(task.item) : "";
    const btn = h("button", "result-row", sign(task.mark), h("span", "result-text", h("span", "result-n", `${task.no} užduotis`), h("span", "result-word", WORDS[task.mark]), more ? h("span", "result-more", more) : null));
    const detail = h("div", "result-solution");
    const given = task.mark === "empty" ? WORDS.empty : G.answerText(task.item, task.answer.answer);
    btn.type = "button";
    detail.id = `result-${++ids}`;
    detail.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", detail.id);
    btn.addEventListener("click", () => {
      const open = detail.hidden;
      if (open && !detail.firstChild) detail.append(question(task.item), ...solutionParts(task.item, words.steps, [words.given, given]));
      detail.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
    });
    return h("li", "", btn, detail);
  }

  const list = (tasks, words) => h("ol", "result-list", ...tasks.map((t) => row(t, words)));

  global.NMPPResults = { WORDS, isTask, place, mark, tasksOf, countRight, rightLine, circlesLabel, circles, list, right, again, wrong, solution };
})(window);
