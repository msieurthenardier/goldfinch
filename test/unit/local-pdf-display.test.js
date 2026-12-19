'use strict';

// Mission 26 Flight 2 (leg `local-pdf-open`, AC 7): the one entry-aware display helper.

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  chromeAddressFor,
  failureForEntry,
  crashForEntry,
  titleForEntry,
  isSameLocalPdfAddress,
  ownLocalPdfTokenFor,
  ownLocalPdfDocumentFor
} = require('../../src/main/tab-entry-url');
const {
  addressForChrome,
  failureForChrome,
  crashForChrome,
  ADDRESS_DISPLAY_MAX_CHARS
} = require('../../src/shared/display-url');

const token = '1'.repeat(48);
const address = `goldfinch-file://${token}/a.pdf`;
const local = (displayPath) => ({ localPdf: { displayPath, fileName: 'a.pdf', token, address } });

test('a local-PDF entry shows its path, never the address', () => {
  assert.equal(chromeAddressFor(local('/docs/a.pdf'), address), '/docs/a.pdf');
  assert.equal(chromeAddressFor(local('/docs/a.pdf'), 'anything else'), '/docs/a.pdf');
});

test('the path is cleaned of control and format characters and capped like an address', () => {
  assert.equal(chromeAddressFor(local('/d/a\u202eb\u200bc\u0007.pdf'), address), '/d/abc.pdf');
  const long = chromeAddressFor(local('/d/' + 'x'.repeat(20000)), address);
  assert.equal(long.length, ADDRESS_DISPLAY_MAX_CHARS);
  assert.ok(long.endsWith('\u2026'));
});

test('every other entry gets addressForChrome byte for byte (credentials stripped, cut)', () => {
  const urls = ['https://u:p@e.test/x', 'http://e.test/' + 'a'.repeat(9000), 'about:blank'];
  for (const entry of [undefined, null, {}, { localPdf: null }, { trusted: false }]) {
    for (const u of urls) assert.equal(chromeAddressFor(entry, u), addressForChrome(u));
  }
});

test('failure and crash records: path for a local entry, today’s functions otherwise', () => {
  const f = { code: -2, name: 'ERR_FAILED', url: address };
  assert.deepEqual(failureForEntry(local('/docs/a.pdf'), f), { code: -2, name: 'ERR_FAILED', url: '/docs/a.pdf' });
  assert.equal(f.url, address, 'the stored record is untouched');
  const c = { reason: 'crashed', exitCode: 1, url: address };
  assert.equal(crashForEntry(local('/docs/a.pdf'), c).url, '/docs/a.pdf');
  const plainF = { code: -1, name: 'X', url: 'http://u:p@e.test/' };
  assert.deepEqual(failureForEntry({}, plainF), failureForChrome(plainF));
  assert.deepEqual(crashForEntry(null, { url: 'http://u:p@e.test/' }), crashForChrome({ url: 'http://u:p@e.test/' }));
  assert.equal(failureForEntry(local('/x'), null), null);
  assert.equal(crashForEntry(local('/x'), undefined), undefined);
});

test('isSameLocalPdfAddress: same scheme, host and path; the fragment is ignored; everything else differs', () => {
  assert.equal(isSameLocalPdfAddress(address, address), true);
  assert.equal(isSameLocalPdfAddress(`${address}#page=3`, address), true);
  assert.equal(isSameLocalPdfAddress(address.replace('a.pdf', 'b.pdf'), address), false);
  assert.equal(isSameLocalPdfAddress(address.replace(token, '2'.repeat(48)), address), false);
  assert.equal(isSameLocalPdfAddress('chrome-error://chromewebdata/', address), false);
  assert.equal(isSameLocalPdfAddress('https://e.test/', address), false);
  assert.equal(isSameLocalPdfAddress(undefined, address), false);
  assert.equal(isSameLocalPdfAddress(address, null), false);
  assert.equal(isSameLocalPdfAddress(['x'], address), false);
});

// ---- leg `local-pdf-chrome`: a token is never displayed, even once the entry has left the document ----

const seenEntry = (displayPath = '/docs/a.pdf') => ({ localPdf: null, localPdfSeen: new Map([[token, displayPath]]) });

