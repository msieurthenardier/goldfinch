'use strict';

const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  registerTabIpc,
  queueChromeSend,
  createSendOrQueue,
  pushTabStateFor
} = require('../../src/main/register-tab-ipc');
const { eventFrom, makeTestGate } = require('../helpers/ipc-gate-fixture');
const { createLocalPdfStore } = require('../../src/main/local-pdf-store');
const { createPartitionInUse } = require('../../src/main/partition-in-use');

class FakeIpc {
  constructor() {
    this.handles = new Map();
    this.listeners = new Map();
  }
  handle(channel, fn) {
    this.handles.set(channel, fn);
  }
  on(channel, fn) {
    this.listeners.set(channel, fn);
  }
  invoke(channel, sender, ...args) {
    return this.handles.get(channel)(eventFrom(sender), ...args);
  }
  send(channel, sender, ...args) {
    // A guest sender (it has a `mainFrame`) sends from that main frame; the chrome has none.
    const extra =
      sender && sender.mainFrame
        ? { senderFrame: { frameTreeNodeId: sender.mainFrame.frameTreeNodeId, origin: 'https://page.test' } }
        : {};
    return this.listeners.get(channel)(eventFrom(sender, extra), ...args);
  }
}

class FakeContents extends EventEmitter {
  constructor(id, log) {
    super();
    this.id = id;
    this.log = log;
    this.mainFrame = { frameTreeNodeId: 1 };
    // Mission 26 Flight 2: a session with a recording `protocol`, for the local-PDF handler install.
    const handled = new Map();
    this.session = {
      fakeSessionFor: id,
      protocol: {
        handled,
        isProtocolHandled: (scheme) => handled.has(scheme),
        handle: (scheme, fn) => {
          if (handled.has(scheme)) throw new Error('already handled');
          handled.set(scheme, fn);
        }
      }
    };
    this.destroyed = false;
    this.focused = false;
    this.url = `https://tab-${id}.test/`;
    // Mission 20 Flight 3 Leg 2: default history length 1 (the common "has
    // committed something" case) — a test exercising the empty-history reload
    // fallback overrides this directly (`wc.navigationHistory._length = 0`).
    this._historyLength = 1;
    this.isDevToolsOpened = () => false;
    this.navigationHistory = {
      getAllEntries: () => [{ url: this.url }],
      getActiveIndex: () => 0,
      length: () => this._historyLength,
      restore: (value) => {
        log.push(['restore', id, value]);
        return Promise.resolve();
      },
      canGoBack: () => true,
      canGoForward: () => false,
      goBack: () => {
        this.log.push(['back', this.id]);
      },
      goForward: () => {
        this.log.push(['forward', this.id]);
      }
    };
  }
  isDestroyed() {
    return this.destroyed;
  }
  destroy() {
    this.destroyed = true;
    this.log.push(['destroy', this.id]);
  }
  getURL() {
    return this.url;
  }
  getTitle() {
    return `Tab ${this.id}`;
  }
  isFocused() {
    return this.focused;
  }
  focus() {
    this.log.push(['focus-wc', this.id]);
  }
  send(channel, payload) {
    this.log.push(['send', this.id, channel, payload]);
  }
  loadURL(url) {
    this.log.push(['load', this.id, url]);
    return Promise.resolve();
  }
  reload() {
    this.log.push(['reload', this.id]);
  }
  reloadIgnoringCache() {
    this.log.push(['reload-ignoring-cache', this.id]);
  }
  stop() {
    this.log.push(['stop', this.id]);
  }
  forcefullyCrashRenderer() {
    this.log.push(['force-crash', this.id]);
  }
  findInPage(text, options) {
    this.log.push(['find', this.id, text, options]);
  }
  stopFindInPage(action) {
    this.log.push(['stop-find', this.id, action]);
  }
  setWebRTCIPHandlingPolicy(policy) {
    this.log.push(['webrtc-policy', this.id, policy]);
  }
}

class FakeView {
  constructor(opts, log, id) {
    this.opts = opts;
    this.log = log;
    this.webContents = new FakeContents(id, log);
    this.bounds = { x: 0, y: 80, width: 1000, height: 700 };
    this.visible = false;
  }
  setBounds(bounds) {
    this.bounds = { ...bounds };
    this.log.push(['bounds', this.webContents.id, bounds]);
  }
  getBounds() {
    return { ...this.bounds };
  }
  setVisible(value) {
    this.visible = value;
    this.log.push(['visible', this.webContents.id, value]);
  }
}

function setup(extraDeps = {}) {
  const ipcMain = new FakeIpc();
  const log = [];
  const records = [];
  let nextWcId = 100;
  const registry = {
    records: () => records,
    get: (id) => records.find((record) => record.win.id === id) || null,
    getWindowForChrome: (sender) => records.find((record) => record.chromeView.webContents === sender) || null,
    getWindowForGuest: (wcId) => records.find((record) => record.tabViews.has(wcId)) || null,
    // M15 F3 Leg 4: routing class 3 (owner-resolved per-tab push) — the real
    // registry's getChromeForTab is exactly this, resolved at event time.
    getChromeForTab: (wcId) => {
      const rec = records.find((record) => record.tabViews.has(wcId));
      return rec ? rec.chromeView.webContents : null;
    },
    noteFocus: (id) => log.push(['focus-window', id])
  };
  function makeRecord(id) {
    const chrome = new FakeContents(id * 10, log);
    const record = {
      win: {
        id,
        destroyed: false,
        closed: false,
        contentView: {
          addChildView: (view) => log.push(['add-view', id, view.webContents.id]),
          removeChildView: (view) => log.push(['remove-view', id, view.webContents.id])
        },
        getContentBounds: () => ({ width: 1200, height: 800 }),
        isDestroyed() {
          return this.destroyed;
        },
        focus: () => log.push(['raise', id]),
        close() {
          this.closed = true;
          log.push(['close-window', id]);
        }
      },
      chromeView: { webContents: chrome },
      tabViews: new Map(),
      activeTabWcId: null,
      noBootTab: false,
      bootConfigServed: true,
      pendingChromeSends: [],
      dragWcId: null,
      bookmarkDragActive: false, // M15 F3 Leg 4 — the bookmark drag's OWN slot
      htmlFullscreen: null,
      findOverlay: {
        isSessionActive: () => false,
        getSessionTabWcId: () => null,
        closeSession: () => log.push(['close-find', id]),
        hide: () => log.push(['hide-find', id]),
        show: () => log.push(['show-find', id]),
        syncBounds: () => log.push(['sync-find', id])
      },
      sheet: {
        closeMenuOverlay: (reason) => log.push(['close-menu', id, reason]),
        syncBounds: () => log.push(['sync-menu', id]),
        isMenuOpen: () => false,
        show: () => log.push(['show-menu', id])
      },
      tearoffOverlay: { isVisible: () => false, show: () => log.push(['show-tearoff', id]) },
      // Sortie 06 Leg 1: recording corner-save-prompt fake. `promptWcId` is the tab whose
      // capture the prompt currently SHOWS (null = no prompt); `promptVisible` gates the
      // re-raise. The real manager's semantics are pinned by save-prompt-manager.test.js.
      promptWcId: null,
      promptVisible: false,
      savePrompt: {
        currentWcId: () => record.promptWcId,
        close: (reason) => {
          log.push(['close-prompt', id, reason]);
          record.promptWcId = null;
          record.promptVisible = false;
        },
        isVisible: () => record.promptVisible,
        syncBounds: () => log.push(['sync-prompt', id]),
        show: () => {
          if (record.promptVisible) log.push(['show-prompt', id]);
        }
      }
    };
    records.push(record);
    return record;
  }
  function addTab(record, wcId = nextWcId++, trusted = false) {
    const view = new FakeView({}, log, wcId);
    record.tabViews.set(wcId, {
      view,
      partition: trusted ? 'goldfinch-internal' : 'persist:jar-a',
      trusted,
      active: false
    });
    return view;
  }
  const webContents = {
    fromId: (id) =>
      records.flatMap((r) => [...r.tabViews.values()]).find((e) => e.view.webContents.id === id)?.view.webContents ||
      null
  };
  const timers = [];
  const closed = [];
  const history = [];
  const faviconForgotten = [];
  const views = [];
  class WebContentsView {
    constructor(opts) {
      const view = new FakeView(opts, log, nextWcId++);
      views.push(view);
      return view;
    }
  }
  let nextWindowId = 50;
  // M14 F1 L1: fullscreen module FAKE mirroring the real contract's mutations
  // (mode clear on forceExit + restore of savedBounds; pending stash on
  // handleRendererBounds) — this suite asserts register-tab-ipc's CALL POINTS;
  // the real mode logic is pinned by html-fullscreen.test.js.
  const htmlFullscreen = {
    forceExit: (record) => {
      log.push(['force-exit', record.win.id, record.htmlFullscreen ? record.htmlFullscreen.wcId : null]);
      const mode = record.htmlFullscreen;
      record.htmlFullscreen = null;
      if (!mode) return;
      const entry = record.tabViews.get(mode.wcId);
      if (entry && !entry.view.webContents.isDestroyed()) entry.view.setBounds(mode.savedBounds);
    },
    handleRendererBounds: (record, wcId, rounded) => {
      if (record.htmlFullscreen && record.htmlFullscreen.wcId === wcId) {
        record.htmlFullscreen.pendingBounds = rounded;
        log.push(['defer-bounds', wcId]);
        return true;
      }
      return false;
    }
  };
  // M14 F1 L2: auth pending-challenge store FAKE — this suite asserts
  // register-tab-ipc's CALL POINTS; the real lifecycle is pinned by
  // auth-challenges.test.js.
  const authCalls = [];
  const authChallenges = {
    cancelForTab: (wcId, reason) => authCalls.push(['cancel-tab', wcId, reason]),
    notifyTabActivated: (record, wcId) => authCalls.push(['notify-activated', record.win.id, wcId])
  };
  // M14 F2 L1 (step 3b): popup registry FAKE — this suite asserts the move
  // core's re-key CALL POINT; the real re-key semantics are pinned by
  // popup-registry.test.js. L2: listForRecord backs the cancel-on-rekey walk —
  // a test seeds popupEntries with { popupWcId, openerWcId, openerRecord }.
  const popupRekeys = [];
  const popupEntries = [];
  const popupRegistry = {
    rekeyForRecord: (wcId, record) => {
      popupRekeys.push([wcId, record.win.id]);
      // Mirror the real registry: re-keyed entries now belong to the destination.
      for (const e of popupEntries) if (e.openerWcId === wcId) e.openerRecord = record;
    },
    listForRecord: (record) => popupEntries.filter((e) => e.openerRecord === record)
  };
  const deps = {
    ipcMain,
    gate: makeTestGate({ ipcMain, registry }),
    WebContentsView,
    internalPreloadPath: '/preload/internal.js',
    webPreloadPath: '/preload/web.js',
    INTERNAL_PARTITION: 'goldfinch-internal',
    registry,
    htmlFullscreen,
    authChallenges,
    wireGuestContents: (wc) => log.push(['wire-guest', wc.id]),
    wireTabViewEvents: (_view, id, partition) => log.push(['wire-tab', id, partition]),
    captureClosedTabEntry: ({ tabEntry, stripIndex, windowId }) => ({
      url: tabEntry.view.webContents.url,
      title: 'x',
      jarId: 'jar-a',
      stripIndex,
      windowId,
      navEntries: [],
      navIndex: 0
    }),
    jars: { list: () => [{ id: 'jar-a', partition: 'persist:jar-a' }] },
    APPEND_SENTINEL: -1,
    closedTabStack: { push: (entry) => closed.push(entry), pop: () => closed.pop() || null, size: () => closed.length },
    broadcastClosedTabStackChanged: () => log.push(['broadcast-stack']),
    getHistoryRecorder: () => ({ forgetTab: (id) => history.push(id) }),
    faviconFetcher: { forget: (id) => faviconForgotten.push(id) },
    isSafeTabUrl: (url) => url.startsWith('https://'),
    isInternalPageUrl: (url) => url.startsWith('goldfinch://'),
    reopenStripIndex: (entry, winId) => (entry.windowId === winId ? entry.stripIndex : -1),
    webContents,
    isInternalContents: (wc) => wc.internal === true,
    buildMoveTargets: (all, source) =>
      all.filter((record) => record !== source).map((record) => ({ windowId: record.win.id })),
    createWindow: () => makeRecord(nextWindowId++),
    validateMoveTabPayload: (payload) => (payload && typeof payload.wcId === 'number' ? payload : null),
    buildAdoptPayload: (payload, wc) => ({ ...payload, url: wc.getURL(), title: wc.getTitle() }),
    broadcastMoveTargetsChanged: () => log.push(['broadcast-targets']),
    getTabContents: (id) => webContents.fromId(id),
    popupRegistry,
    // Mission 27 F1: the REAL one predicate over this fixture's registry and popup fake.
    isPartitionInUse: createPartitionInUse({ registry, popupRegistry }),
    // Leg `downloads`: records which partition a tab's session belongs to.
    noteSessionPartition: (ses, partition) => log.push(['note-partition', ses, partition]),
    // Sortie 06 Leg 1: lazy vault-human getter - records the capture drops.
    vaultHuman: () => ({ dropCapturesForTab: (wcId) => log.push(['drop-captures', wcId]) }),
    schedule: (fn, ms) => {
      const token = { fn, ms };
      timers.push(token);
      return token;
    },
    cancelScheduled: (token) => {
      const i = timers.indexOf(token);
      if (i >= 0) timers.splice(i, 1);
    },
    logger: { warn() {}, error() {} },
    ...extraDeps
  };
  registerTabIpc(deps);
  return {
    ipcMain,
    log,
    records,
    registry,
    makeRecord,
    addTab,
    views,
    timers,
    closed,
    history,
    faviconForgotten,
    authCalls,
    popupRekeys,
    popupEntries
  };
}

test('registers the complete tab/move channel set exactly once', () => {
  const h = setup();
  assert.deepEqual(
    [...h.ipcMain.handles.keys()].sort(),
    [
      'closed-tab-stack-size',
      'move-targets',
      'tab-adopt-by-drop',
      // Mission 20 Flight 2 Leg 4 (DD9): the cert-viewer card's read-only summary.
      'tab-certificate-get',
      'tab-create',
      // M17 F1 L1 (DD2/DD4): the F6 chrome→content focus-entry gesture's handle.
      'tab-focus-guest',
      'tab-history-snapshot',
      'tab-move-to-new-window',
      'tab-move-to-window',
      'tab-reopen',
      'tab-tear-off'
    ].sort()
  );
  assert.deepEqual(
    [...h.ipcMain.listeners.keys()].sort(),
    [
      // M15 F3 Leg 4: the bookmark-drag bookend (chrome-sender) + the guest's bare
      // drop signal (guest-sender) — three new one-way channels.
      'bookmark-drag-ended',
      'bookmark-drag-started',
      'guest-bookmark-drop',
      'tab-close',
      'tab-drag-ended',
      'tab-drag-started',
      'tab-find',
      'tab-hide',
      'tab-navigate',
      'tab-set-active',
      'tab-set-bounds'
    ].sort()
  );
});

// ---------------------------------------------------------------------------
// tab-focus-guest (M17 Flight 1 Leg 1, DD2/DD4/AC4): the F6 focus-entry
// bridge. Sender-validated, no wcId payload — focuses ONLY the sender
// window's OWN active tab.
// ---------------------------------------------------------------------------

test("tab-focus-guest: focuses the sender window's active tab guest", async () => {
  const h = setup();
  const record = h.makeRecord(1);
  const view = h.addTab(record, 101);
  record.activeTabWcId = 101;
  const ok = await h.ipcMain.invoke('tab-focus-guest', record.chromeView.webContents);
  assert.equal(ok, true);
  assert.deepEqual(
    h.log.filter((e) => e[0] === 'focus-wc'),
    [['focus-wc', 101]]
  );
  assert.equal(view.webContents.id, 101);
});

// Sortie 11 DD4: the optional edge argument. Only the exact strings 'first' / 'last' ask the guest to
// focus its own edge element (`tab-focus-edge`); anything else is F6's plain focus.
for (const edge of ['first', 'last']) {
  test(`tab-focus-guest: edge '${edge}' focuses the guest then sends tab-focus-edge to it`, async () => {
    const h = setup();
    const record = h.makeRecord(1);
    h.addTab(record, 101);
    record.activeTabWcId = 101;
    const ok = await h.ipcMain.invoke('tab-focus-guest', record.chromeView.webContents, edge);
    assert.equal(ok, true);
    assert.deepEqual(
      h.log.filter((e) => e[0] === 'focus-wc' || (e[0] === 'send' && e[2] === 'tab-focus-edge')),
      [
        ['focus-wc', 101],
        ['send', 101, 'tab-focus-edge', { edge }]
      ]
    );
  });
}

for (const [label, arg] of [
  ['an array', ['first']],
  ['an object', { edge: 'first' }],
  ['a number', 1],
  ['an unknown string', 'middle'],
  ['nothing', undefined]
]) {
  test(`tab-focus-guest: ${label} as the edge is a plain focus, no tab-focus-edge`, async () => {
    const h = setup();
    const record = h.makeRecord(1);
    h.addTab(record, 101);
    record.activeTabWcId = 101;
    const ok = await h.ipcMain.invoke('tab-focus-guest', record.chromeView.webContents, arg);
    assert.equal(ok, true);
    assert.deepEqual(
      h.log.filter((e) => e[0] === 'focus-wc'),
      [['focus-wc', 101]]
    );
    assert.deepEqual(
      h.log.filter((e) => e[0] === 'send' && e[2] === 'tab-focus-edge'),
      []
    );
  });
}

test('tab-focus-guest: a taken-over active tab refuses an edge request and sends nothing', async () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  record.tabViews.get(101).loadFailure = { code: -105, name: 'ERR_X', url: 'https://example.test/a' };
  record.activeTabWcId = 101;
  const ok = await h.ipcMain.invoke('tab-focus-guest', record.chromeView.webContents, 'first');
  assert.equal(ok, false);
  assert.deepEqual(
    h.log.filter((e) => e[0] === 'focus-wc' || e[0] === 'send'),
    []
  );
});

test('tab-focus-guest: no active tab on the sender window refuses (no focus call)', async () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  record.activeTabWcId = null;
  const ok = await h.ipcMain.invoke('tab-focus-guest', record.chromeView.webContents);
  assert.equal(ok, false);
  assert.deepEqual(
    h.log.filter((e) => e[0] === 'focus-wc'),
    []
  );
});

test('tab-focus-guest: activeTabWcId pointing at an unknown/stale tab refuses', async () => {
  const h = setup();
  const record = h.makeRecord(1);
  record.activeTabWcId = 999; // no matching tabViews entry
  const ok = await h.ipcMain.invoke('tab-focus-guest', record.chromeView.webContents);
  assert.equal(ok, false);
});

test('tab-focus-guest: a non-chrome sender is refused', async () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  record.activeTabWcId = 101;
  const ok = await h.ipcMain.invoke('tab-focus-guest', {}); // no chrome record owns this sender
  assert.equal(ok, false);
  assert.deepEqual(
    h.log.filter((e) => e[0] === 'focus-wc'),
    []
  );
});

