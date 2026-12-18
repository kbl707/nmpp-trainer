// Test mode (SPEC.md §7.5): a set whose first item is `test_start` is taken as
// a practice test. One task a screen, a row of numbers to move freely, time
// left, no right or wrong until the end; then the points and the solutions.
// The pure rules (what is a test, counting, scoring, time, the row) are in
// games.js; this file only draws the screens. app.js creates it with the few
// things it shares (saving, the passage panel, the picture, the save path).
// Every text from a set goes in as text (textContent), never as HTML.
(function (global) {
  "use strict";

  var G = global.NMPPGames;
  var SAVE_EVERY_MS = 5000;

  // h("p", {class: "x"}, "text", childNode, …): a DOM node, strings as text.
  function h(tag, attrs, ...kids) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === false || v === null || v === undefined) return;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else node.setAttribute(k, v === true ? "" : String(v));
    });
    kids.forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    });
    return node;
  }

  function paragraphs(text, cls) {
    var wrap = h("div", { class: cls });
    String(text || "")
      .split(/\n\n+/)
      .filter(function (p) { return p.trim() !== ""; })
      .forEach(function (p) { wrap.appendChild(h("p", { text: p })); });
    return wrap;
  }

  // The prompt as the normal item shows it.
  function promptText(item) {
    var d = item.data || {};
    if (item.type === "number_input") return item.prompt || d.text || "";
    if (item.type === "match") return item.prompt || "Sujunk poras";
    return item.prompt || "";
  }

  // ctx: { screenEl, appEl, topbarEl, setHeaderInTest(on), saveProgress(id, data), loadProgress(id),
  //        clearProgress(id), buildPassagePanel(passage, opts),
  //        attachItemSvg(target, item), submit(answers, elapsedMs) }
  function create(ctx) {
    var st = null; // the running test
    var clock = null;
    var lastTick = 0;
    var sinceSave = 0;
    var onTask = false; // a task is on screen (its seconds run)

    function warnLeftOut(leftOut) {
      leftOut.forEach(function (id) {
        console.warn("test: item " + id + " left out (only number_input, choice, compare, match with a valid answer)");
      });
    }

    function wide(on) {
      if (ctx.appEl) ctx.appEl.classList.toggle("app-wide", !!on);
    }

    // ---- state and clock ---------------------------------------------------

    function persist() {
      if (!st) return;
      sinceSave = 0;
      ctx.saveProgress(st.taskSet.id, {
        test: true,
        current: st.current,
        responses: st.responses,
        ms: st.ms,
        elapsedMs: st.elapsedMs,
        // the same shape as any set, so an abandoned test is flushed like one
        index: 0,
        answers: G.scoreTest(st.tasks, st.responses, st.ms),
        sessionStartMs: Date.now() - st.elapsedMs,
        lastElapsedMs: st.elapsedMs,
      });
    }

    // Adds the time since the last tick; only while the clock runs.
    function tickNow() {
      if (!st || !clock) return;
      var now = Date.now();
      var delta = now - lastTick;
      lastTick = now;
      st.elapsedMs = G.addElapsed(st.elapsedMs, delta);
      if (onTask && st.tasks[st.current]) {
        var id = st.tasks[st.current].id;
        st.ms[id] = G.addElapsed(st.ms[id] || 0, delta);
      }
      sinceSave += Math.max(0, delta);
    }

    function showTime() {
      var t = G.timeLeft(st.start.minutes, st.elapsedMs);
      var node = ctx.screenEl.querySelector(".test-time");
      if (node) {
        node.textContent = t.text;
        node.classList.toggle("test-time-last", t.last5);
      }
      return t;
    }

    function onTick() {
      tickNow();
      var t = showTime();
      if (t.over) {
        timeUp();
        return;
      }
      if (sinceSave >= SAVE_EVERY_MS) persist();
    }

    function startClock() {
      stopClock();
      lastTick = Date.now();
      clock = setInterval(onTick, 1000);
    }

    function stopClock() {
      if (clock) clearInterval(clock);
      clock = null;
    }

    function saveOnLeave() {
      if (!st || !clock) return;
      tickNow();
      persist();
    }
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") saveOnLeave();
    });
    global.addEventListener("pagehide", saveOnLeave);

    function setAnswer(task, answer) {
      tickNow();
      st.responses[task.id] = answer;
      persist();
      refreshRow();
    }

    // ---- screens -------------------------------------------------------

    function start(taskSet) {
      stopClock();
      var parsed = G.testTasks(taskSet.items);
      warnLeftOut(parsed.leftOut);
      st = {
        taskSet: taskSet,
        start: G.testStart(taskSet.items),
        tasks: parsed.tasks,
        responses: {},
        ms: {},
        elapsedMs: 0,
        current: 0,
      };
      ctx.topbarEl.hidden = true;
      ctx.setHeaderInTest(true);
      var saved = ctx.loadProgress(taskSet.id);
      if (saved && saved.test) {
        st.responses = saved.responses && typeof saved.responses === "object" ? saved.responses : {};
        st.ms = saved.ms && typeof saved.ms === "object" ? saved.ms : {};
        st.elapsedMs = Number(saved.elapsedMs) || 0;
        st.current = Math.min(Math.max(0, Number(saved.current) || 0), Math.max(0, st.tasks.length - 1));
        if (!st.tasks.length) {
          renderStart();
          return;
        }
        if (G.timeLeft(st.start.minutes, st.elapsedMs).over) {
          timeUp();
          return;
        }
        startClock();
        renderTask(st.current);
        return;
      }
      renderStart();
    }

    function renderStart() {
      wide(false);
      ctx.screenEl.innerHTML = "";
      var btn = h("button", { type: "button", class: "btn", "data-primary": true }, "Pradėti testą");
      var card = h(
        "div",
        { class: "card test-start" },
        h("h1", { class: "test-title", tabindex: "-1" }, st.start.title || "Testas"),
        st.start.text ? paragraphs(st.start.text, "test-intro") : null,
        h("p", { class: "test-summary" }, G.testSummary(st.tasks, st.start.minutes)),
        st.tasks.length ? btn : h("p", { class: "empty" }, "Šiame teste užduočių nėra.")
      );
      ctx.screenEl.appendChild(card);
      btn.addEventListener("click", function () {
        if (!st || clock) return;
        st.elapsedMs = 0;
        persist();
        startClock();
        renderTask(0);
      });
      card.querySelector(".test-title").focus({ preventScroll: true });
    }

    function buildHead(withFinish) {
      var head = h("div", { class: "test-head" }, h("p", { class: "test-time" }));
      if (withFinish) {
        var fin = h("button", { type: "button", class: "test-finish-top" }, "Baigti testą");
        fin.addEventListener("click", confirmEnd);
        head.appendChild(fin);
      }
      return head;
    }

    function buildRow() {
      var nav = h("nav", { class: "test-row", "aria-label": "Užduotys" });
      G.testRow(st.tasks, st.responses, st.current).forEach(function (r) {
        var b = h(
          "button",
          {
            type: "button",
            class: "test-num" + (r.answered ? " answered" : " empty") + (r.current ? " current" : ""),
            "aria-label": r.n + " užduotis, " + (r.answered ? "atsakyta" : "be atsakymo"),
            "aria-current": r.current ? "step" : null,
          },
          h("span", { class: "test-num-n" }, String(r.n)),
          h("span", { class: "test-num-mark", "aria-hidden": "true" })
        );
        b.addEventListener("click", function () {
          if (r.n - 1 !== st.current) renderTask(r.n - 1);
        });
        nav.appendChild(b);
      });
      return nav;
    }

    function refreshRow() {
      var old = ctx.screenEl.querySelector(".test-row");
      if (old) old.replaceWith(buildRow());
    }

    function renderTask(i) {
      tickNow();
      st.current = i;
      onTask = true;
      persist();
      var task = st.tasks[i];
      var passage = G.findPassageIn(st.taskSet.items, task.passage_ref);
      wide(!!passage);
      ctx.screenEl.innerHTML = "";
      var screen = h("div", { class: "test-screen" }, buildHead(true), buildRow());
      var body = h("div", { class: "test-body" + (passage ? " test-split" : "") });
      if (passage) body.appendChild(ctx.buildPassagePanel(passage, { open: true }));

      var card = h("div", { class: "card test-card" });
      card.appendChild(h("p", { class: "test-task-label", tabindex: "-1" }, G.taskLabel(i + 1, G.itemPoints(task))));
      var q = h("div", { class: "question-wrap" });
      card.appendChild(q);
      FIELDS[task.type](q, task, st.responses[task.id], function (a) { setAnswer(task, a); }, goNext);
      ctx.attachItemSvg(q, task);

      var last = i === st.tasks.length - 1;
      var nav = h("div", { class: "btn-row test-nav" });
      if (i > 0) {
        var back = h("button", { type: "button", class: "btn btn-secondary" }, "Atgal");
        back.addEventListener("click", function () { renderTask(i - 1); });
        nav.appendChild(back);
      }
      var next = h("button", { type: "button", class: "btn", "data-primary": true }, last ? "Baigti testą" : "Toliau");
      next.addEventListener("click", goNext);
      nav.appendChild(next);
      card.appendChild(nav);

      body.appendChild(card);
      screen.appendChild(body);
      ctx.screenEl.appendChild(screen);
      showTime();
      global.scrollTo(0, 0);
      var input = q.querySelector("input");
      (input || card.querySelector(".test-task-label")).focus({ preventScroll: true });

      function goNext() {
        if (last) confirmEnd();
        else renderTask(i + 1);
      }
    }

    function confirmEnd() {
      tickNow();
      onTask = false;
      persist();
      wide(false);
      var empty = G.countEmpty(st.tasks, st.responses);
      ctx.screenEl.innerHTML = "";
      var back = h("button", { type: "button", class: "btn btn-secondary" }, "Grįžti");
      var end = h("button", { type: "button", class: "btn" }, "Baigti");
      var card = h(
        "div",
        { class: "card test-confirm" },
        h("p", { class: "prompt", tabindex: "-1" }, "Ar baigti testą?"),
        h("p", { class: "test-empty-line" }, G.emptyLine(empty)),
        h("div", { class: "btn-row" }, back, end)
      );
      ctx.screenEl.appendChild(h("div", { class: "test-screen" }, buildHead(false), card));
      showTime();
      back.addEventListener("click", function () { renderTask(st.current); });
      end.addEventListener("click", function () { finish(); });
      card.querySelector(".prompt").focus({ preventScroll: true });
    }

    function timeUp() {
      tickNow();
      stopClock();
      onTask = false;
      st.elapsedMs = Math.min(st.elapsedMs, st.start.minutes * 60000);
      persist();
      wide(false);
      ctx.screenEl.innerHTML = "";
      ctx.screenEl.appendChild(
        h(
          "div",
          { class: "card test-confirm" },
          h("p", { class: "prompt", tabindex: "-1" }, "Laikas baigėsi"),
          h("p", { class: "test-empty-line" }, "Tavo atsakymai saugomi.")
        )
      );
      var cur = st;
      setTimeout(function () {
        if (st === cur) finish();
      }, 2500);
    }

    function finish() {
      if (!st) return;
      tickNow();
      stopClock();
      onTask = false;
      var done = st;
      persist();
      st = null;
      wide(false);
      ctx.setHeaderInTest(false);
      ctx.submit(G.scoreTest(done.tasks, done.responses, done.ms), done.elapsedMs);
    }

    // ---- answer fields: show the given answer, report every change ---------

    var FIELDS = {
      number_input: function (q, task, given, change, enter) {
        q.appendChild(h("p", { class: "prompt" }, promptText(task)));
        var input = h("input", { type: "number", inputmode: "numeric", autocomplete: "off", "aria-label": "Atsakymas" });
        if (given && given.value !== undefined && given.value !== null) input.value = String(given.value);
        input.addEventListener("input", function () { change(G.numberAnswer(input.value)); });
        input.addEventListener("keydown", function (e) {
          if (e.key === "Enter" && !e.repeat) {
            e.preventDefault();
            enter();
          }
        });
        q.appendChild(input);
      },

      choice: function (q, task, given, change) {
        q.appendChild(h("p", { class: "prompt" }, promptText(task)));
        var list = h("div", { class: "choice-list" });
        var sel = given && typeof given.index === "number" ? given.index : null;
        task.data.options.forEach(function (opt, idx) {
          var b = h("button", { type: "button", class: "option-btn", "aria-pressed": String(idx === sel) }, String(opt));
          if (idx === sel) b.classList.add("selected");
          b.addEventListener("click", function () {
            Array.prototype.forEach.call(list.children, function (x, j) {
              x.classList.toggle("selected", j === idx);
              x.setAttribute("aria-pressed", String(j === idx));
            });
            change({ index: idx });
          });
          list.appendChild(b);
        });
        q.appendChild(list);
      },

      compare: function (q, task, given, change) {
        if (task.prompt) q.appendChild(h("p", { class: "prompt" }, task.prompt));
        q.appendChild(h("p", { class: task.prompt ? "test-compare" : "prompt" }, task.data.left + "   ?   " + task.data.right));
        var row = h("div", { class: "compare-row" });
        var sel = given && given.sign;
        ["<", ">", "="].forEach(function (sign) {
          var b = h(
            "button",
            {
              type: "button",
              class: "option-btn compare-btn" + (sign === sel ? " selected" : ""),
              "aria-pressed": String(sign === sel),
              "aria-label": sign === "<" ? "mažiau" : sign === ">" ? "daugiau" : "lygu",
            },
            sign
          );
          b.addEventListener("click", function () {
            Array.prototype.forEach.call(row.children, function (x) {
              x.classList.toggle("selected", x === b);
              x.setAttribute("aria-pressed", String(x === b));
            });
            change({ sign: sign });
          });
          row.appendChild(b);
        });
        q.appendChild(row);
      },

      match: function (q, task, given, change) {
        var left = task.data.left;
        var right = task.data.right;
        var pairs = given && Array.isArray(given.pairs)
          ? given.pairs.filter(function (p) { return Array.isArray(p) && left[p[0]] !== undefined && right[p[1]] !== undefined; })
          : [];
        var pending = null;
        q.appendChild(h("p", { class: "prompt" }, promptText(task)));
        var leftCol = h("div", { class: "match-col", "data-side": "left" });
        var rightCol = h("div", { class: "match-col", "data-side": "right" });
        var pairedList = h("div", { class: "paired-list" });
        var pairedSection = h("div", { class: "paired-section" }, h("p", { class: "paired-title" }, "Sujungta"), pairedList);
        q.appendChild(h("div", { class: "match-cols" }, leftCol, rightCol));
        q.appendChild(pairedSection);

        function draw() {
          var usedL = pairs.map(function (p) { return p[0]; });
          var usedR = pairs.map(function (p) { return p[1]; });
          leftCol.innerHTML = "";
          rightCol.innerHTML = "";
          left.forEach(function (text, idx) {
            if (usedL.indexOf(idx) !== -1) return;
            var b = h("button", { type: "button", class: "match-item" + (pending === idx ? " selected" : ""), "aria-pressed": String(pending === idx) }, String(text));
            b.addEventListener("click", function () {
              pending = pending === idx ? null : idx;
              draw();
            });
            leftCol.appendChild(b);
          });
          right.forEach(function (text, idx) {
            if (usedR.indexOf(idx) !== -1) return;
            var b = h("button", { type: "button", class: "match-item" }, String(text));
            b.addEventListener("click", function () {
              if (pending === null) return;
              pairs.push([pending, idx]);
              pending = null;
              draw();
              change({ pairs: pairs.slice() });
            });
            rightCol.appendChild(b);
          });
          pairedSection.hidden = pairs.length === 0;
          pairedList.innerHTML = "";
          pairs.forEach(function (p, i) {
            var n = String(i + 1);
            var undo = h("button", { type: "button", class: "pair-undo", "aria-label": "Anuliuoti " + n + " porą" }, "✕");
            undo.addEventListener("click", function () {
              pairs = pairs.filter(function (x) { return x !== p; });
              draw();
              change(pairs.length ? { pairs: pairs.slice() } : null);
            });
            pairedList.appendChild(
              h(
                "div",
                { class: "paired-row" },
                h("div", { class: "match-item paired-tile" }, h("span", { class: "pair-badge" }, n), String(left[p[0]])),
                h("div", { class: "match-item paired-tile" }, h("span", { class: "pair-badge" }, n), String(right[p[1]])),
                undo
              )
            );
          });
        }
        draw();
      },
    };

    // ---- the result: every task, a press opens its solution ---------------

    function resultSection(items, answers) {
      var byId = {};
      (items || []).forEach(function (it) {
        if (it && it.id !== undefined && !(it.id in byId)) byId[it.id] = it;
      });
      var list = h("ol", { class: "test-result-list" });
      (answers || []).forEach(function (a, i) {
        var item = a && byId[a.item_id];
        if (!item) return;
        var detailId = "test-sol-" + (i + 1);
        var right = a.correct === true;
        var btn = h(
          "button",
          { type: "button", class: "test-result-row", "aria-expanded": "false", "aria-controls": detailId },
          h("span", { class: "test-result-n" }, (i + 1) + " užduotis"),
          h("span", { class: "test-result-mark" + (right ? " right" : "") }, right ? "✓" : "dar pasimokysim"),
          h("span", { class: "test-result-pts" }, (Number(a.points) || 0) + " iš " + (Number(a.max_points) || G.itemPoints(item)))
        );
        var detail = h("div", { class: "test-solution", id: detailId, hidden: true });
        btn.addEventListener("click", function () {
          var open = btn.getAttribute("aria-expanded") !== "true";
          if (open && !detail.firstChild) fillSolution(detail, item, a);
          detail.hidden = !open;
          btn.setAttribute("aria-expanded", String(open));
        });
        list.appendChild(h("li", {}, btn, detail));
      });
      return h("section", { class: "test-result", "aria-label": "Užduotys" }, list);
    }

    function fillSolution(detail, item, a) {
      var q = h("div", { class: "question-wrap" });
      if (item.type === "compare") {
        if (item.prompt) q.appendChild(h("p", { class: "prompt" }, item.prompt));
        q.appendChild(h("p", { class: item.prompt ? "test-compare" : "prompt" }, item.data.left + "   ?   " + item.data.right));
      } else {
        q.appendChild(h("p", { class: "prompt" }, promptText(item)));
      }
      ctx.attachItemSvg(q, item);
      detail.appendChild(q);
      var given = a.answer === null || a.answer === undefined ? null : G.answerText(item, a.answer);
      detail.appendChild(h("p", { class: "test-given" }, "Tavo atsakymas: ", h("b", {}, given === null ? "nėra atsakymo" : given)));
      var correct = G.answerText(item, item.answer);
      if (correct !== null) detail.appendChild(h("p", { class: "reveal-answer" }, "Teisingas atsakymas: ", h("b", {}, correct)));
      var steps = G.validSteps(item.steps);
      if (steps) {
        var ol = h("ol", { class: "steps" });
        steps.forEach(function (s) { ol.appendChild(h("li", {}, s)); });
        detail.appendChild(h("div", { class: "reveal-steps" }, h("p", { class: "steps-title" }, "Žiūrėk, kaip sprendžiama:"), ol));
      }
    }

    return { start: start, resultSection: resultSection };
  }

  global.NMPPTestMode = { create: create };
})(window);
