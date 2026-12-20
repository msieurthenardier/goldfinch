'use strict';

// The one site predicate behind the privacy panel's Cookies card (sortie 12, DD1).
// Electron-free; `registrableDomain` / `hostnameOf` are injected (src/main/trackers.js).
// BOTH `privacy-cookies` and `privacy-clear-cookies` call these, so the count, the list
// and the clear cannot disagree about what "this site's cookie" means.

/** Most cookies `privacy-cookies` sends the chrome; the panel renders fewer (COOKIE_LIST_RENDER_CAP). */
const SITE_COOKIE_LIST_CAP = 300;

/**
 * The page's site (registrable domain) for an http(s) URL; '' for anything else
 * (other schemes, unparsable, empty, non-string).
 * @param {any} url
 * @param {{ registrableDomain: (h: string) => string, hostnameOf: (u: string) => string }} deps
 * @returns {string}
 */
function siteOf(url, { registrableDomain, hostnameOf }) {
  if (typeof url !== 'string' || url === '') return '';
  try {
    const { protocol } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return '';
    const host = hostnameOf(url).replace(/^\[|\]$/g, '');
    return host ? registrableDomain(host) || '' : '';
  } catch {
    return '';
  }
}

/**
 * True iff the cookie belongs to `site` (never for an empty / non-string site).
 * @param {any} cookie
 * @param {any} site
 * @param {{ registrableDomain: (h: string) => string }} deps
 * @returns {boolean}
 */
function isSiteCookie(cookie, site, { registrableDomain }) {
  if (typeof site !== 'string' || site === '') return false;
  if (!cookie || typeof cookie.domain !== 'string') return false;
  return registrableDomain(cookie.domain.replace(/^\./, '')) === site;
}

module.exports = { siteOf, isSiteCookie, SITE_COOKIE_LIST_CAP };