test("tab-focus-guest: window A's active tab is unaffected by window B — never cross-window", async () => {
  const h = setup();
  const a = h.makeRecord(1);
  const b = h.makeRecord(2);
  h.addTab(a, 101);
  h.addTab(b, 201);
  a.activeTabWcId = 101;
  b.activeTabWcId = 201;
  const ok = await h.ipcMain.invoke('tab-focus-guest', b.chromeView.webContents);
  assert.equal(ok, true);
  assert.deepEqual(
    h.log.filter((e) => e[0] === 'focus-wc'),
    [['focus-wc', 201]],
    "only window B's own active tab (201) is focused, never window A's (101)"
  );
});

test('tab-create preserves trusted/untrusted construction and wires before navigation', async () => {
  const h = setup();
  const source = h.makeRecord(1);
  const webId = await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'https://example.test/',
    partition: 'persist:jar-a',
    trusted: false
  });
  assert.equal(source.tabViews.has(webId), true);
  assert.equal(h.views[0].opts.webPreferences.contextIsolation, false);
  // DD7 (M12 F1 Leg 4) / F2 DD4 security invariant: the WEB guest runs with
  // nodeIntegration off AND sandbox on — nodeIntegration:false denies page JS
  // an ipcRenderer (it cannot register a rogue 'vault-fill' listener to spoof
  // credential fills); sandbox:true additionally contains a hostile page's
  // V8/Blink RCE inside the OS-level Chromium sandbox instead of letting it
  // execute with full user-account privileges. contextIsolation stays false
  // (farbling needs the page main world) — the sandbox restricts the
  // preload's Node surface, not world isolation.
  assert.equal(h.views[0].opts.webPreferences.nodeIntegration, false);
  assert.equal(h.views[0].opts.webPreferences.sandbox, true);
  assert.equal(h.views[0].opts.webPreferences.preload, '/preload/web.js');
  // M14 F1 L4 (DD5): the WEB branch enables the plugin process (inline PDF
  // viewer) — with sandbox retained (asserted above). The internal branch must
  // NOT gain the key (deepEqual below is the structural pin; the explicit
  // assertion documents the invariant).
  assert.equal(h.views[0].opts.webPreferences.plugins, true);
  // Squawk 0118 / #168: Chrome-desktop autoplay parity on web guests.
  assert.equal(h.views[0].opts.webPreferences.autoplayPolicy, 'document-user-activation-required');
  assert.ok(h.log.findIndex((x) => x[0] === 'wire-tab') < h.log.findIndex((x) => x[0] === 'load'));

  await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'goldfinch://settings',
    partition: 'ignored',
    trusted: true
  });
  assert.deepEqual(h.views[1].opts.webPreferences, {
    preload: '/preload/internal.js',
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    partition: 'goldfinch-internal',
    spellcheck: false
  });
  assert.equal(
    'plugins' in h.views[1].opts.webPreferences,
    false,
    'internal branch webPreferences must not carry a plugins key (DD5 scopes the relaxation to web guests)'
  );
  assert.equal(
    'autoplayPolicy' in h.views[1].opts.webPreferences,
    false,
    'internal branch webPreferences must not carry an autoplayPolicy key (squawk 0118 scopes it to web guests)'
  );
});

// Mission 23 Flight 1 (`ipc-gate-complete`, 22c): `tab-create` validates its arguments BEFORE any
// webPreferences are chosen. A refused create returns null and constructs NO view.
test('tab-create refuses bad arguments with null and constructs no view (22c matrix)', async () => {
  const h = setup();
  const source = h.makeRecord(1);
  const chrome = source.chromeView.webContents;
  const entry = (url) => ({ url, title: 't' });
  const refused = [
    ['trusted + a web URL', { url: 'https://example.test/', partition: 'persist:jar-a', trusted: true }],
    ['untrusted + goldfinch://', { url: 'goldfinch://settings', partition: 'persist:jar-a', trusted: false }],
    ['untrusted + file:', { url: 'file:///etc/passwd', partition: 'persist:jar-a', trusted: false }],
    ['untrusted + an unknown partition', { url: 'https://example.test/', partition: 'persist:nope', trusted: false }],
    [
      'untrusted + the internal partition',
      { url: 'https://example.test/', partition: 'goldfinch-internal', trusted: false }
    ],
    ['untrusted + a malformed burner name', { url: 'https://example.test/', partition: 'burner:abc', trusted: false }],
    ['untrusted + no partition', { url: 'https://example.test/', trusted: false }],
    ['trusted: "yes" (a truthy string)', { url: 'goldfinch://settings', partition: 'x', trusted: 'yes' }],
    ['trusted: 1', { url: 'goldfinch://settings', partition: 'x', trusted: 1 }],
    ['trusted absent', { url: 'https://example.test/', partition: 'persist:jar-a' }],
    ['no url', { partition: 'persist:jar-a', trusted: false }],
    ['a null url', { url: null, partition: 'persist:jar-a', trusted: false }],
    ['a non-string url', { url: 5, partition: 'persist:jar-a', trusted: false }],
    ['a null payload', null],
    ['a non-object payload', 'https://example.test/'],
    [
      'an out-of-range restore index',
      {
        url: 'https://example.test/',
        partition: 'persist:jar-a',
        trusted: false,
        restoreHistory: { entries: [entry('https://a.test/')], index: 1 }
      }
    ],
    [
      'a negative restore index',
      {
        url: 'https://example.test/',
        partition: 'persist:jar-a',
        trusted: false,
        restoreHistory: { entries: [entry('https://a.test/')], index: -1 }
      }
    ],
    [
      'a fractional restore index',
      {
        url: 'https://example.test/',
        partition: 'persist:jar-a',
        trusted: false,
        restoreHistory: { entries: [entry('https://a.test/')], index: 0.5 }
      }
    ],
    [
      'a restore with too many entries',
      {
        url: 'https://example.test/',
        partition: 'persist:jar-a',
        trusted: false,
        restoreHistory: { entries: Array.from({ length: 201 }, () => entry('https://a.test/')), index: 0 }
      }
    ],
    [
      'an empty restore',
      {
        url: 'https://example.test/',
        partition: 'persist:jar-a',
        trusted: false,
        restoreHistory: { entries: [], index: 0 }
      }
    ],
    [
      'a restore on a trusted tab',
      { url: 'goldfinch://settings', trusted: true, restoreHistory: { entries: [entry('https://a.test/')], index: 0 } }
    ],
    [
      'a non-object restore',
      { url: 'https://example.test/', partition: 'persist:jar-a', trusted: false, restoreHistory: 'x' }
    ]
  ];
  for (const [label, payload] of refused) {
    const res = await h.ipcMain.invoke('tab-create', chrome, payload);
    assert.equal(res, null, `${label} must be refused with null`);
  }
  assert.equal(h.views.length, 0, 'no WebContentsView was constructed by any refused create');
  assert.equal(source.tabViews.size, 0, 'no tab was registered');
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'add-view' || x[0] === 'wire-guest' || x[0] === 'load' || x[0] === 'restore'),
    [],
    'nothing was attached, wired or navigated'
  );
});

test('tab-create still constructs on every legitimate path: new tab, container tab, burner, internal page, restore with history, default-jar external URL', async () => {
  const h = setup();
  const source = h.makeRecord(1);
  const chrome = source.chromeView.webContents;
  const ok = [
    { url: 'https://example.test/', partition: 'persist:jar-a', trusted: false },
    { url: 'https://example.test/', partition: 'burner:123456789', trusted: false },
    { url: 'goldfinch://settings', partition: 'ignored', trusted: true },
    {
      url: 'https://example.test/b',
      partition: 'persist:jar-a',
      trusted: false,
      restoreHistory: { entries: [{ url: 'https://a.test/' }, { url: 'https://example.test/b' }], index: 1, title: 'T' }
    }
  ];
  const ids = [];
  for (const payload of ok) ids.push(await h.ipcMain.invoke('tab-create', chrome, payload));
  assert.equal(h.views.length, ok.length);
  for (const id of ids) assert.equal(typeof id, 'number');
  assert.equal(source.tabViews.size, ok.length);
  const restore = h.log.find((x) => x[0] === 'restore');
  assert.deepEqual(restore[2], { entries: [{ url: 'https://a.test/' }, { url: 'https://example.test/b' }], index: 1 });
  // A create from a non-chrome sender is refused by the gate (null) and constructs nothing either.
  const fromPage = await h.ipcMain.invoke(
    'tab-create',
    { id: 999 },
    { url: 'https://example.test/', partition: 'persist:jar-a', trusted: false }
  );
  assert.equal(fromPage, null);
  assert.equal(h.views.length, ok.length);
});

test('tab-create with a restore whose history holds bad entries: the good entries restore (index re-pointed), an all-bad restore is a plain create, nothing is refused (rider to leg ipc-gate-complete)', async () => {
  const h = setup();
  const source = h.makeRecord(1);
  const chrome = source.chromeView.webContents;
  const base = { url: 'https://example.test/c', partition: 'persist:jar-a', trusted: false };

  const mixedId = await h.ipcMain.invoke('tab-create', chrome, {
    ...base,
    restoreHistory: {
      entries: [{ url: 'https://a.test/' }, { url: 'file:///etc/passwd' }, { url: 'https://example.test/c' }],
      index: 2
    }
  });
  assert.equal(typeof mixedId, 'number', 'a restore with one file: entry is NOT refused');
  const restores = h.log.filter((x) => x[0] === 'restore');
  assert.equal(restores.length, 1);
  assert.deepEqual(restores[0][2], {
    entries: [{ url: 'https://a.test/' }, { url: 'https://example.test/c' }],
    index: 1
  });

  const loadsBefore = h.log.filter((x) => x[0] === 'load').length;
  const plainId = await h.ipcMain.invoke('tab-create', chrome, {
    ...base,
    restoreHistory: { entries: [{ url: 'file:///x' }, { url: 'goldfinch://settings' }], index: 0 }
  });
  assert.equal(typeof plainId, 'number', 'an all-bad restore still creates the tab');
  assert.equal(h.log.filter((x) => x[0] === 'restore').length, 1, 'no restore for an all-bad history');
  assert.equal(h.log.filter((x) => x[0] === 'load').length, loadsBefore + 1, 'a plain create loads the tab url');
});

// Squawk 0036 (#104 carve-out): burner tabs must not leak LAN/public IPs via
// WebRTC ICE candidate gathering — a burner-hardening invariant, no user
// toggle. Gated on the pinned `burner:<n>` partition shape (isBurnerPartition,
// src/shared/burner.js), never on trust level alone (internal tabs never reach
// this branch; normal jars must NOT get the call — out of scope, #147).
test('tab-create sets the disable_non_proxied_udp WebRTC policy for a burner partition, and only there', async () => {
  const h = setup();
  const source = h.makeRecord(1);

  await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'https://example.test/',
    partition: 'burner:42',
    trusted: false
  });
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'webrtc-policy'),
    [['webrtc-policy', h.views[0].webContents.id, 'disable_non_proxied_udp']],
    'burner web guest gets the policy exactly once'
  );

  await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'https://example.test/',
    partition: 'persist:jar-a',
    trusted: false
  });
  await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'goldfinch://settings',
    partition: 'ignored',
    trusted: true
  });
  assert.equal(
    h.log.filter((x) => x[0] === 'webrtc-policy').length,
    1,
    'a normal-jar web guest and an internal guest never receive the burner-only policy call'
  );
});

test('move-to-window derives source from sender, treats windowId as a destination request, and mutates synchronously', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  const moved = h.addTab(source, 101);
  h.addTab(source, 102);
  const previous = h.addTab(target, 201);
  target.activeTabWcId = 201;
  previous.visible = true;

  const result = h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, {
    wcId: 101,
    windowId: 2,
    sourceWindowId: 999
  });
  assert.deepEqual(result, { ok: true, windowId: 2 });
  assert.equal(source.tabViews.has(101), false);
  assert.equal(target.tabViews.get(101).view, moved);
  assert.equal(previous.visible, false, 'target outgoing guest is hidden before the async adopt round-trip');
  assert.ok(h.log.some((x) => x[0] === 'send' && x[2] === 'tab-moved-away'));
});

test('move refusals are discriminated and never return a bare null on physical/cross-window paths', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  assert.deepEqual(h.ipcMain.invoke('tab-move-to-window', {}, { wcId: 101, windowId: 2 }), {
    ok: false,
    reason: 'no-source'
  });
  assert.deepEqual(h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, {}), {
    ok: false,
    reason: 'bad-payload'
  });
  assert.deepEqual(
    h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: 999 }),
    { ok: false, reason: 'no-target' }
  );
  assert.deepEqual(h.ipcMain.invoke('tab-tear-off', source.chromeView.webContents, { wcId: 101 }), {
    ok: false,
    reason: 'sole-tab'
  });
  assert.equal(target.tabViews.size, 0);
});

test('existing-window sole-tab consolidate closes the emptied source', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.makeRecord(2);
  h.addTab(source, 101);
  const result = h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: 2 });
  assert.equal(result.ok, true);
  assert.equal(source.win.closed, true);
});

test('drop adoption requires sender-derived target plus source drag provenance and consumes it', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  h.addTab(source, 102);
  assert.deepEqual(h.ipcMain.invoke('tab-adopt-by-drop', target.chromeView.webContents, { wcId: 101 }), {
    ok: false,
    reason: 'not-dragging'
  });
  h.ipcMain.send('tab-drag-started', source.chromeView.webContents, 101);
  const result = h.ipcMain.invoke('tab-adopt-by-drop', target.chromeView.webContents, { wcId: 101 });
  assert.equal(result.ok, true);
  assert.equal(source.dragWcId, null);
});

test('tab activation conditionally rearms page focus after visibility and view insertion', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const outgoing = h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  outgoing.webContents.focused = true;
  h.log.length = 0;
  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 1.2, y: 2.2, width: 900.8, height: 700.1 }
  });
  const add = h.log.findIndex((x) => x[0] === 'add-view' && x[2] === 102);
  const focus = h.log.findIndex((x) => x[0] === 'focus-wc' && x[1] === 102);
  assert.ok(add !== -1 && focus > add);
  assert.equal(record.activeTabWcId, 102);
});

test('squawk 0100: a tab SWITCH closes the menu BEFORE syncBounds (never the reverse)', () => {
  // Root cause: a syncBounds that resizes the sheet WHILE STILL VISIBLE,
  // immediately followed in the same tick by closeMenuOverlay -> hide() ->
  // removeChildView, was measured live to leave the sheet's page
  // document.visibilityState stuck 'hidden' forever after (every later menu
  // opens correctly in state but never paints). The fix is call order: on a
  // genuine switch, close first.
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  record.tabViews.get(101).active = true;
  h.log.length = 0;

  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 0, y: 89, width: 1200, height: 711 }
  });

  const closeIdx = h.log.findIndex((x) => x[0] === 'close-menu');
  const syncIdx = h.log.findIndex((x) => x[0] === 'sync-menu');
  assert.ok(closeIdx !== -1, 'closeMenuOverlay is called on a switch');
  assert.ok(syncIdx !== -1, 'syncBounds is called on a switch');
  assert.ok(closeIdx < syncIdx, 'close-menu must run BEFORE sync-menu on a switch');
  assert.deepEqual(
    h.log.find((x) => x[0] === 'close-menu'),
    ['close-menu', 1, 'tab-switch']
  );
  assert.equal(
    h.log.some((x) => x[0] === 'show-menu'),
    false,
    'a switch never calls show() on the sheet'
  );
});

test('squawk 0100: same-tab re-activation with a menu open keeps syncBounds THEN show() (unchanged order)', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  record.activeTabWcId = 101;
  record.tabViews.get(101).active = true;
  record.sheet.isMenuOpen = () => true;
  h.log.length = 0;

  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 101,
    bounds: { x: 0, y: 89, width: 1200, height: 711 }
  });

  const syncIdx = h.log.findIndex((x) => x[0] === 'sync-menu');
  const showIdx = h.log.findIndex((x) => x[0] === 'show-menu');
  assert.ok(syncIdx !== -1 && showIdx !== -1, 'both syncBounds and show() are called');
  assert.ok(syncIdx < showIdx, 'same-tab re-activation still runs syncBounds BEFORE show()');
  assert.equal(
    h.log.some((x) => x[0] === 'close-menu'),
    false,
    'same-tab re-activation never closes the menu'
  );
});

test('remaining lifecycle channels execute through captured handlers with their established shapes', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.makeRecord(2);
  const first = h.addTab(source, 101);
  h.addTab(source, 102);
  source.activeTabWcId = 101;

  assert.deepEqual(h.ipcMain.invoke('tab-history-snapshot', source.chromeView.webContents, { webContentsId: 101 }), {
    entries: [{ url: first.webContents.url }],
    index: 0
  });
  assert.deepEqual(h.ipcMain.invoke('move-targets', source.chromeView.webContents), [{ windowId: 2 }]);
  h.ipcMain.send('tab-navigate', source.chromeView.webContents, { wcId: 101, verb: 'reload' });
  h.ipcMain.send('tab-find', source.chromeView.webContents, { wcId: 101, text: 'needle', options: { forward: true } });
  h.ipcMain.send('tab-set-bounds', source.chromeView.webContents, {
    wcId: 101,
    bounds: { x: 1.4, y: 2.4, width: 900.6, height: 700.6 }
  });
  h.ipcMain.send('tab-hide', source.chromeView.webContents, 101);
  assert.equal(first.visible, false);

  h.ipcMain.send('tab-drag-started', source.chromeView.webContents, 102);
  assert.equal(source.dragWcId, 102);
  h.ipcMain.send('tab-drag-ended', source.chromeView.webContents, 102);
  assert.equal(source.dragWcId, 102, 'grace clear is never synchronous');
  assert.equal(h.timers[0].ms, 1500);
  h.timers[0].fn();
  assert.equal(source.dragWcId, null);

  assert.equal(
    h.ipcMain.invoke('tab-move-to-new-window', source.chromeView.webContents, { wcId: 999 }),
    null,
    'menu move keeps its historical null refusal shape'
  );
  h.ipcMain.send('tab-close', source.chromeView.webContents, 102, 1);
  assert.equal(h.history.includes(102), true);
  assert.equal(
    h.faviconForgotten.includes(102),
    true,
    'favicon fetcher forgets the closed tab beside the history recorder'
  );
  assert.equal(h.ipcMain.invoke('closed-tab-stack-size', source.chromeView.webContents), 1);
  const reopened = h.ipcMain.invoke('tab-reopen', source.chromeView.webContents);
  assert.equal(reopened.url, 'https://tab-102.test/');
  assert.equal(reopened.stripIndex, 1);
});

// Mission 23 Flight 1 (`ipc-gate`): tab-reopen and closed-tab-stack-size are chrome-class.
test('tab-reopen refuses a non-chrome sender BEFORE it pops the closed-tab stack; closed-tab-stack-size likewise', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.closed.push({
    url: 'https://tab-7.test/',
    title: 't',
    jarId: 'jar-a',
    stripIndex: 0,
    windowId: 1,
    navEntries: [],
    navIndex: 0
  });
  const page = { sender: { id: 'guest' }, senderFrame: { origin: 'https://evil.test' } };
  const nullFrame = { sender: source.chromeView.webContents, senderFrame: null };
  for (const ev of [page, nullFrame]) {
    assert.throws(() => h.ipcMain.handles.get('tab-reopen')(ev), /forbidden/);
    assert.throws(() => h.ipcMain.handles.get('closed-tab-stack-size')(ev), /forbidden/);
  }
  assert.equal(h.closed.length, 1, 'the stack was not popped by a refused call');
  assert.equal(h.log.filter((e) => e[0] === 'broadcast-stack').length, 0, 'and no size push fired');
  assert.equal(h.ipcMain.invoke('closed-tab-stack-size', source.chromeView.webContents), 1);
  assert.equal(h.ipcMain.invoke('tab-reopen', source.chromeView.webContents).url, 'https://tab-7.test/');
});

