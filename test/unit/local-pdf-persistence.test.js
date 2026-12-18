'use strict';

// Mission 26 Flight 2 (leg `local-pdf-open`, AC 7 and 10; DD2): nothing about a local-PDF tab persists, and the
// token address is useless to every feature that reads a tab's address. Each assertion names the EXISTING gate
// that does the work; nothing here adds a new one (the history recorder's explicit skip is belt and braces).

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSessionSnapshot } = require('../../src/main/session-snapshot');
const { captureClosedTabEntry, captureWindowCloseEntries } = require('../../src/main/closed-tab-capture');
const { createHistoryRecorder } = require('../../src/main/history-recorder');
const { validateMediaList, isDownloadableMediaUrl } = require('../../src/main/media-list');
const { committedOriginOf } = require('../../src/main/vault/committed-origin');
const { siteOf } = require('../../src/main/site-cookies');
const { createFaviconFetcher } = require('../../src/main/favicon-fetch');
const { isSafeTabUrl, isInternalPageUrl } = require('../../src/shared/url-safety');
const { deriveSecurityState } = require('../../src/shared/site-security');

const JARS = [
  { id: 'work', partition: 'persist:jar-work' },
  { id: 'play', partition: 'persist:jar-play' }
];
const token = 'ab'.repeat(24);
const address = `goldfinch-file://${token}/real.pdf`;
const wc = {
  isDestroyed: () => false,
  getURL: () => address,
  getTitle: () => 'real.pdf',
  navigationHistory: { getAllEntries: () => [{ url: address }], getActiveIndex: () => 0 }
};
const localPdf = { displayPath: '/docs/real.pdf', fileName: 'real.pdf', token, address };
const burnerEntry = {
  view: { webContents: wc },
  partition: 'burner:9',
  trusted: false,
  active: true,
  localPdf,
  lastRequestedUrl: address
};

test('the session snapshot drops a local-PDF tab (session-snapshot.js: positive persist-jar allowlist)', () => {
  const web = {
    view: { webContents: { isDestroyed: () => false, getURL: () => 'https://a.test/' } },
    partition: 'persist:jar-work',
    trusted: false
  };
  const snap = buildSessionSnapshot({
    windows: [
      {
        tabViews: new Map([
          [1, burnerEntry],
          [2, web]
        ]),
        activeTabWcId: 1
      }
    ],
    jarsList: JARS
  });
  assert.deepEqual(
    snap.windows[0].tabs.map((t) => t.url),
    ['https://a.test/']
  );
  assert.equal(JSON.stringify(snap).includes(token), false);
  const only = buildSessionSnapshot({
    windows: [{ tabViews: new Map([[1, burnerEntry]]), activeTabWcId: 1 }],
    jarsList: JARS
  });
  assert.deepEqual(only.windows, [], 'a window with only a local PDF leaves no record');
});

test('closed-tab capture drops a local-PDF tab, singly and in a whole-window close (closed-tab-capture.js: persist-jar allowlist)', () => {
  assert.equal(captureClosedTabEntry({ tabEntry: burnerEntry, jarsList: JARS, stripIndex: 0, windowId: 1 }), null);
  const out = captureWindowCloseEntries({
    tabViews: new Map([[1, burnerEntry]]),
    jarsList: JARS,
    windowId: 1,
    orderedWcIds: [1]
  });
  assert.deepEqual(out.filter(Boolean), []);
});

test('even a local-PDF entry that somehow sat on a registered jar partition is not an ordinary navigation: the recorder takes http(s) only', () => {
  const calls = [];
  const recorder = createHistoryRecorder({
    store: { recordVisit: (v) => (calls.push(v), 1), setTitle: () => true },
    listJars: () => [{ id: 'work', partition: 'persist:jar-work' }],
    broadcast: () => {}
  });
  // burner partition: gate 1 (registered-jar allowlist)
  assert.equal(recorder.handleNavigation({ wcId: 1, partition: 'burner:9', url: address }), null);
  // hypothetical jar partition: gate 2 (http(s) scheme allowlist)
  assert.equal(recorder.handleNavigation({ wcId: 1, partition: 'persist:jar-work', url: address }), null);
  assert.deepEqual(calls, []);
});

test('the media list: a token address is never a media or downloadable URL', () => {
  assert.deepEqual(
    validateMediaList([
      { type: 'image', url: address },
      { type: 'video', url: address, poster: address }
    ]),
    []
  );
  assert.equal(isDownloadableMediaUrl(address), false);
});

test('the vault icon: a token address has no committed origin, so no picker context can name it', () => {
  assert.equal(committedOriginOf(address), null);
});

test('the Cookies card: siteOf answers no site for the token address (nothing is listed or cleared)', () => {
  const deps = { registrableDomain: (h) => h, hostnameOf: (u) => new URL(u).hostname };
  assert.equal(siteOf(address, deps), '');
});

test('favicon: a token address is not fetchable (http(s) and data: only)', async () => {
  const fetcher = createFaviconFetcher();
  let fetched = 0;
  const res = await fetcher.request({ wcId: 1, favicons: [address], fetchImpl: async () => (fetched++, null) });
  assert.equal(res, null);
  assert.equal(fetched, 0);
});

test('the address is on no allowlist: isSafeTabUrl and isInternalPageUrl refuse it (two-point boundary unchanged)', () => {
  assert.equal(isSafeTabUrl(address), false);
  assert.equal(isInternalPageUrl(address), false);
  assert.equal(
    deriveSecurityState({ url: address, internal: false, verification: null, overridden: false }) === 'secure',
    false
  );
});
