'use strict';

// Unit tests for src/main/automation/nav.js
//
// Electron-free: nav.js does NOT require('electron') at the top, and resolveContents
// (which it delegates to) is also Electron-free. These tests run under plain
// `node --test` with no Electron stub. Fake wc/session objects stand in for real
// Electron webContents and Session objects.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { navigate, goBack, goForward, reload } = require('../../src/main/automation/nav');

// ---------------------------------------------------------------------------
// Fake webContents helpers — mirrors automation-resolve.test.js style
// ---------------------------------------------------------------------------

/**
 * Build a minimal fake webContents for a web/guest context.
 * loadURL records calls and returns a resolved promise.
 */
function makeGuestWc(id) {
  const wc = {
    id,
    session: { __goldfinchInternal: false },
    isDestroyed() {
      return false;
    },
    loadURLCalls: [],
    loadURL(url) {
      this.loadURLCalls.push(url);
      return Promise.resolve();
    },
    goBackCalled: false,
    goForwardCalled: false,
    navigationHistory: {
      goBack() {
        wc.goBackCalled = true;
      },
      goForward() {
        wc.goForwardCalled = true;
      }
    },
    reloadCalled: false,
    reload() {
      this.reloadCalled = true;
    },
    hardReloadCalled: false,
    reloadIgnoringCache() {
      this.hardReloadCalled = true;
    }
  };
  return wc;
}

/**
 * Build a fake internal-session webContents (goldfinch://settings guest).
 * Records every nav method so admin-path tests can assert NO side effect fired.
 */
function makeInternalWc(id) {
  const wc = {
    id,
    session: { __goldfinchInternal: true },
    isDestroyed() {
      return false;
    },
    loadURLCalls: [],
    loadURL(url) {
      this.loadURLCalls.push(url);
      return Promise.resolve();
    },
    goBackCalled: false,
    goForwardCalled: false,
    navigationHistory: {
      goBack() {
        wc.goBackCalled = true;
      },
      goForward() {
        wc.goForwardCalled = true;
      }
    },
    reloadCalled: false,
    reload() {
      this.reloadCalled = true;
    },
    hardReloadCalled: false,
    reloadIgnoringCache() {
      this.hardReloadCalled = true;
    }
  };
  return wc;
}

/**
 * Build a fake destroyed webContents.
 */
function makeDestroyedWc(id) {
  return {
    id,
    session: { __goldfinchInternal: false },
    isDestroyed() {
      return true;
    },
    loadURLCalls: [],
    loadURL(url) {
      this.loadURLCalls.push(url);
      return Promise.resolve();
    }
  };
}

// ---------------------------------------------------------------------------
// navigate — URL safety gate (DD6, AC1)
// ---------------------------------------------------------------------------

test('navigate: safe http URL → loadURL called with exact URL', async () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await navigate(10, 'https://example.com', deps);
  assert.equal(wc.loadURLCalls.length, 1);
  assert.equal(wc.loadURLCalls[0], 'https://example.com');
});

test('navigate: about:blank → loadURL called (valid target)', async () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await navigate(10, 'about:blank', deps);
  assert.equal(wc.loadURLCalls.length, 1);
  assert.equal(wc.loadURLCalls[0], 'about:blank');
});

test('navigate: goldfinch://settings → throws bad-url, loadURL NOT called', async () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await assert.rejects(
    () => navigate(10, 'goldfinch://settings', deps),
    (err) => err instanceof Error && err.message.includes('automation: bad-url')
  );
  assert.equal(wc.loadURLCalls.length, 0, 'loadURL must NOT be called for bad-url');
});

test('navigate: file: URL → throws bad-url, loadURL NOT called', async () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await assert.rejects(
    () => navigate(10, 'file:///etc/passwd', deps),
    (err) => err instanceof Error && err.message.includes('automation: bad-url')
  );
  assert.equal(wc.loadURLCalls.length, 0);
});

test('navigate: data: URL → throws bad-url, loadURL NOT called', async () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await assert.rejects(
    () => navigate(10, 'data:text/html,<h1>hi</h1>', deps),
    (err) => err instanceof Error && err.message.includes('automation: bad-url')
  );
  assert.equal(wc.loadURLCalls.length, 0);
});

