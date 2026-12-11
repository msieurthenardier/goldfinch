'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHarness } = require('./helpers/window-factory-harness');

test('constructs platform chrome and lazy overlay views with exact trust options', () => {
  const h = createHarness({ platform: 'darwin', argv: ['--automation-dev'], isAutomationEnabled: () => true });
  const rec = h.factory.createWindow();

  assert.deepEqual(h.windowOptions[0], {
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#1e1f25',
    title: 'Goldfinch',
    icon: '/app/build/icon.png',
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 12, y: 14 }
  });
  assert.deepEqual(h.viewOptions[0], {
    webPreferences: {
      preload: '/app/preload/chrome-preload.js',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      additionalArguments: ['--automation-dev']
    }
  });
  assert.equal(rec.chromeView.backgroundColor, '#1e1f25');
  assert.deepEqual(rec.chromeView.bounds, { x: 0, y: 0, width: 1400, height: 900 });
  assert.deepEqual(rec.chromeView.webContents.loadedFiles, ['/app/renderer/index.html']);

  const find = h.managerDeps.find.createOverlayView();
  const sheet = h.managerDeps.sheet.createSheetView();
  const tearoff = h.managerDeps.tearoff.createOverlayView();
  assert.deepEqual(find.opts.webPreferences, {
    preload: '/app/preload/find-overlay-preload.js',
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true
  });
  assert.deepEqual(sheet.opts.webPreferences, {
    preload: '/app/preload/menu-overlay-preload.js',
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true
  });
  assert.deepEqual(tearoff.opts.webPreferences, { contextIsolation: true, nodeIntegration: false, sandbox: true });
  assert.deepEqual(find.webContents.loadedFiles, ['/app/renderer/find-overlay.html']);
  assert.deepEqual(sheet.webContents.loadedFiles, ['/app/renderer/menu-overlay.html']);
  assert.deepEqual(tearoff.webContents.loadedFiles, ['/app/renderer/tearoff-overlay.html']);
});

test('preserves no-boot-tab and exact requested content size', () => {
  const h = createHarness();
  const rec = h.factory.createWindow({ noBootTab: true, contentSize: { width: 1111, height: 777 } });
  assert.equal(rec.noBootTab, true);
  assert.deepEqual(rec.win.contentSize, { width: 1111, height: 777 });
  assert.deepEqual(rec.chromeView.bounds, { x: 0, y: 0, width: 1111, height: 777 });
  assert.equal(h.windowOptions[0].frame, false);
});

test('packaged windows never receive the unpackaged automation renderer argument', () => {
  const h = createHarness({
    argv: ['--automation-dev'],
    isPackaged: true,
    isAutomationEnabled: () => true
  });
  h.factory.createWindow();
  assert.equal('additionalArguments' in h.viewOptions[0].webPreferences, false);
});

test('tracks focus and routes resize/maximize state only to the owning chrome', () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  rec.win.emit('focus');
  rec.win.contentBounds = { width: 1220, height: 810 };
  rec.win.emit('resize');
  rec.win.emit('maximize');
  rec.win.emit('unmaximize');

  assert.ok(h.log.includes(`focus:${rec.win.id}`));
  assert.deepEqual(rec.chromeView.bounds, { x: 0, y: 0, width: 1220, height: 810 });
  assert.deepEqual(h.chromeSends, [
    ['trigger-send-bounds', undefined],
    ['window-maximized-change', true],
    ['trigger-send-bounds', undefined],
    ['window-maximized-change', false],
    ['trigger-send-bounds', undefined]
  ]);
  // M14 F1 L1 (DD1): the fullscreen re-expand hook rides all THREE geometry
  // events — resize plus maximize/unmaximize (which can arrive without a
  // paired resize on some platforms) — and each call precedes that event's
  // trigger-send-bounds (the renderer's triggered send must land in an
  // already-re-expanded gate).
  assert.equal(h.log.filter((entry) => entry === `fs-resize:${rec.win.id}`).length, 3);
  const fsIdx = h.log.indexOf(`fs-resize:${rec.win.id}`);
  const sendIdx = h.log.indexOf('send:trigger-send-bounds');
  assert.ok(fsIdx !== -1 && fsIdx < sendIdx, 'resize re-expand precedes the triggered renderer send');
});

// ---------------------------------------------------------------------------
// Mission 20 Flight 2 Leg 1 (#216, DD12 H2/H3): the reactive chrome-blur
// reassert. The live spike traced the stranded-focus steal to the navigating
// GUEST asserting itself as the window's focused child view asynchronously,
// a few ms into a chrome-initiated navigation — well before did-fail-load, so
// a one-shot reassert issued from the tab-navigate handler would race the
// steal and lose. Reacting to the chrome's OWN `blur` instead catches it
// whenever it actually lands.
// ---------------------------------------------------------------------------

