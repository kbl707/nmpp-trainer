// Inline-SVG sanitiser for `data.svg` (SPEC.md §5.3).
//
// Task content is written by the parent/Claude, but it is still injected into
// the page, so the markup is parsed as XML and rebuilt node by node — never
// assigned with innerHTML — keeping only the elements and attributes listed
// below. Nothing on the lists can run code or load an outside address.
//
//   NMPPSvg.build(markup, alt) -> an <svg> element ready to insert, or null
//
// null (nothing rendered) when: no/blank alt text, markup over 4 KB, not
// well-formed XML, or the root is not <svg>. Exposed on `window` so the same
// code can be exercised by a test page without the rest of the app.
(function (global) {
  "use strict";

  var MAX_BYTES = 4096;
  var SVG_NS = "http://www.w3.org/2000/svg";
  var XML_NS = "http://www.w3.org/XML/1998/namespace";
  var XMLNS_NS = "http://www.w3.org/2000/xmlns/";
  var XLINK_NS = "http://www.w3.org/1999/xlink";

  function set(names) {
    var out = Object.create(null);
    names.split(/\s+/).forEach(function (n) { if (n) out[n] = true; });
    return out;
  }

  // The elements a picture may use (exact names, SVG namespace only); any other
  // is removed together with everything inside it.
  var ELEMENTS = set(
    "svg g defs symbol use title desc path rect circle ellipse line polyline polygon " +
    "text tspan textPath linearGradient radialGradient stop clipPath mask pattern marker"
  );

  // How things are painted: allowed as attributes, and inside style="…".
  var PAINT = set(
    "fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin " +
    "stroke-miterlimit stroke-dasharray stroke-dashoffset vector-effect paint-order color opacity " +
    "display visibility overflow clip-path clip-rule mask marker-start marker-mid marker-end " +
    "stop-color stop-opacity shape-rendering text-rendering " +
    "font-family font-size font-style font-weight font-variant font-stretch letter-spacing word-spacing " +
    "text-anchor text-decoration dominant-baseline alignment-baseline baseline-shift writing-mode direction"
  );

  // Where things are and how big.
  var GEOMETRY = set(
    "id viewBox preserveAspectRatio width height x y x1 y1 x2 y2 cx cy r rx ry fx fy fr dx dy d points " +
    "transform rotate textLength lengthAdjust pathLength startOffset offset spreadMethod " +
    "gradientUnits gradientTransform patternUnits patternContentUnits patternTransform " +
    "clipPathUnits maskUnits maskContentUnits markerWidth markerHeight markerUnits refX refY orient"
  );

  // The only elements whose href means "draw / take from this one".
  var HREF_ELEMENTS = set("use textPath linearGradient radialGradient pattern");

  // Colours and transforms; url(…) is checked on its own.
  var FUNCTIONS = set("rgb rgba hsl hsla matrix translate translatex translatey scale scalex scaley rotate skewx skewy");

  function byteLength(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s).length;
    return unescape(encodeURIComponent(s)).length;
  }

  // A value may call only the functions above, or url(#id) of this picture.
  // No backslash: a CSS escape could spell another function's name.
  function safeValue(value) {
    if (value.indexOf("\\") !== -1) return false;
    var rest = value.replace(/url\(\s*(["']?)#[^\s"'()]+\1\s*\)/gi, " ");
    var calls = rest.match(/[^\s,;:()]*\s*\(/g) || [];
    return calls.every(function (c) { return FUNCTIONS[c.slice(0, -1).trim().toLowerCase()] === true; });
  }

  // May this attribute stay? `space` is the attribute's namespace (null: none).
  function allowedAttribute(tag, name, space, value) {
    if (name === "xml:space" && space === XML_NS) return true;
    if (name === "href" ? !space : space === XLINK_NS && /:href$/.test(name)) {
      return HREF_ELEMENTS[tag] === true && /^\s*#\S+\s*$/.test(value);
    }
    if (space) return false;
    return (PAINT[name] === true || GEOMETRY[name] === true) && safeValue(value);
  }

  // The page's policy allows no style attribute, and a browser reports one as
  // soon as the markup is parsed, so it is parsed under another name. Only in
  // tags: neither quoted values nor the picture's text are touched.
  var STYLE = "nmpp-style";
  function renameStyles(markup) {
    return markup.replace(/<[\w:-]+(?:[^<>"']|"[^"]*"|'[^']*')*>/g, function (tag) {
      return tag.replace(/"[^"]*"|'[^']*'|(\s)style(?=\s*=)/g, function (part, space) {
        return space ? space + STYLE : part;
      });
    });
  }

  // style="fill:red; stroke:blue" -> [["fill", "red"], ["stroke", "blue"]]:
  // the allowed declarations only.
  function styleToAttributes(style) {
    var out = [];
    style.split(";").forEach(function (part) {
      var at = part.indexOf(":");
      if (at === -1) return;
      var name = part.slice(0, at).trim().toLowerCase();
      var value = part.slice(at + 1).replace(/!\s*important\s*$/i, "").trim();
      if (value && PAINT[name] === true && safeValue(value)) out.push([name, value]);
    });
    return out;
  }

  function cleanElement(el) {
    var style = el.getAttribute(STYLE);
    // iterate over a copy: we remove while looping
    Array.prototype.slice.call(el.attributes).forEach(function (attr) {
      if (attr.namespaceURI === XMLNS_NS) return; // xmlns, xmlns:xlink
      if (!allowedAttribute(el.localName, attr.name, attr.namespaceURI, attr.value)) el.removeAttribute(attr.name);
    });
    // A style goes in as plain attributes (it wins over them, as in CSS), so
    // the picture draws the same on a page that allows no inline style.
    if (style) styleToAttributes(style).forEach(function (d) { el.setAttribute(d[0], d[1]); });
  }

  function sanitizeTree(node) {
    Array.prototype.slice.call(node.childNodes).forEach(function (child) {
      if (child.nodeType === 3 || child.nodeType === 4) return; // text
      if (child.nodeType === 1 && child.namespaceURI === SVG_NS && ELEMENTS[child.localName] === true) {
        cleanElement(child);
        sanitizeTree(child);
      } else {
        node.removeChild(child);
      }
    });
  }

  function build(markup, alt) {
    if (typeof markup !== "string" || markup.trim() === "") return null;
    if (typeof alt !== "string" || alt.trim() === "") return null; // alt text is required
    if (byteLength(markup) > MAX_BYTES) return null;

    var doc;
    try {
      doc = new DOMParser().parseFromString(renameStyles(markup), "image/svg+xml");
    } catch (e) {
      return null;
    }
    if (!doc || !doc.documentElement || doc.getElementsByTagName("parsererror").length) return null;
    var root = doc.documentElement;
    if ((root.localName || "").toLowerCase() !== "svg" || root.namespaceURI !== SVG_NS) return null;

    root.removeAttribute(STYLE); // the page sizes the picture
    cleanElement(root);
    sanitizeTree(root);

    // Scale with the container: keep a viewBox, drop fixed pixel sizes.
    if (!root.getAttribute("viewBox")) {
      var w = parseFloat(root.getAttribute("width"));
      var h = parseFloat(root.getAttribute("height"));
      if (w > 0 && h > 0) root.setAttribute("viewBox", "0 0 " + w + " " + h);
    }
    root.removeAttribute("width");
    root.removeAttribute("height");
    root.setAttribute("role", "img");
    root.setAttribute("aria-label", alt.trim());
    root.setAttribute("focusable", "false");
    root.setAttribute("class", "item-svg");

    return document.importNode(root, true);
  }

  global.NMPPSvg = { build: build, MAX_BYTES: MAX_BYTES };
})(window);
