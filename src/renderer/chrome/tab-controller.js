// LOAD_STATES (Mission 20 F1 Leg 2, AC8): the census enum's single source —
// listTabs()'s automation hook reports each tab's loadState/loadError.
// failedTabTitle (post-acceptance fix pass F2): the SAME host-derived label
// the strip shows, so census title can never drift from it on a failed tab.
import { LOAD_STATES, failedTabTitle } from '../../shared/load-failure.js';
import { neighbourAfterRemoval } from '../../shared/tab-order.js';
import { isDataImageUrl } from '../../shared/url-safety.js';

/**
 * @typedef {{
 *   id: string,
 *   webview: Electron.WebviewTag | null,
 *   trusted: boolean,
 *   title: string,
 *   url: string,
 *   favicon: string | null,
 *   media: any[],
 *   mediaToken?: string | null,
 *   selected: Set<string>,
 *   wcId: number | null,
 *   privacy: { net: any, fp: { canvas: number, webgl: number, audio: number }, permissions: any[], cookies: any, reloadStale: boolean },
 *   container: { id: string, name: string, color: string, partition: string, burner?: boolean },
 *   btn?: HTMLElement,
 *   findOpen?: boolean,
 *   findText?: string,
 *   scriptOpened?: boolean,
 *   welcome?: { reasons: Set<string>, pendingQuery: string | null } | null,
 *   attaching?: boolean,
 *   pendingUrl?: string | null,
 *   loadFailure?: { code: number, name: string, url: string, cert?: { host: string, port: number | null, error: string, overridable: boolean, summary: any } } | null,
 *   crash?: { reason: string, exitCode: number, url: string } | null,
 *   hung?: boolean,
 *   hangDismissed?: boolean,
 *   security?: string | null,
 *   localPdf?: { displayPath: string }
 * }} Tab
 */

/**
 * Own the chrome tab map's strip representation, native drag session, guest
 * activation, cross-window adoption, and guest-slot geometry.
 *
 * The injected ctx.tabs Map remains the only renderer-side tab authority.
 * @param {any} deps
 */