// ---------------------------------------------------------------------------
// M14 F1 L1 (DD1) — fullscreen bounds gate + exit edges. The htmlFullscreen
// dep is the contract-mirroring fake defined in setup(); these tests pin THIS
// module's call points: where the gate is consulted, where force-exit fires,
// and their ordering against the surrounding handler bodies.
// ---------------------------------------------------------------------------

function armFullscreen(record, wcId, savedBounds = { x: 0, y: 80, width: 1000, height: 700 }) {
  record.htmlFullscreen = { wcId, savedBounds, pendingBounds: null };
}

test('fullscreen: tab-set-bounds defers the fullscreen tab (no apply, no overlay fan-out); other tabs apply normally', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const fsView = h.addTab(record, 101);
  const other = h.addTab(record, 102);
  record.activeTabWcId = 101;
  armFullscreen(record, 101);
  fsView.bounds = { x: 0, y: 0, width: 1200, height: 800 }; // expanded
  h.log.length = 0;

  h.ipcMain.send('tab-set-bounds', record.chromeView.webContents, {
    wcId: 101,
    bounds: { x: 0, y: 80.4, width: 1000.2, height: 700.4 }
  });
  assert.deepEqual(
    record.htmlFullscreen.pendingBounds,
    { x: 0, y: 80, width: 1000, height: 700 },
    'rounded rect stored as pending'
  );
  assert.deepEqual(fsView.bounds, { x: 0, y: 0, width: 1200, height: 800 }, 'the expanded guest is never shrunk');
  assert.equal(
    h.log.some((x) => x[0] === 'sync-find' || x[0] === 'sync-menu'),
    false,
    'overlay syncBounds fan-out skipped'
  );

  // A DIFFERENT (background) tab's bounds still apply normally.
  h.ipcMain.send('tab-set-bounds', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 0, y: 80, width: 990, height: 690 }
  });
  assert.deepEqual(other.bounds, { x: 0, y: 80, width: 990, height: 690 });
});

test('fullscreen: activating a DIFFERENT tab force-exits BEFORE the swap; the restored rect lands on the old holder', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const fsView = h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  record.tabViews.get(101).active = true;
  const saved = { x: 0, y: 80, width: 1000, height: 700 };
  armFullscreen(record, 101, saved);
  fsView.bounds = { x: 0, y: 0, width: 1200, height: 800 };
  h.log.length = 0;

  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 0, y: 80, width: 1000, height: 700 }
  });
  assert.equal(record.htmlFullscreen, null);
  assert.deepEqual(
    h.log.find((x) => x[0] === 'force-exit'),
    ['force-exit', 1, 101]
  );
  assert.deepEqual(fsView.bounds, saved, 'old holder restored by the force-exit');
  const exitIdx = h.log.findIndex((x) => x[0] === 'force-exit');
  const raiseIdx = h.log.findIndex((x) => x[0] === 'add-view' && x[2] === 102);
  assert.ok(exitIdx < raiseIdx, 'force-exit runs before the incoming activation work');
  assert.equal(record.activeTabWcId, 102);
});

test('fullscreen: same-tab tab-set-active is a geometry no-op — bounds deferred, find restore and sheet sync skipped', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const fsView = h.addTab(record, 101);
  record.activeTabWcId = 101;
  record.tabViews.get(101).active = true;
  armFullscreen(record, 101);
  fsView.bounds = { x: 0, y: 0, width: 1200, height: 800 };
  // A live find session on the fullscreen tab: the AC6b restore branch would
  // fire show() here if the same-tab skip regressed.
  record.findOverlay.isSessionActive = (wcId) => wcId === 101;
  record.findOverlay.getSessionTabWcId = () => 101;
  h.log.length = 0;

  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 101,
    bounds: { x: 0, y: 80, width: 1000, height: 700 }
  });
  assert.deepEqual(
    fsView.bounds,
    { x: 0, y: 0, width: 1200, height: 800 },
    'MCP activateTab must not shrink the fullscreen guest'
  );
  assert.deepEqual(record.htmlFullscreen.pendingBounds, { x: 0, y: 80, width: 1000, height: 700 });
  assert.equal(
    h.log.some((x) => x[0] === 'show-find' || x[0] === 'sync-find'),
    false,
    'find restore branch skipped'
  );
  assert.equal(
    h.log.some((x) => x[0] === 'sync-menu'),
    false,
    'sheet syncBounds skipped'
  );
  assert.equal(
    h.log.some((x) => x[0] === 'force-exit'),
    false,
    'same-tab activation is NOT an exit edge'
  );
});

test('fullscreen: tab-hide of the holding tab force-exits first', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const fsView = h.addTab(record, 101);
  record.activeTabWcId = 101;
  const saved = { x: 0, y: 80, width: 1000, height: 700 };
  armFullscreen(record, 101, saved);
  fsView.bounds = { x: 0, y: 0, width: 1200, height: 800 };
  h.log.length = 0;

  h.ipcMain.send('tab-hide', record.chromeView.webContents, 101);
  assert.equal(record.htmlFullscreen, null);
  assert.deepEqual(fsView.bounds, saved);
  const exitIdx = h.log.findIndex((x) => x[0] === 'force-exit');
  const hideIdx = h.log.findIndex((x) => x[0] === 'visible' && x[1] === 101 && x[2] === false);
  assert.ok(exitIdx !== -1 && exitIdx < hideIdx, 'restore runs while the entry is still resolvable');
});

test('fullscreen: tab-close clears the mode even after the entry is destroyed (armed gate never survives its tab)', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  armFullscreen(record, 101);

  h.ipcMain.send('tab-close', record.chromeView.webContents, 101, -1);
  assert.equal(record.htmlFullscreen, null);
  assert.ok(h.log.some((x) => x[0] === 'force-exit' && x[2] === 101));
});

test('fullscreen: closing a NON-holding tab leaves the mode armed', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  armFullscreen(record, 101);

  h.ipcMain.send('tab-close', record.chromeView.webContents, 102, -1);
  assert.deepEqual(record.htmlFullscreen && record.htmlFullscreen.wcId, 101);
  assert.equal(
    h.log.some((x) => x[0] === 'force-exit'),
    false
  );
});

test('fullscreen: moveTabIntoWindow force-exits BEFORE the geometry capture — the target seeds the RESTORED rect', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.makeRecord(2);
  const moved = h.addTab(source, 101);
  h.addTab(source, 102);
  source.activeTabWcId = 101;
  const saved = { x: 0, y: 80, width: 1000, height: 700 };
  armFullscreen(source, 101, saved);
  moved.bounds = { x: 0, y: 0, width: 1200, height: 800 }; // expanded fullscreen rect

  const result = h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: 2 });
  assert.equal(result.ok, true);
  assert.equal(source.htmlFullscreen, null, 'the gate never stays armed on the source record');
  // The post-re-parent seed setBounds carries the CAPTURED rect: if the
  // capture had run before force-exit it would seed the full-window rect.
  assert.deepEqual(moved.bounds, saved, 'captured (and re-applied) rect is the restored slot rect');
});

// Leg 2 (F3 DD2, AC1/AC5): sender-identity gate on the wcId-scoped channels —
// a non-chrome sender and a DIFFERENT window's real chrome are both refused,
// while the legitimate owning chrome (already covered by every test above)
// keeps working.
test('AC1: owning-chrome checks refuse non-chrome and cross-window senders on wcId-scoped channels', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const other = h.makeRecord(2);
  const tab = h.addTab(source, 101);
  tab.setVisible(true);
  source.tabViews.get(101).active = true;

  // A non-chrome sender (bare object — resolves no window at all) is refused on
  // a wcId-scoped channel: the tab survives untouched.
  h.ipcMain.send('tab-close', {}, 101, -1);
  assert.equal(source.tabViews.has(101), true, 'a non-chrome sender cannot close a tab');

  // Cross-window: window 2's REAL chrome sender resolves a record via
  // getWindowForChrome, but that record does not equal getWindowForGuest(101) —
  // refused all the same.
  h.ipcMain.send('tab-hide', other.chromeView.webContents, 101);
  assert.equal(tab.visible, true, "a different window's chrome cannot hide this tab");
  assert.equal(source.tabViews.get(101).active, true);

  h.ipcMain.send('tab-set-active', other.chromeView.webContents, {
    wcId: 101,
    bounds: { x: 0, y: 0, width: 10, height: 10 }
  });
  assert.equal(
    other.activeTabWcId,
    null,
    'cross-window tab-set-active is refused, not just a no-op on the wrong record'
  );

  // A non-chrome sender is also refused on the chrome-required (not owning-
  // scoped) tab-history-snapshot handle.
  assert.equal(h.ipcMain.invoke('tab-history-snapshot', {}, { webContentsId: 101 }), null);

  // The legitimate owning chrome still works (AC6 — no regression).
  h.ipcMain.send('tab-hide', source.chromeView.webContents, 101);
  assert.equal(tab.visible, false);
});

// Leg 2 (F3 DD2, AC3/AC5): tab-navigate's loadURL gate is BRANCHED on the target
// tab's trust — never an unconditional isSafeTabUrl. This is the HIGH-regression
// guard: openSiteSettingsTab navigates an EXISTING INTERNAL tab to
// goldfinch://settings/#privacy, which isSafeTabUrl alone would reject outright.
test("AC3: tab-navigate loadURL is gated on the target tab's trust — unsafe web URL refused, internal goldfinch:// allowed", () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101, false);
  h.addTab(source, 102, true);

  // WEB tab: an unsafe URL is refused — no loadURL call reaches the guest.
  h.ipcMain.send('tab-navigate', source.chromeView.webContents, {
    wcId: 101,
    verb: 'loadURL',
    args: ['javascript:alert(1)']
  });
  assert.equal(
    h.log.some((x) => x[0] === 'load' && x[1] === 101),
    false
  );

  // WEB tab: a safe https URL still loads (no regression on the common case).
  h.ipcMain.send('tab-navigate', source.chromeView.webContents, {
    wcId: 101,
    verb: 'loadURL',
    args: ['https://example.test/']
  });
  assert.ok(h.log.some((x) => x[0] === 'load' && x[1] === 101 && x[2] === 'https://example.test/'));

  // INTERNAL tab: goldfinch://settings/#privacy is ALLOWED — the regression this
  // leg exists to avoid (openSiteSettingsTab must keep working).
  h.ipcMain.send('tab-navigate', source.chromeView.webContents, {
    wcId: 102,
    verb: 'loadURL',
    args: ['goldfinch://settings/#privacy']
  });
  assert.ok(h.log.some((x) => x[0] === 'load' && x[1] === 102 && x[2] === 'goldfinch://settings/#privacy'));

  // INTERNAL tab: a web URL is refused — isInternalPageUrl (not isSafeTabUrl) governs
  // the internal branch, and it rejects a non-goldfinch: URL.
  h.ipcMain.send('tab-navigate', source.chromeView.webContents, {
    wcId: 102,
    verb: 'loadURL',
    args: ['https://evil.test/']
  });
  assert.equal(
    h.log.filter((x) => x[0] === 'load' && x[1] === 102).length,
    1,
    'the internal tab only ever loaded the one allowed URL'
  );

  // A non-chrome sender is refused outright by the owning-chrome check, before
  // the URL gate is even reached.
  h.ipcMain.send('tab-navigate', {}, { wcId: 101, verb: 'loadURL', args: ['https://example.test/'] });
  assert.equal(
    h.log.filter((x) => x[0] === 'load' && x[1] === 101).length,
    1,
    'an unowned sender adds no further loads'
  );
});

test('N3: tab-navigate / tab-set-active / tab-set-bounds / tab-find tolerate a missing or non-object payload', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101, false);
  const before = h.log.length;
  for (const ch of ['tab-navigate', 'tab-set-active', 'tab-set-bounds', 'tab-find']) {
    for (const bad of [undefined, null, 'x', 7]) {
      assert.doesNotThrow(() => h.ipcMain.send(ch, source.chromeView.webContents, bad), `${ch} ${String(bad)}`);
    }
  }
  assert.equal(h.log.length, before, 'a malformed payload does nothing');
});

// Review fix C2: the chrome holds the credential-free display address, so the load-failure panel's Retry
// names it; main restores the address THIS tab recorded for the failed load - and only that.
test('C2: a failed credentialed load retried from the panel re-requests the credentialed address', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101, false);
  const entry = source.tabViews.get(101);
  const real = 'https://user:pw@intranet.test/page?x=1';
  entry.loadFailure = { code: -105, name: 'ERR_NAME_NOT_RESOLVED', url: real };
  entry.lastRequestedUrl = real;
  const loads = () => h.log.filter((x) => x[0] === 'load' && x[1] === 101).map((x) => x[2]);

  // The panel retries with the display form: main loads the recorded, credentialed address.
  h.ipcMain.send('tab-navigate', source.chromeView.webContents, {
    wcId: 101,
    verb: 'loadURL',
    args: ['https://intranet.test/page?x=1']
  });
  assert.deepEqual(loads(), [real]);
  assert.equal(entry.lastRequestedUrl, real);

  // An ordinary retry (no credentials involved) is unchanged.
  entry.loadFailure = { code: -105, name: 'ERR_X', url: 'https://example.test/a' };
  entry.lastRequestedUrl = 'https://example.test/a';
  h.ipcMain.send('tab-navigate', source.chromeView.webContents, {
    wcId: 101,
    verb: 'loadURL',
    args: ['https://example.test/a']
  });
  assert.deepEqual(loads().slice(1), ['https://example.test/a']);

  // A different address typed by the operator is never rewritten, even on the same host.
  entry.loadFailure = { code: -105, name: 'ERR_X', url: real };
  entry.lastRequestedUrl = real;
  for (const typed of [
    'https://intranet.test/other',
    'https://intranet.test/page',
    'https://evil:x@intranet.test/page?x=1'
  ]) {
    h.ipcMain.send('tab-navigate', source.chromeView.webContents, { wcId: 101, verb: 'loadURL', args: [typed] });
  }
  assert.deepEqual(loads().slice(2), [
    'https://intranet.test/other',
    'https://intranet.test/page',
    'https://evil:x@intranet.test/page?x=1'
  ]);
});

// Second-cycle C2: outside the load-failure state nothing is ever restored.
test('C2: credentials are restored only for a tab in the load-failure state, against its own failure address', () => {
  const real = 'https://user:pw@intranet.test/page?x=1';
  const clean = 'https://intranet.test/page?x=1';
  const run = (prep, typed) => {
    const h = setup();
    const source = h.makeRecord(1);
    h.addTab(source, 101, false);
    const entry = source.tabViews.get(101);
    prep(entry);
    h.ipcMain.send('tab-navigate', source.chromeView.webContents, { wcId: 101, verb: 'loadURL', args: [typed] });
    return h.log.filter((x) => x[0] === 'load' && x[1] === 101).map((x) => x[2]);
  };
  // (1) loaded successfully with credentials (no failure record): the cleaned address loads as asked.
  assert.deepEqual(
    run((e) => {
      e.loadFailure = null;
      e.lastRequestedUrl = real;
    }, clean),
    [clean]
  );
  // (2) same, the credentials set by a page-initiated navigation (recorded as last-requested only).
  assert.deepEqual(
    run((e) => {
      e.loadFailure = null;
      e.lastRequestedUrl = 'https://evil:x@intranet.test/page?x=1';
    }, 'https://intranet.test/page?x=1'),
    [clean]
  );
  // (3) failure state, but a DIFFERENT address is navigated.
  assert.deepEqual(
    run((e) => {
      e.loadFailure = { code: -105, name: 'ERR_X', url: real };
      e.lastRequestedUrl = real;
    }, 'https://intranet.test/elsewhere'),
    ['https://intranet.test/elsewhere']
  );
  // (4) failure record for an address without credentials; last-requested carries some.
  assert.deepEqual(
    run((e) => {
      e.loadFailure = { code: -105, name: 'ERR_X', url: clean };
      e.lastRequestedUrl = real;
    }, clean),
    [clean]
  );
});

// ---------------------------------------------------------------------------
// Mission 20 Flight 2 Leg 1 (#216, DD12 H2/H3): tab-navigate's loadURL branch
// arms entry.chromeNavPending from the SENDER chrome's OS focus at call time —
// the live spike traced the stranded-focus steal to an asynchronous guest
// self-focus that starts a few ms into the navigation, so the reactive
// chrome-blur listener (window-factory.js) is what actually reasserts; this
// handler's only job is recording whether that listener should care.
// ---------------------------------------------------------------------------

test('#216: tab-navigate loadURL arms entry.chromeNavPending when the sender chrome held focus', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101, false);
  source.chromeView.webContents.focused = true;

  h.ipcMain.send('tab-navigate', source.chromeView.webContents, {
    wcId: 101,
    verb: 'loadURL',
    args: ['https://example.test/']
  });

  assert.equal(source.tabViews.get(101).chromeNavPending, true);
});

test('#216: tab-navigate loadURL does NOT arm entry.chromeNavPending when the sender chrome did not hold focus', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101, false);
  source.chromeView.webContents.focused = false;

  h.ipcMain.send('tab-navigate', source.chromeView.webContents, {
    wcId: 101,
    verb: 'loadURL',
    args: ['https://example.test/']
  });

  assert.equal(source.tabViews.get(101).chromeNavPending, false);
});

test('#216: a SECOND tab-navigate re-evaluates chromeNavPending from the CURRENT chrome focus (a stale arm never survives)', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101, false);
  source.chromeView.webContents.focused = true;

  h.ipcMain.send('tab-navigate', source.chromeView.webContents, {
    wcId: 101,
    verb: 'loadURL',
    args: ['https://example.test/']
  });
  assert.equal(source.tabViews.get(101).chromeNavPending, true);

  source.chromeView.webContents.focused = false;
  h.ipcMain.send('tab-navigate', source.chromeView.webContents, {
    wcId: 101,
    verb: 'loadURL',
    args: ['https://example.test/two']
  });
  assert.equal(source.tabViews.get(101).chromeNavPending, false);
});

// ---------------------------------------------------------------------------
// M14 F1 L2 (DD2) — auth pending-challenge store call points.
// ---------------------------------------------------------------------------

test('tab-close cancels the closing tab pending auth challenges (M14 F1 L2)', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const view = h.addTab(record, 100);
  void view;
  h.ipcMain.send('tab-close', record.chromeView.webContents, 100, 0);
  assert.deepEqual(h.authCalls, [['cancel-tab', 100, 'tab-close']]);
});

test('a cross-window move cancels the moved tab pending auth challenges at move time (flight DD2 ruling)', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 100);
  h.addTab(source, 101);
  const result = h.ipcMain.invoke('tab-move-to-new-window', source.chromeView.webContents, { wcId: 100 });
  assert.equal(result.ok, true);
  assert.deepEqual(
    h.authCalls.filter((c) => c[0] === 'cancel-tab'),
    [['cancel-tab', 100, 'moved']]
  );
});

