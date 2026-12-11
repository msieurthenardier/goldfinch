// @ts-check
'use strict';

// F7 DD2 — the per-window census backing the `enumerateWindows` automation op,
// the flight's single window-topology discovery primitive.
//
// This module is deliberately ELECTRON-FREE. It is duck-typed over the registry's
// records exactly as window-registry.js is (WinLike = { id, [k]: any }), so it
// never imports Electron nor either overlay manager's type, and it unit-tests
// offline with plain fakes. main.js is unit-test-exempt (Electron-bound); this
// module is what makes DD2 provable at all.

/**
 * A manager (menu sheet / find overlay) as this module reads it: the ONLY two
 * members DD2 needs are isVisible() and getView(). Deliberately NOT the full
 * manager type — the census must not couple to either manager's shape.
 *
 * @typedef {{ isVisible?: () => boolean, getView?: () => any } | null | undefined} ManagerLike
 * @typedef {{ win: { id: number, [k: string]: any }, chromeView: { webContents: any, [k: string]: any }, tabViews?: Map<number, any>, activeTabWcId?: number | null, bootConfigServed?: boolean, findOverlay?: ManagerLike, sheet?: ManagerLike, [k: string]: any }} RecordLike
 * @typedef {{ windowId: number, chromeWcId: number, booted: boolean, activeTabWcId: number | null, lastFocused: boolean, sheetWcId?: number, sheetVisible: boolean, findWcId?: number, findVisible: boolean, savePromptVisible: boolean, savePromptPaused: boolean, chromePid: number | null, recoveryPaused: boolean, keyboardFocus: 'chrome' | 'tab' | 'sheet' | 'find' | 'save-prompt' | null }} WindowCensusRow
 * @typedef {{ popupWcId: number, openerWindowId: number, url: string, title: string }} PopupCensusEntry
 */

/**
 * The wcId of a manager's view, or undefined on ANY miss.
 *
 * ABSENT (undefined) means "never created" — the lazy-singleton contract (DD5):
 * a window that never opens a menu never instantiates a sheet. This is NOT
 * normalized to null, deliberately: a caller must be able to tell "no sheet has
 * ever existed in this window" from "the sheet exists but is hidden", which is
 * exactly why sheetVisible is a SEPARATE field from sheetWcId. A present id with
 * sheetVisible:false is "instantiated but hidden"; an absent id is "never shown".
 *
 * NULL-TOLERANT by contract at every hop: leg 1 nulls rec.findOverlay / rec.sheet
 * in the window's `close` handler (AC8b) while the record stays reachable until
 * registry.remove() at `closed`, so both slots can be null on a LIVE record. The
 * manager may also exist while getView() returns null (never shown), and a view's
 * webContents can be destroyed mid-teardown — a destroyed wc must not throw.
 *
 * @param {ManagerLike} mgr
 * @returns {number | undefined}
 */
function viewWcId(mgr) {
  const view = typeof mgr?.getView === 'function' ? mgr.getView() : null;
  const wc = view?.webContents;
  if (!wc) return undefined;
  try {
    if (wc.isDestroyed?.()) return undefined;
  } catch {
    return undefined; // a destroyed handle whose guard itself throws
  }
  return typeof wc.id === 'number' ? wc.id : undefined;
}

/**
 * Whether a manager currently shows its view. Null-tolerant; never throws.
 *
 * @param {ManagerLike} mgr
 * @returns {boolean}
 */
function viewVisible(mgr) {
  try {
    return typeof mgr?.isVisible === 'function' ? !!mgr.isVisible() : false;
  } catch {
    return false;
  }
}

/**
 * Whether the corner save prompt's 10 s timer is currently paused (Sortie 06, DD4/DD10).
 * Null-tolerant, never throws; `false` when the prompt was never created.
 * @param {ManagerLike} mgr
 * @returns {boolean}
 */
function promptPaused(mgr) {
  try {
    const m = /** @type {any} */ (mgr);
    return typeof m?.isPaused === 'function' ? !!m.isPaused() : false;
  } catch {
    return false;
  }
}

/**
 * The chrome renderer's OS pid, or `null` on any miss — the same three-way
 * coercion (`0`/`undefined`/a throw → `null`) `automation/tabs.js`'s per-tab
 * `pid` field uses (Mission 20 Flight 3 Leg 3, DD9). `enumerateWindows` is
 * admin-gated already, so this is added unconditionally on every row rather
 * than re-gated here.
 * @param {any} wc
 * @returns {number | null}
 */
