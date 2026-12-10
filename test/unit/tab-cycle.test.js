'use strict';

// Sortie 11 Leg 2 (DD3): the pure Tab-cycle planner against a fake document that implements
// compareDocumentPosition / contains (the tab-boundary.test.js pattern).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planTab, boundaryTarget } = require('../../src/shared/tab-cycle.js');

// Document order: pre (t1 active tab, nt non-roving tab, b1 back, addr, bm bookmark) | webviews (in1, in2) | post (p1, p2)
const els = {};
for (const [i, [id, zone]] of [
  ['t1', 'tabs'],
  ['b1', 'pre'],
  ['addr', 'pre'],
  ['bm', 'pre'],
  ['in1', 'in'],
  ['in2', 'in'],
  ['p1', 'post'],
  ['p2', 'post']
].entries()) {
  els[id] = { id, pos: i, zone };
}
els.nt = { id: 'nt', pos: 0.5, zone: 'tabs' }; // a non-roving tab: in #tabs, absent from the sequence
const WV_POS = 3.5;
const webviews = {
  contains: (el) => el.zone === 'in',
  compareDocumentPosition: (el) => (el.pos < WV_POS ? 2 : 4)
};
const tabs = { contains: (el) => el.zone === 'tabs' };

const FULL = [els.t1, els.b1, els.addr, els.bm, els.in1, els.in2, els.p1, els.p2];
const NO_POST = FULL.filter((e) => e.zone !== 'post');
const NO_IN = FULL.filter((e) => e.zone !== 'in');
const PRE_ONLY = FULL.filter((e) => e.zone === 'pre' || e.zone === 'tabs');

function plan(seq, active, { backward = false, pageSlot = true } = {}) {
  return planTab({ seq, webviews, tabs, address: els.addr, active, backward, pageSlot });
}

test('page slot: forward from the last of pre enters the page, fallback is the first of inside', () => {
  assert.deepEqual(
    plan(
      FULL.filter((e) => e.zone !== 'in'),
      els.bm
    ),
    { page: 'first', fallback: els.p1 }
  );
});

test('page slot, no inside, no post: forward fallback is #address', () => {
  assert.deepEqual(plan(PRE_ONLY, els.bm), { page: 'first', fallback: els.addr });
});

test('no page slot: forward from the last of pre is left to Chromium (inside follows)', () => {
  assert.equal(plan(FULL, els.bm, { pageSlot: false }), null);
});

test('forward from the last of post wraps to #address', () => {
  assert.deepEqual(plan(NO_IN, els.p2), { focus: els.addr });
});

test('no page slot: forward from the last of the whole cycle wraps to #address', () => {
  assert.deepEqual(plan(FULL, els.p2, { pageSlot: false }), { focus: els.addr });
  assert.deepEqual(plan(NO_POST, els.in2, { pageSlot: false }), { focus: els.addr });
});

test('forward from an element mid-cycle is left to Chromium', () => {
  assert.equal(plan(FULL, els.b1), null);
  assert.equal(plan(NO_IN, els.p1), null);
});

test('backward from the first stop with post goes to the last of post', () => {
  assert.deepEqual(plan(NO_IN, els.t1, { backward: true }), { focus: els.p2 });
});

test('backward from the first stop with a page slot and no post enters the page last; fallback is the no-page cycle end', () => {
  assert.deepEqual(plan(NO_POST, els.t1, { backward: true }), { page: 'last', fallback: els.in2 });
  assert.deepEqual(plan(PRE_ONLY, els.t1, { backward: true }), { page: 'last', fallback: els.bm });
});

test('backward from the first of post with a page slot enters the page last; fallback is the last of pre', () => {
  assert.deepEqual(plan(NO_IN, els.p1, { backward: true }), { page: 'last', fallback: els.bm });
});

test('no page slot: backward from the first stop goes to the cycle end', () => {
  assert.deepEqual(plan(FULL, els.t1, { backward: true, pageSlot: false }), { focus: els.p2 });
});

test('backward from a mid-cycle element is left to Chromium', () => {
  assert.equal(plan(FULL, els.addr, { backward: true }), null);
});

test('a non-roving tab counts as the first stop (backward) and is not an edge forward', () => {
  assert.deepEqual(plan(NO_IN, els.nt, { backward: true }), { focus: els.p2 });
  assert.equal(plan(NO_IN, els.nt), null);
});

test('an active element outside the sequence, an empty sequence and a missing webviews are null, never a throw', () => {
  assert.equal(plan(FULL, { id: 'x', pos: 1, zone: 'pre' }), null);
  assert.equal(plan([], els.t1), null);
  assert.equal(
    planTab({ seq: FULL, webviews: null, tabs, address: els.addr, active: els.bm, backward: false, pageSlot: true }),
    null
  );
});

test('boundary target forward: first of post, else #address', () => {
  assert.equal(boundaryTarget({ seq: FULL, webviews, address: els.addr, backward: false }), els.p1);
  assert.equal(boundaryTarget({ seq: NO_POST, webviews, address: els.addr, backward: false }), els.addr);
});

test('boundary target backward: last of pre (inside and post excluded)', () => {
  assert.equal(boundaryTarget({ seq: FULL, webviews, address: els.addr, backward: true }), els.bm);
  assert.equal(boundaryTarget({ seq: NO_IN, webviews, address: els.addr, backward: true }), els.bm);
});