test('#216: chrome blur reasserts chrome focus while the active tab has a chrome-initiated navigation pending', () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  const guest = new h.FakeWebContentsView({});
  const wcId = guest.webContents.id;
  rec.tabViews.set(wcId, { view: guest, trusted: false, chromeNavPending: true });
  rec.activeTabWcId = wcId;
  h.log.length = 0;

  rec.chromeView.webContents.emit('blur');

  assert.ok(h.log.includes(`focus-wc:${rec.chromeView.webContents.id}`), 'chrome.focus() reasserted');
});

test('#216: chrome blur does NOT reassert when no chrome-initiated navigation is pending', () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  const guest = new h.FakeWebContentsView({});
  const wcId = guest.webContents.id;
  rec.tabViews.set(wcId, { view: guest, trusted: false, chromeNavPending: false });
  rec.activeTabWcId = wcId;
  h.log.length = 0;

  rec.chromeView.webContents.emit('blur');

  assert.equal(h.log.includes(`focus-wc:${rec.chromeView.webContents.id}`), false);
});

test("#216: chrome blur does NOT reassert for a BACKGROUND tab's pending navigation (only the active tab counts)", () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  const guest = new h.FakeWebContentsView({});
  const wcId = guest.webContents.id;
  rec.tabViews.set(wcId, { view: guest, trusted: false, chromeNavPending: true });
  rec.activeTabWcId = null; // nothing active — the pending tab is not foreground
  h.log.length = 0;

  rec.chromeView.webContents.emit('blur');

  assert.equal(h.log.includes(`focus-wc:${rec.chromeView.webContents.id}`), false);
});

test('#216: chrome blur does NOT reassert while a sheet menu is open (DD1 — the menu owns focus)', () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  const guest = new h.FakeWebContentsView({});
  const wcId = guest.webContents.id;
  rec.tabViews.set(wcId, { view: guest, trusted: false, chromeNavPending: true });
  rec.activeTabWcId = wcId;
  rec.sheet = { isMenuOpen: () => true };
  h.log.length = 0;

  rec.chromeView.webContents.emit('blur');

  assert.equal(h.log.includes(`focus-wc:${rec.chromeView.webContents.id}`), false);
});

test('#216: chrome blur does NOT reassert on a real app-switch (win.isFocused() false — never fight another application)', () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  const guest = new h.FakeWebContentsView({});
  const wcId = guest.webContents.id;
  rec.tabViews.set(wcId, { view: guest, trusted: false, chromeNavPending: true });
  rec.activeTabWcId = wcId;
  rec.win._focused = false;
  h.log.length = 0;

  rec.chromeView.webContents.emit('blur');

  assert.equal(h.log.includes(`focus-wc:${rec.chromeView.webContents.id}`), false);
});

test('close tears down overlays before capture/snapshot and destroys every guest afterward', () => {
  const h = createHarness({ settings: { get: () => true } });
  const rec = h.factory.createWindow();
  const guest = new h.FakeWebContentsView({});
  rec.tabViews.set(guest.webContents.id, { view: guest, trusted: false });
  h.log.length = 0;

  rec.win.emit('close');

  const ordered = [
    'find-teardown',
    'tearoff-teardown',
    'sheet-close:teardown',
    'sheet-teardown',
    'capture-tabs',
    'build-snapshot',
    'snapshot-write',
    `forget:${guest.webContents.id}`,
    `favicon-forget:${guest.webContents.id}`,
    `remove-view:${guest.webContents.id}`,
    `destroy-wc:${guest.webContents.id}`
  ];
  assert.deepEqual(
    h.log.filter((entry) => ordered.includes(entry)),
    ordered
  );
  assert.equal(rec.findOverlay, null);
  assert.equal(rec.tearoffOverlay, null);
  assert.equal(rec.sheet, null);
  assert.equal(rec.tabViews.size, 0);
  assert.equal(rec.activeTabWcId, null);
});

test('missing record during close still tears down every overlay', () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  h.records.delete(rec.win.id);
  h.log.length = 0;
  rec.win.emit('close');
  assert.deepEqual(h.log, ['find-teardown', 'tearoff-teardown', 'sheet-close:teardown', 'sheet-teardown']);
});

