// @ts-check
'use strict';

// Mission 26 Flight 1: the pure decisions behind "a PDF link opens in the tab" and "a download a page starts
// without a click is blocked". Electron-free and side-effect-free; the session-runtime header pass and the
// download registrar read the facts and act on what these return.
//
//   isPdfLike(...)                 DD2a - the ONE PDF-like predicate (a response, or a DownloadItem's facts)
//   rewritePdfResponse(...)        DD2  - attachment -> inline / generic binary -> application/pdf, GET navigations only
//   decideDownload(facts)          DD3  - save | block | divert, in the flight's rule order (rules 3 and 4 retired)

/** Chromium's user activation lasts about this long; a click this recent counts for a page-opened tab (DD14). */
const ACTIVATION_WINDOW_MS = 5000;

const GENERIC_BINARY_TYPES = new Set([
  'application/octet-stream',
  'binary/octet-stream',
  'application/x-download',
  'application/force-download'
]);

/** @param {unknown} value @returns {string[]} */
function stringsOf(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((v) => typeof v === 'string');
  return [];
}

/**
 * The header whose name matches case-insensitively: `{ key, values }` or `null`.
 * @param {any} headers @param {string} name
 */
function findHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return null;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return key === undefined ? null : { key, raw: headers[key], values: stringsOf(headers[key]) };
}

/** Split on `sep` outside double quotes (a quoted filename may hold `;` or `,`). @param {string} text @param {string} sep */
function splitOutsideQuotes(text, sep) {
  const parts = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && quoted && i + 1 < text.length) {
      current += ch + text[++i];
      continue;
    }
    if (ch === '"') quoted = !quoted;
    if (ch === sep && !quoted) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

/** @param {string} raw */
function unquote(raw) {
  const v = raw.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) return v.slice(1, -1).replace(/\\(.)/g, '$1');
  return v;
}

