// @ts-check
'use strict';

const { isBurnerPartition } = require('../shared/burner');
// Mission 20 Flight 3 Leg 2 (DD1): the shared guest-takeover predicate — a
// crash is now the third case (alongside a load failure) that hides a guest
// and refuses it focus.
const { guestTakenOver } = require('../shared/load-failure');
const { focusActiveGuest } = require('./focus-active-guest');
const {
  effectiveUrl,
  restoreRecordedCredentials,
  failureForEntry,
  crashForEntry,
  ownLocalPdfDocumentFor
} = require('./tab-entry-url');
const { validateTabCreate } = require('./tab-create-validate');

/**
 * Mission 20 Flight 1 (DD1/AC7), widened Flight 3 Leg 2 (DD1): the ONE
 * two-axis visibility/focus invariant for a guest view — a guest is visible
 * iff its tab is active AND its entry is not taken over (a load failure OR a
 * crash — `guestTakenOver`). TOP-LEVEL (not nested in `registerTabIpc(deps)`'s
 * closure like `queueChromeSend`; window ownership of a tab is the gate's `gate.ownsTab`): it needs no injected deps, and
 * `guest-wiring.js` — a different module — reaches it via `main.js` deps
 * threading (`createGuestWiring`'s deps object), not a direct require, so the
 * guest-wiring unit suite can inject a recording fake for the AC3 call-order
 * assertion. Every guest SHOW site in this file calls it; a guest never
 * receives OS focus while its entry is taken over (the two call sites below
 * and `tab-focus-guest` each enforce the focus half themselves).
 * @param {{ view: { webContents: any, setVisible: (v: boolean) => void }, active?: boolean, loadFailure?: any, crash?: any } | null | undefined} entry
 */
function applyGuestVisibility(entry) {
  if (!entry || !entry.view || entry.view.webContents.isDestroyed()) return;
  entry.view.setVisible(!!entry.active && !guestTakenOver(entry));
}

/**
 * Sortie 06 Leg 1 (AC13): the ONE helper every tab-lifecycle drop site uses (tab-set-active
 * switch, tab-hide, tab-close, tab-moved, HTML-fullscreen enter) instead of hand-copied
 * insertions. Closes the corner save prompt FIRST when it shows THIS tab's capture - so the
 * close reason (`tab-switch`/`tab-hide`/...) wins over the "expired" state the capture drop
 * would otherwise cause - then drops the tab's held captures. The prompt close is a NO-OP when
 * the prompt shows a different tab; the `dropCapturesForTab` still runs for the outgoing tab.
 * Must run BEFORE any `syncBounds` fan-out (squawk 0100: the removeChildView completes first).
 * @param {any} owner  the window record that owns the tab
 * @param {number} wcId  the outgoing tab
 * @param {string} reason
 * Fix 1 of leg `hat-and-alignment`: the same fan-out tells the reveal gate the tab is no longer in
 * front, so a native confirmation pending for it is cancelled (`gone`) and its window is never stranded.
 * Squawk 0193: named for what it is (the "this tab stopped being in front" fan-out) and takes its
 * collaborators as one object, so the next consumer adds a field, not a positional parameter.
 * @param {{ vaultHuman?: any, tabInactive?: ((wcId: number) => void) | null }} [deps]
 *   `vaultHuman`: the vault-human instance (or null/undefined); `tabInactive`: the reveal gate's
 *   `tabInactive` (or none)
 */
function onTabLeftFront(owner, wcId, reason, { vaultHuman, tabInactive } = {}) {
  const prompt = owner && owner.savePrompt;
  if (prompt && prompt.currentWcId() === wcId) prompt.close(reason);
  vaultHuman?.dropCapturesForTab(wcId);
  try {
    tabInactive?.(wcId);
  } catch {
    // a gate that throws must not stop a tab switch
  }
}

/**
 * Mission 20 Flight 3 Leg 3 (DD5): the ONE boot-gate decision for a
 * main→chrome send tied to a specific window record. Booted → send at once
 * via the record's own chromeView; unbooted → push the thunk onto
 * `pendingChromeSends` (an append FIFO flushed by `window-boot-config`).
 * TOP-LEVEL (like `applyGuestVisibility`) so `sendOrQueue` below and
 * `guest-wiring.js` — a different module, reached via `main.js` deps
 * threading — share this ONE implementation rather than a closure-local copy.
 * Acceptance-run fix pass F1: a `chromeRecoveryPaused` record is dead for the
 * rest of its life (chrome-recovery.js's pause branch never reloads it again,
 * so nothing will ever flush `pendingChromeSends`) — queueing here would only
 * leak thunks forever. Checked FIRST, ahead of the boot check, so a paused
 * record's unbooted state (see chrome-recovery.js's pause branch) drops
 * rather than queues.
 * @param {any} record
 * @param {() => [string, any]} buildMessage
 */
function queueChromeSend(record, buildMessage) {
  if (record.chromeRecoveryPaused) return;
  if (record.bootConfigServed) {
    const chrome = record.chromeView.webContents;
    if (chrome && !chrome.isDestroyed()) {
      const [channel, payload] = buildMessage();
      chrome.send(channel, payload);
    }
  } else {
    record.pendingChromeSends.push(buildMessage);
  }
}

/**
 * Mission 20 Flight 3 Leg 3 (DD5): a per-tab push whose owning record is
 * resolved by wcId at CALL time (event-time routing class 3 — a moved tab's
 * pushes automatically rebind). Constructed once in `main.js` BEFORE both
 * `createGuestWiring` and `registerTabIpc` receive it, so `guest-wiring.js`'s
 * `sendToChrome` and every push in this file route through the same boot
 * gate as the move/adopt block always has.
 * @param {any} registry
 * @returns {(wcId: number, channel: string, payload: any) => void}
 */
function createSendOrQueue(registry) {
  return function sendOrQueue(wcId, channel, payload) {
    const record = registry.getWindowForGuest(wcId);
    if (record) queueChromeSend(record, () => [channel, payload]);
  };
}

/**
 * Mission 20 Flight 3 Leg 3 (DD5): the ONE definition of the per-tab
 * re-push set — load-failure (if set), security (if set), crash (if set),
 * hung (if set), then devtools-state (always; the actual open boolean, squawk
 * 0211), then nav-state (always, unconditional). Shared by the
 * move/adopt block below (queued thunks via `queueChromeSend`, values read
 * at DELIVERY time) and by `chrome-recovery.js`'s `buildRecoveryAdopts`
 * (direct array push). `send(channel, build)` abstracts the two delivery
 * shapes — `target` is accepted for call-site symmetry with the move/adopt
 * block's own `queueChromeSend(target, …)` callers, not read here.
 * @param {any} target
 * @param {number} wcId
 * @param {any} entry
 * @param {any} wc
 * @param {(channel: string, build: () => any) => void} send
 */
function pushTabStateFor(target, wcId, entry, wc, send) {
  if (entry.loadFailure) {
    send('tab-load-failure', () => ({ wcId, failure: failureForEntry(entry, entry.loadFailure) }));
  }
  if (entry.security) {
    send('tab-security', () => ({ wcId, security: entry.security }));
  }
  if (entry.crash) {
    send('tab-crash', () => ({ wcId, crash: crashForEntry(entry, entry.crash) }));
  }
  if (entry.hung) {
    send('tab-hung', () => ({ wcId, hung: true }));
  }
  send('devtools-state-changed', () => ({ wcId, open: !wc.isDestroyed() && wc.isDevToolsOpened() }));
  send('tab-nav-state', () => ({
    wcId,
    canGoBack: !wc.isDestroyed() && wc.navigationHistory.canGoBack(),
    canGoForward: !wc.isDestroyed() && wc.navigationHistory.canGoForward()
  }));
}

// Squawk 0178: how long a close's page-focus carry stays valid for the tab-set-active it produces.
const PAGE_FOCUS_CARRY_MS = 500;

/**
 * Register the complete tab lifecycle and cross-window move surface.
 * Electron constructors and every ownership authority are injected.
 * @param {any} deps
 */
