'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const nodeCrypto = require('node:crypto');
const { createLocalPdfStore, MAX_HANDLES_PER_WINDOW } = require('../../src/main/local-pdf-store');

const HEX48 = /^[0-9a-f]{48}$/;
const HEX32 = /^[0-9a-f]{32}$/;

test('addHandle: an opaque lowercase-hex handle; peek does not consume, take does', () => {
  const store = createLocalPdfStore();
  const h = store.addHandle(1, '/docs/a.pdf', '/docs/a.pdf', 'a.pdf');
  assert.match(h, HEX32);
  assert.equal(store.peekHandle(h, 1), true);
  assert.equal(store.peekHandle(h, 1), true, 'peek is non-consuming');
  assert.deepEqual(store.takeHandle(h, 1), { path: '/docs/a.pdf', displayPath: '/docs/a.pdf', fileName: 'a.pdf' });
  assert.equal(store.peekHandle(h, 1), false);
  assert.equal(store.takeHandle(h, 1), null, 'a handle is used once');
});

test("another window's handle is refused and left alone", () => {
  const store = createLocalPdfStore();
  const h = store.addHandle(1, '/docs/a.pdf', '/docs/a.pdf', 'a.pdf');
  assert.equal(store.peekHandle(h, 2), false);
  assert.equal(store.takeHandle(h, 2), null);
  assert.equal(store.peekHandle(h, 1), true, 'the owner still holds it');
});

test('a window holds at most 20 handles; the oldest is evicted; other windows are unaffected', () => {
  const store = createLocalPdfStore();
  assert.equal(MAX_HANDLES_PER_WINDOW, 20);
  const other = store.addHandle(2, '/x/o.pdf', '/x/o.pdf', 'o.pdf');
  const hs = [];
  for (let i = 0; i < 21; i++) hs.push(store.addHandle(1, `/d/${i}.pdf`, `/d/${i}.pdf`, `${i}.pdf`));
  assert.equal(store.peekHandle(hs[0], 1), false, 'the oldest is gone');
  for (const h of hs.slice(1)) assert.equal(store.peekHandle(h, 1), true);
  assert.equal(store.peekHandle(other, 2), true);
});

test('dropWindow drops every handle of that window only', () => {
  const store = createLocalPdfStore();
  const a = store.addHandle(1, '/a.pdf', '/a.pdf', 'a.pdf');
  const b = store.addHandle(2, '/b.pdf', '/b.pdf', 'b.pdf');
  store.dropWindow(1);
  assert.equal(store.peekHandle(a, 1), false);
  assert.equal(store.peekHandle(b, 2), true);
  store.dropWindow('1'); // a non-number is ignored, never throws
});

test('mintToken: 192 bits of lowercase hex (48 chars), unique; injected randomBytes is the only source', () => {
  const store = createLocalPdfStore();
  const t1 = store.mintToken('/a.pdf', 'a.pdf');
  const t2 = store.mintToken('/a.pdf', 'a.pdf');
  assert.match(t1, HEX48);
  assert.notEqual(t1, t2);
  const asked = [];
  const fixed = createLocalPdfStore({
    randomBytes: (n) => {
      asked.push(n);
      return Buffer.alloc(n, 0xab);
    }
  });
  assert.equal(fixed.mintToken('/a.pdf', 'a.pdf'), 'ab'.repeat(24));
  assert.deepEqual(asked, [24]);
  // real crypto is the default
  assert.equal(typeof nodeCrypto.randomBytes, 'function');
});

test('resolve answers only for the bound partition; unbound, unknown and revoked answer null', () => {
  const store = createLocalPdfStore();
  const t = store.mintToken('/a.pdf', 'a.pdf');
  assert.equal(store.resolve(t, 'burner:1'), null, 'minted but not bound');
  assert.equal(store.bind(t, 7, 'burner:1'), true);
  assert.deepEqual(store.resolve(t, 'burner:1'), { path: '/a.pdf', fileName: 'a.pdf' });
  assert.equal(store.resolve(t, 'burner:2'), null, "another partition's ask");
  assert.equal(store.resolve('0'.repeat(48), 'burner:1'), null, 'unknown');
  store.revoke(t);
  assert.equal(store.resolve(t, 'burner:1'), null, 'revoked');
});

test('forgetWc revokes every token bound to that webContents and no other', () => {
  const store = createLocalPdfStore();
  const a = store.mintToken('/a.pdf', 'a.pdf');
  const b = store.mintToken('/b.pdf', 'b.pdf');
  store.bind(a, 7, 'burner:1');
  store.bind(b, 8, 'burner:2');
  store.forgetWc(7);
  assert.equal(store.resolve(a, 'burner:1'), null);
  assert.notEqual(store.resolve(b, 'burner:2'), null);
});

