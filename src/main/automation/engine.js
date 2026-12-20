// @ts-check
'use strict';
// Single automation entry point (flight technical approach). Wires the pure engine modules to
// real Electron handles. Interim dev seam reaches this via main.js (DD7). engine.js itself is
// debugger-free (DD8); it wires ./observe, whose readAxTree is the engine's sole debugger user.
// Integration-verified in Leg 6 live smoke — not unit-tested offline (requires Electron runtime).
const { webContents, session } = require('electron');
const tabs = require('./tabs');
const nav = require('./nav');
const input = require('./input');
const observe = require('./observe');
const zoom = require('./zoom');
const print = require('./print');
const find = require('./find');

/**
 * Create the automation engine, bound to the live Electron environment.
 * Deps are built freshly per call so a recreated window is always picked up.
 * engine.js itself uses no webContents.debugger (DD8); it wires ./observe, whose readAxTree is
 * the engine's sole debugger user.
 *
 * @param {(windowId?: number) => (Electron.WebContents | null)} getChromeContents
 *   Accessor for a chrome WebContents (may return null if the window/view is closed).
 *   F7 DD3: takes an OPTIONAL windowId — omitted → the last-focused record (the
 *   pre-F7 contract every existing caller relies on); supplied → that window's
 *   chrome, or null when the id names no registered window.
 * @param {{ allowInternal?: boolean, getDownloads?: (() => any) | null, grabWindow?: ((windowId?: number) => Promise<string|null>) | null, listWindows?: (() => Array<{ windowId: number, chrome: any, booted: boolean, ownsTab: (wcId: number) => boolean }>) | null, listPopups?: (() => any[]) | null, enumerateWindows?: (() => any[]) | null, isTabViewWcId?: ((id: number) => boolean) | null, isPopupWcId?: ((id: number) => boolean) | null, isChromeContents?: ((wc: any) => boolean) | null, isSheetContents?: ((wc: any) => boolean) | null, isSavePromptContents?: ((wc: any) => boolean) | null, sheetMenuFor?: ((wc: any) => ({ menuType: string, token: number } | null)) | null, markScripted?: ((wc: any) => void) | null, markOperatorNavigation?: ((wcId: number) => void) | null, noteAutomationVerb?: ((wcId: number) => void) | null, chromeForTab?: ((id: number) => any) | null, raiseWindowForTab?: ((id: number) => void) | null, getHistoryReads?: ({ listRecent: (jarId: string, opts: any) => any, search: (jarId: string, query: string, opts: any) => any }) | null, isKnownJar?: ((jarId: string) => boolean) | null, injectedInput?: { begin: Function } | null, jarTier?: boolean }} [opts]
 *   allowInternal — one of admin's TWO relaxations (DD6 / Leg 2 + M05 F8 DD8):
 *   when true, deps carry allowInternal so resolveContents (a) lets the internal
 *   goldfinch://settings session through AND (b) skips the non-tab-contents
 *   guard (chrome-class overlay views — the menu-overlay sheet, the find
 *   overlay — resolve only at the admin tier). The mcp-server builds the admin
 *   engine with `{ allowInternal: true }`; jar engines (and every other caller)
 *   leave it false. Threaded into deps() and forwarded to EVERY resolveContents
 *   call site.
 *   isTabViewWcId — main.js's tab-membership predicate (M05 F8 DD8; M09 F6
 *   widened it to ALL-WINDOWS membership via the window registry), threaded
 *   into deps() so resolveContents can refuse non-tab, non-chrome wcIds at
 *   non-admin tiers. Absent → no behavior change.
 *   isChromeContents — main.js's "is any registered chrome" predicate (M09 F6,
 *   DD8): rides deps so classifyContents recognizes EVERY window's chrome (a
 *   second window's chrome must not classify 'guest' — the leg-1 spike
 *   residual) and resolveContents/resolveContentsForJar apply their chrome
 *   exemption/exclusion to every registered chrome. Absent → identity-only.
 *   injectedInput — (leg `automation-input`, DD4) main.js's ONE per-tab injected-input counts object
 *   (`injected-input.js`). Every `sendInputEvent` in input.js is bracketed by it so the click witness and
 *   the guest's shortcut handler can tell automation's input from the operator's. Absent (offline tests) →
 *   input is injected unbracketed. ⚠ SILENT FALLBACK — grep-pinned at BOTH production createEngine sites.
 *   jarTier — (leg `automation-input`, DD4) true ONLY for the per-session engine the MCP server builds
 *   for a non-admin identity (`getEngine({ jarTier: identity !== 'admin' })`). Its OWN option: it is
 *   not `allowInternal` (the dev chrome channel's engine never sets that and is not a jar key). Raises
 *   the jar count, which suppresses the browser's own shortcuts for that injected key.
 *   markScripted — (leg `admin-reach`, DD2) `(wc) => void`: records that automation ran script in this
 *   document; read by the reveal gate. Absent (offline tests) → no mark.
 *   sheetMenuFor — window-registry's live `(wc) => {menuType, token} | null` reader for the
 *   menu-overlay sheet (M15 F3 L1, DD1/DD1b). It is the menuType HALF of the sheet gate;
 *   the op half is the `allowSheet` opt-in below. Threaded as a LIVE READER rather than a
 *   snapshot because deps() has no wcId — the sheet is per-window-record, so a deps-time
 *   snapshot would compare window A's menu against window B's sheet. Rides base by the
 *   conditional-spread idiom; absent → resolveContents' guard 3 refuses the sheet exactly
 *   as it did before this leg (fail-closed by shape). ⚠ SILENT FALLBACK — both live
 *   injection sites (main.js's MCP engine, app-lifecycle.js's dev seam) are grep-pinned,
 *   the listWindows precedent.
 *   chromeForTab — main.js's class-3 owner routing (M09 F7 DD6): the OWNING
 *   window's chrome webContents for a tab, resolved AT EVENT TIME. activateTab
 *   dispatches through it instead of executeInRenderer's LAST-FOCUSED chrome,
 *   which is what made a cross-window activate silently no-op (recon S1).
 *   Absent → no behavior change (activateTab falls back to the pre-F7
 *   executeInRenderer dispatch, no raise, no refusal).
 *   raiseWindowForTab — main.js's window raise for a tab's owning window (M09 F7
 *   DD6): win.focus() + registry.noteFocus(), the main.js:2646-2649 idiom (both
 *   halves — programmatic focus fires no focus event under WSLg). Called AFTER a
 *   successful dispatch. Absent → no behavior change (dispatch without raise).
 *   listWindows — main.js's registry seam for DD1's ALL-WINDOWS tab census: the
 *   registered windows in insertion order, each as { windowId, chrome, booted,
 *   ownsTab }. tabs.enumerateTabs assembles one executeInChrome round-trip per
 *   booted window and stamps windowId from the REGISTRY (the renderer never learns
 *   it). Rides base by the conditional-spread idiom. Absent → no behavior change
 *   (the pre-F7 single-window enumeration, emitting no windowId) — and because that
 *   fallback is SILENT, both live injection sites are grep-pinned by the leg.
 *   listPopups — main.js's popup-registry census seam (M14 F2 L2, DD1a):
 *   ready-made popup rows for tabs.enumerateTabs ({ wcId, url, title, jarId,
 *   active: false, windowId, popup: true } — jarId mapped MAIN-SIDE from the
 *   captured partition via jars.list(); tabs.js never compares partitions).
 *   Rides base by the conditional-spread idiom. Absent → no popup rows —
 *   SILENT, so both live injection sites are grep-pinned (the listWindows
 *   precedent, restated by the leg).
 *   isPopupWcId — main.js's popup-registry membership predicate (M14 F2 L2,
 *   DD1a): widens resolveContents' non-tab-contents refusal to "not a tab AND
 *   not a popup", making popup wcIds drivable. Jar confinement is untouched —
 *   resolveContentsForJar's session-identity check already admits/refuses
 *   popups correctly (the popup's session IS the interned opener-jar session).
 *   Rides deps by the conditional-spread idiom; absent → no behavior change.
 *   enumerateWindows — main.js's window-topology accessor (M09 F7 DD2), backed by
 *   the pure window-census.js. Reads NOTHING but the live registry records at call
 *   time (zero state). Backs the enumerateWindows op AND getChromeTarget's windowId
 *   resolution, so the two cannot become separate topology sources. Absent →
 *   enumerateWindows throws a clean `windows-unavailable` (the downloads-unavailable
 *   precedent below) and getChromeTarget keeps its pre-F7 last-focused path.
 *   getDownloads — accessor for the app-level downloads list (Flight 5). When
 *   wired (main.js threads `() => downloadsManager.listAll()`), the getDownloadsList
 *   op returns the merged download records. Absent → getDownloadsList throws a clean
 *   `downloads-unavailable`. Field named getDownloads to avoid shadowing the op name.
 *   grabWindow — async function returning a base64 PNG of the whole window, or null
 *   on failure. Injected from main.js (Flight 3, Leg 1); kept out of observe.js so
 *   that module stays Electron-free and unit-testable. Absent → captureWindow throws
 *   'automation: chrome window unavailable' (same as before injection).
 *   getHistoryReads — accessor pair for the per-jar history store (Mission 08
 *   Flight 5): `{ listRecent(jarId, opts), search(jarId, query, opts) }`, threaded
 *   from historyStore in main.js (the getDownloads injection precedent). Backs the
 *   getHistory op (reads only; no mutation ops on the automation surface this
 *   mission). Field named getHistoryReads to avoid shadowing the op name.
 *   isKnownJar — accessor `(jarId) => boolean`, threaded from `jars.list()` in
 *   main.js (already in scope there). getHistory validates a supplied jarId
 *   against it before reading — an unknown jarId is refused with a distinct
 *   `unknown-jar` code rather than a silent empty result.
 * @returns {{ [op: string]: (...args: any[]) => any }}
 */