test('snapshot errors are isolated and do not abort guest destruction', () => {
  const h = createHarness({
    settings: { get: () => true },
    sessionStore: {
      write() {
        throw new Error('disk full');
      }
    }
  });
  const rec = h.factory.createWindow();
  const guest = new h.FakeWebContentsView({});
  rec.tabViews.set(guest.webContents.id, { view: guest, trusted: false });
  rec.win.emit('close');
  assert.equal(guest.webContents.isDestroyed(), true);
  assert.ok(h.log.some((entry) => entry.startsWith('error:[session-store]')));
});

test('closed handler uses only the captured primitive id and destroys chrome deferred', () => {
  const h = createHarness({ throwOnDestroyedRead: true });
  const rec = h.factory.createWindow();
  const id = rec.win.id;
  rec.win.emit('close');
  rec.win.destroyed = true;
  assert.doesNotThrow(() => rec.win.emit('closed'));
  assert.equal(h.registry.get(id), null);
  assert.equal(rec.chromeView.webContents.isDestroyed(), true);
});

// ---------------------------------------------------------------------------
// M14 F1 L2 (DD2) — auth pending-challenge store wiring.
// ---------------------------------------------------------------------------

function authWiredHarness() {
  const events = [];
  /** late-bound so the cancelForWindow ordering probe can read the harness log */
  let h = null;
  const authChallenges = {
    notifyWindowFocused: (record) => events.push(['focused', record.win.id]),
    notifySheetClosed: (record, menuType, reason) => events.push(['sheet-closed', record.win.id, menuType, reason]),
    cancelForWindow: (record) =>
      events.push([
        'cancel-window',
        record.win.id,
        // ordering probe: the sheet's 'teardown' close must NOT have run yet —
        // cancelForWindow empties the queue FIRST (load-bearing, leg AC).
        h.log.includes('sheet-close:teardown')
      ])
  };
  h = createHarness({ authChallenges });
  return { h, events };
}

test('window focus notifies the auth store (the blur-close re-present counterpart, M14 F1 L2)', () => {
  const { h, events } = authWiredHarness();
  const rec = h.factory.createWindow();
  rec.win.emit('focus');
  assert.deepEqual(events, [['focused', rec.win.id]]);
});

test('window close cancels the WHOLE auth queue BEFORE the sheet teardown close', () => {
  const { h, events } = authWiredHarness();
  const rec = h.factory.createWindow();
  rec.win.emit('close');
  const cancel = events.find((e) => e[0] === 'cancel-window');
  assert.ok(cancel, 'cancelForWindow ran');
  assert.equal(cancel[1], rec.win.id);
  assert.equal(cancel[2], false, "ran BEFORE the sheet's closeMenuOverlay('teardown')");
  assert.ok(h.log.includes('sheet-close:teardown'), 'the teardown close still runs after');
});

test('the manager onClosed dep threads to notifySheetClosed closing over the window record', () => {
  const { h, events } = authWiredHarness();
  const rec = h.factory.createWindow();
  const sheetDeps = h.managerDeps.sheet;
  assert.equal(typeof sheetDeps.onClosed, 'function', 'onClosed is threaded at the construction site');
  sheetDeps.onClosed({ menuType: 'auth-basic', reason: 'blur' });
  assert.deepEqual(events, [['sheet-closed', rec.win.id, 'auth-basic', 'blur']]);
});

test("the sheet onClosed drops THIS window's picker contexts for a dismissed vault-picker / vault-unlock, and for nothing else (Mission 23 Flight 1, vault-fill-trust)", () => {
  const dropped = [];
  const h = createHarness({ dropVaultPickerContexts: (wcIds) => dropped.push(wcIds) });
  const rec = h.factory.createWindow();
  rec.tabViews.set(101, {});
  rec.tabViews.set(102, {});
  const closed = h.managerDeps.sheet.onClosed;
  // Dismissals of the two picker menu types: every tab of the window.
  closed({ menuType: 'vault-picker', reason: 'escape' });
  closed({ menuType: 'vault-unlock', reason: 'outside-click' });
  closed({ menuType: 'vault-picker', reason: 'tab-switch' });
  assert.deepEqual(dropped, [
    [101, 102],
    [101, 102],
    [101, 102]
  ]);
  dropped.length = 0;
  // Not dismissals: a pick or a successful unlock (activated), a replacement (superseded), a lock.
  for (const reason of ['activated', 'superseded', 'vault-lock', 'toggle', 'input-empty', 'unknown'])
    closed({ menuType: 'vault-picker', reason });
  // Not the picker menu types: kebab, suggestions, auth, other vault sheets.
  for (const menuType of ['kebab', 'suggestions', 'auth-basic', 'vault-set', 'vault-stepup', 'downloads', null])
    closed({ menuType, reason: 'escape' });
  assert.deepEqual(dropped, []);
  // Optional dep: absent is tolerated.
  const bare = createHarness();
  bare.factory.createWindow();
  assert.doesNotThrow(() => bare.managerDeps.sheet.onClosed({ menuType: 'vault-picker', reason: 'escape' }));
});

