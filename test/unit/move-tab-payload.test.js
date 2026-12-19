'use strict';

// Unit tests for src/main/move-tab-payload.js (M09 F6 Leg 4 — DD5 / review H2).
//
// The rules pinned: the tab-move-to-new-window invoke carries the SOURCE
// renderer's strip snapshot (favicon + container exist only renderer-side);
// main shape-validates it fail-closed (null, never throw) and builds the
// adopt-tab payload with MAIN-AUTHORITATIVE url/title read off the live
// webContents at send time, falling back to the snapshot for a dead wc.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { validateMoveTabPayload, buildAdoptPayload } = require('../../src/main/move-tab-payload');

const CONTAINER = { id: 'work', name: 'Work', color: '#f00', partition: 'persist:work' };
const GOOD = {
  wcId: 7,
  url: 'https://a.example/',
  title: 'A',
  favicon: 'https://a.example/f.ico',
  container: CONTAINER
};

// --- validateMoveTabPayload ---------------------------------------------------

test('a well-formed payload validates and normalizes to only the known fields', () => {
  const p = validateMoveTabPayload({ ...GOOD, extra: 'dropped' });
  assert.deepEqual(p, {
    wcId: 7,
    url: 'https://a.example/',
    title: 'A',
    favicon: 'https://a.example/f.ico',
    container: { id: 'work', name: 'Work', color: '#f00', partition: 'persist:work' }
  });
  assert.equal('extra' in p, false);
});

test('a burner container snapshot rides through with burner:true (H2 — burners ARE movable)', () => {
  const burner = { id: 'burner-42', name: 'Burner', color: '#999', partition: 'burner:42', burner: true };
  const p = validateMoveTabPayload({ ...GOOD, container: burner });
  assert.deepEqual(p.container, burner);
});

test('non-true burner values are dropped, not coerced (shape discipline)', () => {
  const p = validateMoveTabPayload({ ...GOOD, container: { ...CONTAINER, burner: 'yes' } });
  assert.equal('burner' in p.container, false);
});

test('container is reduced to its five known keys (no renderer-shaped extras relayed to the target chrome)', () => {
  const p = validateMoveTabPayload({ ...GOOD, container: { ...CONTAINER, evil: '<x>' } });
  assert.equal('evil' in p.container, false);
});

test('null favicon is preserved as null; omitted favicon normalizes to null', () => {
  assert.equal(validateMoveTabPayload({ ...GOOD, favicon: null }).favicon, null);
  const noFavicon = { ...GOOD };
  delete noFavicon.favicon;
  assert.equal(validateMoveTabPayload(noFavicon).favicon, null);
});

// --- favicon length cap (Mission 13 Flight 1 / Leg 1 — DD1 data:-URL favicons) --

const FAVICON_MAX_BYTES = 512 * 1024;

test('a favicon exactly at the 512 KB cap rides through unchanged', () => {
  const favicon = 'data:image/png;base64,' + 'A'.repeat(FAVICON_MAX_BYTES - 'data:image/png;base64,'.length);
  assert.equal(favicon.length, FAVICON_MAX_BYTES);
  const p = validateMoveTabPayload({ ...GOOD, favicon });
  assert.equal(p.favicon, favicon);
});

test('a favicon over the 512 KB cap is normalized to null, not refused as an invalid payload', () => {
  const favicon = 'data:image/png;base64,' + 'A'.repeat(FAVICON_MAX_BYTES);
  const p = validateMoveTabPayload({ ...GOOD, favicon });
  assert.notEqual(p, null, 'the rest of the payload stays valid');
  assert.equal(p.favicon, null);
  assert.equal(p.url, GOOD.url);
  assert.equal(p.title, GOOD.title);
});

test('malformed payloads are refused with null, never a throw', () => {
  const bad = [
    null,
    undefined,
    42,
    'x',
    {},
    { ...GOOD, wcId: '7' },
    { ...GOOD, wcId: 7.5 },
    { ...GOOD, url: 42 },
    { ...GOOD, title: null },
    { ...GOOD, favicon: 42 },
    { ...GOOD, container: null },
    { ...GOOD, container: 'work' },
    { ...GOOD, container: { ...CONTAINER, partition: 42 } },
    { ...GOOD, container: { id: 'work' } }
  ];
  for (const payload of bad) {
    assert.doesNotThrow(() => {
      assert.equal(validateMoveTabPayload(payload), null, `must refuse ${JSON.stringify(payload)}`);
    });
  }
});

test('an unsafe container color is refused (squawk 0020 — color rides into a chrome innerHTML style sink)', () => {
  const unsafe = ['"><script>alert(1)</script>', 'red;background:url(javascript:alert(1))', 'javascript:alert(1)', ''];
  for (const color of unsafe) {
    assert.equal(
      validateMoveTabPayload({ ...GOOD, container: { ...CONTAINER, color } }),
      null,
      `must refuse color ${JSON.stringify(color)}`
    );
  }
});