test('navigate: javascript: URL → throws bad-url, loadURL NOT called', async () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await assert.rejects(
    () => navigate(10, 'javascript:alert(1)', deps),
    (err) => err instanceof Error && err.message.includes('automation: bad-url')
  );
  assert.equal(wc.loadURLCalls.length, 0);
});

test('navigate: non-string (number) → throws bad-url, loadURL NOT called', async () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await assert.rejects(
    // @ts-expect-error — intentionally passing wrong type
    () => navigate(10, 42, deps),
    (err) => err instanceof Error && err.message.includes('automation: bad-url')
  );
  assert.equal(wc.loadURLCalls.length, 0);
});

test('navigate: non-string (null) → throws bad-url, loadURL NOT called', async () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await assert.rejects(
    // @ts-expect-error — intentionally passing wrong type
    () => navigate(10, null, deps),
    (err) => err instanceof Error && err.message.includes('automation: bad-url')
  );
  assert.equal(wc.loadURLCalls.length, 0);
});

test('navigate: non-string (undefined) → throws bad-url, loadURL NOT called', async () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await assert.rejects(
    // @ts-expect-error — intentionally passing wrong type
    () => navigate(10, undefined, deps),
    (err) => err instanceof Error && err.message.includes('automation: bad-url')
  );
  assert.equal(wc.loadURLCalls.length, 0);
});

// ---------------------------------------------------------------------------
// navigate — URL gate fires BEFORE resolve (AC1 ordering guarantee)
// ---------------------------------------------------------------------------

test('navigate: unsafe URL + invalid wcId → bad-url error (URL gate fires first)', async () => {
  // fromId returns null for any id — but the bad-url gate should fire before resolve
  const deps = { fromId: () => null, chromeContents: null };
  await assert.rejects(
    () => navigate(999, 'goldfinch://settings', deps),
    (err) => err instanceof Error && err.message.includes('automation: bad-url')
  );
});

// ---------------------------------------------------------------------------
// navigate — resolveContents guard (AC2, DD5)
// ---------------------------------------------------------------------------

test('navigate: internal-session wcId with safe URL → throws internal-session, loadURL NOT called', async () => {
  const internalWc = makeInternalWc(99);
  const deps = { fromId: (id) => (id === 99 ? internalWc : null), chromeContents: null };
  // URL is safe, passes the gate; resolve guard fires
  await assert.rejects(
    () => navigate(99, 'https://example.com', deps),
    (err) => err instanceof Error && err.message.includes('automation: internal-session')
  );
  assert.equal(internalWc.loadURLCalls.length, 0, 'loadURL must NOT be called for internal-session wcId');
});

test('navigate: bad wcId (fromId returns null) → throws no-such-contents', async () => {
  const deps = { fromId: () => null, chromeContents: null };
  await assert.rejects(
    () => navigate(42, 'https://example.com', deps),
    (err) => err instanceof Error && err.message.includes('automation: no-such-contents')
  );
});

test('navigate: destroyed wcId → throws no-such-contents', async () => {
  const destroyedWc = makeDestroyedWc(55);
  const deps = { fromId: (id) => (id === 55 ? destroyedWc : null), chromeContents: null };
  await assert.rejects(
    () => navigate(55, 'https://example.com', deps),
    (err) => err instanceof Error && err.message.includes('automation: no-such-contents')
  );
  assert.equal(destroyedWc.loadURLCalls.length, 0);
});

// ---------------------------------------------------------------------------
// goBack — AC3
// ---------------------------------------------------------------------------

test('goBack: valid guest wcId → wc.goBack() called once', () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  goBack(10, deps);
  assert.equal(wc.goBackCalled, true);
});

test('goBack: internal-session wcId → throws internal-session (no navigation side effect)', () => {
  const internalWc = makeInternalWc(99);
  const deps = { fromId: (id) => (id === 99 ? internalWc : null), chromeContents: null };
  assert.throws(
    () => goBack(99, deps),
    (err) => err instanceof Error && err.message.includes('automation: internal-session')
  );
});

test('goBack: bad wcId → throws no-such-contents', () => {
  const deps = { fromId: () => null, chromeContents: null };
  assert.throws(
    () => goBack(42, deps),
    (err) => err instanceof Error && err.message.includes('automation: no-such-contents')
  );
});

