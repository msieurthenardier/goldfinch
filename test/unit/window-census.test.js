'use strict';

// Unit tests for src/main/window-census.js (M09 F7 DD2).
//
// Electron-free: window-census.js is duck-typed over the registry's records exactly
// as window-registry.js is, so these run under plain `node --test` with fakes and no
// Electron stub. main.js is unit-test-exempt (Electron-bound) — extracting the row
// builder is what makes DD2 provable at all.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { buildWindowCensus } = require('../../src/main/window-census');

/** A manager fake exposing ONLY the two members DD2 reads: isVisible() + getView(). */
const mgr = (wcId, visible, { destroyed = false, viewNull = false } = {}) => ({
  isVisible: () => visible,
  getView: () => (viewNull ? null : { webContents: { id: wcId, isDestroyed: () => destroyed } })
});

/** A registry record fake. */
const rec = ({
  id,
  chromeWcId = id * 10,
  booted = true,
  activeTabWcId = null,
  sheet = null,
  findOverlay = null,
  savePrompt = null
} = {}) => ({
  win: { id },
  chromeView: { webContents: { id: chromeWcId } },
  tabViews: new Map(),
  activeTabWcId,
  bootConfigServed: booted,
  sheet,
  findOverlay,
  savePrompt
});

test('window-census: one record → one row carrying every AC5 field', () => {
  const r = rec({
    id: 1,
    chromeWcId: 11,
    booted: true,
    activeTabWcId: 55,
    sheet: mgr(77, true),
    findOverlay: mgr(88, false)
  });
  const [row] = buildWindowCensus([r], r);
  assert.deepEqual(row, {
    windowId: 1,
    chromeWcId: 11,
    booted: true,
    activeTabWcId: 55,
    lastFocused: true,
    sheetVisible: true,
    findVisible: false,
    savePromptVisible: false,
    savePromptPaused: false,
    sheetWcId: 77,
    findWcId: 88,
    chromePid: null,
    recoveryPaused: false,
    keyboardFocus: null
  });
});

// ---------------------------------------------------------------------------
// savePromptVisible / savePromptPaused (Sortie 06 Leg 1, DD10/AC26)
// ---------------------------------------------------------------------------

test('window-census: savePromptVisible/savePromptPaused are ALWAYS-present booleans read LIVE from rec.savePrompt, and no savePromptWcId is exposed', () => {
  const prompt = { visible: false, paused: false };
  const manager = {
    isVisible: () => prompt.visible,
    isPaused: () => prompt.paused,
    getView: () => ({ webContents: { id: 99, isDestroyed: () => false } })
  };
  const r = rec({ id: 1, savePrompt: manager });
  let [row] = buildWindowCensus([r], r);
  assert.equal(row.savePromptVisible, false);
  assert.equal(row.savePromptPaused, false);
  prompt.visible = true;
  prompt.paused = true;
  [row] = buildWindowCensus([r], r);
  assert.equal(row.savePromptVisible, true);
  assert.equal(row.savePromptPaused, true);
  assert.equal('savePromptWcId' in row, false, 'the prompt wcId is deliberately never exposed');
  assert.ok(!JSON.stringify(row).includes('99'), 'no prompt wcId leaks under any key');
});

test('window-census: a null / never-created / throwing savePrompt reads false,false (no throw)', () => {
  const never = rec({ id: 1, savePrompt: null });
  const [a] = buildWindowCensus([never], never);
  assert.equal(a.savePromptVisible, false);
  assert.equal(a.savePromptPaused, false);
  const throwing = rec({
    id: 2,
    savePrompt: {
      isVisible: () => {
        throw new Error('torn down');
      },
      isPaused: () => {
        throw new Error('torn down');
      }
    }
  });
  const [b] = buildWindowCensus([throwing], throwing);
  assert.equal(b.savePromptVisible, false);
  assert.equal(b.savePromptPaused, false);
});

// ---------------------------------------------------------------------------
// chromePid / recoveryPaused (Mission 20 Flight 3 Leg 3, DD9/AC9)
// ---------------------------------------------------------------------------

