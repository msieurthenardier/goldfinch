// @ts-check
'use strict';

// The one in-memory store behind Mission 26's download / PDF policy (flight DD7a, DD7b, DD14, DD16).
// Electron-free; the clock is injected. Every kind is age-checked at READ (a stale entry is never
// honoured, whether or not an add has pruned it yet) and pruned on ADD. Nothing here persists.
//
//   left-as-download   key (wcId, final-hop URL)   30 s   consumed by the registrar when it decides on it
//   diverted           key (wcId, chain[0] URL)    30 s   the loop guard; age-checked, not consumed
//   page-open FIFO     key normalized URL          30 s   one entry `{ clicked, at }` shifted per script-opened create
//   activation         key wcId                    n/a    the last real activation input on a guest (a timestamp)
//   operator-nav       key wcId                    30 s   written by the operator's navigations (DD16), consumed
//
// A wcId must be a finite integer and a URL a non-empty string that parses; anything else is refused
// BEFORE it is compared (no entry written, every read misses), so an array or an object can never match.

const MARKER_TTL_MS = 30_000;
const LOOP_GUARD_TTL_MS = 30_000;
const PAGE_OPEN_TTL_MS = 30_000;
const OPERATOR_NAV_TTL_MS = 30_000;

/** @param {unknown} id @returns {id is number} */
function validId(id) {
  return typeof id === 'number' && Number.isInteger(id);
}

/** @param {unknown} url @returns {string | null} */
function normalizeUrl(url) {
  if (typeof url !== 'string' || url === '') return null;
  try {
    return new URL(url).href;
  } catch {
    return null;
  }
}