test('goBack: destroyed wcId → throws no-such-contents', () => {
  const destroyedWc = makeDestroyedWc(55);
  const deps = { fromId: (id) => (id === 55 ? destroyedWc : null), chromeContents: null };
  assert.throws(
    () => goBack(55, deps),
    (err) => err instanceof Error && err.message.includes('automation: no-such-contents')
  );
});

// ---------------------------------------------------------------------------
// goForward — AC3
// ---------------------------------------------------------------------------

test('goForward: valid guest wcId → wc.goForward() called once', () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  goForward(10, deps);
  assert.equal(wc.goForwardCalled, true);
});

test('goForward: internal-session wcId → throws internal-session', () => {
  const internalWc = makeInternalWc(99);
  const deps = { fromId: (id) => (id === 99 ? internalWc : null), chromeContents: null };
  assert.throws(
    () => goForward(99, deps),
    (err) => err instanceof Error && err.message.includes('automation: internal-session')
  );
});

test('goForward: bad wcId → throws no-such-contents', () => {
  const deps = { fromId: () => null, chromeContents: null };
  assert.throws(
    () => goForward(42, deps),
    (err) => err instanceof Error && err.message.includes('automation: no-such-contents')
  );
});

test('goForward: destroyed wcId → throws no-such-contents', () => {
  const destroyedWc = makeDestroyedWc(55);
  const deps = { fromId: (id) => (id === 55 ? destroyedWc : null), chromeContents: null };
  assert.throws(
    () => goForward(55, deps),
    (err) => err instanceof Error && err.message.includes('automation: no-such-contents')
  );
});

// ---------------------------------------------------------------------------
// reload — AC3
// ---------------------------------------------------------------------------

test('reload: valid guest wcId → wc.reload() called once', () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  reload(10, deps);
  assert.equal(wc.reloadCalled, true);
});

test('reload: opts.ignoreCache === true → wc.reloadIgnoringCache(), never wc.reload() (Sortie 03 DD6)', () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  reload(10, deps, { ignoreCache: true });
  assert.equal(wc.hardReloadCalled, true);
  assert.equal(wc.reloadCalled, false);
});

test('reload: absent / {} / false / "true" / 1 ignoreCache → plain wc.reload() (strict boolean true only)', () => {
  for (const opts of [undefined, {}, { ignoreCache: false }, { ignoreCache: 'true' }, { ignoreCache: 1 }]) {
    const wc = makeGuestWc(10);
    const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
    reload(10, deps, opts);
    assert.equal(wc.reloadCalled, true, JSON.stringify(opts));
    assert.equal(wc.hardReloadCalled, false, JSON.stringify(opts));
  }
});

test('reload: internal-session guard throws before either call, even with ignoreCache:true', () => {
  const internalWc = makeInternalWc(99);
  const deps = { fromId: (id) => (id === 99 ? internalWc : null), chromeContents: null, allowInternal: true };
  assert.throws(() => reload(99, deps, { ignoreCache: true }), /internal-session excluded/);
  assert.equal(internalWc.reloadCalled, false);
  assert.equal(internalWc.hardReloadCalled, false);
});

test('reload: internal-session wcId → throws internal-session', () => {
  const internalWc = makeInternalWc(99);
  const deps = { fromId: (id) => (id === 99 ? internalWc : null), chromeContents: null };
  assert.throws(
    () => reload(99, deps),
    (err) => err instanceof Error && err.message.includes('automation: internal-session')
  );
});

test('reload: bad wcId → throws no-such-contents', () => {
  const deps = { fromId: () => null, chromeContents: null };
  assert.throws(
    () => reload(42, deps),
    (err) => err instanceof Error && err.message.includes('automation: no-such-contents')
  );
});

test('reload: destroyed wcId → throws no-such-contents', () => {
  const destroyedWc = makeDestroyedWc(55);
  const deps = { fromId: (id) => (id === 55 ? destroyedWc : null), chromeContents: null };
  assert.throws(
    () => reload(55, deps),
    (err) => err instanceof Error && err.message.includes('automation: no-such-contents')
  );
});

