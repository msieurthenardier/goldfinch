'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPartitionInUse } = require('../../src/main/partition-in-use');

function rig({ tabs = [], popups = [] } = {}) {
  // tabs: [{ record: n, wcId, partition }]; popups: [{ record: n, popupWcId, partition }]
  const records = new Map();
  const rec = (n) => {
    if (!records.has(n)) records.set(n, { n, tabViews: new Map() });
    return records.get(n);
  };
  for (const t of tabs) rec(t.record).tabViews.set(t.wcId, { partition: t.partition });
  for (const p of popups) rec(p.record);
  const popupRegistry = {
    listForRecord: (r) =>
      popups.filter((p) => p.record === r.n).map((p) => ({ popupWcId: p.popupWcId, partition: p.partition }))
  };
  const registry = { records: () => [...records.values()] };
  return { fn: createPartitionInUse({ registry, popupRegistry }), registry, popupRegistry };
}

test('tab match, popup match, no match, across windows', () => {
  const { fn } = rig({
    tabs: [
      { record: 1, wcId: 10, partition: 'burner:1' },
      { record: 2, wcId: 20, partition: 'persist:a' }
    ],
    popups: [{ record: 2, popupWcId: 30, partition: 'burner:9' }]
  });
  assert.equal(fn('burner:1'), true);
  assert.equal(fn('persist:a'), true, 'second window');
  assert.equal(fn('burner:9'), true, 'popup');
  assert.equal(fn('burner:2'), false);
});

test('exceptWcId skips that tab or that popup only', () => {
  const { fn } = rig({
    tabs: [
      { record: 1, wcId: 10, partition: 'burner:1' },
      { record: 1, wcId: 11, partition: 'burner:2' }
    ],
    popups: [
      { record: 1, popupWcId: 30, partition: 'burner:3' },
      { record: 1, popupWcId: 31, partition: 'burner:1' }
    ]
  });
  assert.equal(fn('burner:2', { exceptWcId: 11 }), false, 'skipped tab');
  assert.equal(fn('burner:3', { exceptWcId: 30 }), false, 'skipped popup');
  assert.equal(fn('burner:1', { exceptWcId: 10 }), true, 'a popup still shares it');
  assert.equal(fn('burner:2', { exceptWcId: 10 }), true, 'a different entry is not skipped');
});

test('non-string or empty partition is false; non-integer exceptWcId is ignored', () => {
  const { fn } = rig({ tabs: [{ record: 1, wcId: 10, partition: 'burner:1' }] });
  for (const p of [undefined, null, '', 5, ['burner:1'], { a: 1 }]) assert.equal(fn(p), false);
  for (const e of [[10], { x: 10 }, '10', 10.5, null, undefined, NaN]) {
    assert.equal(fn('burner:1', { exceptWcId: e }), true, `exceptWcId ${JSON.stringify(e)} ignored`);
  }
  assert.equal(fn('burner:1', null), true);
});

test('a throwing registry or popup read answers true', () => {
  const t = createPartitionInUse({
    registry: {
      records: () => {
        throw new Error('x');
      }
    }
  });
  assert.equal(t('burner:1'), true);
  const p = createPartitionInUse({
    registry: { records: () => [{ tabViews: new Map() }] },
    popupRegistry: {
      listForRecord: () => {
        throw new Error('x');
      }
    }
  });
  assert.equal(p('burner:1'), true);
  assert.equal(p(''), false, 'validation precedes the scan');
});

test('popup case through the REAL popup registry (squawk 0276)', () => {
  const { createPopupRegistry } = require('../../src/main/popup-registry');
  const record = { tabViews: new Map() };
  const popupRegistry = createPopupRegistry({ logger: { error() {}, warn() {} } });
  popupRegistry.register(77, { openerWcId: 5, openerRecord: record, partition: 'burner:7', win: {} });
  // Same wiring shape as main.js: the registry is reached through a listForRecord closure.
  const fn = createPartitionInUse({
    registry: { records: () => [record] },
    popupRegistry: { listForRecord: (r) => popupRegistry.listForRecord(r) }
  });
  assert.equal(fn('burner:7'), true, 'popup partition in use');
  assert.equal(fn('burner:8'), false);
  assert.equal(fn('burner:7', { exceptWcId: 77 }), false, 'the popup itself is skipped');
});