/** @param {string} value an RFC 5987 ext-value: charset'lang'pct-encoded */
function decodeExtValue(value) {
  const m = /^([^']*)'[^']*'(.*)$/s.exec(value);
  if (!m) return value;
  try {
    return decodeURIComponent(m[2]);
  } catch {
    return m[2];
  }
}

/**
 * Every disposition element of the header values: `{ type, params }` (`type` lowercased, params lowercased
 * names -> raw values). A comma-joined value yields several elements.
 * @param {string[]} values
 */
function dispositionElements(values) {
  const elements = [];
  for (const value of values) {
    for (const piece of splitOutsideQuotes(value, ',')) {
      const segments = splitOutsideQuotes(piece, ';');
      const type = (segments[0] || '').trim().toLowerCase();
      if (type === '') continue;
      /** @type {Record<string, string>} */
      const params = {};
      for (const seg of segments.slice(1)) {
        const eq = seg.indexOf('=');
        if (eq < 0) continue;
        const name = seg.slice(0, eq).trim().toLowerCase();
        if (name !== '' && !(name in params)) params[name] = seg.slice(eq + 1);
      }
      elements.push({ type, params });
    }
  }
  return elements;
}

/** `filename*` (RFC 5987, quoted or not) beats `filename`. @param {string[]} values @returns {string} */
function dispositionFilename(values) {
  for (const { params } of dispositionElements(values)) {
    if (typeof params['filename*'] === 'string') {
      const name = decodeExtValue(unquote(params['filename*'])).trim();
      if (name !== '') return name;
    }
    if (typeof params.filename === 'string') {
      const name = unquote(params.filename).trim();
      if (name !== '') return name;
    }
  }
  return '';
}

/** @param {string[]} values */
function hasAttachment(values) {
  return dispositionElements(values).some((e) => e.type === 'attachment');
}

/** @param {unknown} url @returns {string} */
function urlLastSegment(url) {
  if (typeof url !== 'string') return '';
  try {
    const seg = new URL(url).pathname.split('/').pop() || '';
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  } catch {
    return '';
  }
}

/** @param {unknown} contentType @returns {string} lowercased type/subtype, parameters dropped */
function mimeBase(contentType) {
  if (typeof contentType !== 'string') return '';
  return (contentType.split(';')[0] || '').trim().toLowerCase();
}

/**
 * DD2a - "PDF-like": the type is `application/pdf` (parameters ignored, case-insensitive), OR it is a generic
 * binary type (or empty) AND the file name ends `.pdf` (case-insensitive). The name is the `Content-Disposition`
 * `filename*` then `filename`, else the item's own file name, else the last path segment of the URL.
 * @param {{ contentType?: unknown, contentDisposition?: unknown, filename?: unknown, url?: unknown }} parts
 * @returns {boolean}
 */
function isPdfLike({ contentType, contentDisposition, filename, url } = {}) {
  const base = mimeBase(contentType);
  if (base === 'application/pdf') return true;
  if (base !== '' && !GENERIC_BINARY_TYPES.has(base)) return false;
  const name =
    dispositionFilename(stringsOf(contentDisposition)) ||
    (typeof filename === 'string' ? filename.trim() : '') ||
    urlLastSegment(url);
  return /\.pdf$/i.test(name.trim());
}

/** @param {unknown} status */
function isSuccessStatus(status) {
  return typeof status === 'number' && status >= 200 && status <= 299;
}

/**
 * DD2: the response-header rewrite for the session's `onHeadersReceived`. Returns `null` when nothing is to be
 * done (the caller passes the original headers through byte-for-byte), else `{ headers, mark }`:
 *  - `headers` (or `null` for "unchanged") - a copy with `Content-Disposition: attachment` made `inline` (keeping
 *    its parameters) and a generic-binary or empty `Content-Type` made `application/pdf`; original key case kept;
 *  - `mark` - true for a PDF-like response deliberately NOT rewritten (a non-GET navigation or a subframe), so
 *    `will-download` can recognise it (DD7a).
 * Scope: only `mainFrame` + `GET` + 2xx + a web guest rewrites; nothing ever becomes anything but `application/pdf`.
 * @param {{ resourceType?: unknown, method?: unknown, statusCode?: unknown, webContentsId?: unknown, url?: unknown }} details
 * @param {Record<string, any>} headers
 * @param {{ isWebGuestWcId?: (id: unknown) => boolean }} deps
 * @returns {{ headers: Record<string, any> | null, mark: boolean } | null}
 */
function rewritePdfResponse(details, headers, deps) {
  if (!details || typeof details !== 'object' || !headers || typeof headers !== 'object') return null;
  if (!deps || typeof deps.isWebGuestWcId !== 'function') return null;
  if (deps.isWebGuestWcId(details.webContentsId) !== true) return null;
  const type = findHeader(headers, 'content-type');
  const disposition = findHeader(headers, 'content-disposition');
  const pdfLike = isPdfLike({
    contentType: type ? type.values[0] : undefined,
    contentDisposition: disposition ? disposition.values : undefined,
    url: details.url
  });
  if (!pdfLike) return null;

  const rewritable =
    details.resourceType === 'mainFrame' && details.method === 'GET' && isSuccessStatus(details.statusCode);
  if (!rewritable) {
    const left =
      details.resourceType === 'subFrame' || (details.resourceType === 'mainFrame' && details.method !== 'GET');
    return left ? { headers: null, mark: true } : null;
  }

  /** @type {Record<string, any>} */
  const next = { ...headers };
  let changed = false;
  if (mimeBase(type ? type.values[0] : undefined) !== 'application/pdf') {
    const typeIsArray = type ? Array.isArray(type.raw) : false;
    next[type ? type.key : 'Content-Type'] = typeIsArray ? ['application/pdf'] : 'application/pdf';
    changed = true;
  }
  if (disposition && hasAttachment(disposition.values)) {
    const rewritten = disposition.values.map((value) =>
      splitOutsideQuotes(value, ',')
        .map((piece) => piece.replace(/^(\s*)attachment(?=\s*(?:;|$))/i, '$1inline'))
        .join(',')
    );
    next[disposition.key] = Array.isArray(disposition.raw) ? rewritten : rewritten[0];
    changed = true;
  }
  return changed ? { headers: next, mark: false } : null;
}

/** @param {unknown} url @returns {string | null} the origin, or null for anything that is not a parseable URL */
function originOf(url) {
  if (typeof url !== 'string' || url === '') return null;
  try {
    const o = new URL(url).origin;
    return o === 'null' ? null : o;
  } catch {
    return null;
  }
}

/** @param {unknown} url */
const isUncommitted = (url) => url === '' || url === 'about:blank';

/**
 * @typedef {object} DownloadFacts
 * @property {boolean} [pendingMatched]      a media-panel record matched (rule 1)
 * @property {'web'|'other'|'none'} [contentsKind]  a web tab/popup guest, some other contents, or none (rule 2)
 * @property {boolean} [gesture]             `hasUserGesture()`; absent = unknown
 * @property {string} [initiator]            `getInitiatorOrigin()`; absent = unknown, `''` = browser-initiated
 * @property {string} [contentsUrl]          the contents' own committed URL; absent = unknown
 * @property {string} [url]                  the item's final address (`getURL()`)
 * @property {string} [chain0]               the first address of the chain
 * @property {string} [mime] @property {string} [filename] @property {string} [contentDisposition]
 * @property {boolean} [markerLeftAsDownload] a DD7a mark for (contents, final address)
 * @property {{ clicked: boolean } | null} [pageOpenStamp]  DD14, read only for an uncommitted contents
 * @property {boolean} [operatorNavMark]     DD16: the operator navigated this tab (fixed navigation verbs / automation ops)
 * @property {boolean} [loopGuardHit]        rule 11
 * @property {boolean} [isSafeUrl]           `isSafeTabUrl(chain0)` (absent = not safe)
 */

/**
 * DD3: ONE decision for a `will-download`. Rules in order (first match wins): 1 pending media; 2 no web guest;
 * 5a/5b/5c the no-click block; 6 left-as-download mark; 7 not http(s)/unsafe; 8 not PDF-like; 9 already showing;
 * 10 initiator not the tab's own origin; 11 loop guard; 12 divert. (Rules 3 and 4 are retired - DD15.)
 * `consume` names the one-shot marks the decision relied on, for the caller to spend.
 * @param {DownloadFacts} facts
 * @returns {{ verdict: 'save'|'block'|'divert', reason: string, consume?: Array<'left-as-download'|'operator-navigation'> }}
 */
function decideDownload(facts) {
  const f = facts && typeof facts === 'object' ? facts : {};
  /** @type {Array<'left-as-download'|'operator-navigation'>} */
  const consume = [];
  const result = (/** @type {'save'|'block'|'divert'} */ verdict, /** @type {string} */ reason) =>
    consume.length > 0 ? { verdict, reason, consume } : { verdict, reason };

  if (f.pendingMatched === true) return result('save', 'pending-media'); // rule 1
  if (f.contentsKind !== 'web') return result('save', 'not-web-guest'); // rule 2

  // An unknown MIME type (the accessor threw or is missing) is not PDF-like.
  const pdfLike =
    typeof f.mime === 'string' &&
    isPdfLike({
      contentType: f.mime,
      contentDisposition: f.contentDisposition,
      filename: f.filename,
      url: f.url
    });

  // Rule 5 (DD11, DD14, DD15, DD16): a download nobody clicked for.
  if (typeof f.gesture !== 'boolean') return result('save', 'gesture-unknown'); // never block, never divert
  if (f.gesture === false) {
    if (typeof f.initiator === 'string' && f.initiator !== '') {
      return result('block', 'no-click-page'); // 5a: a page started it
    }
    if (f.initiator === '' && typeof f.contentsUrl === 'string') {
      if (isUncommitted(f.contentsUrl)) {
        // 5b: a tab or popup opened a moment ago - what opened it?
        if (f.pageOpenStamp && f.pageOpenStamp.clicked === false) return result('block', 'no-click-opened-tab');
      } else if (f.operatorNavMark === true) {
        consume.push('operator-navigation'); // 5c: the operator navigated this tab
      } else {
        // 5c: a browser-initiated load in an existing tab. Only the viewer's own Save is let through
        // without a mark - the tab already shows this very PDF.
        const viewerSave = f.contentsUrl === f.url && f.url === f.chain0 && pdfLike;
        if (!viewerSave) return result('block', 'no-click-unmarked-load');
      }
    }
  }

  if (f.markerLeftAsDownload === true) {
    consume.push('left-as-download');
    return result('save', 'left-as-download'); // rule 6
  }
  if (typeof f.chain0 !== 'string' || !/^https?:/i.test(f.chain0) || f.isSafeUrl !== true) {
    return result('save', 'not-http'); // rule 7: blob:, data:, anything unsafe
  }
  if (!pdfLike) return result('save', 'not-pdf'); // rule 8
  if (typeof f.contentsUrl === 'string' && f.contentsUrl !== '' && f.contentsUrl === f.url) {
    return result('save', 'already-showing'); // rule 9
  }
  const tabOrigin = originOf(f.contentsUrl);
  if (tabOrigin === null || typeof f.initiator !== 'string' || f.initiator !== tabOrigin) {
    return result('save', 'cross-origin-frame'); // rule 10
  }
  if (f.loopGuardHit === true) return result('save', 'loop-guard'); // rule 11
  return result('divert', 'pdf-link'); // rule 12
}

module.exports = { ACTIVATION_WINDOW_MS, isPdfLike, rewritePdfResponse, decideDownload, originOf };