test('a REFUSED move (sole tab) cancels nothing — the guards run before the cancel', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 100); // sole tab → refused
  const result = h.ipcMain.invoke('tab-move-to-new-window', source.chromeView.webContents, { wcId: 100 });
  assert.equal(result, null);
  assert.deepEqual(h.authCalls, [], 'a refused move must not cancel live challenges');
});

test('tab-set-active notifies the auth store AFTER activeTabWcId is written (re-present trigger)', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 100);
  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 100,
    bounds: { x: 0, y: 80, width: 1000, height: 700 }
  });
  assert.deepEqual(h.authCalls, [['notify-activated', 1, 100]]);
  assert.equal(record.activeTabWcId, 100, 'the eligibility read (activeTabWcId) is already current');
});

// ---------------------------------------------------------------------------
// M14 F2 L1 (step 3b) — popup re-key on cross-window tab moves.
// ---------------------------------------------------------------------------

test('a committed move re-keys the moved tab popups to the DESTINATION record (M14 F2 L1)', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 100);
  h.addTab(source, 101);
  const result = h.ipcMain.invoke('tab-move-to-new-window', source.chromeView.webContents, { wcId: 100 });
  assert.equal(result.ok, true);
  assert.deepEqual(
    h.popupRekeys,
    [[100, result.windowId]],
    'popups opened by the moved tab now belong to the destination window (DD1f closes with the CURRENT owner)'
  );
});

test('a REFUSED move re-keys nothing — the guards run before the re-key', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 100); // sole tab → refused
  const result = h.ipcMain.invoke('tab-move-to-new-window', source.chromeView.webContents, { wcId: 100 });
  assert.equal(result, null);
  assert.deepEqual(h.popupRekeys, []);
});

test('cancel-on-rekey (M14 F2 L2, FD ruling): a committed move cancels the MOVED opener popups challenges with tab-parity reason moved', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 100);
  h.addTab(source, 101);
  // Two popups opened by the moving tab, one by the staying tab.
  h.popupEntries.push(
    { popupWcId: 701, openerWcId: 100, openerRecord: source },
    { popupWcId: 702, openerWcId: 100, openerRecord: source },
    { popupWcId: 703, openerWcId: 101, openerRecord: source }
  );
  const result = h.ipcMain.invoke('tab-move-to-new-window', source.chromeView.webContents, { wcId: 100 });
  assert.equal(result.ok, true);
  const cancels = h.authCalls.filter((c) => c[0] === 'cancel-tab');
  assert.deepEqual(
    cancels,
    [
      ['cancel-tab', 100, 'moved'], // the tab contract (F1 DD2 ruling)
      ['cancel-tab', 701, 'moved'], // its popups — byte-consistent reason
      ['cancel-tab', 702, 'moved']
    ],
    'moved-opener popups cancel; the staying tab popup (703) is untouched — no hung callback across a re-key'
  );
});

test('cancel-on-rekey: a REFUSED move cancels no popup challenges (guards precede the hook)', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 100); // sole tab → refused
  h.popupEntries.push({ popupWcId: 701, openerWcId: 100, openerRecord: source });
  const result = h.ipcMain.invoke('tab-move-to-new-window', source.chromeView.webContents, { wcId: 100 });
  assert.equal(result, null);
  assert.deepEqual(h.authCalls, []);
});

// ---------------------------------------------------------------------------
// M15 F3 Leg 4 (`drag-onto-page`) — the bookmark-drag bookend and the guest's
// bare drop signal (DD5/DD6; AC5/AC6/AC6b/AC8/AC9).
//
// This is the leg's security surface: a `contextIsolation: false` guest, where a
// hostile page can fabricate a DragEvent and reach our preload handler directly,
// is the sender of the signal that ends in a navigation. Every test below exists
// because of that, not for coverage.
// ---------------------------------------------------------------------------

/** Chrome sends recorded for a record, by channel. */
function chromeSends(h, record, channel) {
  return h.log.filter((x) => x[0] === 'send' && x[1] === record.chromeView.webContents.id && x[2] === channel);
}

test('AC6: main REFUSES a guest drop signal with no bookmark drag declared — no forward at all', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const guest = h.addTab(record, 101);

  // The fabricated-DragEvent case: a page with no drag in flight. There is no
  // declaration, so there is nothing to forward and no navigation can follow.
  h.ipcMain.send('guest-bookmark-drop', guest.webContents);
  assert.deepEqual(chromeSends(h, record, 'bookmark-drop'), []);
  assert.equal(record.bookmarkDragActive, false);
});

test("AC9: with a declaration, the signal forwards the SENDER's wcId — resolving tab-switch-mid-drag by construction", () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  const background = h.addTab(record, 102);
  record.activeTabWcId = 101; // the operator switched tabs mid-drag; 102 is NOT active

  h.ipcMain.send('bookmark-drag-started', record.chromeView.webContents);
  assert.equal(record.bookmarkDragActive, true);
  h.ipcMain.send('guest-bookmark-drop', background.webContents);

  const forwards = chromeSends(h, record, 'bookmark-drop');
  assert.equal(forwards.length, 1);
  // The tab that RECEIVED the drop, derived from event.sender.id — never the
  // active tab, and never anything a renderer named.
  assert.deepEqual(forwards[0][3], { targetWcId: 102 });
});

test('AC5/AC6: the declaration carries no bookmark identity — the payload of both sends is ignored entirely', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const guest = h.addTab(record, 101);
  // A chrome (or anything able to reach the chrome bridge) naming a bookmark id
  // or a url on these channels changes nothing: the handlers read no payload.
  h.ipcMain.send('bookmark-drag-started', record.chromeView.webContents, { url: 'https://evil.test/', id: 'b1' });
  h.ipcMain.send('guest-bookmark-drop', guest.webContents, { url: 'https://evil.test/' });
  const forwards = chromeSends(h, record, 'bookmark-drop');
  assert.deepEqual(forwards[0][3], { targetWcId: 101 }, 'only the sender-derived wcId ever crosses');
});

test('AC6b: a successful forward CONSUMES the declaration — one navigation, in one tab, per drag', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const dropped = h.addTab(record, 101);
  const other = h.addTab(record, 102); // a background tab the operator never dropped on

  h.ipcMain.send('bookmark-drag-started', record.chromeView.webContents);
  h.ipcMain.send('guest-bookmark-drop', dropped.webContents);
  assert.equal(record.bookmarkDragActive, false, 'consumed on the first successful forward');

  // Without the consume, EVERY guest in this window — including background tabs —
  // could fabricate a DragEvent for the whole drag plus its grace window and
  // navigate itself, repeatedly, destroying unrelated page state.
  h.ipcMain.send('guest-bookmark-drop', dropped.webContents);
  h.ipcMain.send('guest-bookmark-drop', other.webContents);
  assert.equal(chromeSends(h, record, 'bookmark-drop').length, 1, 'exactly one forward per declared drag');
});

test("AC6: the bookmark declaration lives on its OWN field — an in-flight TAB drag's dragWcId is untouched", () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);

  h.ipcMain.send('tab-drag-started', record.chromeView.webContents, 101);
  assert.equal(record.dragWcId, 101);

  h.ipcMain.send('bookmark-drag-started', record.chromeView.webContents);
  h.ipcMain.send('bookmark-drag-ended', record.chromeView.webContents);
  assert.equal(record.dragWcId, 101, 'dragWcId is a SINGLE slot per record — sharing it would clobber the tab drag');
  assert.equal(record.bookmarkDragActive, true, 'the bookmark clear is on a grace timer, never synchronous');
});

test("the bookmark declaration clears on a GRACE TIMER, at the tab bookend's 1500 ms", () => {
  const h = setup();
  const record = h.makeRecord(1);
  const guest = h.addTab(record, 101);

  h.ipcMain.send('bookmark-drag-started', record.chromeView.webContents);
  h.ipcMain.send('bookmark-drag-ended', record.chromeView.webContents);
  // AC7's ordering is the DEFAULT case, not an edge one: dragend fires in the
  // chrome at release while the drop is still crossing the guest's macrotask and
  // two IPC pipes. An immediate clear here would race a legitimate drop into
  // "no declaration" — intermittently.
  const timer = h.timers.at(-1);
  assert.equal(timer.ms, 1500);
  assert.equal(record.bookmarkDragActive, true);
  h.ipcMain.send('guest-bookmark-drop', guest.webContents);
  assert.equal(chromeSends(h, record, 'bookmark-drop').length, 1, 'a drop inside the grace window still forwards');

  // …and once the timer fires, the window is closed.
  h.ipcMain.send('bookmark-drag-started', record.chromeView.webContents);
  h.ipcMain.send('bookmark-drag-ended', record.chromeView.webContents);
  h.timers.at(-1).fn();
  assert.equal(record.bookmarkDragActive, false);
  h.ipcMain.send('guest-bookmark-drop', guest.webContents);
  assert.equal(chromeSends(h, record, 'bookmark-drop').length, 1, 'no forward after the grace expires');
});

test('a fresh declaration CANCELS a pending grace clear rather than being erased by it', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const guest = h.addTab(record, 101);
  h.ipcMain.send('bookmark-drag-started', record.chromeView.webContents);
  h.ipcMain.send('bookmark-drag-ended', record.chromeView.webContents);
  const stale = h.timers.at(-1);
  h.ipcMain.send('bookmark-drag-started', record.chromeView.webContents); // second drag starts
  assert.equal(h.timers.includes(stale), false, "the previous drag's clear was cancelled");
  h.ipcMain.send('guest-bookmark-drop', guest.webContents);
  assert.equal(chromeSends(h, record, 'bookmark-drop').length, 1);
});

test('a NON-CHROME sender cannot declare a bookmark drag (the bookend is chrome-only)', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const guest = h.addTab(record, 101);
  h.ipcMain.send('bookmark-drag-started', guest.webContents); // a guest trying to declare
  h.ipcMain.send('bookmark-drag-started', {});
  assert.equal(record.bookmarkDragActive, false);
  h.ipcMain.send('guest-bookmark-drop', guest.webContents);
  assert.deepEqual(chromeSends(h, record, 'bookmark-drop'), []);
});

test("CROSS-WINDOW drop: a drag declared in window A, released on window B's guest, is refused (deliberate no-op)", () => {
  const h = setup();
  const a = h.makeRecord(1);
  const b = h.makeRecord(2);
  h.addTab(a, 101);
  const bGuest = h.addTab(b, 201);

  h.ipcMain.send('bookmark-drag-started', a.chromeView.webContents);
  h.ipcMain.send('guest-bookmark-drop', bGuest.webContents);
  assert.deepEqual(chromeSends(h, b, 'bookmark-drop'), [], 'B never declared a drag');
  assert.deepEqual(chromeSends(h, a, 'bookmark-drop'), [], 'and the signal is never re-routed to A');
  assert.equal(a.bookmarkDragActive, true, "A's own declaration survives — its drag has not ended");
});

test('a signal from a wcId that is not a tab in any window is refused', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.ipcMain.send('bookmark-drag-started', record.chromeView.webContents);
  // The sheet / find overlay / anything else: getWindowForGuest resolves null.
  h.ipcMain.send('guest-bookmark-drop', { id: 9999 });
  assert.deepEqual(chromeSends(h, record, 'bookmark-drop'), []);
  assert.equal(record.bookmarkDragActive, true, 'a refused signal consumes nothing');
});

test("AC8: the drop navigation dies at the REAL gate — tab-navigate's trust-branched URL check", () => {
  // ⚠ The enforcement point is `tab-navigate`, NOT `will-navigate`: Electron does
  // not emit will-navigate for a programmatic loadURL, so guest-wiring's guardNav
  // never runs on this path. This test drives the exact channel the drop
  // navigation rides, with the hostile url injected at the FORWARD layer — a
  // test that tried to STORE such a bookmark would be vacuous, since
  // bookmarks-store's validUrl (isSafeTabUrl && !== about:blank) refuses it.
  const h = setup();
  const record = h.makeRecord(1);
  const guest = h.addTab(record, 101);
  h.ipcMain.send('bookmark-drag-started', record.chromeView.webContents);
  h.ipcMain.send('guest-bookmark-drop', guest.webContents);
  const target = chromeSends(h, record, 'bookmark-drop')[0][3].targetWcId;

  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'goldfinch://settings/#privacy']) {
    h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: target, verb: 'loadURL', args: [url] });
  }
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'load' && x[1] === 101),
    [],
    'a web guest gets isSafeTabUrl — goldfinch:// included, so the drop path can never reach an internal page'
  );

  h.ipcMain.send('tab-navigate', record.chromeView.webContents, {
    wcId: target,
    verb: 'loadURL',
    args: ['https://example.test/']
  });
  assert.equal(h.log.filter((x) => x[0] === 'load' && x[1] === 101).length, 1, 'the legitimate bookmark url loads');
  void guest;
});

// ---------------------------------------------------------------------------
// Mission 20 Flight 1 (DD1/DD2/AC2/AC5/AC7/AC9): entry fields, the two-axis
// visibility/focus invariant, and the adopt-time failure re-push.
// ---------------------------------------------------------------------------

test('AC2: tab-create seeds loadFailure: null and lastRequestedUrl from the loadURL argument', async () => {
  const h = setup();
  const source = h.makeRecord(1);
  const wcId = await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'https://example.test/page',
    partition: 'persist:jar-a',
    trusted: false
  });
  const entry = source.tabViews.get(wcId);
  assert.equal(entry.loadFailure, null);
  assert.equal(entry.lastRequestedUrl, 'https://example.test/page');
});

test('Mission 20 F2 L2: tab-create seeds certFailure/certOverride/certificate/security all null', async () => {
  const h = setup();
  const source = h.makeRecord(1);
  const wcId = await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'https://example.test/page',
    partition: 'persist:jar-a',
    trusted: false
  });
  const entry = source.tabViews.get(wcId);
  assert.equal(entry.certFailure, null);
  assert.equal(entry.certOverride, null);
  assert.equal(entry.certificate, null);
  assert.equal(entry.security, null);
});

test('AC2: tab-create restore branch seeds lastRequestedUrl from the active history entry', async () => {
  const h = setup();
  const source = h.makeRecord(1);
  const wcId = await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'https://ignored.test/',
    partition: 'persist:jar-a',
    trusted: false,
    restoreHistory: {
      entries: [{ url: 'https://first.test/' }, { url: 'https://second.test/' }],
      index: 1
    }
  });
  const entry = source.tabViews.get(wcId);
  assert.equal(entry.loadFailure, null);
  assert.equal(entry.lastRequestedUrl, 'https://second.test/');
});

test('AC7: tab-set-active hides (never shows) an incoming tab carrying a load failure, and never focuses it', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  const incoming = h.addTab(record, 102);
  incoming.webContents.destroyed = false;
  record.tabViews.get(102).loadFailure = { code: -105, name: 'ERR_NAME_NOT_RESOLVED', url: 'http://x.invalid/' };
  record.activeTabWcId = 101;
  h.log.length = 0;
  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 0, y: 0, width: 900, height: 700 }
  });
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'visible' && x[1] === 102),
    [['visible', 102, false]],
    'applyGuestVisibility hides a failed incoming tab'
  );
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'focus-wc' && x[1] === 102),
    [],
    'a failed incoming tab never receives OS focus, even when the outgoing tab was page-focused'
  );
  assert.equal(record.tabViews.get(102).active, true, 'entry.active is still set — the tab IS active, just hidden');
});

test('AC7: tab-set-active shows a clean incoming tab as before (no regression)', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  h.log.length = 0;
  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 0, y: 0, width: 900, height: 700 }
  });
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'visible' && x[1] === 102),
    [['visible', 102, true]]
  );
});

test('AC7: tab-focus-guest refuses a failed active tab without calling focus()', async () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  record.tabViews.get(101).loadFailure = { code: -102, name: 'ERR_CONNECTION_REFUSED', url: 'http://127.0.0.1:1/' };
  record.activeTabWcId = 101;
  h.log.length = 0;
  const ok = await h.ipcMain.invoke('tab-focus-guest', record.chromeView.webContents);
  assert.equal(ok, false);
  assert.deepEqual(
    h.log.filter((e) => e[0] === 'focus-wc'),
    []
  );
});

test('AC5: tab-navigate loadURL stamps lastRequestedUrl on the entry before issuing the load', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, {
    wcId: 101,
    verb: 'loadURL',
    args: ['https://retried.test/']
  });
  assert.equal(record.tabViews.get(101).lastRequestedUrl, 'https://retried.test/');
});

test('AC9: a move re-pushes tab-load-failure to the target AFTER adopt-tab when the moved entry carries a failure', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  const failure = { code: -105, name: 'ERR_NAME_NOT_RESOLVED', url: 'http://x.invalid/' };
  source.tabViews.get(101).loadFailure = failure;

  const result = h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: 2 });
  assert.deepEqual(result, { ok: true, windowId: 2 });

  const targetChromeId = target.chromeView.webContents.id;
  const sends = h.log.filter((x) => x[0] === 'send' && x[1] === targetChromeId);
  const adoptIdx = sends.findIndex((x) => x[2] === 'adopt-tab');
  const failureIdx = sends.findIndex((x) => x[2] === 'tab-load-failure');
  assert.ok(adoptIdx !== -1, 'adopt-tab was sent');
  assert.ok(failureIdx !== -1, 'tab-load-failure was re-pushed');
  assert.ok(failureIdx > adoptIdx, 'the re-push lands strictly AFTER the adopt payload');
  assert.deepEqual(sends[failureIdx][3], { wcId: 101, failure });
  // The moved guest stays hidden across the re-parent (AC7).
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'visible' && x[1] === 101),
    [['visible', 101, false]]
  );
});

test('AC9: a move of a clean (non-failed) entry sends no tab-load-failure re-push', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: 2 });
  const targetChromeId = target.chromeView.webContents.id;
  const sends = h.log.filter((x) => x[0] === 'send' && x[1] === targetChromeId && x[2] === 'tab-load-failure');
  assert.deepEqual(sends, []);
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'visible' && x[1] === 101),
    [['visible', 101, true]]
  );
});

// ---------------------------------------------------------------------------
// Mission 20 Flight 2 Leg 2 (DD7 FD amendment/AC6): the tab-security re-push
// at adopt — its own channel, never a replay of tab-did-navigate.
// ---------------------------------------------------------------------------

test('DD7: a move re-pushes tab-security to the target AFTER adopt-tab (never replaying tab-did-navigate)', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  source.tabViews.get(101).security = 'overridden';

  const result = h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: 2 });
  assert.deepEqual(result, { ok: true, windowId: 2 });

  const targetChromeId = target.chromeView.webContents.id;
  const sends = h.log.filter((x) => x[0] === 'send' && x[1] === targetChromeId);
  const adoptIdx = sends.findIndex((x) => x[2] === 'adopt-tab');
  const securityIdx = sends.findIndex((x) => x[2] === 'tab-security');
  const didNavigateIdx = sends.findIndex((x) => x[2] === 'tab-did-navigate');
  assert.ok(adoptIdx !== -1, 'adopt-tab was sent');
  assert.ok(securityIdx !== -1, 'tab-security was re-pushed');
  assert.ok(securityIdx > adoptIdx, 'the re-push lands strictly AFTER the adopt payload');
  assert.deepEqual(sends[securityIdx][3], { wcId: 101, security: 'overridden' });
  assert.equal(didNavigateIdx, -1, 'tab-did-navigate is never replayed by the adopt path');
});

