// Run: node --test tests/*.test.js
// The rules of styles.css: the shared look (look/*.css) gives the colours, the
// weights and the tokens; this file holds only what is the trainer's own.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = read("styles.css");
// name and value of every declaration
const declarations = [...css.matchAll(/(?:^|[;{])\s*([\w-]+)\s*:\s*([^;{}]+)(?=[;}])/g)].map((m) => [m[1], m[2].trim()]);

test("no colour but white", () => {
  const NAMED = /\b(black|silver|gr[ae]y|red|maroon|orange|yellow|olive|lime|green|teal|aqua|cyan|blue|navy|purple|fuchsia|magenta|pink|brown|gold|beige|ivory|tomato|coral|crimson)\b/i;
  const raw = (css.match(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/gi) || []).filter((c) => !/^#f{3}(f{3})?$/i.test(c));
  assert.deepEqual(raw, []);
  for (const [name, value] of declarations) assert.doesNotMatch(value.replace(/var\([^)]*\)/g, ""), NAMED, `${name}: ${value}`);
});

test("no weight above 600 or below 400, and none by name", () => {
  assert.ok(declarations.length > 100);
  for (const [name, value] of declarations) {
    if (name === "font-weight") assert.match(value, /^(400|500|600|inherit)$/, value);
    if (name === "font") assert.equal(value, "inherit");
    if (name.startsWith("font")) assert.doesNotMatch(value, /\b(bold|bolder|lighter)\b/);
  }
});

test("no token is set again but L's --ctl, and every token used is the look's", () => {
  assert.deepEqual([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]), ["--ctl"]);
  assert.match(css, /\nbody\.learner-l \{[^}]*--ctl: 76px;/);
  const tokens = new Set([...read("look/tokens.css").matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  for (const [, name] of css.matchAll(/var\(\s*(--[\w-]+)/g)) assert.ok(tokens.has(name), name);
});

test("the chest: no ring on the chosen number, the reward in ink at the title's size and weight", () => {
  const rule = (text, selector) => new RegExp(`\\n${selector.replace(/\./g, "\\.")} \\{([^}]*)\\}`).exec(text)[1];
  const value = (body, name) => new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+);`).exec(body)[1];
  assert.equal(value(rule(css, ".chest-pick.chosen"), "outline"), "none");
  const reward = rule(css, ".chest-reward");
  const title = rule(read("look/tasks.css"), ".end-title");
  assert.equal(value(reward, "color"), "var(--ink)");
  for (const name of ["font-size", "font-weight"]) assert.equal(value(reward, name), value(title, name));
});