test('window-census: chromePid reads getOSProcessId(), coerced 0/undefined/throw → null', () => {
  const withPid = (getOSProcessId) => ({
    win: { id: 1 },
    chromeView: { webContents: { id: 11, getOSProcessId } },
    tabViews: new Map(),
    activeTabWcId: null,
    bootConfigServed: true,
    sheet: null,
    findOverlay: null
  });
  assert.equal(buildWindowCensus([withPid(() => 4242)], null)[0].chromePid, 4242);
  assert.equal(buildWindowCensus([withPid(() => 0)], null)[0].chromePid, null);
  assert.equal(buildWindowCensus([withPid(() => undefined)], null)[0].chromePid, null);
  assert.equal(
    buildWindowCensus(
      [
        withPid(() => {
          throw new Error('gone');
        })
      ],
      null
    )[0].chromePid,
    null
  );
});

test('window-census: recoveryPaused reflects rec.chromeRecoveryPaused, coerced to a boolean', () => {
  const paused = rec({ id: 1 });
  paused.chromeRecoveryPaused = true;
  const notPaused = rec({ id: 2 });
  assert.equal(buildWindowCensus([paused], null)[0].recoveryPaused, true);
  assert.equal(buildWindowCensus([notPaused], null)[0].recoveryPaused, false);
});

test('window-census: a paused window reports booted:false AND recoveryPaused:true together (acceptance-run fix pass F1)', () => {
  // chrome-recovery.js's pause branch clears bootConfigServed on the SAME
  // record it sets chromeRecoveryPaused on — a real paused record can never
  // present as booted:true, which is what previously left enumerateTabs
  // trying (and hanging) against a dead chrome.
  const paused = rec({ id: 1, booted: false });
  paused.chromeRecoveryPaused = true;
  const [row] = buildWindowCensus([paused], null);
  assert.equal(row.booted, false);
  assert.equal(row.recoveryPaused, true);
});

test('window-census: two records → INSERTION ORDER preserved', () => {
  const a = rec({ id: 1 });
  const b = rec({ id: 2 });
  assert.deepEqual(
    buildWindowCensus([a, b], a).map((r) => r.windowId),
    [1, 2]
  );
  // The census does not sort — a later-created window stays later.
  assert.deepEqual(
    buildWindowCensus([b, a], a).map((r) => r.windowId),
    [2, 1]
  );
});

test('window-census: booted mirrors bootConfigServed BOTH ways', () => {
  const midBoot = rec({ id: 1, booted: false });
  const booted = rec({ id: 2, booted: true });
  const rows = buildWindowCensus([midBoot, booted], booted);
  assert.equal(rows[0].booted, false);
  assert.equal(rows[1].booted, true);
});

test('window-census: sheet:null / findOverlay:null (leg 1 AC8b close-path state) → no throw, visible false, ids ABSENT', () => {
  // Leg 1 nulls both slots in the window's `close` handler while the record stays
  // reachable until registry.remove() at `closed` — so both CAN be null on a LIVE record.
  const r = rec({ id: 1, sheet: null, findOverlay: null });
  const [row] = buildWindowCensus([r], r);
  assert.equal(row.sheetVisible, false);
  assert.equal(row.findVisible, false);
  assert.equal('sheetWcId' in row, false);
  assert.equal('findWcId' in row, false);
});

test('window-census: a manager whose getView() returns null (lazy — never shown) → id ABSENT, not null', () => {
  // "ABSENT ⇒ never created" is DD2's stated contract and leg 4's two-menus variant
  // reads it. A future "normalize to null" refactor must fail HERE, loudly: a caller
  // must be able to tell "no sheet has ever existed" from "the sheet exists, hidden".
  const r = rec({ id: 1, sheet: mgr(77, false, { viewNull: true }) });
  const [row] = buildWindowCensus([r], r);
  assert.equal('sheetWcId' in row, false);
  assert.notEqual(row.sheetWcId, null); // undefined, and the KEY is not present at all
});

