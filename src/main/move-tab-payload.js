// @ts-check
'use strict';

const { isSafeColor } = require('../shared/safe-color');
const { chromeAddressFor } = require('./tab-entry-url');

// Move-to-new-window payload rules (M09 Flight 6, DD5 + leg-4 design review H2).
// Pure, Electron-free (the window-registry / closed-tab-capture precedent) so the
// shape rules are unit-pinned offline.
//
// H2: the `tab-move-to-new-window` invoke carries the SOURCE RENDERER's strip
// snapshot — {wcId, url, title, favicon, container} — because main cannot
// rebuild everything from the wcId: a burner's synthesized container object and
// the favicon exist ONLY renderer-side. The trust domain is chrome→chrome
// (source chrome → main → target chrome), but main still SHAPE-VALIDATES the
// payload before relaying it into `adopt-tab`, and re-derives what it CAN —
// url/title come from the live webContents at SEND time (main-authoritative),
// with the renderer snapshot as the fallback.

/**
 * @typedef {{ id: string, name: string, color: string, partition: string, burner?: boolean }} ContainerSnapshot
 * @typedef {{ wcId: number, url: string, title: string, favicon: string | null, container: ContainerSnapshot, trusted?: boolean }} MoveTabPayload
 */

// Mission 13 Flight 1 / Leg 1 (DD1): data:-URL favicons (introduced by the
// jar-session favicon fetch) can run up to 512 KB. A favicon longer than that
// is normalized to null rather than refusing the whole payload — the rest of
// the snapshot (url/title/container) is still valid and the strip simply
// shows no favicon for that move.
const FAVICON_MAX_BYTES = 512 * 1024;

/**
 * Shape-validate the renderer's move payload. Returns a NORMALIZED copy (only
 * the known fields, container reduced to its five known keys) or null when the
 * shape is wrong — the handler refuses with a silent no-op, never throws.
 * @param {any} payload
 * @returns {MoveTabPayload | null}
 */
function validateMoveTabPayload(payload) {
  if (payload === null || typeof payload !== 'object') return null;
  const { wcId, url, title, favicon, container } = payload;
  if (typeof wcId !== 'number' || !Number.isInteger(wcId)) return null;
  if (typeof url !== 'string' || typeof title !== 'string') return null;
  if (favicon != null && typeof favicon !== 'string') return null;
  if (container === null || typeof container !== 'object') return null;
  if (
    typeof container.id !== 'string' ||
    typeof container.name !== 'string' ||
    typeof container.color !== 'string' ||
    typeof container.partition !== 'string'
  ) {
    return null;
  }
  // Defense-in-depth (squawk 0020): the color rides through to a chrome innerHTML
  // sink (`style="background:${color}"`) on the target window — reject rather than
  // relay an unsafe value, matching this validator's fail-closed shape discipline
  // (isSafeColor is the SAME product color domain jars.js/cleanColor gates on).
  if (!isSafeColor(container.color)) return null;
  return {
    wcId,
    url,
    title,
    favicon: typeof favicon === 'string' && favicon.length <= FAVICON_MAX_BYTES ? favicon : null,
    container: {
      id: container.id,
      name: container.name,
      color: container.color,
      partition: container.partition,
      ...(container.burner === true ? { burner: true } : {})
    }
  };
}

/**
 * Build the `adopt-tab` payload from a validated move payload + the live
 * webContents at SEND time (H2: main-authoritative url/title where readable;
 * favicon/container are renderer-only facts and ride the snapshot verbatim).
 * `wc` is duck-typed ({ isDestroyed, getURL, getTitle }) so this stays
 * Electron-free and offline-testable.
 * @param {MoveTabPayload} p
 * @param {{ isDestroyed: () => boolean, getURL: () => string, getTitle: () => string } | null} wc
 * @param {{ localPdf?: { displayPath?: unknown } | null } | null} [entry]
 *   Mission 26 Flight 2 (leg `local-pdf-open`, DD3): the tab's `tabViews` entry. For a local-PDF tab the address
 *   is the display path (never the token address) and the payload carries `localPdf: { displayPath }` so the
 *   adopting chrome keeps the flag; for every other tab the payload is unchanged.
 * @returns {{ wcId: number, url: string, title: string, favicon: string | null, container: ContainerSnapshot, trusted: boolean, localPdf?: { displayPath: string } }}
 */
function buildAdoptPayload(p, wc, entry) {
  const live = wc && !wc.isDestroyed() ? wc : null;
  return {
    wcId: p.wcId,
    // Display only: the chrome shows this in the strip / address bar and never navigates or restores from it
    // (the move re-parents the existing view; reopen and restore take their URLs from main).
    url: chromeAddressFor(entry, (live && live.getURL()) || p.url),
    title: (live && live.getTitle()) || p.title,
    favicon: p.favicon,
    container: p.container,
    // Mission 20 Flight 3 Leg 3 (leg-3 design review Decision): read from `p`
    // in MAIN, never from a renderer/move payload directly —
    // `validateMoveTabPayload`'s normalized shape carries no `trusted` field
    // at all, so every move-path adopt coerces to `false` here regardless of
    // what a hostile chrome sender might try to smuggle. Only
    // `chrome-recovery.js`'s `buildRecoveryAdopts` ever passes `p.trusted:
    // true`, sourced from the registry ENTRY it is rebuilding from.
    trusted: !!p.trusted,
    ...(entry && entry.localPdf && typeof entry.localPdf.displayPath === 'string'
      ? { localPdf: { displayPath: entry.localPdf.displayPath } }
      : {})
  };
}

module.exports = { validateMoveTabPayload, buildAdoptPayload };
