// Run: node --test tests/*.test.js
// svg.js needs a DOMParser; node has none, so a small one stands in: elements,
// attributes, namespaces, text and comments of well-formed markup.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const XMLNS = "http://www.w3.org/2000/xmlns/";

class Node {
  constructor(type, name, ns, text) {
    Object.assign(this, { nodeType: type, name, namespaceURI: ns, text, childNodes: [], attributes: [] });
    this.localName = name && name.split(":").pop();
  }
  find(name) { return this.attributes.find((a) => a.name === name); }
  getAttribute(name) { const a = this.find(name); return a ? a.value : null; }
  setAttribute(name, value) {
    const a = this.find(name);
    if (a) a.value = String(value);
    else this.attributes.push({ name, namespaceURI: null, value: String(value) });
  }
  removeAttribute(name) { this.attributes = this.attributes.filter((a) => a.name !== name); }
  removeChild(c) { this.childNodes.splice(this.childNodes.indexOf(c), 1); }
  toString() {
    if (this.nodeType !== 1) return this.nodeType === 8 ? `<!--${this.text}-->` : this.text;
    const attrs = this.attributes.map((a) => ` ${a.name}="${a.value}"`).join("");
    return `<${this.name}${attrs}>${this.childNodes.join("")}</${this.name}>`;
  }
}

function parse(markup) {
  const top = new Node(9);
  const stack = [{ node: top, ns: { xml: "http://www.w3.org/XML/1998/namespace" } }];
  const re = /<!--([\s\S]*?)-->|<\/[^>]+>|<([\w:-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of markup.matchAll(re)) {
    const { node, ns } = stack[stack.length - 1];
    if (m[1] !== undefined) node.childNodes.push(new Node(8, null, null, m[1]));
    else if (m[5] !== undefined) node.childNodes.push(new Node(3, null, null, m[5]));
    else if (!m[2]) stack.pop();
    else {
      const attrs = [...m[3].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((a) => [a[1], a[2] ?? a[3]]);
      const scope = { ...ns };
      attrs.forEach(([k, v]) => { if (k === "xmlns") scope[""] = v; else if (k.startsWith("xmlns:")) scope[k.slice(6)] = v; });
      const prefix = (n) => (n.includes(":") ? n.split(":")[0] : "");
      const e = new Node(1, m[2], scope[prefix(m[2])] || null);
      e.attributes = attrs.map(([k, value]) => ({
        name: k,
        value,
        namespaceURI: k === "xmlns" || k.startsWith("xmlns:") ? XMLNS : prefix(k) ? scope[prefix(k)] : null,
      }));
      node.childNodes.push(e);
      if (!m[4]) stack.push({ node: e, ns: scope });
    }
  }
  return { documentElement: top.childNodes.find((n) => n.nodeType === 1), getElementsByTagName: () => [] };
}

const sandbox = {
  window: {},
  TextEncoder,
  DOMParser: class { parseFromString(s) { return parse(s); } },
  document: { importNode: (n) => n },
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "svg.js"), "utf8"), sandbox);
const { build } = sandbox.window.NMPPSvg;
const NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
// the picture's inside, after the cleaner
const inside = (body) => build(`<svg ${NS} viewBox="0 0 9 9">${body}</svg>`, "alt").childNodes.join("");

test("svg: a picture of the allowed parts comes out as it went in", () => {
  const body =
    '<defs><linearGradient id="g"><stop offset="0" stop-color="rgb(1, 2, 3)"></stop></linearGradient>' +
    '<path id="p" d="M0 0L9 9"></path></defs>' +
    '<g transform="translate(1 2) rotate(30)" fill="url(#g)"><rect x="1" y="1" width="4" height="3" rx="1"></rect>' +
    '<circle cx="4" cy="4" r="2" stroke="#333" stroke-width="2" stroke-dasharray="1 2"></circle></g>' +
    '<use href="#p" x="1"></use><use xlink:href="#p"></use>' +
    '<text x="1" y="8" font-family="Arial, sans-serif" font-size="3" text-anchor="middle">8 cm<tspan dy="1">2</tspan></text>';
  assert.strictEqual(inside(body), body);
});