test('window-census: a manager whose view webContents isDestroyed() → id absent, no throw', () => {
  const r = rec({ id: 1, sheet: mgr(77, false, { destroyed: true }) });
  const [row] = buildWindowCensus([r], r);
  assert.equal('sheetWcId' in row, false);
});

test('window-census: sheetVisible TRUE with sheetWcId present, and FALSE with the id STILL present (instantiated-but-hidden)', () => {
  // The distinction the separate field exists for. A present id conflates "visible"
  // with "instantiated but hidden"; without this, leg 4's two-menus variant has no
  // observable at all.
  const shown = rec({ id: 1, sheet: mgr(77, true) });
  const hidden = rec({ id: 2, sheet: mgr(88, false) });
  const rows = buildWindowCensus([shown, hidden], shown);
  assert.equal(rows[0].sheetVisible, true);
  assert.equal(rows[0].sheetWcId, 77);
  assert.equal(rows[1].sheetVisible, false);
  assert.equal(rows[1].sheetWcId, 88); // present — hidden is NOT "never created"
});

test('window-census: TWO windows can report sheetVisible true simultaneously (the roaming singleton is retired)', () => {
  const a = rec({ id: 1, sheet: mgr(77, true) });
  const b = rec({ id: 2, sheet: mgr(88, true) });
  const rows = buildWindowCensus([a, b], a);
  assert.deepEqual(
    rows.map((r) => r.sheetVisible),
    [true, true]
  );
  assert.notEqual(rows[0].sheetWcId, rows[1].sheetWcId); // two DISTINCT sheets
});

test('window-census: lastFocused is true for EXACTLY one row', () => {
  const a = rec({ id: 1 });
  const b = rec({ id: 2 });
  const c = rec({ id: 3 });
  const rows = buildWindowCensus([a, b, c], b);
  assert.deepEqual(
    rows.map((r) => r.lastFocused),
    [false, true, false]
  );
});

test('window-census: ZERO rows are lastFocused when the record matches none — the census NEVER invents a fallback', () => {
  // The membership-validated first-record fallback is the REGISTRY's
  // (getLastFocused, window-registry.js:130-135), not the census's. If the census
  // invented one, a stale/absent focus record would silently read as a real focus claim.
  const a = rec({ id: 1 });
  const b = rec({ id: 2 });
  const stranger = rec({ id: 99 });
  assert.deepEqual(
    buildWindowCensus([a, b], stranger).map((r) => r.lastFocused),
    [false, false]
  );
  assert.deepEqual(
    buildWindowCensus([a, b], null).map((r) => r.lastFocused),
    [false, false]
  );
  assert.deepEqual(
    buildWindowCensus([a, b], undefined).map((r) => r.lastFocused),
    [false, false]
  );
});

test('window-census: lastFocused compares by IDENTITY, not by window id', () => {
  // A same-id-but-different-object record must not read as focused: identity is the
  // contract (main.js passes registry.getLastFocused()'s actual record).
  const a = rec({ id: 1 });
  const twin = rec({ id: 1 });
  assert.deepEqual(
    buildWindowCensus([a], twin).map((r) => r.lastFocused),
    [false]
  );
});

test('window-census: ZERO NEW STATE — mutating a record between two calls is reflected in the second', () => {
  // The strongest argument for the op, so it is pinned: nothing is cached, there is
  // no rebuild trigger, and there is nothing to invalidate. A future memoization
  // must fail HERE.
  const r = rec({ id: 1, booted: false, activeTabWcId: null, sheet: null });
  const first = buildWindowCensus([r], r);
  assert.equal(first[0].booted, false);
  assert.equal(first[0].activeTabWcId, null);
  assert.equal('sheetWcId' in first[0], false);

  r.bootConfigServed = true;
  r.activeTabWcId = 42;
  r.sheet = mgr(77, true);

  const second = buildWindowCensus([r], r);
  assert.equal(second[0].booted, true);
  assert.equal(second[0].activeTabWcId, 42);
  assert.equal(second[0].sheetWcId, 77);
  assert.equal(second[0].sheetVisible, true);
});