test('DD7: a move of an entry with no security value yet sends no tab-security re-push', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: 2 });
  const targetChromeId = target.chromeView.webContents.id;
  const sends = h.log.filter((x) => x[0] === 'send' && x[1] === targetChromeId && x[2] === 'tab-security');
  assert.deepEqual(sends, []);
});

// ---------------------------------------------------------------------------
// Mission 20 Flight 2 Leg 4 (DD9): tab-certificate-get — requireChrome +
// ownsTab (the tab-navigate shape), reads entry.certificate's OBSERVER
// WRAPPER (never a bare summary), and never returns a `data`/PEM field.
// ---------------------------------------------------------------------------

test('tab-certificate-get: refuses a non-chrome sender', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101);
  assert.equal(h.ipcMain.invoke('tab-certificate-get', {}, { wcId: 101 }), null);
});

test('tab-certificate-get: refuses a chrome sender that does not own the tab', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const other = h.makeRecord(2);
  h.addTab(source, 101);
  assert.equal(h.ipcMain.invoke('tab-certificate-get', other.chromeView.webContents, { wcId: 101 }), null);
});

test('tab-certificate-get: unknown wcId (no entry) returns null', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101);
  assert.equal(h.ipcMain.invoke('tab-certificate-get', source.chromeView.webContents, { wcId: 999 }), null);
});

test('tab-certificate-get: a wrapper with a null summary counts as absent', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101);
  source.tabViews.get(101).certificate = { verificationResult: 'net::OK', errorCode: 0, summary: null };
  assert.equal(h.ipcMain.invoke('tab-certificate-get', source.chromeView.webContents, { wcId: 101 }), null);
});

test('tab-certificate-get: no observer wrapper and no cert-blocked failure returns null', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101);
  assert.equal(h.ipcMain.invoke('tab-certificate-get', source.chromeView.webContents, { wcId: 101 }), null);
});

test('tab-certificate-get: a trusted (secure) tab returns the observer summary with status=trusted, error undefined', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101);
  const entry = source.tabViews.get(101);
  entry.security = 'secure';
  entry.certificate = {
    verificationResult: 'net::OK',
    errorCode: 0,
    isIssuedByKnownRoot: true,
    summary: { subject: { commonName: 'a.example' }, fingerprints: { sha256: 'AA', sha1: 'BB' }, status: 'trusted' }
  };
  const result = h.ipcMain.invoke('tab-certificate-get', source.chromeView.webContents, { wcId: 101 });
  assert.equal(result.status, 'trusted');
  assert.equal(result.error, undefined);
  assert.equal(result.subject.commonName, 'a.example');
  assert.equal(result.fingerprints.sha256, 'AA');
});

test('tab-certificate-get: an overridden tab returns status=overridden from certOverride.summary, with the certOverride error', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101);
  const entry = source.tabViews.get(101);
  entry.security = 'overridden';
  entry.certOverride = {
    host: 'bad.test',
    port: 443,
    fingerprint: 'AA:BB',
    error: 'ERR_CERT_AUTHORITY_INVALID',
    summary: { subject: { commonName: 'bad.test' }, status: 'overridden', error: 'ERR_CERT_AUTHORITY_INVALID' }
  };
  const result = h.ipcMain.invoke('tab-certificate-get', source.chromeView.webContents, { wcId: 101 });
  assert.equal(result.status, 'overridden');
  assert.equal(result.error, 'ERR_CERT_AUTHORITY_INVALID');
  assert.equal(result.subject.commonName, 'bad.test');
});

// HAT F5: the collision this fix closes — a hostname-keyed OBSERVER entry
// from a prior TRUSTED visit to a DIFFERENT port on the same host must never
// leak into an overridden tab's viewer. Observer says OK for a certificate
// whose subject is 'trusted-other-port.test' (subject A); this tab's OWN
// override is for a different certificate (subject B). The read must return
// subject B (certOverride.summary), never subject A (entry.certificate).
test('tab-certificate-get: an overridden tab never falls back to a hostname-keyed observer entry from a different port (HAT F5 collision)', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101);
  const entry = source.tabViews.get(101);
  entry.security = 'overridden';
  // The observer's stale, hostname-only-keyed OK entry — subject A, a
  // DIFFERENT certificate than the one this tab's own load overrode.
  entry.certificate = {
    verificationResult: 'net::OK',
    errorCode: 0,
    isIssuedByKnownRoot: true,
    summary: { subject: { commonName: 'trusted-other-port.test' }, status: 'trusted' }
  };
  // This load's own override — subject B.
  entry.certOverride = {
    host: '127.0.0.1',
    port: 42525,
    fingerprint: 'CC:DD',
    error: 'ERR_CERT_AUTHORITY_INVALID',
    summary: { subject: { commonName: 'this-load.test' }, status: 'overridden', error: 'ERR_CERT_AUTHORITY_INVALID' }
  };
  const result = h.ipcMain.invoke('tab-certificate-get', source.chromeView.webContents, { wcId: 101 });
  assert.equal(result.status, 'overridden');
  assert.equal(result.subject.commonName, 'this-load.test');
});

test('tab-certificate-get: an overridden tab with no certOverride.summary (e.g. a pre-fix stamp) returns null, never entry.certificate', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101);
  const entry = source.tabViews.get(101);
  entry.security = 'overridden';
  entry.certOverride = { host: 'bad.test', port: 443, fingerprint: 'AA:BB', error: 'ERR_CERT_AUTHORITY_INVALID' };
  entry.certificate = {
    verificationResult: 'net::OK',
    errorCode: 0,
    isIssuedByKnownRoot: true,
    summary: { subject: { commonName: 'wrong.test' }, status: 'trusted' }
  };
  const result = h.ipcMain.invoke('tab-certificate-get', source.chromeView.webContents, { wcId: 101 });
  assert.equal(result, null);
});

test('tab-certificate-get: a cert-blocked interstitial returns entry.loadFailure.cert.summary as-is (status untrusted)', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101);
  const entry = source.tabViews.get(101);
  const summary = { subject: { commonName: 'bad.test' }, status: 'untrusted', error: 'ERR_CERT_AUTHORITY_INVALID' };
  entry.loadFailure = { code: -202, name: 'ERR_CERT_AUTHORITY_INVALID', url: 'https://bad.test/', cert: { summary } };
  // Even a stray observer wrapper on the same entry must be ignored — the
  // cert-blocked branch wins.
  entry.certificate = { summary: { status: 'trusted' } };
  const result = h.ipcMain.invoke('tab-certificate-get', source.chromeView.webContents, { wcId: 101 });
  assert.equal(result, summary);
});

test('tab-certificate-get: the reply never carries a data/PEM field', () => {
  const h = setup();
  const source = h.makeRecord(1);
  h.addTab(source, 101);
  const entry = source.tabViews.get(101);
  entry.security = 'secure';
  entry.certificate = { summary: { subject: {}, status: 'trusted' } };
  const result = h.ipcMain.invoke('tab-certificate-get', source.chromeView.webContents, { wcId: 101 });
  assert.equal('data' in result, false);
  assert.equal(JSON.stringify(result).includes('-----BEGIN'), false);
});

// ---------------------------------------------------------------------------
// Mission 20 Flight 3 Leg 2 (DD1/DD3/DD9): the crash/hang entry fields, the
// guestTakenOver-widened visibility/focus invariant, the adopt re-pushes, and
// the kill-reload verb + the empty-history reload fallback.
// ---------------------------------------------------------------------------

test('tab-create seeds crash: null, hung: false, killRequested: false', async () => {
  const h = setup();
  const source = h.makeRecord(1);
  const wcId = await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'https://example.test/page',
    partition: 'persist:jar-a',
    trusted: false
  });
  const entry = source.tabViews.get(wcId);
  assert.equal(entry.crash, null);
  assert.equal(entry.hung, false);
  assert.equal(entry.killRequested, false);
});

test('AC4/DD1: tab-set-active hides (never shows) an incoming tab carrying a crash, and never focuses it', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  const incoming = h.addTab(record, 102);
  incoming.webContents.destroyed = false;
  record.tabViews.get(102).crash = { reason: 'crashed', exitCode: 139, url: 'https://x.test/' };
  record.activeTabWcId = 101;
  h.log.length = 0;
  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 0, y: 0, width: 900, height: 700 }
  });
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'visible' && x[1] === 102),
    [['visible', 102, false]],
    'applyGuestVisibility (via guestTakenOver) hides a crashed incoming tab'
  );
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'focus-wc' && x[1] === 102),
    [],
    'a crashed incoming tab never receives OS focus'
  );
});

test('AC4/DD1: tab-set-active skips the page-focus re-arm for a crashed incoming tab', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const outgoing = h.addTab(record, 101);
  h.addTab(record, 102);
  record.tabViews.get(102).crash = { reason: 'crashed', exitCode: 139, url: 'https://x.test/' };
  record.activeTabWcId = 101;
  outgoing.webContents.focused = true;
  h.log.length = 0;
  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 0, y: 0, width: 900, height: 700 }
  });
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'focus-wc' && x[1] === 102),
    [],
    'the re-arm is skipped even though the outgoing tab was page-focused'
  );
});

test('AC4/DD1: tab-focus-guest refuses a crashed active tab without calling focus()', async () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  record.tabViews.get(101).crash = { reason: 'crashed', exitCode: 139, url: 'https://x.test/' };
  record.activeTabWcId = 101;
  h.log.length = 0;
  const ok = await h.ipcMain.invoke('tab-focus-guest', record.chromeView.webContents);
  assert.equal(ok, false);
  assert.deepEqual(
    h.log.filter((e) => e[0] === 'focus-wc'),
    []
  );
});

test('AC9/DD9: a move re-pushes tab-crash to the target AFTER adopt-tab when the moved entry carries a crash', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  const crash = { reason: 'crashed', exitCode: 139, url: 'https://x.test/' };
  source.tabViews.get(101).crash = crash;

  const result = h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: 2 });
  assert.deepEqual(result, { ok: true, windowId: 2 });

  const targetChromeId = target.chromeView.webContents.id;
  const sends = h.log.filter((x) => x[0] === 'send' && x[1] === targetChromeId);
  const adoptIdx = sends.findIndex((x) => x[2] === 'adopt-tab');
  const crashIdx = sends.findIndex((x) => x[2] === 'tab-crash');
  assert.ok(adoptIdx !== -1, 'adopt-tab was sent');
  assert.ok(crashIdx !== -1, 'tab-crash was re-pushed');
  assert.ok(crashIdx > adoptIdx, 'the re-push lands strictly AFTER the adopt payload');
  assert.deepEqual(sends[crashIdx][3], { wcId: 101, crash });
});

test('AC9/DD9: a move re-pushes tab-hung to the target AFTER adopt-tab when the moved entry is hung', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  source.tabViews.get(101).hung = true;

  h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: 2 });

  const targetChromeId = target.chromeView.webContents.id;
  const sends = h.log.filter((x) => x[0] === 'send' && x[1] === targetChromeId);
  const adoptIdx = sends.findIndex((x) => x[2] === 'adopt-tab');
  const hungIdx = sends.findIndex((x) => x[2] === 'tab-hung');
  assert.ok(adoptIdx !== -1, 'adopt-tab was sent');
  assert.ok(hungIdx !== -1, 'tab-hung was re-pushed');
  assert.ok(hungIdx > adoptIdx, 'the re-push lands strictly AFTER the adopt payload');
  assert.deepEqual(sends[hungIdx][3], { wcId: 101, hung: true });
});

test('AC9/DD9: a move of a clean (no crash/hung) entry sends neither tab-crash nor tab-hung', () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: 2 });
  const targetChromeId = target.chromeView.webContents.id;
  const sends = h.log.filter(
    (x) => x[0] === 'send' && x[1] === targetChromeId && (x[2] === 'tab-crash' || x[2] === 'tab-hung')
  );
  assert.deepEqual(sends, []);
});

test('AC2: tab-navigate kill-reload sets killRequested then calls forcefullyCrashRenderer', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb: 'kill-reload' });
  assert.equal(record.tabViews.get(101).killRequested, true);
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'force-crash'),
    [['force-crash', 101]]
  );
});

test('AC2 edge case: kill-reload is refused for a TRUSTED (internal) entry', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101, true);
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb: 'kill-reload' });
  assert.notEqual(record.tabViews.get(101).killRequested, true);
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'force-crash'),
    []
  );
});

test('AC2 edge case: kill-reload is refused for a destroyed guest', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const tab = h.addTab(record, 101);
  tab.webContents.destroyed = true;
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb: 'kill-reload' });
  assert.notEqual(record.tabViews.get(101).killRequested, true);
});

test('Edge case: reload falls back to loadURL(effectiveUrl(entry)) when the history is empty', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const tab = h.addTab(record, 101);
  tab.webContents._historyLength = 0;
  tab.webContents.url = 'https://crashed-before-commit.test/';
  record.tabViews.get(101).lastRequestedUrl = 'https://crashed-before-commit.test/';
  h.log.length = 0;
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb: 'reload' });
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'load' || x[0] === 'reload'),
    [['load', 101, 'https://crashed-before-commit.test/']],
    'wc.reload() is a no-op on empty history — loadURL(effectiveUrl(entry)) is the fallback'
  );
});

test('reload calls wc.reload() as before when history is non-empty (no regression)', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const tab = h.addTab(record, 101);
  assert.equal(tab.webContents._historyLength, 1);
  h.log.length = 0;
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb: 'reload' });
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'load' || x[0] === 'reload'),
    [['reload', 101]]
  );
});

// Sortie 03 DD4: the reloadIgnoringCache verb.
const hardLog = (h) => h.log.filter((x) => x[0] === 'load' || x[0] === 'reload' || x[0] === 'reload-ignoring-cache');

test('Sortie 03 DD4: reloadIgnoringCache calls wc.reloadIgnoringCache() once and never wc.reload()', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.log.length = 0;
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb: 'reloadIgnoringCache', args: [] });
  assert.deepEqual(hardLog(h), [['reload-ignoring-cache', 101]]);
});

test('Sortie 03 DD4: reloadIgnoringCache with empty history falls back to loadURL(effectiveUrl(entry))', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const tab = h.addTab(record, 101);
  tab.webContents._historyLength = 0;
  tab.webContents.url = 'https://crashed-before-commit.test/';
  record.tabViews.get(101).lastRequestedUrl = 'https://crashed-before-commit.test/';
  h.log.length = 0;
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb: 'reloadIgnoringCache' });
  assert.deepEqual(hardLog(h), [['load', 101, 'https://crashed-before-commit.test/']]);
});

test('Sortie 03 DD4: reloadIgnoringCache ignores args (no loadURL to a supplied URL)', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.log.length = 0;
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, {
    wcId: 101,
    verb: 'reloadIgnoringCache',
    args: ['https://evil.example']
  });
  assert.deepEqual(hardLog(h), [['reload-ignoring-cache', 101]]);
});

test('Sortie 03 DD4: reloadIgnoringCache is a no-op for a destroyed wc or a non-owning sender', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const other = h.makeRecord(2);
  const tab = h.addTab(record, 101);
  h.log.length = 0;
  h.ipcMain.send('tab-navigate', other.chromeView.webContents, { wcId: 101, verb: 'reloadIgnoringCache' });
  assert.deepEqual(hardLog(h), [], "a foreign chrome cannot drive another window's tab");
  tab.webContents.destroyed = true;
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb: 'reloadIgnoringCache' });
  assert.deepEqual(hardLog(h), []);
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 999, verb: 'reloadIgnoringCache' });
  assert.deepEqual(hardLog(h), []);
});

// ---------------------------------------------------------------------------
// AC4 — grep-AC: every bare `entry.loadFailure` read across src/main/ is one
// of the known, exempt state-management sites (never a focus/visibility
// site, which now reads guestTakenOver(entry) exclusively).
// ---------------------------------------------------------------------------

test('AC4 grep-AC: entry.loadFailure occurrences in src/main/ are confined to the exempt files, at the expected count', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const repoRoot = path.join(__dirname, '..', '..');
  const mainDir = path.join(repoRoot, 'src', 'main');

  /** Recursively list every .js file under `dir`. */
  function listJsFiles(dir) {
    const out = [];
    for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, name.name);
      if (name.isDirectory()) out.push(...listJsFiles(full));
      else if (name.isFile() && name.name.endsWith('.js')) out.push(full);
    }
    return out;
  }

  // The exempt sites (flight.md DD1 / the leg's AC4): the entry literal, the
  // cert-summary reads, and the adopt re-push in register-tab-ipc.js; the
  // did-start-navigation/did-fail-load stamps in guest-wiring.js; the
  // cert-override-proceed cert read in register-overlay-ipc.js; and a
  // documentation comment in tab-entry-url.js. Counts are occurrence counts
  // (grep -o), not line counts — a real regression (a new bare read at a
  // focus/visibility site) changes one of these numbers.
  const EXPECTED = {
    'register-tab-ipc.js': 4,
    'guest-wiring.js': 6,
    'register-overlay-ipc.js': 2,
    'tab-entry-url.js': 1
  };

  const actual = {};
  for (const file of listJsFiles(mainDir)) {
    const src = fs.readFileSync(file, 'utf8');
    const count = (src.match(/entry\.loadFailure/g) || []).length;
    if (count > 0) actual[path.basename(file)] = count;
  }

  assert.deepEqual(
    actual,
    EXPECTED,
    'entry.loadFailure occurrences drifted outside the exempt state-management sites — a new hit is real; ' +
      'every focus/visibility site must read guestTakenOver(entry) instead'
  );
});

test('AC4: guestTakenOver is the predicate at the four main-side focus/visibility sites (source-scan)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const repoRoot = path.join(__dirname, '..', '..');

  const registerTabIpcSrc = fs.readFileSync(path.join(repoRoot, 'src/main/register-tab-ipc.js'), 'utf8');
  const windowFactorySrc = fs.readFileSync(path.join(repoRoot, 'src/main/window-factory.js'), 'utf8');

  // applyGuestVisibility, tab-focus-guest, and the tab-set-active re-arm all
  // live in register-tab-ipc.js; isFindableTab lives in window-factory.js.
  const occurrences = (registerTabIpcSrc.match(/guestTakenOver\(entry\)/g) || []).length;
  assert.equal(
    occurrences,
    3,
    'expected exactly 3 guestTakenOver(entry) call sites in register-tab-ipc.js: applyGuestVisibility, ' +
      'tab-focus-guest, the tab-set-active re-arm'
  );
  assert.ok(
    /guestTakenOver\(entry\)/.test(windowFactorySrc),
    'window-factory.js isFindableTab must read guestTakenOver(entry)'
  );
});

// ---------------------------------------------------------------------------
// Mission 20 Flight 3 Leg 3 (DD5): queueChromeSend / createSendOrQueue /
// pushTabStateFor — the module-level exports shared by guest-wiring.js's
// sendToChrome, the move/adopt block above, and chrome-recovery.js's
// buildRecoveryAdopts.
// ---------------------------------------------------------------------------

function makeSimpleRecord({ booted = true } = {}) {
  const sent = [];
  return {
    bootConfigServed: booted,
    pendingChromeSends: [],
    chromeView: { webContents: { isDestroyed: () => false, send: (ch, p) => sent.push([ch, p]) } },
    sent
  };
}