function createEngine(
  getChromeContents,
  {
    allowInternal = false,
    getDownloads = null,
    grabWindow = null,
    listWindows = null,
    listPopups = null,
    enumerateWindows = null,
    isTabViewWcId = null,
    isPopupWcId = null,
    isChromeContents = null,
    isSheetContents = null,
    isSavePromptContents = null,
    sheetMenuFor = null,
    markScripted = null,
    markOperatorNavigation = null,
    noteAutomationVerb = null,
    chromeForTab = null,
    raiseWindowForTab = null,
    getHistoryReads = null,
    isKnownJar = null,
    injectedInput = null,
    jarTier = false
  } = {}
) {
  const fromId = (/** @type {number} */ id) => webContents.fromId(id);

  /**
   * Build deps fresh per call.
   * Guards executeInRenderer against a null window so a closed/absent window yields a
   * clean automation error instead of a confusing null-deref TypeError mid-smoke.
   * activate is built on `base` (NOT the returned deps) so activateTab never receives an
   * `activate` of its own — avoids any accidental recursion.
   *
   * M15 F3 L1 (DD1b) — the ONE argument this function takes: `{ allowSheet }`, the OP half
   * of the menu-overlay sheet gate. It is an OPT-IN, passed by exactly three dispatch
   * entries below (captureScreenshot / readDom / readAxTree). Every other op — and every
   * op added later — calls `deps()` bare and is therefore refused on the sheet by
   * resolveContents' guard 3. `deps(opName)` was considered and rejected: ~28 mechanical
   * edits and FAIL-OPEN (a forgotten argument yields undefined), whereas a forgotten
   * opt-in here simply refuses.
   *
   * `activate` is built on `base`, so it INHERITS allowSheet on those three ops. Verified
   * benign at both live engine sites: tabs.activateTab on a sheet wcId misses chromeForTab,
   * returns false, and raises nothing.
   * @param {{ allowSheet?: boolean }} [depsOpts]
   */
  const deps = ({ allowSheet = false } = {}) => {
    const chromeContents = getChromeContents();
    const executeInRenderer = (/** @type {string} */ code) => {
      if (!chromeContents) throw new Error('automation: chrome window unavailable');
      return chromeContents.executeJavaScript(code);
    };
    // F7 DD6: dispatch onto a SPECIFIC chrome (the tab's owning window's), as opposed
    // to executeInRenderer's last-focused one. Built here beside executeInRenderer, with
    // the same null guard, so tabs.js stays ELECTRON-FREE — it never receives a raw
    // webContents to call methods on beyond this seam.
    const executeInChrome = (/** @type {any} */ chrome, /** @type {string} */ code) => {
      if (!chrome) throw new Error('automation: chrome window unavailable');
      return chrome.executeJavaScript(code);
    };
    // allowInternal (DD6 / Leg 2 + F8 DD8): one of admin's TWO relaxations
    // (internal-session AND non-tab-contents both lift under it), forwarded to
    // every resolveContents call site via deps. isTabViewWcId (F8 DD8) rides the
    // same deps so non-admin tiers refuse chrome-class overlay wcIds (menu sheet,
    // find overlay). fromPartition (session.fromPartition) is carried so the
    // engine and the scope façade share ONE Session→partition resolver — the
    // membership compare in resolveContentsForJar uses the same interned Session
    // that resolveContents sees, so they cannot diverge.
    // chromeForTab / raiseWindowForTab (F7 DD6) ride base by the SAME conditional-spread
    // idiom as isTabViewWcId/isChromeContents: absent → the key is not present at all →
    // tabs.activateTab takes its pre-F7 executeInRenderer path. executeInChrome is
    // unconditional (it is built here, not injected).
    // listWindows (F7 DD1) rides base by the SAME conditional-spread idiom: absent →
    // the key is not present at all → tabs.enumerateTabs takes its pre-F7
    // single-window executeInRenderer path.
    // isSheetContents (PR#112 finding 1) rides base by the SAME conditional-spread idiom. Its
    // resolver guard is NOT lifted by admin's allowInternal; since M15 F3 L1 it is gated on the
    // (menuType × op) pair rather than refusing absolutely — sheetMenuFor supplies the menuType
    // half (same conditional-spread idiom) and allowSheet the op half (per-call, below).
    // listPopups / isPopupWcId (M14 F2 L2, DD1a) ride base by the SAME
    // conditional-spread idiom: absent → no popup rows / no popup widening.
    const base = {
      fromId,
      chromeContents,
      executeInRenderer,
      executeInChrome,
      allowInternal,
      fromPartition: session.fromPartition,
      grabWindow,
      ...(allowSheet === true ? { allowSheet: true } : {}),
      ...(typeof listWindows === 'function' ? { listWindows } : {}),
      ...(typeof listPopups === 'function' ? { listPopups } : {}),
      ...(typeof isTabViewWcId === 'function' ? { isTabViewWcId } : {}),
      ...(typeof isPopupWcId === 'function' ? { isPopupWcId } : {}),
      ...(typeof isChromeContents === 'function' ? { isChromeContents } : {}),
      ...(typeof isSheetContents === 'function' ? { isSheetContents } : {}),
      ...(typeof isSavePromptContents === 'function' ? { isSavePromptContents } : {}),
      ...(typeof sheetMenuFor === 'function' ? { sheetMenuFor } : {}),
      // Leg `admin-reach` (DD2): the scripted-document mark. Set by evaluate / injectScript (and only by
      // them) AFTER resolve and BEFORE the script runs, so a timer a script arms is still attributed.
      // Same conditional-spread idiom; grep-pinned at BOTH production createEngine sites.
      ...(typeof markScripted === 'function' ? { markScripted } : {}),
      // Mission 26 Flight 1 (DD16): navigate / goBack / goForward / reload record an operator-navigation mark so
      // the download policy does not block the download they cause. Same conditional-spread idiom; grep-pinned
      // at BOTH production createEngine sites.
      ...(typeof markOperatorNavigation === 'function' ? { markOperatorNavigation } : {}),
      ...(typeof noteAutomationVerb === 'function' ? { noteAutomationVerb } : {}),
      // Leg `automation-input` (DD4): the injected-input counts + the jar-tier flag, same conditional-spread idiom.
      ...(injectedInput && typeof injectedInput.begin === 'function' ? { injectedInput } : {}),
      ...(jarTier === true ? { jarTier: true } : {}),
      ...(typeof chromeForTab === 'function' ? { chromeForTab } : {}),
      ...(typeof raiseWindowForTab === 'function' ? { raiseWindowForTab } : {})
    };
    // activateTab returns Promise<boolean> (the executeInRenderer result) but the input.js deps
    // type declares activate as (id: number) => Promise<void>. The boolean result is unused by
    // actOn; cast via @type to satisfy the narrower type without widening the input module's API.
    /** @type {(wcId: number) => Promise<void>} */
    const activate = (wcId) => /** @type {Promise<any>} */ (tabs.activateTab(wcId, base));
    return { ...base, activate };
  };

  /**
   * F7 DD3's shared discriminator check: resolve a supplied windowId against DD2's
   * census, or throw the NAMED refusal. Omitted windowId → null (the caller takes
   * its last-focused path, unchanged).
   *
   * A silent fall-back to last-focused on an unknown id is EXACTLY the class this
   * flight exists to kill: captureWindow({windowId: <a closed window>}) would return
   * ANOTHER window's pixels and report success — recon S1's silent-success, restated
   * at window scope, in the very leg that fixes capture's binding.
   *
   * @param {number | undefined} windowId
   * @returns {any | null} the census row for windowId, or null when omitted
   */
  const requireWindow = (windowId) => {
    if (windowId == null) return null;
    if (typeof enumerateWindows !== 'function') {
      throw new Error('automation: windows-unavailable — window registry not wired');
    }
    const row = enumerateWindows().find((/** @type {any} */ r) => r.windowId === windowId);
    if (!row) throw new Error('automation: no-such-window — no window ' + windowId);
    return row;
  };

  return {
    enumerateTabs: () => tabs.enumerateTabs(deps()),
    openTab: (/** @type {string} */ url, /** @type {string|undefined} */ jarId) => tabs.openTab(url, jarId, deps()),
    closeTab: (/** @type {number} */ wcId) => tabs.closeTab(wcId, deps()),
    activateTab: (/** @type {number} */ wcId) => tabs.activateTab(wcId, deps()),
    navigate: (/** @type {number} */ wcId, /** @type {string} */ url) => nav.navigate(wcId, url, deps()),
    goBack: (/** @type {number} */ wcId) => nav.goBack(wcId, deps()),
    goForward: (/** @type {number} */ wcId) => nav.goForward(wcId, deps()),
    reload: (/** @type {number} */ wcId, /** @type {{ ignoreCache?: boolean } | undefined} */ opts) =>
      nav.reload(wcId, deps(), opts),
    click: (/** @type {number} */ wcId, /** @type {number} */ x, /** @type {number} */ y, /** @type {any} */ opts) =>
      input.click(wcId, x, y, deps(), opts),
    typeText: (/** @type {number} */ wcId, /** @type {string} */ text) => input.typeText(wcId, text, deps()),
    scroll: (
      /** @type {number} */ wcId,
      /** @type {number} */ x,
      /** @type {number} */ y,
      /** @type {number} */ dx,
      /** @type {number} */ dy
    ) => input.scroll(wcId, x, y, dx, dy, deps()),
    pressKey: (/** @type {number} */ wcId, /** @type {string} */ name, /** @type {string[]|undefined} */ modifiers) =>
      input.pressKey(wcId, name, modifiers, deps()),
    dragPointer: (
      /** @type {number} */ wcId,
      /** @type {{x:number,y:number}} */ from,
      /** @type {{x:number,y:number}} */ to,
      /** @type {any} */ opts
    ) => input.dragPointer(wcId, from, to, deps(), opts),
    getZoom: (/** @type {number} */ wcId) => zoom.getZoom(wcId, deps()),
    setZoom: (/** @type {number} */ wcId, /** @type {number} */ factor) => zoom.setZoom(wcId, factor, deps()),
    // M15 F3 L1 (DD1a/DD1b) — ONE of the THREE `allowSheet` opt-ins (the others are readDom
    // and readAxTree below). These three, and only these three, may resolve the menu-overlay
    // sheet, and only while its current menuType is in AUTOMATABLE_MENU_TYPES. Adding a fourth
    // is a security decision — read resolve.js's guard-3 comment before you do.
    captureScreenshot: (/** @type {number} */ wcId, /** @type {any} */ opts) =>
      observe.captureScreenshot(wcId, deps({ allowSheet: true }), opts),
    // F7 DD3: accepts the windowId discriminator (omitted → last-focused). Its WIRE
    // SHAPE IS UNCHANGED — a bare base64 string, because mcp-tools.js's imageResult
    // consumes it POSITIONALLY. Wrapping it to add windowId would yield a malformed
    // image with NO error (the DD1 incomplete-marker failure mode, one DD over).
    // enumerateWindows is the topology read: a caller who needs to know which window
    // it captured asks the discovery primitive; the capture op returns pixels.
    captureWindow: (/** @type {{ windowId?: number }} */ { windowId } = {}) => {
      // Validate the discriminator HERE, against DD2's census — the same single
      // topology source getChromeTarget derives from. Deliberately NOT inferred from
      // grabWindow returning null: null is ALSO how a destroyed chrome on a VALID
      // window reports (squawk 0155: other capture failures now reject with a named
      // capture-failed), so inferring the refusal downstream would answer
      // "no-such-window" for a window that plainly exists. A named refusal must name
      // the real cause.
      requireWindow(windowId);
      return observe.captureWindow(deps(), { windowId });
    },
    // F7 DD2: the flight's single window-topology discovery primitive. Admin-only via
    // the scope façade (scope.js), never filtered here. Zero state — main.js's
    // accessor derives every row from the live registry records at call time.
    enumerateWindows: () => {
      if (typeof enumerateWindows !== 'function') {
        throw new Error('automation: windows-unavailable — window registry not wired');
      }
      return enumerateWindows();
    },
    // M15 F3 L1 (DD1a/DD1b) — the other TWO `allowSheet` opt-ins. See captureScreenshot above.
    readDom: (/** @type {number} */ wcId) => observe.readDom(wcId, deps({ allowSheet: true })),
    readAxTree: (/** @type {number} */ wcId, /** @type {any} */ opts) =>
      observe.readAxTree(wcId, deps({ allowSheet: true }), opts),
    evaluate: (/** @type {number} */ wcId, /** @type {string} */ expression) =>
      observe.evaluate(wcId, expression, deps()),
    injectScript: (/** @type {number} */ wcId, /** @type {string} */ script) =>
      observe.injectScript(wcId, script, deps()),
    openDevTools: (/** @type {number} */ wcId) => observe.openDevTools(wcId, deps()),
    closeDevTools: (/** @type {number} */ wcId) => observe.closeDevTools(wcId, deps()),
    printToPDF: (/** @type {number} */ wcId) => print.printToPDF(wcId, deps()),
    findInPage: (/** @type {number} */ wcId, /** @type {string} */ text, /** @type {any} */ opts) =>
      find.findInPage(wcId, text, deps(), opts),
    stopFindInPage: (/** @type {number} */ wcId) => find.stopFindInPage(wcId, deps()),
    // F7 DD3: an optional windowId discriminator; omitted → the last-focused chrome
    // (F6's accessor, kept — an OS-focus read would regress determinism under WSLg).
    // The return gains windowId: unlike captureWindow's, it is a JSON object and
    // nothing consumes it positionally, so the field rides cleanly.
    //
    // The windowId resolution derives from DD2's census (requireWindow), which is
    // what keeps enumerateWindows "the flight's SINGLE discovery primitive" rather
    // than letting a second topology source drift alongside it.
    getChromeTarget: (/** @type {{ windowId?: number }} */ { windowId } = {}) => {
      const row = requireWindow(windowId); // throws no-such-window on an unknown id
      const cc = getChromeContents(windowId);
      // Kept VERBATIM: a null chrome is a DISTINCT, already-pinned condition from
      // no-such-window (the window exists but its view is closed/starting up).
      if (!cc)
        throw new Error('automation: chrome-window-unavailable — chrome contents is null (closed or starting up)');
      // windowId from the RESOLVED row when supplied; otherwise from the census row
      // whose chrome IS this one — never re-derived from a second source.
      const resolved = row
        ? row.windowId
        : typeof enumerateWindows === 'function'
          ? (enumerateWindows().find((/** @type {any} */ r) => r.chromeWcId === cc.id) || {}).windowId
          : undefined;
      return { wcId: cc.id, kind: 'chrome', url: cc.getURL(), ...(resolved != null ? { windowId: resolved } : {}) };
    },
    // App-level downloads view (Flight 5, DD6): no wcId, admin-only via the scope façade.
    // Reads the merged download records from the wired accessor; never touches a session.
    getDownloadsList: () => {
      if (typeof getDownloads !== 'function') {
        throw new Error('automation: downloads-unavailable — downloads manager not wired');
      }
      return getDownloads();
    },
    // Per-jar history read (Mission 08 Flight 5, DD1): no wcId, jar-CONFINED via the
    // scope façade (NOT admin-only — contrast with getDownloadsList/captureWindow/
    // getChromeTarget above). jarId is validated HERE (required, must resolve against
    // isKnownJar); the own-jar-vs-foreign-jar confinement compare happens in scope.js.
    // query and before are mutually exclusive (search has no cursor); query present
    // (non-empty string) → search, else → listRecent (before passes through as a cursor).
    getHistory: (
      /** @type {string} */ jarId,
      /** @type {{ query?: string, limit?: number, before?: number }} */ opts = {}
    ) => {
      if (typeof jarId !== 'string' || jarId.length === 0) {
        throw new Error('automation: bad-args — jarId required');
      }
      if (typeof isKnownJar !== 'function' || !isKnownJar(jarId)) {
        throw new Error('automation: unknown-jar');
      }
      const { query, limit, before } = opts || {};
      if (query != null && before != null) {
        throw new Error('automation: bad-args — query does not page');
      }
      const visits =
        typeof query === 'string' && query.length > 0
          ? getHistoryReads.search(jarId, query, { limit })
          : getHistoryReads.listRecent(jarId, { limit, before });
      return { jarId, visits };
    }
  };
}

module.exports = { createEngine };