test('absent authChallenges dep is tolerated on every hook (optional-chained)', () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  assert.doesNotThrow(() => {
    rec.win.emit('focus');
    h.managerDeps.sheet.onClosed({ menuType: 'kebab', reason: 'escape' });
    rec.win.emit('close');
  });
});

// ---------------------------------------------------------------------------
// M14 F2 L1 (DD1f) — popup close-with-owner ordering.
// ---------------------------------------------------------------------------

test('window close runs popupRegistry.closeAllForRecord AFTER the auth cancel (pinned first) and BEFORE sheet/overlay teardown', () => {
  const events = [];
  let h = null;
  const authChallenges = {
    notifyWindowFocused: () => {},
    notifySheetClosed: () => {},
    cancelForWindow: (record) => events.push(['cancel-window', record.win.id])
  };
  const popupRegistry = {
    closeAllForRecord: (record) =>
      events.push([
        'close-popups',
        record.win.id,
        // ordering probes: the window-wide auth cancel already ran (DD1f rides
        // BEHIND the unit-pinned cancelForWindow-first invariant), and no
        // overlay teardown has run yet.
        events.some((e) => e[0] === 'cancel-window'),
        h.log.includes('find-teardown') || h.log.includes('sheet-close:teardown')
      ])
  };
  h = createHarness({ authChallenges, popupRegistry });
  const rec = h.factory.createWindow();
  rec.win.emit('close');

  const closePopups = events.find((e) => e[0] === 'close-popups');
  assert.ok(closePopups, 'closeAllForRecord ran at window close');
  assert.equal(closePopups[1], rec.win.id);
  assert.equal(closePopups[2], true, 'auth cancelForWindow stays FIRST (unit-pinned invariant)');
  assert.equal(closePopups[3], false, 'popups close before any sheet/overlay teardown');
  assert.ok(h.log.includes('sheet-close:teardown'), 'the rest of the close path still runs');
});

test('absent popupRegistry dep is tolerated at window close (optional-chained)', () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  assert.doesNotThrow(() => rec.win.emit('close'));
});

// ---------------------------------------------------------------------------
// M17 F4 L3 (AC4, squawk 0051), RE-MODELED M18 F2 L4 (flight DD5) — window-close
// release of the window's vault suppression HOLDS. RE-MODELED AGAIN M18 F3 L3 (DD5
// ruling 4, DD6 ruling 5): the pending fresh-adopt ADMIN-KEY map this fake used to model
// is GONE (adopt no longer mints an admin pair — its recovery reveal now rides the SAME
// generalized reveal store the compromise flow already used, still purely holder-scoped
// here); the fake now models the OTHER thing window-close drops instead — this window's
// held MULTI-VAULT IMPORT record (the recon leak this leg closes). main.js itself cannot
// be require()'d under node:test (see test/helpers/source-scan.js's "NO TEST IN THIS REPO
// LOADS main.js"), so these tests exercise the window-factory close-handler wiring against
// a fake `releaseVaultHoldsForWindow` delegate modeling main.js's real contract — built
// over the REAL refcounted suppression holder (src/main/vault/autolock-suppression.js):
// drop this window's pending import record and release ALL of this window's holds; the
// store flag is holders > 0, so suppression stays up while ANY other window (either
// reveal reason — adopt or compromise) still holds a pending reveal.
// ---------------------------------------------------------------------------

const { createSuppressionHolder } = require('../../src/main/vault/autolock-suppression');

function vaultHoldsFake(initialHolds, initialImportChromeIds = []) {
  // The store's setAutoLockSuspended flag, driven by the REAL holder.
  const store = { suspendAutoLock: false };
  const holder = createSuppressionHolder({
    setSuspended: (on) => {
      store.suspendAutoLock = on;
    }
  });
  for (const [chromeId, reason] of initialHolds) {
    holder.acquire(chromeId, reason);
  }
  // Models pending-imports.js's per-chromeId held-record set (DD5 ruling 4) — orthogonal to
  // the holder above (DD5: "NO autolock suppression is ever acquired for a held bundle").
  const pendingImports = new Set(initialImportChromeIds);
  const calls = [];
  // Models main.js's releaseVaultHoldsForWindow byte-for-byte (M18 F3 L3 shape:
  // `_pendingVaultImports.clear(chromeId); _autolockSuppression.releaseWindow(chromeId);`).
  const releaseVaultHoldsForWindow = (chromeId) => {
    calls.push(chromeId);
    if (chromeId == null) return;
    pendingImports.delete(chromeId);
    holder.releaseWindow(chromeId);
  };
  return { holder, store, pendingImports, calls, releaseVaultHoldsForWindow };
}