test('queueChromeSend: booted record sends immediately via the chrome webContents', () => {
  const record = makeSimpleRecord({ booted: true });
  queueChromeSend(record, () => ['tab-title', { wcId: 1, title: 'A' }]);
  assert.deepEqual(record.sent, [['tab-title', { wcId: 1, title: 'A' }]]);
  assert.deepEqual(record.pendingChromeSends, []);
});

test('queueChromeSend: unbooted record queues the thunk instead of sending', () => {
  const record = makeSimpleRecord({ booted: false });
  const build = () => ['tab-title', { wcId: 1, title: 'A' }];
  queueChromeSend(record, build);
  assert.deepEqual(record.sent, []);
  assert.equal(record.pendingChromeSends.length, 1);
  assert.equal(record.pendingChromeSends[0], build);
});

test('queueChromeSend: a destroyed chrome webContents drops the send silently (booted branch)', () => {
  const record = makeSimpleRecord({ booted: true });
  record.chromeView.webContents.isDestroyed = () => true;
  assert.doesNotThrow(() => queueChromeSend(record, () => ['tab-title', { wcId: 1, title: 'A' }]));
  assert.deepEqual(record.sent, []);
});

test('queueChromeSend: a chromeRecoveryPaused record drops the message rather than sending or queueing (acceptance-run fix pass F1)', () => {
  const bootedPaused = makeSimpleRecord({ booted: true });
  bootedPaused.chromeRecoveryPaused = true;
  queueChromeSend(bootedPaused, () => ['tab-title', { wcId: 1, title: 'A' }]);
  assert.deepEqual(bootedPaused.sent, []);
  assert.deepEqual(bootedPaused.pendingChromeSends, []);

  const unbootedPaused = makeSimpleRecord({ booted: false });
  unbootedPaused.chromeRecoveryPaused = true;
  queueChromeSend(unbootedPaused, () => ['tab-title', { wcId: 1, title: 'A' }]);
  assert.deepEqual(unbootedPaused.sent, []);
  assert.deepEqual(unbootedPaused.pendingChromeSends, []);
});

test('createSendOrQueue: resolves the owning record by wcId and routes through queueChromeSend', () => {
  const record = makeSimpleRecord({ booted: true });
  const registry = { getWindowForGuest: (wcId) => (wcId === 42 ? record : null) };
  const sendOrQueue = createSendOrQueue(registry);
  sendOrQueue(42, 'tab-crash', { wcId: 42, crash: { reason: 'crashed' } });
  assert.deepEqual(record.sent, [['tab-crash', { wcId: 42, crash: { reason: 'crashed' } }]]);
});

test('createSendOrQueue: unbooted → queued; replayed once the record boots (flushed in insertion order)', () => {
  const record = makeSimpleRecord({ booted: false });
  const registry = { getWindowForGuest: () => record };
  const sendOrQueue = createSendOrQueue(registry);
  sendOrQueue(1, 'tab-title', { wcId: 1, title: 'first' });
  sendOrQueue(1, 'tab-loading', { wcId: 1, loading: true });
  assert.deepEqual(record.sent, []);
  // Simulate window-boot-config's flush.
  record.bootConfigServed = true;
  for (const build of record.pendingChromeSends.splice(0)) {
    const [ch, p] = build();
    record.chromeView.webContents.send(ch, p);
  }
  assert.deepEqual(record.sent, [
    ['tab-title', { wcId: 1, title: 'first' }],
    ['tab-loading', { wcId: 1, loading: true }]
  ]);
});

test('createSendOrQueue: an unresolvable wcId (no owning record) is a silent no-op', () => {
  const registry = { getWindowForGuest: () => null };
  const sendOrQueue = createSendOrQueue(registry);
  assert.doesNotThrow(() => sendOrQueue(999, 'tab-title', { wcId: 999, title: 'ghost' }));
});

test('pushTabStateFor: sends only the SET fields, then nav-state unconditionally', () => {
  const wc = {
    isDestroyed: () => false,
    isDevToolsOpened: () => false,
    navigationHistory: { canGoBack: () => true, canGoForward: () => false }
  };
  const entry = { loadFailure: null, security: 'secure', crash: null, hung: false };
  const out = [];
  const send = (ch, build) => out.push([ch, build()]);
  pushTabStateFor({}, 5, entry, wc, send);
  assert.deepEqual(out, [
    ['tab-security', { wcId: 5, security: 'secure' }],
    ['devtools-state-changed', { wcId: 5, open: false }],
    ['tab-nav-state', { wcId: 5, canGoBack: true, canGoForward: false }]
  ]);
});

test('C4: pushTabStateFor re-pushes the crash with a credential-free address', () => {
  const wc = {
    isDestroyed: () => false,
    isDevToolsOpened: () => false,
    navigationHistory: { canGoBack: () => false, canGoForward: () => false }
  };
  const entry = { crash: { reason: 'crashed', exitCode: 1, url: 'https://u:p@a.example/' } };
  const out = [];
  pushTabStateFor({}, 5, entry, wc, (ch, build) => out.push([ch, build()]));
  assert.equal(out.find((o) => o[0] === 'tab-crash')[1].crash.url, 'https://a.example/');
  assert.equal(entry.crash.url, 'https://u:p@a.example/');
});

test('pushTabStateFor: all four optional fields set → all four re-pushed, then nav-state', () => {
  const wc = {
    isDestroyed: () => false,
    isDevToolsOpened: () => false,
    navigationHistory: { canGoBack: () => false, canGoForward: () => true }
  };
  const entry = {
    loadFailure: { code: -1, name: 'refused' },
    security: 'insecure',
    crash: { reason: 'crashed', exitCode: 139, url: 'https://a.example/' },
    hung: true
  };
  const out = [];
  const send = (ch, build) => out.push([ch, build()]);
  pushTabStateFor({}, 5, entry, wc, send);
  assert.deepEqual(
    out.map((o) => o[0]),
    ['tab-load-failure', 'tab-security', 'tab-crash', 'tab-hung', 'devtools-state-changed', 'tab-nav-state']
  );
});

test('pushTabStateFor: nothing set beyond nav-state → devtools-state then nav-state', () => {
  const wc = {
    isDestroyed: () => true,
    isDevToolsOpened: () => {
      throw new Error('destroyed');
    },
    navigationHistory: { canGoBack: () => false, canGoForward: () => false }
  };
  const entry = { loadFailure: null, security: null, crash: null, hung: false };
  const out = [];
  const send = (ch, build) => out.push([ch, build()]);
  pushTabStateFor({}, 5, entry, wc, send);
  assert.deepEqual(out, [
    ['devtools-state-changed', { wcId: 5, open: false }],
    ['tab-nav-state', { wcId: 5, canGoBack: false, canGoForward: false }]
  ]);
});

// ---------------------------------------------------------------------------
test('pushTabStateFor: re-pushes devtools-state-changed with the open boolean, read at delivery (squawk 0211)', () => {
  let open = true;
  const wc = {
    isDestroyed: () => false,
    isDevToolsOpened: () => open,
    navigationHistory: { canGoBack: () => false, canGoForward: () => false }
  };
  const out = [];
  pushTabStateFor({}, 7, {}, wc, (ch, build) => out.push([ch, build]));
  open = false;
  assert.deepEqual(out.find((o) => o[0] === 'devtools-state-changed')[1](), { wcId: 7, open: false });
  open = true;
  assert.deepEqual(out.find((o) => o[0] === 'devtools-state-changed')[1](), { wcId: 7, open: true });
});

test('pushTabStateFor: a destroyed contents does not throw and reports devtools closed', () => {
  const wc = {
    isDestroyed: () => true,
    isDevToolsOpened: () => {
      throw new Error('Object has been destroyed');
    },
    navigationHistory: {}
  };
  const out = [];
  assert.doesNotThrow(() => pushTabStateFor({}, 7, {}, wc, (ch, build) => out.push([ch, build()])));
  assert.deepEqual(out[0], ['devtools-state-changed', { wcId: 7, open: false }]);
});

// Sortie 06 Leg 1 (AC8 / AC13): the corner save prompt's hide/restore matrix. Each row is a
// handler-level call-order test over recording fakes.
// ---------------------------------------------------------------------------

const idx = (h, pred) => h.log.findIndex(pred);
const ev =
  (name, ...rest) =>
  (x) =>
    x[0] === name && rest.every((v, i) => x[i + 1] === v);

function primedSwitch(h) {
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  record.tabViews.get(101).active = true;
  record.promptWcId = 101;
  record.promptVisible = true;
  h.log.length = 0;
  return record;
}

test("Sortie 06 AC8: a tab SWITCH closes the prompt (tab-switch) BEFORE the find/sheet/prompt syncBounds fan-out, then drops the OUTGOING tab's captures", () => {
  const h = setup();
  const record = primedSwitch(h);
  record.findOverlay.isSessionActive = (wcId) => wcId === 102;
  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 0, y: 89, width: 1200, height: 711 }
  });
  const closeP = idx(h, ev('close-prompt', 1, 'tab-switch'));
  assert.ok(closeP !== -1, 'prompt closed with tab-switch');
  assert.ok(closeP < idx(h, ev('sync-find')), 'prompt close precedes find syncBounds');
  assert.ok(closeP < idx(h, ev('sync-menu')), 'prompt close precedes sheet syncBounds');
  assert.ok(closeP < idx(h, ev('sync-prompt')), 'prompt close precedes its own syncBounds');
  assert.ok(closeP < idx(h, ev('close-menu')), 'and the sheet close');
  assert.ok(closeP < idx(h, ev('drop-captures', 101)), 'close reason wins over the capture drop');
  assert.equal(h.log.some(ev('show-prompt')), false, 'a switch never re-raises the (closed) prompt');
});

test('Sortie 06 AC8: same-tab re-activation re-raise order: guest add -> find show -> prompt sync -> prompt show -> sheet show -> tear-off show', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  record.activeTabWcId = 101;
  record.tabViews.get(101).active = true;
  record.findOverlay.isSessionActive = (wcId) => wcId === 101;
  record.promptWcId = 101;
  record.promptVisible = true;
  record.sheet.isMenuOpen = () => true;
  record.tearoffOverlay.isVisible = () => true;
  h.log.length = 0;
  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 101,
    bounds: { x: 0, y: 89, width: 1200, height: 711 }
  });
  const order = [
    idx(h, ev('add-view', 1, 101)),
    idx(h, ev('show-find')),
    idx(h, ev('sync-prompt')),
    idx(h, ev('show-prompt')),
    idx(h, ev('show-menu')),
    idx(h, ev('show-tearoff'))
  ];
  assert.ok(
    order.every((i) => i !== -1),
    `all present: ${order}`
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    'strictly ascending re-raise order'
  );
  assert.equal(h.log.some(ev('close-prompt')), false, 'same-tab re-activation never closes the prompt');
  assert.equal(h.log.some(ev('drop-captures')), false, 'nor drops captures');
});

test('Sortie 06 AC13: tab-hide closes the prompt (tab-hide) FIRST, then drops the tab captures', () => {
  const h = setup();
  const record = primedSwitch(h);
  h.ipcMain.send('tab-hide', record.chromeView.webContents, 101);
  const closeP = idx(h, ev('close-prompt', 1, 'tab-hide'));
  assert.ok(closeP !== -1);
  assert.ok(closeP < idx(h, ev('hide-find')));
  assert.ok(closeP < idx(h, ev('close-menu')));
  assert.ok(closeP < idx(h, ev('drop-captures', 101)));
});

test('Sortie 06 AC13: tab-close closes the prompt (tab-close) BEFORE the existing capture drop', () => {
  const h = setup();
  const record = primedSwitch(h);
  h.ipcMain.send('tab-close', record.chromeView.webContents, 101, 0);
  const closeP = idx(h, ev('close-prompt', 1, 'tab-close'));
  assert.ok(closeP !== -1);
  assert.ok(closeP < idx(h, ev('drop-captures', 101)));
});

test("Sortie 06 AC13: the helper is a NO-OP for the prompt when it shows a DIFFERENT tab, but the outgoing tab's captures STILL drop", () => {
  const h = setup();
  const record = primedSwitch(h);
  record.promptWcId = 999; // the prompt shows some other tab's capture
  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 0, y: 89, width: 1200, height: 711 }
  });
  assert.equal(h.log.some(ev('close-prompt')), false, 'prompt untouched');
  assert.ok(h.log.some(ev('drop-captures', 101)), 'outgoing tab captures dropped regardless');
});

test("Sortie 06 AC13: tab-create attach re-raises a visible prompt strictly after the new guest's add", async () => {
  const h = setup();
  const record = h.makeRecord(1);
  record.promptWcId = 5;
  record.promptVisible = true;
  h.log.length = 0;
  const wcId = await h.ipcMain.invoke('tab-create', record.chromeView.webContents, {
    url: 'https://example.test/',
    partition: 'persist:jar-a',
    trusted: false
  });
  const add = idx(h, ev('add-view', 1, wcId));
  const show = idx(h, ev('show-prompt', 1));
  assert.ok(add !== -1 && show > add);
});

test('Sortie 06 AC11: tab-set-bounds on the ACTIVE tab syncs the prompt (store always, apply while visible)', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  h.log.length = 0;
  h.ipcMain.send('tab-set-bounds', record.chromeView.webContents, {
    wcId: 101,
    bounds: { x: 0, y: 89, width: 1200, height: 711 }
  });
  assert.ok(h.log.some(ev('sync-prompt', 1)));
  h.log.length = 0;
  h.ipcMain.send('tab-set-bounds', record.chromeView.webContents, {
    wcId: 102,
    bounds: { x: 0, y: 89, width: 1200, height: 711 }
  });
  assert.equal(h.log.some(ev('sync-prompt')), false, "a background tab's bounds never reach the prompt");
});

test("Sortie 06 AC13: moving the prompt's tab closes the SOURCE prompt (tab-moved) before force-exit and the re-parent; captures drop", () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  h.addTab(source, 102);
  source.activeTabWcId = 101;
  source.promptWcId = 101;
  source.promptVisible = true;
  h.log.length = 0;
  h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: target.win.id });
  const closeP = idx(h, ev('close-prompt', 1, 'tab-moved'));
  assert.ok(closeP !== -1);
  assert.ok(closeP < idx(h, ev('force-exit')));
  assert.ok(closeP < idx(h, ev('add-view', 2, 101)), 'before the re-parent');
  assert.ok(h.log.some(ev('drop-captures', 101)));
});

test("Sortie 06 AC13: a move INTO a target that deactivates its previous tab closes the TARGET prompt (tab-switch) and drops that tab's captures", () => {
  const h = setup();
  const source = h.makeRecord(1);
  const target = h.makeRecord(2);
  h.addTab(source, 101);
  h.addTab(source, 102);
  h.addTab(target, 201);
  target.activeTabWcId = 201;
  target.tabViews.get(201).active = true;
  target.promptWcId = 201;
  target.promptVisible = true;
  h.log.length = 0;
  h.ipcMain.invoke('tab-move-to-window', source.chromeView.webContents, { wcId: 101, windowId: target.win.id });
  const closeT = idx(h, ev('close-prompt', 2, 'tab-switch'));
  assert.ok(closeT !== -1, 'target prompt closed');
  assert.ok(idx(h, ev('close-menu', 2, 'tab-switch')) !== -1);
  assert.ok(h.log.some(ev('drop-captures', 201)), "the target's previous tab captures dropped");
});

test('Sortie 06 AC13: navigation inside the tab (a did-navigate) neither closes the prompt nor drops captures - nothing in the tab-ipc handlers is wired to it', () => {
  const h = setup();
  const record = primedSwitch(h);
  record.tabViews.get(101).view.webContents.emit('did-navigate');
  assert.equal(h.log.some(ev('close-prompt')), false);
  assert.equal(h.log.some(ev('drop-captures')), false);
});

// Mission 23 Flight 1 (`ipc-gate-complete`, NF7): tab-history-snapshot is OWNING-chrome.
test('tab-history-snapshot: the owning chrome reads its tab; another window chrome, a non-tab id and a page get null', async () => {
  const h = setup();
  const a = h.makeRecord(1);
  const b = h.makeRecord(2);
  h.addTab(a, 101);
  const own = await h.ipcMain.invoke('tab-history-snapshot', a.chromeView.webContents, { webContentsId: 101 });
  assert.deepEqual(own, { entries: [{ url: 'https://tab-101.test/' }], index: 0 });
  assert.equal(await h.ipcMain.invoke('tab-history-snapshot', b.chromeView.webContents, { webContentsId: 101 }), null);
  assert.equal(await h.ipcMain.invoke('tab-history-snapshot', a.chromeView.webContents, { webContentsId: 10 }), null);
  assert.equal(
    await h.ipcMain.invoke('tab-history-snapshot', a.chromeView.webContents, { webContentsId: '101' }),
    null
  );
  assert.equal(await h.ipcMain.invoke('tab-history-snapshot', a.chromeView.webContents, undefined), null);
  assert.equal(await h.ipcMain.invoke('tab-history-snapshot', { id: 999 }, { webContentsId: 101 }), null);
});

// Mission 23 Flight 1 (leg `downloads`): the session -> partition write is one additive statement at tab creation.
test("tab-create records the new web tab's partition against its session; an internal tab records none", async () => {
  const h = setup();
  const source = h.makeRecord(1);
  await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'https://example.test/',
    partition: 'persist:jar-a',
    trusted: false
  });
  const notes = h.log.filter((x) => x[0] === 'note-partition');
  assert.equal(notes.length, 1);
  assert.equal(notes[0][1], h.views[0].webContents.session, "the new view's own session");
  assert.equal(notes[0][2], 'persist:jar-a');
  assert.ok(
    h.log.findIndex((x) => x[0] === 'note-partition') < h.log.findIndex((x) => x[0] === 'wire-guest'),
    'written before the guest is wired and navigated'
  );
  await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'goldfinch://settings',
    partition: 'ignored',
    trusted: true
  });
  assert.equal(h.log.filter((x) => x[0] === 'note-partition').length, 1, 'no partition noted for the internal tab');
});

// Squawk 0178: closing the focused ACTIVE tab must carry its page focus to the next tab-set-active.
function squawk0178Switch(h, record, wcId) {
  h.ipcMain.send('tab-set-active', record.chromeView.webContents, {
    wcId,
    bounds: { x: 0, y: 0, width: 900, height: 700 }
  });
}
function squawk0178Focuses(h, wcId) {
  return h.log.filter((x) => x[0] === 'focus-wc' && x[1] === wcId);
}

test('squawk 0178: closing the focused active tab then tab-set-active focuses the incoming guest', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const closing = h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  closing.webContents.focused = true;
  h.ipcMain.send('tab-close', record.chromeView.webContents, 101, -1);
  assert.equal(record.activeTabWcId, null);
  h.log.length = 0;
  squawk0178Switch(h, record, 102);
  assert.equal(squawk0178Focuses(h, 102).length, 1);
});

test('squawk 0178: closing an UNfocused active tab does not focus the incoming guest', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  h.ipcMain.send('tab-close', record.chromeView.webContents, 101, -1);
  h.log.length = 0;
  squawk0178Switch(h, record, 102);
  assert.deepEqual(squawk0178Focuses(h, 102), []);
});

