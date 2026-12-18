'use strict';

const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSessionRuntime } = require('../../src/main/session-runtime');
const { partitionFromStoragePath: realPartitionFromStoragePath } = require('../../src/main/jar-data-helpers');

function setup(options = {}) {
  const log = [];
  const broadcasts = [];
  const chromeSends = [];
  const timers = [];
  let creatingInternal = false;
  let dbOpen = true;
  const jars = options.jars || [{ id: 'jar-a', partition: 'persist:jar-a', retentionDays: 30 }];
  const cookieSeenStore = {
    insertIfAbsent(...args) {
      log.push(['insert', ...args]);
    },
    deleteByIdentity(...args) {
      log.push(['delete', ...args]);
    }
  };
  const sweepPromise = options.sweepPromise || Promise.resolve({ 'jar-a': { classes: ['cookies', 'storage'] } });
  // Mission 20 Flight 2 Leg 2 (DD6/AC5): a recording fake — procFor is called
  // for EVERY web session (Burner included), before the jar-lookup block.
  const certObserverCalls = [];
  const certObserver = {
    procFor: (partition) => {
      certObserverCalls.push(partition);
      return () => {};
    }
  };
  const runtime = createSessionRuntime({
    isCreatingInternalSession: () => creatingInternal,
    wireDownloadHandler: (session) => log.push(['downloads', session]),
    settings: options.settings || { get: () => true },
    partitionFromStoragePath:
      options.partitionFromStoragePath ||
      (() => (options.partition === undefined ? 'persist:jar-a' : options.partition)),
    jars: {
      list: () => {
        if (options.jarsError) throw new Error('not ready');
        return jars;
      }
    },
    appDb: { isOpen: () => dbOpen },
    cookieChangeAction: (cause, removed) =>
      removed || cause === 'expired' ? 'delete' : cause === 'overwrite' ? 'skip' : 'insert',
    cookieSeenStore,
    now: () => 1234,
    retentionSweep: {
      snapshotAgedOutOrigins(list) {
        log.push('snapshot-origins');
        return Object.fromEntries(list.map((jar) => [jar.id, ['https://old.test']]));
      },
      sweepAll(list, snapshots) {
        log.push(['sweep', list, snapshots]);
        return sweepPromise;
      }
    },
    historyStore: {
      pruneExpired(map, now) {
        log.push(['prune-history', map, now]);
        if (options.pruneError) throw new Error('prune');
        return { 'jar-a': 2 };
      }
    },
    broadcast: (channel, payload) => broadcasts.push([channel, payload]),
    registrableDomain: (host) => host,
    hostnameOf: (url) => {
      try {
        return new URL(url).hostname;
      } catch {
        return '';
      }
    },
    classify:
      options.classify ||
      ((url) => ({
        thirdParty: url.includes('tracker.test'),
        domain: url.includes('tracker.test') ? 'tracker.test' : '',
        tracker: url.includes('tracker.test') ? 'analytics' : null
      })),
    shields: options.shields || {
      active: (kind) => kind === 'block' && !!options.blockTrackers,
      stripUrl: (url) => url
    },
    isolateEffective: options.isolateEffective,
    chromeForTab: () => ({ send: (channel, payload) => chromeSends.push([channel, payload]) }),
    certObserver,
    getAppName: () => 'goldfinch',
    getAppVersion: () => '0.18.2',
    // Mission 26 Flight 1: the PDF rewrite's two optional deps (absent unless a test passes them).
    ...(options.isWebGuestWcId ? { isWebGuestWcId: options.isWebGuestWcId } : {}),
    ...(options.downloadMarkers ? { downloadMarkers: options.downloadMarkers } : {}),
    schedule: (fn) => {
      timers.push(fn);
      return timers.length;
    },
    logger: {
      error(...args) {
        log.push(['error', ...args]);
      }
    }
  });
  return {
    runtime,
    log,
    broadcasts,
    chromeSends,
    certObserverCalls,
    setCreatingInternal(value) {
      creatingInternal = value;
    },
    setDbOpen(value) {
      dbOpen = value;
    },
    flushPrivacy() {
      while (timers.length) timers.shift()();
    }
  };
}

// The real Electron 44 default UA (Windows), as probed live.
const ELECTRON_DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) goldfinch/0.18.2 Chrome/152.0.7977.130 Electron/44.4.4 Safari/537.36';