test("window close releases the resolved chrome id's holds on the holder and un-suppresses once nothing remains held", () => {
  const fake = vaultHoldsFake([[900, 'adopt']], [900]);
  assert.equal(fake.store.suspendAutoLock, true, 'precondition: the adopt hold suspends autolock');
  const h = createHarness({
    releaseVaultHoldsForWindow: fake.releaseVaultHoldsForWindow,
    chromeForAttachment: (win) => (win ? { id: 900 } : null)
  });
  const rec = h.factory.createWindow();
  rec.win.emit('close');

  assert.deepEqual(fake.calls, [900], 'called with the resolved chrome id');
  assert.equal(fake.pendingImports.has(900), false, 'the held import record is dropped (DD5 ruling 4)');
  assert.equal(fake.holder.count(), 0, "the window's holds are released");
  assert.equal(fake.store.suspendAutoLock, false, 'holders > 0 is the flag — zero holders un-suspends');
});

test("window close leaves autolock suspended while another window holds a pending reveal — EITHER flow's (the DD5 cross-flow pin)", () => {
  // Window 900 holds an adopt reveal (+ an unrelated held import record); window 901 holds a
  // COMPROMISE reveal. Closing 900 releases only 900's hold — under the retired two-boolean
  // discipline this is exactly the case where whichever flow emptied first would have
  // un-suppressed while 901's dismiss-locked one-time display was still on screen.
  const fake = vaultHoldsFake(
    [
      [900, 'adopt'],
      [901, 'compromise']
    ],
    [900]
  );
  const h = createHarness({
    releaseVaultHoldsForWindow: fake.releaseVaultHoldsForWindow,
    chromeForAttachment: (win) => (win ? { id: 900 } : null)
  });
  const rec = h.factory.createWindow();
  rec.win.emit('close');

  assert.deepEqual(fake.calls, [900]);
  assert.equal(fake.pendingImports.has(900), false, "this window's held import record is dropped");
  assert.equal(fake.holder.isHeld(901, 'compromise'), true, "the other window's compromise hold is untouched");
  assert.equal(fake.store.suspendAutoLock, true, "suspension stays while another window's reveal is pending");
});

test('window close calls releaseVaultHoldsForWindow with undefined when the window resolves no chrome (no-op, per the real contract)', () => {
  const fake = vaultHoldsFake([[900, 'adopt']], [900]);
  const h = createHarness({
    releaseVaultHoldsForWindow: fake.releaseVaultHoldsForWindow,
    chromeForAttachment: () => null
  });
  const rec = h.factory.createWindow();
  rec.win.emit('close');

  assert.deepEqual(fake.calls, [undefined]);
  assert.equal(fake.pendingImports.size, 1, 'an unrelated window close never touches a record it does not own');
  assert.equal(fake.store.suspendAutoLock, true);
});

test('absent releaseVaultHoldsForWindow dep is tolerated at window close (optional-chained)', () => {
  const h = createHarness({ chromeForAttachment: (win) => (win ? { id: 900 } : null) });
  const rec = h.factory.createWindow();
  assert.doesNotThrow(() => rec.win.emit('close'));
});

// Sortie 03 AC4 (optional real-sheet pin): a sheet keyDown Ctrl+Shift+R, run
// through the REAL sheetAcceleratorAction, forwards chrome-shortcut-action
// { action: 'hard-reload' } to the owning chrome exactly once.
test('sheet keyDown Ctrl+Shift+R sends chrome-shortcut-action hard-reload once to the owning chrome (Sortie 03)', () => {
  const { sheetAcceleratorAction } = require('../../src/shared/sheet-accelerator');
  const h = createHarness({ sheetAcceleratorAction });
  h.factory.createWindow();
  const sheet = h.managerDeps.sheet.createSheetView();
  let prevented = 0;
  const event = { preventDefault: () => (prevented += 1) };
  h.chromeSends.length = 0;
  sheet.webContents.emit('before-input-event', event, {
    type: 'keyDown',
    key: 'R',
    control: true,
    meta: false,
    shift: true,
    alt: false
  });
  assert.equal(prevented, 1);
  assert.deepEqual(h.chromeSends, [['chrome-shortcut-action', { action: 'hard-reload' }]]);
});