test('squawk 0178: the carry is cleared after one tab-set-active', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const closing = h.addTab(record, 101);
  h.addTab(record, 102);
  h.addTab(record, 103);
  record.activeTabWcId = 101;
  closing.webContents.focused = true;
  h.ipcMain.send('tab-close', record.chromeView.webContents, 101, -1);
  squawk0178Switch(h, record, 102);
  h.log.length = 0;
  squawk0178Switch(h, record, 103); // outgoing 102 is not focused
  assert.deepEqual(squawk0178Focuses(h, 103), []);
});

test('squawk 0178: closing a NON-active focused tab does not set the carry', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  const other = h.addTab(record, 102);
  h.addTab(record, 103);
  record.activeTabWcId = 101;
  other.webContents.focused = true;
  h.ipcMain.send('tab-close', record.chromeView.webContents, 102, -1);
  assert.ok(!record.pageFocusCarryAt);
  h.log.length = 0;
  squawk0178Switch(h, record, 103); // outgoing 101 unfocused
  assert.deepEqual(squawk0178Focuses(h, 103), []);
});

test('squawk 0178: a taken-over incoming tab after a focused close leaves the guest unfocused (chrome focused at close)', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const closing = h.addTab(record, 101);
  h.addTab(record, 102);
  record.tabViews.get(102).crash = { reason: 'crashed', exitCode: 139, url: 'https://x.test/' };
  record.activeTabWcId = 101;
  closing.webContents.focused = true;
  h.ipcMain.send('tab-close', record.chromeView.webContents, 101, -1);
  h.log.length = 0;
  squawk0178Switch(h, record, 102);
  assert.deepEqual(squawk0178Focuses(h, 102), []);
});

test('squawk 0178: a focused active close focuses the chrome at close time, with no tab-set-active following', () => {
  const h = setup();
  const record = h.makeRecord(1);
  const closing = h.addTab(record, 101);
  record.activeTabWcId = 101;
  closing.webContents.focused = true;
  h.log.length = 0;
  h.ipcMain.send('tab-close', record.chromeView.webContents, 101, -1);
  assert.equal(squawk0178Focuses(h, 10).length, 1);
});

test('squawk 0178: an unfocused close does not focus the chrome', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101);
  record.activeTabWcId = 101;
  h.log.length = 0;
  h.ipcMain.send('tab-close', record.chromeView.webContents, 101, -1);
  assert.deepEqual(squawk0178Focuses(h, 10), []);
});

test('squawk 0178: a tab-set-active arriving after the carry window does not focus the incoming guest', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const h = setup();
  const record = h.makeRecord(1);
  const closing = h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  closing.webContents.focused = true;
  h.ipcMain.send('tab-close', record.chromeView.webContents, 101, -1);
  t.mock.timers.tick(501);
  h.log.length = 0;
  squawk0178Switch(h, record, 102);
  assert.deepEqual(squawk0178Focuses(h, 102), []);
});

test('squawk 0178: a tab-set-active inside the carry window still focuses the incoming guest', (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const h = setup();
  const record = h.makeRecord(1);
  const closing = h.addTab(record, 101);
  h.addTab(record, 102);
  record.activeTabWcId = 101;
  closing.webContents.focused = true;
  h.ipcMain.send('tab-close', record.chromeView.webContents, 101, -1);
  t.mock.timers.tick(100);
  h.log.length = 0;
  squawk0178Switch(h, record, 102);
  assert.equal(squawk0178Focuses(h, 102).length, 1);
});

// ---- Mission 26 Flight 1 (leg `pdf-links-open`): DD14 stamp and DD16 operator-navigation mark ----------------------

const { createDownloadMarkers: createMarkersForTabIpc } = require('../../src/main/download-markers');

test('DD16: each of the six tab-navigate verbs writes the operator-navigation mark; stop and a refused loadURL do not', () => {
  const verbs = [
    ['loadURL', ['https://example.test/']],
    ['reload', []],
    ['reloadIgnoringCache', []],
    ['goBack', []],
    ['goForward', []],
    ['kill-reload', []]
  ];
  for (const [verb, args] of verbs) {
    const downloadMarkers = createMarkersForTabIpc();
    const h = setup({ downloadMarkers });
    const record = h.makeRecord(1);
    h.addTab(record, 101, false);
    assert.equal(downloadMarkers.hasOperatorNavigation(101), false);
    h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb, args });
    assert.equal(downloadMarkers.hasOperatorNavigation(101), true, verb);
  }
  const downloadMarkers = createMarkersForTabIpc();
  const h = setup({ downloadMarkers });
  const record = h.makeRecord(1);
  h.addTab(record, 101, false);
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb: 'stop', args: [] });
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, {
    wcId: 101,
    verb: 'loadURL',
    args: ['javascript:alert(1)']
  });
  assert.equal(downloadMarkers.hasOperatorNavigation(101), false, 'stop and a refused address write nothing');
});

test('DD16: a tab-navigate from a non-owning sender writes no mark', () => {
  const downloadMarkers = createMarkersForTabIpc();
  const h = setup({ downloadMarkers });
  const a = h.makeRecord(1);
  const b = h.makeRecord(2);
  h.addTab(a, 101, false);
  h.ipcMain.send('tab-navigate', b.chromeView.webContents, { wcId: 101, verb: 'reload', args: [] });
  h.ipcMain.send('tab-navigate', {}, { wcId: 101, verb: 'reload', args: [] });
  assert.equal(downloadMarkers.hasOperatorNavigation(101), false);
});

test('DD16: with no marker store the verbs still work', () => {
  const h = setup();
  const record = h.makeRecord(1);
  h.addTab(record, 101, false);
  h.log.length = 0;
  h.ipcMain.send('tab-navigate', record.chromeView.webContents, { wcId: 101, verb: 'goBack', args: [] });
  assert.deepEqual(
    h.log.filter((x) => x[0] === 'back'),
    [['back', 101]]
  );
});

test('DD14: a scriptOpened tab-create takes one FIFO entry and stamps the tabViews entry; no flag, no stamp', async () => {
  const downloadMarkers = createMarkersForTabIpc();
  const h = setup({ downloadMarkers });
  const source = h.makeRecord(1);
  const chrome = source.chromeView.webContents;
  const url = 'https://opened.test/file';
  downloadMarkers.pushPageOpen(url, true);
  const stamped = await h.ipcMain.invoke('tab-create', chrome, {
    url,
    partition: 'persist:jar-a',
    trusted: false,
    scriptOpened: true
  });
  assert.deepEqual(source.tabViews.get(stamped).pageOpened, { clicked: true });
  // an empty FIFO stamps UNCLICKED (fail closed)
  const empty = await h.ipcMain.invoke('tab-create', chrome, {
    url,
    partition: 'persist:jar-a',
    trusted: false,
    scriptOpened: true
  });
  assert.deepEqual(source.tabViews.get(empty).pageOpened, { clicked: false });
  // a create without the flag is not stamped, and does not consume an entry
  downloadMarkers.pushPageOpen(url, true);
  const plain = await h.ipcMain.invoke('tab-create', chrome, { url, partition: 'persist:jar-a', trusted: false });
  assert.equal('pageOpened' in source.tabViews.get(plain), false);
  assert.deepEqual(downloadMarkers.shiftPageOpen(url), { clicked: true }, 'the entry is still there');
  // scriptOpened: "true" (a string) refuses the create
  assert.equal(
    await h.ipcMain.invoke('tab-create', chrome, {
      url,
      partition: 'persist:jar-a',
      trusted: false,
      scriptOpened: 'true'
    }),
    null
  );
});

test('DD14: a scriptOpened create without a marker store builds the tab with no stamp', async () => {
  const h = setup();
  const source = h.makeRecord(1);
  const id = await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url: 'https://opened.test/file',
    partition: 'persist:jar-a',
    trusted: false,
    scriptOpened: true
  });
  assert.equal('pageOpened' in source.tabViews.get(id), false);
});

// ---- Mission 26 Flight 1: the stamp END TO END, from its own trigger (not a prebuilt fact) ----------------------
//
// guest `input-event` (or none) -> that guest's REAL `setWindowOpenHandler` with `details.url` -> the REAL page-open
// store -> `tab-create` with the payload the chrome would send (`scriptOpened: true`) -> a `will-download` for the
// NEW contents through the REAL registrar, whose `getURLChain()` is spelled independently of the opener's URL.

test('DD14 end to end: clicked window open -> save; unclicked -> block; a second unclicked open of the same URL -> block', async () => {
  const { createGuestWiring } = require('../../src/main/guest-wiring');
  const { createPopupRegistry } = require('../../src/main/popup-registry');
  const { registerDownloadIpc } = require('../../src/main/register-download-ipc');
  const { makeTestRevealGate } = require('../helpers/reveal-gate-fixture');
  const { isSafeTabUrl } = require('../../src/shared/url-safety');
  const path = require('node:path');

  const clock = { t: 1_000_000 };
  const downloadMarkers = createMarkersForTabIpc({ now: () => clock.t });
  const h = setup({ downloadMarkers });
  const source = h.makeRecord(1);
  const chrome = source.chromeView.webContents;
  h.addTab(source, 90, false);
  const opener = Object.assign(new EventEmitter(), {
    id: 90,
    session: {},
    openHandler: null,
    setWindowOpenHandler(fn) {
      this.openHandler = fn;
    },
    isDestroyed: () => false
  });
  const popupRegistry = createPopupRegistry();
  const pushed = [];
  const wiring = createGuestWiring({
    registry: h.registry,
    chromeForTab: () => ({ send: (channel, payload) => pushed.push([channel, payload]), focus() {} }),
    popupRegistry,
    isSafeTabUrl,
    isInternalPageUrl: () => false,
    isInternalContents: () => false,
    downloadMarkers,
    logger: { warn() {} }
  });
  wiring.wireGuestContents(opener);

  // The opener page calls window.open(url) as a tab (foreground-tab, no features).
  const OPEN_URL = 'https://opened.example/export';
  const openDetails = { url: OPEN_URL, frameName: '', features: '', disposition: 'foreground-tab' };

  // main.js's own pageOpenStampOf, verbatim shape.
  const pageOpenStampOf = (id) => {
    const tab = h.registry.getWindowForGuest(id)?.tabViews.get(id);
    return tab?.pageOpened ?? popupRegistry.getByWcId(id)?.pageOpened ?? null;
  };

  // The real registrar over the real store.
  const traces = [];
  const effects = [];
  const ipcMain = { handle() {}, on() {} };
  const { wireDownloadHandler } = registerDownloadIpc({
    ipcMain,
    gate: makeTestGate({ ipcMain, registry: h.registry }),
    registry: h.registry,
    getTabContents: () => null,
    path,
    fs: { existsSync: () => false },
    sanitizeFilename: (n) => n,
    isWithinDir: () => true,
    dialog: {},
    shell: {},
    getDownloadsPath: () => '/downloads',
    getDownloadsManager: () => ({ register: () => 1, update() {}, finalize() {}, listAll: () => [] }),
    buildRegisterRecord: () => ({}),
    buildProgressPayload: () => ({}),
    buildDonePayload: () => ({}),
    broadcast() {},
    registerInternalHandler() {},
    sessionFromPartition: () => ({}),
    getJars: () => [],
    partitionFromStoragePath: () => null,
    isPartitionLive: () => false,
    revealGate: makeTestRevealGate().gate,
    isWebGuestWcId: (id) => h.registry.getWindowForGuest(id)?.tabViews.get(id)?.trusted === false,
    downloadMarkers,
    isSafeTabUrl,
    pageOpenStampOf,
    trace: (line) => traces.push(line),
    now: () => 1000,
    logger: { warn() {} }
  });
  const sess = {
    listeners: new Map(),
    on(name, fn) {
      this.listeners.set(name, fn);
    }
  };
  wireDownloadHandler(sess);

  // One round: the page opens OPEN_URL, the chrome creates the tab, the new tab's FIRST load is a text attachment.
  async function round({ click }) {
    pushed.length = 0;
    if (click) opener.emit('input-event', {}, { type: 'mouseDown' });
    clock.t += 1000;
    assert.deepEqual(opener.openHandler(openDetails), { action: 'deny' });
    const [channel, payload] = pushed.find((p) => p[0] === 'open-tab');
    assert.equal(channel, 'open-tab');
    // The chrome's onOpenTab -> createTab(..., { scriptOpened: true }) -> tabCreate payload.
    const wcId = await h.ipcMain.invoke('tab-create', chrome, {
      url: payload.url,
      partition: 'persist:jar-a',
      trusted: false,
      scriptOpened: true
    });
    const contents = source.tabViews.get(wcId).view.webContents;
    contents.url = ''; // nothing committed yet
    const effectsBefore = effects.length;
    const event = {
      prevented: false,
      preventDefault() {
        this.prevented = true;
      }
    };
    // Built independently of OPEN_URL: default port spelled out, trailing path kept.
    const chain = ['https://opened.example:443/export'];
    const item = {
      getURL: () => chain.at(-1),
      getURLChain: () => chain,
      getFilename: () => 'export.txt',
      getMimeType: () => 'text/plain',
      getContentDisposition: () => 'attachment; filename="export.txt"',
      hasUserGesture: () => false, // Leg 1 rows 14-16: the new contents never reports the click
      getInitiatorOrigin: () => '',
      setSavePath: (p) => effects.push(['setSavePath', p]),
      on() {},
      once() {}
    };
    sess.listeners.get('will-download')(event, item, contents);
    return { prevented: event.prevented, saved: effects.length > effectsBefore };
  }

  assert.deepEqual(await round({ click: true }), { prevented: false, saved: true }, 'clicked -> save');
  clock.t += 6000; // the click has aged out of the 5 s window
  assert.deepEqual(await round({ click: false }), { prevented: true, saved: false }, 'unclicked -> block');
  assert.deepEqual(
    await round({ click: false }),
    { prevented: true, saved: false },
    'a second unclicked open of the same URL -> block'
  );
  assert.deepEqual(traces, [
    '[download] decision=save reason=not-pdf',
    '[download] decision=block reason=no-click-opened-tab',
    '[download] decision=block reason=no-click-opened-tab'
  ]);
});

test('DD14 end to end: an internal-open-tab-in-jar open (clicked: true) stamps the tab clicked, so its download saves', async () => {
  const downloadMarkers = createMarkersForTabIpc();
  const h = setup({ downloadMarkers });
  const source = h.makeRecord(1);
  const url = 'https://example.com/jars-page-open';
  downloadMarkers.pushPageOpen(url, true); // register-browser-ipc.js's push, before its open-tab send
  const wcId = await h.ipcMain.invoke('tab-create', source.chromeView.webContents, {
    url,
    partition: 'persist:jar-a',
    trusted: false,
    scriptOpened: true
  });
  assert.deepEqual(source.tabViews.get(wcId).pageOpened, { clicked: true });
});

// ---------------------------------------------------------------------------
// Mission 26 Flight 2 (leg `local-pdf-open`, AC 5/6/9): the local-PDF create, THROUGH the real tab-create
// handler and a real gate (not the validator alone).
// ---------------------------------------------------------------------------

function setupLocalPdf(extra = {}) {
  const localPdfStore = createLocalPdfStore();
  const handlerPartitions = [];
  const h = setup({
    localPdfStore,
    makeLocalPdfHandler: (partition) => {
      handlerPartitions.push(partition);
      return async () => new Response(null, { status: 404 });
    },
    ...extra
  });
  const rec = h.makeRecord(1);
  const handle = localPdfStore.addHandle(1, '/docs/real.pdf', '/docs/real.pdf', 'real.pdf');
  const create = (payload, sender = rec.chromeView.webContents) => h.ipcMain.invoke('tab-create', sender, payload);
  return { h, rec, store: localPdfStore, handle, create, handlerPartitions };
}
const lpPayload = (handle, extra = {}) => ({ localPdf: { handle }, partition: 'burner:900', trusted: false, ...extra });

test('local-PDF create: builds ONE web view, mints and binds a token, installs the handler on that session, loads the token address', async () => {
  const t = setupLocalPdf();
  const wcId = await t.create(lpPayload(t.handle));
  assert.equal(typeof wcId, 'number');
  assert.equal(t.h.views.length, 1);
  const view = t.h.views[0];
  const prefs = view.opts.webPreferences;
  assert.equal(prefs.partition, 'burner:900');
  assert.equal(prefs.contextIsolation, false);
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.plugins, true, 'the viewer needs the plugin process');
  assert.equal(prefs.preload, '/preload/web.js');
  assert.deepEqual(t.handlerPartitions, ['burner:900']);
  assert.equal(view.webContents.session.protocol.handled.has('goldfinch-file'), true);
  // burner hardening still applies
  assert.equal(
    t.h.log.some((e) => e[0] === 'webrtc-policy' && e[2] === 'disable_non_proxied_udp'),
    true
  );
  const entry = t.rec.tabViews.get(wcId);
  assert.match(entry.localPdf.token, /^[0-9a-f]{48}$/);
  assert.equal(entry.localPdf.displayPath, '/docs/real.pdf');
  assert.equal(entry.localPdf.fileName, 'real.pdf');
  assert.equal(entry.localPdf.address, `goldfinch-file://${entry.localPdf.token}/real.pdf`);
  assert.equal(entry.lastRequestedUrl, entry.localPdf.address);
  assert.equal(entry.trusted, false);
  assert.deepEqual(t.store.resolve(entry.localPdf.token, 'burner:900'), {
    path: '/docs/real.pdf',
    fileName: 'real.pdf'
  });
  assert.equal(t.store.resolve(entry.localPdf.token, 'burner:901'), null);
  const loads = t.h.log.filter((e) => e[0] === 'load');
  assert.deepEqual(loads, [['load', wcId, entry.localPdf.address]], 'the one initial load');
  assert.ok(t.h.log.findIndex((x) => x[0] === 'wire-tab') < t.h.log.findIndex((x) => x[0] === 'load'));
  assert.equal(
    t.h.log.some((e) => e[0] === 'restore'),
    false
  );
});

test('local-PDF create: a handle is used once', async () => {
  const t = setupLocalPdf();
  assert.equal(typeof (await t.create(lpPayload(t.handle))), 'number');
  assert.equal(await t.create(lpPayload(t.handle, { partition: 'burner:901' })), null);
  assert.equal(t.h.views.length, 1);
});

test('local-PDF create refusals return null and build NO view', async () => {
  const t = setupLocalPdf();
  const other = t.h.makeRecord(2);
  const foreign = t.store.addHandle(2, '/docs/other.pdf', '/docs/other.pdf', 'other.pdf');
  const cases = [
    ['an array as the handle', lpPayload([t.handle])],
    ['an object as the handle', lpPayload({ toString: () => t.handle })],
    ['an unknown handle', lpPayload('f'.repeat(32))],
    ["another window's handle", lpPayload(foreign)],
    ['a trusted create carrying localPdf', { localPdf: { handle: t.handle }, partition: 'ignored', trusted: true }],
    [
      'restoreHistory with localPdf',
      lpPayload(t.handle, { restoreHistory: { entries: [{ url: 'https://a.test/' }], index: 0 } })
    ],
    ['a url with localPdf', lpPayload(t.handle, { url: 'https://a.test/' })],
    ['a persist partition', lpPayload(t.handle, { partition: 'persist:jar-a' })],
    ['scriptOpened', lpPayload(t.handle, { scriptOpened: true })]
  ];
  for (const [why, payload] of cases) {
    assert.equal(await t.create(payload), null, why);
  }
  assert.equal(await t.create(lpPayload(t.handle), { id: 'not-a-chrome' }), null, 'a sender with no window record');
  assert.equal(t.h.views.length, 0, 'no view for any refusal');
  assert.equal(t.store.peekHandle(t.handle, 1), true, 'the real handle survived every refusal');
  assert.equal(t.store.peekHandle(foreign, 2), true, 'and so did the other window’s');
  void other;
});