test('a revoked own token (entry no longer local) shows the path; a foreign or unknown token shows the fixed string', () => {
  assert.equal(chromeAddressFor(seenEntry(), address), '/docs/a.pdf');
  assert.equal(
    chromeAddressFor(seenEntry(), address.toUpperCase().replace('GOLDFINCH-FILE', 'goldfinch-file')),
    '/docs/a.pdf'
  );
  const foreign = `goldfinch-file://${'2'.repeat(48)}/a.pdf`;
  assert.equal(chromeAddressFor(seenEntry(), foreign), 'goldfinch-file:');
  assert.equal(chromeAddressFor({}, address), 'goldfinch-file:');
  assert.equal(chromeAddressFor(null, address), 'goldfinch-file:');
  assert.equal(chromeAddressFor({ localPdfSeen: 'nope' }, address), 'goldfinch-file:');
  assert.equal(chromeAddressFor(seenEntry(), 'goldfinch-file://'), 'goldfinch-file:');
  assert.equal(chromeAddressFor(seenEntry(), 'goldfinch-file://[bad/x'), 'goldfinch-file:', 'unparsable');
  assert.equal(chromeAddressFor(seenEntry(), 'goldfinch-file:'), 'goldfinch-file:');
});

test('failure and crash records on a revoked address (entry not local) carry the path or the fixed string', () => {
  const f = { code: -2, name: 'ERR_FAILED', url: address };
  assert.equal(failureForEntry(seenEntry(), f).url, '/docs/a.pdf');
  assert.equal(failureForEntry({}, f).url, 'goldfinch-file:');
  assert.equal(crashForEntry(seenEntry(), { reason: 'crashed', url: address }).url, '/docs/a.pdf');
  assert.equal(crashForEntry(null, { reason: 'crashed', url: address }).url, 'goldfinch-file:');
  assert.equal(JSON.stringify([failureForEntry({}, f), crashForEntry({}, { url: address })]).includes(token), false);
});

test('titleForEntry: only a local entry, only a title with a seen host (case-insensitive)', () => {
  const e = { localPdf: { fileName: 'a.pdf' }, localPdfSeen: new Map([[token, '/docs/a.pdf']]) };
  assert.equal(titleForEntry(e, `${token}/a.pdf`), 'a.pdf');
  assert.equal(titleForEntry(e, token.toUpperCase()), 'a.pdf');
  assert.equal(titleForEntry(e, 'Plain'), 'Plain');
  assert.equal(titleForEntry({ ...e, localPdf: null }, token), token, 'not a local entry');
  assert.equal(titleForEntry(null, token), token);
  assert.equal(titleForEntry(e, 5), 5);
});

test('re-armed entry (carrying a token) still shows the path; ownLocalPdfDocumentFor accepts only the tab’s own exact address', () => {
  const entry = { ...local('/docs/a.pdf'), localPdfSeen: new Map([[token, '/docs/a.pdf']]) };
  assert.equal(chromeAddressFor(entry, address), '/docs/a.pdf');
  const store = { fileNameOf: (t, id) => (t === token && id === 5 ? 'a.pdf' : null) };
  assert.deepEqual(ownLocalPdfDocumentFor(entry, `${address}#page=2`, store, 5), {
    token,
    address,
    fileName: 'a.pdf',
    displayPath: '/docs/a.pdf'
  });
  assert.equal(ownLocalPdfDocumentFor(entry, address, store, 6), null, 'wrong contents');
  assert.equal(ownLocalPdfDocumentFor(entry, `goldfinch-file://${token}/b.pdf`, store, 5), null, 'other path');
  assert.equal(ownLocalPdfDocumentFor(entry, `goldfinch-file://${'2'.repeat(48)}/a.pdf`, store, 5), null);
  assert.equal(ownLocalPdfDocumentFor(entry, 'https://a.test/', store, 5), null);
  for (const bad of [null, [address], { href: address }, 7]) {
    assert.equal(ownLocalPdfTokenFor(entry, bad), null);
    assert.equal(ownLocalPdfDocumentFor(entry, bad, store, 5), null);
  }
});