// ---------------------------------------------------------------------------
// Sortie 06 Leg 1 (AC13 / AC16): the corner save prompt's construction, pause feeds and close order
// ---------------------------------------------------------------------------

const { createSavePromptManager } = require('../../src/main/save-prompt-manager');
const { computeSavePromptBounds } = require('../../src/main/save-prompt-geometry');

/** A recording stand-in for the manager (the window-factory contract only). */
function recordingPrompt(_deps, log) {
  return {
    close: (reason) => log.push(`prompt-close:${reason}`),
    teardown: () => log.push('prompt-teardown'),
    setWindowBlurred: (v) => log.push(`prompt-blur:${v}`),
    setSheetVisible: (v) => log.push(`prompt-sheet:${v}`),
    isVisible: () => false,
    getView: () => null
  };
}

test('Sortie 06: a window without createSavePromptManager still constructs (rec.savePrompt stays null)', () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  assert.equal(rec.savePrompt, null);
  assert.doesNotThrow(() => {
    rec.win.emit('blur');
    rec.win.emit('focus');
    rec.win.emit('close');
  });
});

test('Sortie 06 AC13: the prompt view is chrome-class: sandboxed, context-isolated, ONLY the save-prompt preload, transparent, lazy', () => {
  const h = createHarness({ createSavePromptManager: recordingPrompt, computeSavePromptBounds });
  const rec = h.factory.createWindow();
  assert.ok(rec.savePrompt, 'manager assigned onto the record');
  assert.equal(h.viewOptions.length, 1, 'only the chrome view exists - the prompt view is lazy');
  const view = h.managerDeps.savePrompt.createView();
  assert.deepEqual(view.opts.webPreferences, {
    preload: '/app/preload/save-prompt-preload.js',
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true
  });
  assert.equal(view.backgroundColor, '#00000000');
  assert.deepEqual(view.webContents.loadedFiles, ['/app/renderer/save-prompt.html']);
});

test('Sortie 06 AC13: window close tears the prompt down FIRST (before the auth cancel / vault holds / any capture drop), then teardown beside the other overlays, then nulls the slot', () => {
  const calls = [];
  const h = createHarness({
    createSavePromptManager: recordingPrompt,
    computeSavePromptBounds,
    authChallenges: {
      cancelForWindow: () => calls.push('auth-cancel'),
      notifyWindowFocused() {},
      notifySheetClosed() {}
    },
    releaseVaultHoldsForWindow: () => calls.push('release-vault-holds')
  });
  const rec = h.factory.createWindow();
  h.log.length = 0;
  rec.win.emit('close');
  const log = h.log;
  const iClose = log.indexOf('prompt-close:teardown');
  assert.equal(iClose, 0, 'the prompt close is the FIRST statement of the close handler');
  assert.deepEqual(calls, ['auth-cancel', 'release-vault-holds']);
  assert.ok(log.indexOf('prompt-teardown') > log.indexOf('tearoff-teardown'));
  assert.ok(log.indexOf('prompt-teardown') < log.indexOf('sheet-teardown'));
  assert.equal(rec.savePrompt, null);
});

test('Sortie 06 AC13: the chrome-recovery hook list carries closeSavePrompt, read at CALL time', () => {
  const recovered = [];
  const h = createHarness({ createSavePromptManager: recordingPrompt, computeSavePromptBounds });
  // swap in a spying chromeRecovery-compatible assertion through the real render-process-gone wiring
  const rec = h.factory.createWindow();
  assert.ok(rec.savePrompt);
  // the factory registered a render-process-gone listener whose hooks object carries closeSavePrompt
  const src = require('node:fs').readFileSync(require.resolve('../../src/main/window-factory'), 'utf8');
  assert.match(src, /closeSavePrompt:\s*\(\)\s*=>\s*record\.savePrompt\?\.close\('teardown'\)/);
  assert.deepEqual(recovered, []);
});