test('local-PDF create: the foreign window cannot take another window’s handle, but its own works', async () => {
  const t = setupLocalPdf();
  const other = t.h.makeRecord(2);
  assert.equal(await t.create(lpPayload(t.handle), other.chromeView.webContents), null);
  assert.equal(t.store.peekHandle(t.handle, 1), true);
  const mine = t.store.addHandle(2, '/docs/o.pdf', '/docs/o.pdf', 'o.pdf');
  assert.equal(typeof (await t.create(lpPayload(mine), other.chromeView.webContents)), 'number');
});

test('local-PDF create: a partition any live tab or popup already uses is refused', async () => {
  const t = setupLocalPdf();
  // a live tab in any window
  const other = t.h.makeRecord(2);
  other.tabViews.set(77, { view: {}, partition: 'burner:900', trusted: false });
  assert.equal(await t.create(lpPayload(t.handle)), null, 'a tab of another window');
  other.tabViews.delete(77);
  // a popup of any window
  t.h.popupEntries.push({ popupWcId: 88, openerWcId: 1, openerRecord: other, partition: 'burner:900' });
  assert.equal(await t.create(lpPayload(t.handle)), null, 'a popup');
  t.h.popupEntries.length = 0;
  assert.equal(t.store.peekHandle(t.handle, 1), true, 'refusing for the partition does not consume the handle');
  assert.equal(typeof (await t.create(lpPayload(t.handle))), 'number', 'a fresh partition works');
  // and now that tab owns it
  const again = t.store.addHandle(1, '/docs/b.pdf', '/docs/b.pdf', 'b.pdf');
  assert.equal(await t.create(lpPayload(again)), null, 'the local PDF tab’s own partition');
});

test('local-PDF create: a handler that cannot be installed refuses the create and destroys the view', async () => {
  for (const mode of ['already-handled', 'throws', 'factory-throws']) {
    const store = createLocalPdfStore();
    const h = setup({
      localPdfStore: store,
      makeLocalPdfHandler: () => {
        if (mode === 'factory-throws') throw new Error('boom');
        return () => {};
      }
    });
    const rec = h.makeRecord(1);
    const handle = store.addHandle(1, '/docs/real.pdf', '/docs/real.pdf', 'real.pdf');
    // the NEXT view's session is pre-handled / throwing: patch the fake constructor's session through the log hook
    const orig = h.views.push.bind(h.views);
    h.views.push = (view) => {
      if (mode === 'already-handled') view.webContents.session.protocol.handled.set('goldfinch-file', () => {});
      if (mode === 'throws') {
        view.webContents.session.protocol.handle = () => {
          throw new Error('nope');
        };
      }
      return orig(view);
    };
    const res = await h.ipcMain.invoke('tab-create', rec.chromeView.webContents, lpPayload(handle));
    assert.equal(res, null, mode);
    assert.equal(rec.tabViews.size, 0, mode);
    assert.equal(
      h.log.some((e) => e[0] === 'load'),
      false,
      `${mode}: nothing loaded`
    );
    assert.equal(h.views[0].webContents.destroyed, true, `${mode}: the view is destroyed`);
    assert.equal(
      h.log.some((e) => e[0] === 'add-view'),
      false,
      `${mode}: never attached`
    );
  }
});

test('local-PDF create without the store deps is refused', async () => {
  const h = setup();
  const rec = h.makeRecord(1);
  assert.equal(await h.ipcMain.invoke('tab-create', rec.chromeView.webContents, lpPayload('a'.repeat(32))), null);
  assert.equal(h.views.length, 0);
});

test('a plain create is unchanged: no localPdf field on the entry, no handler on its session', async () => {
  const t = setupLocalPdf();
  const wcId = await t.create({ url: 'https://example.test/', partition: 'burner:5', trusted: false });
  assert.equal('localPdf' in t.rec.tabViews.get(wcId), false);
  assert.equal(t.h.views[0].webContents.session.protocol.handled.size, 0);
});

test('AC 9: tab-history-snapshot answers null for a local-PDF entry (Duplicate and Reopen never see it) and still works for others', async () => {
  const t = setupLocalPdf();
  const pdf = await t.create(lpPayload(t.handle));
  const web = await t.create({ url: 'https://example.test/', partition: 'burner:5', trusted: false });
  const chrome = t.rec.chromeView.webContents;
  assert.equal(await t.h.ipcMain.invoke('tab-history-snapshot', chrome, { webContentsId: pdf }), null);
  assert.notEqual(await t.h.ipcMain.invoke('tab-history-snapshot', chrome, { webContentsId: web }), null);
});

test('AC 9: tab-navigate refuses a raw path for a web tab (isSafeTabUrl), so the chrome can never load /docs/a.pdf', async () => {
  const h = setup();
  const rec = h.makeRecord(1);
  const view = h.addTab(rec, 321);
  rec.activeTabWcId = 321;
  // control: the same verb with a safe address loads, so the refusals below are not vacuous
  h.ipcMain.send('tab-navigate', rec.chromeView.webContents, {
    wcId: 321,
    verb: 'loadURL',
    args: ['https://example.test/']
  });
  const before = h.log.filter((e) => e[0] === 'load').length;
  assert.equal(before, 1);
  for (const raw of [
    '/docs/a.pdf',
    'C:\\x\\a.pdf',
    'file:///docs/a.pdf',
    'goldfinch-file://' + 'a'.repeat(48) + '/a.pdf'
  ]) {
    h.ipcMain.send('tab-navigate', rec.chromeView.webContents, { wcId: 321, verb: 'loadURL', args: [raw] });
  }
  assert.equal(h.log.filter((e) => e[0] === 'load').length, before, 'nothing else was loaded');
  void view;
});

// ---------------------------------------------------------------------------
// Leg `local-pdf-history-rearm`: the chrome's own Back / Forward / Reload turns a suspended token back on,
// THROUGH the real registered `tab-navigate` handler and a real gate; nothing else does.
// ---------------------------------------------------------------------------

async function rearmTab(extra = {}) {
  const t = setupLocalPdf(extra);
  const wcId = await t.create(lpPayload(t.handle));
  const entry = t.rec.tabViews.get(wcId);
  const { token, address } = entry.localPdf;
  const wc = t.h.views[0].webContents;
  const order = [];
  const realRearm = t.store.rearm;
  t.store.rearm = (...args) => {
    order.push('rearm');
    t.h.log.push(['rearm', ...args]);
    return realRearm(...args);
  };
  const history = (urls, active, extra = {}) => {
    Object.assign(wc.navigationHistory, {
      getActiveIndex: () => active,
      getEntryAtIndex: (i) => (urls[i] === undefined ? undefined : { url: urls[i] }),
      length: () => urls.length,
      goBack: () => order.push('goBack'),
      goForward: () => order.push('goForward'),
      ...extra
    });
    wc.reload = () => order.push('reload');
    wc.reloadIgnoringCache = () => order.push('reloadIgnoringCache');
  };
  const verb = (v, sender = t.rec.chromeView.webContents) =>
    t.h.ipcMain.send('tab-navigate', sender, { wcId, verb: v });
  return { ...t, wcId, entry, token, address, wc, order, history, verb };
}

test('local-PDF re-arm: the chrome’s Back, Forward and Reload re-arm the tab’s own suspended token BEFORE the call', async () => {
  const web = 'https://web.test/page';
  const cases = [
    ['goBack', (a) => [[a, web], 1]],
    ['goForward', (a) => [[web, a], 0]],
    ['reload', (a) => [[a], 0]],
    ['reloadIgnoringCache', (a) => [[a], 0]]
  ];
  for (const [verbName, shape] of cases) {
    const t = await rearmTab();
    const [urls, active] = shape(t.address);
    t.history(urls, active);
    t.store.suspend(t.token);
    assert.equal(t.store.stateOf(t.token, t.wcId), 'suspended', verbName);
    assert.equal(t.store.resolve(t.token, 'burner:900'), null, `${verbName}: suspended serves nothing`);
    t.verb(verbName);
    assert.deepEqual(t.order, ['rearm', verbName], `${verbName}: re-armed first, then the call`);
    assert.equal(t.store.stateOf(t.token, t.wcId), 'live', verbName);
    assert.notEqual(t.store.resolve(t.token, 'burner:900'), null, verbName);
  }
});

test('local-PDF re-arm: only the operator’s own history step to the tab’s own address re-arms', async () => {
  const web = 'https://web.test/page';
  const stranger = 'f'.repeat(48);
  const expectSuspended = (t, why) => assert.equal(t.store.stateOf(t.token, t.wcId), 'suspended', why);

  // a verb from a non-owning chrome re-arms nothing (and the gate refuses the call itself)
  let t = await rearmTab();
  t.history([t.address, web], 1);
  t.store.suspend(t.token);
  t.verb('goBack', t.h.makeRecord(2).chromeView.webContents);
  assert.deepEqual(t.order, [], 'a non-owning chrome: neither re-armed nor navigated');
  expectSuspended(t, 'non-owning chrome');

  // loadURL of the token address (even from the owning chrome) re-arms nothing
  t = await rearmTab();
  t.history([t.address, web], 1);
  t.store.suspend(t.token);
  t.h.ipcMain.send('tab-navigate', t.rec.chromeView.webContents, { wcId: t.wcId, verb: 'loadURL', args: [t.address] });
  assert.deepEqual(t.order, []);
  expectSuspended(t, 'loadURL');

  // Back at index 0 / Forward at the last index: no target entry
  t = await rearmTab();
  t.history([t.address], 0);
  t.store.suspend(t.token);
  t.verb('goBack');
  t.verb('goForward');
  assert.deepEqual(t.order, ['goBack', 'goForward'], 'the verbs still run, nothing re-armed');
  expectSuspended(t, 'edge indexes');

  // a throwing getEntryAtIndex re-arms nothing and goBack() still runs
  t = await rearmTab();
  t.history([t.address, web], 1, {
    getEntryAtIndex: () => {
      throw new Error('boom');
    }
  });
  t.store.suspend(t.token);
  t.verb('goBack');
  assert.deepEqual(t.order, ['goBack']);
  expectSuspended(t, 'throwing history');

  // targets that are not this tab's own address
  const targets = {
    'a web address': web,
    'another tab’s token': `goldfinch-file://${stranger}/real.pdf`,
    'a different path under the same token': `goldfinch-file://${t.token}/other.pdf`
  };
  for (const [why, target] of Object.entries(targets)) {
    t = await rearmTab();
    t.history([target, web], 1);
    t.store.suspend(t.token);
    t.verb('goBack');
    assert.deepEqual(t.order, ['goBack'], why);
    expectSuspended(t, why);
  }
  // a token bound to this contents but never served by THIS tab (not in localPdfSeen)
  t = await rearmTab();
  const unseen = t.store.mintToken('/docs/u.pdf', 'u.pdf');
  t.store.bind(unseen, t.wcId, 'burner:900');
  t.store.suspend(unseen);
  t.history([`goldfinch-file://${unseen}/u.pdf`, web], 1);
  t.verb('goBack');
  assert.deepEqual(t.order, ['goBack']);
  assert.equal(t.store.stateOf(unseen, t.wcId), 'suspended', 'not in localPdfSeen');
});

test('local-PDF re-arm: Back and Forward scan every earlier / later entry (skipped-entry landing); a throwing entry is skipped', async () => {
  const web = 'https://web.test/page';
  // Back: the PDF at active - 2 with a web entry between
  let t = await rearmTab();
  t.history([t.address, web, `${web}#a`], 2);
  t.store.suspend(t.token);
  t.verb('goBack');
  assert.deepEqual(t.order, ['rearm', 'goBack']);
  assert.equal(t.store.stateOf(t.token, t.wcId), 'live');
  // Back: no earlier entry is the tab's own token (the PDF is only AHEAD) re-arms nothing
  t = await rearmTab();
  t.history([web, `${web}#a`, t.address], 1);
  t.store.suspend(t.token);
  t.verb('goBack');
  assert.deepEqual(t.order, ['goBack']);
  assert.equal(t.store.stateOf(t.token, t.wcId), 'suspended');
  // Forward: symmetric (PDF at active + 2), and nothing when it is only behind
  t = await rearmTab();
  t.history([`${web}#a`, web, t.address], 0);
  t.store.suspend(t.token);
  t.verb('goForward');
  assert.deepEqual(t.order, ['rearm', 'goForward']);
  assert.equal(t.store.stateOf(t.token, t.wcId), 'live');
  t = await rearmTab();
  t.history([t.address, web, `${web}#a`], 2);
  t.store.suspend(t.token);
  t.verb('goForward');
  assert.deepEqual(t.order, ['goForward']);
  assert.equal(t.store.stateOf(t.token, t.wcId), 'suspended');
  // a throwing entry in the middle of the scan is skipped and the scan continues
  t = await rearmTab();
  const urls = [t.address, web, web, `${web}#a`];
  t.history(urls, 3, {
    getEntryAtIndex: (i) => {
      if (i === 2) throw new Error('boom');
      return { url: urls[i] };
    }
  });
  t.store.suspend(t.token);
  t.verb('goBack');
  assert.deepEqual(t.order, ['rearm', 'goBack']);
  assert.equal(t.store.stateOf(t.token, t.wcId), 'live');
});

// ---------------------------------------------------------------------------
// Mission 27 Flight 1 (leg `will-prevent-unload`, AC3 / A7): the REAL `tab-navigate` handler with a REAL
// unload guard. The fake contents plays the page's `beforeunload` guard: each navigation attempt calls the
// guard's `onWillPreventUnload` synchronously (what the one listener in guest-wiring.js does) and the
// attempt only "proceeds" when the guard called `preventDefault`.
// ---------------------------------------------------------------------------

function setupUnload({ answer = 1 } = {}) {
  const { createUnloadGuard } = require('../../src/main/unload-guard');
  const marks = [];
  const dialogs = [];
  const guard = createUnloadGuard({
    showConfirm: (win, options) => {
      dialogs.push({ win, options });
      return Promise.resolve({ response: answer });
    },
    watch: () => () => {},
    now: () => Date.now(),
    setTimeout: () => ({}),
    clearTimeout: () => {},
    logger: { warn() {} }
  });
  const h = setup({
    unloadGuard: guard,
    downloadMarkers: { markOperatorNavigation: (id) => marks.push(id) }
  });
  const rec = h.makeRecord(1);
  const view = h.addTab(rec, 101);
  const wc = view.webContents;
  const attempts = [];
  const attempt = (verb) => {
    const ev = {
      prevented: false,
      preventDefault() {
        this.prevented = true;
      }
    };
    guard.onWillPreventUnload(ev, { wcId: 101, win: rec.win, url: wc.url, sender: wc });
    attempts.push({ verb, proceeded: ev.prevented });
  };
  wc.navigationHistory.goBack = () => attempt('goBack');
  wc.navigationHistory.goForward = () => attempt('goForward');
  wc.loadURL = (url) => {
    attempt('loadURL');
    h.log.push(['load', 101, url]);
    return Promise.resolve();
  };
  wc.reload = () => attempt('reload');
  wc.reloadIgnoringCache = () => attempt('reloadIgnoringCache');
  const send = (verb, args) => h.ipcMain.send('tab-navigate', rec.chromeView.webContents, { wcId: 101, verb, args });
  return { h, rec, wc, guard, marks, dialogs, attempts, send };
}
const flush = () => new Promise((r) => setImmediate(r));

for (const [verb, args] of [
  ['goBack'],
  ['goForward'],
  ['reload'],
  ['reloadIgnoringCache'],
  ['loadURL', ['https://dest.test/']]
]) {
  test(`unload guard: the chrome's ${verb} over a guarded page asks once, and Leave replays it through the same path with preventDefault`, async () => {
    const t = setupUnload({ answer: 1 });
    t.send(verb, args);
    assert.deepEqual(t.attempts, [{ verb, proceeded: false }], 'the first attempt is cancelled as today');
    assert.equal(t.marks.length, 1);
    await flush();
    await flush();
    assert.equal(t.dialogs.length, 1);
    assert.equal(t.dialogs[0].win, t.rec.win);
    assert.equal(t.dialogs[0].options.cancelId, 0);
    assert.deepEqual(
      t.attempts,
      [
        { verb, proceeded: false },
        { verb, proceeded: true }
      ],
      'the verb ran twice, the second time with preventDefault'
    );
    assert.equal(t.marks.length, 2, 'the replay marks the operator navigation again');
  });

  test(`unload guard: Stay on the chrome's ${verb} does not replay`, async () => {
    const t = setupUnload({ answer: 0 });
    t.send(verb, args);
    await flush();
    await flush();
    assert.equal(t.dialogs.length, 1);
    assert.equal(t.attempts.length, 1);
  });
}

test('unload guard: stop clears the pending record; kill-reload does not note', async () => {
  const t = setupUnload();
  t.send('goBack');
  t.send('stop');
  assert.equal(t.attempts.length, 1);
  // a page-initiated event after stop is DR3: no record, no dialog
  const ev = {
    prevented: false,
    preventDefault() {
      this.prevented = true;
    }
  };
  assert.equal(t.guard.onWillPreventUnload(ev, { wcId: 101, win: t.rec.win, url: t.wc.url, sender: t.wc }), 'none');
  t.send('kill-reload');
  assert.equal(t.guard.onWillPreventUnload(ev, { wcId: 101, win: t.rec.win, url: t.wc.url, sender: t.wc }), 'none');
});

test('unload guard: the replay of a loadURL re-runs the safety checks, so a tab that died meanwhile is not navigated', async () => {
  const t = setupUnload({ answer: 1 });
  t.send('loadURL', ['https://dest.test/']);
  t.wc.destroyed = true;
  await flush();
  await flush();
  assert.equal(t.attempts.length, 1);
});

test('local-PDF re-arm (Mission 27 F1): a popup sharing the burner blocks the re-arm; the verb and the mark still run', async () => {
  const web = 'https://web.test/page';
  const downloadMarkers = createMarkersForTabIpc();
  const t = await rearmTab({ downloadMarkers });
  t.history([t.address, web], 1);
  t.store.suspend(t.token);
  // a popup of the same record in the same burner (the fixture's popup registry feeds the one predicate)
  t.h.popupEntries.push({ popupWcId: 555, openerWcId: t.wcId, openerRecord: t.rec, partition: 'burner:900' });
  t.verb('goBack');
  assert.deepEqual(t.order, ['goBack'], 'verb ran, no rearm');
  assert.equal(t.store.stateOf(t.token, t.wcId), 'suspended');
  assert.equal(downloadMarkers.hasOperatorNavigation(t.wcId), true, 'the mark still ran');
  // popup gone: the same Back re-arms
  t.h.popupEntries.length = 0;
  t.order.length = 0;
  t.verb('goBack');
  assert.deepEqual(t.order, ['rearm', 'goBack']);
  assert.equal(t.store.stateOf(t.token, t.wcId), 'live');
});
