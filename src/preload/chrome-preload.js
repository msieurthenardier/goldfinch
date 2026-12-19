'use strict';

// Preload for the browser UI (the renderer that draws toolbar, tabs, media panel).
// Exposes a minimal, audited surface to the renderer via contextBridge.

const { contextBridge, ipcRenderer, webUtils } = require('electron');
const { INTERNAL_PARTITION } = require('../shared/internal-page');
const { isMcpAutomationEnabled } = require('../shared/automation-dev');
const { createFileDropHandlers } = require('./chrome-file-drop');

// Mission 26 Flight 2 (leg `local-pdf-drop`, DD5): OS file drops onto the chrome. The listeners live HERE,
// not in the page world, because `webUtils.getPathForFile` needs the original `File` (a `File` crossing
// `contextBridge` is a clone). The paths go to main on ONE literal channel; no bridge method exists and
// nothing (path or File) reaches the main world.
{
  const drop = createFileDropHandlers({
    getPathForFile: (file) => webUtils.getPathForFile(file),
    send: (payload) => ipcRenderer.send('chrome-drop-files', payload)
  });
  globalThis.document.addEventListener('dragover', drop.onDragOver);
  globalThis.document.addEventListener('drop', drop.onDrop);
}

contextBridge.exposeInMainWorld('goldfinch', {
  // --- platform ---
  platform: process.platform,

  // --- window controls ---
  windowMinimize: () => ipcRenderer.send('window-minimize'),
  windowToggleMaximize: () => ipcRenderer.send('window-toggle-maximize'),
  windowClose: () => ipcRenderer.send('window-close'),
  appQuit: () => ipcRenderer.send('app-quit'),
  unpinToolbarItem: (item) => ipcRenderer.send('unpin-toolbar-item', item),
  // Ctrl+Shift+B / the Settings checkbox both converge here (M15 F1 Leg 3, DD7):
  // one-way send, the unpin-toolbar-item shape — main flips bookmarksBarEnabled
  // and broadcasts settings-changed itself.
  toggleBookmarksBar: () => ipcRenderer.send('toggle-bookmarks-bar'),
  windowIsMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  onWindowMaximizedChange: (cb) => ipcRenderer.on('window-maximized-change', (_e, isMax) => cb(isMax)),
  // New Window command (M09 F6 Leg 4, DD5): kebab item + Ctrl/Cmd+N →
  // dispatchChromeAction('new-window') → this invoke. Resolves the new
  // BaseWindow id (unused by the renderer today — informational).
  windowCreate: () => ipcRenderer.invoke('window-create'),
  // Boot-config invoke (DD5/L4 + the H1 readiness barrier): joins the boot-gating
  // Promise.all; { bootTab: false } only for move-created windows. Serving it
  // main-side is what releases any queued adopt-tab/tab-nav-state pair.
  windowBootConfig: () => ipcRenderer.invoke('window-boot-config'),

  // --- downloads ---
  downloadMedia: (payload) => ipcRenderer.invoke('download-media', payload),
  chooseDownloadDir: () => ipcRenderer.invoke('choose-download-dir'),
  showItemInFolder: (savePath) => ipcRenderer.invoke('show-item-in-folder', savePath),
  downloadsSnapshot: () => ipcRenderer.invoke('downloads-snapshot'),
  // M11 F1 Leg 1 (DD4): the downloads popup calls these with a numeric id only;
  // main resolves savePath from the downloads manager (never a renderer path).
  openDownloadedFile: (id) => ipcRenderer.invoke('open-downloaded-file', id),
  revealDownloadedFile: (id) => ipcRenderer.invoke('reveal-downloaded-file', id),

  // --- privacy ---
  onPrivacyNet: (cb) => ipcRenderer.on('privacy-net', (_e, data) => cb(data)),
  onPrivacyPermission: (cb) => ipcRenderer.on('privacy-permission', (_e, data) => cb(data)),
  privacyCookies: (payload) => ipcRenderer.invoke('privacy-cookies', payload),
  privacyClearCookies: (payload) => ipcRenderer.invoke('privacy-clear-cookies', payload),
  privacyClearStorage: (payload) => ipcRenderer.invoke('privacy-clear-storage', payload),

  // --- settings (chrome-trusted; read + subscribe only — writing is the settings page's job,
  // with ONE exception below) ---
  settingsGet: (key) => ipcRenderer.invoke('settings-get', key),
  onSettingsChanged: (cb) => ipcRenderer.on('settings-changed', (_e, all) => cb(all)),
  // welcomeSetPreference (M16 F2 Leg 1, DD1): the welcome surface's chrome-bridge
  // write — restricted main-side to homePage/searchEngine, the toggle-bookmarks-bar
  // shape (settings.set( directly + its own broadcast) but an invoke (not a bare
  // send) so the panel can react to a validator rejection.
  welcomeSetPreference: ({ key, value }) => ipcRenderer.invoke('chrome-welcome-set', { key, value }),

  // --- history (chrome-trusted; M08 Flight 4 Leg 1 — the omnibox's first history
  // bridge method, bare-handle like settingsGet above) ---
  historySuggest: (payload) => ipcRenderer.invoke('history-suggest', payload),

  // --- bookmarks (chrome-trusted; M15 Flight 1 "Bookmarking Core and Surfaces" Leg 1,
  // DD3 — sender-resolved, NO internal twin: every consumer this flight builds lives
  // in the chrome; JAR-ADDRESSED as of M15 Flight 2 "Jar-Scoped Bookmarks" — every
  // payload below carries jarId; see register-bookmarks-ipc.js) ---
  bookmarksGet: (payload) => ipcRenderer.invoke('bookmarks-get', payload),
  bookmarkAdd: (payload) => ipcRenderer.invoke('bookmark-add', payload),
  bookmarkUpdate: (payload) => ipcRenderer.invoke('bookmark-update', payload),
  bookmarkRemove: (payload) => ipcRenderer.invoke('bookmark-remove', payload),
  bookmarkReorder: (payload) => ipcRenderer.invoke('bookmark-reorder', payload),
  // M15 F1 Leg 4 (DD11), jar-addressed M15 F2 Leg 3: per-jar omnibox suggest
  // source. Response envelope mirrors historySuggest's {ok, suggestions} shape.
  bookmarksSuggest: (payload) => ipcRenderer.invoke('bookmarks-suggest', payload),
  // Fired after every bookmark mutation with `{ jarId }` (M15 F2 Leg 2 DD5 —
  // invalidation-not-snapshot); subscribers re-query via
  // bookmarksGet({ jarId }). Mirrors onJarsChanged's raw on() subscription
  // shape (no off* — chrome preload has no handle-based subscription
  // cleanup, same as onJarWiped).
  onBookmarksChanged: (cb) => ipcRenderer.on('bookmarks-changed', (_e, d) => cb(d)),
  // M15 F1 Leg 2: the bookmark-edit sheet's forwarded submit ({ id, action:
  // 'save'|'remove', name?, url? }) — main validates/closes, then forwards
  // here; the chrome subscriber issues the actual bookmarkUpdate/
  // bookmarkRemove (chrome is the sole bookmark-mutation issuer).
  onBookmarkEditSubmit: (cb) => ipcRenderer.on('bookmark-edit-submit', (_e, d) => cb(d)),
  // M15 F3 Leg 4 (DD6) — the bookmark-drag BOOKEND, the tabDragStarted/Ended
  // precedent. Both sends are BARE: the declaration answers only "a bookmark
  // drag is in flight in this window", never which bookmark, so there is nothing
  // in the payload for a forged send to aim (and guests cannot reach this bridge
  // at all — it is chrome-only).
  bookmarkDragStarted: () => ipcRenderer.send('bookmark-drag-started'),
  bookmarkDragEnded: () => ipcRenderer.send('bookmark-drag-ended'),
  // The inbound half: main forwards `{ targetWcId }` — the guest that ACTUALLY
  // received the drop, derived main-side from event.sender.id — after checking
  // the declaration above and consuming it. The url is never on this wire; the
  // chrome resolves it from its own live drag session.
  onBookmarkDrop: (cb) => ipcRenderer.on('bookmark-drop', (_e, d) => cb(d)),
  // M15 F3 Leg 5a (AC8) — the bar → overflow half. Main forwards `{ index }`, a
  // snapshot-local insertion index the SHEET reported, after gating it on sheet-
  // sender identity, open-token freshness, and menuType === 'bookmarks-overflow'.
  // Same no-authority shape as onBookmarkDrop: no bookmark id, no url, and no jar
  // on the wire — the chrome resolves all three from its own dragstart-time hold.
  onBookmarkOverflowDrop: (cb) => ipcRenderer.on('bookmark-overflow-drop', (_e, d) => cb(d)),
  // M15 F3 Leg 5b (AC3) — the REVERSE direction's lifecycle bracket. Main forwards
  // `{ phase: 'start' | 'end', token, index? }` from the overflow sheet's own
  // webContents: a drag started (or ended) inside the sheet, on snapshot-local row
  // `index`. The chrome has no dragstart/dragend of its own for such a gesture, so
  // this pair is what opens and closes its foreign-drag session. Same no-authority
  // shape as the two above: no bookmark id, no url, and no jar on the wire — the
  // chrome resolves the bookmark from its own overflow snapshot.
  onBookmarkSheetDrag: (cb) => ipcRenderer.on('bookmark-sheet-drag', (_e, d) => cb(d)),

  // --- shields ---
  shieldsGet: () => ipcRenderer.invoke('shields-get'),
  shieldsIsolationState: () => ipcRenderer.invoke('shields-isolation-state'),
  shieldsRestartToApply: () => ipcRenderer.invoke('shields-restart-to-apply'),
  shieldsSet: (patch) => ipcRenderer.invoke('shields-set', patch),
  shieldsPause: (payload) => ipcRenderer.invoke('shields-pause', payload),
  onShieldsChanged: (cb) => ipcRenderer.on('shields-changed', (_e, cfg) => cb(cfg)),

  // --- automation activity (chrome-trusted read + subscribe; SC10/DD6 toolbar indicator) ---
  // Bare read of the non-secret audit snapshot ({ sessions, log }); the raw on()
  // pattern matches onShieldsChanged. The matching automation:get-activity handler in
  // main.js is intentionally NOT origin-checked so this file:// surface can reach it.
  automationGetActivity: () => ipcRenderer.invoke('automation:get-activity'),
  onAutomationActivity: (cb) => ipcRenderer.on('automation-activity-changed', (_e, d) => cb(d)),

  // --- update check (leg `update-check`): state is main's; opening takes NO argument ---
  updateGetState: () => ipcRenderer.invoke('update:get-state'),
  onUpdateStateChanged: (cb) => ipcRenderer.on('update-state-changed', (_e, d) => cb(d)),
  updateOpenReleasePage: () => ipcRenderer.invoke('update:open-release-page'),

  // --- cookie jars / identities ---
  jarsList: () => ipcRenderer.invoke('jars-list'),
  jarsAdd: (payload) => ipcRenderer.invoke('jars-add', payload),
  jarsRename: (payload) => ipcRenderer.invoke('jars-rename', payload),
  jarsRemove: (payload) => ipcRenderer.invoke('jars-remove', payload),
  jarsSetDefault: (payload) => ipcRenderer.invoke('jars-set-default', payload),
  jarsGetDefault: () => ipcRenderer.invoke('jars-get-default'),
  // Retention-edit (M10 Flight 2, Leg 3 / behavior-spec finalization): the
  // ALREADY chrome-trusted `jars-set-retention` channel (M08 Flight 3, Leg
  // 1 / DD4) had no chrome-bridge wrapper before this leg — the goldfinch://
  // jars page's own retention `<select>` drives it via
  // window.goldfinchInternal.jarsSetRetention (internal-preload.js), which
  // an `evaluate` call cannot reach (internal-session evaluate is uniformly
  // refused — the apparatus fact this flight's behavior spec is built on).
  // This wrapper gives the behavior test's step 6 the SAME mechanism class
  // every prior act-path mutation already uses (a chrome-target `evaluate`
  // call against window.goldfinch), instead of the unproven alternative of
  // literally driving the internal page's `<select>` element.
  jarsSetRetention: (payload) => ipcRenderer.invoke('jars-set-retention', payload),
  // Fired by main after every jar mutation with { containers, defaultId }
  // (defaultId null ⇔ Burner). Renderer subscribes as of Flight 2 (DD2).
  onJarsChanged: (cb) => ipcRenderer.on('jars-changed', (_e, d) => cb(d)),
  identityNew: (payload) => ipcRenderer.invoke('identity-new', payload),
  // Per-jar data controls (Flight 4, Leg 1): granular class clears + full
  // identity wipe. Parity with the internal-preload.js jars wrappers, and the
  // behavior-test act path (DD9) drives these via chrome-target evaluate.
  jarsClearData: (payload) => ipcRenderer.invoke('jars-clear-data', payload),
  jarsWipe: (payload) => ipcRenderer.invoke('jars-wipe', payload),
  // Fired by main after jars-wipe succeeds, with { id } (Flight 4, Leg 3) — the
  // chrome renderer's cue to reload the jar's open web tabs (DD4). Same
  // one-liner shape as onJarsChanged; no off* — chrome preload has no
  // handle-based subscription cleanup.
  onJarWiped: (cb) => ipcRenderer.on('jar-wiped', (_e, d) => cb(d)),

  // --- page zoom ---
  zoomApply: ({ webContentsId, action }) => ipcRenderer.send('zoom-apply', { webContentsId, action }),
  onZoomChanged: (cb) => ipcRenderer.on('zoom-changed', (_e, d) => cb(d)),
  // Query the guest's live engine zoom factor (request/response). Authoritative source
  // for the address-bar label — distinct from the automation `getZoom` MCP tool.
  getZoom: ({ webContentsId }) => ipcRenderer.invoke('get-zoom', { webContentsId }),

  // --- native print (Save-as-PDF is a destination in the OS dialog) ---
  print: ({ webContentsId }) => ipcRenderer.send('print', { webContentsId }),

  // --- devtools (human path; the agent path is the MCP openDevTools/closeDevTools ops, DD1) ---
  // Two-way invoke (over zoom's one-way send) because the toolbar button (Leg 2) must reflect the
  // AUTHORITATIVE open/closed state: toggleDevtools resolves to the POST-toggle wc.isDevToolsOpened().
  // isDevtoolsOpen serves the on-activation reconcile (DD3) — exposed here, consumed by Leg 2.
  // The explicit webContentsId is captured at call time; main acts on THAT id, never activeTab() (TOCTOU).
  toggleDevtools: ({ webContentsId }) => ipcRenderer.invoke('toggle-devtools', { webContentsId }),
  isDevtoolsOpen: ({ webContentsId }) => ipcRenderer.invoke('is-devtools-open', { webContentsId }),
  // Fired by main's guest devtools-opened/devtools-closed listener (leg-1 spike POSITIVE — the events
  // fire on the guest webContents, which is the side we wire). Mirrors onZoomChanged; Leg 2
  // subscribes for live button updates. Payload { wcId, open }.
  onDevtoolsStateChanged: (cb) => ipcRenderer.on('devtools-state-changed', (_e, d) => cb(d)),

  // --- new container create (renderer collects name, main creates jar) ---
  // After "New container…": renderer collected the name via inline input; main creates the
  // jar and signals back 'chrome-new-tab-in-container'. Returns the new container object.
  newContainerCreate: (name) => ipcRenderer.invoke('new-container-create', { name }),

  // --- main → renderer: page context menu ---
  // Fired by main's guest context-menu listener with { wcId, params }. Renderer
  // builds the model and opens it on the menu-overlay sheet.
  onPageContextMenu: (cb) => ipcRenderer.on('page-context-menu', (_e, d) => cb(d)),

  // --- clipboard (renderer-side context-menu actions that need main-process clipboard) ---
  clipboardWriteText: (text) => ipcRenderer.invoke('chrome-clipboard-write', text),

  // --- spellcheck correction (renderer context menu "Fix" action) ---
  correctMisspelling: (word) => ipcRenderer.invoke('page-context-correct', word),

  // --- page context action (cut/copy/paste/undo/redo on the guest) ---
  pageContextAction: (action) => ipcRenderer.invoke('page-context-action', action),

  // FIX 1 belt-and-suspenders: main pushes this after maximize/unmaximize/resize so the
  // renderer immediately re-measures and re-sends the #webviews slot bounds to the active
  // guest, bypassing the rAF coalescing guard. Used only for geometry correction; the rAF
  // path remains the primary debounce for user-paced events (panel toggle, window drag).
  onTriggerSendBounds: (cb) => ipcRenderer.on('trigger-send-bounds', () => cb()),

  // --- main -> renderer events ---
  onDownloadProgress: (cb) => ipcRenderer.on('download-progress', (_e, data) => cb(data)),
  onDownloadDone: (cb) => ipcRenderer.on('download-done', (_e, data) => cb(data)),
  // DD7 (M06 F3 Leg 4): payload is now `{ url, openerPartition }` — main resolves
  // the opener's partition from tabViews at popup time; the renderer resolves it
  // into a container decision via inheritFromPartition. Forward the object as-is.
  onOpenTab: (cb) => ipcRenderer.on('open-tab', (_e, payload) => cb(payload)),
  // Sortie 01 (default browser): OS-handed http(s) URLs (cold argv / second-instance /
  // open-url), already filtered main-side. Forward only the array.
  onOpenExternalUrls: (cb) => ipcRenderer.on('open-external-urls', (_e, payload) => cb(payload && payload.urls)),
  // Mission 26 Flight 2: OS-handed local PDFs (cold argv / second-instance / open-file), already admitted
  // main-side. Forward only the array of `{ handle, displayPath, fileName }`; the chrome trades each handle for
  // a tab through `tab-create`. A main->chrome listener, not a table row.
  onOpenLocalPdfs: (cb) => ipcRenderer.on('open-local-pdfs', (_e, payload) => cb(payload && payload.files)),
  // Fired by main's before-input-event Ctrl+F capture (DD2/SC4). No payload —
  // the renderer resolves the active tab via activeTab(). Mirrors onOpenTab.
  onOpenFind: (cb) => ipcRenderer.on('open-find', () => cb()),
  // Fired by main's before-input-event Ctrl+J capture (DD2). No payload — the renderer
  // opens goldfinch://downloads via openDownloads(). Mirrors onOpenFind.
  onOpenDownloads: (cb) => ipcRenderer.on('open-downloads', () => cb()),

  // --- web tab lifecycle (Flight 3, Leg 1) ---
  tabCreate: (payload) => ipcRenderer.invoke('tab-create', payload),
  // stripIndex (M09 F4 Leg 1, optional/additive): the tab's visual position
  // at close time (from the renderer's orderedTabIds(), snapshotted BEFORE
  // DOM removal), carried so main can record it on a closed-tab-stack entry.
  // opts.skipCapture (squawk 0018, optional/additive): set when closing a
  // guest view that was never a live strip entry (the closed-before-wcId-
  // arrived race) — tells main to tear the view down WITHOUT pushing a
  // closed-tab-stack entry for it.
  tabClose: (wcId, stripIndex, opts) => ipcRenderer.send('tab-close', wcId, stripIndex, opts),
  // tabReopen (M09 F4 Leg 2, DD2 step 2): pops the closed-tab stack main-side and
  // returns the popped entry (or null on an empty stack, a silent renderer no-op) —
  // {url, title, partition?, stripIndex, navEntries, navIndex, jarFallback}.
  // `partition` is present iff the entry's original jar still exists; otherwise
  // omitted with `jarFallback: true` so the renderer knows to announce the fallback.
  tabReopen: () => ipcRenderer.invoke('tab-reopen'),
  // Tab context menu (M09 F5 Leg 1, DD3): snapshot a web tab's live navigation
  // history for Duplicate ({entries, index}, or null for internal/dead targets),
  // and read the closed-tab stack's size for the reopen-closed omission rule.
  tabHistorySnapshot: ({ webContentsId }) => ipcRenderer.invoke('tab-history-snapshot', { webContentsId }),
  // Mission 20 Flight 2 Leg 4 (DD9): the read-only certificate summary behind
  // the cert-viewer sheet card — chrome-trust, owning-window only (the
  // handler's own requireChrome + ownsTab gate).
  tabCertificateGet: ({ wcId }) => ipcRenderer.invoke('tab-certificate-get', { wcId }),
  closedTabStackSize: () => ipcRenderer.invoke('closed-tab-stack-size'),
  // DD6 push-cache (M09 F6 Leg 3): main pushes { size } on every closed-tab-stack
  // mutation; the chrome caches it so the tab-context opener is synchronous. The
  // closedTabStackSize invoke above remains as the cache's boot seed only.
  onClosedTabStackChanged: (cb) => ipcRenderer.on('closed-tab-stack-changed', (_e, d) => cb(d)),
  // Move to new window (M09 F6 Leg 4, DD5 / review H2): the invoke carries the
  // SOURCE renderer's strip snapshot — a burner's synthesized container and the
  // favicon exist only renderer-side; main shape-validates, re-parents the live
  // guest, and relays into adopt-tab (target) + tab-moved-away (source).
  tabMoveToNewWindow: (payload) => ipcRenderer.invoke('tab-move-to-new-window', payload),
  // Tear-off (M09 F8 Leg 3, DD5/DD16): the same move, requested by DRAG rather than by
  // menu, over the same payload — and NO coordinate rides it, because the renderer already
  // answered "did the pointer leave the strip?" against its own viewport. It differs from
  // tabMoveToNewWindow only in the RETURN: the menu ITEM can be omitted at build time when
  // a move is impossible, but a drag cannot be, so refusals come back DISCRIMINATED for the
  // renderer to announce instead of as the bare null the menu path ignores.
  tabTearOff: (payload) => ipcRenderer.invoke('tab-tear-off', payload),
  // Move to an EXISTING window (M09 F8 Leg 4, DD8) — the same payload as the two
  // paths above plus the destination's `windowId`. That id is a REQUEST, not a
  // claim: main re-resolves it through the registry and re-validates that the tab
  // belongs to THIS window, so the renderer cannot name a tab it does not own nor
  // a window that has since closed. Refusals come back discriminated (DD5).
  tabMoveToWindow: (payload) => ipcRenderer.invoke('tab-move-to-window', payload),
  // Cross-window drop adopt (M09 F11 Leg 3, DD1/DD2): the TARGET window's drop handler
  // invokes with the dragged identity payload. Main resolves the SOURCE from the
  // payload's wcId (the inversion of tabMoveToWindow above), gated on the source's
  // live tab-drag-started registration — refusals come back discriminated (DD5).
  tabAdoptByDrop: (payload) => ipcRenderer.invoke('tab-adopt-by-drop', payload),
  // DD2 provenance bookends: chrome-only dragstart/dragend declarations. Main verifies
  // the SENDER owns the wcId and registers it, so a guest-forged MIME payload dies at
  // the adopt gate ('not-dragging'); dragend clears on a main-side grace timer.
  tabDragStarted: (wcId) => ipcRenderer.send('tab-drag-started', wcId),
  tabDragEnded: (wcId) => ipcRenderer.send('tab-drag-ended', wcId),
  // DD8 push-cache, the closed-tab-stack mirror above: main pushes { targets } —
  // one { windowId, label } per OTHER window — whenever the window set, an active
  // tab, or an active tab's title changes. The chrome caches it so the tab-context
  // opener stays synchronous. moveTargets() is the cache's boot seed only.
  moveTargets: () => ipcRenderer.invoke('move-targets'),
  onMoveTargetsChanged: (cb) => ipcRenderer.on('move-targets-changed', (_e, d) => cb(d)),
  // adopt-tab (main → target chrome, queued behind the window-boot-config
  // barrier): strip insertion WITHOUT createTab — the webContents already lives.
  onAdoptTab: (cb) => ipcRenderer.on('adopt-tab', (_e, d) => cb(d)),
  // tab-moved-away (main → source chrome): strip removal WITHOUT destroy — the
  // closeTab mirror minus stack capture and the tabClose IPC.
  onTabMovedAway: (cb) => ipcRenderer.on('tab-moved-away', (_e, d) => cb(d)),
  tabHide: (wcId) => ipcRenderer.send('tab-hide', wcId),
  tabNavigate: (payload) => ipcRenderer.send('tab-navigate', payload),
  // F6 focus-entry gesture (M17 F1 L1, DD2/DD4): no wcId argument — main
  // resolves the sender window's OWN active tab (tab-focus-guest, register-
  // tab-ipc.js). Resolves true/false so the caller knows whether OS focus
  // actually moved (there was an active tab to grant it to).
  focusActiveGuest: (edge) => ipcRenderer.invoke('tab-focus-guest', edge),
  tabSetActive: (wcId, bounds) => ipcRenderer.send('tab-set-active', { wcId, bounds }),
  tabSetBounds: (wcId, bounds) => ipcRenderer.send('tab-set-bounds', { wcId, bounds }),
  tabFind: (payload) => ipcRenderer.send('tab-find', payload),
  rescanMedia: (payload) => ipcRenderer.send('rescan-media', payload),

  // --- tear-off pill overlay (M09 F10 Leg L4-rebuild) ---
  // The "Release to open in a new window" pill is a main-owned overlay WebContentsView
  // floating over the guest (not chrome DOM — the DOM ghost was occluded once the drag
  // left the strip band). Fire-and-forget: show on arm, move on each pointermove (the
  // renderer rAF-coalesces), hide on leave/drop/cancel.
  tearoffOverlayShow: (pos) => ipcRenderer.send('tearoff-overlay:show', pos),
  tearoffOverlayMove: (pos) => ipcRenderer.send('tearoff-overlay:move', pos),
  tearoffOverlayHide: () => ipcRenderer.send('tearoff-overlay:hide'),

  // --- menu-overlay sheet (M05 Flight 8, DD4) ---
  // The chrome owns menu state/model-building/actions; the sheet is presentation-only.
  // Channel 1: open (or model-replace) a menu — {menuType, model, anchor, startIndex, token}.
  menuOverlayOpen: (payload) => ipcRenderer.send('menu-overlay:open', payload),
  // Channel 2: programmatic close — reason allowlisted main-side to 'toggle' (trigger
  // re-click close, no focus move) | 'superseded' (default) | 'escape' | 'blur' |
  // 'navigation' | 'input-empty' | 'activated' (`input-empty` restores chrome
  // WebContents focus when a focused sheet auto-closes).
  menuOverlayClose: (
    /** @type {{ reason?: 'toggle' | 'superseded' | 'escape' | 'blur' | 'navigation' | 'input-empty' | 'activated' }} */ payload = {}
  ) => ipcRenderer.send('menu-overlay:close', { reason: payload.reason }),
  // Channel 6: an item was activated on the sheet — {menuType, id}; chrome executes the action.
  onMenuOverlayActivated: (cb) => ipcRenderer.on('menu-overlay-activated', (_e, d) => cb(d)),
  // Channel 7: the menu closed for ANY reason — {menuType, reason, token}; chrome drops
  // stale tokens, resets aria-expanded, records blur-suppress, refocuses per reason.
  onMenuOverlayClosed: (cb) => ipcRenderer.on('menu-overlay-closed', (_e, d) => cb(d)),
  // DD13: chrome-class accelerators forwarded from the sheet's before-input-event —
  // {action}; handled by the extracted dispatchChromeAction (same bodies as keydown).
  onChromeShortcutAction: (cb) => ipcRenderer.on('chrome-shortcut-action', (_e, d) => cb(d)),
  // Guest tab-boundary signal (M17 F1 L1, DD2/DD4) — {direction: 'forward' | 'backward'};
  // forwarded from register-browser-ipc.js's guest-tab-boundary handler. The
  // chrome subscriber (shortcut-controller.js) focuses #address (forward) or
  // its own last visible tabbable (backward). The onXxx bridge pattern, cloned
  // from onChromeShortcutAction above.
  onTabBoundary: (cb) => ipcRenderer.on('tab-boundary', (_e, d) => cb(d)),

  // --- find overlay (M05 Flight 7) ---
  // The find bar is a main-owned chrome-class WebContentsView floating over the
  // guest (not chrome DOM). The chrome drives open (openFind / per-tab restore)
  // and close (navigation-close; main resolves NO refocus for a chrome sender),
  // and subscribes to per-tab state sync: text on every overlay query (empty
  // included — deletion sync), closed ONLY on an overlay-side user Esc/✕.
  findOverlayOpen: ({ wcId, findText }) => ipcRenderer.send('find-overlay:open', { wcId, findText }),
  findOverlayClose: () => ipcRenderer.send('find-overlay:close'),
  onFindOverlayClosed: (cb) => ipcRenderer.on('find-overlay-closed', (_e, d) => cb(d)),
  onFindOverlayText: (cb) => ipcRenderer.on('find-overlay-text', (_e, d) => cb(d)),

  // Push subscriptions from main for tab events
  onTabDidNavigate: (cb) => ipcRenderer.on('tab-did-navigate', (_e, d) => cb(d)),
  onTabDidNavigateInPage: (cb) => ipcRenderer.on('tab-did-navigate-in-page', (_e, d) => cb(d)),
  onTabTitle: (cb) => ipcRenderer.on('tab-title', (_e, d) => cb(d)),
  onTabFavicon: (cb) => ipcRenderer.on('tab-favicon', (_e, d) => cb(d)),
  onTabLoading: (cb) => ipcRenderer.on('tab-loading', (_e, d) => cb(d)),
  onTabDidFinishLoad: (cb) => ipcRenderer.on('tab-did-finish-load', (_e, d) => cb(d)),
  onTabDomReady: (cb) => ipcRenderer.on('tab-dom-ready', (_e, d) => cb(d)),
  // Mission 20 Flight 1 (DD2/AC10): the owner-routed push for a failed/cleared
  // top-frame navigation — `failure: null` on the clear transition.
  onTabLoadFailure: (cb) => ipcRenderer.on('tab-load-failure', (_e, d) => cb(d)),
  // Mission 20 Flight 2 Leg 2 (DD7): the owner-routed push for the top-frame
  // committed origin's security state — its OWN channel, never riding
  // tab-did-navigate (see guest-wiring.js / register-tab-ipc.js).
  onTabSecurity: (cb) => ipcRenderer.on('tab-security', (_e, d) => cb(d)),
  // Mission 20 Flight 3 Leg 2 (DD1/DD3): the owner-routed pushes for a dead
  // (crashed) or frozen (hung) guest renderer — each its own channel, the
  // onTabLoadFailure/onTabSecurity precedent.
  onTabCrash: (cb) => ipcRenderer.on('tab-crash', (_e, d) => cb(d)),
  onTabHung: (cb) => ipcRenderer.on('tab-hung', (_e, d) => cb(d)),
  onTabMediaList: (cb) => ipcRenderer.on('tab-media-list', (_e, d) => cb(d)),
  onTabPrivacyFp: (cb) => ipcRenderer.on('tab-privacy-fp', (_e, d) => cb(d)),
  // Guest self-close request (issue #119): window.close() in a page, forwarded
  // by main as { wcId, historyLength }. The renderer applies the close gate.
  onTabSelfClose: (cb) => ipcRenderer.on('tab-self-close', (_e, d) => cb(d)),
  // Vault gesture (M12 F2 Leg 1, DD1/DD3): main forwards a TRUSTED lock-icon
  // click as { wcId } (the trusted, main-derived tab id) — carries no secret.
  // The pick-and-fill leg's consumer raises the chrome-owned unlock/pick prompt.
  onVaultGesture: (cb) => ipcRenderer.on('vault-gesture', (_e, d) => cb(d)),
  // First-run setup cross-renderer triggers (M12 F3 Leg 4 first-run-setup, DD5). Main
  // forwards the goldfinch://vault page's requestSetup / requestUnlock (via chromeForTab)
  // as BARE triggers (no secret) → the chrome opens the vault-set / vault-unlock sheet.
  // onVaultRecoveryShow carries the recovery key ONLY (admin key deferred to F4) for the
  // read-only, dismiss-disabled recovery-show sheet.
  // HTTP auth challenge presentation trigger (M14 F1 L2, flight DD2). Main's
  // pending-challenge store forwards { wcId, host, realm } — NEVER a secret —
  // when a challenge becomes eligible to present; the chrome opens the
  // auth-basic sheet through the standard menu-overlay:open path (the
  // vault-recovery-show precedent).
  onAuthChallengePresent: (cb) => ipcRenderer.on('auth-challenge-present', (_e, d) => cb(d)),
  // Client-cert challenge presentation trigger (M14 F1 L3, flight DD4). Main's
  // store forwards { wcId, host, certs: [{subject, issuer}] } — DISPLAY STRINGS
  // only, never certificate objects (those stay main-side; the selection rides
  // channel-4 as an index) — when a client-cert challenge becomes eligible; the
  // chrome opens the cert-picker sheet through the same standard open path.
  onCertChallengePresent: (cb) => ipcRenderer.on('cert-challenge-present', (_e, d) => cb(d)),
  onVaultRequestSetup: (cb) => ipcRenderer.on('vault-request-setup', () => cb()),
  onVaultRequestUnlock: (cb) => ipcRenderer.on('vault-request-unlock', () => cb()),
  onVaultRecoveryShow: (cb) => ipcRenderer.on('vault-recovery-show', (_e, d) => cb(d)),
  // Access-key mint cross-renderer triggers (M12 F3 Leg 5, DD5). onVaultRequestMint carries
  // the NON-SECRET { target } vault id (the vault page's Mint CTA, via chromeForTab) → the
  // chrome opens the vault-stepup sheet. onVaultAccessKeyShow carries the minted { secret,
  // keyId } (main → chrome → sheet) for the read-only, dismiss-disabled accesskey-show sheet.
  onVaultRequestMint: (cb) => ipcRenderer.on('vault-request-mint', (_e, d) => cb(d)),
  onVaultAccessKeyShow: (cb) => ipcRenderer.on('vault-accesskey-show', (_e, d) => cb(d)),
  // Import-bundle cross-renderer trigger (M12 F4 Leg 1 export-import, DD1/DD2). Main forwards a
  // BARE trigger (no secret; the destination target + the bundle are held main-side) → the chrome
  // opens the vault-import-unlock sheet, whose secret entry rides the dedicated Buffer channel.
  onVaultRequestImport: (cb) => ipcRenderer.on('vault-request-import', () => cb()),
  // Key-rotation cross-renderer triggers (M12 F4 Leg 2 key-rotation, DD3/DD2). Main forwards BARE
  // triggers (no secret) → the chrome opens the matching sheet: rotate-recovery reuses vault-stepup
  // (master-pw step-up); change-master opens vault-change-master; recover opens vault-recover. The
  // new one-time recovery key from a rotation is shown via the EXISTING onVaultRecoveryShow (setup's
  // path, reused). Every secret + one-time display rides the chrome-owned sheet, never these triggers.
  onVaultRequestRotateRecovery: (cb) => ipcRenderer.on('vault-request-rotate-recovery', () => cb()),
  onVaultRequestChangeMaster: (cb) => ipcRenderer.on('vault-request-change-master', () => cb()),
  onVaultRequestRecover: (cb) => ipcRenderer.on('vault-request-recover', () => cb()),
  // Compromise-mode rotation trigger (M18 F2 L4). A BARE trigger (no secret) → the chrome
  // opens the vault-compromise sheet (master branch; its switch affordance reopens the
  // recovery branch). The one-time recovery key reuses onVaultRecoveryShow (post-commit).
  onVaultRequestCompromise: (cb) => ipcRenderer.on('vault-request-compromise', () => cb()),
  // Admin-key provision/rotate cross-renderer triggers (M12 F4 Leg 3 admin-key-provision, DD4).
  // onVaultRequestRotateAdmin is a BARE trigger (no secret) → the chrome opens the vault-stepup
  // sheet in mode 'rotate-admin'. onVaultAdminKeyShow carries the NEW { adminKey } (main →
  // chrome → sheet) for the read-only, dismiss-disabled adminkey-show sheet.
  onVaultRequestRotateAdmin: (cb) => ipcRenderer.on('vault-request-rotate-admin', () => cb()),
  // Remove admin key (Mission 25 F1 leg 2): a bare trigger → vault-stepup sheet in mode 'remove-admin'.
  onVaultRequestRemoveAdmin: (cb) => ipcRenderer.on('vault-request-remove-admin', () => cb()),
  onVaultAdminKeyShow: (cb) => ipcRenderer.on('vault-adminkey-show', (_e, d) => cb(d)),
  // Vault lock-state (M12 F2 Leg 2 chrome-unlock, DD10): the toolbar lock
  // indicator subscribes to every transition push, then fetches the initial
  // state once. Payload `{ setUp, unlocked }` — non-secret projection of the
  // vault-store's MRK-present state.
  onVaultLockState: (cb) => ipcRenderer.on('vault-lock-state', (_e, d) => cb(d)),
  getVaultLockState: () => ipcRenderer.invoke('vault-lock-state-get'),
  // Sortie 07: one non-secret boolean - some MCP session holds vault keys. Own channel (never
  // vault-lock-state, whose handler runs the unlock continuations).
  onVaultAutomationHeld: (cb) => ipcRenderer.on('vault-automation-held', (_e, d) => cb(d)),
  getVaultAutomationHeld: () => ipcRenderer.invoke('vault-automation-held-get'),
  // Explicit global LOCK (M12 F5 HAT batch 1, I8): the chrome-trust trigger for the fill-icon
  // native menu's "Lock now". Global + idempotent; carries no secret. The onLock hook already
  // broadcasts vault-lock-state, so no re-broadcast follows.
  vaultLock: () => ipcRenderer.invoke('vault-lock'),
  // Human pick-and-fill (M12 F2 Leg 3, DD5/DD6): the picker's reachable-items read
  // (metadata only — never a password) and the human fill dispatch (returns
  // { filled, reason? } — the password is resolved + sent ONLY in main). Both are
  // chrome-originated invokes; the wcId is the trusted, main-derived gesture tab id.
  // Mission 23 Flight 1 (`vault-fill-trust`): all three human-fill invokes (this pair and
  // `vaultFillGenerated`) also carry `contextId`, the per-open picker context id main minted when it
  // accepted the gesture and pushed on `vault-gesture`; main refuses without a live context for that tab
  // and id. `vaultReachableItems` takes `{ wcId, contextId }` and still resolves to a plain array.
  vaultReachableItems: (payload) => ipcRenderer.invoke('vault-reachable-items', payload),
  vaultFillHuman: (payload) => ipcRenderer.invoke('vault-fill-human', payload),
  // Generate-in-picker (Mission 21, Flight 4, Leg 3, AC12): the chosen "Generate
  // strong password" row's dispatch. Carries the (main-re-validated) field
  // constraints only — NEVER a password; returns { filled } only, no secret.
  vaultFillGenerated: (payload) => ipcRenderer.invoke('vault-fill-generated', payload),
  vaultCertificateAcknowledge: (payload) => ipcRenderer.invoke('vault-certificate-acknowledge', payload),
  // Capture-save (M12 F2 Leg 4, DD7): main forwards a save/update offer as
  // { captureId, model } (model = origin/username/mode/defaultVaultId/choices — NO
  // password). The chrome presents it in the corner save prompt (Sortie 06; it was the
  // vault-capture sheet before); the prompt's own Save rides `save-prompt:save`. On a dismiss (close WITHOUT a save) the chrome calls
  // vaultCaptureDismiss so main drops+zeroizes the held record immediately (not only on
  // the 2-min timeout). The captured password never crosses to chrome.
  onVaultCaptureOffer: (cb) => ipcRenderer.on('vault-capture-offer', (_e, d) => cb(d)),
  vaultCaptureDismiss: (captureId) => ipcRenderer.invoke('vault-capture-dismiss', captureId),
  // Unlock-to-save continuation: when the offer arrives with mode 'locked', the chrome raises
  // an unlock prompt; on a successful unlock it calls this to compute the deferred save/update
  // offer and present it in the corner prompt. Resolves { captureId, model } | { reason }.
  vaultCaptureFinalize: (captureId) => ipcRenderer.invoke('vault-capture-finalize', captureId),
  // Sortie 06 (non-blocking save prompt): the corner save prompt is its OWN per-window view.
  // chrome -> main: `savePromptOpen` (invoke -> { presented, reason? }) and `savePromptAnchor`
  // (send); main -> chrome: `save-prompt-closed { token, captureId, reason }` (the prompt's own
  // close channel - never the menu sheet's channel 7) and `vault-capture-dropped { captureId }`
  // (main dropped a held offer the chrome did not initiate; owner-routed, offered records only).
  // The model that crosses `savePromptOpen` is METADATA ONLY.
  savePromptOpen: (payload) => ipcRenderer.invoke('save-prompt:open', payload),
  savePromptAnchor: (payload) => ipcRenderer.send('save-prompt:anchor', payload),
  onSavePromptClosed: (cb) => ipcRenderer.on('save-prompt-closed', (_e, d) => cb(d)),
  onVaultCaptureDropped: (cb) => ipcRenderer.on('vault-capture-dropped', (_e, d) => cb(d)),
  onTabNavState: (cb) => ipcRenderer.on('tab-nav-state', (_e, d) => cb(d)),

  // The internal partition string (single source of truth, src/shared/internal-page.js),
  // set as the trusted webview's `partition` attribute so it matches the main-process
  // internal session byte-for-byte.
  internalPartition: INTERNAL_PARTITION,

  // Dev-only automation seam (DD7 — interim; folded at Flight 3). Absent in normal/release
  // runs (isMcpAutomationEnabled false when the --automation-dev marker is not injected). Chrome-
  // renderer-only: the guest webview uses webview-preload.js (no automationDevInvoke there),
  // and main.js also rejects any sender that isn't mainWindow.webContents.
  ...(isMcpAutomationEnabled(process.argv)
    ? {
        automationDevInvoke: (/** @type {string} */ op, /** @type {any[]} */ args) =>
          ipcRenderer.invoke('automation:dev-invoke', { op, args })
      }
    : {})
});
