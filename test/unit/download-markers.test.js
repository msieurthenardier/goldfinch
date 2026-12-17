'use strict';

// Mission 26 Flight 1 (leg `pdf-links-open`): the download policy's one in-memory store (flight DD7a, DD7b, DD14,
// DD16). Each kind: written, read, consumed where single-use, refused after its TTL AT READ (not only pruned on add),
// pruned on add; keys never collide across kinds; non-string / empty / unparseable inputs refused BEFORE comparing.

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createDownloadMarkers,
  MARKER_TTL_MS,
  LOOP_GUARD_TTL_MS,
  PAGE_OPEN_TTL_MS,
  OPERATOR_NAV_TTL_MS
} = require('../../src/main/download-markers');

const URL_A = 'http://127.0.0.1:48311/doc-post.pdf';
const make = () => {
  const clock = { t: 1_000_000 };
  return { clock, m: createDownloadMarkers({ now: () => clock.t }) };
};

test('TTLs are 30 s each', () => {
  assert.deepEqual(
    [MARKER_TTL_MS, LOOP_GUARD_TTL_MS, PAGE_OPEN_TTL_MS, OPERATOR_NAV_TTL_MS],
    [30000, 30000, 30000, 30000]
  );
});

test('left-as-download: write, read, consume once, keyed on (wcId, final URL)', () => {
  const { m } = make();
  assert.equal(m.markLeftAsDownload(3, URL_A), true);
  assert.equal(m.hasLeftAsDownload(3, URL_A), true);
  assert.equal(m.hasLeftAsDownload(4, URL_A), false, 'another contents');
  assert.equal(m.hasLeftAsDownload(3, URL_A + '?x'), false, 'another address');
  assert.equal(m.consumeLeftAsDownload(3, URL_A), true);
  assert.equal(m.hasLeftAsDownload(3, URL_A), false, 'consumed');
  assert.equal(m.consumeLeftAsDownload(3, URL_A), false);
});

test('left-as-download: refused after its TTL at READ time, even with no add since', () => {
  const { m, clock } = make();
  m.markLeftAsDownload(3, URL_A);
  clock.t += MARKER_TTL_MS;
  assert.equal(m.hasLeftAsDownload(3, URL_A), true, 'exactly at the limit');
  clock.t += 1;
  assert.equal(m.hasLeftAsDownload(3, URL_A), false);
  assert.equal(m.consumeLeftAsDownload(3, URL_A), false);
});

test('left-as-download: spelling-insensitive on the address (default port, trailing path)', () => {
  const { m } = make();
  m.markLeftAsDownload(3, 'http://example.com:80/a.pdf');
  assert.equal(m.hasLeftAsDownload(3, 'http://example.com/a.pdf'), true);
});

test('loop guard: age-checked, NOT consumed, expires', () => {
  const { m, clock } = make();
  assert.equal(m.wasDiverted(3, URL_A), false);
  m.noteDiverted(3, URL_A);
  assert.equal(m.wasDiverted(3, URL_A), true);
  assert.equal(m.wasDiverted(3, URL_A), true, 'a read does not consume it');
  assert.equal(m.wasDiverted(4, URL_A), false);
  clock.t += LOOP_GUARD_TTL_MS + 1;
  assert.equal(m.wasDiverted(3, URL_A), false);
});

test('keys do not collide across kinds', () => {
  const { m } = make();
  m.noteDiverted(3, URL_A);
  assert.equal(m.hasLeftAsDownload(3, URL_A), false);
  m.markLeftAsDownload(5, URL_A);
  assert.equal(m.wasDiverted(5, URL_A), false);
  m.markOperatorNavigation(3);
  assert.equal(m.hasOperatorNavigation(5), false);
  m.noteActivation(9);
  assert.equal(m.hasOperatorNavigation(9), false);
  assert.deepEqual(m.shiftPageOpen(URL_A), { clicked: false }, 'no page-open entry was ever pushed');
});

test('page-open FIFO: two pushes for one URL shift in order, a third shift is empty (unclicked)', () => {
  const { m } = make();
  m.pushPageOpen(URL_A, true);
  m.pushPageOpen(URL_A, false);
  assert.deepEqual(m.shiftPageOpen(URL_A), { clicked: true });
  assert.deepEqual(m.shiftPageOpen(URL_A), { clicked: false });
  assert.deepEqual(m.shiftPageOpen(URL_A), { clicked: false }, 'empty queue reads UNCLICKED');
  assert.deepEqual(m.shiftPageOpen('http://other.example/x'), { clicked: false });
});

test('page-open FIFO: an entry past 30 s is skipped at shift', () => {
  const { m, clock } = make();
  m.pushPageOpen(URL_A, true);
  clock.t += PAGE_OPEN_TTL_MS + 1;
  m.pushPageOpen(URL_A, false);
  assert.deepEqual(m.shiftPageOpen(URL_A), { clicked: false }, 'the stale clicked entry is skipped');
  assert.deepEqual(m.shiftPageOpen(URL_A), { clicked: false });
  // only stale entries: empty -> unclicked
  m.pushPageOpen(URL_A, true);
  clock.t += PAGE_OPEN_TTL_MS + 1;
  assert.deepEqual(m.shiftPageOpen(URL_A), { clicked: false });
});