test('Sortie 06 AC16: windowBlur is EVENT-fed only - blur/minimize pause, focus/restore resume, initial value false (never seeded from isFocused)', () => {
  const h = createHarness({ createSavePromptManager, computeSavePromptBounds });
  const rec = h.factory.createWindow();
  // A window that REPORTS unfocused at creation must still start unpaused (WSLg isFocused is unreliable).
  rec.win._focused = false;
  const guest = new h.FakeWebContentsView({});
  guest.bounds = { x: 0, y: 100, width: 1000, height: 600 };
  rec.tabViews.set(guest.webContents.id, { view: guest, trusted: false });
  rec.activeTabWcId = guest.webContents.id;

  assert.deepEqual(
    rec.savePrompt.present({
      token: 1,
      captureId: 'c',
      wcId: guest.webContents.id,
      model: { origin: 'x', mode: 'save' }
    }),
    {
      presented: true
    }
  );
  assert.equal(rec.savePrompt.isPaused(), false, 'initial value is false regardless of win.isFocused()');

  rec.win.emit('blur');
  assert.equal(rec.savePrompt.isPaused(), true);
  rec.win.emit('focus');
  assert.equal(rec.savePrompt.isPaused(), false);
  rec.win.emit('minimize');
  assert.equal(rec.savePrompt.isPaused(), true);
  rec.win.emit('restore');
  assert.equal(rec.savePrompt.isPaused(), false);
  rec.win.emit('close'); // clears the manager's height fail-safe timer
});

test("Sortie 06 AC16: the sheet feeds the `sheet` pause input through the menu manager's onVisibilityChanged dep", () => {
  const h = createHarness({ createSavePromptManager, computeSavePromptBounds });
  const rec = h.factory.createWindow();
  rec.savePrompt.present({ token: 1, captureId: 'c', wcId: 1, model: { origin: 'x', mode: 'save' } });
  assert.equal(rec.savePrompt.isPaused(), false);
  h.managerDeps.sheet.onVisibilityChanged(true);
  assert.equal(rec.savePrompt.isPaused(), true);
  h.managerDeps.sheet.onVisibilityChanged(false);
  assert.equal(rec.savePrompt.isPaused(), false);
  rec.win.emit('close');
});

test("Sortie 06: the existing blur close of the sheet is untouched, and window A's blur never reaches window B's prompt", () => {
  const h = createHarness({ createSavePromptManager, computeSavePromptBounds });
  const a = h.factory.createWindow();
  const b = h.factory.createWindow();
  a.savePrompt.present({ token: 1, captureId: 'ca', wcId: 1, model: { origin: 'x', mode: 'save' } });
  b.savePrompt.present({ token: 2, captureId: 'cb', wcId: 2, model: { origin: 'x', mode: 'save' } });
  h.log.length = 0;
  a.win.emit('blur');
  assert.ok(h.log.includes('sheet-close:blur'));
  assert.equal(a.savePrompt.isPaused(), true);
  assert.equal(b.savePrompt.isPaused(), false);
  a.win.emit('close');
  b.win.emit('close');
});

// ---------------------------------------------------------------------------
// Sortie 06 Leg 3 (AC3 / R4 / R6 / R8): the prompt view's trusted before-input-event
// ---------------------------------------------------------------------------

function keyPrompt({ visible = true, canDismiss = true } = {}) {
  const calls = [];
  const factory = () => ({
    close: (reason) => calls.push(`close:${reason}`),
    teardown: () => {},
    setWindowBlurred: () => {},
    setSheetVisible: () => {},
    isVisible: () => visible,
    canDismissByKey: () => canDismiss,
    getView: () => null,
    calls
  });
  return { factory, calls };
}

function keyHarness(opts) {
  const kp = keyPrompt(opts);
  const h = createHarness({ createSavePromptManager: kp.factory, computeSavePromptBounds });
  const rec = h.factory.createWindow();
  const view = h.managerDeps.savePrompt.createView();
  const press = (input) => {
    const event = {
      prevented: false,
      preventDefault() {
        this.prevented = true;
      }
    };
    view.webContents.emit('before-input-event', event, { type: 'keyDown', ...input });
    return event;
  };
  return { h, rec, view, press, calls: kp.calls };
}

test('Leg 3 AC3: F6 in the prompt -> chrome focus THEN focus-address (focus-then-send); preventDefault', () => {
  const { h, rec, press } = keyHarness();
  const n = h.log.length;
  const ev = press({ key: 'F6' });
  assert.equal(ev.prevented, true);
  const tail = h.log.slice(n);
  assert.deepEqual(tail, [`focus-wc:${rec.chromeView.webContents.id}`, 'send:chrome-shortcut-action']);
  assert.deepEqual(h.chromeSends.at(-1), ['chrome-shortcut-action', { action: 'focus-address' }]);
});