test('window-census: activeTabWcId null-normalizes (undefined → null), unlike the lazy overlay ids', () => {
  // activeTabWcId is ALWAYS present on the row: "no active tab" is a real state of an
  // existing window, not a "never created" one. Contrast sheetWcId/findWcId.
  const r = rec({ id: 1, activeTabWcId: undefined });
  const [row] = buildWindowCensus([r], r);
  assert.equal(row.activeTabWcId, null);
  assert.equal('activeTabWcId' in row, true);
});

test('window-census: empty / null records → empty array', () => {
  assert.deepEqual(buildWindowCensus([], null), []);
  assert.deepEqual(buildWindowCensus(null, null), []);
  assert.deepEqual(buildWindowCensus(undefined, undefined), []);
});

test('window-census: a manager whose isVisible() throws → visible false, no throw (mid-teardown tolerance)', () => {
  const r = rec({ id: 1 });
  r.sheet = {
    isVisible: () => {
      throw new Error('destroyed');
    },
    getView: () => null
  };
  const [row] = buildWindowCensus([r], r);
  assert.equal(row.sheetVisible, false);
});

// ---------------------------------------------------------------------------
// M14 F2 L2 (DD1a) — popup census entries. Appended AFTER the window rows, in
// the DISTINCT { popupWcId, openerWindowId, url, title } shape (no windowId —
// window-row consumers skip popups structurally). Entries arrive pre-built
// from main.js; this module appends with a minimal shape check. Omitted →
// byte-identical pre-popup behavior.
// ---------------------------------------------------------------------------

test('window-census (popups): entries append after window rows in the exact leg shape — and carry NO windowId', () => {
  const a = rec({ id: 1 });
  const b = rec({ id: 2 });
  const rows = buildWindowCensus([a, b], a, [
    { popupWcId: 701, openerWindowId: 1, url: 'https://popup.example/', title: 'P1' },
    { popupWcId: 702, openerWindowId: 2, url: 'https://popup2.example/', title: 'P2' }
  ]);
  assert.equal(rows.length, 4);
  assert.deepEqual(
    rows.map((r) => r.windowId),
    [1, 2, undefined, undefined],
    'popup entries have no windowId key'
  );
  assert.deepEqual(rows[2], { popupWcId: 701, openerWindowId: 1, url: 'https://popup.example/', title: 'P1' });
  assert.equal(
    'windowId' in rows[2],
    false,
    'discriminate on popupWcId presence — a find(r => r.windowId === …) skips popups'
  );
  assert.deepEqual(rows[3], { popupWcId: 702, openerWindowId: 2, url: 'https://popup2.example/', title: 'P2' });
});

test('window-census (popups): omitted third argument → byte-identical pre-popup rows (house absent idiom)', () => {
  const a = rec({ id: 1 });
  assert.deepEqual(buildWindowCensus([a], a), buildWindowCensus([a], a, []));
  assert.equal(buildWindowCensus([a], a).length, 1);
});

test('window-census (popups): malformed entries (no numeric popupWcId) are skipped — never a fake window row', () => {
  const a = rec({ id: 1 });
  const rows = buildWindowCensus([a], a, [
    null,
    {},
    { popupWcId: 'not-a-number', openerWindowId: 1, url: 'x', title: 'x' },
    { popupWcId: 701, openerWindowId: 1, url: 'https://ok.example/', title: 'OK' }
  ]);
  assert.equal(rows.length, 2, 'only the well-formed entry appended');
  assert.equal(rows[1].popupWcId, 701);
});

// ---------------------------------------------------------------------------
// keyboardFocus (Sortie 11 Leg 1, DD7)
// ---------------------------------------------------------------------------

const fview = (focus, extra = {}) => ({
  webContents: { id: 1, isDestroyed: () => false, isFocused: () => focus, ...extra }
});
const fmgr = (focus, extra) => ({ isVisible: () => false, getView: () => fview(focus, extra) });
const kf = (r) => buildWindowCensus([r], r)[0].keyboardFocus;

