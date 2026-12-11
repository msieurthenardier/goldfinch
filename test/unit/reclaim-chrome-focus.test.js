'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { reclaimChromeFocus } = require('../../src/main/reclaim-chrome-focus');

const wc = (focused) => ({ isDestroyed: () => false, isFocused: () => focused });
const overlay = (focused, open = true) => ({
  getView: () => ({ webContents: wc(focused) }),
  isMenuOpen: () => open,
  isVisible: () => open
});

function owner(over = {}) {
  const calls = [];
  const rec = {
    activeTabWcId: 5,
    tabViews: new Map([[5, { loadFailure: { code: -105 }, view: { webContents: wc(false) } }]]),
    chromeView: { webContents: { ...wc(false), focus: () => calls.push('focus') } },
    win: { isDestroyed: () => false, isFocused: () => true },
    sheet: overlay(false, false),
    findOverlay: overlay(false, false),
    savePrompt: overlay(false, false),
    ...over
  };
  return { rec, calls };
}

test('reclaims for a load failure or crash when no view holds the keyboard, or only the hidden guest does', () => {
  const a = owner();
  assert.equal(reclaimChromeFocus(a.rec, 5, 't'), true);
  assert.deepEqual(a.calls, ['focus']);
  const b = owner({ tabViews: new Map([[5, { crash: { reason: 'crashed' }, view: { webContents: wc(true) } }]]) });
  assert.equal(reclaimChromeFocus(b.rec, 5), true);
});

test('an OPEN but unfocused sheet (suggestions are noFocus), find overlay or save prompt does not block', () => {
  const a = owner({ sheet: overlay(false, true), findOverlay: overlay(false, true), savePrompt: overlay(false, true) });
  assert.equal(reclaimChromeFocus(a.rec, 5), true);
});

test('refuses for a background tab, a tab not taken over, and a chrome that already has focus', () => {
  const bg = owner({ activeTabWcId: 9 });
  assert.equal(reclaimChromeFocus(bg.rec, 5), false);
  const ok = owner({ tabViews: new Map([[5, { view: { webContents: wc(false) } }]]) });
  assert.equal(reclaimChromeFocus(ok.rec, 5), false);
  const has = owner();
  has.rec.chromeView.webContents.isFocused = () => true;
  assert.equal(reclaimChromeFocus(has.rec, 5), false);
  for (const x of [bg, ok, has]) assert.deepEqual(x.calls, []);
});

test('never steals from a sheet, find overlay or save prompt that holds the keyboard, an unfocused window or a dead chrome', () => {
  const cases = [
    { sheet: overlay(true) },
    { findOverlay: overlay(true) },
    { savePrompt: overlay(true) },
    { win: { isDestroyed: () => false, isFocused: () => false } },
    { chromeView: { webContents: { isDestroyed: () => true } } },
    { win: undefined }
  ];
  for (const over of cases) {
    const a = owner(over);
    assert.equal(reclaimChromeFocus(a.rec, 5), false, JSON.stringify(Object.keys(over)));
    assert.deepEqual(a.calls, []);
  }
  assert.equal(reclaimChromeFocus(null, 5), false);
});

test('GOLDFINCH_FOCUS_TRACE=1 prints trigger, decision and reason, and nothing else; off by default', () => {
  const lines = [];
  const orig = process.stderr.write;
  process.stderr.write = (s) => (lines.push(String(s)), true);
  try {
    reclaimChromeFocus(owner().rec, 5, 'a');
    assert.deepEqual(lines, []);
    process.env.GOLDFINCH_FOCUS_TRACE = '1';
    reclaimChromeFocus(owner().rec, 5, 'did-fail-load');
    reclaimChromeFocus(owner({ sheet: overlay(true) }).rec, 5, 'sheet-hidden');
    reclaimChromeFocus(owner({ activeTabWcId: 9 }).rec, 5, 'guest-focus');
  } finally {
    delete process.env.GOLDFINCH_FOCUS_TRACE;
    process.stderr.write = orig;
  }
  assert.deepEqual(lines, [
    '[focus-reclaim] trigger=did-fail-load decision=reclaimed reason=was-nobody\n',
    '[focus-reclaim] trigger=sheet-hidden decision=refused reason=held-by-sheet\n'
  ]);
});