test('every method rejects a non-string (array, object, number) BEFORE comparing and never throws', () => {
  const store = createLocalPdfStore();
  const h = store.addHandle(1, '/a.pdf', '/a.pdf', 'a.pdf');
  const t = store.mintToken('/a.pdf', 'a.pdf');
  store.bind(t, 7, 'burner:1');
  // Values whose String() coercion equals the real secret: an array [h] stringifies to h.
  const coerce = [[h], { toString: () => h }, 5, null, undefined, true];
  for (const bad of coerce) {
    assert.equal(store.peekHandle(bad, 1), false);
    assert.equal(store.takeHandle(bad, 1), null);
    assert.equal(store.resolve([t], 'burner:1'), null);
    assert.equal(store.resolve({ toString: () => t }, 'burner:1'), null);
    assert.equal(store.resolve(t, [bad]), null);
    assert.equal(store.mintToken(bad, 'a.pdf'), null);
    assert.equal(store.mintToken('/a.pdf', bad), null);
    assert.equal(store.addHandle(1, bad, 'x', 'a.pdf'), null);
    if (typeof bad !== 'number') assert.equal(store.addHandle(bad, '/a.pdf', 'x', 'a.pdf'), null);
    assert.equal(store.addHandle(1, '/a.pdf', bad, 'a.pdf'), null);
    assert.equal(store.addHandle(1, '/a.pdf', 'x', bad), null);
    assert.equal(store.bind(bad, 7, 'burner:1'), false);
    if (typeof bad !== 'number') assert.equal(store.bind(t, bad, 'burner:1'), false);
    assert.equal(store.bind(t, 7, bad), false);
    store.revoke(bad);
    store.forgetWc(bad);
    store.dropWindow(bad);
  }
  assert.equal(store.peekHandle(h, 1), true, 'the real handle survived every refused call');
  assert.notEqual(store.resolve(t, 'burner:1'), null, 'the real token survived every refused call');
  assert.equal(store.peekHandle(h, [1]), false);
  assert.equal(store.peekHandle(h, '1'), false);
});

test('suspend keeps the record but resolve answers null; rearm un-suspends only for the exact wcId; forgetWc deletes a suspended token', () => {
  const store = createLocalPdfStore();
  const t = store.mintToken('/a.pdf', 'a.pdf');
  const other = store.mintToken('/b.pdf', 'b.pdf');
  store.bind(t, 7, 'burner:1');
  store.bind(other, 8, 'burner:2');
  assert.equal(store.isLive(t, 7), true);
  store.suspend(t);
  assert.equal(store.resolve(t, 'burner:1'), null);
  assert.equal(store.stateOf(t), 'suspended');
  assert.equal(store.isLive(t, 7), false);
  assert.equal(store.rearm(t, 8), false, 'another contents cannot re-arm it');
  assert.equal(store.rearm('e'.repeat(48), 7), false, 'an unknown token');
  assert.equal(store.stateOf(t), 'suspended');
  assert.equal(store.rearm(t, 7), true);
  assert.deepEqual(store.resolve(t, 'burner:1'), { path: '/a.pdf', fileName: 'a.pdf' });
  assert.equal(store.isLive(t, 8), false, 'live only for the bound contents');
  // suspendAllForWc: this contents only, minus the named token
  const second = store.mintToken('/c.pdf', 'c.pdf');
  store.bind(second, 7, 'burner:1');
  store.suspendAllForWc(7, t);
  assert.equal(store.stateOf(t), 'live');
  assert.equal(store.stateOf(second), 'suspended');
  assert.equal(store.stateOf(other), 'live', 'another contents is untouched');
  store.suspendAllForWc(7);
  assert.equal(store.stateOf(t), 'suspended');
  store.forgetWc(7);
  assert.equal(store.stateOf(t), null);
  assert.equal(store.stateOf(second), null);
  assert.equal(store.stateOf(other), 'live');
});

test('suspend / rearm / isLive / suspendAllForWc / fileNameOf reject an array or object BEFORE comparing', () => {
  const store = createLocalPdfStore();
  const t = store.mintToken('/a.pdf', 'a.pdf');
  store.bind(t, 7, 'burner:1');
  store.suspend(t);
  for (const bad of [[t], { toString: () => t }, 5, null, undefined]) {
    store.suspend(bad);
    assert.equal(store.rearm(bad, 7), false);
    assert.equal(store.isLive(bad, 7), false);
    assert.equal(store.stateOf(bad), null);
    assert.equal(store.fileNameOf(bad, 7), null);
  }
  for (const bad of [[7], { valueOf: () => 7 }, '7', 7.5, null, undefined]) {
    assert.equal(store.rearm(t, bad), false);
    assert.equal(store.isLive(t, bad), false);
    assert.equal(store.fileNameOf(t, bad), null);
    store.suspendAllForWc(bad);
  }
  store.rearm(t, 7);
  store.suspendAllForWc([7]);
  store.suspendAllForWc({ valueOf: () => 7 });
  assert.equal(store.stateOf(t), 'live', 'no refused call changed anything');
  assert.equal(store.fileNameOf(t, 7), 'a.pdf');
});