test('Leg 3 AC3: F6 auto-repeat is swallowed without a second focus/send', () => {
  const { h, press } = keyHarness();
  const before = h.chromeSends.length;
  const ev = press({ key: 'F6', isAutoRepeat: true });
  assert.equal(ev.prevented, true);
  assert.equal(h.chromeSends.length, before);
});

function addActiveGuest(rec, id, extra = {}) {
  const wc = {
    id,
    focused: false,
    isDestroyed: () => false,
    focus() {
      this.focused = true;
    }
  };
  rec.tabViews.set(id, { view: { webContents: wc }, ...extra });
  rec.activeTabWcId = id;
  return wc;
}

test('Leg 3 AC3: Shift+F6 focuses the active guest through the shared predicate', () => {
  const { h, rec, press } = keyHarness();
  const guest = addActiveGuest(rec, 901);
  const before = h.chromeSends.length;
  const ev = press({ key: 'F6', shift: true });
  assert.equal(ev.prevented, true);
  assert.equal(guest.focused, true);
  assert.equal(h.chromeSends.length, before, 'no chrome send');
});

test('Leg 3 R6: Shift+F6 into a taken-over (or absent) guest falls back to chrome focus + focus-content', () => {
  const { h, rec, press } = keyHarness();
  const guest = addActiveGuest(rec, 902, { loadFailure: { code: -105 } });
  press({ key: 'F6', shift: true });
  assert.equal(guest.focused, false);
  assert.equal(rec.chromeView.webContents.focused, true);
  assert.deepEqual(h.chromeSends.at(-1), ['chrome-shortcut-action', { action: 'focus-content' }]);
});

test('Leg 3 AC3/R4: Escape dismisses an interactive offer; an uninteractive prompt swallows it with no close', () => {
  const a = keyHarness();
  const ev = a.press({ key: 'Escape' });
  assert.equal(ev.prevented, true);
  assert.deepEqual(a.calls, ['close:dismissed']);
  const b = keyHarness({ canDismiss: false });
  assert.equal(b.press({ key: 'Escape' }).prevented, true);
  assert.deepEqual(b.calls, []);
});

test('Leg 3 AC3/R4: Tab, Enter, modified F6/Escape and keyUp are NOT intercepted', () => {
  const { press, calls, h } = keyHarness();
  const before = h.chromeSends.length;
  for (const input of [
    { key: 'Tab' },
    { key: 'Tab', shift: true },
    { key: 'Enter' },
    { key: 'F6', control: true },
    { key: 'Escape', alt: true }
  ]) {
    assert.equal(press(input).prevented, false, JSON.stringify(input));
  }
  assert.equal(h.chromeSends.length, before);
  assert.deepEqual(calls, []);
});

test('Leg 3 R4: once the prompt is closed (not visible) F6 and Escape reach the page untouched', () => {
  const { press, calls, h } = keyHarness({ visible: false });
  const before = h.chromeSends.length;
  assert.equal(press({ key: 'Escape' }).prevented, false);
  assert.equal(press({ key: 'F6' }).prevented, false);
  assert.equal(h.chromeSends.length, before);
  assert.deepEqual(calls, []);
});

test("Leg 3: two windows - window A's prompt keys act on A's record only", () => {
  const kp = keyPrompt();
  const h = createHarness({ createSavePromptManager: kp.factory, computeSavePromptBounds });
  const recA = h.factory.createWindow();
  const viewA = h.managerDeps.savePrompt.createView();
  const recB = h.factory.createWindow();
  addActiveGuest(recB, 903);
  const guestA = addActiveGuest(recA, 904);
  viewA.webContents.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: 'F6', shift: true });
  assert.equal(guestA.focused, true);
  assert.equal(recB.tabViews.get(903).view.webContents.focused, false);
});

test('HAT 8 fix 2: a sheet hide hands the keyboard to the chrome when the active guest is taken over and nothing holds it', () => {
  const h = createHarness();
  const rec = h.factory.createWindow();
  const guest = new h.FakeWebContentsView({});
  const wcId = guest.webContents.id;
  rec.tabViews.set(wcId, { view: guest, trusted: false, loadFailure: { code: -123 } });
  rec.activeTabWcId = wcId;
  rec.win.isFocused = () => true;
  h.log.length = 0;

  h.managerDeps.sheet.onVisibilityChanged(true);
  assert.equal(h.log.includes(`focus-wc:${rec.chromeView.webContents.id}`), false, 'showing the sheet moves nothing');
  h.managerDeps.sheet.onVisibilityChanged(false);
  assert.ok(h.log.includes(`focus-wc:${rec.chromeView.webContents.id}`), 'hiding it reclaims for the chrome');
});