test("svg: elements off the list go, with everything inside them", () => {
  ["script", "style", "image", "img", "foreignObject", "iframe", "a", "animate", "set", "filter", "feImage", "video", "LINE", "madeUp"].forEach((tag) => {
    assert.strictEqual(inside(`<g><${tag}><rect x="1"></rect></${tag}></g>`), "<g></g>", tag);
  });
  assert.strictEqual(inside('<div xmlns="http://www.w3.org/1999/xhtml">x</div><!--c--><path d="M0 0"></path>'), '<path d="M0 0"></path>');
  assert.strictEqual(inside('<path xmlns="http://www.w3.org/1999/xhtml" d="M0 0"></path>'), "");
});

test("svg: attributes off the list go", () => {
  assert.strictEqual(
    inside('<rect onclick="x()" ONLOAD="x()" class="btn" data-x="1" src="a.png" filter="url(#f)" x="1"></rect>'),
    '<rect x="1"></rect>'
  );
});

test("svg: href only to a part of the same picture, only where it is used", () => {
  ["https://a.example/x.svg#p", "x.svg#p", "//a.example#p", "data:image/svg+xml,x", "javascript:x", "#", ""].forEach((v) => {
    assert.strictEqual(inside(`<use href="${v}"></use><use xlink:href="${v}"></use>`), "<use></use><use></use>", v);
  });
  assert.strictEqual(inside('<rect href="#p"></rect>'), "<rect></rect>");
});

test("svg: a value may call only url(#id), colours and transforms", () => {
  [
    "url(https://a.example/x)", "url('//a.example')", "url( x.svg#p )", "URL(x)", "url(#a) url(x)", "u\\72l(x)",
    "image-set('x' 1x)", "src('x')", "var(--x)", "expression(1)", "url(",
  ].forEach((v) => assert.strictEqual(inside(`<rect fill="${v}"></rect>`), "<rect></rect>", v));
  ["url(#a)", "url( '#a' ) red", "rgba(1,2,3,.5)", "hsl(1 2% 3%)", "none"].forEach((v) =>
    assert.strictEqual(inside(`<rect fill="${v}"></rect>`), `<rect fill="${v}"></rect>`, v)
  );
});

test("svg: a style becomes attributes, its allowed parts only", () => {
  assert.strictEqual(
    inside('<rect fill="blue" style="fill: red !important; stroke:url(#a);stroke-width:2;mask:url(x);position:fixed;background:url(x)"></rect>'),
    '<rect fill="red" stroke="url(#a)" stroke-width="2"></rect>'
  );
});

test("svg: no style attribute reaches the parser; values and text keep the word", () => {
  const seen = [];
  const real = sandbox.DOMParser;
  sandbox.DOMParser = class { parseFromString(s) { seen.push(s); return parse(s); } };
  const out = inside(`<text id="a style='b'" x="1"\n style = 'fill:red'>style="x" ir style=1</text><g style="opacity:.5"/>`);
  sandbox.DOMParser = real;
  assert.ok(!/<[^>]*\sstyle\s*=\s*'fill|<g style/.test(seen[0]), seen[0]);
  assert.strictEqual(out, `<text id="a style='b'" x="1" fill="red">style="x" ir style=1</text><g opacity=".5"></g>`);
});

test("svg: the outer element", () => {
  const s = build(`<svg ${NS} width="20" height="10" style="fill:red" onload="x()"><g/></svg>`, " Paveikslas ");
  assert.strictEqual(s.getAttribute("viewBox"), "0 0 20 10");
  ["width", "height", "style", "onload"].forEach((n) => assert.strictEqual(s.getAttribute(n), null, n));
  assert.strictEqual(s.getAttribute("role"), "img");
  assert.strictEqual(s.getAttribute("aria-label"), "Paveikslas");
  assert.strictEqual(s.getAttribute("class"), "item-svg");
  assert.strictEqual(build(`<svg ${NS}><g/></svg>`, ""), null);
  assert.strictEqual(build("<svg><g/></svg>", "alt"), null); // no SVG namespace
  assert.strictEqual(build(`<svg ${NS}>${" ".repeat(4096)}</svg>`, "alt"), null);
});