function fakeSession(log) {
  const handlers = {};
  const counts = { beforeRequest: 0, beforeSendHeaders: 0, headersReceived: 0 };
  // Squawk 0119: UA writes are recorded OUTSIDE `log`/`counts` (both are
  // asserted by exact shape elsewhere in this file).
  const userAgentSets = [];
  const session = {
    storagePath: '/profile/Partitions/jar-a',
    cookies: new EventEmitter(),
    webRequest: {
      onBeforeRequest(fn) {
        handlers.beforeRequest = fn;
        counts.beforeRequest++;
      },
      onBeforeSendHeaders(fn) {
        handlers.beforeSendHeaders = fn;
        counts.beforeSendHeaders++;
      },
      onHeadersReceived(fn) {
        handlers.headersReceived = fn;
        counts.headersReceived++;
      }
    },
    setSpellCheckerLanguages(languages) {
      log.push(['languages', languages]);
    },
    setPermissionRequestHandler(fn) {
      handlers.permissionRequest = fn;
    },
    setPermissionCheckHandler(fn) {
      handlers.permissionCheck = fn;
    },
    // Mission 20 Flight 2 Leg 2 (DD6): the verify-proc observer install site.
    setCertificateVerifyProc(fn) {
      handlers.certVerifyProc = fn;
      counts.certVerifyProc = (counts.certVerifyProc || 0) + 1;
    },
    // Squawk 0145: recorded so the no-setUserAgent pin is meaningful.
    getUserAgent() {
      return ELECTRON_DEFAULT_UA;
    },
    setUserAgent(userAgent) {
      userAgentSets.push(userAgent);
    }
  };
  return { session, handlers, counts, userAgentSets };
}