// ---------------------------------------------------------------------------
// dispatch correctness — each function calls the right wc method (AC3)
// ---------------------------------------------------------------------------

test('goBack/goForward/reload each call the correct wc method and not the others', () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };

  goBack(10, deps);
  assert.equal(wc.goBackCalled, true, 'goBack must call wc.goBack');
  assert.equal(wc.goForwardCalled, false, 'goBack must NOT call wc.goForward');
  assert.equal(wc.reloadCalled, false, 'goBack must NOT call wc.reload');

  const wc2 = makeGuestWc(10);
  const deps2 = { fromId: (id) => (id === 10 ? wc2 : null), chromeContents: null };
  goForward(10, deps2);
  assert.equal(wc2.goForwardCalled, true, 'goForward must call wc.goForward');
  assert.equal(wc2.goBackCalled, false, 'goForward must NOT call wc.goBack');
  assert.equal(wc2.reloadCalled, false, 'goForward must NOT call wc.reload');

  const wc3 = makeGuestWc(10);
  const deps3 = { fromId: (id) => (id === 10 ? wc3 : null), chromeContents: null };
  reload(10, deps3);
  assert.equal(wc3.reloadCalled, true, 'reload must call wc.reload');
  assert.equal(wc3.goBackCalled, false, 'reload must NOT call wc.goBack');
  assert.equal(wc3.goForwardCalled, false, 'reload must NOT call wc.goForward');
});

// ---------------------------------------------------------------------------
// ADMIN PATH — op-local internal-session guard (DD6, Leg 2)
//
// These tests construct deps WITH allowInternal:true. Under that flag,
// resolveContents SKIPS its internal-session throw (admin's sole relaxation),
// so the ONLY thing refusing the internal wcId is nav.js's OWN op-local
// isInternalContents guard. The pre-existing internal-refusal cases above pass
// deps WITHOUT allowInternal, so they exercise resolveContents's throw and would
// stay green even if the op-local guard were removed — hence these dedicated
// admin-path assertions per op. Each also asserts NO navigation side effect fired.
// ---------------------------------------------------------------------------

test('navigate: internal wcId under allowInternal:true → op-local guard refuses, loadURL NOT called', async () => {
  const internalWc = makeInternalWc(99);
  const deps = { fromId: (id) => (id === 99 ? internalWc : null), chromeContents: null, allowInternal: true };
  await assert.rejects(
    () => navigate(99, 'https://example.com', deps),
    (err) => err instanceof Error && err.message.includes('automation: navigate — internal-session excluded')
  );
  assert.equal(internalWc.loadURLCalls.length, 0, 'admin must NOT drive loadURL on the internal session');
});

test('goBack: internal wcId under allowInternal:true → op-local guard refuses, goBack NOT called', () => {
  const internalWc = makeInternalWc(99);
  const deps = { fromId: (id) => (id === 99 ? internalWc : null), chromeContents: null, allowInternal: true };
  assert.throws(
    () => goBack(99, deps),
    (err) => err instanceof Error && err.message.includes('automation: goBack — internal-session excluded')
  );
  assert.equal(internalWc.goBackCalled, false, 'admin must NOT drive goBack on the internal session');
});

test('goForward: internal wcId under allowInternal:true → op-local guard refuses, goForward NOT called', () => {
  const internalWc = makeInternalWc(99);
  const deps = { fromId: (id) => (id === 99 ? internalWc : null), chromeContents: null, allowInternal: true };
  assert.throws(
    () => goForward(99, deps),
    (err) => err instanceof Error && err.message.includes('automation: goForward — internal-session excluded')
  );
  assert.equal(internalWc.goForwardCalled, false, 'admin must NOT drive goForward on the internal session');
});

test('reload: internal wcId under allowInternal:true → op-local guard refuses, reload NOT called', () => {
  const internalWc = makeInternalWc(99);
  const deps = { fromId: (id) => (id === 99 ? internalWc : null), chromeContents: null, allowInternal: true };
  assert.throws(
    () => reload(99, deps),
    (err) => err instanceof Error && err.message.includes('automation: reload — internal-session excluded')
  );
  assert.equal(internalWc.reloadCalled, false, 'admin must NOT drive reload on the internal session');
});

