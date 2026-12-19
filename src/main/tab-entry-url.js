// @ts-check
'use strict';

// Mission 20 Flight 1 (DD4): the single substitution point for "what URL does
// this tab entry actually show." Chromium commits a failed navigation to a
// `chrome-error://chromewebdata/` document; `effectiveUrl` hides that from
// every consumer (the `did-navigate` push, the session snapshot, the
// closed-tab-stack capture) so none of them special-cases the scheme itself.
//
// Order-independent by design (leg-1 DD4 refinement): substitutes whenever the
// LIVE URL is a chrome-error: URL and `lastRequestedUrl` is non-null — not
// only while `entry.loadFailure` is set. The error document's own
// `did-navigate` may fire BEFORE `did-fail-load` records the failure, so a
// predicate gated on `loadFailure` would miss that ordering; reading the live
// URL directly is safe either way.
//
// Electron-free (the settings-store.js / bookmarks-store.js precedent): a CJS
// `require` of the ESM shared model, the established main-side pattern.

const { isChromeErrorUrl } = require('../shared/load-failure');
const {
  displayUrl,
  addressForChrome,
  capDisplayUrl,
  failureForChrome,
  crashForChrome
} = require('../shared/display-url');
const { cleanDisplayText } = require('./display-text');

/**
 * @param {{ view: { webContents: { getURL: () => string } }, lastRequestedUrl?: string | null }} entry
 * @returns {string}
 */
function effectiveUrl(entry) {
  const url = entry.view.webContents.getURL();
  if (isChromeErrorUrl(url) && entry.lastRequestedUrl) return entry.lastRequestedUrl;
  return url;
}

/**
 * The address to load when the chrome asks to navigate a tab. The chrome only ever holds the
 * credential-free DISPLAY form of an address (leg `prompts-and-bounds`), so a Retry from the
 * load-failure panel arrives without the `user:pass@` the failed load carried. ONLY a tab that is
 * currently in the load-failure state qualifies, and only against that failure's own recorded
 * address: when the requested address is EXACTLY the display form of it and it carries credentials,
 * return the recorded one. Anything else - no failure record, a different address, an address
 * without credentials - comes back unchanged. The last-requested address is deliberately NOT a
 * candidate (it is written on every main-frame navigation, page-initiated ones included).
 * @param {{ loadFailure?: { url?: unknown } | null } | null | undefined} entry
 * @param {string} requested
 * @returns {string}
 */
function restoreRecordedCredentials(entry, requested) {
  if (!entry || typeof requested !== 'string') return requested;
  const { loadFailure } = entry;
  const failed = loadFailure && loadFailure.url;
  if (typeof failed === 'string' && failed !== requested && displayUrl(failed) === requested) return failed;
  return requested;
}

/**
 * The fixed address shown for a `goldfinch-file:` address that is not one of this tab's own (leg
 * `local-pdf-chrome`): a token is never displayed, so a foreign or unparsable one carries no host.
 */
const LOCAL_PDF_FIXED_ADDRESS = 'goldfinch-file:';

/** @param {unknown} url */
const isLocalPdfScheme = (url) => typeof url === 'string' && /^goldfinch-file:/i.test(url.trimStart());

/**
 * Mission 26 Flight 2 (leg `local-pdf-open`, DD3; widened in leg `local-pdf-chrome`): the ONE helper every
 * site that pushes a tab's address to the chrome goes through. A local-PDF entry's real address is a
 * `goldfinch-file://<token>/<name>` URL that must never reach the chrome (the token is the key to the file);
 * the operator is shown the PATH instead, cleaned of control and format characters and cut like any displayed
 * address. A live entry shows its path for any address. After the tab has left the document (Back to a revoked
 * address) the entry no longer holds the token, but `entry.localPdfSeen` (token host -> display path, written
 * at create, never cleared) still names it: ANY `goldfinch-file:` address whose host is in it shows that path,
 * and every other `goldfinch-file:` address (foreign, unknown, unparsable) shows the fixed string
 * `goldfinch-file:` with no host. Every other address gets today's `addressForChrome` byte for byte. Display
 * only: navigation, reload and the snapshot keep the real address.
 * @param {{ localPdf?: { displayPath?: unknown } | null, localPdfSeen?: Map<string, string> | null } | null | undefined} entry
 * @param {unknown} url
 * @returns {string}
 */
function chromeAddressFor(entry, url) {
  const local = entry && entry.localPdf;
  if (local && typeof local.displayPath === 'string') {
    return capDisplayUrl(cleanDisplayText(local.displayPath, 1 << 20));
  }
  if (!isLocalPdfScheme(url)) return addressForChrome(url);
  try {
    const host = new URL(/** @type {string} */ (url)).host.toLowerCase();
    const seen = entry && entry.localPdfSeen instanceof Map ? entry.localPdfSeen.get(host) : undefined;
    if (typeof seen === 'string') return capDisplayUrl(cleanDisplayText(seen, 1 << 20));
  } catch {
    // unparsable: the fixed string
  }
  return LOCAL_PDF_FIXED_ADDRESS;
}