// --- buildAdoptPayload ----------------------------------------------------------

const liveWc = (url, title) => ({ isDestroyed: () => false, getURL: () => url, getTitle: () => title });

test('adopt payload takes MAIN-AUTHORITATIVE url/title from the live wc at send time (H2)', () => {
  const p = validateMoveTabPayload(GOOD);
  const adopt = buildAdoptPayload(p, liveWc('https://a.example/deep', 'Deep A'));
  assert.deepEqual(adopt, {
    wcId: 7,
    url: 'https://a.example/deep',
    title: 'Deep A',
    favicon: 'https://a.example/f.ico',
    container: p.container,
    trusted: false
  });
});

test('a destroyed/absent wc falls back to the renderer snapshot url/title', () => {
  const p = validateMoveTabPayload(GOOD);
  const dead = { isDestroyed: () => true, getURL: () => 'x', getTitle: () => 'x' };
  assert.deepEqual(buildAdoptPayload(p, dead), { ...p, trusted: false });
  assert.deepEqual(buildAdoptPayload(p, null), { ...p, trusted: false });
});

// --- trusted (Mission 20 Flight 3 Leg 3, leg-3 design review Decision) --------

test('a move-path adopt NEVER carries trusted: true — validateMoveTabPayload has no trusted field to smuggle', () => {
  const p = validateMoveTabPayload(GOOD);
  assert.equal('trusted' in p, false);
  const adopt = buildAdoptPayload(p, liveWc('https://a.example/', 'A'));
  assert.equal(adopt.trusted, false);
});

test('buildAdoptPayload reads trusted from its `p` argument, not from the move payload shape', () => {
  const p = validateMoveTabPayload(GOOD);
  const adopt = buildAdoptPayload({ ...p, trusted: true }, liveWc('https://a.example/', 'A'));
  assert.equal(adopt.trusted, true);
});

test('empty live url/title fall back per-field to the snapshot (a mid-boot wc must not blank the strip)', () => {
  const p = validateMoveTabPayload(GOOD);
  const adopt = buildAdoptPayload(p, liveWc('', ''));
  assert.equal(adopt.url, 'https://a.example/');
  assert.equal(adopt.title, 'A');
});

test('favicon and container ride the snapshot verbatim — renderer-only facts main cannot rebuild', () => {
  const burner = { id: 'burner-9', name: 'Burner', color: '#999', partition: 'burner:9', burner: true };
  const p = validateMoveTabPayload({ ...GOOD, container: burner, favicon: null });
  const adopt = buildAdoptPayload(p, liveWc('https://b.example/', 'B'));
  assert.equal(adopt.favicon, null);
  assert.deepEqual(adopt.container, burner);
});

test('C4: the adopt payload shows no credentials, from the live wc and from the snapshot fallback', () => {
  const p = validateMoveTabPayload({ ...GOOD, url: 'https://u:p@a.example/snap' });
  assert.equal(buildAdoptPayload(p, liveWc('https://u:p@a.example/deep', 'T')).url, 'https://a.example/deep');
  assert.equal(buildAdoptPayload(p, null).url, 'https://a.example/snap');
  // the validated snapshot itself is untouched (main keeps the real address)
  assert.equal(p.url, 'https://u:p@a.example/snap');
});

// Mission 26 Flight 2 (leg `local-pdf-open`, AC 7): the entry-aware address and the `localPdf` flag.
test('buildAdoptPayload with a local-PDF entry: url is the display path, localPdf rides, the token address never does', () => {
  const p = validateMoveTabPayload(GOOD);
  const address = `goldfinch-file://${'d'.repeat(48)}/a.pdf`;
  const entry = { localPdf: { displayPath: '/docs/a.pdf', token: 'd'.repeat(48), address } };
  const adopt = buildAdoptPayload(p, liveWc(address, 'a.pdf'), entry);
  assert.equal(adopt.url, '/docs/a.pdf');
  assert.deepEqual(adopt.localPdf, { displayPath: '/docs/a.pdf' });
  assert.equal(JSON.stringify(adopt).includes('d'.repeat(48)), false);
  // the renderer's snapshot url is also replaced when the wc is gone
  assert.equal(buildAdoptPayload({ ...p, url: address }, null, entry).url, '/docs/a.pdf');
  // a display path with control characters is cleaned
  const nasty = { localPdf: { displayPath: '/docs/a\u202eb.pdf' } };
  assert.equal(buildAdoptPayload(p, liveWc(address, 't'), nasty).url, '/docs/ab.pdf');
});

test('buildAdoptPayload without an entry, or with a plain entry, is today’s payload (no localPdf key)', () => {
  const p = validateMoveTabPayload(GOOD);
  for (const entry of [undefined, null, {}, { localPdf: null }]) {
    const adopt = buildAdoptPayload(p, liveWc('https://a.example/deep', 'Deep A'), entry);
    assert.equal('localPdf' in adopt, false);
    assert.equal(adopt.url, 'https://a.example/deep');
  }
});
