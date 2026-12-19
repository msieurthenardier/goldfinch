'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
// M16 F1 Leg 2 / F2 Leg 2 / F3 Leg 2: the real shared table/builder
// (require(esm), same synchronous pattern settings-store.test.js and
// search-engines.test.js already use) — toUrl's search fallback, the
// pending-query cap, and (HAT item 5) the shared domain-normalize rule are
// exercised against the actual functions, not hand-rolled stand-ins.
const { buildSearchUrl, capPendingQuery, normalizeHomePageInput } = require('../../src/shared/search-engines');
// M17 F1 L3 (DD12/AC2): the real moveSelection (clamp incl. -1) and
// suggestionAnnouncement (the #suggest-status text) — same require(esm)
// precedent as the search-engines import above, so the controller's
// keyboard-selection and live-region wiring is exercised against actual
// pure-module behavior, not a hand-rolled stand-in.
const { moveSelection, suggestionAnnouncement } = require('../../src/shared/omnibox-suggest-model');

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/renderer/chrome/navigation-controller.js')).href;

class El {
  constructor() {
    this.listeners = new Map();
    this.attributes = new Map();
    this.value = '';
    this.textContent = '';
    this.disabled = false;
    this.readOnly = false;
    this.blurred = false;
    this.classList = {
      values: new Set(),
      add: (x) => this.classList.values.add(x),
      remove: (x) => this.classList.values.delete(x),
      contains: (x) => this.classList.values.has(x),
      toggle: (x, force) => {
        const on = force === undefined ? !this.classList.values.has(x) : !!force;
        if (on) this.classList.values.add(x);
        else this.classList.values.delete(x);
        return on;
      }
    };
  }
  addEventListener(name, fn) {
    this.listeners.set(name, fn);
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  focus() {
    this.focused = true;
  }
  select() {
    this.selected = true;
  }
  blur() {
    this.blurred = true;
  }
}

function harness() {
  const names = [
    'address',
    'addressChip',
    'star',
    'fileGlyph',
    'back',
    'forward',
    'reload',
    'newTab',
    'zoomControl',
    'zoomPercent',
    'zoomOut',
    'zoomIn',
    'zoomReset',
    'lightbox',
    'suggestStatus'
  ];
  const els = Object.fromEntries(names.map((name) => [name, new El()]));
  els.lightbox.classList.add('hidden');
  // M16 F1 Leg 2: searchEngine defaults to null (unset) here — the harness
  // exercises toUrl's `currentSearchEngine() || 'google'` coalescing site
  // directly; individual tests set h.state.searchEngine to pin a chosen engine.
  const state = {
    active: null,
    suggestions: { open: false, token: 0 },
    openedModels: [],
    calls: [],
    searchEngine: null
  };
  const callbacks = {};
  let suggestResolve;
  let suggestReject;
  let bookmarksSuggestResolve;
  let bookmarksSuggestReject;
  let zoomResolve;
  const window = {
    goldfinch: {
      tabNavigate: (payload) => state.calls.push(['navigate', payload]),
      historySuggest: (payload) => {
        state.calls.push(['historySuggest', payload]);
        return new Promise((resolve, reject) => {
          suggestResolve = resolve;
          suggestReject = reject;
        });
      },
      // M15 F1 Leg 4 (DD11): queried alongside historySuggest via Promise.allSettled.
      bookmarksSuggest: (payload) => {
        state.calls.push(['bookmarksSuggest', payload]);
        return new Promise((resolve, reject) => {
          bookmarksSuggestResolve = resolve;
          bookmarksSuggestReject = reject;
        });
      },
      getZoom: () =>
        new Promise((resolve) => {
          zoomResolve = resolve;
        }),
      zoomApply: (payload) => state.calls.push(['zoom', payload]),
      findOverlayOpen: (payload) => state.calls.push(['find', payload]),
      onZoomChanged: (fn) => {
        callbacks.zoomChanged = fn;
      },
      onOpenFind: (fn) => {
        callbacks.openFind = fn;
      },
      onOpenDownloads: (fn) => {
        callbacks.openDownloads = fn;
      },
      // M17 F1 L2 (DD7): the controller subscribes to onTabDidNavigate ITSELF
      // and drives the Enter-focus-handoff one-shot through focusActiveGuest.
      onTabDidNavigate: (fn) => {
        callbacks.tabDidNavigate = fn;
      },
      focusActiveGuest: () => state.calls.push(['focusActiveGuest'])
    }
  };
  const document = {
    activeElement: els.address,
    getElementById: (id) => (id === 'address-file-glyph' ? els.fileGlyph : null)
  };
  const ctx = { activeTabId: null };
  const bookmarks = new Set();
  // M17 F1 L2 (DD7): wcId -> tab record, for the findTabByWcId dep. Tests
  // register a tab explicitly (tabController owns this resolution for real —
  // the fake only needs to mirror the shape the controller consumes).
  const tabsByWcId = new Map();
  const deps = {
    window,
    document,
    ctx,
    els,
    activeTab: () => state.active,
    findTabByWcId: (wcId) => tabsByWcId.get(wcId) || null,
    isInternalTab: (tab) => !!tab?.internal,
    isWebTab: (tab) => !!tab && !tab.internal,
    createTab: (url) => state.calls.push(['create', url]),
    // M16 F2 Leg 1: the `+` pill (DD4) / navigate() on a welcome tab (DD2).
    openNewTab: () => state.calls.push(['openNewTab']),
    attachView: (tab, url) => state.calls.push(['attachView', tab && tab.id, url]),
    // M16 F2 Leg 2 (DD3): the search handoff's two outcomes — a new welcome
    // tab beside the page, or an in-place re-render of the active one.
    openWelcomeTab: (opts) => state.calls.push(['openWelcomeTab', opts]),
    refreshWelcome: (tab) => state.calls.push(['refreshWelcome', tab && tab.id]),
    capPendingQuery,
    openDownloads: () => state.calls.push(['downloads']),
    // M15 F2 Leg 3: jar-scoped — findByUrl/ensureJar both take jarId first.
    // The fixture ignores jarId for findByUrl (single shared `bookmarks` set
    // is enough for these star tests); ensureJar calls are tracked so
    // refreshStar's "prime the cache" behavior is pinned.
    bookmarksClient: {
      findByUrl: (jarId, url) => (bookmarks.has(url) ? { id: 'bm', url } : null),
      ensureJar: (jarId) => state.calls.push(['ensureJar', jarId])
    },
    // M16 F1 Leg 2: the real buildSearchUrl (imported above) + a live read of
    // h.state.searchEngine — matches the renderer.js call-site shape exactly
    // (buildSearchUrl imported, currentSearchEngine() a thin cache accessor).
    buildSearchUrl,
    normalizeHomePageInput,
    currentSearchEngine: () => state.searchEngine,
    isInternalPageUrl: (url) => url.startsWith('goldfinch://'),
    shouldQuery: ({ focused, isInternal, isBurner, value }) => focused && !isInternal && !isBurner && !!value.trim(),
    // Minimal stand-in for items/selectedIndex shape (full mapping —
    // primary/secondary/kind derivation — is unit-pinned separately in
    // omnibox-suggest-model.test.js); the announcement itself is composed by
    // the REAL suggestionAnnouncement (M17 F1 L3 / AC2) so paint/clear
    // wiring is exercised against actual pure-module text, not a
    // hand-rolled stand-in that could drift from production composition.
    buildSuggestionModel: (items, selectedIndex) => {
      const model = { items, selectedIndex };
      const mapped = items.map((it) => ({ primary: it.title || it.url, secondary: '', kind: it.kind }));
      model.announcement = suggestionAnnouncement({ items: mapped, selectedIndex });
      return model;
    },
    // Minimal stand-in (bookmark rows first, then history — full dedupe/cap
    // semantics are unit-pinned separately in omnibox-suggest-model.test.js;
    // this harness only needs to observe that the controller calls through
    // with both sources in the right positions).
    mergeSuggestionSources: (bookmarkRows, historyRows) => [
      ...bookmarkRows.map((r) => ({ ...r, kind: 'bookmark' })),
      ...historyRows.map((r) => ({ ...r, kind: 'history' }))
    ],
    moveSelection,
    acceptSuggestResponse: ({ requestSeq, currentSeq, gateNow }) => requestSeq === currentSeq && gateNow,
    suggestionsState: () => state.suggestions,
    closeOverlayMenu: () => {
      state.suggestions.open = false;
    },
    openOverlayMenu: (_type, model) => {
      state.suggestions.open = true;
      state.openedModels.push(model);
    },
    leftAnchorOf: () => ({ x: 0, y: 0 })
  };
  return {
    deps,
    state,
    els,
    ctx,
    callbacks,
    bookmarks,
    tabsByWcId,
    resolveSuggest: (value) => suggestResolve(value),
    rejectSuggest: (err) => suggestReject(err),
    resolveBookmarksSuggest: (value) => bookmarksSuggestResolve(value),
    rejectBookmarksSuggest: (err) => bookmarksSuggestReject(err),
    resolveZoom: (value) => zoomResolve(value)
  };
}

async function create(h) {
  const { createNavigationController } = await import(moduleUrl);
  return createNavigationController(h.deps);
}

// NARROWED (M16 F2 L2 / DD3 — not a rename, the name/meaning are unchanged):
// this test used to also pin `toUrl('hello world')` falling back to Google
// via the removed engine fallback — that assertion moved to the actually-
// renamed 'toUrl builds the search URL...' test below; internal/web
// navigation coverage here is untouched.
test('URL conversion and navigation preserve internal-tab refusal and web-tab capture', async () => {
  const h = harness();
  const controller = await create(h);
  assert.equal(controller.toUrl('example.com/path'), 'https://example.com/path');

  h.state.active = { id: 'internal', internal: true, wcId: 1 };
  controller.navigate('example.com');
  assert.deepEqual(h.state.calls.pop(), ['create', 'https://example.com']);
  h.state.active = { id: 'web', internal: false, wcId: 9 };
  controller.navigate('https://example.test/');
  assert.deepEqual(h.state.calls.pop(), ['navigate', { wcId: 9, verb: 'loadURL', args: ['https://example.test/'] }]);
});

// Sortie 03 DD5: the #reload button — Shift+click hard-reloads, but only while
// it shows the reload glyph; the stop glyph always stops.
test('#reload click: plain -> reload, Shift+click -> reloadIgnoringCache, stop glyph wins, internal inert (Sortie 03 DD5)', async () => {
  const h = harness();
  await create(h);
  const click = h.els.reload.listeners.get('click');
  h.state.active = { id: 'web', internal: false, wcId: 9 };
  h.els.reload.textContent = '⟳';
  click({ shiftKey: false });
  assert.deepEqual(h.state.calls.pop(), ['navigate', { wcId: 9, verb: 'reload', args: [] }]);
  click({ shiftKey: true });
  assert.deepEqual(h.state.calls.pop(), ['navigate', { wcId: 9, verb: 'reloadIgnoringCache', args: [] }]);
  h.els.reload.textContent = '✕';
  click({ shiftKey: false });
  assert.deepEqual(h.state.calls.pop(), ['navigate', { wcId: 9, verb: 'stop', args: [] }]);
  click({ shiftKey: true });
  assert.deepEqual(h.state.calls.pop(), ['navigate', { wcId: 9, verb: 'stop', args: [] }]);
  h.state.calls.length = 0;
  h.state.active = { id: 'internal', internal: true, wcId: 1 };
  h.els.reload.textContent = '⟳';
  click({ shiftKey: true });
  click({ shiftKey: false });
  assert.deepEqual(h.state.calls, []);
});

// M16 F2 Leg 1 (DD2): a viewless welcome record's first navigation attaches a
// view via attachView, whatever the entry point — never the ordinary
// tabNavigate IPC (there is no wcId to send it to).
test('navigate on a welcome record calls attachView, not tabNavigate', async () => {
  const h = harness();
  const controller = await create(h);
  h.state.active = { id: 'w', wcId: null, welcome: { reasons: new Set(['home']), pendingQuery: null } };
  controller.navigate('example.com');
  assert.deepEqual(h.state.calls.pop(), ['attachView', 'w', 'https://example.com']);
});

// M16 F2 Leg 1 (DD4): the `+` pill routes through the resolver, not a bare createTab().
test('the + pill calls openNewTab, not createTab', async () => {
  const h = harness();
  await create(h);
  h.els.newTab.listeners.get('click')();
  assert.deepEqual(h.state.calls.pop(), ['openNewTab']);
});

// M16 F2 Leg 1 (DD7): both nav buttons disable on a viewless (welcome) tab,
// exactly as they already do on an internal tab.
test('updateNavButtons disables Back/Forward when the active tab has no wcId (welcome record)', async () => {
  const h = harness();
  const controller = await create(h);
  h.state.active = { id: 'w', internal: false, wcId: null };
  h.els.back.disabled = false;
  h.els.forward.disabled = false;
  controller.updateNavButtons();
  assert.equal(h.els.back.disabled, true);
  assert.equal(h.els.forward.disabled, true);
});

// RENAMED (M16 F2 L2 / DD3 — was 'toUrl builds the search URL from the
// current search engine, non-default and default', whose third case pinned
// `currentSearchEngine() === null` coalescing to Google): toUrl now returns
// null for a search with no engine chosen — the removed engine fallback is
// gone, and a null return routes through navigate()'s handoffSearch instead
// (covered by the dedicated handoffSearch tests below). The non-null cases
// (a chosen non-default engine, and the curated 'google' id chosen
// explicitly) are unchanged — they are ordinary curated-id lookups, not the
// coalescing site this DD removes.
test('toUrl builds the search URL from the current search engine when one is chosen; returns null when none is', async () => {
  const h = harness();
  const controller = await create(h);

  h.state.searchEngine = 'duckduckgo';
  assert.equal(controller.toUrl('hello world'), 'https://duckduckgo.com/?q=hello%20world');

  h.state.searchEngine = 'google';
  assert.equal(controller.toUrl('hello world'), 'https://www.google.com/search?q=hello%20world');

  // M16 F2 Leg 2 (DD3): unset (null) now returns null from toUrl itself —
  // never a coalesced URL — so navigate() can route it to the welcome
  // handoff instead of ever resolving a query into a provider nobody chose.
  h.state.searchEngine = null;
  assert.equal(controller.toUrl('hello world'), null);
});

// M16 F3 Leg 2 (HAT item 5 design review, [high]): toUrl's `about:` guard
// must run BEFORE the reused normalizeHomePageInput domain rule — a typed
// `about:blank` must never fall through to the search branch. Positive
// behavioral control (there was none before this leg) pinning the guard's
// actual runtime effect, alongside the structural pin on the guard line
// itself.
test('toUrl returns about:blank unchanged (the about: guard runs before the reused domain-normalize rule)', async () => {
  const h = harness();
  const controller = await create(h);
  assert.equal(controller.toUrl('about:blank'), 'about:blank');
});

// ---------------------------------------------------------------------------
// M16 F2 Leg 2 (DD3): navigate()'s merged body — the empty-input guard, the
// null-before-attach ordering, and handoffSearch's two outcomes.
// ---------------------------------------------------------------------------

test('navigate ignores empty or whitespace-only input — no handoff, no navigation, no welcome tab', async () => {
  const h = harness();
  const controller = await create(h);
  h.state.active = { id: 'a', internal: false, wcId: 9 };
  controller.navigate('');
  controller.navigate('   ');
  assert.deepEqual(h.state.calls, []);
});

test('a search with no engine on a WEB tab opens a new welcome record beside it, with the capped query, and leaves the original tab untouched', async () => {
  const h = harness();
  const controller = await create(h);
  h.state.searchEngine = null;
  const tab = { id: 'web', internal: false, wcId: 9, container: { id: 'jar-a' } };
  h.state.active = tab;
  controller.navigate('hello world');
  assert.deepEqual(h.state.calls.pop(), [
    'openWelcomeTab',
    { container: tab.container, reasons: ['search'], pendingQuery: 'hello world' }
  ]);
  // The original tab is untouched — no tabNavigate, no attachView against it.
  assert.equal(
    h.state.calls.some(([name]) => name === 'navigate' || name === 'attachView'),
    false
  );
});

// M16 F2 Leg 2 (DD3): the null-before-attach ordering — attachView(tab, null)
// would silently drop the query, so a search on an ALREADY-welcome record
// must add the reason/query in place, never reach attachView.
test('a search with no engine on an ACTIVE welcome record adds the reason and query in place — never reaches attachView', async () => {
  const h = harness();
  const controller = await create(h);
  h.state.searchEngine = null;
  const tab = { id: 'w', wcId: null, welcome: { reasons: new Set(['home']), pendingQuery: null } };
  h.state.active = tab;
  controller.navigate('hello world');
  assert.ok(tab.welcome.reasons.has('search'));
  assert.equal(tab.welcome.pendingQuery, 'hello world');
  assert.deepEqual(h.state.calls.pop(), ['refreshWelcome', 'w']);
  assert.equal(
    h.state.calls.some(([name]) => name === 'attachView' || name === 'openWelcomeTab'),
    false
  );
});

// A URL typed on a welcome record still attaches (DD3's stated invariant —
// the null-before-attach ordering only diverts a SEARCH, never a real URL).
test('a real URL typed on a welcome record still attaches (unaffected by the search-handoff ordering)', async () => {
  const h = harness();
  const controller = await create(h);
  const tab = { id: 'w', wcId: null, welcome: { reasons: new Set(['home']), pendingQuery: null } };
  h.state.active = tab;
  controller.navigate('example.com');
  assert.deepEqual(h.state.calls.pop(), ['attachView', 'w', 'https://example.com']);
});

// ---------------------------------------------------------------------------
// M17 F1 L2 (DD7): Enter in the address bar focuses the page once the
// navigation commits — a one-shot keyed by the logical tab id, armed by the
// Enter keydown handler (both branches), resolved by a matching
// tab-did-navigate (via the new findTabByWcId dep), and cleared on tab
// switch. The harness's fake `document.activeElement` defaults to
// `els.address` (the "input bar has focus" baseline the suggestion tests
// rely on) — each positive case below sets it to a non-address value first,
// modeling the real blur() actually moving OS focus off the input.
// ---------------------------------------------------------------------------

function pressEnter(h) {
  h.els.address.listeners.get('keydown')({ key: 'Enter', preventDefault() {} });
}

test('DD7: Enter arms a one-shot; a matching tab-did-navigate fires focusActiveGuest exactly once', async () => {
  const h = harness();
  await create(h);
  const tab = { id: 'a', internal: false, wcId: 9, container: { id: 'jar-a' } };
  h.state.active = tab;
  h.ctx.activeTabId = 'a';
  h.tabsByWcId.set(9, tab);
  h.els.address.value = 'https://example.test/';
  pressEnter(h);
  assert.equal(h.els.address.blurred, true);
  assert.equal(
    h.state.calls.some(([n]) => n === 'focusActiveGuest'),
    false,
    'not fired yet — only armed'
  );

  h.deps.document.activeElement = null; // the real blur() would have moved focus off #address
  h.callbacks.tabDidNavigate({ wcId: 9, url: 'https://example.test/' });
  assert.deepEqual(
    h.state.calls.filter(([n]) => n === 'focusActiveGuest'),
    [['focusActiveGuest']]
  );

  // One-shot: a SECOND tab-did-navigate for the same wcId does not fire again.
  h.callbacks.tabDidNavigate({ wcId: 9, url: 'https://example.test/again' });
  assert.equal(h.state.calls.filter(([n]) => n === 'focusActiveGuest').length, 1);
});

test('DD7: welcome-tab late-wcId — armed by tab id before the wcId exists, resolves once tab-did-navigate reports it', async () => {
  const h = harness();
  await create(h);
  const tab = { id: 'w', wcId: null, welcome: { reasons: new Set(['home']), pendingQuery: null } };
  h.state.active = tab;
  h.ctx.activeTabId = 'w';
  h.els.address.value = 'example.com';
  pressEnter(h);
  assert.deepEqual(h.state.calls.pop(), ['attachView', 'w', 'https://example.com']);

  // The wcId arrives later (attachView's async continuation, out of this
  // controller's scope) — findTabByWcId only needs to resolve it by then.
  tab.wcId = 42;
  h.tabsByWcId.set(42, tab);
  h.deps.document.activeElement = null;
  h.callbacks.tabDidNavigate({ wcId: 42, url: 'https://example.com' });
  assert.deepEqual(
    h.state.calls.filter(([n]) => n === 'focusActiveGuest'),
    [['focusActiveGuest']]
  );
});

test("DD7: a DIFFERENT tab's wcId does not trigger the armed tab's handoff", async () => {
  const h = harness();
  await create(h);
  const armed = { id: 'a', internal: false, wcId: 9, container: { id: 'jar-a' } };
  const other = { id: 'b', internal: false, wcId: 10, container: { id: 'jar-b' } };
  h.state.active = armed;
  h.ctx.activeTabId = 'a';
  h.tabsByWcId.set(9, armed);
  h.tabsByWcId.set(10, other);
  h.els.address.value = 'https://example.test/';
  pressEnter(h);

  h.deps.document.activeElement = null;
  h.callbacks.tabDidNavigate({ wcId: 10, url: 'https://other.test/' });
  assert.equal(
    h.state.calls.some(([n]) => n === 'focusActiveGuest'),
    false
  );
});

test('DD7: a re-focused address bar at commit time suppresses the handoff', async () => {
  const h = harness();
  await create(h);
  const tab = { id: 'a', internal: false, wcId: 9, container: { id: 'jar-a' } };
  h.state.active = tab;
  h.ctx.activeTabId = 'a';
  h.tabsByWcId.set(9, tab);
  h.els.address.value = 'https://example.test/';
  pressEnter(h);

  // The operator clicked/Ctrl+L'd back into the address bar before commit —
  // document.activeElement is back to els.address (the harness default).
  h.callbacks.tabDidNavigate({ wcId: 9, url: 'https://example.test/' });
  assert.equal(
    h.state.calls.some(([n]) => n === 'focusActiveGuest'),
    false
  );
});

test('DD7: a tab switch clears the pending arm (resetSuggestionsForActivation, the activateTab precedent)', async () => {
  const h = harness();
  const controller = await create(h);
  const tab = { id: 'a', internal: false, wcId: 9, container: { id: 'jar-a' } };
  h.state.active = tab;
  h.ctx.activeTabId = 'a';
  h.tabsByWcId.set(9, tab);
  h.els.address.value = 'https://example.test/';
  pressEnter(h);

  // tab-controller.js's activateTab calls resetSuggestionsForActivation on
  // every activation, unconditionally — including switching straight back to
  // the SAME tab.
  controller.resetSuggestionsForActivation();
  h.deps.document.activeElement = null;
  h.callbacks.tabDidNavigate({ wcId: 9, url: 'https://example.test/' });
  assert.equal(
    h.state.calls.some(([n]) => n === 'focusActiveGuest'),
    false
  );
});

test('DD7: an in-page navigation never resolves the arm — the controller does not subscribe to that channel at all', async () => {
  const h = harness();
  await create(h);
  assert.equal(
    h.callbacks.tabDidNavigateInPage,
    undefined,
    'onTabDidNavigateInPage was never wired by this controller'
  );
});

test('DD7: a search-query Enter arms harmlessly — handoffSearch never fires tab-did-navigate, so focusActiveGuest never runs', async () => {
  const h = harness();
  await create(h);
  const tab = { id: 'web', internal: false, wcId: 9, container: { id: 'jar-a' } };
  h.state.active = tab;
  h.ctx.activeTabId = 'web';
  h.state.searchEngine = null;
  h.els.address.value = 'hello world';
  pressEnter(h);
  assert.ok(h.state.calls.some(([n]) => n === 'openWelcomeTab'));
  assert.equal(
    h.state.calls.some(([n]) => n === 'focusActiveGuest'),
    false
  );
});

test('suggestion responses are rejected after the tab controller invalidates on switch', async () => {
  const h = harness();
  const controller = await create(h);
  h.state.active = { id: 'a', container: { id: 'jar-a' } };
  h.ctx.activeTabId = 'a';
  h.els.address.value = 'gold';
  h.els.address.listeners.get('input')();
  await new Promise((resolve) => setTimeout(resolve, 110));
  h.state.active = { id: 'b', container: { id: 'jar-b' } };
  h.ctx.activeTabId = 'b';
  h.els.address.value = 'changed';
  controller.resetSuggestionsForActivation();
  h.resolveSuggest({ ok: true, suggestions: [{ url: 'https://stale.test/' }] });
  h.resolveBookmarksSuggest({ ok: true, suggestions: [] });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(h.state.openedModels, []);
});

// ---------------------------------------------------------------------------
// DD11 (M15 F1 Leg 4): historySuggest + bookmarksSuggest queried together via
// Promise.allSettled, merged, and painted.
// ---------------------------------------------------------------------------

test('DD11: both historySuggest and bookmarksSuggest are queried on input, merged bookmark-first', async () => {
  const h = harness();
  await create(h);
  h.state.active = { id: 'a', container: { id: 'jar-a' } };
  h.ctx.activeTabId = 'a';
  h.els.address.value = 'exa';
  h.els.address.listeners.get('input')();
  await new Promise((resolve) => setTimeout(resolve, 110));

  assert.ok(
    h.state.calls.some(
      ([name, payload]) => name === 'historySuggest' && payload.query === 'exa' && payload.jarId === 'jar-a'
    )
  );
  // M15 F2 Leg 3: bookmarksSuggest is jar-addressed too, beside historySuggest's own.
  assert.ok(
    h.state.calls.some(
      ([name, payload]) => name === 'bookmarksSuggest' && payload.query === 'exa' && payload.jarId === 'jar-a'
    )
  );

  h.resolveSuggest({ ok: true, suggestions: [{ url: 'https://history.example/', title: 'History Row' }] });
  h.resolveBookmarksSuggest({ ok: true, suggestions: [{ url: 'https://bm.example/', title: 'Bookmark Row' }] });
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(h.state.suggestions.open, true);
  const model = h.state.openedModels.at(-1);
  assert.deepEqual(
    model.items.map((i) => i.kind),
    ['bookmark', 'history']
  );
  assert.deepEqual(
    model.items.map((i) => i.url),
    ['https://bm.example/', 'https://history.example/']
  );
});

test('DD11: a bookmarksSuggest rejection degrades that source to [] — history results still paint', async () => {
  const h = harness();
  await create(h);
  h.state.active = { id: 'a', container: { id: 'jar-a' } };
  h.ctx.activeTabId = 'a';
  h.els.address.value = 'exa';
  h.els.address.listeners.get('input')();
  await new Promise((resolve) => setTimeout(resolve, 110));

  h.resolveSuggest({ ok: true, suggestions: [{ url: 'https://history.example/', title: 'History Row' }] });
  h.rejectBookmarksSuggest(new Error('bookmarks-suggest failed'));
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(h.state.suggestions.open, true);
  const model = h.state.openedModels.at(-1);
  assert.deepEqual(
    model.items.map((i) => i.url),
    ['https://history.example/']
  );
});

test('DD11: a historySuggest rejection degrades that source to [] — bookmark results still paint', async () => {
  const h = harness();
  await create(h);
  h.state.active = { id: 'a', container: { id: 'jar-a' } };
  h.ctx.activeTabId = 'a';
  h.els.address.value = 'exa';
  h.els.address.listeners.get('input')();
  await new Promise((resolve) => setTimeout(resolve, 110));

  h.rejectSuggest(new Error('history-suggest failed'));
  h.resolveBookmarksSuggest({ ok: true, suggestions: [{ url: 'https://bm.example/', title: 'Bookmark Row' }] });
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(h.state.suggestions.open, true);
  const model = h.state.openedModels.at(-1);
  assert.deepEqual(
    model.items.map((i) => i.url),
    ['https://bm.example/']
  );
});

test('DD11: an {ok:false} bookmarksSuggest response also degrades to [] (not just a rejection)', async () => {
  const h = harness();
  await create(h);
  h.state.active = { id: 'a', container: { id: 'jar-a' } };
  h.ctx.activeTabId = 'a';
  h.els.address.value = 'exa';
  h.els.address.listeners.get('input')();
  await new Promise((resolve) => setTimeout(resolve, 110));

  h.resolveSuggest({ ok: true, suggestions: [{ url: 'https://history.example/', title: 'History Row' }] });
  h.resolveBookmarksSuggest({ ok: false, suggestions: [] });
  await Promise.resolve();
  await Promise.resolve();

  const model = h.state.openedModels.at(-1);
  assert.deepEqual(
    model.items.map((i) => i.url),
    ['https://history.example/']
  );
});

// ---------------------------------------------------------------------------
// M17 F1 L3 (DD12/AC2): the #suggest-status live region — announced on every
// paint (fresh results, ArrowDown/ArrowUp), cleared on every chrome-initiated
// close and the main-initiated close sink's non-'activated' reasons, kept
// (items intact) on 'activated' until dispatchSuggestion's own reset.
// ---------------------------------------------------------------------------

async function paintTwoItems(h) {
  h.state.active = { id: 'a', container: { id: 'jar-a' } };
  h.ctx.activeTabId = 'a';
  h.els.address.value = 'exa';
  h.els.address.listeners.get('input')();
  await new Promise((resolve) => setTimeout(resolve, 110));
  h.resolveSuggest({
    ok: true,
    suggestions: [
      { url: 'https://first.example/', title: 'First' },
      { url: 'https://second.example/', title: 'Second' }
    ]
  });
  h.resolveBookmarksSuggest({ ok: true, suggestions: [] });
  await Promise.resolve();
  await Promise.resolve();
}

test('AC2: the announcement is written to #suggest-status on a fresh result paint', async () => {
  const h = harness();
  await create(h);
  await paintTwoItems(h);
  assert.equal(h.els.suggestStatus.textContent, '2 suggestions');
});

test('AC2: ArrowDown/ArrowUp update the announcement, clamping back to the count at the top', async () => {
  const h = harness();
  await create(h);
  await paintTwoItems(h);

  h.els.address.listeners.get('keydown')({ key: 'ArrowDown', preventDefault() {} });
  assert.equal(h.els.suggestStatus.textContent, 'First, 1 of 2');

  h.els.address.listeners.get('keydown')({ key: 'ArrowDown', preventDefault() {} });
  assert.equal(h.els.suggestStatus.textContent, 'Second, 2 of 2');

  h.els.address.listeners.get('keydown')({ key: 'ArrowUp', preventDefault() {} });
  h.els.address.listeners.get('keydown')({ key: 'ArrowUp', preventDefault() {} });
  assert.equal(h.els.suggestStatus.textContent, '2 suggestions');
});

test('AC2: Escape clears the announcement', async () => {
  const h = harness();
  await create(h);
  await paintTwoItems(h);
  assert.notEqual(h.els.suggestStatus.textContent, '');
  h.els.address.listeners.get('keydown')({ key: 'Escape', preventDefault() {} });
  assert.equal(h.els.suggestStatus.textContent, '');
});

test("AC2: handleSuggestionsClosed('tab-switch') clears the announcement (main-initiated close sink)", async () => {
  const h = harness();
  const controller = await create(h);
  await paintTwoItems(h);
  assert.notEqual(h.els.suggestStatus.textContent, '');
  controller.handleSuggestionsClosed('tab-switch');
  assert.equal(h.els.suggestStatus.textContent, '');
});

test("AC2: handleSuggestionsClosed('blur') clears the announcement (main-initiated close sink)", async () => {
  const h = harness();
  const controller = await create(h);
  await paintTwoItems(h);
  assert.notEqual(h.els.suggestStatus.textContent, '');
  controller.handleSuggestionsClosed('blur');
  assert.equal(h.els.suggestStatus.textContent, '');
});

test("AC2: handleSuggestionsClosed('activated') keeps the announcement and items until dispatchSuggestion's own reset", async () => {
  const h = harness();
  const controller = await create(h);
  await paintTwoItems(h);
  const painted = h.els.suggestStatus.textContent;
  assert.notEqual(painted, '');

  controller.handleSuggestionsClosed('activated');
  assert.equal(h.els.suggestStatus.textContent, painted, 'unchanged — items are kept for dispatchSuggestion');

  h.state.active = { id: 'a', internal: false, wcId: 9 };
  controller.dispatchSuggestion('sug:0');
  assert.deepEqual(h.state.calls.pop(), ['navigate', { wcId: 9, verb: 'loadURL', args: ['https://first.example/'] }]);
  assert.equal(h.els.suggestStatus.textContent, '', "dispatchSuggestion's own resetSuggestState clears it afterward");
});

test('AC2: resetSuggestionsForActivation (tab activation) clears the announcement', async () => {
  const h = harness();
  const controller = await create(h);
  await paintTwoItems(h);
  assert.notEqual(h.els.suggestStatus.textContent, '');
  controller.resetSuggestionsForActivation();
  assert.equal(h.els.suggestStatus.textContent, '');
});

test('zoom readback drops a result after TOCTOU tab switch and find restores saved text', async () => {
  const h = harness();
  const controller = await create(h);
  const a = { id: 'a', wcId: 10, internal: false, findText: 'needle', findOpen: false };
  const b = { id: 'b', wcId: 11, internal: false };
  h.state.active = a;
  h.ctx.activeTabId = a.id;
  const pending = controller.refreshZoomControl(a);
  h.state.active = b;
  h.ctx.activeTabId = b.id;
  h.resolveZoom(1.5);
  await pending;
  assert.equal(h.els.zoomPercent.textContent, '');

  h.state.active = a;
  h.ctx.activeTabId = a.id;
  controller.openFind(a);
  assert.equal(a.findOpen, true);
  assert.deepEqual(h.state.calls.pop(), ['find', { wcId: 10, findText: 'needle' }]);
  controller.openFind({ id: 'internal', wcId: 12, internal: true });
  assert.equal(
    h.state.calls.some(([name, payload]) => name === 'find' && payload.wcId === 12),
    false
  );
});

test('refreshStar: hidden on internal tabs / burner tabs / no live wcId; synchronous jar-scoped cache-driven aria-pressed + .starred otherwise (M15 F1 Leg 2; jar-aware + burner M15 F2 Leg 3)', async () => {
  const h = harness();
  const controller = await create(h);

  controller.refreshStar(null);
  assert.equal(h.els.star.classList.contains('hidden'), true);

  controller.refreshStar({
    id: 'internal',
    internal: true,
    wcId: 1,
    url: 'goldfinch://settings',
    container: { id: 'internal' }
  });
  assert.equal(h.els.star.classList.contains('hidden'), true);

  controller.refreshStar({ id: 'no-wc', internal: false, wcId: null, url: 'https://x/', container: { id: 'jar-a' } });
  assert.equal(h.els.star.classList.contains('hidden'), true);

  // L3-DD-C/D: burner tabs also hide the star, alongside internal.
  controller.refreshStar({
    id: 'burner',
    internal: false,
    wcId: 2,
    url: 'https://x/',
    container: { id: 'burner-1', burner: true }
  });
  assert.equal(h.els.star.classList.contains('hidden'), true);

  const unbookmarked = {
    id: 'a',
    internal: false,
    wcId: 5,
    url: 'https://unbookmarked.test/',
    container: { id: 'jar-a' }
  };
  controller.refreshStar(unbookmarked);
  assert.equal(h.els.star.classList.contains('hidden'), false);
  assert.equal(h.els.star.attributes.get('aria-pressed'), 'false');
  assert.equal(h.els.star.classList.contains('starred'), false);
  // L3-DD-A: a visible, non-suppressed tab primes its jar's cache.
  assert.ok(h.state.calls.some(([name, jarId]) => name === 'ensureJar' && jarId === 'jar-a'));

  h.bookmarks.add('https://bookmarked.test/');
  const bookmarked = { id: 'b', internal: false, wcId: 6, url: 'https://bookmarked.test/', container: { id: 'jar-a' } };
  controller.refreshStar(bookmarked);
  assert.equal(h.els.star.classList.contains('hidden'), false);
  assert.equal(h.els.star.attributes.get('aria-pressed'), 'true');
  assert.equal(h.els.star.classList.contains('starred'), true);
});

test('refreshStar: the file glyph shows only for a local-PDF tab (tab.localPdf), which also hides the star; every other tab hides it', async () => {
  const h = harness();
  const controller = await create(h);
  const glyphHidden = () => h.els.fileGlyph.classList.contains('hidden');
  const burner = { id: 'b', internal: false, wcId: 2, url: 'x', container: { id: 'burner-1', burner: true } };

  controller.refreshStar({ ...burner, localPdf: { displayPath: '/tmp/a.pdf' } });
  assert.equal(glyphHidden(), false);
  assert.equal(h.els.star.classList.contains('hidden'), true);

  // A local-PDF tab that navigated to a web page (flag deleted) hides it; Back to the PDF restores the flag.
  controller.refreshStar(burner);
  assert.equal(glyphHidden(), true);
  controller.refreshStar({ ...burner, localPdf: { displayPath: '/tmp/a.pdf' } });
  assert.equal(glyphHidden(), false);

  controller.refreshStar({ id: 'w', internal: false, wcId: 5, url: 'https://x/', container: { id: 'jar-a' } });
  assert.equal(glyphHidden(), true);
  controller.refreshStar({
    id: 'i',
    internal: true,
    wcId: 1,
    url: 'goldfinch://settings',
    container: { id: 'internal' }
  });
  assert.equal(glyphHidden(), true);
  controller.refreshStar({ ...burner, localPdf: { displayPath: '/tmp/a.pdf' } });
  controller.refreshStar(null);
  assert.equal(glyphHidden(), true);
});

// ---------------------------------------------------------------------------
// Mission 20 Flight 2 Leg 4 (DD8/AC1/DD16): updateAddressChip's data-security
// vocabulary — chip data-security/aria-label/title, all sourced from the
// shared site-security.js helpers.
// ---------------------------------------------------------------------------

test('updateAddressChip: neutral default (no URL / about:blank) clears data-security and title', async () => {
  const h = harness();
  const controller = await create(h);
  controller.updateAddressChip({ url: 'about:blank' });
  assert.equal(h.els.addressChip.attributes.has('data-state'), false);
  assert.equal(h.els.addressChip.attributes.has('data-security'), false);
  assert.equal(h.els.addressChip.attributes.has('title'), false);
  assert.equal(h.els.addressChip.attributes.get('aria-label'), 'Site information');
});

test('updateAddressChip: internal page never carries data-security', async () => {
  const h = harness();
  const controller = await create(h);
  controller.updateAddressChip({ url: 'goldfinch://settings' });
  assert.equal(h.els.addressChip.attributes.get('data-state'), 'internal');
  assert.equal(h.els.addressChip.attributes.has('data-security'), false);
  assert.equal(h.els.addressChip.attributes.has('title'), false);
  assert.equal(h.els.addressChip.attributes.get('aria-label'), 'Secure Goldfinch page');
});

test('updateAddressChip: security=secure — no "not secure" wording, no certificate mention', async () => {
  const h = harness();
  const controller = await create(h);
  controller.updateAddressChip({ url: 'https://a.example/', security: 'secure' });
  assert.equal(h.els.addressChip.attributes.get('data-state'), 'web');
  assert.equal(h.els.addressChip.attributes.get('data-security'), 'secure');
  assert.equal(h.els.addressChip.attributes.get('aria-label'), 'Site information, a.example');
  assert.equal(h.els.addressChip.attributes.get('title'), 'Site information, a.example');
});

test('updateAddressChip: security=insecure — "not secure", never mentions the certificate', async () => {
  const h = harness();
  const controller = await create(h);
  controller.updateAddressChip({ url: 'http://a.example/', security: 'insecure' });
  assert.equal(h.els.addressChip.attributes.get('data-security'), 'insecure');
  const label = h.els.addressChip.attributes.get('aria-label');
  assert.match(label, /not secure/);
  assert.doesNotMatch(label, /certificate/i);
  assert.equal(h.els.addressChip.attributes.get('title'), label);
});

test('updateAddressChip: security=overridden — "not secure" AND names the certificate; distinct from insecure', async () => {
  const h = harness();
  const controller = await create(h);
  controller.updateAddressChip({ url: 'https://a.example/', security: 'overridden' });
  assert.equal(h.els.addressChip.attributes.get('data-security'), 'overridden');
  const label = h.els.addressChip.attributes.get('aria-label');
  assert.match(label, /not secure/);
  assert.match(label, /certificate/i);
  assert.equal(h.els.addressChip.attributes.get('title'), label);
});

// Acceptance-run fix pass, F4 (tls-trust-surface checkpoint 9, 2026-09-16): a
// brand-new https: tab used to show a GREEN closed lock (data-security=
// 'secure') from first paint until the first tab-security push landed
// ~1s after commit — including for an origin whose certificate was
// OVERRIDDEN (the push then corrected it). Root cause: updateAddressChip fell
// back to a scheme rule (/^https:/ → secure, else insecure) whenever
// tab.security was not a known state, asserting trust the connection had not
// yet established. Fix: an unknown/unset tab.security renders NONE — the
// neutral chip — for every scheme, http or https alike.
test('chip is neutral until main pushes a security state (tls-trust-surface checkpoint 9)', async () => {
  const h = harness();
  const controller = await create(h);
  controller.updateAddressChip({ url: 'https://a.example/' });
  assert.equal(h.els.addressChip.attributes.get('data-security'), 'none');
  let label = h.els.addressChip.attributes.get('aria-label');
  assert.doesNotMatch(label, /secure/i);

  controller.updateAddressChip({ url: 'http://a.example/' });
  assert.equal(h.els.addressChip.attributes.get('data-security'), 'none');
  label = h.els.addressChip.attributes.get('aria-label');
  assert.doesNotMatch(label, /secure/i);

  // The pushed states still map exactly as before once they land.
  controller.updateAddressChip({ url: 'https://a.example/', security: 'secure' });
  assert.equal(h.els.addressChip.attributes.get('data-security'), 'secure');
  controller.updateAddressChip({ url: 'https://a.example/', security: 'overridden' });
  assert.equal(h.els.addressChip.attributes.get('data-security'), 'overridden');
  controller.updateAddressChip({ url: 'http://a.example/', security: 'insecure' });
  assert.equal(h.els.addressChip.attributes.get('data-security'), 'insecure');
});

test('updateAddressChip: DD16 — a failed/cert-blocked tab reports none, never "secure", even with a stale prior tab.security', async () => {
  const h = harness();
  const controller = await create(h);
  controller.updateAddressChip({
    url: 'https://a.example/',
    security: 'secure', // stale — left over from a prior successful commit
    loadFailure: { code: -202, name: 'ERR_CERT_AUTHORITY_INVALID', url: 'https://a.example/', cert: { error: 'X' } }
  });
  assert.equal(h.els.addressChip.attributes.get('data-security'), 'none');
  const label = h.els.addressChip.attributes.get('aria-label');
  assert.doesNotMatch(label, /secure/i);
});

test('updateAddressChip: unparseable web URL falls back to the neutral default (no data-security)', async () => {
  const h = harness();
  const controller = await create(h);
  controller.updateAddressChip({ url: 'not a url' });
  assert.equal(h.els.addressChip.attributes.has('data-state'), false);
  assert.equal(h.els.addressChip.attributes.has('data-security'), false);
  assert.equal(h.els.addressChip.attributes.get('aria-label'), 'Site information');
});

test('grep-AC: data-secure never appears in src/', () => {
  const { execSync } = require('node:child_process');
  const out = execSync('grep -rn "data-secure" src/ || true', { cwd: path.join(__dirname, '../..') }).toString();
  assert.equal(out.trim(), '', 'data-secure must be fully replaced by data-security across src/');
});

// ---------------------------------------------------------------------------
// Mission 26 Flight 2 (leg `local-pdf-chrome`, AC 7/8): the Enter guard and the surfaces a local-PDF tab reads.
// ---------------------------------------------------------------------------

const pdfTab = (displayPath, extra = {}) => ({
  id: 'pdf',
  internal: false,
  wcId: 9,
  url: displayPath,
  container: { id: 'burner-1', burner: true },
  localPdf: { displayPath },
  ...extra
});

for (const [label, displayPath] of [
  ['a POSIX path', '/docs/a.pdf'],
  ['a path with a space', '/docs/my report.pdf'],
  ['a Windows path', 'C:\\Users\\me\\a.pdf']
]) {
  test(`Enter guard: the unchanged ${label} is a no-op (no navigation, no search, no new tab)`, async () => {
    const h = harness();
    const controller = await create(h);
    h.state.active = pdfTab(displayPath);
    controller.navigate(displayPath);
    controller.navigate(`  ${displayPath}  `);
    assert.deepEqual(h.state.calls, []);
  });
}

test('Enter guard: an edit reverted to the same text is a no-op; an edited value navigates normally', async () => {
  const h = harness();
  const controller = await create(h);
  h.state.active = pdfTab('/docs/a.pdf');
  controller.navigate('/docs/a.pdf');
  assert.deepEqual(h.state.calls, [], 'reverted to the same text');
  controller.navigate('https://example.test/');
  assert.deepEqual(h.state.calls.pop(), ['navigate', { wcId: 9, verb: 'loadURL', args: ['https://example.test/'] }]);
  controller.navigate('/docs/b.pdf');
  assert.equal(h.state.calls.length, 1, 'a different path is an ordinary entry');
});

test('Enter guard: a tab WITHOUT the flag whose address equals a path is unchanged behavior', async () => {
  const h = harness();
  const controller = await create(h);
  h.state.active = { id: 'web', internal: false, wcId: 9, url: '/docs/a.pdf', container: { id: 'jar' } };
  controller.navigate('/docs/a.pdf');
  assert.equal(h.state.calls.length, 1, 'no guard without the flag');
});

test('Enter guard sits before toUrl: it never even converts the path', async () => {
  const h = harness();
  let converted = 0;
  const controller = await create({
    ...h,
    deps: {
      ...h.deps,
      buildSearchUrl: (...a) => {
        converted += 1;
        return buildSearchUrl(...a);
      }
    }
  });
  h.state.active = pdfTab('hello world.pdf');
  controller.navigate('hello world.pdf');
  assert.equal(converted, 0);
  assert.deepEqual(h.state.calls, []);
});

test('a local-PDF tab: the star is inert (burner), suggestions never query, the chip claims neither secure nor insecure', async () => {
  const h = harness();
  const controller = await create(h);
  const tab = pdfTab('/docs/a.pdf', { security: 'none' });
  controller.refreshStar(tab);
  assert.equal(h.els.star.classList.contains('hidden'), true);
  h.state.active = tab;
  h.ctx.activeTabId = 'pdf';
  h.els.address.value = '/docs/a';
  h.els.address.listeners.get('input')();
  await new Promise((resolve) => setTimeout(resolve, 110));
  assert.equal(
    h.state.calls.some(([n]) => n === 'historySuggest' || n === 'bookmarksSuggest'),
    false
  );
  for (const p of ['/docs/a.pdf', 'C:\\docs\\a.pdf']) {
    controller.updateAddressChip(pdfTab(p, { security: 'none' }));
    const sec = h.els.addressChip.attributes.get('data-security');
    assert.ok(sec === undefined || sec === 'none', `${p}: ${sec}`);
  }
});