function chromePidOf(wc) {
  try {
    const raw = wc?.getOSProcessId?.();
    return typeof raw === 'number' && raw > 0 ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Whether a webContents holds the keyboard. A missing, destroyed (or whose
 * `isDestroyed` throws) handle, or a missing/throwing `isFocused`, is NOT focused.
 * @param {any} wc
 * @returns {boolean}
 */
function focused(wc) {
  if (!wc) return false;
  try {
    if (wc.isDestroyed?.()) return false;
  } catch {
    return false;
  }
  try {
    return typeof wc.isFocused === 'function' ? !!wc.isFocused() : false;
  } catch {
    return false;
  }
}

/**
 * Sortie 11 DD7 — which of the window's views holds the keyboard, from each view's
 * `webContents.isFocused()`: chrome, then any tab guest (active or not — the field
 * says which KIND of view), then sheet, find overlay, save prompt; first true wins,
 * `null` when none does. This, NOT a view's `document.activeElement`, is the read for
 * whether a key lands in a view: `activeElement` moves inside a document without that
 * view holding the keyboard. No wcId is exposed (the save prompt's census rule).
 * Never throws.
 * @param {RecordLike} rec
 * @returns {'chrome' | 'tab' | 'sheet' | 'find' | 'save-prompt' | null}
 */
function keyboardFocusOf(rec) {
  try {
    if (focused(rec.chromeView?.webContents)) return 'chrome';
    if (rec.tabViews instanceof Map) {
      for (const entry of rec.tabViews.values()) {
        if (focused(entry?.view?.webContents)) return 'tab';
      }
    }
    /** @type {[ManagerLike, 'sheet' | 'find' | 'save-prompt'][]} */
    const overlays = [
      [rec.sheet, 'sheet'],
      [rec.findOverlay, 'find'],
      [rec.savePrompt, 'save-prompt']
    ];
    for (const [mgr, name] of overlays) {
      const view = typeof mgr?.getView === 'function' ? mgr.getView() : null;
      if (focused(view?.webContents)) return name;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * DD2's per-window rows, derived AT CALL TIME.
 *
 * ZERO STATE: nothing is cached, there is no rebuild trigger, and nothing to
 * invalidate — every field is read from the records on each call. That is the
 * strongest argument for the op, so it is pinned by test (mutate a record between
 * two calls; the second call sees it).
 *
 * `lastFocused` is compared by RECORD IDENTITY against registry.getLastFocused()'s
 * return (guidance step 2 option (a)) — window-registry.js does not export
 * lastFocusedId (:52 is closure-local), and identity comparison keeps that module
 * on this leg's pinned-unchanged list while inheriting its membership-validated
 * first-record fallback for free. The census NEVER invents a fallback of its own:
 * when lastFocusedRecord matches no record, ZERO rows are true.
 *
 * The name is the contract: `lastFocused`, NOT `focused`. It maps to
 * getLastFocused() (window-registry.js:130-135) — main-side tracked and
 * membership-validated, because programmatic focus() fires no focus event under
 * WSLg and getFocusedWindow() goes stale indefinitely (F6 spike verdict 4).
 * `focused` would read as an OS-focus claim this codebase deliberately refuses to
 * make.
 *
 * POPUP ENTRIES (M14 F2 L2, DD1a): after the window rows, the census APPENDS one
 * entry per live script-opened popup — `{ popupWcId, openerWindowId, url,
 * title }`. Mixed-shape by design: a popup entry carries NO `windowId` (a popup
 * is not a browser window row), so every existing `find(r => r.windowId === …)`
 * consumer (requireWindow, getChromeTarget) skips popups structurally.
 * Consumers discriminate on `popupWcId` presence. The entries arrive PRE-BUILT
 * from main.js (`popupEntries` — derived at call time from the live popup
 * registry + webContents, the same zero-state discipline as the rows); this
 * module stays Electron-free and only appends them. Absent/omitted → byte-
 * identical pre-popup behavior (the house idiom).
 *
 * @param {RecordLike[]} records  registry.records(), in INSERTION order
 * @param {RecordLike | null | undefined} lastFocusedRecord  registry.getLastFocused()'s return
 * @param {PopupCensusEntry[]} [popupEntries]  live popup entries, registration order
 * @returns {(WindowCensusRow | PopupCensusEntry)[]}  one row per record (insertion order), then one entry per popup
 */
function buildWindowCensus(records, lastFocusedRecord, popupEntries) {
  const out = [];
  for (const rec of records || []) {
    if (!rec || !rec.win) continue;
    const sheetWcId = viewWcId(rec.sheet);
    const findWcId = viewWcId(rec.findOverlay);
    /** @type {WindowCensusRow} */
    const row = {
      windowId: rec.win.id,
      chromeWcId: rec.chromeView?.webContents?.id,
      booted: !!rec.bootConfigServed,
      activeTabWcId: rec.activeTabWcId ?? null,
      // Identity compare, never an invented fallback — see the note above.
      lastFocused: !!lastFocusedRecord && rec === lastFocusedRecord,
      sheetVisible: viewVisible(rec.sheet),
      findVisible: viewVisible(rec.findOverlay),
      // Sortie 06 Leg 1 (DD10): the corner save prompt's two census booleans, read LIVE from
      // `rec.savePrompt` (false when it is null or never created). Deliberately NO
      // `savePromptWcId` - the prompt's wcId is never exposed to automation.
      savePromptVisible: viewVisible(rec.savePrompt),
      savePromptPaused: promptPaused(rec.savePrompt),
      // Mission 20 Flight 3 Leg 3 (DD9/AC9): the chrome renderer's OS pid
      // (null once it has gone and before a reload lands) and whether this
      // window's chrome recovery has stopped for its lifetime (DD6).
      chromePid: chromePidOf(rec.chromeView?.webContents),
      recoveryPaused: !!rec.chromeRecoveryPaused,
      keyboardFocus: keyboardFocusOf(rec)
    };
    // ABSENT ⇒ never created. Assigned conditionally so the key does not exist at
    // all (rather than existing as undefined/null) — pinned by test.
    if (sheetWcId !== undefined) row.sheetWcId = sheetWcId;
    if (findWcId !== undefined) row.findWcId = findWcId;
    out.push(row);
  }
  // Popup entries LAST (see the doc block above) — appended verbatim, minimally
  // shape-checked so a half-torn-down entry can never masquerade as a window row.
  for (const p of popupEntries || []) {
    if (!p || typeof p.popupWcId !== 'number') continue;
    out.push({
      popupWcId: p.popupWcId,
      openerWindowId: p.openerWindowId,
      url: p.url,
      title: p.title
    });
  }
  return out;
}

module.exports = { buildWindowCensus, keyboardFocusOf };