/**
 * A load-failure record as the chrome is shown it. For a local-PDF entry, or a record whose address is a
 * `goldfinch-file:` one (a revoked token), the address is the display path / fixed string; otherwise today's
 * `failureForChrome` (credential-free, NOT cut: Retry matches it exactly).
 * @template {{ url?: string } | null | undefined} T
 * @param {{ localPdf?: { displayPath?: unknown } | null, localPdfSeen?: Map<string, string> | null } | null | undefined} entry
 * @param {T} failure
 * @returns {T}
 */
function failureForEntry(entry, failure) {
  if (failure && typeof failure.url === 'string' && ((entry && entry.localPdf) || isLocalPdfScheme(failure.url))) {
    return /** @type {T} */ ({ ...failure, url: chromeAddressFor(entry, failure.url) });
  }
  return failureForChrome(failure);
}

/**
 * A crash record as the chrome is shown it: the display path for a local-PDF entry or a `goldfinch-file:`
 * address, else `crashForChrome`.
 * @template {{ url?: string } | null | undefined} T
 * @param {{ localPdf?: { displayPath?: unknown } | null, localPdfSeen?: Map<string, string> | null } | null | undefined} entry
 * @param {T} crash
 * @returns {T}
 */
function crashForEntry(entry, crash) {
  if (crash && typeof crash.url === 'string' && ((entry && entry.localPdf) || isLocalPdfScheme(crash.url))) {
    return /** @type {T} */ ({ ...crash, url: chromeAddressFor(entry, crash.url) });
  }
  return crashForChrome(crash);
}

/**
 * The page title as the chrome is shown it. The load-failure/404 document of a local-PDF address titles
 * itself with its own address, which carries the token: for a local-PDF entry a title that contains any seen
 * token host (compared lowercase) is replaced with the file name.
 * @param {{ localPdf?: { fileName?: unknown } | null, localPdfSeen?: Map<string, string> | null } | null | undefined} entry
 * @param {unknown} title
 * @returns {unknown}
 */
function titleForEntry(entry, title) {
  if (!entry || !entry.localPdf || typeof title !== 'string') return title;
  const seen = entry.localPdfSeen instanceof Map ? entry.localPdfSeen : null;
  if (!seen) return title;
  const lower = title.toLowerCase();
  for (const host of seen.keys()) {
    if (lower.includes(host)) {
      return typeof entry.localPdf.fileName === 'string' ? entry.localPdf.fileName : 'PDF';
    }
  }
  return title;
}

/**
 * Is `committed` the token address `tokenAddress` - same scheme, host and path, the fragment ignored (a
 * `#page=` change is an in-page navigation and never revokes)? A chrome-error or any other address is not.
 * @param {unknown} committed
 * @param {unknown} tokenAddress
 * @returns {boolean}
 */
function isSameLocalPdfAddress(committed, tokenAddress) {
  if (typeof committed !== 'string' || typeof tokenAddress !== 'string') return false;
  try {
    const a = new URL(committed);
    const b = new URL(tokenAddress);
    return a.protocol === b.protocol && a.host === b.host && a.pathname === b.pathname;
  } catch {
    return false;
  }
}

/**
 * Leg `local-pdf-history-rearm`: the token this tab itself once served that `url` names, else null. `url` must
 * be a `goldfinch-file:` address whose (lowercased) host is a key of `entry.localPdfSeen`. Never throws.
 * @param {{ localPdfSeen?: Map<string, string> | null } | null | undefined} entry
 * @param {unknown} url
 * @returns {string | null}
 */
function ownLocalPdfTokenFor(entry, url) {
  if (!entry || !(entry.localPdfSeen instanceof Map) || typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'goldfinch-file:') return null;
    const host = u.host.toLowerCase();
    return entry.localPdfSeen.has(host) ? host : null;
  } catch {
    return null;
  }
}

/**
 * The tab's own local-PDF document `url` names, with the address rebuilt as at create from the store's
 * recorded file name: the token host, the exact path (fragment ignored) and the store's exact `wcId` binding
 * must all agree. Anything else (a web address, another tab's token, a different path) is null.
 * @param {{ localPdfSeen?: Map<string, string> | null } | null | undefined} entry
 * @param {unknown} url
 * @param {{ fileNameOf: (token: unknown, wcId: unknown) => string | null } | null | undefined} store
 * @param {unknown} wcId
 * @returns {{ token: string, address: string, fileName: string, displayPath: string } | null}
 */
function ownLocalPdfDocumentFor(entry, url, store, wcId) {
  const token = ownLocalPdfTokenFor(entry, url);
  if (!token || !store || !entry || !(entry.localPdfSeen instanceof Map)) return null;
  const fileName = store.fileNameOf(token, wcId);
  const displayPath = entry.localPdfSeen.get(token);
  if (typeof fileName !== 'string' || typeof displayPath !== 'string') return null;
  const address = `goldfinch-file://${token}/${encodeURIComponent(fileName)}`;
  return isSameLocalPdfAddress(url, address) ? { token, address, fileName, displayPath } : null;
}

module.exports = {
  ownLocalPdfTokenFor,
  ownLocalPdfDocumentFor,
  effectiveUrl,
  restoreRecordedCredentials,
  chromeAddressFor,
  failureForEntry,
  crashForEntry,
  titleForEntry,
  isSameLocalPdfAddress
};