test('window-census: keyboardFocus reports each of the five values', () => {
  const r = rec({ id: 1 });
  assert.equal(kf(r), null);
  r.chromeView = fview(true);
  assert.equal(kf(r), 'chrome');
  r.chromeView = fview(false);
  r.tabViews.set(5, { view: fview(true) });
  assert.equal(kf(r), 'tab');
  r.tabViews.clear();
  r.sheet = fmgr(true);
  assert.equal(kf(r), 'sheet');
  r.sheet = fmgr(false);
  r.findOverlay = fmgr(true);
  assert.equal(kf(r), 'find');
  r.findOverlay = fmgr(false);
  r.savePrompt = fmgr(true);
  assert.equal(kf(r), 'save-prompt');
});

test('window-census: keyboardFocus precedence is chrome > tab > sheet > find > save-prompt', () => {
  const r = rec({ id: 1, sheet: fmgr(true), findOverlay: fmgr(true), savePrompt: fmgr(true) });
  r.tabViews.set(5, { view: fview(true) });
  r.chromeView = fview(true);
  assert.equal(kf(r), 'chrome');
  r.chromeView = fview(false);
  assert.equal(kf(r), 'tab');
  r.tabViews.clear();
  assert.equal(kf(r), 'sheet');
  r.sheet = fmgr(false);
  assert.equal(kf(r), 'find');
  r.findOverlay = fmgr(false);
  assert.equal(kf(r), 'save-prompt');
});

test('window-census: a focused guest that is NOT the active tab still reports tab', () => {
  const r = rec({ id: 1, activeTabWcId: 5 });
  r.tabViews.set(5, { view: fview(false) });
  r.tabViews.set(6, { view: fview(true) });
  assert.equal(kf(r), 'tab');
});

test('window-census: keyboardFocus skips missing / dead / throwing views and never throws', () => {
  const deadViews = [
    null,
    {},
    { webContents: null },
    fview(true, { isDestroyed: () => true }),
    fview(true, {
      isDestroyed: () => {
        throw new Error('x');
      }
    }),
    fview(true, { isFocused: undefined }),
    fview(true, {
      isFocused: () => {
        throw new Error('x');
      }
    })
  ];
  for (const v of deadViews) {
    const r = rec({ id: 1 });
    r.chromeView = v ?? { webContents: null };
    r.tabViews.set(1, { view: v });
    r.sheet = { getView: () => v };
    r.findOverlay = { getView: () => v };
    r.savePrompt = { getView: () => v };
    assert.equal(kf(r), null);
  }
  // a savePrompt whose getView throws (the census reads it through no other helper)
  const r = rec({
    id: 1,
    savePrompt: {
      getView: () => {
        throw new Error('x');
      }
    }
  });
  assert.equal(kf(r), null);
  r.sheet = null;
  r.findOverlay = undefined;
  r.savePrompt = {};
  r.tabViews = undefined;
  assert.equal(kf(r), null);
  r.tabViews = { values: () => [{ view: fview(true) }] }; // not a Map
  assert.equal(kf(r), null);
  r.chromeView = undefined;
  assert.equal(kf(r), null);
});

test('window-census: keyboardFocus is always present on window rows, absent on popup entries, adds no wcId', () => {
  const a = rec({ id: 1 });
  const rows = buildWindowCensus([a], a, [{ popupWcId: 7, openerWindowId: 1, url: 'u', title: 't' }]);
  assert.equal('keyboardFocus' in rows[0], true);
  assert.equal('keyboardFocus' in rows[1], false);
  assert.deepEqual(
    Object.keys(rows[0])
      .filter((k) => /wcid/i.test(k))
      .sort(),
    ['activeTabWcId', 'chromeWcId']
  );
});

test('window-census: keyboardFocus is read at call time (zero state)', () => {
  let on = false;
  const r = rec({ id: 1 });
  r.chromeView = { webContents: { id: 10, isFocused: () => on } };
  assert.equal(kf(r), null);
  on = true;
  assert.equal(kf(r), 'chrome');
});
