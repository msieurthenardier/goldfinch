import { tabSequence } from '../../shared/tab-boundary.js';
import { planTab, boundaryTarget } from '../../shared/tab-cycle.js';

/** @param {any} deps */
export function createShortcutController(deps) {
  const {
    window,
    document,
    ctx,
    els,
    activeTab,
    isInternalTab,
    isWebTab,
    openFind,
    createTab,
    openNewTab,
    closeTab,
    jarsClient,
    announceTabStatus,
    togglePanel,
    togglePrivacy,
    openDownloads,
    orderedTabIds,
    activateTab,
    keydownToAction,
    handleBookmarkStarActivate,
    focusLoadFailureHeading
  } = deps;
  /* --------------------------------------------------------------- shortcuts */

  // ------------------------------------------------------------------------
  // Backward-boundary / Shift+F6 target (M17 F1 L1 DD2/DD4, M17 F1 L2 DD6/DD9):
  // the chrome's own LAST visible tabbable. Through Leg 1 this file carried
  // its own duplicate of src/shared/tab-boundary.js's selector +
  // visibility-filter logic, because that module was CJS-by-design (required
  // by the two Node-context guest preloads via require()) while this file is
  // a real browser ES module (import, not require) — the two module systems
  // couldn't share the one function. DD9 converts tab-boundary.js to a real
  // ES module (esbuild inlines it into both bundled preloads; the chrome
  // imports it directly, same as any other src/shared/ helper), so the
  // duplicate is retired: `tabSequence(document)` is the SAME live-DOM walk
  // (selector list, `getClientRects().length === 0` display:none test, and
  // the computed-`visibility` check that excludes a `visibility:hidden`
  // collapsed panel button even though it still reports non-empty client
  // rects, DD4) that the guest preloads use.
  function chromeLastVisibleTabbable() {
    const seq = tabSequence(document);
    return seq.length ? seq[seq.length - 1] : null;
  }

  /**
   * The IMPURE chrome-shortcut dispatch, extracted from the global keydown handler
   * (M05 F8 Leg 2 / DD13 — refactor, not duplicate): the SAME switch bodies now
   * serve the keydown handler below AND the sheet-forwarded `chrome-shortcut-action`
   * channel (accelerators pressed while a sheet menu holds keyboard focus).
   *
   * Returns whether the action was HANDLED — the keydown handler calls
   * preventDefault only on `true`, preserving the original conditional-
   * preventDefault semantics exactly: the internal-tab / null-wcId guarded branches
   * (devtools/zoom/find) returned WITHOUT preventDefault on a guard hit → false
   * here; reload, hard-reload and downloads preventDefault-ed BEFORE their tab guards → always
   * true here; the rest always preventDefault-ed → always true.
   *
   * @param {string} action  a keydownToAction / sheet-accelerator chrome-class action
   * @returns {boolean} whether the action was handled (caller preventDefaults on true)
   */
  function dispatchChromeAction(action) {
    switch (action) {
      // DevTools (F12 and Ctrl+Shift+I) — chrome-focused fallback (the page-focused case is
      // captured main-side in before-input-event). No-op on internal tabs / a tab with no live wcId.
      case 'devtools': {
        const t = activeTab();
        if (!t || isInternalTab(t) || t.wcId == null) return false;
        window.goldfinch.toggleDevtools({ webContentsId: t.wcId });
        return true;
      }
      // Page-zoom fallback (DD6): route the active web tab's wcId to main.
      case 'zoom-in':
      case 'zoom-out':
      case 'zoom-reset': {
        const t = activeTab();
        if (!t || isInternalTab(t) || t.wcId == null) return false;
        const zoom = action === 'zoom-out' ? 'out' : action === 'zoom-reset' ? 'reset' : 'in';
        window.goldfinch.zoomApply({ webContentsId: t.wcId, action: zoom });
        return true;
      }
      // Chrome-focused Ctrl+F fallback (DD2 / AC2): no bar on internal tabs.
      case 'find': {
        const t = activeTab();
        if (!t || isInternalTab(t) || t.wcId == null) return false;
        openFind(t);
        return true;
      }
      case 'new-tab':
        openNewTab(); // M16 F2 Leg 1 (DD4): homePage ?? welcome
        return true;
      case 'close-tab':
        if (ctx.activeTabId) closeTab(ctx.activeTabId);
        return true;
      // New Window (M09 F6 Leg 4, DD5): Ctrl/Cmd+N through the one-classifier
      // path — the same body the kebab item runs. Main creates the window; the
      // new chrome document boots its home tab normally (window-boot-config).
      case 'new-window':
        window.goldfinch.windowCreate();
        return true;
      // reopen-closed-tab (M09 F4 Leg 2, DD2 step 3) — retires the Ctrl+Shift+T
      // reservation. Renderer-orchestrated two-invoke chain (design-review
      // correction: main never constructs a view itself): tabReopen() pops the
      // stack main-side; an empty stack resolves `null` and this is a SILENT
      // no-op (always returns true / swallows the key regardless, matching the
      // synchronous no-op precedent set by the 'downloads' case below). The
      // container resolves EXACTLY like a popup's does (inheritFromPartition's
      // existing fallback chain), so a jarFallback entry (partition omitted)
      // falls through to the same default-jar/burner resolution with zero new
      // code — announced via #tab-status only in that case.
      case 'reopen-closed-tab':
        window.goldfinch.tabReopen().then((entry) => {
          if (!entry) return; // empty stack — no-op (AC)
          const container = jarsClient.inheritContainerFromPartition(entry.partition);
          createTab(entry.url, container, {
            trusted: false,
            restoreHistory: { entries: entry.navEntries, index: entry.navIndex, title: entry.title },
            insertAt: entry.stripIndex
          });
          if (entry.jarFallback) {
            announceTabStatus('Reopened tab — its cookie jar no longer exists; reopened in the default jar');
          }
        });
        return true;
      case 'focus-address':
        els.address.focus();
        els.address.select();
        return true;
      case 'toggle-panel':
        togglePanel();
        return true;
      case 'toggle-privacy':
        togglePrivacy();
        return true;
      case 'hard-reload':
      case 'reload': {
        // preventDefault preceded the tab guard in the original handler — handled
        // (true) even when there is no / an internal active tab.
        const t = activeTab();
        // Internal tabs: reload keyboard shortcut is a no-op (internal pages are static).
        if (t && isWebTab(t) && t.wcId != null)
          window.goldfinch.tabNavigate({
            wcId: t.wcId,
            verb: action === 'hard-reload' ? 'reloadIgnoringCache' : 'reload',
            args: []
          });
        return true;
      }
      // Downloads (Ctrl+J) — chrome-focused fallback (the page-focused case is captured main-side
      // in before-input-event → onOpenDownloads). No-op if the active tab is already internal so a
      // second internal tab isn't stacked (DD2). preventDefault preceded the guard — always true.
      case 'downloads': {
        const t = activeTab();
        if (!(t && isInternalTab(t))) openDownloads();
        return true;
      }
      // Tab-cycle / tab-jump (M09 F3 Leg 1, DD1): global chrome shortcuts, work
      // regardless of focus location (address bar, guest content, internal tab) —
      // always handled/preventDefault-ed, even for an out-of-range jump (Chrome-
      // parity: Ctrl+7 with 5 tabs swallows the key and does nothing visible).
      // Follows VISUAL (DOM) order via orderedTabIds() — the F2 order authority —
      // so jumps/cycling track a keyboard/pointer reorder. A single-tab cycle is a
      // harmless self-activate (activateTab falls out of the modulo naturally).
      case 'tab-next':
      case 'tab-prev': {
        const ids = orderedTabIds();
        const len = ids.length;
        if (!len) return true; // never-zero invariant — defensive only
        const cur = Math.max(ids.indexOf(ctx.activeTabId), 0);
        const idx = action === 'tab-next' ? (cur + 1) % len : (cur - 1 + len) % len;
        activateTab(ids[idx]);
        return true;
      }
      case 'tab-jump-1':
      case 'tab-jump-2':
      case 'tab-jump-3':
      case 'tab-jump-4':
      case 'tab-jump-5':
      case 'tab-jump-6':
      case 'tab-jump-7':
      case 'tab-jump-8':
      case 'tab-jump-last': {
        const ids = orderedTabIds();
        const len = ids.length;
        if (!len) return true; // never-zero invariant — defensive only
        const idx = action === 'tab-jump-last' ? len - 1 : Number(action.slice('tab-jump-'.length)) - 1;
        if (idx >= len) return true; // out-of-range jump: Chrome-parity no-op
        activateTab(ids[idx]);
        return true;
      }
      // bookmark-page (Ctrl+D) — M15 F1 Leg 2, DD5: behaves EXACTLY like a
      // star click — routes through the same shared handler (unbookmarked →
      // add + open popover; bookmarked → open popover directly; inert on
      // internal tabs, control hidden anyway — bookmark-page is already
      // web-guest-only in the forward allowlist, so this branch only ever
      // sees a web active tab in practice, but the shared handler re-guards
      // regardless).
      case 'bookmark-page':
        handleBookmarkStarActivate(activeTab());
        return true;
      // toggle-bookmarks-bar (Ctrl+Shift+B) — M15 F1 DD5, wired leg 3: the
      // unpin-toolbar-item shape — main flips bookmarksBarEnabled and
      // broadcasts itself, so this converges on the exact same stored value
      // as the Settings checkbox (no divergent state).
      case 'toggle-bookmarks-bar':
        window.goldfinch.toggleBookmarksBar();
        return true;
      // F6 / Shift+F6 (M17 F1 L1, DD1/DD4) — chrome↔content focus-cycling.
      case 'focus-content':
        // Mission 20 F1 Leg 2 (DD6), widened F3 Leg 2 (DD1): a taken-over
        // active tab (a load failure OR a crash) has no focusable guest —
        // land in the load-failure panel's heading instead. The chrome
        // already holds tab.loadFailure/tab.crash from the push, so this
        // resolves synchronously with no main round-trip; main's
        // tab-focus-guest refusal (DD1) remains the backstop.
        if (activeTab()?.loadFailure || activeTab()?.crash) {
          focusLoadFailureHeading();
          return true;
        }
        // No wcId argument — main resolves the sender window's OWN active
        // tab (tab-focus-guest). Fire-and-forget from this handler's point
        // of view; the resolved boolean isn't actionable here (no UI to
        // update either way).
        window.goldfinch.focusActiveGuest();
        return true;
      case 'focus-chrome':
        // The chrome is already the target when Shift+F6 is pressed FROM the
        // chrome — a deliberate no-op in this leg (DD4). Still "handled" so
        // the key doesn't fall through to whatever default the browser gives
        // an unhandled F6 chord.
        return true;
      // Shift+F6 FROM the guest (M17 F1 L2, DD6): the guest→chrome mirror of
      // the backward-boundary placement — the chrome's own last visible
      // tabbable, via the same shared tabSequence(document) walk (DD9).
      case 'focus-chrome-end': {
        const last = chromeLastVisibleTabbable();
        if (last) last.focus();
        return true;
      }
    }
    return false;
  }

  document.addEventListener('keydown', (e) => {
    // The pure decision — "given (key, mods, lightboxOpen), which action?" — lives in
    // keydownToAction (../shared/keydown-action.js, imported at the top of this
    // file, same route as isSafeTabUrl). It reproduces the live gating exactly: F12 before the
    // modifier gate, mod = ctrl||meta, zoom/find/F12/Ctrl+Shift+I lightbox-deferred,
    // the t/w/l/m/Shift+P/r/Shift+R chain not lightbox-gated, Ctrl+Shift+I vs Shift+P by key
    // letter. The IMPURE dispatch lives in dispatchChromeAction above (extracted,
    // M05 F8 Leg 2) — preventDefault fires only when it reports handled, preserving
    // the conditional-preventDefault of the guarded branches bit-for-bit.
    const action = keydownToAction({
      key: e.key,
      ctrl: e.ctrlKey,
      meta: e.metaKey,
      shift: e.shiftKey,
      lightboxOpen: !els.lightbox.classList.contains('hidden'),
      // Real e.altKey threaded through (M09 F3, i18n ruling): AltGr digits report
      // ctrl+alt on European layouts and must not be misread as a tab-jump.
      alt: e.altKey
    });
    if (!action) return;
    if (dispatchChromeAction(action)) e.preventDefault();
  });

  // DD13 (M05 F8): chrome-class accelerators forwarded from the menu-overlay sheet's
  // before-input-event (keyboard focus sits in the sheet while a menu is open — the
  // keydown handler above never sees them). Same dispatch, no event to preventDefault
  // (main already swallowed the sheet-side input).
  window.goldfinch.onChromeShortcutAction(({ action }) => {
    if (typeof action === 'string') dispatchChromeAction(action);
  });

  // Tab / Shift+Tab between the chrome and the page (sortie 11, DD3). The pure planner
  // (src/shared/tab-cycle.js) decides; this listener only gathers inputs and acts. The page is
  // a slot only while the active tab has a live guest the chrome may hand to: a viewless
  // welcome tab, a load-failure / crash panel and a SHOWING hang notice (the hang-notice
  // controller's own `hung && !hangDismissed` test; after Wait the operator has chosen the
  // page) have none. Not folded into keydownToAction (its parity with sheet-accelerator.js
  // must not move); the lightbox keeps its own trap.
  function pageSlot() {
    const tab = activeTab();
    return !!(tab && tab.wcId != null && !tab.loadFailure && !tab.crash && !(tab.hung && !tab.hangDismissed));
  }

  /** @param {any} el */
  function focusAndSelect(el) {
    if (!el) return;
    el.focus();
    if (el === els.address) el.select();
  }

  document.addEventListener('keydown', async (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.defaultPrevented || e.isComposing) return;
    if (!els.lightbox.classList.contains('hidden')) return;
    const plan = planTab({
      seq: tabSequence(document),
      webviews: els.webviews,
      tabs: els.tabs,
      address: els.address,
      active: document.activeElement,
      backward: e.shiftKey,
      pageSlot: pageSlot()
    });
    if (!plan) return;
    e.preventDefault();
    if (e.repeat) return;
    if ('focus' in plan) {
      focusAndSelect(plan.focus);
      return;
    }
    let entered;
    try {
      entered = (await window.goldfinch.focusActiveGuest(plan.page)) === true;
    } catch {
      entered = false;
    }
    if (!entered) focusAndSelect(plan.fallback);
  });

  // Guest tab-boundary signal (M17 F1 L1, DD2/DD4; sortie 11 DD3): forward Tab on the guest's
  // last tabbable -> the first control of an open side panel (it follows the page), else
  // #address; Shift+Tab on the guest's first -> the last chrome control before the page.
  // Cloned from the onChromeShortcutAction subscription above - the generic onXxx bridge pattern.
  window.goldfinch.onTabBoundary(({ direction }) => {
    if (direction !== 'forward' && direction !== 'backward') return;
    const backward = direction === 'backward';
    const target = boundaryTarget({
      seq: tabSequence(document),
      webviews: els.webviews,
      address: els.address,
      backward
    });
    focusAndSelect(target || (backward ? chromeLastVisibleTabbable() : els.address));
  });

  return { dispatchChromeAction };
}