test('internal-session creation marks it and refuses every web-session wiring except the two deny-all permission handlers', () => {
  const h = setup();
  h.setCreatingInternal(true);
  const { session, counts, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  assert.equal(session.__goldfinchInternal, true);
  // Flight 2 DD8: exactly the request and check handlers, both deny-all (Electron grants when none is set).
  assert.equal(typeof handlers.permissionRequest, 'function');
  assert.equal(typeof handlers.permissionCheck, 'function');
  assert.deepEqual(counts, { beforeRequest: 0, beforeSendHeaders: 0, headersReceived: 0 });
  assert.equal(session.cookies.listenerCount('changed'), 0);
  // Squawk 0233: the only logged call is the spellcheck-languages clear (no dictionary download).
  assert.deepEqual(h.log, [['languages', []]]);
  // Mission 20 Flight 2 Leg 2 (DD6): the internal session NEVER gets an
  // observer — the early return above precedes the install site entirely.
  assert.equal(counts.certVerifyProc, undefined);
  assert.deepEqual(h.certObserverCalls, []);
});

test('DD8: the internal session denies every permission in both handlers, allowlisted names and invented ones, and reports none', () => {
  const h = setup();
  h.setCreatingInternal(true);
  const { session, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  const names = [
    ...ALLOWLIST_SAMPLE,
    'window-management',
    'notifications',
    'geolocation',
    'media',
    'display-capture',
    'invented-future-permission'
  ];
  for (const p of names) {
    let req = 'unanswered';
    handlers.permissionRequest({ id: 10 }, p, (v) => {
      req = v;
    });
    assert.equal(req, false, `request ${p}`);
    assert.equal(handlers.permissionCheck({ id: 10 }, p), false, `check ${p}`);
  }
  assert.deepEqual(h.chromeSends, [], 'no privacy-permission message for the internal session');
});

test('DD8: installing on the internal session twice leaves the same deny-all pair (idempotent)', () => {
  const h = setup();
  h.setCreatingInternal(true);
  const { session, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  h.runtime.onSessionCreated(session);
  let req;
  handlers.permissionRequest(null, 'fullscreen', (v) => {
    req = v;
  });
  assert.equal(req, false);
  assert.equal(handlers.permissionCheck(null, 'fullscreen'), false);
});

// ---------------------------------------------------------------------------
// Squawk 0145 (reverts 0119) -> squawk 0169: 0119 stripped BOTH the app token
// and `Electron/`; 0145 reverted it because a UA claiming plain Chrome on the
// Electron runtime loops Cloudflare's managed challenge. 0169 strips ONLY the
// near-unique `goldfinch/<ver>` app token: `Electron/` and `Chrome/` stay.
// onSessionCreated has exactly one setUserAgent site, web sessions only.
// ---------------------------------------------------------------------------

function assertStrippedUa(userAgentSets) {
  assert.equal(userAgentSets.length, 1);
  const ua = userAgentSets[0];
  assert.ok(!ua.includes('goldfinch/'), 'app token removed');
  assert.ok(ua.includes('Electron/44.4.4'), 'Electron/ token kept (0145)');
  assert.ok(ua.includes('Chrome/152.0.7977.130'), 'Chrome/ token kept');
  assert.equal(ua, ELECTRON_DEFAULT_UA.replace('goldfinch/0.18.2 ', ''));
}

test('squawk 0169: a web jar session gets the UA minus the app token', () => {
  const h = setup();
  const { session, userAgentSets } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  assertStrippedUa(userAgentSets);
});

test('squawk 0169: a no-jar (Burner/default) session gets the UA minus the app token', () => {
  const h = setup({ partition: null });
  const { session, userAgentSets } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  assertStrippedUa(userAgentSets);
});

test('squawk 0145/0169: the internal session never gets setUserAgent', () => {
  const h = setup();
  h.setCreatingInternal(true);
  const { session, userAgentSets } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  assert.deepEqual(userAgentSets, []);
});

test('squawk 0169: a throwing setUserAgent does not abort the rest of session wiring', () => {
  const h = setup();
  const { session, counts } = fakeSession(h.log);
  session.setUserAgent = () => {
    throw new Error('boom');
  };
  h.runtime.onSessionCreated(session);
  assert.equal(counts.certVerifyProc, 1);
});

test('squawk 0145/0169: exactly one setUserAgent( site in src/main, in session-runtime.js', () => {
  const root = path.join(__dirname, '..', '..', 'src', 'main');
  const files = [];
  (function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name.endsWith('.js')) files.push(full);
    }
  })(root);
  assert.ok(files.length > 10, 'src/main scan must not be vacuous');
  const sites = [];
  for (const f of files) {
    const n = (fs.readFileSync(f, 'utf8').match(/setUserAgent\s*\(/g) || []).length;
    if (n) sites.push([path.relative(root, f), n]);
  }
  assert.deepEqual(sites, [['session-runtime.js', 1]]);
});

// ---------------------------------------------------------------------------
// Mission 20 Flight 2 Leg 2 (AC5): the observer is installed BEFORE the
// jar-lookup block's `if (!jarEntry) return` — a session with no jar entry
// (Burner, or any session-created race) still gets it.
// ---------------------------------------------------------------------------

test('AC5: a web session with NO matching jar entry still gets the verify-proc installed', () => {
  const h = setup({ partition: null }); // partitionFromStoragePath resolves null -> jarEntry lookup fails
  const { session, counts } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  assert.equal(counts.certVerifyProc, 1, 'installed despite no jar entry (Burner parity)');
  assert.deepEqual(h.certObserverCalls, ['default']);
});

test('AC5: a web session WITH a matching jar entry is keyed by its own partition, not "default"', () => {
  const h = setup(); // default fake resolves partition -> 'persist:jar-a', matching the seeded jar
  const { session, counts } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  assert.equal(counts.certVerifyProc, 1);
  assert.deepEqual(h.certObserverCalls, ['persist:jar-a']);
});

test('web session gets one Shields pipeline, downloads, idempotent spellcheck, and one cookie listener', () => {
  const h = setup();
  const { session, counts } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  assert.equal(session.__goldfinchShields, true);
  // Mission 20 Flight 2 Leg 2 (DD6): a verify-proc is installed for every web
  // session, beside applyShields.
  assert.deepEqual(counts, { beforeRequest: 1, beforeSendHeaders: 1, headersReceived: 1, certVerifyProc: 1 });
  assert.equal(h.certObserverCalls.length, 1);
  assert.equal(h.log[0][0], 'downloads');
  assert.deepEqual(h.log[1], ['languages', ['en-US']]);
  assert.equal(session.cookies.listenerCount('changed'), 1);

  h.runtime.applyShields(session);
  assert.deepEqual(
    counts,
    { beforeRequest: 1, beforeSendHeaders: 1, headersReceived: 1, certVerifyProc: 1 },
    'repeat application never installs a second webRequest listener'
  );
  h.runtime.applySpellcheck(session, false);
  h.runtime.applySpellcheck(session, false);
  assert.deepEqual(
    h.log.slice(-2),
    [
      ['languages', []],
      ['languages', []]
    ],
    'spellcheck is safe and intentionally idempotent'
  );
});

test('pre-readiness settings/jars failures are fail-soft and spellcheck defaults off', () => {
  const h = setup({
    settings: {
      get() {
        throw new Error('not loaded');
      }
    },
    jarsError: true
  });
  const { session } = fakeSession(h.log);
  assert.doesNotThrow(() => h.runtime.onSessionCreated(session));
  assert.deepEqual(
    h.log.find((entry) => entry[0] === 'languages'),
    ['languages', []]
  );
  assert.equal(session.cookies.listenerCount('changed'), 0);
  assert.ok(h.log.some((entry) => entry[0] === 'error'));
});

test('webRequest pipeline records privacy, blocks trackers, and denies sensitive permissions', () => {
  const h = setup({ blockTrackers: true });
  const { session, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);

  let response;
  handlers.beforeRequest(
    {
      webContentsId: 10,
      resourceType: 'mainFrame',
      url: 'https://site.test/'
    },
    (value) => {
      response = value;
    }
  );
  assert.deepEqual(response, {});

  handlers.beforeRequest(
    {
      webContentsId: 10,
      resourceType: 'script',
      url: 'https://tracker.test/a.js'
    },
    (value) => {
      response = value;
    }
  );
  assert.deepEqual(response, { cancel: true });
  h.flushPrivacy();
  assert.deepEqual(h.chromeSends.at(-1), [
    'privacy-net',
    {
      webContentsId: 10,
      agg: {
        firstParty: 'site.test',
        secure: true,
        total: 1,
        mixedContent: 0,
        blocked: 1,
        stripped: 0,
        cookiesBlocked: 0,
        thirdPartyCount: 1,
        thirdPartyList: [{ domain: 'tracker.test', count: 1 }],
        trackers: {
          count: 1,
          blocked: 1,
          allowed: 0,
          ads: [],
          analytics: [{ domain: 'tracker.test', blocked: true }],
          social: [],
          other: []
        }
      }
    }
  ]);

  let permissionGranted;
  handlers.permissionRequest({ id: 10 }, 'geolocation', (value) => {
    permissionGranted = value;
  });
  assert.equal(permissionGranted, false);
  assert.equal(handlers.permissionCheck(null, 'notifications'), false);
  assert.deepEqual(h.chromeSends.at(-1), [
    'privacy-permission',
    { webContentsId: 10, permission: 'geolocation', granted: false }
  ]);
});

test('permission allowlist denies invented/future permissions and grants allowlisted members', () => {
  const h = setup();
  const { session, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);

  let permissionGranted;
  handlers.permissionRequest({ id: 10 }, 'some-future-perm-2030', (value) => {
    permissionGranted = value;
  });
  assert.equal(permissionGranted, false, 'invented permission denies via request handler');
  assert.equal(
    handlers.permissionCheck(null, 'some-future-perm-2030'),
    false,
    'invented permission denies via check handler'
  );

  handlers.permissionRequest({ id: 10 }, 'fullscreen', (value) => {
    permissionGranted = value;
  });
  assert.equal(permissionGranted, true, 'allowlisted permission is granted via request handler');
  assert.equal(
    handlers.permissionCheck(null, 'fullscreen'),
    true,
    'allowlisted permission is granted via check handler'
  );
  assert.deepEqual(h.chromeSends.at(-1), [
    'privacy-permission',
    { webContentsId: 10, permission: 'fullscreen', granted: true }
  ]);
});

test('Shields pipeline strips tracking URLs but no longer strips third-party request/response cookies (native isolation)', () => {
  const h = setup({
    isolateEffective: true,
    shields: {
      active: (kind) => kind === 'strip' || kind === 'isolate',
      stripUrl: (url) => (url.includes('utm_source') ? 'https://tracker.test/a.js' : url)
    }
  });
  const { session, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  handlers.beforeRequest(
    {
      webContentsId: 10,
      resourceType: 'mainFrame',
      url: 'https://site.test/'
    },
    () => {}
  );

  let response;
  handlers.beforeRequest(
    {
      webContentsId: 10,
      resourceType: 'script',
      url: 'https://tracker.test/a.js?utm_source=x'
    },
    (value) => {
      response = value;
    }
  );
  assert.deepEqual(response, { redirectURL: 'https://tracker.test/a.js' });

  handlers.beforeSendHeaders(
    {
      webContentsId: 10,
      resourceType: 'script',
      url: 'https://tracker.test/a.js',
      requestHeaders: { Cookie: 'sid=1', Referer: 'https://site.test/path?q=1' }
    },
    (value) => {
      response = value;
    }
  );
  // Sortie 02 DD3: Referer still trimmed; Cookie passes through (Chromium filters natively).
  assert.deepEqual(response, { requestHeaders: { Cookie: 'sid=1', Referer: 'https://site.test/' } });

  handlers.headersReceived(
    {
      webContentsId: 10,
      resourceType: 'script',
      url: 'https://tracker.test/a.js',
      responseHeaders: { 'Set-Cookie': ['sid=2'], Server: ['test'] }
    },
    (value) => {
      response = value;
    }
  );
  assert.deepEqual(response, { responseHeaders: { 'Set-Cookie': ['sid=2'], Server: ['test'] } });
});

// ---- Sortie 02 DD6 accounting ---------------------------------------------

function accountingRig(options = {}) {
  const h = setup({
    isolateEffective: options.isolateEffective ?? true,
    shields: options.shields || { active: () => true, stripUrl: (url) => url }
  });
  const { session, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  handlers.beforeRequest({ webContentsId: 10, resourceType: 'mainFrame', url: 'https://site.test/' }, () => {});
  function receive(details) {
    let out;
    const original = details.responseHeaders;
    handlers.headersReceived(
      { webContentsId: 10, resourceType: 'subFrame', url: 'https://tracker.test/f', ...details },
      (v) => {
        out = v;
      }
    );
    return { out, original };
  }
  function blockedCount() {
    h.flushPrivacy();
    const push = h.chromeSends.filter((c) => c[0] === 'privacy-net').at(-1);
    return push ? push[1].agg.cookiesBlocked : 0;
  }
  return { h, handlers, receive, blockedCount };
}

test('DD6: third-party subFrame with an unpartitioned Set-Cookie marks the domain (cookiesBlocked 1)', () => {
  const r = accountingRig();
  const headers = { 'Set-Cookie': ['a=1; Secure; SameSite=None'] };
  const { out } = r.receive({ responseHeaders: headers });
  assert.deepEqual(out, { responseHeaders: headers }, 'pass-through');
  assert.equal(r.blockedCount(), 1);
});

test('DD6: only valid partitioned cookies, mainFrame, first-party, or isolateEffective=false do not mark', () => {
  const part = accountingRig();
  part.receive({ responseHeaders: { 'set-cookie': ['__Host-a=1; Secure; Path=/; Partitioned'] } });
  assert.equal(part.blockedCount(), 0);

  const main = accountingRig();
  main.receive({ resourceType: 'mainFrame', responseHeaders: { 'Set-Cookie': ['a=1'] } });
  assert.equal(main.blockedCount(), 0);

  const fp = accountingRig();
  fp.receive({ url: 'https://site.test/x', responseHeaders: { 'Set-Cookie': ['a=1'] } });
  assert.equal(fp.blockedCount(), 0);

  const off = accountingRig({ isolateEffective: false });
  off.receive({ responseHeaders: { 'Set-Cookie': ['a=1'] } });
  assert.equal(off.blockedCount(), 0);
});

test('DD6: a paused site (isolate not active) with isolateEffective still marks', () => {
  const r = accountingRig({ shields: { active: () => false, stripUrl: (url) => url } });
  r.receive({ responseHeaders: { 'Set-Cookie': ['a=1'] } });
  assert.equal(r.blockedCount(), 1);
});

test('DD6 robustness: missing ids/aggregate/domain/headers never throw or mark; bare-string set-cookie normalizes', () => {
  const r = accountingRig();
  assert.doesNotThrow(() => r.receive({ webContentsId: undefined, responseHeaders: { 'Set-Cookie': ['a=1'] } }));
  assert.doesNotThrow(() => r.receive({ webContentsId: 999, responseHeaders: { 'Set-Cookie': ['a=1'] } }));
  assert.doesNotThrow(() => r.receive({ responseHeaders: undefined }));
  assert.doesNotThrow(() => r.receive({ responseHeaders: { Server: ['x'] } }));
  assert.doesNotThrow(() => r.receive({ responseHeaders: { 'Set-Cookie': [] } }));
  assert.equal(r.blockedCount(), 0);

  const h2 = setup({
    isolateEffective: true,
    classify: () => ({ thirdParty: true, domain: '', tracker: null })
  });
  const { session, handlers } = fakeSession(h2.log);
  h2.runtime.onSessionCreated(session);
  handlers.beforeRequest({ webContentsId: 10, resourceType: 'mainFrame', url: 'https://site.test/' }, () => {});
  handlers.headersReceived(
    { webContentsId: 10, resourceType: 'subFrame', url: 'https://x.test/', responseHeaders: { 'Set-Cookie': ['a=1'] } },
    () => {}
  );
  h2.flushPrivacy();
  assert.equal(
    h2.chromeSends.filter((c) => c[0] === 'privacy-net').at(-1)?.[1].agg.cookiesBlocked ?? 0,
    0,
    'missing classification.domain does not mark'
  );

  const bare = accountingRig();
  bare.receive({ responseHeaders: { 'Set-Cookie': 'a=1; Secure' } });
  assert.equal(bare.blockedCount(), 1, 'a bare-string set-cookie is normalized');
});

test('DD6 pass-through: response headers are deepEqual-unchanged for third-party and first-party alike', () => {
  const r = accountingRig();
  for (const url of ['https://tracker.test/f', 'https://site.test/f']) {
    const headers = { 'Set-Cookie': ['a=1', 'b=2; Partitioned; Secure'], Server: ['t'] };
    const snapshot = structuredClone(headers);
    const { out } = r.receive({ url, responseHeaders: headers });
    assert.deepEqual(out.responseHeaders, snapshot);
  }
});

// ---- Sortie 02 DD7 storage-access gating ----------------------------------

const ALLOWLIST_SAMPLE = [
  'fullscreen',
  'clipboard-sanitized-write',
  'pointerLock',
  'mediaKeySystem',
  'storage-access',
  'top-level-storage-access',
  'speaker-selection'
];

function permissionOutcome(isolateEffective) {
  const h = setup({ isolateEffective });
  const { session, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  const out = {};
  for (const p of ALLOWLIST_SAMPLE) {
    let req;
    handlers.permissionRequest({ id: 10 }, p, (v) => {
      req = v;
    });
    out[p] = [req, handlers.permissionCheck(null, p)];
  }
  return { out, h };
}

test('DD7: isolateEffective denies storage-access permissions in both handlers; every other entry is still granted', () => {
  const { out, h } = permissionOutcome(true);
  for (const p of ALLOWLIST_SAMPLE) {
    const expected = p === 'storage-access' || p === 'top-level-storage-access' ? false : true;
    assert.deepEqual(out[p], [expected, expected], p);
  }
  assert.deepEqual(
    h.chromeSends.find((c) => c[1].permission === 'storage-access'),
    ['privacy-permission', { webContentsId: 10, permission: 'storage-access', granted: false }]
  );
});

test('DD8: window-management is not granted by either web handler (isolation on or off)', () => {
  for (const isolateEffective of [true, false]) {
    const h = setup({ isolateEffective });
    const { session, handlers } = fakeSession(h.log);
    h.runtime.onSessionCreated(session);
    let req;
    handlers.permissionRequest({ id: 10 }, 'window-management', (v) => {
      req = v;
    });
    assert.equal(req, false);
    assert.equal(handlers.permissionCheck(null, 'window-management'), false);
  }
});

test('DD7: with isolateEffective false every allowlisted permission is granted (unchanged)', () => {
  const { out } = permissionOutcome(false);
  for (const p of ALLOWLIST_SAMPLE) assert.deepEqual(out[p], [true, true], p);
});

test('cookie changes insert first-seen, delete expiration, skip overwrite, and stop after DB close', () => {
  const h = setup();
  const { session } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  const cookie = { name: 'sid', domain: '.example.test', path: '/' };
  session.cookies.emit('changed', {}, cookie, 'explicit', false);
  session.cookies.emit('changed', {}, cookie, 'expired', true);
  session.cookies.emit('changed', {}, cookie, 'overwrite', false);
  h.setDbOpen(false);
  session.cookies.emit('changed', {}, cookie, 'explicit', false);
  assert.deepEqual(
    h.log.filter((entry) => entry[0] === 'insert' || entry[0] === 'delete'),
    [
      ['insert', 'jar-a', 'sid', '.example.test', '/', 1234],
      ['delete', 'jar-a', 'sid', '.example.test', '/']
    ]
  );
});

// ---------------------------------------------------------------------------
// Squawk 0079: `partitionFromStoragePath` (jar-data-helpers.js) now
// percent-decodes the recovered directory segment — Electron writes a
// container jar's on-disk partition directory percent-encoded
// (`Partitions/container%3Apersonal` for `persist:container:personal`).
// Before that fix, `onSessionCreated`'s `jars.list().find(jar =>
// jar.partition === partition)` lookup never matched a container jar, so the
// M10 cookie-bookkeeping listener was never attached for one and no
// `cookie_seen` rows were ever written. This test wires the REAL helper (not
// the ad-hoc fake above) so a regression in the decode step fails here.
// ---------------------------------------------------------------------------

test('squawk 0079: a percent-encoded partition directory still resolves its jar, attaching the cookie listener', () => {
  const h = setup({
    partitionFromStoragePath: realPartitionFromStoragePath,
    jars: [{ id: 'jar-container', partition: 'persist:container:personal', retentionDays: 30 }]
  });
  const { session } = fakeSession(h.log);
  session.storagePath = '/profile/Partitions/container%3Apersonal';
  h.runtime.onSessionCreated(session);
  assert.equal(
    session.cookies.listenerCount('changed'),
    1,
    'listener attaches once the percent-encoded segment decodes to a real jar partition'
  );

  const cookie = { name: 'sq79', domain: '.example.test', path: '/' };
  session.cookies.emit('changed', {}, cookie, 'inserted', false);
  assert.deepEqual(
    h.log.filter((entry) => entry[0] === 'insert'),
    [['insert', 'jar-container', 'sq79', '.example.test', '/', 1234]],
    'the inserted cookie reaches cookieSeenStore.insertIfAbsent keyed on the container jar'
  );
});

test('prune snapshots origins before history deletion, starts sweep without awaiting, and broadcasts by changed class', async () => {
  let resolveSweep;
  const sweepPromise = new Promise((resolve) => {
    resolveSweep = resolve;
  });
  const h = setup({ sweepPromise });
  const result = h.runtime.pruneAllJars();
  assert.equal(result, undefined, 'cadence remains fire-and-forget');
  assert.equal(h.log.indexOf('snapshot-origins') < h.log.findIndex((entry) => entry[0] === 'prune-history'), true);
  assert.equal(
    h.log.findIndex((entry) => entry[0] === 'prune-history') < h.log.findIndex((entry) => entry[0] === 'sweep'),
    true
  );
  assert.deepEqual(h.broadcasts, [['history-changed', { jarId: 'jar-a' }]]);
  resolveSweep({ 'jar-a': { classes: ['cookies'] }, 'jar-b': { classes: [] } });
  await sweepPromise;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(h.broadcasts.at(-1), ['jar-data-changed', { jarId: 'jar-a', classes: ['cookies'] }]);
});

test('prune and sweep errors are isolated from the cadence caller', async () => {
  const prune = setup({ pruneError: true });
  assert.doesNotThrow(() => prune.runtime.pruneAllJars());
  assert.ok(prune.log.some((entry) => entry[0] === 'error'));

  const rejected = setup({ sweepPromise: Promise.reject(new Error('sweep')) });
  assert.doesNotThrow(() => rejected.runtime.pruneAllJars());
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(rejected.log.some((entry) => entry[0] === 'error'));
});

// Leg `update-check` (AC9): the update check's request goes through `net.fetch` on the default session,
// whose listeners see it. They must leave it alone: no cancel, no redirect, nothing recorded.
test('leg update-check: the default session listeners leave the update-check request untouched and unrecorded', () => {
  const realShields = require('../../src/main/shields');
  const { LATEST_RELEASE_API_URL } = require('../../src/shared/update-version.js');
  const h = setup({
    blockTrackers: true,
    shields: { active: () => true, stripUrl: (url) => realShields.stripUrl(url) }
  });
  const { session, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  for (const resourceType of [undefined, 'other', 'xhr', 'mainFrame']) {
    let response;
    handlers.beforeRequest({ url: LATEST_RELEASE_API_URL, resourceType, method: 'GET' }, (value) => {
      response = value;
    });
    assert.deepEqual(response, {}, 'no cancel, no redirectURL for resourceType ' + resourceType);
  }
  let headers;
  handlers.beforeSendHeaders(
    { url: LATEST_RELEASE_API_URL, requestHeaders: { 'User-Agent': 'Goldfinch-update-check' } },
    (value) => {
      headers = value.requestHeaders;
    }
  );
  assert.deepEqual(headers, { 'User-Agent': 'Goldfinch-update-check' });
  h.flushPrivacy();
  assert.equal(h.chromeSends.length, 0, 'nothing recorded or pushed for a request with no webContents');
});

// ---- Mission 26 Flight 1: the PDF header rewrite inside the ONE onHeadersReceived listener ----------------

function pdfRig(options = {}) {
  const marks = [];
  const downloadMarkers = options.noMarkers
    ? undefined
    : { markLeftAsDownload: (wcId, url) => marks.push([wcId, url]) };
  const h = setup({
    isolateEffective: true,
    ...(options.noPredicate ? {} : { isWebGuestWcId: (id) => id === 10 }),
    ...(downloadMarkers ? { downloadMarkers } : {})
  });
  const { session, handlers, counts } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  handlers.beforeRequest({ webContentsId: 10, resourceType: 'mainFrame', url: 'https://site.test/' }, () => {});
  const receive = (details) => {
    let out;
    handlers.headersReceived(
      {
        webContentsId: 10,
        resourceType: 'mainFrame',
        method: 'GET',
        statusCode: 200,
        url: 'https://site.test/a.pdf',
        ...details
      },
      (v) => {
        out = v;
      }
    );
    return out;
  };
  return { h, counts, receive, marks };
}
const ATTACHMENT_PDF = () => ({
  'Content-Type': ['application/pdf'],
  'Content-Disposition': ['attachment; filename="a.pdf"']
});

test('PDF rewrite: still ONE onHeadersReceived listener, and the rewrite runs inside it', () => {
  const r = pdfRig();
  assert.equal(r.counts.headersReceived, 1);
  const out = r.receive({ responseHeaders: ATTACHMENT_PDF() });
  assert.deepEqual(out.responseHeaders['Content-Disposition'], ['inline; filename="a.pdf"']);
});

test('PDF rewrite: a non-PDF mainFrame response passes the SAME headers object through', () => {
  const r = pdfRig();
  const headers = { 'Content-Type': ['text/plain'], 'Content-Disposition': ['attachment; filename="f.txt"'] };
  const snapshot = structuredClone(headers);
  const out = r.receive({ url: 'https://site.test/f.txt', responseHeaders: headers });
  assert.equal(out.responseHeaders, headers);
  assert.deepEqual(out.responseHeaders, snapshot);
});

test('PDF rewrite: a subFrame / POST PDF-like response is marked on (webContentsId, url), headers untouched', () => {
  const r = pdfRig();
  const headers = ATTACHMENT_PDF();
  const sub = r.receive({ resourceType: 'subFrame', responseHeaders: headers });
  assert.equal(sub.responseHeaders, headers);
  const post = r.receive({ method: 'POST', url: 'https://site.test/p.pdf', responseHeaders: headers });
  assert.equal(post.responseHeaders, headers);
  assert.deepEqual(r.marks, [
    [10, 'https://site.test/a.pdf'],
    [10, 'https://site.test/p.pdf']
  ]);
});

test('PDF rewrite: with isWebGuestWcId OR the marker store absent, nothing is rewritten or marked', () => {
  for (const options of [{ noPredicate: true }, { noMarkers: true }]) {
    const r = pdfRig(options);
    const headers = ATTACHMENT_PDF();
    assert.equal(r.receive({ responseHeaders: headers }).responseHeaders, headers);
    assert.equal(r.receive({ resourceType: 'subFrame', responseHeaders: headers }).responseHeaders, headers);
    assert.deepEqual(r.marks, []);
  }
});

test('PDF rewrite: a contents that is not a web guest is untouched; a policy fault never breaks traffic', () => {
  const r = pdfRig();
  const headers = ATTACHMENT_PDF();
  assert.equal(r.receive({ webContentsId: 99, responseHeaders: headers }).responseHeaders, headers);
  const boom = setup({
    isWebGuestWcId: () => {
      throw new Error('boom');
    },
    downloadMarkers: { markLeftAsDownload() {} }
  });
  const { session, handlers } = fakeSession(boom.log);
  boom.runtime.onSessionCreated(session);
  let out;
  const h2 = ATTACHMENT_PDF();
  handlers.headersReceived(
    {
      webContentsId: 10,
      resourceType: 'mainFrame',
      method: 'GET',
      statusCode: 200,
      url: 'https://s.test/a.pdf',
      responseHeaders: h2
    },
    (v) => {
      out = v;
    }
  );
  assert.equal(out.responseHeaders, h2);
});

test('PDF rewrite: the third-party Set-Cookie accounting still runs before it (a rewritten subFrame-free response keeps its cookies)', () => {
  const r = pdfRig();
  const headers = { ...ATTACHMENT_PDF(), 'Set-Cookie': ['a=1; Secure'] };
  const out = r.receive({ responseHeaders: headers });
  assert.deepEqual(out.responseHeaders['Set-Cookie'], ['a=1; Secure']);
});

// ---------------------------------------------------------------------------
// Mission 26 Flight 2 (leg `local-pdf-open`, AC 7): a local-PDF tab's requests never reach the privacy panel.
// ---------------------------------------------------------------------------

function localPdfRig() {
  const h = setup({ blockTrackers: true });
  const { session, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  const token = 'e'.repeat(48);
  const address = `goldfinch-file://${token}/real.pdf`;
  const push = () => {
    h.flushPrivacy();
    return h.chromeSends.filter((c) => c[0] === 'privacy-net').at(-1)?.[1].agg;
  };
  const before = (details) => handlers.beforeRequest({ webContentsId: 10, ...details }, () => {});
  return { h, handlers, token, address, push, before };
}

test('local PDF: the main-frame request records NO first party (not the token) and no insecure flag', () => {
  const r = localPdfRig();
  r.before({ resourceType: 'mainFrame', url: r.address });
  const agg = r.push();
  assert.equal(agg.firstParty, '');
  assert.equal(agg.secure, true, 'never "Not secure"');
  assert.equal(JSON.stringify(r.h.chromeSends).includes(r.token), false, 'the token is in no privacy push');
});

test('local PDF: the viewer’s own requests count nothing (no total, no third party, no mixed content)', () => {
  const r = localPdfRig();
  r.before({ resourceType: 'mainFrame', url: r.address });
  const viewer = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai';
  for (let i = 0; i < 4; i++) {
    r.before({ resourceType: 'subFrame', url: `${viewer}/index.html` });
    r.before({ resourceType: 'script', url: `${viewer}/main.js` });
    r.before({ resourceType: 'image', url: r.address });
    r.before({ resourceType: 'xhr', url: 'https://tracker.test/x' });
  }
  const agg = r.push();
  assert.equal(agg.total, 0);
  assert.equal(agg.thirdPartyCount, 0);
  assert.equal(agg.mixedContent, 0);
  assert.equal(agg.blocked, 0);
  assert.equal(agg.firstParty, '');
});

test('local PDF: the first-party fallback derives none for the token address or the local PDF tab’s requests (strip and block see no host)', () => {
  const seen = [];
  const h = setup({
    shields: {
      active: (kind, firstParty) => {
        seen.push([kind, firstParty]);
        return false;
      },
      stripUrl: (u) => u
    }
  });
  const { session, handlers } = fakeSession(h.log);
  h.runtime.onSessionCreated(session);
  const token = 'f'.repeat(48);
  const address = `goldfinch-file://${token}/real.pdf`;
  handlers.beforeRequest({ webContentsId: 11, resourceType: 'mainFrame', url: address }, () => {});
  handlers.beforeRequest(
    { webContentsId: 11, resourceType: 'subFrame', url: 'chrome-extension://abc/index.html' },
    () => {}
  );
  handlers.headersReceived(
    { webContentsId: 11, resourceType: 'mainFrame', url: address, responseHeaders: {} },
    () => {}
  );
  handlers.beforeSendHeaders(
    { webContentsId: 11, resourceType: 'mainFrame', url: address, requestHeaders: {} },
    () => {}
  );
  assert.equal(seen.length > 0, true);
  for (const [, firstParty] of seen) assert.equal(firstParty, '', 'no first party, and never the token');
});

test('leaving the PDF: the next main-frame request replaces the aggregate and records normally', () => {
  const r = localPdfRig();
  r.before({ resourceType: 'mainFrame', url: r.address });
  r.before({ resourceType: 'mainFrame', url: 'https://site.test/' });
  r.before({ resourceType: 'image', url: 'https://tracker.test/p.gif' });
  const agg = r.push();
  assert.equal(agg.firstParty, 'site.test');
  assert.equal(agg.total, 1);
  assert.equal(agg.thirdPartyCount, 1);
});

test('a plain http tab is unchanged: the first party, security flag and third-party count still record', () => {
  const r = localPdfRig();
  r.before({ resourceType: 'mainFrame', url: 'http://site.test/' });
  r.before({ resourceType: 'image', url: 'https://tracker.test/p.gif' });
  const agg = r.push();
  assert.equal(agg.firstParty, 'site.test');
  assert.equal(agg.secure, false);
  assert.equal(agg.thirdPartyCount, 1);
});