// Guest tabs remain drivable under allowInternal:true (the guard is internal-only,
// not an admin-wide block).
test('navigate: guest wcId under allowInternal:true → loadURL still called (guard is internal-only)', async () => {
  const wc = makeGuestWc(10);
  const deps = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null, allowInternal: true };
  await navigate(10, 'https://example.com', deps);
  assert.equal(wc.loadURLCalls.length, 1);
  assert.equal(wc.loadURLCalls[0], 'https://example.com');
});

// ---------------------------------------------------------------------------
// Mission 26 Flight 1 (DD16): the four navigation ops write the operator-navigation mark
// ---------------------------------------------------------------------------

test('DD16: navigate / goBack / goForward / reload (and hard reload) each call markOperatorNavigation(wcId) before navigating', async () => {
  const wc = makeGuestWc(10);
  const marks = [];
  const deps = {
    fromId: (id) => (id === 10 ? wc : null),
    chromeContents: null,
    markOperatorNavigation: (id) => marks.push(id)
  };
  await navigate(10, 'https://example.com', deps);
  goBack(10, deps);
  goForward(10, deps);
  reload(10, deps);
  reload(10, deps, { ignoreCache: true });
  assert.deepEqual(marks, [10, 10, 10, 10, 10]);
});

test('DD16: a refused navigate (unsafe URL, internal session) writes no mark; an absent dep is fine', async () => {
  const marks = [];
  const wc = makeGuestWc(10);
  const internal = makeInternalWc(11);
  const deps = {
    fromId: (id) => (id === 10 ? wc : id === 11 ? internal : null),
    chromeContents: null,
    allowInternal: true,
    markOperatorNavigation: (id) => marks.push(id)
  };
  await assert.rejects(() => navigate(10, 'javascript:alert(1)', deps));
  await assert.rejects(() => navigate(11, 'https://example.com', deps));
  assert.throws(() => goBack(11, deps));
  assert.throws(() => reload(11, deps));
  assert.deepEqual(marks, []);
  const plain = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await navigate(10, 'https://example.com', plain);
  assert.doesNotThrow(() => goBack(10, plain));
});

// ---------------------------------------------------------------------------
// Mission 27 Flight 1 (leg `will-prevent-unload`, DR2): the four ops note the automation verb AFTER resolve and
// the internal check, BEFORE the Electron call.
// ---------------------------------------------------------------------------

test('unload guard: navigate / goBack / goForward / reload note noteAutomationVerb(wcId) between the checks and the Electron call', async () => {
  const order = [];
  const wc = makeGuestWc(10);
  wc.loadURL = () => {
    order.push('electron');
    return Promise.resolve();
  };
  wc.navigationHistory.goBack = () => order.push('electron');
  wc.navigationHistory.goForward = () => order.push('electron');
  wc.reload = () => order.push('electron');
  wc.reloadIgnoringCache = () => order.push('electron');
  const deps = {
    fromId: (id) => (id === 10 ? wc : null),
    chromeContents: null,
    noteAutomationVerb: (id) => order.push(`note:${id}`)
  };
  await navigate(10, 'https://example.com', deps);
  goBack(10, deps);
  goForward(10, deps);
  reload(10, deps);
  reload(10, deps, { ignoreCache: true });
  assert.deepEqual(order, Array(5).fill(['note:10', 'electron']).flat());
});

test('unload guard: a refused op (unsafe URL, internal session, bad handle) notes nothing; an absent dep is fine', async () => {
  const notes = [];
  const wc = makeGuestWc(10);
  const internal = makeInternalWc(11);
  const deps = {
    fromId: (id) => (id === 10 ? wc : id === 11 ? internal : null),
    chromeContents: null,
    allowInternal: true,
    noteAutomationVerb: (id) => notes.push(id)
  };
  await assert.rejects(() => navigate(10, 'javascript:alert(1)', deps));
  await assert.rejects(() => navigate(11, 'https://example.com', deps));
  assert.throws(() => goBack(11, deps));
  assert.throws(() => goBack(99, deps));
  assert.deepEqual(notes, []);
  const plain = { fromId: (id) => (id === 10 ? wc : null), chromeContents: null };
  await navigate(10, 'https://example.com', plain);
});