/** @param {{ now?: () => number }} [deps] */
function createDownloadMarkers({ now = Date.now } = {}) {
  /** @type {Map<string, number>} */
  const leftAsDownload = new Map();
  /** @type {Map<string, number>} */
  const diverted = new Map();
  /** @type {Map<string, Array<{ clicked: boolean, at: number }>>} */
  const pageOpen = new Map();
  /** @type {Map<number, number>} */
  const activation = new Map();
  /** @type {Map<number, number>} */
  const operatorNav = new Map();

  /** @param {Map<string | number, number>} map @param {number} ttl */
  const pruneStamps = (map, ttl) => {
    const cutoff = now() - ttl;
    for (const [k, at] of map) if (at < cutoff) map.delete(k);
  };
  const prunePageOpen = () => {
    const cutoff = now() - PAGE_OPEN_TTL_MS;
    for (const [k, list] of pageOpen) {
      const kept = list.filter((e) => e.at >= cutoff);
      if (kept.length === 0) pageOpen.delete(k);
      else if (kept.length !== list.length) pageOpen.set(k, kept);
    }
  };

  /** @param {number} wcId @param {string} href */
  const urlKey = (wcId, href) => `${wcId} ${href}`;
  /** @param {Map<string, number>} map @param {unknown} wcId @param {unknown} url @param {number} ttl */
  const fresh = (map, wcId, url, ttl) => {
    if (!validId(wcId)) return null;
    const href = normalizeUrl(url);
    if (href === null) return null;
    const key = urlKey(wcId, href);
    const at = map.get(key);
    if (at === undefined) return null;
    if (now() - at > ttl) {
      map.delete(key);
      return null;
    }
    return key;
  };
  /** @param {Map<string, number>} map @param {unknown} wcId @param {unknown} url @param {number} ttl */
  const addUrlKeyed = (map, wcId, url, ttl) => {
    if (!validId(wcId)) return false;
    const href = normalizeUrl(url);
    if (href === null) return false;
    pruneStamps(map, ttl);
    map.set(urlKey(wcId, href), now());
    return true;
  };

  /** @param {unknown} wcId */
  function hasOperatorNavigation(wcId) {
    if (!validId(wcId)) return false;
    const at = operatorNav.get(wcId);
    if (at === undefined) return false;
    if (now() - at > OPERATOR_NAV_TTL_MS) {
      operatorNav.delete(wcId);
      return false;
    }
    return true;
  }

  return {
    // --- DD7a: a PDF-like response the header pass deliberately left as a download ---
    markLeftAsDownload: (/** @type {unknown} */ wcId, /** @type {unknown} */ url) =>
      addUrlKeyed(leftAsDownload, wcId, url, MARKER_TTL_MS),
    hasLeftAsDownload: (/** @type {unknown} */ wcId, /** @type {unknown} */ url) =>
      fresh(leftAsDownload, wcId, url, MARKER_TTL_MS) !== null,
    consumeLeftAsDownload(/** @type {unknown} */ wcId, /** @type {unknown} */ url) {
      const key = fresh(leftAsDownload, wcId, url, MARKER_TTL_MS);
      if (key === null) return false;
      leftAsDownload.delete(key);
      return true;
    },

    // --- DD3 rule 11: the loop guard ---
    noteDiverted: (/** @type {unknown} */ wcId, /** @type {unknown} */ url) =>
      addUrlKeyed(diverted, wcId, url, LOOP_GUARD_TTL_MS),
    wasDiverted: (/** @type {unknown} */ wcId, /** @type {unknown} */ url) =>
      fresh(diverted, wcId, url, LOOP_GUARD_TTL_MS) !== null,

    // --- DD14: the page-open FIFO (tabs only; popups carry the stamp on their registry entry) ---
    pushPageOpen(/** @type {unknown} */ url, /** @type {unknown} */ clicked) {
      const href = normalizeUrl(url);
      if (href === null || typeof clicked !== 'boolean') return false;
      prunePageOpen();
      const list = pageOpen.get(href) || [];
      list.push({ clicked, at: now() });
      pageOpen.set(href, list);
      return true;
    },
    /** One entry per script-opened create; an empty queue (or only stale entries) reads UNCLICKED. */
    shiftPageOpen(/** @type {unknown} */ url) {
      const href = normalizeUrl(url);
      if (href === null) return { clicked: false };
      const list = pageOpen.get(href);
      const cutoff = now() - PAGE_OPEN_TTL_MS;
      while (list && list.length > 0) {
        const entry = /** @type {{ clicked: boolean, at: number }} */ (list.shift());
        if (list.length === 0) pageOpen.delete(href);
        if (entry.at >= cutoff) return { clicked: entry.clicked };
      }
      pageOpen.delete(href);
      return { clicked: false };
    },

    // --- DD14: the last real activation input on a guest ---
    noteActivation(/** @type {unknown} */ wcId) {
      if (!validId(wcId)) return false;
      activation.set(wcId, now());
      return true;
    },
    /** True iff an activation input reached the guest within `windowMs`. */
    wasActivatedWithin(/** @type {unknown} */ wcId, /** @type {unknown} */ windowMs) {
      if (!validId(wcId) || typeof windowMs !== 'number' || !(windowMs >= 0)) return false;
      const at = activation.get(wcId);
      return at !== undefined && now() - at <= windowMs;
    },
    forgetActivation(/** @type {unknown} */ wcId) {
      if (validId(wcId)) activation.delete(wcId);
    },

    // --- DD16: an operator-driven navigation of this tab ---
    markOperatorNavigation(/** @type {unknown} */ wcId) {
      if (!validId(wcId)) return false;
      pruneStamps(operatorNav, OPERATOR_NAV_TTL_MS);
      operatorNav.set(wcId, now());
      return true;
    },
    hasOperatorNavigation,
    consumeOperatorNavigation(/** @type {unknown} */ wcId) {
      if (!hasOperatorNavigation(wcId)) return false;
      operatorNav.delete(/** @type {number} */ (wcId));
      return true;
    },
    clearOperatorNavigation(/** @type {unknown} */ wcId) {
      if (validId(wcId)) operatorNav.delete(wcId);
    }
  };
}

module.exports = { createDownloadMarkers, MARKER_TTL_MS, LOOP_GUARD_TTL_MS, PAGE_OPEN_TTL_MS, OPERATOR_NAV_TTL_MS };
