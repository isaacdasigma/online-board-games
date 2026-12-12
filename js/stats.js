/* BoardHub public counters.
   One shared number for every visitor, not one number per device.
   Service: Abacus (https://abacus.jasoncameron.dev) - free, public, no account, no key.
   Nothing secret lives in this file or in the page.

   To use a different counter service, change COUNTER below and nothing else.
   The service must answer GET <base>/hit/<namespace>/<key> with {"value": <number>}
   and GET <base>/get/<namespace>/<key> the same way. */
(function () {
  "use strict";

  var COUNTER = {
    base: "https://abacus.jasoncameron.dev",
    namespace: "boardhub-arena",
    visits: "visits",
    games: "games"
  };

  var ready = false;        // true after the page has done its automatic first game
  var visitCounted = false; // one visit per page load, never two
  var shown = { visits: null, games: null };

  // Local calendar day, e.g. "2026-12-12". Used for the daily keys.
  function dayStamp(d) {
    d = d || new Date();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  // Resolves to { ok, value }. A key that was never written reads as 0.
  function call(verb, key) {
    return fetch(COUNTER.base + "/" + verb + "/" + COUNTER.namespace + "/" + key, {
      cache: "no-store",
      credentials: "omit"
    }).then(function (res) {
      if (res.status === 404) return { ok: true, value: 0 };
      if (!res.ok) return { ok: false, value: null };
      return res.json().then(function (data) {
        var n = Number(data && data.value);
        return { ok: Number.isFinite(n), value: Number.isFinite(n) ? n : null };
      });
    }).catch(function () {
      return { ok: false, value: null };
    });
  }

  // Fixed-height line in the footer: the text fills in later and moves nothing.
  function paint() {
    var node = document.getElementById("statsLine");
    if (!node) return;
    if (shown.visits === null && shown.games === null) return;
    var fmt = function (n) { return n === null ? "\u2014" : n.toLocaleString(); };
    node.textContent = fmt(shown.visits) + " visits \u00b7 " + fmt(shown.games) + " games played";
  }

  function countVisit() {
    if (visitCounted) return;
    visitCounted = true;
    ready = true; // the automatic game on page load is not a played game

    var today = dayStamp();
    call("hit", COUNTER.visits).then(function (r) {
      if (r.ok) { shown.visits = r.value; paint(); }
    });
    call("hit", COUNTER.visits + "-" + today);
    call("get", COUNTER.games).then(function (r) {
      if (r.ok) { shown.games = r.value; paint(); }
    });
  }

  function countGame() {
    if (!ready || window.__bhStatsOff) return;
    var today = dayStamp();
    call("hit", COUNTER.games).then(function (r) {
      if (r.ok) { shown.games = r.value; paint(); }
    });
    call("hit", COUNTER.games + "-" + today);
  }

  window.BoardHubStats = {
    countVisit: countVisit,
    countGame: countGame,
    dayStamp: dayStamp
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", countVisit, { once: true });
  } else {
    countVisit();
  }
})();
