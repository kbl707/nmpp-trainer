// Sends /h/ and /l/ (once the weekly timetables) on to the day plan of the
// same child (SPEC.md §8.1). The page names its child on the script tag:
// <script src="../to-plan.js" data-who="h">.
//
//   NMPPToPlan.realDate(text)         -> "YYYY-MM-DD", or null
//   NMPPToPlan.planAddress(who, search) -> "../planas/?who=…[&date=…]"
//
// Both are pure, so node can test them (tests/to-plan.test.js).
(function (global) {
  "use strict";

  // The text itself when it is a real calendar date, else null.
  function realDate(text) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text == null ? "" : text));
    if (!m) return null;
    var t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    var same = t.getUTCFullYear() === +m[1] && t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3];
    return same ? m[0] : null;
  }

  // Only a real date is carried over from the old address.
  function planAddress(who, search) {
    var day = realDate(new URLSearchParams(search || "").get("date"));
    return "../planas/?who=" + (who === "l" ? "l" : "h") + (day ? "&date=" + day : "");
  }

  global.NMPPToPlan = { realDate: realDate, planAddress: planAddress };

  // replace: the old address does not stay in the history.
  var tag = global.document && global.document.currentScript;
  if (tag) global.location.replace(planAddress(tag.getAttribute("data-who"), global.location.search));
})(window);