export function createTabController(deps) {
  const {
    window,
    document,
    requestAnimationFrame,
    ResizeObserver,
    ctx,
    els,
    tabs,
    jarsClient,
    blankPrivacy,
    escapeHtml,
    isSafeColor,
    openTabContextMenu,
    currentHomePage,
    currentSearchEngine, // M16 F2 Leg 2 (DD7): openNewTab's reasons rule needs both preferences
    isInternalPageUrl,
    isSafeTabUrl,
    resolveNewTabContainer,
    classifyDragPoint,
    announceTabStatus,
    updateNavButtons,
    refreshZoomControl,
    refreshStar,
    fetchCookies,
    closeSuggestions,
    resetSuggestionsForActivation,
    refreshTabIndicators, // Mission 20 F3 Leg 1 (DD11): the single chip-refresh owner (site-security-controller.js)
    renderMedia,
    renderPrivacy,
    setDevtoolsPressed,
    refreshBookmarksSurfaces,
    // M16 F2 Leg 1 (DD1/DD7): the welcome panel is owned by welcome-controller.js;
    // this controller only toggles it on activation-class events (late-bound
    // forwarding functions — welcome-controller.js is constructed after this
    // one, the renderer.js `let controller` idiom).
    showWelcomePanel,
    hideWelcomePanel,
    // Mission 20 F1 Leg 2 (DD1/AC3): the load-failure panel, same late-bound
    // wrapper-function shape as the welcome pair above.
    showLoadFailurePanel,
    hideLoadFailurePanel,
    // Mission 20 F3 Leg 2 (DD3): the hang bar's own activation-class
    // projection — hang-notice-controller.js's `project(tab)`.
    projectHangNotice
  } = deps;
  // Trusted-tab pseudo-jar display name (Leg 3, ownership ruling from the Leg 1
  // design review — folded into DD3): every trusted internal tab used to hardcode
  // `name: 'Settings'`, which was fine for one internal page but wrong for the other
  // two (`goldfinch://downloads`, `goldfinch://jars`). Derive the label from the URL
  // host instead. This is ONLY the container tooltip/fallback (the dot title, the
  // automation-indicator fallback) — tab TITLES still come from the page `<title>`.
  // `id: 'internal'` and the internal-partition pairing (below) are UNCHANGED — that
  // pairing is the documented data-loss guard.
  const INTERNAL_JAR_NAMES = {
    settings: 'Settings',
    downloads: 'Downloads',
    jars: 'Cookie Jars',
    vault: 'Vault',
    automation: 'Automation'
  };
  function internalJarName(url) {
    try {
      return INTERNAL_JAR_NAMES[new URL(url).host] || 'Settings';
    } catch {
      return 'Settings';
    }
  }

  /**
   * Strip-record construction (M09 F6 Leg 4 — the review-M3 factoring), shared by
   * BOTH createTab and the adopt-tab branch: the tab object + tabs.set + the tab
   * button DOM + its listener set (click/auxclick/contextmenu/dragstart/dragend) +
   * strip append + the four title update points (tab-title text, tooltip,
   * aria-label, close-button aria-label) when an initial `title` is known.
   * Callers own everything else — URL gates, jar resolution, wcId provisioning
   * (createTab's tabCreate invoke vs adopt's direct assignment), insertAt,
   * activation.
   * @param {{ id: string, url: string, jar: Tab['container'], trusted: boolean, title?: string | null }} parts
   * @returns {Tab}
   */
  function buildStripRecord({ id, url, jar, trusted, title = null }) {
    // Both trusted (internal) and untrusted (web) tabs use WebContentsView via IPC (Leg 3).
    // tab.webview is null for all tabs; internal tabs use tab.wcId exactly like web tabs.
    const tab = {
      id,
      webview: null, // no <webview> element — all tabs are WebContentsViews (Leg 3)
      trusted,
      title: 'New tab',
      url,
      favicon: null,
      media: [],
      mediaToken: null,
      selected: new Set(),
      wcId: null,
      privacy: blankPrivacy(),
      container: jar,
      loadFailure: null
    };
    tabs.set(id, tab);

    // Tab button in the strip.
    const btn = document.createElement('div');
    btn.className = 'tab';
    btn.dataset.id = id;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', 'false');
    btn.tabIndex = -1;
    // aria-controls points at the shared content region (#webviews), the single container that
    // shows the active tab's content. Leg 1 migrated web tabs to native WebContentsViews (no
    // per-tab DOM node); Leg 3 migrates internal tabs the same way — #webviews is the one
    // element common to both, and the only non-dangling IDREF target.
    btn.setAttribute('aria-controls', 'webviews');
    // M09 F2 DD3: the reorder chord joins the existing close shortcut (space-separated
    // alternatives per the ARIA aria-keyshortcuts syntax).
    btn.setAttribute('aria-keyshortcuts', 'Delete Control+Shift+ArrowLeft Control+Shift+ArrowRight');
    btn.setAttribute('aria-label', 'New tab');
    // Colored dot for every jar; the internal (Settings) pseudo-jar is chrome, not a
    // user container — no dot.
    // isSafeColor-guarded like every other jar-color sink (peer idiom: pages/settings.js,
    // pages/jars-section-controller.js, pages/vault.js, menu-overlay.js) — jar.color rides
    // straight into an innerHTML style attribute, so an unsafe value falls back to neutral
    // rather than breaking out of the attribute.
    const dotColor = isSafeColor(jar.color) ? jar.color : '#9aa0ac';
    const dot =
      jar.id === 'internal'
        ? ''
        : `<span class="tab-jar" style="background:${dotColor}" title="${escapeHtml(jar.name)}${jar.burner ? ' (burner)' : ''}"></span>`;
    // .tab-row wraps the visible content (flex row + padding): a CSS container query cannot
    // restyle the element that establishes the container itself, so the padding-compress
    // disclosure stage (styles.css) needs a descendant of `.tab` (the query container) to
    // target — see the styles.css comment above `.tab-row`.
    // favicon <img draggable="false"> (M09 F11 Leg 2): the native tab drag owns the
    // gesture — grabbing the favicon must drag the TAB, never start an image drag
    // (mirrors the lightbox img.draggable=false idiom).
    // .tab-status (Mission 20 F1 Leg 2, AC4): hidden warning-glyph span,
    // written ONLY by load-failure-controller.js's applyStripState — occupies
    // the favicon's own slot (same width, styles.css) so no new @container
    // disclosure stage is needed.
    btn.innerHTML = `<span class="tab-row">${dot}<img class="tab-fav hidden" alt="" draggable="false" /><span class="tab-status" hidden aria-hidden="true"></span><span class="tab-title">New tab</span><button class="tab-close" tabindex="-1" aria-label="Close tab: New tab">✕</button></span>`;
    // Native HTML5 DnD source (M09 F11 Leg 2): every tab is draggable at rest; the
    // dragstart/dragend handlers below own reorder + tear-off + the Leg 3 cross-window seam.
    btn.draggable = true;
    btn.addEventListener('click', (e) => {
      if (/** @type {HTMLElement} */ (e.target).closest('.tab-close')) {
        if (tabs.size > 1 && !isLastTab(id)) freezeTabWidths(id); // DD5: defer reflow on pointer-close
        // Sortie 08 DD6: only the two pointer sites pass a pointer. `detail === 0` is a
        // keyboard-synthesized click with no real position.
        if (e.detail > 0) closeTab(id, { pointer: { x: e.clientX, y: e.clientY } });
        else closeTab(id);
        return;
      }
      // Activation ruling (M09 F11 Leg 2): native HTML5 DnD does NOT fire a `click`
      // after a completed drag, so a plain click is the only thing that reaches here —
      // no click-suppression flag is needed (the drag path activates in `dragstart`).
      activateTab(id);
    });
    // Middle-click close (M09 F1 DD3): rides the identical deferred-reflow pointer-close path as
    // the ✕ button. Filter to button 1 (middle) — auxclick also fires for buttons 3/4 (back/
    // forward) which must no-op here. preventDefault documents intent (middle-click autoscroll is
    // already foreclosed by the chrome document's overflow:hidden).
    btn.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      if (tabs.size > 1 && !isLastTab(id)) freezeTabWidths(id);
      closeTab(id, { pointer: { x: e.clientX, y: e.clientY } }); // sortie 08 DD6
    });
    // Tab context menu (M09 F5 Leg 1, DD2): a real right-click AND the Context-Menu
    // key / Shift+F10 on a FOCUSED tab both deliver here (the single native
    // `contextmenu` event Chromium dispatches for both — the toolbar-pin-button
    // precedent). Menu open ≠ activation: this listener never calls activateTab, so
    // right-clicking (or Menu-keying) a BACKGROUND tab opens ITS menu without
    // switching to it.
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openTabContextMenu(id, btn);
    });
    // Native drag SOURCE (M09 F11 Leg 2, DD3 unified rewrite): `dragstart`/`dragend`
    // on the tab own the whole gesture — reorder, tear-off, and the Leg 3 cross-window
    // seam. The old pointerdown drag-record + document pointermove/up/cancel state
    // machine is gone; native HTML5 DnD owns arming (no threshold), and the OS-native
    // drag image crosses window bounds (DD4).
    btn.addEventListener('dragstart', (e) => {
      const dt = e.dataTransfer;
      // wcId gate: a tab whose guest view has not been provisioned yet cannot be
      // identified across the IPC — refuse the drag rather than ship a null wcId.
      if (tab.wcId == null || !dt) {
        e.preventDefault();
        return;
      }
      activateTab(id); // Chrome parity: dragging a background tab activates it
      // DD2 provenance (Leg 3): declare the drag main-side — the cross-window adopt
      // refuses a payload the source never declared. Bookended by tabDragEnded below.
      window.goldfinch.tabDragStarted(tab.wcId);
      // Identity payload — the EXACT shape validateMoveTabPayload + requestTearOff use
      // ({ wcId, url, title, favicon, container }); burner container + favicon are
      // renderer-only facts, so main cannot rebuild them from the wcId.
      dt.setData(
        TAB_DND_MIME,
        JSON.stringify({
          wcId: tab.wcId,
          url: tab.url,
          title: tab.title,
          favicon: tab.favicon,
          container: tab.container
        })
      );
      dt.effectAllowed = 'move';
      // Cursor-follow (DD3/DD4): the tab ITSELF is the drag image, offset to the grab point —
      // the OS-native image is the out-of-window feedback, so it must be snapshotted NOW,
      // while the tab is still opaque (the `.dragging` hole is deferred a frame, below).
      const r = btn.getBoundingClientRect();
      dt.setDragImage(btn, e.clientX - r.left, e.clientY - r.top);
      releaseTabWidths(); // the drag's own transforms own the geometry from here (clears any DD5 freeze)
      // Session snapshot: slot geometry is read ONCE here and stays valid for the whole
      // drag — displacement is transform-only, and transforms never reflow layout. Every
      // coordinate is WINDOW-LOCAL (DD16). stripRect is #tabstrip, not #tabs: a pointer
      // over the drag spacer or the window controls has NOT left the strip.
      const tabEls = orderedTabEls();
      const startOrder = tabEls.map((el) => el.dataset.id || '');
      const sr = els.tabstrip.getBoundingClientRect();
      dnd = {
        tabId: id,
        wcId: tab.wcId,
        startOrder,
        draggedIndex: startOrder.indexOf(id),
        slotRects: tabEls.map((el) => {
          const b = el.getBoundingClientRect();
          return { left: b.left, width: b.width };
        }),
        stripRect: { left: sr.left, top: sr.top, right: sr.right, bottom: sr.bottom },
        currentDropIndex: null,
        tearOff: false,
        dropHandled: false
      };
      // The opacity hole goes on the NEXT frame: setDragImage snapshots the element at the
      // end of the dragstart dispatch, so adding `.dragging` synchronously would capture an
      // invisible tab as the drag image.
      requestAnimationFrame(() => {
        if (dnd && dnd.tabId === id) btn.classList.add('dragging');
      });
    });
    // dragend: release-point tear-off disambiguation. A release that no strip `drop` handled
    // tears off when EITHER the dragover-latched `tearOff` flag is set OR the release point
    // itself classifies outside the strip — the flag alone misses fast boundary exits (the
    // last dragover can land back in the reorder zone a frame before the cursor leaves).
    // Escape mid-drag folds in here: the browser aborts the drag into dragend with no drop,
    // and the unhandled in-strip release announces the cancel. Coordinates are WINDOW-LOCAL
    // e.clientX/clientY (DD16-clean — NEVER screenX).
    btn.addEventListener('dragend', (e) => {
      // DD2 provenance bookend — BEFORE the null-`dnd` early return, so a drag whose
      // session was defensively canceled mid-gesture still ends its registration (main
      // clears on a grace timer; a just-dispatched adopt cannot race into 'not-dragging',
      // and a consumed registration makes this a no-op).
      if (tab.wcId != null) window.goldfinch.tabDragEnded(tab.wcId);
      if (!dnd) return;
      const tabId = dnd.tabId;
      const wasCommitted = dnd.dropHandled;
      const releaseZone = classifyDragPoint(
        /** @type {{left:number,top:number,right:number,bottom:number}} */ (dnd.stripRect),
        /** @type {{left:number,width:number}[]} */ (dnd.slotRects),
        e.clientX,
        e.clientY,
        dnd.draggedIndex
      );
      const doTearOff = !dnd.dropHandled && (dnd.tearOff || releaseZone.zone === 'tearOff');
      clearDragVisuals();
      dnd = null; // SYNCHRONOUS — the tear-off request the session outlives must never read a live `dnd`
      if (doTearOff) requestTearOff(tabId);
      else if (!wasCommitted) announceTabStatus('Move canceled');
    });
    els.tabs.appendChild(btn);
    tab.btn = btn;

    // Initial title seed (M09 F4 Leg 2, DD2 step 4 — reopen/duplicate; M09 F6 adopt):
    // apply the four title update points instead of flashing "New tab" — mirrors
    // onTabTitle's own update set so a restored/adopted tab looks indistinguishable
    // from one that already received its first page-title-updated event.
    if (typeof title === 'string' && title) {
      tab.title = title;
      tab.btn.querySelector('.tab-title').textContent = title;
      tab.btn.title = title;
      tab.btn.setAttribute('aria-label', title);
      const closeBtn = tab.btn.querySelector('.tab-close');
      if (closeBtn) closeBtn.setAttribute('aria-label', `Close tab: ${title}`);
    }

    return tab;
  }

  // M09 F4 Leg 2 (DD2 step 3): `restoreHistory` and `insertAt` are the reopen-chain's
  // two additive optional fields — every existing call site (which never passes
  // them) is unaffected. `restoreHistory: {entries, index, title}` rides straight
  // through to the `tab-create` IPC payload (main branches on its presence, DD2
  // step 4); `title` is read HERE (renderer-side only, stripped of no further
  // meaning to main) to seed the initial strip title. `insertAt` lands the tab at
  // its ORIGINAL strip position via the existing commitTabMove machinery (F2 DD1).
  function createTab(
    url,
    container = null,
    {
      trusted = false,
      restoreHistory = null,
      insertAt = null,
      scriptOpened = false,
      background = false,
      localPdf = null
    } = {}
  ) {
    // Defensive drag-cancel (M09 F2 Leg 2 Edge Case): the only tab-list mutation paths are
    // closeTab/createTab; either one invalidates a live drag's slotRects snapshot mid-gesture.
    if (dnd) cancelDnd();
    // Provenance is the CALL SITE, never the URL: trusted is an explicit caller arg.
    // The untrusted branch validates with isSafeTabUrl (which rejects `goldfinch://`),
    // so web content reaching here via onOpenTab can never select the internal branch.
    // Mission 26 Flight 2 (leg `local-pdf-chrome`): a local-PDF create names a main-held handle, never a URL.
    // It needs `url === null` and `trusted === false` and is checked BEFORE the URL gate; any other
    // `localPdf` shape is refused. Everything without `localPdf` takes today's gate unchanged.
    const localPdfOk =
      !!localPdf &&
      url === null &&
      trusted === false &&
      typeof localPdf.handle === 'string' &&
      typeof localPdf.displayPath === 'string' &&
      typeof localPdf.fileName === 'string';
    if (localPdf) {
      if (!localPdfOk) return null;
    } else {
      const ok = trusted ? isInternalPageUrl(url) : isSafeTabUrl(url);
      if (!ok) return null;
    }
    const id = `tab-${++ctx.tabSeq}`;
    // ⚠️ DATA-LOSS TRAP: the synthetic internal jar is set as the `jar` ITSELF — one object
    // that the webview `partition` attribute, `tab.container`, AND the dot logic all derive
    // from. If the partition were set to the internal string while tab.container stayed the
    // resolved default, a New Identity click on the Settings tab would wipe the user's real
    // `persist:goldfinch` jar (identity-new reads tab.container.partition).
    const jar = localPdf
      ? jarsClient.makeBurner() // a fresh burner per file, ignoring any container (flight DD2)
      : trusted
        ? {
            id: 'internal',
            name: internalJarName(url),
            color: '#9aa0ac',
            partition: window.goldfinch.internalPartition
          }
        : container || resolveNewTabContainer(jarsClient.containers, jarsClient.defaultId) || jarsClient.makeBurner();

    // Strip-record construction extracted (M09 F6 Leg 4, review M3): shared with
    // the adopt-tab branch. The initial-title seed covers the reopen/duplicate
    // restoreHistory case (M09 F4 DD2 step 4 — the same condition as before).
    const tab = buildStripRecord({
      id,
      url: localPdf ? localPdf.displayPath : url,
      jar,
      trusted,
      title: localPdf
        ? localPdf.fileName
        : restoreHistory && typeof restoreHistory.title === 'string' && restoreHistory.title
          ? restoreHistory.title
          : null
    });
    // The chrome-side flag every surface reads (Enter guard, privacy panel, tab context menu). Kept current
    // by this controller's own `onTabDidNavigate` listener and by adopt.
    if (localPdf) tab.localPdf = { displayPath: localPdf.displayPath };
    // Renderer-local provenance for the window.close() gate (issue #119): true
    // only for tabs born from a page's window.open (the onOpenTab path). Not
    // persisted and not carried across move/adopt — a moved tab loses the flag
    // and falls back to the stricter history-length rule (the safe direction).
    tab.scriptOpened = scriptOpened;

    // M09 F4 Leg 2 (DD2 step 3): `insertAt` lands the reopened tab at its ORIGINAL
    // strip position (Chrome parity). The tab is already appended (last slot), so
    // this is a one-shot move via the existing commitTabMove (F2 DD1) machinery.
    // Clamped to [0, current-max] against the top end — commitTabMove's own
    // `|| null` append-at-end fallback already handles "past the end" gracefully.
    // A negative insertAt (the capture-side -1 sentinel for "position unknown at
    // capture time") is treated as "no move" — the tab stays appended at the end
    // rather than being clamped up to position 0, which would misrepresent an
    // unknown position as "was first".
    if (Number.isInteger(insertAt) && insertAt >= 0) {
      const maxIndex = orderedTabIds().length - 1;
      commitTabMove(id, Math.min(insertAt, maxIndex));
    }

    // All tabs (web and internal) use WebContentsView via IPC (Leg 3).
    // For internal tabs: trusted:true causes main to construct with internal webPreferences
    // (internal-preload.js, contextIsolation:true, sandbox:true, partition:INTERNAL_PARTITION).
    // For web tabs: trusted:false → web prefs (webview-preload.js, contextIsolation:false).
    // restoreHistory (M09 F4 Leg 2, DD2 step 3/4, additive/optional) rides straight
    // through to main — main's tab-create handler branches on its presence to skip
    // loadURL and call navigationHistory.restore() instead.
    window.goldfinch
      .tabCreate({
        ...(localPdf ? { localPdf: { handle: localPdf.handle } } : { url }),
        partition: jar.partition,
        trusted,
        // Mission 26 Flight 1 (DD14): only the onOpenTab path (a page's window.open / target=_blank, or the
        // jars page's own open) sets this; main stamps the new tab for the download policy.
        ...(scriptOpened ? { scriptOpened: true } : {}),
        ...(restoreHistory && !localPdf ? { restoreHistory } : {})
      })
      .then((wcId) => {
        // A refused local-PDF create (stale handle, another window's, a failed handler) answers null: drop the
        // strip record through the ordinary close (it skips `tabClose` for a null wcId) instead of leaving a
        // live, activated tab with no view. A count only, never the path. Other creates never get null from
        // the chrome's own calls, so their path is unchanged.
        if (localPdf && typeof wcId !== 'number') {
          console.warn('[tab] local PDF create refused');
          if (tabs.has(tab.id)) closeTab(tab.id);
          return;
        }
        onViewCreated(tab, wcId);
      });

    // background: true (M15 F1 DD10, Leg 1 AC): skip self-activation for this
    // create ONLY — every existing call site (which never passes it) keeps the
    // default path byte-for-byte, activation still synchronous. A background
    // tab's wcId-arrival .then() above naturally no-ops (its id never became
    // ctx.activeTabId), so no further branching is needed there.
    if (!background) activateTab(id);
    return tab;
  }

  // onViewCreated(tab, wcId) (M16 F2 Leg 1, DD2 — extracted with ZERO behavior
  // change from createTab's wcId-arrival .then(), then shared with attachView
  // below so the two paths cannot drift): the closed-before-arrival guard, the
  // active-tab refresh set, and (new this leg) applyToolbarAffordances +
  // the welcome-panel hide (a tab that just acquired a view is never a
  // welcome record any longer, but the panel may still be showing if THIS
  // tab is the active one).
  function onViewCreated(tab, wcId) {
    if (!tabs.has(tab.id)) {
      // Squawk 0018 / issue #134 item 3: the tab was closed while tab-create
      // was in flight. Main already constructed and attached a guest view for
      // this wcId (tab-create is synchronous main-side) — nothing else will
      // ever close it, so close it now through the ordinary close IPC.
      // stripIndex is moot (this wcId never had a strip entry) but -1 mirrors
      // the append-sentinel shape close sends normally; skipCapture stops
      // main from pushing a phantom closed-tab-stack entry for a tab the user
      // never actually saw.
      window.goldfinch.tabClose(wcId, -1, { skipCapture: true });
      return;
    }
    tab.wcId = wcId;
    // If this tab is still active, refresh state now that wcId is available.
    if (tab.id === ctx.activeTabId) {
      // Make the WebContentsView visible now that its wcId has arrived.
      // activateTab() ran synchronously with wcId still null, so the
      // tab-set-active IPC was skipped — send it here to show the view.
      // Full slot: find never insets the guest (DD8 — the overlay floats).
      window.goldfinch.tabSetActive(tab.wcId, measureWebviewsSlotDIP());
      // Track the now-visible view (web or internal) for the outgoing-hide path.
      ctx.activeViewWcId = tab.wcId;
      updateNavButtons();
      // Design review cycle 2 [high]: re-run here too, not just in
      // activateTab — otherwise every ordinary tab's Media/Shields/DevTools
      // buttons stay disabled until the operator switches away and back.
      applyToolbarAffordances(tab);
      if (!tab.welcome) hideWelcomePanel();
      refreshZoomControl(tab);
      // sync path 3/5 (M15 F1 Leg 2, AC "five sync paths"): without this,
      // restoreHistory-based creates (duplicate/reopen/restore) can boot a
      // permanently hidden star since they skip loadURL and may never fire
      // did-navigate.
      refreshStar(tab);
      // Activation-class bar-render trigger 1/2 (M15 F2 Leg 3, DD7 table
      // 3/5): the wcId-arrival path is also an activation-class event —
      // suppression + bar content must re-derive here too, not just star.
      refreshBookmarksSurfaces(tab);
      if (!els.privacyPanel.classList.contains('collapsed')) {
        fetchCookies();
      }
    }
  }

  // applyToolbarAffordances(tab) (M16 F2 Leg 1, DD7 — extracted from
  // activateTab's toolbar-disable block): the pinnable buttons act on the
  // active tab's web content, so they are inert on internal tabs AND on a
  // viewless (welcome) record — same disable, one more reason. Called from
  // activateTab AND from onViewCreated (design review cycle 2 [high]) so an
  // ordinary tab's buttons re-enable the instant its wcId arrives rather than
  // staying disabled until the next tab switch.
  function applyToolbarAffordances(tab) {
    const disabled = isInternalTab(tab) || tab.wcId == null;
    els.toggleMedia.disabled = disabled;
    els.togglePrivacy.disabled = disabled;
    els.toggleDevtools.disabled = disabled;
  }

  // openWelcomeTab({ container, reasons, pendingQuery }) (M16 F2 Leg 1, DD1/DD3):
  // the ONE viewless-record constructor. Mirrors createTab's untrusted branch
  // for jar resolution and strip insertion — no tabCreate IPC, wcId stays
  // null. tab.url stays '' so updateAddressChip's empty-URL branch keeps the
  // address bar writable with its placeholder (Implementation Guidance #2).
  /**
   * @param {{ container?: Tab['container']|null, reasons: Iterable<string>, pendingQuery?: string|null }} opts
   * @returns {Tab}
   */
  function openWelcomeTab({ container = null, reasons, pendingQuery = null }) {
    // No `if (dnd) cancelDnd()` here (unlike createTab/closeTab): every call
    // site (Ctrl+T, the `+` pill, a container-menu item, the boot path) is
    // driven from OUTSIDE the tab strip's native-DnD pointer capture, so it
    // cannot race a live drag session in practice — keeping the pinned FIVE
    // cancelDnd() call sites (AC7, tab-drag-invariants.test.js) exact.
    const id = `tab-${++ctx.tabSeq}`;
    const jar =
      container || resolveNewTabContainer(jarsClient.containers, jarsClient.defaultId) || jarsClient.makeBurner();
    const tab = buildStripRecord({ id, url: '', jar, trusted: false, title: 'Welcome to Goldfinch' });
    tab.welcome = { reasons: new Set(reasons), pendingQuery };
    activateTab(id);
    return tab;
  }

  // attachView(tab, url) (M16 F2 Leg 1, DD2): the ONLY place a welcome record
  // acquires a view. Validates with isSafeTabUrl BEFORE sending — a rejected
  // URL is a silent no-op (the address bar keeps the typed text). Guards a
  // second navigate racing an in-flight attach (Edge Cases): only the LATEST
  // URL survives, applied via tabNavigate once the first attach's wcId lands.
  function attachView(tab, url) {
    if (!tab || tab.wcId != null) return; // already has a view — nothing to attach
    if (tab.attaching) {
      tab.pendingUrl = url;
      return;
    } // queue the latest only
    if (!isSafeTabUrl(url)) return;
    tab.attaching = true;
    tab.welcome = null;
    if (tab.id === ctx.activeTabId) hideWelcomePanel();
    window.goldfinch.tabCreate({ url, partition: tab.container.partition, trusted: false }).then((wcId) => {
      tab.attaching = false;
      onViewCreated(tab, wcId);
      if (tab.pendingUrl != null && tab.wcId != null) {
        const pending = tab.pendingUrl;
        tab.pendingUrl = null;
        window.goldfinch.tabNavigate({ wcId: tab.wcId, verb: 'loadURL', args: [pending] });
      }
    });
  }

  // welcomeReasons(home, engine) (M16 F2 Leg 2, DD7): pure — the reasons a
  // welcome tab should carry, given the two resolved preference values.
  // Callers only invoke this once they already know the home page is unset
  // (the caller's own branch on `home == null`) — `home` is accepted anyway
  // (rather than dropped as an unused parameter) so the signature documents
  // that intent at every call site and stays symmetric for the boot path,
  // which computes both from values awaited in its own Promise.all rather
  // than from the caches (design review [high] — the boot barrier does not
  // await searchEngine today, so the boot branch must not read the live
  // cache). Exported for the boot path (renderer.js) and unit-tested.
  /**
   * @param {string|null} home
   * @param {string|null} engine
   * @returns {string[]}
   */
  function welcomeReasons(home, engine) {
    return ['home', ...(engine == null ? ['search'] : [])];
  }

  // openNewTab(container?) (M16 F2 Leg 1/2, DD4/DD7): the resolver EVERY "new
  // tab" call site routes through now that createTab has no default URL
  // argument. A set home page still wins outright (a normal tab); an unset
  // home page opens a welcome tab whose reasons cover whichever of
  // home/search are ALSO unset — both blocks show when neither preference is
  // set yet.
  function openNewTab(container = null) {
    const home = currentHomePage();
    if (home != null) return createTab(home, container);
    return openWelcomeTab({ container, reasons: welcomeReasons(home, currentSearchEngine()) });
  }

  // orderedTabIds() (M09 F2 DD1): the single accessor for DOM-order tab ids — the
  // pure `tabs` Map is id→tab lookup only; its insertion order is NOT load-bearing
  // after this flight (a tab can move without ever leaving/re-entering the Map).
  // Reads `els.tabs` children rather than trusting the Map, and filters to `.tab`
  // elements so any future non-tab child of the strip can't corrupt the order.
  function orderedTabIds() {
    return [...els.tabs.children]
      .filter((el) => el.classList.contains('tab'))
      .map((el) => /** @type {HTMLElement} */ (el).dataset.id);
  }

  // commitTabMove(id, targetIndex) (M09 F2 DD1): DOM move commit helper, shared with
  // next leg's pointer-drop. `targetIndex` is the tab's index in the FINAL DOM order
  // (as produced by the pure tab-order model). insertBefore-based: an instant step,
  // no animation (matches the DD5 commit-step idiom used elsewhere in the strip).
  function commitTabMove(id, targetIndex) {
    const tab = tabs.get(id);
    if (!tab || !tab.btn) return;
    const tabEls = [...els.tabs.children].filter((el) => el.classList.contains('tab'));
    const withoutMoving = tabEls.filter((el) => el !== tab.btn);
    // The element that should immediately FOLLOW the moved tab in the final order is
    // withoutMoving[targetIndex] (see tab-order.js's dropIndexFromPointer semantics —
    // targetIndex counts positions among the OTHER slots). null (past the end) appends.
    const referenceEl = withoutMoving[targetIndex] || null;
    els.tabs.insertBefore(tab.btn, referenceEl);
  }

  // ------------------------------------------------------------ native tab drag (M09 F11 Leg 2)
  //
  // DD3 (unified rewrite): all tab drags are native HTML5 DnD — ONE gesture for reorder,
  // tear-off, and cross-window drop, no modifier. `dragstart` snapshots the session (per-tab,
  // above); `dragover` recomputes the reorder/tearoff preview; `drop` ships a same-window
  // reorder; `dragend` runs the tear-off disambiguation gate. Native DnD owns arming (no
  // pointer threshold, no `shouldArm`), and the OS-native drag image crosses window bounds
  // (DD4) — replacing the old pointer state machine (pointerdown record + document
  // pointermove/up/cancel) wholesale. Transport + disambiguation are spike-validated (Leg 1
  // probes 2–4). Module-scoped `dnd` session (null when idle).
  //
  // M09 F8's SECOND AXIS + zone survives (DD16): inside #tabstrip it reorders, released
  // outside it tears off — the zone decision stays pure (tab-drag-zone.js). Every coordinate
  // is WINDOW-LOCAL — `e.clientX/Y` against this window's own rects, never
  // `screenX`/`getBounds`/`screen`, which the spike measured to be a cached fiction on this rig.
  /**
   * The live drag session, snapshotted at dragstart (null when idle). `startOrder`/`slotRects`/
   * `draggedIndex` are the arm-time slot geometry the displacement preview and the drop commit
   * both read; `currentDropIndex` is the last dragover's reorder index (null until the first
   * displacement, and re-nulled while the tear-off zone is latched); `tearOff` is the dragover-
   * latched zone flag dragend disambiguates on; `dropHandled` is set synchronously by the strip
   * `drop` handler so dragend does not tear off a committed move.
   * @type {{ tabId: string, wcId: number, startOrder: string[], draggedIndex: number,
   *   slotRects: {left:number,width:number}[],
   *   stripRect: {left:number,top:number,right:number,bottom:number},
   *   currentDropIndex: number|null, tearOff: boolean, dropHandled: boolean }|null} */
  let dnd = null;

  // The tear-off round-trip's state (DD6) — SEPARATE from `dnd` and carrying NO visual state,
  // so all `cancelDnd()` sites stay no-ops across it and none can fire a false 'Move canceled'
  // on a SUCCESSFUL move. It is the freshness test: a reply whose `dropSeq` is not the current
  // record's is discarded, leaving main the sole authority on what happened.
  //
  // DD6's "any strip mutation clears it" is NARROWED to mutations of a DIFFERENT tab: a
  // tear-off's own success arrives as `tab-moved-away` for the pending tab BEFORE its reply
  // lands, and clearing there would make our own success read as stale and silence the
  // announcement DD5 requires. The leak DD6 guarded against cannot happen — `invoke` always
  // settles and the `.then` always clears.
  let dropSeq = 0;
  /** @type {{ dropSeq: number, tabId: string }|null} */
  let pendingDrop = null;

  /** The `.tab` elements in current DOM order (element form of orderedTabIds()). */
  function orderedTabEls() {
    return /** @type {HTMLElement[]} */ ([...els.tabs.children].filter((el) => el.classList.contains('tab')));
  }

  /** Clear every tab's drag-visual state (inline transform + `.dragging`/`.detaching` classes). */
  function clearDragVisuals() {
    for (const t of tabs.values()) {
      if (!t.btn) continue;
      t.btn.style.transform = '';
      t.btn.classList.remove('dragging');
      t.btn.classList.remove('detaching');
    }
  }

  /**
   * Recompute and apply sibling transforms for the current drop index (DD2 Chrome idiom —
   * the opening gap IS the live drop indication; transforms only, never layout). Rebuilds
   * the hypothetical final order (the dragged tab inserted at `targetIndex` among the
   * remaining slots — the SAME semantics commitTabMove's own `targetIndex` parameter uses,
   * so this previews exactly what the eventual commit will produce) and, for every OTHER
   * tab, translates it by the delta between its ORIGINAL slot rect (snapshotted at
   * dragstart — transforms never reflow layout, so the snapshot stays valid for the whole
   * drag) and the slot rect it now visually occupies. Exact for non-uniform tab widths
   * (sliver counts) — not an approximation via a single shared slot width.
   * @param {number} targetIndex
   */
  function applyDragDisplacement(targetIndex) {
    if (!dnd) return;
    const { tabId, startOrder, slotRects, draggedIndex } = dnd;
    const remainingIds = startOrder.filter((_, i) => i !== draggedIndex);
    const refId = remainingIds[targetIndex];
    const finalOrder =
      refId != null
        ? [...remainingIds.slice(0, targetIndex), tabId, ...remainingIds.slice(targetIndex)]
        : [...remainingIds, tabId];
    finalOrder.forEach((tid, finalIdx) => {
      if (tid === tabId) return; // the dragged tab is the native drag image; its slot is the `.dragging` opacity hole
      const t = tabs.get(tid);
      if (!t || !t.btn) return;
      const origIdx = startOrder.indexOf(tid);
      const delta = slotRects[finalIdx].left - slotRects[origIdx].left;
      t.btn.style.transform = delta ? `translateX(${delta}px)` : '';
    });
  }

  /**
   * Detach-pending displacement: the pointer left the strip, so the siblings close ranks as
   * though the tab were already gone — the SAME slot assignment as a drop past the last slot
   * (above, `refId == null` puts the dragged tab last and the loop skips it either way), so
   * the reorder path is reused rather than its delta loop transcribed.
   */
  function applyDetachDisplacement() {
    if (dnd) applyDragDisplacement(dnd.startOrder.length - 1);
  }

  /** Abort the live drag: clear the drag visuals (transforms + classes — nothing else was
   * ever touched, so restore is free), drop the session, and announce. */
  function cancelDnd() {
    if (!dnd) return;
    clearDragVisuals();
    dnd = null;
    announceTabStatus('Move canceled');
  }

  const TAB_DND_MIME = 'application/x-goldfinch-tab';
  // Document-level `dragover` (NOT #tabs, and that is the mechanism, not a shortcut): accept
  // this window's own tab drag so the OS keeps the drag alive, and recompute the reorder/
  // tear-off preview. Tear-off detection needs pointer points OUTSIDE #tabstrip, and #tabs ⊂
  // #tabstrip — a #tabs-scoped listener would feed classifyDragPoint only in-strip points and
  // could never classify tearOff. NO ghost pill (retired — DD4 amend: the native drag image is
  // the out-of-window feedback). Coordinates stay WINDOW-LOCAL (DD16).
  document.addEventListener('dragover', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.types.includes(TAB_DND_MIME)) return;
    // Accepted UNCONDITIONALLY for the MIME (Leg 3): a FOREIGN window's drag must be
    // accepted here or its `drop` never fires — the OS delivers a drop only to a window
    // whose dragover preventDefault()ed. The zone/displacement body below stays gated on
    // this window's OWN `dnd` (source-window-only preview).
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move'; // MANDATORY (spike probe3) — else the drop is silently rejected
    if (!dnd) return; // not this window's own drag — no zone work for a foreign one
    const zone = classifyDragPoint(dnd.stripRect, dnd.slotRects, e.clientX, e.clientY, dnd.draggedIndex);
    const tab = tabs.get(dnd.tabId);
    if (zone.zone === 'tearOff') {
      if (!dnd.tearOff) {
        // latch once per zone entry — the class add + close-ranks are idempotent per entry
        dnd.tearOff = true;
        dnd.currentDropIndex = null; // force a displacement recompute on the way back into the strip
        if (tab && tab.btn) tab.btn.classList.add('detaching');
        applyDetachDisplacement();
      }
      return;
    }
    if (dnd.tearOff) {
      dnd.tearOff = false; // back inside the strip — the reorder preview takes over
      if (tab && tab.btn) tab.btn.classList.remove('detaching');
    }
    if (zone.index !== dnd.currentDropIndex) {
      dnd.currentDropIndex = zone.index;
      applyDragDisplacement(zone.index);
    }
  });
  // `drop` on #tabs (the no-drag drop target — #tabstrip's app-region:drag background cannot
  // receive it): `dropHandled` is set SYNCHRONOUSLY (drop fires before dragend) so `dragend`
  // does not tear off a committed move. A same-window payload commits the reorder at the last
  // dragover's drop index; the announce fires only when the order actually changed (a drop
  // back into the original slot is not a move).
  els.tabs.addEventListener('drop', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.types.includes(TAB_DND_MIME)) return;
    e.preventDefault();
    if (dnd) dnd.dropHandled = true;
    // The full identity-payload shape rides through to tabAdoptByDrop on the foreign
    // branch; the same-window branch reads only wcId.
    /** @type {{ wcId: number, url: string, title: string, favicon: string | null,
     *   container: { id: string, name: string, color: string, partition: string, burner?: boolean } }|null} */
    let payload;
    try {
      payload = JSON.parse(e.dataTransfer.getData(TAB_DND_MIME));
    } catch {
      payload = null; // malformed payload — treat as not-ours
    }
    if (!payload || typeof payload.wcId !== 'number') return;
    if (dnd && payload.wcId === dnd.wcId) {
      const tabId = dnd.tabId;
      const targetIndex = dnd.currentDropIndex ?? dnd.draggedIndex;
      const before = orderedTabIds();
      clearDragVisuals(); // the committed DOM order replaces the transform preview of it
      commitTabMove(tabId, targetIndex);
      const after = orderedTabIds();
      if (after.join(' ') !== before.join(' ')) {
        announceTabStatus(`Tab moved to position ${after.indexOf(tabId) + 1} of ${after.length}`);
      }
      return;
    }
    // Cross-window adopt (Leg 3, DD1): a foreign drag's payload — adopt it into THIS
    // window via the new IPC and announce the result HERE (leg DD4: the target owns the
    // authoritative reply; the source suppresses its own tear-off's no-tab echo).
    // Null-`dnd`-own-tab guard first: the payload naming one of THIS window's own tabs
    // with no live session is a mid-drag-canceled same-window release (a popup createTab
    // or tab-close ran cancelDnd under the native drag) — silent no-op, main's
    // 'same-window' refusal stays as defense-in-depth, never invoked spuriously.
    if (!dnd && findTabByWcId(payload.wcId)) return;
    window.goldfinch.tabAdoptByDrop(payload).then((result) => {
      announceTabStatus(moveOutcomeMessage(result, 'this window'));
    });
  });
  // Escape mid-drag: the PRIMARY path is native — the browser aborts the drag and fires
  // `dragend` (no drop) → `Move canceled` (keydown is not dispatched to the page during a native
  // drag loop). This listener is the defensive parity site: it cancels cleanly if an Escape ever
  // reaches the page with a live `dnd`.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dnd) {
      e.preventDefault();
      cancelDnd();
    }
  });
  // (F11 Leg 2) No resize→cancelDnd under native DnD: a native drag captures the pointer, so a
  // manual mid-drag resize is impossible; the WSLg spurious resize on cursor-exit was racing
  // dragend and canceling tear-offs.

  /**
   * Dispatch a tear-off drop (DD5/DD6). Takes only a tabId, so it cannot come to depend on the
   * drag session it outlives. Payload is this renderer's strip snapshot (the menu path's —
   * burner container and favicon exist only here); NO coordinate rides it.
   * @param {string} tabId
   */
  function requestTearOff(tabId) {
    const tab = tabs.get(tabId);
    if (!tab || tab.wcId == null) return; // nothing to move — the strip mutated under the drag
    const seq = ++dropSeq;
    pendingDrop = { dropSeq: seq, tabId };
    window.goldfinch
      .tabTearOff({
        wcId: tab.wcId,
        url: tab.url,
        title: tab.title,
        favicon: tab.favicon,
        container: tab.container
      })
      .then((result) => {
        // Still ours? A newer drop, or a strip mutation under us, invalidated this reply.
        if (!pendingDrop || pendingDrop.dropSeq !== seq) return;
        pendingDrop = null;
        // Adopted-elsewhere signature (Leg 3, leg DD4): a successful cross-window drop
        // reads `no-tab` here — the target's adopt moved the tab before this tear-off
        // dispatched, and `tab-moved-away` (sent during the adopt, earlier on this same
        // ordered pipe) has already emptied the local map. The TARGET announced the
        // outcome, so this is suppressed — a `no-tab` with the tab STILL PRESENT is a
        // true anomaly and stays announced.
        if (result && result.ok === false && result.reason === 'no-tab' && !tabs.has(tabId)) return;
        // DD5: EVERY outcome is announced. On success `tab-moved-away` has already removed the
        // tab, so this announcement is all that is left to do either way.
        announceTabStatus(moveOutcomeMessage(result, 'a new window'));
      });
  }

  /**
   * The screen-reader announcement for a tab move — tear-off or cross-window (DD5: silence is
   * not an outcome). ONE map over the move core's ONE result union, parameterized by the
   * destination phrase.
   *
   * IT IS SHARED BECAUSE THE JUSTIFICATION FOR NOT SHARING IT DID NOT SURVIVE BEING CHECKED.
   * Leg 4 first wrote a second, near-duplicate map on the stated grounds that "the reason
   * vocabulary overlaps but every message differs". Held up against the two drafts, they are
   * the SAME sentences over a different destination. Sharing them is the argument the move
   * core itself makes one screen up — share ONE move, not two transcriptions of it — and it
   * applies to the thing that DESCRIBES the move as much as to the move.
   *
   * TOTAL by construction: a default arm plus a final fallthrough, so no input reaches an
   * implicit `undefined` return. That totality, not the wording, is what makes silence
   * unreachable, and it is what the invariants suite pins.
   *
   * `no-target` is reachable only on the cross-window path — tear-off always creates its own
   * destination, so it cannot hit it. The map is total over the CORE'S union rather than over
   * any one caller's reachable subset, which is why that arm is here and harmless.
   * @param {{ ok: true, windowId: number }|{ ok: false, reason: string }|null|undefined} result
   * @param {string} dest  the destination as the sentence needs it ('a new window' / 'another window')
   * @returns {string}
   */
  function moveOutcomeMessage(result, dest) {
    if (result && result.ok === false) {
      switch (result.reason) {
        case 'no-target':
          return 'That window is no longer open — the tab was not moved';
        case 'sole-tab':
          return `Cannot move the only tab to ${dest}`;
        case 'internal':
          return `This tab cannot be moved to ${dest}`;
        default:
          return `Move to ${dest} failed`;
      }
    }
    if (result && result.ok) return `Tab moved to ${dest}`;
    return `Move to ${dest} failed`; // no reply at all — still an outcome, never silence
  }

  /**
   * @param {string} id
   * @param {{ pointer?: { x: number, y: number } }} [opts] pointer — set ONLY by the two
   *   pointer-close sites (sortie 08 DD6); the tab under it becomes active after removal.
   */
  function closeTab(id, opts) {
    // Defensive drag-cancel (M09 F2 Leg 2 Edge Case): a tab-list mutation during a live drag
    // invalidates its slotRects snapshot regardless of which tab this close targets.
    if (dnd) cancelDnd();
    if (pendingDrop && pendingDrop.tabId !== id) pendingDrop = null; // DD6 narrowed — see the pendingDrop note
    const tab = tabs.get(id);
    if (!tab) return;
    // M09 F4 Leg 1: snapshot the strip position BEFORE DOM removal below —
    // orderedTabIds() reads live `#tabstrip` children, so capturing this AFTER
    // `tab.btn.remove()` would always yield -1 (Architect second-pass nit).
    // Rides the tabClose bridge so main can record it on the closed-tab-stack
    // entry for positional reopen (DD2).
    const stripIndex = orderedTabIds().indexOf(id);
    // All tabs are WebContentsViews (Leg 3). Internal tabs (trusted) use tabClose just like web tabs.
    if (tab.wcId != null) {
      if (tab.wcId === ctx.activeViewWcId) ctx.activeViewWcId = null;
      window.goldfinch.tabClose(tab.wcId, stripIndex);
    }
    tab.btn.remove();
    tabs.delete(id);

    // Sortie 08 DD3/DD4: a pointer close activates the tab now under the cursor — ONE
    // activation, never the fallback followed by a second switch (that would flash the
    // DOM-order-last tab). Resolved only after removal (and after the width freeze).
    const wasActive = ctx.activeTabId === id;
    const target = opts && opts.pointer ? tabIdAtPoint(opts.pointer.x, opts.pointer.y) : null;
    if (target) {
      if (wasActive || target !== ctx.activeTabId) activateTab(target);
      return;
    }

    if (wasActive) {
      // DD1: DOM order is authoritative — orderedTabIds() reads the current strip,
      // NOT Map insertion order (which no longer necessarily matches visual order
      // once a tab has been reordered). Squawk 0177: the right neighbour of the
      // closed tab, or the left one when it was rightmost (stripIndex above).
      const next = neighbourAfterRemoval(orderedTabIds(), stripIndex);
      if (next) activateTab(next);
      else openNewTab(); // never leave the window with zero tabs
    }
  }

  function activateTab(id) {
    const tab = tabs.get(id);
    if (!tab) return;
    ctx.activeTabId = id;

    // Suggestions invalidation (design review, HIGH): bump suggest.seq on EVERY
    // activation, unconditionally — an in-flight historySuggest response for the
    // PREVIOUS tab's jar must never paint after switching (acceptSuggestResponse
    // rejects it on the seq mismatch). Also reset local paint state immediately;
    // in the ordinary case (tab.wcId already set) main already closes the sheet
    // on tab-switch (tab-set-active → closeMenuOverlay('tab-switch')) — do NOT
    // double-send the close IPC here, the async Ch7 confirms this same reset.
    resetSuggestionsForActivation();

    for (const t of tabs.values()) {
      const isActive = t.id === id;
      // All tabs (web + internal) are WebContentsViews; visibility managed via tab-set-active IPC.
      t.btn.classList.toggle('active', isActive);
      t.btn.setAttribute('aria-selected', String(isActive));
      t.btn.tabIndex = isActive ? 0 : -1;
    }

    // Surface projection (Mission 20 F1 Leg 2, DD1/AC3; precedence amended
    // F3 Leg 2, DD1): a tab is either a viewless welcome record OR a real tab
    // that may be crashed/failed — never both (a welcome record has no
    // guest, so it can never carry a crash or a load failure). Exactly one of
    // #welcome-surface / #load-failure-surface / neither is ever visible;
    // precedence crash > loadFailure > welcome > neither (a crash and a load
    // failure are exclusive by construction, so this collapses to one call —
    // render() itself branches on tab.crash first). Driven from every
    // activation-class event, mirroring onViewCreated's own toggle so no
    // surface lags a tab switch.
    if (tab.crash || tab.loadFailure) {
      hideWelcomePanel();
      showLoadFailurePanel(tab);
    } else if (tab.welcome) {
      hideLoadFailurePanel();
      showWelcomePanel(tab);
    } else {
      hideWelcomePanel();
      hideLoadFailurePanel();
    }
    // Mission 20 F3 Leg 2 (DD3): re-project the hang bar for the newly active
    // tab on every activation — mirrors the panel projection above.
    projectHangNotice(tab);

    els.address.value = tab.url || '';
    refreshTabIndicators(tab);
    refreshZoomControl(tab);
    refreshStar(tab); // sync path 4/5 (M15 F1 Leg 2) — covers adopt-tab too (single body)
    // Activation-class bar-render trigger 2/2 (M15 F2 Leg 3, DD7 table 4/5):
    // covers tab switch AND adopt (single body, same as refreshStar above).
    refreshBookmarksSurfaces(tab);

    if (tab.wcId != null) {
      // Send tab-set-active with bounds (main handles visibility + hides the previous
      // view — and closes any prior overlay find session on a switch). Full slot: find
      // never insets the guest (DD8 — the overlay floats over it).
      window.goldfinch.tabSetActive(tab.wcId, measureWebviewsSlotDIP());
      // Track the now-visible view (web or internal) for the outgoing-hide path.
      ctx.activeViewWcId = tab.wcId;
      // Per-tab find restore (DD9): re-open the overlay session with this tab's saved
      // text. MUST be sent AFTER tabSetActive — same sender, so IPC delivery order is
      // guaranteed, and main's tab-set-active switch-close then precedes this reopen.
      // Do NOT defer into a .then()/rAF: interleaving with a second fast switch would
      // break the ordering that makes an A→B→A double-switch safe. Tabs without
      // findOpen need no else-branch — main already closed the session on the switch.
      if (tab.findOpen && !isInternalTab(tab)) {
        window.goldfinch.findOverlayOpen({ wcId: tab.wcId, findText: tab.findText || '' });
      }
    } else {
      // wcId not yet arrived — hide the outgoing view while we wait; the tabCreate .then()
      // sends tabSetActive once wcId is available. Read the tracker BEFORE clearing.
      if (ctx.activeViewWcId != null) window.goldfinch.tabHide(ctx.activeViewWcId);
      ctx.activeViewWcId = null;
      // Brand-new-tab path (design review, MEDIUM): createTab's synchronous
      // activateTab() call runs before any tab-set-active IPC reaches main (wcId
      // is still null here), so main's tab-switch close never fires in this
      // window — close explicitly (no-op if nothing was open).
      closeSuggestions('navigation');
    }
    renderMedia();
    renderPrivacy();
    // Cookies are fetched on demand when the Privacy panel opens. On tab switch the
    // panel re-renders but does not re-fetch — kick one off for web tabs whose cookies
    // are still null so the Cookies section doesn't stay "Loading…".
    if (
      !els.privacyPanel.classList.contains('collapsed') &&
      isWebTab(tab) &&
      tab.privacy &&
      tab.privacy.cookies == null
    ) {
      fetchCookies();
    }
    updateNavButtons();

    // Tab-scoped toolbar disable (HAT polish; M16 F2 Leg 1 — extracted into
    // applyToolbarAffordances, now ALSO wcId-gated for a viewless welcome
    // record). The pinnable buttons (Media, Shields, DevTools) act on the
    // active tab's web content, so they are functionally inert on goldfinch://
    // internal tabs and on a tab with no live view yet. This is SEPARATE from
    // applyToolbarPins (pin-driven visibility, DD5) — disabled state is
    // tab-activation-driven. Switching to a tab with a live web view
    // re-enables all three.
    applyToolbarAffordances(tab);

    // DevTools pressed-state reconcile (DD3 rebuild trigger (b): tab activation).
    // Query the newly-active tab's live open state; the ctx.activeTabId === tab.id re-check
    // guards the async isDevtoolsOpen promise against a fast double-switch painting the
    // wrong tab's state. Internal / no-wcId tabs force pressed false (button is inert there).
    if (!isInternalTab(tab) && tab.wcId != null) {
      window.goldfinch
        .isDevtoolsOpen({ webContentsId: tab.wcId })
        .then((open) => {
          if (ctx.activeTabId === tab.id) setDevtoolsPressed(!!open);
        })
        .catch(() => {});
    } else {
      setDevtoolsPressed(false);
    }
  }

  function activeTab() {
    return tabs.get(ctx.activeTabId) || null;
  }

  /** @param {Tab|null} tab @returns {boolean} */
  function isInternalTab(tab) {
    // tab.container.id === 'internal' is set at the createTab trusted branch (~467)
    // when { trusted: true } is passed. Keep these two sites in sync. (DD5)
    return !!(
      tab &&
      tab.container &&
      (tab.container.id === 'internal' || tab.container.partition === window.goldfinch.internalPartition)
    );
  }

  /** @param {Tab|null} tab @returns {boolean} */
  function isWebTab(tab) {
    return !isInternalTab(tab);
  }

  // Is `id` the last (rightmost) tab in DOM order? A pointer-close of the last tab must
  // NOT freeze widths (issue #97): with no right neighbour to slide into the vacated slot,
  // #newtab-pill shifts left under the stationary cursor and — because the pill lives inside
  // #tabstrip — the #tabstrip mouseleave that releases the freeze can never fire, wedging the
  // shrunken widths and capturing subsequent clicks on the pill. Reflowing immediately instead
  // lets the new last tab's ✕ expand back out toward the cursor (serial-close parity with the
  // mid-list case). DOM order is authoritative — orderedTabIds() reads the live strip.
  function isLastTab(id) {
    const ids = orderedTabIds();
    return ids[ids.length - 1] === id;
  }

  // Sortie 08 DD3: the id of the `.tab` under a viewport point, or null (no elementFromPoint,
  // nothing/no tab hit, or an id not in `tabs`). Call only AFTER the closed tab left the DOM.
  /**
   * @param {number} x
   * @param {number} y
   * @returns {string | null}
   */
  function tabIdAtPoint(x, y) {
    if (typeof document.elementFromPoint !== 'function') return null;
    const el = document.elementFromPoint(x, y);
    const tabEl = el && typeof el.closest === 'function' ? el.closest('.tab') : null;
    const tid = tabEl && tabEl.dataset ? tabEl.dataset.id : undefined;
    return tid && tabs.has(tid) ? tid : null;
  }

  let widthsFrozen = false;
  // Deferred resize-on-close (DD5): freeze remaining tabs' rendered widths so a pointer-close
  // doesn't reflow the strip out from under the cursor. Released on #tabstrip mouseleave.
  // Sortie 08 DD9: with `closingId`, the closed tab's right neighbour is pinned at the CLOSED
  // tab's width (not its own) so it fills the vacated slot and lands under the cursor.
  function freezeTabWidths(closingId) {
    for (const t of tabs.values()) {
      t.btn.style.flex = `0 0 ${t.btn.getBoundingClientRect().width}px`;
    }
    const closing = closingId !== undefined ? tabs.get(closingId) : undefined;
    if (closing) {
      const order = orderedTabIds();
      const nextId = order[order.indexOf(closingId) + 1];
      const next = nextId !== undefined ? tabs.get(nextId) : undefined;
      if (next) next.btn.style.flex = `0 0 ${closing.btn.getBoundingClientRect().width}px`;
    }
    widthsFrozen = true;
  }
  function releaseTabWidths() {
    if (!widthsFrozen) return;
    for (const t of tabs.values()) t.btn.style.flex = '';
    widthsFrozen = false;
  }
  els.tabstrip.addEventListener('mouseleave', releaseTabWidths);

  // Measure the webviews slot in DIP coordinates (no devicePixelRatio division —
  // getBoundingClientRect() already returns DIP on Electron/Chromium).
  function measureWebviewsSlotDIP() {
    const r = els.webviews.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
  }

  // The guest is never inset (DD8, M05 F7): find — formerly the only inset contributor
  // (computeTopInsetDIP/measureWebviewsSlotWithInsetDIP, deleted at the F7 cutover) —
  // now floats as a main-owned overlay WebContentsView above the full-bounds guest.
  // Menus float the same way on the menu-overlay sheet (M05 F8) — the guest stays
  // live at full bounds under an open menu.

  // Debounced geometry send: sends the active web tab's bounds after a rAF,
  // coalescing multiple rapid calls (resize, panel toggle) into one send.
  function sendActiveBounds() {
    if (ctx.rafGeometryPending) return;
    ctx.rafGeometryPending = true;
    requestAnimationFrame(() => {
      ctx.rafGeometryPending = false;
      const t = activeTab();
      // All active views (web AND internal) need geometry updates on resize/panel-toggle —
      // internal tabs are WebContentsViews now (Leg 3), not <webview> elements. Excluding
      // internal here stranded them at stale bounds until a tabSetActive (tab switch) re-bounded
      // them. Always the full slot: find never insets the guest (DD8 — the overlay floats).
      if (t && t.wcId != null) {
        window.goldfinch.tabSetBounds(t.wcId, measureWebviewsSlotDIP());
      }
    });
  }

  // wireWebview removed (Leg 3): all tabs — web and internal — are now WebContentsViews;
  // no <webview> elements are constructed and wireWebview is unreachable. Tab-strip events
  // (navigate, title, favicon, load, find) are forwarded from main via wireTabViewEvents +
  // the module-level onTab* IPC subscriptions. No `will-attach-webview` handler or `webviewTag`
  // option remains — the `<webview>` machinery was removed when tabs moved to WebContentsView (M05 F3).

  // ---------------------------------------------------------------------------
  // Move-to-new-window branches (M09 F6 Leg 4, DD5 step 3). BOTH registrations
  // sit at module top level, ABOVE the boot gate (review H1): the
  // window-boot-config invoke that releases main's queued adopt-tab can only be
  // issued after this module finishes evaluating, so these subscriptions provably
  // exist before any adopt-tab/tab-moved-away arrives.
  // ---------------------------------------------------------------------------

  /**
   * The chrome-side local-PDF flag from a main payload: `{ displayPath }` for a plain object with a string
   * `displayPath`, else null (anything missing or malformed leaves the flag off).
   * @param {any} v
   * @returns {{ displayPath: string } | null}
   */
  function localPdfFlag(v) {
    return v && typeof v === 'object' && !Array.isArray(v) && typeof v.displayPath === 'string'
      ? { displayPath: v.displayPath }
      : null;
  }

  // The flag follows every main-frame commit: `tab-did-navigate` carries `localPdf: { displayPath }` while the
  // tab shows its PDF (and after Back to the revoked address), `null` once it has left, and no key at all for
  // a tab that never was one. This controller's OWN listener (the preload's `on` allows several), so
  // `renderer.js` gains no line.
  window.goldfinch.onTabDidNavigate((payload) => {
    if (!payload || typeof payload.wcId !== 'number' || !('localPdf' in payload)) return;
    const tab = findTabByWcId(payload.wcId);
    if (!tab) return;
    const flag = localPdfFlag(payload.localPdf);
    if (flag) tab.localPdf = flag;
    else delete tab.localPdf;
  });

  // adopt-tab (TARGET chrome): strip insertion WITHOUT createTab — the
  // webContents already lives (true re-parenting; construction is not an option).
  // The payload is everything the strip needs (H2/M4: main-authoritative
  // url/title; renderer-only favicon + FULL container object, so burner tabs are
  // adoptable) — no follow-up round-trip. Deliberately re-derived/lost on move
  // (documented): media list (repopulates on the next tab-media-list push), find
  // state (the session closed with the source binding), privacy aggregate
  // (repopulates on the next privacy-net).
  window.goldfinch.onAdoptTab((payload) => {
    if (!payload || typeof payload.wcId !== 'number') return;
    if (!payload.container || typeof payload.container !== 'object') return;
    if (findTabByWcId(payload.wcId)) return; // already adopted — defensive no-op
    if (dnd) cancelDnd(); // tab-list mutation invalidates a live drag's snapshot
    pendingDrop = null; // DD6: an adopt is never the pending tab's own success — always invalidates
    const id = `tab-${++ctx.tabSeq}`;
    const tab = buildStripRecord({
      id,
      url: typeof payload.url === 'string' ? payload.url : '',
      jar: payload.container,
      // Mission 20 Flight 3 Leg 3 (leg-3 design review Decision): the
      // move-window path never carries an internal tab (main refusal, M4) and
      // its payload has no `trusted` field at all, so `!!payload.trusted` is
      // `false` there unchanged; chrome recovery's adopt DOES carry an
      // internal tab and stamps `trusted: true` main-side (never renderer-
      // supplied) — honoring it here is what keeps a recovered Settings/
      // Downloads/Jars tab internal rather than a web page with toolbar
      // buttons enabled.
      trusted: !!payload.trusted,
      title: typeof payload.title === 'string' && payload.title ? payload.title : null
    });
    // A moved or recovered local-PDF tab keeps its flag (main sends the display path, never the token).
    const adoptedPdf = localPdfFlag(payload.localPdf);
    if (adoptedPdf) tab.localPdf = adoptedPdf;
    // Direct wcId assignment (review M3): no tabCreate invoke, no provisioning
    // .then — the guest view was re-parented main-side before this send.
    tab.wcId = payload.wcId;
    if (isDataImageUrl(payload.favicon)) {
      tab.favicon = payload.favicon;
      const img = /** @type {HTMLImageElement|null} */ (tab.btn.querySelector('.tab-fav'));
      if (img) {
        img.src = payload.favicon;
        img.classList.remove('hidden');
      }
    }
    // Focus rules: the moved tab is this window's active tab (Chrome parity) —
    // UNLESS the payload explicitly says otherwise (Mission 20 Flight 3 Leg 3:
    // chrome recovery adopts N tabs in one boot round-trip and stamps
    // `active: false` on every entry but the record's own `activeTabWcId`;
    // absent `active` still activates, so the move path's single-adopt
    // round-trip — which never sends this field — is unaffected).
    // activateTab sends tab-set-active with THIS window's measured slot bounds —
    // correcting the main-side H3 seed against any chrome-layout delta.
    if (payload.active !== false) activateTab(id);
  });

  // tab-moved-away (SOURCE chrome): strip removal WITHOUT destroy — mirrors
  // closeTab FIELD BY FIELD minus the stack/IPC pieces: cancelDnd, button
  // remove, tabs.delete, the ctx.activeViewWcId clear, the next-activation fallback.
  // The strip index is read only for the neighbour pick, NO tabClose IPC, NO closed-tab capture (the tab is
  // alive in another window). The ctx.activeViewWcId clear is load-bearing (review
  // M3's named cross-window bug): a stale ctx.activeViewWcId here would tabHide the
  // moved guest IN THE TARGET WINDOW on this window's next activation.
  window.goldfinch.onTabMovedAway((payload) => {
    if (!payload || typeof payload.wcId !== 'number') return;
    const tab = findTabByWcId(payload.wcId);
    if (!tab) return;
    // Leg 3 silent-clear (leg DD4): the departing tab IS the live drag session tab — a
    // successful cross-window adopt beat our own dragend, and the TARGET announces that
    // outcome. Clear WITHOUT the Move-canceled announce (the defensive cancel below then
    // no-ops on the null session). NOTE this region sits past the maskComments regex
    // blind spot (see sole-tab-move-close-source.test.js) — keep this comment quote-free.
    if (dnd && dnd.wcId === payload.wcId) {
      clearDragVisuals();
      dnd = null;
    }
    if (dnd) cancelDnd();
    // DD6 narrowed (see the pendingDrop note): this fires on the tear-off SUCCESS path, for the
    // pending tab, BEFORE its reply lands — clearing here would silence our own success.
    if (pendingDrop && pendingDrop.tabId !== tab.id) pendingDrop = null;
    if (tab.wcId === ctx.activeViewWcId) ctx.activeViewWcId = null;
    const movedStripIndex = orderedTabIds().indexOf(tab.id);
    tab.btn.remove();
    tabs.delete(tab.id);
    if (ctx.activeTabId === tab.id) {
      // DD1: DOM order is authoritative — same neighbour pick as closeTab (squawk 0177). NO
      // else-createTab arm (M09 F10 L3): an empty-strip tab-moved-away now means
      // main is CLOSING this window (the sole-tab consolidate path closes the
      // emptied source), so booting a tab would race a tab-create into a closing
      // window (orphan-guest leak). The non-empty branch is all that remains.
      const next = neighbourAfterRemoval(orderedTabIds(), movedStripIndex);
      if (next) activateTab(next);
    }
  });

  // ResizeObserver: send updated bounds to the active web tab when the webviews slot resizes.
  const webviewsSlotObserver = new ResizeObserver(() => sendActiveBounds());
  webviewsSlotObserver.observe(els.webviews);

  // ---------------------------------------------------------------------------
  // FIX 1 belt-and-suspenders (D-GEOMETRY): immediately re-measure + resend bounds
  // when main signals that the window was maximized/unmaximized/resized. This bypasses
  // the rAF guard for the case where the chrome view itself has just been resized by
  // main (before the ResizeObserver fires with settled layout). Does NOT coalesce —
  // it sends the current layout immediately, trusting that main sent the signal only
  // after applying chromeView.setBounds (so layout is stable).
  window.goldfinch.onTriggerSendBounds(() => {
    // Force a fresh measurement, bypassing the rAF coalescing guard.
    // Re-schedule a rAF-based send too for the settled-layout measurement.
    ctx.rafGeometryPending = false; // cancel any pending rAF (it was reading stale bounds)
    sendActiveBounds(); // reschedule with fresh pending
  });

  /* --------------------------------------------------------- automation hook */

  // Automation hook — chrome renderer ONLY (this file is the privileged app shell;
  // it is never the preload for a guest webview, so web content cannot reach this).
  // Thin wrappers over the existing tab ops; main drives these via executeJavaScript
  // and applies the authoritative internal-session filter on its side (DD1/DD5).
  //
  // openTab uses a dom-ready RACE GUARD: createTab calls activateTab
  // synchronously, and dom-ready can fire before this Promise body runs. We
  // attach the listener first, then re-check tab.wcId immediately so a
  // just-fired dom-ready is never missed into the timeout path.
  const OPEN_TAB_TIMEOUT_MS = 5000;

  // @ts-ignore — dynamic property on Window; intentional chrome-renderer-only automation hook (DD1/DD5)
  window.__goldfinchAutomation = {
    listTabs() {
      return [...tabs.values()].map((t) => ({
        wcId: t.wcId, // null until dom-ready
        url: t.url,
        // F2 (post-acceptance fix pass): a failed tab reports the same
        // host-derived label the strip shows — never the stale/empty page
        // title the guest's error document may have set. Mission 20 F3 Leg 2
        // (DD9): a crashed tab uses the same label (failedTabTitle reads
        // crash.url first).
        title: t.crash || t.loadFailure ? failedTabTitle(t) : t.title,
        jarId: t.container ? t.container.id : null,
        active: t.id === ctx.activeTabId,
        // Mission 20 F1 Leg 2 (AC8): renderer-sourced census fields — the
        // renderer holds the failure the moment main pushes it, no new drive op.
        // Mission 20 Flight 2 Leg 2 (AC4): a folded cert failure reports the
        // more specific `cert-blocked` state — `t.loadFailure.cert` is only
        // ever set for a genuine ERR_CERT_* failure (guest-wiring.js's fold).
        // Mission 20 Flight 3 Leg 2 (DD9): crash > cert-blocked/failed > hung
        // > ok — a dead renderer is never also reported failed or hung (the
        // crash handler clears both in the same step it stamps `crash`).
        loadState: t.crash
          ? LOAD_STATES.CRASHED
          : t.loadFailure?.cert
            ? LOAD_STATES.CERT_BLOCKED
            : t.loadFailure
              ? LOAD_STATES.FAILED
              : t.hung
                ? LOAD_STATES.HUNG
                : LOAD_STATES.OK,
        loadError: t.crash
          ? { code: t.crash.exitCode, name: t.crash.reason }
          : t.loadFailure
            ? { code: t.loadFailure.code, name: t.loadFailure.name }
            : null,
        // Mission 20 Flight 2 Leg 2 (AC4/DD7): the security enum, pushed by
        // main's own tab-security channel and stored on the tab record by
        // site-security-controller.js. Mission 20 Flight 2 Leg 4 (design
        // review, HIGH, belt-and-suspenders): a failed/cert-blocked tab
        // reports `none` regardless of a stale prior value — main's own
        // did-fail-load fix (guest-wiring.js) is the source-of-truth fix;
        // this guard just keeps the census honest even if that push is ever
        // missed or races. Mission 20 Flight 3 Leg 2: a crashed tab reports
        // `none` too (main's render-process-gone handler stamps it).
        security: t.crash || t.loadFailure ? 'none' : (t.security ?? 'none')
      }));
    },
    openTab(url, jarId) {
      let container = null;
      if (jarId != null) {
        container = jarsClient.containers.find((c) => c.id === jarId) || null;
        // Unknown jarId → REFUSE (DD3): do NOT silently fall back to the resolved default.
        if (!container) throw new Error('automation: unknown-jar — no container ' + jarId);
      }
      const tab = createTab(url, container); // null container → createTab resolves the current default jar (or a fresh burner when Burner holds the flag)
      if (!tab) return null; // URL rejected
      if (tab.wcId != null) return tab.wcId;
      // All tabs (web + internal) are WebContentsViews (Leg 3): wait for wcId to be set
      // via the tabCreate IPC promise resolving. The old trusted-webview dom-ready poll
      // branch is removed — internal tabs no longer have a <webview> element.
      return new Promise((resolve) => {
        const check = setInterval(() => {
          if (tab.wcId != null) {
            clearInterval(check);
            clearTimeout(timeout);
            resolve(tab.wcId);
          }
        }, 20);
        const timeout = setTimeout(() => {
          clearInterval(check);
          resolve(tab.wcId ?? null);
        }, OPEN_TAB_TIMEOUT_MS);
      });
    },
    closeTabByWcId(wcId) {
      const tab = findTabByWcId(wcId);
      if (!tab) return false;
      closeTab(tab.id);
      return true;
    },
    activateTabByWcId(wcId) {
      const tab = findTabByWcId(wcId);
      if (!tab) return false;
      activateTab(tab.id);
      return true;
    }
  };

  function findTabByWcId(id) {
    for (const tab of tabs.values()) if (tab.wcId === id) return tab;
    return null;
  }

  return {
    createTab,
    openWelcomeTab,
    attachView,
    openNewTab,
    welcomeReasons,
    closeTab,
    activateTab,
    activeTab,
    findTabByWcId,
    isInternalTab,
    isWebTab,
    orderedTabIds,
    commitTabMove,
    moveOutcomeMessage,
    releaseTabWidths,
    measureWebviewsSlotDIP,
    sendActiveBounds
  };
}
