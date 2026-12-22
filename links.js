// The address of a set's printable sheet (SPEC.md §5.2).
//
//   NMPPLinks.safeLink(url, base) -> an address ready for href, or null
//
// Only a full `https://` address or a path on this site gives a link; `base`
// is the page's own address (left out: the current one). Pure, so node can
// test it (tests/links.test.js).
(function (global) {
  "use strict";

  function safeLink(url, base) {
    if (typeof url !== "string") return null;
    var text = url.trim();
    if (text === "") return null;
    var here, target;
    try {
      here = new URL(base || global.location.href);
      target = new URL(text, here);
    } catch (e) {
      return null;
    }
    if (/^https:\/\//i.test(text)) return target.protocol === "https:" ? target.href : null;
    if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return null; // any other scheme
    // a path: it must still be a web address on the page's own site
    if (!/^https?:$/.test(target.protocol) || target.origin !== here.origin) return null;
    return target.href;
  }

  global.NMPPLinks = { safeLink: safeLink };
})(window);