test('page-open FIFO: spelling-insensitive; keyed per URL', () => {
  const { m } = make();
  m.pushPageOpen('http://example.com:80/a', true);
  assert.deepEqual(m.shiftPageOpen('http://example.com/a'), { clicked: true });
  m.pushPageOpen('http://example.com/a', true);
  assert.deepEqual(m.shiftPageOpen('http://example.com/b'), { clicked: false });
});

test('pruned on add: stale entries of every URL-keyed kind are dropped when something is added', () => {
  const { m, clock } = make();
  m.markLeftAsDownload(1, URL_A);
  m.noteDiverted(1, URL_A);
  m.pushPageOpen(URL_A, true);
  m.markOperatorNavigation(1);
  clock.t += 40_000;
  m.markLeftAsDownload(2, URL_A);
  m.noteDiverted(2, URL_A);
  m.pushPageOpen('http://x.example/', true);
  m.markOperatorNavigation(2);
  assert.equal(m.hasLeftAsDownload(1, URL_A), false);
  assert.equal(m.wasDiverted(1, URL_A), false);
  assert.deepEqual(m.shiftPageOpen(URL_A), { clicked: false });
  assert.equal(m.hasOperatorNavigation(1), false);
  assert.equal(m.hasLeftAsDownload(2, URL_A), true);
});

test('activation: a timestamp compared to the window at read; forgotten on destroy', () => {
  const { m, clock } = make();
  assert.equal(m.wasActivatedWithin(7, 5000), false);
  m.noteActivation(7);
  clock.t += 5000;
  assert.equal(m.wasActivatedWithin(7, 5000), true);
  clock.t += 1;
  assert.equal(m.wasActivatedWithin(7, 5000), false);
  m.noteActivation(7);
  assert.equal(m.wasActivatedWithin(7, 5000), true);
  m.forgetActivation(7);
  assert.equal(m.wasActivatedWithin(7, 5000), false);
  assert.equal(m.wasActivatedWithin(7, -1), false);
  assert.equal(m.wasActivatedWithin(7, '5000'), false);
});

test('operator navigation: per-wcId, consumed once, refused after 30 s at read, cleared on commit', () => {
  const { m, clock } = make();
  assert.equal(m.hasOperatorNavigation(3), false);
  m.markOperatorNavigation(3);
  assert.equal(m.hasOperatorNavigation(3), true);
  assert.equal(m.hasOperatorNavigation(4), false);
  assert.equal(m.consumeOperatorNavigation(3), true);
  assert.equal(m.hasOperatorNavigation(3), false);
  assert.equal(m.consumeOperatorNavigation(3), false);
  m.markOperatorNavigation(3);
  m.clearOperatorNavigation(3);
  assert.equal(m.hasOperatorNavigation(3), false);
  m.markOperatorNavigation(3);
  clock.t += OPERATOR_NAV_TTL_MS + 1;
  assert.equal(m.hasOperatorNavigation(3), false);
  assert.equal(m.consumeOperatorNavigation(3), false);
});

test('non-string / empty / unparseable URLs and non-integer ids are refused before comparing (array and object too)', () => {
  const { m } = make();
  const badUrls = [
    '',
    'not a url',
    [URL_A],
    { toString: () => URL_A },
    null,
    undefined,
    42,
    ['http://x/'],
    { href: URL_A }
  ];
  for (const bad of badUrls) {
    assert.equal(m.markLeftAsDownload(1, bad), false, String(bad));
    assert.equal(m.noteDiverted(1, bad), false);
    assert.equal(m.pushPageOpen(bad, true), false);
    assert.equal(m.hasLeftAsDownload(1, bad), false);
    assert.equal(m.wasDiverted(1, bad), false);
    assert.deepEqual(m.shiftPageOpen(bad), { clicked: false });
  }
  // a stored real entry is never matched by a coercible look-alike
  m.markLeftAsDownload(1, URL_A);
  m.pushPageOpen(URL_A, true);
  assert.equal(m.hasLeftAsDownload(1, [URL_A]), false);
  assert.equal(m.hasLeftAsDownload(1, { toString: () => URL_A }), false);
  assert.deepEqual(m.shiftPageOpen([URL_A]), { clicked: false });
  assert.deepEqual(m.shiftPageOpen({ toString: () => URL_A }), { clicked: false });
  assert.equal(m.hasLeftAsDownload([1], URL_A), false);
  assert.equal(m.hasLeftAsDownload('1', URL_A), false);
  assert.equal(m.hasLeftAsDownload({}, URL_A), false);
  for (const badId of ['3', [3], { id: 3 }, null, undefined, 1.5, NaN]) {
    assert.equal(m.markOperatorNavigation(badId), false);
    assert.equal(m.noteActivation(badId), false);
    assert.equal(m.hasOperatorNavigation(badId), false);
    assert.equal(m.consumeOperatorNavigation(badId), false);
    assert.equal(m.markLeftAsDownload(badId, URL_A), false);
    assert.equal(m.noteDiverted(badId, URL_A), false);
  }
  assert.equal(m.pushPageOpen(URL_A, 'true'), false, 'clicked must be a boolean');
  assert.equal(m.pushPageOpen(URL_A, [true]), false);
  // the entry that was really pushed is still there
  assert.deepEqual(m.shiftPageOpen(URL_A), { clicked: true });
});