function registerTabIpc(deps) {
  const {
    gate,
    WebContentsView,
    internalPreloadPath,
    webPreloadPath,
    INTERNAL_PARTITION,
    registry,
    htmlFullscreen,
    authChallenges,
    wireGuestContents,
    wireTabViewEvents,
    captureClosedTabEntry,
    jars,
    APPEND_SENTINEL,
    closedTabStack,
    broadcastClosedTabStackChanged,
    getHistoryRecorder,
    faviconFetcher,
    isSafeTabUrl,
    isInternalPageUrl,
    reopenStripIndex,
    webContents,
    isInternalContents,
    buildMoveTargets,
    createWindow,
    validateMoveTabPayload,
    buildAdoptPayload,
    broadcastMoveTargetsChanged,
    getTabContents,
    popupRegistry,
    // Leg `downloads`: records which partition a session belongs to (a burner session has no storage
    // path to derive it from); optional-chained so an offline harness that omits it is unaffected.
    noteSessionPartition,
    // Mission 26 Flight 1 (DD14, DD16): the download policy's marker store (`download-markers.js`). Here it
    // supplies the page-open stamp for a script-opened tab and takes the operator-navigation mark from the
    // `tab-navigate` verbs. Optional: absent -> no stamp, no mark.
    downloadMarkers,
    // Mission 26 Flight 2 (leg `local-pdf-open`): the handle/token store, and the factory that builds the
    // `goldfinch-file` handler for one partition. Both optional: absent -> a local-PDF create is refused.
    localPdfStore,
    makeLocalPdfHandler,
    schedule: setTimeout,
    cancelScheduled: clearTimeout,
    // Leg 1 (capture-hold-safety): a GETTER CLOSURE (`() => _vaultHuman` in
    // main.js), never a value — registerTabIpc is called once at boot with a
    // deps object literal while vault-human is lazily memoized and still null
    // at that moment, so a value-style dep would snapshot null permanently.
    // Optional-chained to match this module's existing defensive style for
    // injected deps (`authChallenges?.cancelForTab`); both current call sites
    // supply full deps.
    vaultHuman,
    // Fix 1 of leg `hat-and-alignment`: the reveal gate's `tabInactive(wcId)`, handed to every
    // `onTabLeftFront` site (a native confirmation never outlives its tab being in front).
    revealTabInactive,
    // Squawk 0073: arms the continuous session-snapshot debounce (built + owned in
    // main.js) — called from every site below that changes tab topology or the
    // active-tab flag, so the on-disk snapshot tracks live browsing instead of only
    // the last graceful quit. Fire-and-forget by design (the scheduler itself owns
    // the gate/dedupe/error handling); optional-chained so an offline harness that
    // omits it stays unaffected.
    scheduleSnapshot,
    logger
  } = deps;

  // Mission 23 Flight 1 (`ipc-gate-complete`): every channel below registers through the gate
  // (`gate.chrome` / `gate.owningChrome` / `gate.tabGuest`), which states WHO may call it and
  // refuses everyone else before the handler runs. A handler that needs the window record calls
  // the gate's own `gate.requireChrome(event)` / `gate.ownsTab(event, wcId)` — the single source
  // of the comparison; there is no closure-local copy of either.
  /** The tab id a payload object names (defensive: any payload shape; `undefined` = none named). */
  const wcIdOfPayload = (/** @type {any} */ payload) =>
    payload && typeof payload === 'object' ? payload.wcId : undefined;
  const webContentsIdOfPayload = (/** @type {any} */ payload) =>
    payload && typeof payload === 'object' ? payload.webContentsId : undefined;

  // ---------------------------------------------------------------------------
  // Tab view IPC handlers (Flight 3, Leg 1 — web tab lifecycle via WebContentsView)
  // ---------------------------------------------------------------------------

  /**
   * Mission 26 Flight 2 (leg `local-pdf-open`): is any live tab or popup, in any window, already running in
   * this session partition?
   * @param {string | undefined} partition
   * @returns {boolean}
   */
  function isPartitionInUse(partition) {
    for (const record of registry.records()) {
      for (const entry of record.tabViews.values()) {
        if (entry.partition === partition) return true;
      }
      const popups = popupRegistry?.listForRecord?.(record) || [];
      for (const popup of popups) {
        if (popup.partition === partition) return true;
      }
    }
    return false;
  }

  gate.chrome.handle(
    'tab-create',
    (event, payload) => {
      // Mission 23 Flight 1 (`ipc-gate-complete`, 22c): validate the arguments BEFORE any
      // `webPreferences` are chosen. A refused create returns `null` (the no-window result the
      // renderer already handles) and constructs no view.
      // The handle peek is built PER CALL: the validator runs before `requireChrome` below, so the peek
      // resolves the sender's window itself and answers false (never throws) when there is none.
      const validated = validateTabCreate(payload, {
        isSafeTabUrl,
        isInternalPageUrl,
        jarsList: jars.list(),
        peekLocalPdfHandle: (handle) => {
          const sender = gate.requireChrome(event);
          return !!sender && !!localPdfStore && localPdfStore.peekHandle(handle, sender.win.id) === true;
        }
      });
      if (!validated) return null;
      const { url, partition, trusted, restoreHistory, scriptOpened, localPdf } = validated;
      // -----------------------------------------------------------------------
      // Pick webPreferences by trust level (Leg 3).
      //
      // INTERNAL (trusted=true): byte-exact webPreferences set at construction time on the
      // trusted `tab-create` path. The partition MUST come from the INTERNAL_PARTITION constant —
      // any literal drift silently resolves a different session → marker absent → gates,
      // protocol.handle, bridge, and automation exclusion all fail open. (DD0 / security)
      //
      // WEB (trusted=false): web prefs — contextIsolation:false so the farbling preload runs
      // in the page main world (required). NO spellcheck key — the session-layer applier
      // (applySpellcheck) owns the live web toggle; a constructed view's spellcheck pref is
      // immutable after attach, so inheriting the session default is correct. (DD3)
      // -----------------------------------------------------------------------
      let preloadPath;
      let webPreferencesObj;
      if (trusted) {
        preloadPath = internalPreloadPath;
        webPreferencesObj = {
          preload: preloadPath,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          partition: INTERNAL_PARTITION,
          spellcheck: false
        };
      } else {
        preloadPath = webPreloadPath;
        webPreferencesObj = {
          preload: preloadPath,
          contextIsolation: false,
          sandbox: true,
          nodeIntegration: false,
          partition: partition,
          // M14 F1 L4 (DD5): enable the plugin process so Chromium's built-in PDF
          // viewer renders PDFs inline. WEB branch only — the internal branch above
          // deliberately has no plugins key. `sandbox: true` is retained: the PDF
          // viewer runs sandboxed in stock Chrome, so this preserves the mission-13
          // posture. The viewer's chrome-extension: subframe is admitted by the
          // frame-scoped, id-pinned carve-out in guest-wiring.js (guardFrameNav).
          plugins: true,
          // Squawk 0118 / #168: Chrome-desktop parity. An AudioContext created
          // before document user activation starts `suspended`. Must be
          // `document-user-activation-required`: Blink applies
          // `user-gesture-required` to Web Audio only in cross-origin iframes.
          autoplayPolicy: 'document-user-activation-required'
          // NO spellcheck key — the session-layer applier (applySpellcheck) owns the web toggle
        };
      }
      // Class 1 (F6 DD2): the tab is created in the SENDER's window. The former
      // unguarded mainWindow deref is now a guarded early return (a tab-create racing
      // window teardown returns null instead of crashing main).
      const rec = gate.requireChrome(event);
      if (!rec) return null;
      // Mission 26 Flight 2 (leg `local-pdf-open`, DD2): a local PDF needs a burner nobody else is using, so
      // its token's handler is the only thing on that session. The chrome mints a fresh burner for it; main
      // refuses one any live tab or popup already runs in (this needs the registry, so it is here and not in
      // the pure validator). The handle is taken with the SAME window id the peek used.
      let localPdfFile = null;
      if (localPdf) {
        if (!localPdfStore || typeof makeLocalPdfHandler !== 'function') return null;
        if (isPartitionInUse(partition)) return null;
        localPdfFile = localPdfStore.takeHandle(localPdf.handle, rec.win.id);
        if (!localPdfFile) return null;
      }
      const view = new WebContentsView({ webPreferences: webPreferencesObj });
      // Squawk 0036 (#104 carve-out, burner-hardening invariant): a burner tab's
      // WHOLE POINT is leaving no trace, so its guest MUST NOT let a page discover
      // the machine's LAN/public IPs via WebRTC ICE candidate gathering (and the
      // default policy's UDP binds trigger a Windows Firewall prompt on a tab that
      // is supposed to be invisible). Web branch only, gated on the pinned
      // `burner:<n>` partition shape — normal jars keep Chromium's default policy
      // (out of scope; belongs to the #147 fingerprinting mission). No user toggle.
      if (!trusted && isBurnerPartition(partition)) {
        view.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
      }
      if (!trusted) noteSessionPartition?.(view.webContents.session, partition);
      // Mission 26 Flight 2 (leg `local-pdf-open`, DD1): mint the token, bind it to THIS contents and its
      // partition, and install the `goldfinch-file` handler on THIS session only - before the view is
      // attached or loads anything. A second `handle` of one scheme on a session throws, so the install
      // checks first and is wrapped; ANY failure refuses the create and destroys the view (no half-built tab).
      let localPdfEntry = null;
      if (localPdfFile) {
        const token = localPdfStore.mintToken(localPdfFile.path, localPdfFile.fileName);
        try {
          if (!token || !localPdfStore.bind(token, view.webContents.id, partition)) throw new Error('bind');
          const session = view.webContents.session;
          if (session.protocol.isProtocolHandled('goldfinch-file')) throw new Error('already handled');
          session.protocol.handle('goldfinch-file', makeLocalPdfHandler(partition));
        } catch (err) {
          logger.warn('[tab-create] local PDF handler refused:', err && (err.message || err));
          if (token) localPdfStore.revoke(token);
          if (!view.webContents.isDestroyed()) view.webContents.destroy();
          return null;
        }
        localPdfEntry = {
          displayPath: localPdfFile.displayPath,
          fileName: localPdfFile.fileName,
          token,
          address: `goldfinch-file://${token}/${encodeURIComponent(localPdfFile.fileName)}`
        };
      }
      rec.win.contentView.addChildView(view);
      // Sortie 06 Leg 1 (AC13): the new guest's attach is a guest add - re-raise a visible save
      // prompt above it, strictly after.
      rec.savePrompt?.show();

      // Seed initial bounds
      {
        const { width, height } = rec.win.getContentBounds();
        view.setBounds({ x: 0, y: 0, width, height });
      }
      view.setVisible(false);

      const wcId = view.webContents.id;
      // Mission 20 Flight 1 (DD2/AC2): `loadFailure` starts unset; `lastRequestedUrl`
      // seeds from whichever request is about to fire below — the restored entry's
      // own URL at its active index on the restore branch (`navigationHistory.restore()`
      // may not raise `did-start-navigation` the same way a fresh load does), else the
      // `loadURL` argument itself.
      const initialLastRequestedUrl =
        restoreHistory && Array.isArray(restoreHistory.entries)
          ? (restoreHistory.entries[restoreHistory.index]?.url ?? null)
          : localPdfEntry
            ? localPdfEntry.address
            : (url ?? null);
      // Mission 26 Flight 1 (DD14): a tab the chrome opened for a page (`scriptOpened`) carries the stamp the
      // download policy reads while the tab has no committed address: one FIFO entry per create, an empty
      // queue reading UNCLICKED (fail closed). A create without the flag (operator, bookmark, OS link,
      // automation `openTab`) is not stamped.
      const pageOpened =
        scriptOpened === true && !trusted && downloadMarkers ? downloadMarkers.shiftPageOpen(url) : undefined;
      rec.tabViews.set(wcId, {
        view,
        partition: trusted ? INTERNAL_PARTITION : partition,
        trusted,
        active: false,
        loadFailure: null,
        lastRequestedUrl: initialLastRequestedUrl,
        // Mission 20 Flight 2 Leg 1 (#216, DD12): armed at tab-navigate's loadURL
        // branch when the sender chrome held focus, disarmed at did-navigate /
        // did-fail-load (guest-wiring.js) — see the tab-navigate handler below.
        chromeNavPending: false,
        // Mission 20 Flight 2 Leg 2 (DD1/DD2/DD6/DD7): certificate-trust and
        // security-state fields, all seeded unset. `certFailure`/`certOverride`
        // are transient decision stamps (cert-trust.js, cleared at the next
        // non-error main-frame did-start-navigation); `certificate`/`security`
        // are the durable per-tab copies (guest-wiring.js's did-navigate).
        certFailure: null,
        certOverride: null,
        certificate: null,
        security: null,
        // Mission 20 Flight 3 Leg 2 (DD1/DD3): crash/hang fields, all seeded
        // unset. `killRequested` is the kill-and-reload sequencing flag — set
        // immediately before `forcefullyCrashRenderer()`, consumed by the
        // following `render-process-gone` regardless of its reported reason
        // (flight-log Decision: gate on this flag alone, never on `reason`).
        crash: null,
        hung: false,
        killRequested: false,
        // Mission 26 Flight 1 (DD14): the download policy's page-open stamp (absent unless a page opened this tab).
        ...(pageOpened ? { pageOpened } : {}),
        // Mission 26 Flight 2 (leg `local-pdf-open`): present only on a local-PDF tab. The path is what the
        // chrome is shown (`chromeAddressFor`); the token and address never leave main.
        ...(localPdfEntry
          ? { localPdf: localPdfEntry, localPdfSeen: new Map([[localPdfEntry.token, localPdfEntry.displayPath]]) }
          : {})
      });
      // Squawk 0073: a new tab is new topology — debounced snapshot re-arm.
      scheduleSnapshot?.();

      // Explicit construction-time wiring: web-contents-created fires synchronously
      // during new WebContentsView(), so the global handler cannot identify the view yet.
      // Wire explicitly here so all guest event listeners are installed before loadURL.
      wireGuestContents(view.webContents);

      // Tab-strip event forwarding
      wireTabViewEvents(view, wcId, trusted ? INTERNAL_PARTITION : partition);

      // M09 F4 Leg 2 (DD2 step 4) — reopen-chain restore branch (design-review race
      // fix). When the payload carries `restoreHistory`, SKIP `loadURL(url)`
      // entirely and call `navigationHistory.restore()` instead — `restore()`
      // triggers its own navigation, so calling `loadURL` too would race two
      // competing navigations against the same fresh WebContentsView. `index` is
      // passed EXPLICITLY: omitting it loads the newest entry, silently wrong for
      // a tab that had navigated back before it was closed. `restore()` already
      // attaches a noop rejection handler (Electron docs) — the `.catch` here is
      // purely diagnostic logging, mirroring the `loadURL` branch below.
      if (restoreHistory && Array.isArray(restoreHistory.entries)) {
        view.webContents.navigationHistory
          .restore({
            entries: restoreHistory.entries,
            index: restoreHistory.index
          })
          .catch((err) => {
            logger.warn('[tab-create] navigationHistory.restore rejected:', err && (err.code || err.message || err));
          });
      } else {
        // The ONE initial-load site for a tab main created; a local PDF loads its token address (DD8: this is
        // `exempt: initial load of a tab main created` in the load-site inventory).
        view.webContents.loadURL(localPdfEntry ? localPdfEntry.address : url).catch((err) => {
          logger.warn('[tab-create] loadURL rejected:', err && (err.code || err.message || err));
        });
      }
      return wcId;
    },
    { value: null }
  );

  gate.owningChrome.on(
    'tab-close',
    (wcId) => wcId,
    (event, wcId, stripIndex, opts) => {
      // Class 1 (F6 DD2): resolve the OWNING window's record (guest reverse lookup) —
      // also the guard that replaces the former unguarded mainWindow deref below.
      // Leg 2 (F3 DD2): `ownsTab` additionally requires the SENDER to BE that owning
      // chrome — a different window's chrome naming this wcId no longer reaches it.
      const owner = gate.ownsTab(event, wcId);
      const entry = owner ? owner.tabViews.get(wcId) : null;
      if (!owner || !entry) return;
      // Captured BEFORE the null-out below — one line lower and this is always false.
      const wasActive = owner.activeTabWcId === wcId;
      // Squawk 0178: a closing ACTIVE tab whose guest held OS focus, read BEFORE destroy. The
      // null-out below erases the outgoing-active signal tab-set-active's L2 (T3) re-arm reads, so
      // carry it as a one-shot timestamp on the record (`pageFocusCarryAt`, honoured only by the
      // tab-set-active the same synchronous chrome closeTab sends right after, within
      // PAGE_FOCUS_CARRY_MS). OS focus moves to the chrome view NOW, so it is never left on no
      // webContents (a viewless welcome tab sends no tab-set-active). Always (re)written here, so a
      // non-active or unfocused close also clears any stale value.
      const carryFocus = wasActive && !!getTabContents(wcId)?.isFocused();
      owner.pageFocusCarryAt = carryFocus ? Date.now() : null;
      if (carryFocus && !owner.chromeView.webContents.isDestroyed()) owner.chromeView.webContents.focus();
      // M14 F1 L2 (DD2 resolution edge): a closing tab's pending auth challenges
      // are cancelled (exactly-once ledger) BEFORE any teardown — the later sheet
      // close below re-resolves idempotently.
      authChallenges?.cancelForTab(wcId, 'tab-close');
      // Leg 1 (capture-hold-safety): a held vault capture must not outlive its tab.
      // Lazily resolved via the getter closure AT CALL TIME (see the deps comment
      // above) — a capture held in a tab closed later in the session is still
      // dropped, never missed by a boot-time snapshot of a still-null memo.
      // Sortie 06 Leg 1 (AC13): the corner save prompt closes `tab-close` FIRST when it shows this
      // tab (its reason wins over "expired"), then the held captures drop.
      onTabLeftFront(owner, wcId, 'tab-close', { vaultHuman: vaultHuman?.(), tabInactive: revealTabInactive });
      // M09 F4 Leg 1 (DD2) — closed-tab-stack capture. Sits strictly BEFORE destroy()/
      // tabViews.delete below (the webContents and its navigationHistory must still be
      // alive to read). The allowlist/exclusion body lives in captureClosedTabEntry
      // (F6 leg 3 — shared with the whole-window `close` capture site): positive
      // persist-jar allowlist, burner/internal structurally excluded, `!trusted`
      // belt-and-suspenders. The entry is tagged with the OWNING window's id (DD4 —
      // `owner` is the guest's reverse-resolved record above), which the pop rule
      // compares against the reopen invoker. Whole block try/catch — capture must
      // never break close.
      //
      // opts.skipCapture (squawk 0018 / issue #134 item 3): the renderer sends this
      // when closing a guest view that was never a live strip entry (the tab was
      // closed while tab-create was still in flight) — there is no real "reopen
      // this tab" case for a view the user never saw, so capture is skipped
      // entirely rather than pushing a phantom entry onto the stack.
      if (!(opts && opts.skipCapture)) {
        try {
          const captured = captureClosedTabEntry({
            tabEntry: entry,
            jarsList: jars.list(),
            stripIndex: Number.isInteger(stripIndex) ? stripIndex : APPEND_SENTINEL,
            windowId: owner.win.id
          });
          if (captured) {
            closedTabStack.push(captured);
            broadcastClosedTabStackChanged();
          }
        } catch (err) {
          logger.error('[closed-tab-stack] capture failed:', err);
        }
      }
      if (!owner.win.isDestroyed()) {
        owner.win.contentView.removeChildView(entry.view);
      }
      if (!entry.view.webContents.isDestroyed()) {
        entry.view.webContents.destroy();
      }
      owner.tabViews.delete(wcId);
      // Squawk 0073: a closed tab is new topology — debounced snapshot re-arm.
      scheduleSnapshot?.();
      getHistoryRecorder()?.forgetTab(wcId);
      // Mission 13 Flight 1 / Leg 1: drop this tab's favicon-fetch sequence entry
      // beside the history recorder's forgetTab — same teardown site, same reason
      // (prevents unbounded per-tab map growth over the process lifetime).
      faviconFetcher?.forget(wcId);
      if (owner.activeTabWcId === wcId) owner.activeTabWcId = null;
      // Find-overlay session teardown (AC6d): the session target is being destroyed —
      // close the session with NO refocus (nothing sensible to focus; the stopFind inside
      // close tolerates the mid-destruction guest via getTabContents' guards, and the
      // entry is already deleted above so it resolves null). Placed with the Leg-1
      // overlay lines, AFTER tabViews.delete.
      if (owner.findOverlay?.isSessionActive(wcId)) owner.findOverlay.closeSession({ refocusGuest: false });
      // Belt-and-suspenders (DD1, Leg 1): closing the active tab, or the last web tab
      // (all-internal remaining), removes the overlay from the stack even sessionless.
      // Menu-overlay close family (F8 DD4): closing the ACTIVE tab while a menu is open
      // closes the menu ('tab-close' — restore explicitly skipped in the DD5 hook, not
      // left to the activeTabWcId null-out accident). Deliberately NO "no web tabs left"
      // mirror — the sheet serves internal tabs as well (DD7); active-tab lifecycle
      // covers it.
      // F7 DD5: THIS owner window's OWN overlays — closing a tab in window B is
      // structurally unable to reach window A's find bar or menu, so the pre-F7
      // attachment conditioning is deleted (both calls are idempotent when inactive).
      if (wasActive) {
        owner.findOverlay?.hide();
        owner.sheet?.closeMenuOverlay('tab-close');
      }
      // M14 F1 L1 (DD1 exit edge — explicit idempotent cleanup): the fullscreen
      // mode must NEVER survive its tab. The entry is already deleted and the
      // contents destroyed above, so forceExit skips all view work and reduces to
      // record cleanup (an armed gate keyed to a dead wcId would leave the
      // window's bounds pipeline believing main is still the bounds writer).
      if (owner.htmlFullscreen?.wcId === wcId) htmlFullscreen.forceExit(owner);
      const anyWebTabLeft = [...owner.tabViews.values()].some((e) => e.trusted === false);
      if (!anyWebTabLeft) owner.findOverlay?.hide();
    }
  );

  // M09 F4 Leg 2 (DD2 step 2) — reopen-chain invoke #1. Pops the closed-tab stack
  // and returns the entry the renderer needs to reconstruct the tab (renderer-
  // orchestrated: this handler never constructs a view itself — see DD2's
  // design-review correction). Returns `null` on an empty stack (renderer no-ops
  // silently, no error surface).
  // Chrome class (Mission 23 Flight 1): refuses a non-chrome sender BEFORE the pop, so a page
  // cannot drain the closed-tab stack.
  gate.chrome.handle(
    'tab-reopen',
    (event) => {
      const entry = closedTabStack.pop();
      if (!entry) return null;
      // DD6: the pop is a stack MUTATION — the size push fires even when the safety
      // re-check below drops the entry (the stack shrank either way).
      broadcastClosedTabStackChanged();
      // Defense-in-depth re-validation (two-point-boundary parity — DD2 ruling): the
      // URL was already safety-checked at capture-adjacent points, but main re-checks
      // before handing it back to the renderer, same discipline as internal-open-tab-
      // in-jar above. A failed re-check silently drops the reopen (never surfaces a
      // now-unsafe URL) rather than erroring — parity with the empty-stack no-op.
      if (!isSafeTabUrl(entry.url)) return null;
      // Resolve the entry's original jar by id (NOT by partition — the entry stores
      // jarId, resolved at capture time against the SAME jars.list() this re-resolves
      // against). Absent => the jar was deleted between close and reopen: omit
      // `partition` and flag `jarFallback` so the renderer's existing fallback chain
      // (inheritFromPartition -> resolveNewTabContainer -> makeBurner) picks the
      // resolved default, and announces the fallback explicitly.
      const jar = jars.list().find((j) => j.id === entry.jarId);
      // DD4 pop rule (F6 leg 3): the entry's stripIndex is honored only when it was
      // captured in the INVOKING window (sender-resolved) — a reopen invoked from any
      // other window appends instead of landing at a position that belonged to a
      // different strip. Whole-window entries always append by construction (their
      // origin window is gone, so the ids can never match).
      const invoker = registry.getWindowForChrome(event.sender);
      return {
        url: entry.url,
        title: entry.title,
        ...(jar ? { partition: jar.partition } : {}),
        stripIndex: reopenStripIndex(entry, invoker ? invoker.win.id : null),
        navEntries: entry.navEntries,
        navIndex: entry.navIndex,
        jarFallback: !jar
      };
    },
    'throw'
  );

  // M09 F5 Leg 1 (DD3) — two tiny chrome-trust-domain invokes for the tab context
  // menu's duplicate + reopen-closed items. Chrome trust domain (as tab-reopen/get-zoom above) — no new privileged surface, both return data the
  // chrome already receives through other flows.

  // Snapshot a live web tab's navigation history for Duplicate (DD1's resolved open
  // question: address + jar + nav history). Acts on the PASSED webContentsId (TOCTOU
  // guard, same discipline as toggle-devtools/page-context-correct) — never
  // activeTab(). Web tabs only: a dead/missing/internal target returns null (the
  // renderer's duplicate dispatch then no-ops rather than duplicating nothing).
  gate.owningChrome.handle(
    'tab-history-snapshot',
    webContentsIdOfPayload,
    (event, payload) => {
      const webContentsId = webContentsIdOfPayload(payload);
      // Mission 23 Flight 1 (`ipc-gate-complete`, NF7): owning-chrome — the id this reads must be
      // a tab of the SENDER's window (a tab of another window, or a non-tab webContents, is
      // refused with `null`). The existing internal-exclusion target guard below stays as-is.
      const wc = typeof webContentsId === 'number' ? webContents.fromId(webContentsId) : null;
      if (!wc || wc.isDestroyed()) return null;
      if (isInternalContents(wc)) return null;
      // Mission 26 Flight 2 (leg `local-pdf-open`, DD3): a local-PDF tab is never duplicated or reopened - its
      // history holds the token address, which is useless to a new tab and must not travel. Main-side so it
      // survives a lost chrome flag (the chrome also hides the menu item).
      if (registry.getWindowForGuest(webContentsId)?.tabViews?.get(webContentsId)?.localPdf) return null;
      return {
        entries: wc.navigationHistory.getAllEntries(),
        index: wc.navigationHistory.getActiveIndex()
      };
    },
    { value: null }
  );

  // Mission 20 Flight 2 Leg 4 (DD9): the read-only certificate summary behind
  // the cert-viewer sheet card. Owning-chrome — the SAME shape tab-navigate and
  // tab-history-snapshot use: it acts on the sender's OWN tab, named by wcId.
  //
  // HAT F5 (post-ship fix): `entry.certificate` is NOT the source for an
  // overridden tab, and never falls back to being one. `entry.certificate`
  // is the session verify-proc OBSERVER's wrapper, keyed by HOSTNAME ONLY
  // (Electron's verify-proc `Request` has no port) — a prior trusted visit
  // to a DIFFERENT port on the same host can leave a stale, wrong-certificate
  // entry there. An overridden tab's viewer source is instead
  // `entry.certOverride.summary`, stamped by cert-trust.js for THIS load's
  // own certificate; if it is absent (a pre-fix stamp, or a defensive gap)
  // this returns `null` rather than resurrect the hostname collision by
  // reading `entry.certificate` instead. Only once `entry.security` is NOT
  // `'overridden'` does this fall through to the cert-blocked-interstitial
  // fold (already stamped `status: 'untrusted'` by cert-trust.js's
  // summarizeCertificate call) and then the plain observer-backed trusted
  // path — `entry.certificate`'s wrapper `{ verificationResult, errorCode,
  // isIssuedByKnownRoot, summary }` (cert-observer.js), NEVER the summary
  // itself; a wrapper with a null summary counts as absent. Never returns a
  // `data`/PEM field anywhere — every value here traces back to
  // certificate-summary.js's strings-only output.
  gate.owningChrome.handle(
    'tab-certificate-get',
    wcIdOfPayload,
    (event, payload) => {
      const wcId = wcIdOfPayload(payload);
      const owner = gate.ownsTab(event, wcId);
      if (!owner) return null;
      const entry = owner.tabViews.get(wcId);
      if (!entry) return null;
      if (entry.security === 'overridden') {
        const summary = entry.certOverride?.summary;
        if (!summary) return null;
        return { ...summary, status: 'overridden', error: entry.certOverride.error ?? summary.error };
      }
      // A cert-blocked interstitial's own folded failure.
      if (entry.loadFailure?.cert?.summary) return entry.loadFailure.cert.summary;
      const summary = entry.certificate?.summary;
      if (!summary) return null;
      return { ...summary, status: 'trusted', error: undefined };
    },
    { value: null }
  );

  // Read-only closed-tab-stack size — since F6 leg 3 (DD6) this is the push-cache's
  // BOOT SEED only: the renderer invokes it once at chrome load, and every later
  // update arrives via the closed-tab-stack-changed push (which always wins the
  // seed/push race renderer-side). Trivial wrapper over the existing
  // closedTabStack.size() the tab-reopen handler already shares.
  gate.chrome.handle('closed-tab-stack-size', () => closedTabStack.size(), 'throw');

  // The move-target cache's BOOT SEED (F8 DD8) — the closed-tab-stack-size mirror.
  // A chrome that boots into an already-multi-window app sees no push until the
  // next window/title change, so without this seed its menu would offer no move
  // targets at all. Sender-resolved: the list excludes the ASKING window, and an
  // unregistered sender (a pre-registration or torn-down chrome) gets [] rather
  // than a list it has no business seeing.
  gate.chrome.handle(
    'move-targets',
    (event) => {
      const source = registry.getWindowForChrome(event.sender);
      return source ? buildMoveTargets(registry.records(), source) : [];
    },
    { value: [] }
  );

  // Move to new window (M09 F6 Leg 4 — DD5 steps 1–4, renderer-initiated,
  // main-executed; spike verdict GO → LIVE re-parent, same webContents).
  // (H2) the payload is the SOURCE renderer's strip snapshot ({wcId, url, title,
  // favicon, container}) — chrome→chrome trust domain; main shape-validates and
  // relays into `adopt-tab`, re-deriving url/title off the live wc at SEND time
  // (a burner's synthesized container and the favicon exist ONLY renderer-side).

  /**
   * A NEW window sized to `source`'s content box, for the two move paths that make
   * their own target (F8 leg 4: extracted from the core when the core gained a
   * third caller that does NOT create one). Identical chrome layout is what makes
   * the re-applied guest seed exact — spike answer (b).
   * @param {import('./window-registry').WindowRecord} source
   * @returns {import('./window-registry').WindowRecord}
   */
  function newWindowForMove(source) {
    const srcContent = source.win.getContentBounds();
    return createWindow({
      noBootTab: true,
      contentSize: { width: srcContent.width, height: srcContent.height }
    });
  }

  /**
   * The tab-move core (F8 leg 3; generalized over its target at leg 4): re-parent
   * `p.wcId` out of `source` and into the window `resolveTarget` hands back.
   * Factored out of the handler below so the menu path, drag tear-off, and the
   * cross-window keyboard move share ONE move, not three transcriptions of it.
   * SYNCHRONOUS BY CONTRACT — see the invariant at the delete/set pair; do not
   * make it `async`.
   *
   * WHY THE TARGET ARRIVES AS A THUNK rather than a record. Two of the three
   * callers CREATE their target, and creating one before the refusal guards below
   * have run would leave an orphaned empty window behind every refused move.
   * `resolveTarget` is therefore invoked only once the move is committed to. The
   * cross-window caller passes `() => target` for a record it has ALREADY resolved
   * and validated — a pure lookup has no side effect to defer, and doing it in the
   * handler is what keeps a refused cross-window move from closing the source's
   * find session on its way out.
   *
   * DISCRIMINATED RESULT, never a bare null (DD5): the menu ITEM can be omitted at
   * build time (tab-context-model.js omits at !isLastTab && !isInternal); a DRAG
   * cannot be — the user performs it and is owed an outcome. The menu handler
   * narrows this back to F6's bare `null`.
   *
   * @param {import('./window-registry').WindowRecord} source
   * @param {import('./move-tab-payload').MoveTabPayload} p
   * @param {() => import('./window-registry').WindowRecord | null} resolveTarget
   *   The destination, resolved LAZILY — called only after every refusal guard has
   *   passed, and never before.
   * @param {boolean} [allowSoleTab] M09 F10 L3. Defaults false: a sole-tab move
   *   is refused (`sole-tab`), the F8 behavior every caller inherits. The two
   *   EXISTING-window consolidate paths pass true — `tab-move-to-window` and
   *   `tab-adopt-by-drop` (F11 L3, the same semantics by drag) — the source is
   *   then left at zero tabs and CLOSED below. The two `newWindowForMove`
   *   callers (`tab-move-to-new-window`, `tab-tear-off`) keep the default: a
   *   sole-tab move to a NEW window is a no-op window swap.
   * @returns {{ ok: true, windowId: number } | { ok: false, reason: 'no-tab' | 'internal' | 'sole-tab' | 'no-target' }}
   */
  function moveTabIntoWindow(source, p, resolveTarget, allowSoleTab = false) {
    const entry = source.tabViews.get(p.wcId);
    // The tab must belong to the SENDER's window and be a live WEB tab (internal
    // tabs are omitted from the model row — review M4 — and refused here as
    // defense-in-depth). A sole-tab move to a NEW window is a no-op window swap:
    // the model omits move-new-window at isLastTab; main refuses it too by default
    // (never leave the source at zero tabs). M09 F10 L3: the EXISTING-window
    // consolidate path passes allowSoleTab, which lets the source empty and closes
    // it below. F6 collapsed these three into ONE `return null`; F8 splits them
    // because a drag must announce WHICH refusal it hit.
    if (!entry || entry.view.webContents.isDestroyed()) return { ok: false, reason: 'no-tab' };
    if (entry.trusted) return { ok: false, reason: 'internal' };
    if (!allowSoleTab && source.tabViews.size <= 1) return { ok: false, reason: 'sole-tab' };
    const wc = entry.view.webContents;

    // (M2) the live find session targets the moved tab: close it FIRST (the
    // tab-close precedent — refocusGuest:false; the session is bound to the
    // source window and does not survive the move; findText/findOpen reset is
    // the documented renderer-side lost state).
    if (source.findOverlay?.isSessionActive(p.wcId)) source.findOverlay.closeSession({ refocusGuest: false });

    // Sortie 06 Leg 1 (AC13): the moved tab's corner save prompt closes `tab-moved` on the SOURCE
    // window and its held captures drop (flight DD5: "tab moved to another window"). ONE
    // insertion, beside the find-session close and strictly before htmlFullscreen.forceExit and
    // the re-parent. Synchronous (the move's pinned synchrony invariant).
    onTabLeftFront(source, p.wcId, 'tab-moved', { vaultHuman: vaultHuman?.(), tabInactive: revealTabInactive });

    // M14 F1 L1 (DD1 exit edge): force-exit fullscreen BEFORE the H3 geometry
    // capture below — the captured rect must be the RESTORED slot rect, never
    // the full-window fullscreen rect (which would seed the target wrong and
    // leave the gate armed on the source record). Unconditional on which tab
    // holds the mode: any armed mode on the source is cleared (moving a
    // background tab out from under a fullscreen tab is exotic but must not
    // strand state). forceExit is SYNCHRONOUS BY CONTRACT (its page-exit ask is
    // fire-and-forget), so this function's pinned synchrony invariant holds.
    htmlFullscreen.forceExit(source);

    // M14 F1 L2 (flight DD2 ruling): a cross-window move CANCELS the tab's
    // pending auth challenges at move time — re-homing a live native callback
    // across records is complexity without a user-visible payoff; the page
    // re-issues the challenge on reload in the new window. Synchronous (the
    // DD1 synchrony invariant below is untouched).
    authChallenges?.cancelForTab(p.wcId, 'moved');

    // (H3) geometry: capture the guest's current window-local content-DIP bounds
    // BEFORE detach. A window-LOCAL view rect, never a window origin — the DD16
    // ban is on `win.getBounds()`, the screen-space fiction, not on this (leg 3's
    // narrowing, upheld by the FD).
    // ACCEPTED interim visual (documented): for a move-CREATED target the live
    // guest renders over the target's still-booting chrome until adopt completes —
    // a static seed, never an animation (the native-surface invariant: guest
    // bounds are a discrete setBounds STEP).
    const guestBounds = entry.view.getBounds();
    const target = resolveTarget();
    // Defense-in-depth (F8 leg 4). The two creating callers cannot land here —
    // createWindow always returns a record — and the cross-window caller has
    // already refused a dead/absent/self target against the registry. A bare
    // `return` would be a silent death; DD5 forbids one, so this is an announced
    // refusal like any other.
    if (!target || target.win.isDestroyed() || target === source) return { ok: false, reason: 'no-target' };

    // Re-parent (DD1 spike primitive: destroy-free removeChildView → addChildView
    // across windows; webContents survives, wcId stable, live state intact).
    source.win.contentView.removeChildView(entry.view);
    target.win.contentView.addChildView(entry.view);
    // The seed is EXACT only for a move-created target (same content size by
    // construction). Moving into an EXISTING window of a different size seeds a
    // stale rect for one frame; the target's adopt-tab → activateTab → tab-set-active
    // re-sends the real bounds, which is the same correction every activation makes.
    entry.view.setBounds(guestBounds);
    // Mission 20 Flight 1 (DD1/AC7): `entry.active = true` moves HERE, before the
    // visibility helper call — it was previously set after the tabViews delete/set
    // pair below (a plain field reassignment outside that pair, so the DD1 synchrony
    // invariant is untouched either way). `applyGuestVisibility` replaces the unconditional
    // guest show call: a moved tab carrying a load failure stays hidden across the window
    // re-parent.
    entry.active = true;
    applyGuestVisibility(entry);

    // Move the tabViews entry between records + update activeTabWcId both sides.
    // Event-time class-3 routing (DD2) makes the per-tab main→chrome fan re-bind
    // to the target window automatically from this point on (verified per channel
    // by the leg's live sweep).
    // DD1 SYNCHRONY INVARIANT — NO SUSPENSION POINT may separate this delete from
    // the set below. Synchronous code between them is fine (it cannot yield); an
    // `await` is not. Across a yield the tab is in NEITHER record, and DD1's
    // "duplicate tabs are structurally impossible" degrades from a LOUD duplicate
    // to a SILENT MISSING TAB — quieter than the bug DD1 replaced. Adjacency is
    // NOT the invariant and is not pinned; this function staying synchronous is.
    // Pinned by test/unit/move-tab-synchrony.test.js — anchored on THIS function's
    // name, never a line number (F7 logged 4 different ones). Leg 1 anchored it on
    // the `'tab-move-to-new-window'` callback; F8 leg 3's factoring moved the pair
    // out, its vacuity guard failed loudly as designed, and forced this re-anchor.
    // Mission 20 Flight 2 Leg 2: the SAME entry object moves by reference, so
    // certFailure/certOverride/certificate/security travel with it for free —
    // a future field-by-field rebuild of this move must not silently drop them.
    source.tabViews.delete(p.wcId);
    target.tabViews.set(p.wcId, entry);
    // Squawk 0073: a tab re-parented across windows is new topology in BOTH windows'
    // records — debounced snapshot re-arm. One call covers all four move entry points
    // (menu move-to-new-window, keyboard move-to-window, drag tear-off, drag adopt)
    // since they all funnel through this shared core.
    scheduleSnapshot?.();
    if (source.activeTabWcId === p.wcId) source.activeTabWcId = null;
    // M14 F2 L1 (step 3b): re-key this tab's popups to the DESTINATION record —
    // DD1f closes popups with their CURRENT owning window, so a popup whose
    // opener tab moved must die with the new window, not the old one.
    // Synchronous by construction (a Map walk) — the DD1 synchrony pin above is
    // untouched.
    popupRegistry?.rekeyForRecord(p.wcId, target);
    // M14 F2 L2 (FD cancel-on-rekey ruling): the moved opener's popups CANCEL
    // their pending challenges at move time ('moved' — byte-consistent with the
    // tab cancel above), instead of any state-map reshaping/migration. The
    // challenges sit on the SOURCE record's queue; after the re-key they would
    // present nowhere — the resolve-cancel guarantees no hung native callback,
    // and the page simply re-challenges on its next request. Synchronous (the
    // store is a plain Map walk); the DD1 synchrony pin is untouched.
    if (popupRegistry && authChallenges) {
      for (const entry of popupRegistry.listForRecord(target)) {
        if (entry.openerWcId === p.wcId) authChallenges.cancelForTab(entry.popupWcId, 'moved');
      }
    }
    // THE TARGET'S OUTGOING TAB IS HIDDEN HERE, AND THE MENU IS CLOSED HERE, because the
    // adopt round-trip that would otherwise do them is ASYNC:
    // adopt-tab → onAdoptTab → activateTab → tab-set-active arrives on a LATER turn. Until
    // it does, the target must never render two guests, so the core mirrors both effects
    // SYNCHRONOUSLY here, holding the interim to exactly one active / one visible guest —
    // the property leg 4's `tab-tearoff` row 8a asserts.
    //
    // The round-trip's `tab-set-active` guard (`owner.activeTabWcId !== null &&
    // owner.activeTabWcId !== wcId`) is now ARMED and RE-DOES both idempotently: we no
    // longer pre-set `target.activeTabWcId = p.wcId`, so `activeTabWcId` still holds the
    // OLD active tab when the round-trip lands, the guard is true, and its hide-old branch
    // and `closeMenuOverlay('tab-switch')` branch both fire (re-hiding an already-hidden
    // guest and re-closing an already-closed menu — no-ops). F8 DID pre-set it here, which
    // made that guard FALSE by round-trip time and forced the core to be the SOLE doer; that
    // pattern — disarm a guard, then hand-compensate for what it guarded — produced HIGH-1's
    // double-active and the re-shown stale menu, so F9 leg 1 removes the pre-set (F8 Rec 5).
    // The only thing the pre-set bought was a transient move-target caption (broadcastMove-
    // TargetsChanged reads each window's activeTabWcId); that stale label is doctrine-
    // sanctioned cosmetic ("can never mis-target") and self-heals on the round-trip's caption
    // broadcast (`tab-set-active` at the `broadcastMoveTargetsChanged()` call below it).
    //
    // TEAR-OFF NEVER SAW THE OLD DEFECT: a move-CREATED target is a `noBootTab` window whose
    // activeTabWcId is null, so there is no outgoing tab to hide. It is exclusive to the
    // move-into-an-EXISTING-window path (F8 leg 4), and at equal window sizes the moved tab
    // visually COVERS the stale guest — the silent wrong state this synchronous hide prevents.
    //
    // Read BEFORE any overwrite, and SYNCHRONOUSLY: no `await` may enter this function at all
    // (the DD1 pin above).
    const prevActive = target.activeTabWcId !== null ? target.tabViews.get(target.activeTabWcId) : null;
    if (prevActive && prevActive !== entry) {
      // Never read through a destroyed webContents — an uncaught throw in this area
      // wedges the Wayland close path permanently with zero error output (the F6 leg-4
      // root cause). The `active` flag is corrected either way: it is main-side state and
      // survives its view's destruction.
      if (!prevActive.view.webContents.isDestroyed()) prevActive.view.setVisible(false);
      prevActive.active = false;
      // AND CLOSE THE TARGET'S OPEN MENU HERE, FOR THE SAME REASON THE HIDE IS HERE: the
      // async round-trip cannot close it on THIS turn. `tab-set-active`'s guard
      // (`owner.activeTabWcId !== null && owner.activeTabWcId !== wcId`) gates TWO effects —
      // the outgoing-tab hide (mirrored just above) AND
      // `owner.sheet?.closeMenuOverlay('tab-switch')` — and, now that the guard is armed
      // (the pre-set is gone), re-closes the menu idempotently when the round-trip lands. The
      // core still closes it ITSELF, synchronously, so the target's stale menu (its active
      // guest changed underneath it) is never re-shown in the interim window. Idempotent when
      // no menu is open, and `target.sheet` is null-tolerant on a live record.
      target.sheet?.closeMenuOverlay('tab-switch');
      // Sortie 06 Leg 1 (AC13): the TARGET's previous active tab is deactivated by this move, so
      // its corner save prompt closes `tab-switch` and that tab's captures drop - at the same
      // site, for the same reason (the async tab-set-active round-trip cannot do it this turn).
      onTabLeftFront(target, /** @type {number} */ (target.activeTabWcId), 'tab-switch', {
        vaultHuman: vaultHuman?.(),
        tabInactive: revealTabInactive
      });
    }

    // Focus rules (Chrome parity): the target window is raised and the moved tab is
    // active — true for a created window and for an existing one the tab is sent
    // into (Chrome raises the destination either way). Programmatic win.focus()
    // fires NO focus event under WSLg (spike verdict 4) — noteFocus seeds the DD8
    // accessor deterministically.
    target.win.focus();
    registry.noteFocus(target.win.id);

    // Source strip closes ranks NOW (the source chrome is booted — no barrier).
    const sourceCc = source.chromeView.webContents;
    if (!sourceCc.isDestroyed()) sourceCc.send('tab-moved-away', { wcId: p.wcId });

    // (H1) queue the target pair on the registry record — delivered only after
    // the target chrome's window-boot-config invoke is served. Thunks: the adopt
    // payload's main-authoritative url/title and the nav-state read off the live
    // wc at DELIVERY time.
    queueChromeSend(target, () => ['adopt-tab', buildAdoptPayload(p, wc, entry)]);
    // Mission 20 Flight 1 (DD8/AC9): the adopting window's chrome has no record of
    // a failure recorded before the move — re-push it, queued on the SAME boot-gated
    // path so it lands right after the adopt payload. The moved guest already stays
    // hidden (AC7, above); this only re-syncs the adopting chrome's own record/panel.
    // Mission 20 Flight 3 Leg 3 (DD5): the shared re-push set (load-failure,
    // security, crash, hung, nav-state) — one definition, shared with
    // `chrome-recovery.js`'s `buildRecoveryAdopts`. Still boot-gated thunks:
    // values are read at DELIVERY time, not now.
    pushTabStateFor(target, p.wcId, entry, wc, (ch, build) => queueChromeSend(target, () => [ch, build()]));
    // Both records' active tab just changed, so both windows' captions did (DD8).
    // Synchronous sends, and AFTER the pair — never between it.
    broadcastMoveTargetsChanged();
    // (M09 F10 L3) EMPTY-SOURCE DISPOSAL. A sole-tab consolidate into an existing
    // window (allowSoleTab, the ONLY path that reaches this at size 0) left the
    // source with no tabs — close it. `size === 0` is SELF-SELECTING: only a
    // sole-tab move can empty the source, and that is only reachable with
    // allowSoleTab, so no path/allowSoleTab re-check is needed. LAST statement
    // before the return, AFTER broadcastMoveTargetsChanged so the target's adopt
    // queuing never depends on close() timing. Same shape as the window-close IPC
    // (win.close() on the sender's own window inside an IPC dispatch); the close
    // handler tolerates empty tabViews (its capture loop no-ops).
    if (source.tabViews.size === 0 && !source.win.isDestroyed()) source.win.close();
    return { ok: true, windowId: target.win.id };
  }

  // The MENU path (F6's, unchanged): narrows the core's result back to the bare
  // `null` its renderer ignores and `renderer-globals.d.ts` declares.
  gate.owningChrome.handle(
    'tab-move-to-new-window',
    wcIdOfPayload,
    (event, payload) => {
      const source = registry.getWindowForChrome(event.sender);
      if (!source) return null;
      const p = validateMoveTabPayload(payload);
      if (!p) return null;
      const r = moveTabIntoWindow(source, p, () => newWindowForMove(source));
      return r.ok ? r : null;
    },
    { value: null }
  );

  // The KEYBOARD CROSS-WINDOW path (F8 leg 4, DD8) — "Move to window …". The ONLY
  // way a tab crosses windows in F8: the cross-window DRAG was deferred at leg 2
  // (the transport is a cached fiction), and this path needs NO coordinate at all.
  // Menu → windowId → main.
  //
  // THE AUTHORITY RULE, HONORED ON ITS OWN TERMS (DD8; main.js:270's rule restated).
  // `payload.windowId` is a DESTINATION REQUEST and nothing more — never a claim of
  // ownership, and never trusted as one:
  //   - the SOURCE is resolved from `event.sender` through the registry, exactly as
  //     the two paths above do it. The payload does not get to name it.
  //   - the tab must be in THAT record's tabViews — the core's own `no-tab` guard.
  //     A payload naming a tab the sender does not own is refused there, and the
  //     registry is what refuses it.
  //   - the TARGET is re-resolved through registry.get(). A window that closed
  //     between menu build and this dispatch resolves to null and REFUSES (DD5) —
  //     it never re-points at whichever window now sits where that one was. That
  //     refusal is only reachable because DD8 keys the item on `windowId`; the
  //     reversed ordinal scheme had to rebuild or cache the list to resolve one,
  //     and both of those re-point silently.
  gate.owningChrome.handle(
    'tab-move-to-window',
    wcIdOfPayload,
    (event, payload) => {
      const source = registry.getWindowForChrome(event.sender);
      if (!source) return { ok: false, reason: 'no-source' };
      const p = validateMoveTabPayload(payload);
      if (!p) return { ok: false, reason: 'bad-payload' };
      const wantedId = payload && typeof payload.windowId === 'number' ? payload.windowId : null;
      const target = wantedId === null ? null : registry.get(wantedId);
      // Resolved and refused HERE rather than inside the core: registry.get is a pure
      // lookup with no side effect to defer, and refusing before the core runs is what
      // keeps a refused move from closing the source's find session on its way out.
      if (!target || target.win.isDestroyed() || target === source) return { ok: false, reason: 'no-target' };
      // (M09 F10 L3) allowSoleTab: this is the EXISTING-window consolidate path — a
      // sole tab may move here, and the move core closes the emptied source. The two
      // newWindowForMove callers below do NOT pass it (sole-tab → new window is a
      // no-op swap, AC3).
      return moveTabIntoWindow(source, p, () => target, true);
    },
    { value: { ok: false, reason: 'no-source' } }
  );

  // The DRAG path (F8 leg 3, DD5/DD16): a tab dragged out of the strip and released.
  // The renderer decided "the pointer left the strip" against the strip's own rect in
  // its OWN viewport and sends NO coordinate — this flight has no global coordinate.
  // Returns the result verbatim; silence is not an outcome for a physical gesture.
  gate.owningChrome.handle(
    'tab-tear-off',
    wcIdOfPayload,
    (event, payload) => {
      const source = registry.getWindowForChrome(event.sender);
      if (!source) return { ok: false, reason: 'no-source' };
      const p = validateMoveTabPayload(payload);
      if (!p) return { ok: false, reason: 'bad-payload' };
      return moveTabIntoWindow(source, p, () => newWindowForMove(source));
    },
    { value: { ok: false, reason: 'no-source' } }
  );

  // DD2 PROVENANCE REGISTRATION (M09 F11 Leg 3). The drop-adopt below resolves its
  // SOURCE from a payload-supplied wcId — any guest page can setData() our MIME with
  // an arbitrary wcId, so the payload alone must not move a tab. These two chrome-only
  // sends bookend a real drag: dragstart declares the wcId (verified against the
  // SENDER's own tabViews — the payload does not get to name a tab the sender does not
  // own), dragend clears it on a GRACE TIMER rather than immediately — the target's
  // adopt invoke rides a different IPC pipe with no cross-pipe ordering guarantee, and
  // an immediate clear could race a legitimate adopt into 'not-dragging'.
  const DRAG_END_GRACE_MS = 1500;
  // Pending grace-clear timers, PER RECORD: a fresh tab-drag-started cancels only its
  // own record's pending clear. Keyed weakly so a record removed mid-drag (window
  // closed) takes its timer entry with it — a timer that still fires then mutates an
  // unreachable record, which is harmless (no cancel-on-close machinery needed).
  /** @type {WeakMap<import('./window-registry').WindowRecord, ReturnType<typeof setTimeout>>} */
  const dragEndClearTimers = new WeakMap();

  gate.owningChrome.on(
    'tab-drag-started',
    (wcId) => wcId,
    (event, wcId) => {
      const rec = registry.getWindowForChrome(event.sender);
      if (!rec || typeof wcId !== 'number' || !rec.tabViews.has(wcId)) return;
      const pending = dragEndClearTimers.get(rec);
      if (pending) {
        clearTimeout(pending);
        dragEndClearTimers.delete(rec);
      }
      rec.dragWcId = wcId;
    }
  );

  gate.owningChrome.on(
    'tab-drag-ended',
    (wcId) => wcId,
    (event, wcId) => {
      const rec = registry.getWindowForChrome(event.sender);
      if (!rec || rec.dragWcId !== wcId) return;
      const pending = dragEndClearTimers.get(rec);
      if (pending) clearTimeout(pending);
      dragEndClearTimers.set(
        rec,
        setTimeout(() => {
          dragEndClearTimers.delete(rec);
          rec.dragWcId = null;
        }, DRAG_END_GRACE_MS)
      );
    }
  );

  // ---------------------------------------------------------------------------
  // BOOKMARK-DRAG BOOKEND + drop forwarding (M15 F3 "Drag Interactions" Leg 4,
  // DD5/DD6). The tab bookend above is the shape; `guest-vault-gesture`
  // (register-browser-ipc.js) is the shape of the signal half — a
  // contextIsolation:false guest sends a PAYLOAD-FREE gesture and main derives the
  // trusted wcId from `event.sender.id`, never from anything the renderer said.
  //
  // The declaration takes its OWN record field. `dragWcId` is a SINGLE SLOT per
  // window record (window-registry.js) — reusing it would clobber a tab drag in
  // flight, and the two drags can genuinely overlap only in the sense that a
  // hostile page could try to make them.
  //
  // The grace timer is the tab bookend's reasoning verbatim: the guest→main→chrome
  // hop crosses two processes and two IPC pipes with no cross-pipe ordering
  // guarantee against the chrome's own `dragend`, so an immediate clear at
  // `dragend` would race a legitimate drop into "not-dragging" — and `dragend`
  // wins on virtually every real drop.
  const BOOKMARK_DRAG_END_GRACE_MS = 1500;
  /** @type {WeakMap<import('./window-registry').WindowRecord, ReturnType<typeof setTimeout>>} */
  const bookmarkDragClearTimers = new WeakMap();

  /** Cancel a record's pending grace clear, if any. @param {any} rec */
  function cancelBookmarkDragClear(rec) {
    const pending = bookmarkDragClearTimers.get(rec);
    if (pending) {
      clearTimeout(pending);
      bookmarkDragClearTimers.delete(rec);
    }
  }

  gate.chrome.on('bookmark-drag-started', (event) => {
    // CHROME-ONLY by sender identity (guests cannot reach this channel — the
    // bridge is chrome-only and requireChrome resolves null for any other sender).
    const rec = gate.requireChrome(event);
    if (!rec) return;
    cancelBookmarkDragClear(rec);
    rec.bookmarkDragActive = true;
  });

  gate.chrome.on('bookmark-drag-ended', (event) => {
    const rec = gate.requireChrome(event);
    if (!rec || !rec.bookmarkDragActive) return;
    cancelBookmarkDragClear(rec);
    bookmarkDragClearTimers.set(
      rec,
      setTimeout(() => {
        bookmarkDragClearTimers.delete(rec);
        rec.bookmarkDragActive = false;
      }, BOOKMARK_DRAG_END_GRACE_MS)
    );
  });

  // The guest's bare drop signal (DD6). It carries NO url and NO id — the payload
  // is not read, and there is nothing in it to read. Everything that decides what
  // happens is derived here:
  //   - WHICH TAB: `event.sender.id`, the guest that actually received the drop.
  //     That is what resolves the flight's tab-switch-mid-drag open question BY
  //     CONSTRUCTION: whatever the operator did mid-gesture, the page they dropped
  //     on is the page that navigates — no "which tab was active" ambiguity, no
  //     mid-drag cancellation logic.
  //   - WHETHER AT ALL: that window's chrome must have DECLARED a bookmark drag.
  //     A page with no drag in flight gets silence.
  //   - WHAT URL: not decided here at all. The chrome resolves it from its own
  //     live drag session; main forwards a bare `{ targetWcId }`.
  //
  // AC6b — the declaration is CONSUMED on the first successful forward, mirroring
  // tab-adopt-by-drop's "one drag = one drop". Without it, during any bookmark
  // drag PLUS its grace window, EVERY guest in that window — including background
  // tabs the operator never dropped on — could fabricate a DragEvent and navigate
  // itself, repeatedly. The contract is one navigation, in one tab, per drag.
  //
  // Internal (goldfinch://) guests are structurally unreachable from here rather
  // than guarded against: they are built with internal-preload.js and
  // contextIsolation:true (see tab-create above), so this leg's drag listeners do
  // not exist in them and no drop signal can originate there. A guard would be
  // dead code that reads as load-bearing.
  gate.tabGuest.on('guest-bookmark-drop', {}, (event) => {
    const wcId = event.sender.id;
    const rec = registry.getWindowForGuest(wcId);
    if (!rec || rec.bookmarkDragActive !== true) return; // no declaration → no forward
    // Resolve the OWNING window's chrome at event time (routing class 3). A
    // cross-window drop lands here with the TARGET window's record, which never
    // declared the drag, and dies at the check above — deliberate no-op.
    const chrome = registry.getChromeForTab(wcId);
    if (!chrome || chrome.isDestroyed()) return; // no forward happened → nothing to consume
    cancelBookmarkDragClear(rec);
    rec.bookmarkDragActive = false; // consumed (AC6b)
    chrome.send('bookmark-drop', { targetWcId: wcId });
  });

  // The CROSS-WINDOW DROP path (M09 F11 Leg 3, DD1/DD2): a tab dragged from another
  // window's strip and released on THIS window's strip. INVERTS tab-move-to-window's
  // authority shape — source-from-payload, target-from-sender — which is exactly the
  // DD2 weakening the provenance gate above closes: the resolved source must have
  // DECLARED this wcId at dragstart, so a forged MIME payload dies at 'not-dragging'
  // (guests cannot send tab-drag-started; the bridge is chrome-only). allowSoleTab:
  // this is an existing-window consolidate (the F10 L3 ruling) — dragging a window's
  // only tab moves it and the core closes the emptied source. Result verbatim (DD5).
  gate.chrome.handle(
    'tab-adopt-by-drop',
    (event, payload) => {
      const target = registry.getWindowForChrome(event.sender);
      if (!target) return { ok: false, reason: 'no-source' };
      const p = validateMoveTabPayload(payload);
      if (!p) return { ok: false, reason: 'bad-payload' };
      const source = registry.getWindowForGuest(p.wcId);
      if (!source) return { ok: false, reason: 'no-tab' };
      // The renderer handles a same-window drop as reorder and guards the canceled-drag
      // corner itself; refusing here is defense-in-depth, not the primary gate.
      if (source === target) return { ok: false, reason: 'same-window' };
      if (source.dragWcId !== p.wcId) return { ok: false, reason: 'not-dragging' };
      const r = moveTabIntoWindow(source, p, () => target, true);
      if (r.ok) {
        // A successful adopt CONSUMES the registration (DD2 refinement): one drag = one
        // drop, shrinking the post-success forgery window to ~0.
        const pending = dragEndClearTimers.get(source);
        if (pending) {
          clearTimeout(pending);
          dragEndClearTimers.delete(source);
        }
        source.dragWcId = null;
      }
      return r;
    },
    { value: { ok: false, reason: 'no-source' } }
  );

  gate.owningChrome.on(
    'tab-hide',
    (wcId) => wcId,
    (event, wcId) => {
      // Class 1 (F6 DD2): owner-record resolve replaces the singleton activeTabWcId.
      // Leg 2 (F3 DD2): owning-chrome check — the sender must BE the owner.
      const owner = gate.ownsTab(event, wcId);
      if (!owner) return;
      // Sortie 06 Leg 1 (AC13): hiding a tab closes ITS corner save prompt (`tab-hide`) and drops
      // its held captures - FIRST, before the fullscreen restore and the overlay hides below, so
      // the prompt's removeChildView completes ahead of any bounds sync (squawk 0100).
      onTabLeftFront(owner, wcId, 'tab-hide', { vaultHuman: vaultHuman?.(), tabInactive: revealTabInactive });
      // M14 F1 L1 (DD1 exit edge): hiding the fullscreen tab force-exits the mode
      // FIRST — the restore must run while the entry is still resolvable; the
      // overlay-hide block below then re-hides whatever the restore re-showed.
      if (owner.htmlFullscreen?.wcId === wcId) htmlFullscreen.forceExit(owner);
      // Find-overlay hide (DD5): hiding the active guest (the pending-activation hide)
      // takes the overlay out of the stack too. Restore needs no code here —
      // late-activation lands in tab-set-active's re-add.
      // Menu-overlay close family (F8 DD4): hiding the active guest while a sheet menu
      // is open CLOSES the menu ('tab-hide'). The DD5 hook skips the find-restore for
      // this reason (the close runs BEFORE activeTabWcId is nulled below — a restore
      // here would paint the bar over a hidden guest).
      // F7 DD5: THIS owner window's OWN overlays — hiding window B's active guest cannot
      // reach window A's overlays, so the pre-F7 attachment conditioning is deleted.
      if (wcId === owner.activeTabWcId) {
        owner.findOverlay?.hide();
        owner.sheet?.closeMenuOverlay('tab-hide');
      }
      const entry = owner.tabViews.get(wcId);
      if (!entry) return;
      if (!entry.view.webContents.isDestroyed()) {
        entry.view.setVisible(false);
      }
      entry.active = false;
      if (owner.activeTabWcId === wcId) owner.activeTabWcId = null;
      // Squawk 0073: `active` is part of the snapshot — debounced snapshot re-arm.
      scheduleSnapshot?.();
    }
  );

  // Shared by the `reload` / `reloadIgnoringCache` verbs: an empty
  // `navigationHistory` (crashed before first commit) makes the reload call a
  // no-op, so load the entry's effective URL instead (squawk 0143).
  function reloadOrLoadEffective(wc, wcId, owner, label, reloadCall) {
    const entry = owner.tabViews.get(wcId);
    if (entry && wc.navigationHistory.length() === 0) {
      wc.loadURL(effectiveUrl(entry)).catch((err) => {
        logger.warn(`[tab-navigate] ${label} loadURL rejected:`, err && (err.code || err.message || err));
      });
    } else {
      reloadCall();
    }
  }

  // Leg `local-pdf-history-rearm`: the ONE place a suspended local-PDF token is turned back on. Runs inside
  // main's handling of the chrome's own Back / Forward / Reload, BEFORE the call. `direction` 0 (reload) reads
  // the current entry only; -1 (Back) / +1 (Forward) scan EVERY entry below / above the active index, because
  // Chromium's history-manipulation intervention can skip activation-less entries and land further than one
  // step away (FD ruling after the live smoke's skipped-entry row). Re-arms only a token this tab itself once
  // served, bound to this exact contents, whose rebuilt address equals that entry's. Each entry read is in its
  // own `try` (a throwing entry is skipped and the scan and the verb continue). Re-arming a token the step then
  // does not land on is safe: the sweep at `did-navigate` / `did-navigate-in-page` / `did-fail-load` /
  // `did-stop-loading` (guest-wiring.js) suspends it again.
  function rearmLocalPdfFor(wc, wcId, owner, direction) {
    if (!localPdfStore) return;
    let entry;
    let history;
    let active;
    let length;
    try {
      entry = owner.tabViews.get(wcId);
      if (!entry || !(entry.localPdfSeen instanceof Map) || entry.localPdfSeen.size === 0) return;
      history = wc.navigationHistory;
      active = history.getActiveIndex();
      length = history.length();
      if (!Number.isInteger(active) || !Number.isInteger(length)) return;
    } catch {
      return;
    }
    const indexes = [];
    if (direction === 0) indexes.push(active);
    else if (direction < 0) for (let i = active - 1; i >= 0; i--) indexes.push(i);
    else for (let i = active + 1; i < length; i++) indexes.push(i);
    for (const index of indexes) {
      try {
        if (index < 0 || index >= length) continue;
        const target = history.getEntryAtIndex(index);
        const doc = ownLocalPdfDocumentFor(entry, target && target.url, localPdfStore, wcId);
        if (doc) localPdfStore.rearm(doc.token, wcId);
      } catch {
        // skip this entry
      }
    }
  }

  gate.owningChrome.on('tab-navigate', wcIdOfPayload, (event, payload) => {
    const { wcId, verb, args } = /** @type {any} */ (payload || {});
    // Leg 2 (F3 DD2, AC1): owning-chrome check ahead of the existing contents lookup.
    const owner = gate.ownsTab(event, wcId);
    if (!owner) return;
    const wc = getTabContents(wcId);
    if (!wc || wc.isDestroyed()) return;
    if (verb === 'loadURL' && args && args[0]) {
      // Leg 2 (F3 DD2, AC3) — HIGH regression guard: the gate is BRANCHED on the
      // target tab's trust, never unconditional isSafeTabUrl. openSiteSettingsTab
      // (overlay-menus.js) navigates an EXISTING INTERNAL tab to
      // goldfinch://settings/#privacy — isSafeTabUrl would reject the goldfinch:
      // scheme outright and silently break that path. The tabViews entry's
      // `trusted` flag is the authoritative source (falls back to
      // isInternalContents(wc) if the entry is momentarily absent).
      const entry = owner.tabViews.get(wcId);
      const isInternal = entry ? entry.trusted : isInternalContents(wc);
      const safe = isInternal ? isInternalPageUrl(args[0]) : isSafeTabUrl(args[0]);
      if (!safe) return;
      // The chrome holds only credential-free display addresses; a Retry of a failed `user:pass@`
      // load names the display form, so restore the address THIS tab recorded (never a new one).
      const target = isInternal ? args[0] : restoreRecordedCredentials(entry, args[0]);
      // Mission 20 Flight 2 Leg 1 (#216, DD12 H2/H3): a chrome-initiated navigation
      // that starts while the chrome holds OS focus is the ONE case the leg-1 live
      // diagnostic run found responsible — the navigating guest's WebContentsView
      // asserts itself as the window's focused child view a few ms into the
      // navigation (well before did-fail-load/did-finish-load, observed live as a
      // `focus`/`blur` cycle on the guest's webContents), which is asynchronous
      // relative to this synchronous handler, so a one-shot reassert issued right
      // here would race and lose. Arming a pending flag here and reacting to the
      // CHROME's own `blur` (window-factory.js) instead catches the steal whenever
      // it actually lands, however many times it repeats. Only chrome-initiated
      // navigations arrive on this channel (tab-navigate is the address bar /
      // Retry / the future cert-override proceed path) — automation's `navigate`
      // op calls `wc.loadURL` directly and never touches this flag (out of #216's
      // scope: the chrome never held focus on that path, diagnostic run item (h')).
      // Mission 26 Flight 1 (DD16): the operator's own navigation (address bar, bookmark, Retry); the
      // download policy lets a browser-initiated load of an existing tab save only with this mark.
      downloadMarkers?.markOperatorNavigation(wcId);
      if (entry) {
        entry.lastRequestedUrl = target;
        const chromeWc = owner.chromeView.webContents;
        entry.chromeNavPending = !chromeWc.isDestroyed() && chromeWc.isFocused();
      }
      wc.loadURL(target).catch((err) => {
        logger.warn('[tab-navigate] loadURL rejected:', err && (err.code || err.message || err));
      });
    } else if (verb === 'reload') {
      downloadMarkers?.markOperatorNavigation(wcId);
      rearmLocalPdfFor(wc, wcId, owner, 0);
      // Edge case (leg 2 Edge Cases): a guest that crashed before its first
      // commit has an empty history — `wc.reload()` is a no-op there, so fall
      // back to loading the entry's own effective URL (acceptable variation).
      reloadOrLoadEffective(wc, wcId, owner, 'reload', () => wc.reload());
    } else if (verb === 'reloadIgnoringCache') {
      downloadMarkers?.markOperatorNavigation(wcId);
      rearmLocalPdfFor(wc, wcId, owner, 0);
      // Sortie 03 DD4: hard reload — mirrors `reload` (incl. the empty-history
      // loadURL fallback) but bypasses the HTTP cache. Reads no `args`.
      reloadOrLoadEffective(wc, wcId, owner, 'hard-reload', () => wc.reloadIgnoringCache());
    } else if (verb === 'stop') {
      wc.stop();
    } else if (verb === 'goBack') {
      downloadMarkers?.markOperatorNavigation(wcId);
      rearmLocalPdfFor(wc, wcId, owner, -1);
      wc.navigationHistory.goBack();
    } else if (verb === 'goForward') {
      downloadMarkers?.markOperatorNavigation(wcId);
      rearmLocalPdfFor(wc, wcId, owner, 1);
      wc.navigationHistory.goForward();
    } else if (verb === 'kill-reload') {
      // Mission 20 Flight 3 Leg 2 (DD3): the hang bar's Kill-and-reload.
      // Refused for a trusted/internal tab (no hang bar is ever shown for one
      // either — `unresponsive` skips trusted entries) and for a destroyed
      // guest (already refused above by the shared `!wc || wc.isDestroyed()`
      // guard). `killRequested` is consumed by the following
      // `render-process-gone`, WHATEVER its reported `reason` (flight-log
      // Decision, spike (f)).
      const entry = owner.tabViews.get(wcId);
      if (!entry || entry.trusted) return;
      downloadMarkers?.markOperatorNavigation(wcId);
      entry.killRequested = true;
      wc.forcefullyCrashRenderer();
    }
  });

  // Focus-entry gesture (M17 Flight 1 Leg 1, DD2/DD4/AC4): the renderer-invocable
  // counterpart to tab-set-active's wasPageFocused branch below, which only ever
  // PRESERVES focus a guest already had — this is the first path that GRANTS it.
  // Sender-validated like every other chrome-trust handler in this file: resolves
  // the CALLING window's own record via requireChrome (never trusts a payload),
  // then focuses ONLY that window's CURRENTLY ACTIVE tab's guest — no wcId rides
  // the call at all, so there is no "other tab id" to validate against; the
  // active tab is structurally the only tab this handler can ever reach. A
  // window with no active tab, or an active tab whose view is gone/destroyed,
  // refuses (returns false) rather than throwing.
  gate.chrome.handle(
    'tab-focus-guest',
    (event, edge) => {
      const rec = gate.requireChrome(event);
      if (!rec) return false;
      // Mission 20 Flight 1 (DD1/AC7), widened Flight 3 Leg 2 (DD1): a taken-over active tab (a
      // load failure OR a crash) refuses the F6 gesture - the guest never receives OS focus while
      // its entry is taken over; the chrome moves focus into the panel instead (its own
      // responsibility, DD6). Sortie 06 Leg 3 (R5): the predicate is the shared focusActiveGuest
      // (it applies guestTakenOver(entry)), also used by the save prompt's Shift+F6 / refocus.
      if (!focusActiveGuest(rec)) return false;
      // Sortie 11 DD4: an optional edge ('first' | 'last', type checked before comparing) asks
      // the guest to focus its own first / last element; any other value is the plain F6 focus.
      if (typeof edge === 'string' && (edge === 'first' || edge === 'last')) {
        const guest = rec.tabViews.get(rec.activeTabWcId)?.view?.webContents;
        const message = { edge };
        if (guest && !guest.isDestroyed()) guest.send('tab-focus-edge', message);
      }
      return true;
    },
    { value: false }
  );

  gate.owningChrome.on('tab-set-active', wcIdOfPayload, (event, payload) => {
    const { wcId, bounds } = /** @type {any} */ (payload || {});
    // Class 1 (F6 DD2): activation is scoped to the tab's OWNING window's record —
    // activating a tab in window 2 must not touch window 1's active state.
    // Leg 2 (F3 DD2): owning-chrome check — the sender must BE that owning window.
    const owner = gate.ownsTab(event, wcId);
    if (!owner) return;
    // M14 F1 L1 (DD1): activating a DIFFERENT tab while one holds fullscreen is
    // an exit edge — force-exit (restore-first) so the incoming activation lands
    // on a normal window. Same-tab re-activation (MCP activateTab on the
    // fullscreen tab — the existing deliberate sheet path below) is a GEOMETRY
    // NO-OP under fullscreen: the incoming bounds defer as pending and the
    // find-restore/sheet-sync branches are skipped, so activateTab never shrinks
    // the fullscreen guest or repaints overlays over it.
    if (owner.htmlFullscreen && owner.htmlFullscreen.wcId !== wcId) {
      htmlFullscreen.forceExit(owner);
    }
    const fullscreenSameTab = owner.htmlFullscreen != null && owner.htmlFullscreen.wcId === wcId;
    // L2 (T3): capture whether the OUTGOING active guest holds OS focus BEFORE the
    // visibility swap below. isFocused() on the outgoing guest is exactly the "focus was in
    // the page" signal — a page-content chord leaves the outgoing guest focused, while strip
    // keyboard nav / find / sheet all leave it NOT focused. We re-focus the incoming guest
    // iff this is true (see below), so page-focused Ctrl+#/Ctrl+Tab keeps routing to a
    // guest's before-input-event; AC5 strip nav / find / sheet are preserved untouched.
    // getTabContents already null-guards a missing/destroyed guest.
    // Squawk 0178: a just-closed focused active tab's focus rides `pageFocusCarry` (one-shot,
    // always cleared here, whatever the outcome, so it cannot leak into a later switch).
    const carriedPageFocus =
      typeof owner.pageFocusCarryAt === 'number' && Date.now() - owner.pageFocusCarryAt <= PAGE_FOCUS_CARRY_MS;
    owner.pageFocusCarryAt = null;
    const wasPageFocused =
      carriedPageFocus || (owner.activeTabWcId != null && !!getTabContents(owner.activeTabWcId)?.isFocused());
    // Atomic: set-bounds → show incoming (via applyGuestVisibility) → setVisible(false) outgoing
    const entry = owner.tabViews.get(wcId);
    if (entry) {
      // Hoisted rounded bounds so the guest setBounds and the overlay bounds-sync below
      // share one object.
      const rounded = bounds
        ? {
            x: Math.round(bounds.x),
            y: Math.round(bounds.y),
            width: Math.round(bounds.width),
            height: Math.round(bounds.height)
          }
        : null;
      if (rounded) {
        // M14 F1 L1 (DD1 bounds gate): under same-tab fullscreen the rect is
        // deferred as pendingBounds (exit applies it), never applied live.
        if (!htmlFullscreen.handleRendererBounds(owner, wcId, rounded)) {
          entry.view.setBounds(rounded);
        }
      }
      // Mission 20 Flight 1 (DD1/AC7): `entry.active = true` set BEFORE the visibility
      // helper call — `applyGuestVisibility` replaces the unconditional guest show so a
      // failed incoming tab stays hidden.
      entry.active = true;
      applyGuestVisibility(entry);
      // Raise the active guest view to the top so page input works.
      if (!owner.win.isDestroyed()) {
        owner.win.contentView.addChildView(entry.view);
      }
      // L2 (T3): re-arm keyboard routing — focus the INCOMING guest iff the OUTGOING was
      // page-focused (captured above), so a page-content Ctrl+#/Ctrl+Tab does not orphan OS
      // focus. Internal/trusted incoming tabs are focused too (deliberate: cycling INTO a
      // goldfinch:// page must not re-orphan focus).
      // Mission 20 Flight 1 (DD1/AC7), widened Flight 3 Leg 2 (DD1): the re-arm
      // is skipped for a taken-over incoming tab — the guest never receives OS
      // focus while its entry is taken over (a load failure OR a crash).
      if (wasPageFocused && !entry.view.webContents.isDestroyed() && !guestTakenOver(entry)) {
        entry.view.webContents.focus();
      }
      // Sortie 06 Leg 1 (AC8/AC13, squawk 0100): a genuine SWITCH closes the OUTGOING tab's
      // corner save prompt (`tab-switch`) and drops that tab's captures. Keyed on the OUTGOING
      // `owner.activeTabWcId` (reassigned only at the bottom of this handler) and hoisted AHEAD
      // of the find block and every syncBounds fan-out below - `switching` itself is computed
      // later - so the prompt's removeChildView completes BEFORE any resize.
      const outgoingWcId = owner.activeTabWcId;
      if (outgoingWcId !== null && outgoingWcId !== wcId) {
        onTabLeftFront(owner, outgoingWcId, 'tab-switch', {
          vaultHuman: vaultHuman?.(),
          tabInactive: revealTabInactive
        });
      }
      // Find-overlay z-order re-assert (DD2 invariant): strictly AFTER the guest re-add
      // above, or the guest buries the overlay. Do not "optimize" this away when the
      // overlay is already visible — every guest re-add raises the guest.
      // F7 DD5: the switch-away close reads THIS owner window's OWN find session — the
      // pre-F7 owner.tabViews.has(session) guard is structural now (the instance only
      // ever knows its own window's session), so activating a tab in window B cannot
      // close window A's live session.
      const sessionWcId = owner.findOverlay ? owner.findOverlay.getSessionTabWcId() : null;
      if (sessionWcId != null && wcId !== sessionWcId) {
        // AC6a: activating a DIFFERENT tab (internal or web alike — also covers DD7)
        // CLOSES the session: stopFind clearSelection on the old guest, hide, clear
        // state. NO refocus — the new guest was already added/raised above; refocusing
        // the OLD guest would land OS focus on a view about to be hidden and steal
        // focus from tab-strip keyboard navigation (AC5).
        owner.findOverlay.closeSession({ refocusGuest: false });
      } else if (!fullscreenSameTab && owner.findOverlay?.isSessionActive(wcId)) {
        // AC6b / DD5 restore: re-activating the session's own tab re-shows the
        // overlay — the session survives a hide/re-add cycle.
        // isSessionActive(wcId) implies !entry.trusted (open refuses trusted).
        // M14 F1 L1: skipped under same-tab fullscreen — the surviving session
        // is restored by the fullscreen EXIT path, never over the expanded guest.
        if (rounded) owner.findOverlay.syncBounds(rounded);
        owner.findOverlay.show();
      }
      // Sortie 06 Leg 1 (AC8): same-tab re-activation re-raises a VISIBLE corner save prompt
      // after the guest re-add and the find re-show, and BEFORE the sheet re-show below - the
      // prompt is never above an open sheet or the tear-off pill. (After a switch the prompt
      // was closed above, so both calls are inert.) Gated on !fullscreenSameTab for the bounds
      // sync, like the find block.
      if (rounded && !fullscreenSameTab) owner.savePrompt?.syncBounds(rounded);
      owner.savePrompt?.show();
      // Menu-overlay sheet (F8 DD4/DD9/DD7): strictly AFTER the guest re-add AND the
      // find-overlay re-assert above, so the sheet sits top-of-stack. No entry.trusted
      // gate — the sheet serves internal tabs too (DD7).
      // F7 DD5: ALL three sheet touches below act on THIS owner window's OWN sheet —
      // window B's tab activity is structurally unable to move/close/re-raise window A's
      // menu, so the pre-F7 attachment conditioning is deleted (syncBounds stores always
      // regardless; closeMenuOverlay is idempotent when no menu is open).
      // Squawk 0100: on a genuine SWITCH the menu now closes BEFORE syncBounds runs —
      // the reverse of the old order. A syncBounds that resizes the sheet WHILE IT IS
      // STILL VISIBLE, immediately followed in the same tick by closeMenuOverlay ->
      // hide() -> removeChildView (exactly this branch's old order, on an internal<->web
      // switch where the two tabs' guest bounds differ), was measured live to leave
      // Chromium's page document.visibilityState on the sheet's OWN document stuck
      // 'hidden' for the rest of the window's life: every LATER openMenu still runs its
      // full main/sheet/chrome protocol correctly and show() still re-shows the view,
      // but the surface never repaints again. State stays correct everywhere; only
      // pixels go missing — and this is structurally invisible to
      // automation, since the kebab/page-context menuTypes are not in
      // AUTOMATABLE_MENU_TYPES (redacted from every capture) and captureWindow
      // composites the sheet layer by capturePage regardless of page visibility.
      // Closing first means hide()'s removeChildView never follows a same-tick resize
      // of a still-visible sheet. The same-tab re-activation branch is UNCHANGED
      // (syncBounds then show()) — that path never closes the menu, so it can never
      // hit this mechanism.
      const switching = owner.activeTabWcId !== null && owner.activeTabWcId !== wcId;
      if (switching) {
        // Close family: activating a DIFFERENT tab (any driver, incl. MCP activateTab —
        // the DD4 "never blurs the sheet" path) closes any open menu. The DD5 hook
        // skips the find-restore for 'tab-switch' — this handler's own per-tab
        // find-restore logic above governs.
        owner.sheet?.closeMenuOverlay('tab-switch');
      }
      if (rounded && !fullscreenSameTab) owner.sheet?.syncBounds(rounded);
      if (!switching && owner.sheet?.isMenuOpen()) {
        // Same-tab re-activation with a menu open: the re-add keeps the sheet
        // top-of-stack via re-add-last (the recorded attachment — never re-resolved).
        owner.sheet.show();
      }
      // Tear-off pill z-order re-assert (AC5): a tab activation MID-drag is rare, but the
      // guest re-add above buries the pill — re-show it (re-add RAISES) so it stays above.
      // Gated on visibility, so no cost when no tear-off is live. Strictly last: topmost.
      if (owner.tearoffOverlay?.isVisible()) owner.tearoffOverlay.show();
    }
    // Hide old active tab (within the owning window only)
    if (owner.activeTabWcId !== null && owner.activeTabWcId !== wcId) {
      const oldEntry = owner.tabViews.get(owner.activeTabWcId);
      if (oldEntry && !oldEntry.view.webContents.isDestroyed()) {
        oldEntry.view.setVisible(false);
      }
      if (oldEntry) oldEntry.active = false;
    }
    const captionChanged = owner.activeTabWcId !== wcId;
    owner.activeTabWcId = wcId;
    // Squawk 0073: `active` is part of the snapshot — debounced snapshot re-arm.
    scheduleSnapshot?.();
    // M14 F1 L2 (DD2 re-present trigger): a background tab's held auth challenge
    // presents when its tab activates. Strictly AFTER the activeTabWcId write —
    // presentation eligibility reads it — and after the sheet close family above
    // (the tab-switch close occluded any prior prompt; the store's own
    // isMenuOpen gate holds if some other menu is still open).
    authChallenges?.notifyTabActivated(owner, wcId);
    // F8 DD8: this window's caption is its ACTIVE tab's title, so an activation
    // retitles it for every OTHER window's menu. Gated on the active tab actually
    // changing — a re-activation of the same tab (the menu/find re-assert path
    // above) changes no caption.
    if (captionChanged) broadcastMoveTargetsChanged();
  });

  gate.owningChrome.on('tab-set-bounds', wcIdOfPayload, (event, payload) => {
    const { wcId, bounds } = /** @type {any} */ (payload || {});
    // Class 1 (F6 DD2): owner-record resolve for the active-tab compare below.
    // Leg 2 (F3 DD2): owning-chrome check — the sender must BE the owning window.
    const owner = gate.ownsTab(event, wcId);
    const entry = owner ? owner.tabViews.get(wcId) : null;
    if (!entry || entry.view.webContents.isDestroyed()) return;
    const rounded = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height)
    };
    // M14 F1 L1 (DD1 bounds gate): while THIS tab holds the window's fullscreen
    // mode, the renderer's slot rect is DEFERRED (stored as pendingBounds), not
    // applied — main is the single bounds writer during fullscreen. The early
    // return also skips the findOverlay/sheet syncBounds fan-out below; exit's
    // 'trigger-send-bounds' re-converges all three managers from the renderer's
    // next authoritative send. Other tabs' bounds apply normally (deliberate —
    // background-tab bounds are harmless to apply; silent drops wedge nothing).
    if (htmlFullscreen.handleRendererBounds(owner, wcId, rounded)) return;
    entry.view.setBounds(rounded);
    // Find-overlay position-sync (DD2): the overlay tracks the ACTIVE guest's bounds —
    // resize/maximize/panel toggles all funnel here via sendActiveBounds/ResizeObserver/
    // trigger-send-bounds. F7 DD5 (recon S9): both syncBounds calls hit THIS owner
    // window's OWN managers, so window B's bounds churn cannot re-position window A's
    // find bar / menu — and, critically, the pre-F7 last-guest-bounds write went to a
    // SHARED module slot that every window's bounds churn polluted unconditionally (DD7
    // had fixed only the read). It is per-instance closure state now: each manager
    // stores always and applies only while visible.
    if (wcId === owner.activeTabWcId) {
      owner.findOverlay?.syncBounds(rounded);
      // Sortie 06 Leg 1 (AC11): the corner save prompt tracks the active guest too (store always,
      // apply while visible).
      owner.savePrompt?.syncBounds(rounded);
      // Menu-overlay geometry-follow (F8 DD12): identity mapping — the sheet's bounds
      // ARE the active guest's rounded bounds.
      owner.sheet?.syncBounds(rounded);
    }
  });

  gate.owningChrome.on('tab-find', wcIdOfPayload, (event, payload) => {
    const { wcId, text, options, stop } = /** @type {any} */ (payload || {});
    // Leg 2 (F3 DD2, AC1): owning-chrome check ahead of the existing contents lookup.
    if (!gate.ownsTab(event, wcId)) return;
    const wc = getTabContents(wcId);
    if (!wc || wc.isDestroyed()) return;
    if (stop) {
      wc.stopFindInPage(options || 'clearSelection');
    } else if (text) {
      wc.findInPage(text, options || {});
    }
  });
}

module.exports = {
  registerTabIpc,
  applyGuestVisibility,
  queueChromeSend,
  createSendOrQueue,
  pushTabStateFor,
  onTabLeftFront
};
