'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { registerDownloadIpc } = require('../../src/main/register-download-ipc');
const fsReal = require('node:fs');
const { eventFrom, makeTestGate } = require('../helpers/ipc-gate-fixture');
const { partitionFromStoragePath } = require('../../src/main/jar-data-helpers');
const downloadsPayload = require('../../src/main/downloads-payload');
const { planRetry } = require('../../src/main/download-retry');
const { makeTestRevealGate } = require('../helpers/reveal-gate-fixture');

function makeHarness(opts = {}) {
  const handlers = new Map();
  const internal = new Map();
  const events = [];
  const chromeSender = {};
  const downloader = { id: 9, downloadURL: (url) => events.push(['download', url]) };
  let activeTabWcId = null;
  const record = {
    id: 1,
    url: 'https://retry.example/file',
    filename: 'file',
    savePath: '/trusted/file',
    state: 'completed',
    received: 10,
    total: 10,
    endTime: 9
  };
  const partialRecord = {
    id: 2,
    url: 'https://retry.example/partial',
    filename: 'partial',
    savePath: '/trusted/partial',
    state: 'progressing'
  };
  const cancelledRecord = {
    id: 3,
    url: 'https://retry.example/cancelled',
    filename: 'cancelled',
    savePath: null,
    state: 'cancelled',
    endTime: 8
  };
  const extraRecords = opts.records || [];
  const jarList = opts.jars || [{ id: 'work', partition: 'persist:container:work' }];
  const liveBurners = new Set(opts.liveBurners || []);
  const registerArgs = [];
  const registered = [];
  const sessionRequests = [];
  // A REAL reveal gate (never a stub): by default nothing makes it apply, so opens behave as before.
  const rg = opts.rg || makeTestRevealGate();
  const manager = {
    listAll: () => [record, partialRecord, cancelledRecord, ...extraRecords, ...registered],
    register: (rec) => {
      if (!opts.realBuilders) return 1;
      registered.push({ ...rec, id: 100 + registered.length, state: 'completed' });
      return 100 + registered.length - 1;
    },
    update: (...args) => events.push(['update', ...args]),
    finalize: (...args) => events.push(['finalize', ...args]),
    remove: (id) => events.push(['remove', id]),
    clear: () => events.push(['clear'])
  };
  // One stable window record (identity matters: the gate's owning-chrome class compares the
  // sender's record with the tab's owner). Tab 9 is this window's genuine tab.
  const windowRecord = {
    get activeTabWcId() {
      return activeTabWcId;
    },
    win: { id: 1 },
    chromeView: { webContents: downloader }
  };
  const registry = {
    getWindowForChrome: (sender) => (sender === chromeSender ? windowRecord : null),
    getWindowForGuest: (id) => (id === 9 ? windowRecord : null),
    getLastFocused: () => null
  };
  const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn), on() {} };
  const { wireDownloadHandler, noteSessionPartition } = registerDownloadIpc({
    ipcMain,
    gate: makeTestGate({ ipcMain, registry }),
    registry,
    // getTabContents mirrors main.js's registry.getWindowForGuest contract
    // (design-review CONFIRMED): a real tab id (9) resolves to a live
    // contents; any non-tab id (the chrome id 42, a sheet/popup id, an
    // unknown id) resolves to null, never throws.
    getTabContents: (id) => (id === 9 ? downloader : null),
    path,
    fs: opts.fs || { existsSync: () => false },
    sanitizeFilename: opts.sanitizeFilename || ((name) => name),
    isWithinDir: () => true,
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['/approved'] }) },
    shell: {
      openPath: (savePath) => {
        events.push(['open', savePath]);
        return '';
      },
      showItemInFolder: (savePath) => events.push(['show', savePath])
    },
    getDownloadsPath: () => '/downloads',
    getDownloadsManager: () => manager,
    buildRegisterRecord: opts.realBuilders
      ? (item, meta) => {
          registerArgs.push(meta);
          return downloadsPayload.buildRegisterRecord(item, meta);
        }
      : (_item, meta) => {
          registerArgs.push(meta);
          return {};
        },
    buildProgressPayload: opts.realBuilders
      ? downloadsPayload.buildProgressPayload
      : (_item, meta) => ({ ...meta, received: 1, total: 2, paused: false }),
    buildDonePayload: opts.realBuilders
      ? downloadsPayload.buildDonePayload
      : (_item, meta) => ({ ...meta, savePath: '/trusted/file' }),
    broadcast: (channel, payload) => events.push(['broadcast', channel, payload]),
    registerInternalHandler: (_ipc, channel, fn) => internal.set(channel, fn),
    sessionFromPartition: (partition) => {
      const ses = {
        partition,
        downloadURL: (url) => {
          sessionRequests.push({ partition, url });
          events.push(['session-download', partition, url]);
        }
      };
      return opts.sessionFor ? opts.sessionFor(partition, ses) : ses;
    },
    getJars: () => jarList,
    partitionFromStoragePath,
    isPartitionLive: (partition) => liveBurners.has(partition),
    revealGate: rg.gate,
    now: opts.now || (() => 10),
    logger: { warn: (...args) => events.push(['warn', ...args]) }
  });
  return {
    handlers,
    internal,
    events,
    chromeSender,
    downloader,
    wireDownloadHandler,
    noteSessionPartition,
    registerArgs,
    sessionRequests,
    liveBurners,
    manager,
    rg,
    setActiveTab: (id) => {
      activeTabWcId = id;
    }
  };
}

test('download directory authority is minted by the chooser and enforced by download-media', async () => {
  const h = makeHarness();
  assert.deepEqual([...h.handlers.keys()].sort(), [
    'choose-download-dir',
    'download-media',
    'downloads-snapshot',
    'open-downloaded-file',
    'reveal-downloaded-file',
    'show-item-in-folder'
  ]);
  assert.deepEqual([...h.internal.keys()].sort(), [
    'internal-downloads-action',
    'internal-downloads-clear',
    'internal-downloads-list'
  ]);

  const payload = { webContentsId: 9, url: 'https://example/file', suggestedName: 'file', saveDir: '/approved' };
  assert.deepEqual(await h.handlers.get('download-media')(eventFrom(h.chromeSender), payload), {
    ok: false,
    error: 'Download directory not approved.'
  });
  assert.equal(await h.handlers.get('choose-download-dir')(eventFrom(h.chromeSender)), '/approved');
  assert.deepEqual(await h.handlers.get('download-media')(eventFrom(h.chromeSender), payload), { ok: true });
  assert.deepEqual(h.events, [['download', 'https://example/file']]);
});

test('download-media fails loudly with no resolvable jar-guest context — the chrome-view terminal fallback is removed (DD6)', async () => {
  const h = makeHarness();
  // No webContentsId on the payload, and the sender's registry record has no
  // activeTabWcId — so both wc and senderActiveTab resolve to null. Before
  // DD6 this fell back to rec.chromeView.webContents (the default session);
  // now it must fail loudly instead.
  const payload = { url: 'https://example/file', suggestedName: 'file' };
  assert.deepEqual(await h.handlers.get('download-media')(eventFrom(h.chromeSender), payload), {
    ok: false,
    error: 'No web contents available to download with.'
  });
  assert.deepEqual(h.events, []);
});

test('download-media refuses a webContentsId its sender window does not own — the gate, stricter than the F10c fall-through', async () => {
  const h = makeHarness();
  h.setActiveTab(9); // the sender's genuine tab
  // 42 stands in for the chrome's own id / another window's tab: present but not owned by the
  // sender's window. Before the gate it fell through to the sender's active tab; the owning-chrome
  // class now refuses it outright (a tab id that is named must be owned).
  const payload = { webContentsId: 42, url: 'https://example/chrome-id', suggestedName: 'file' };
  await assert.rejects(async () => h.handlers.get('download-media')(eventFrom(h.chromeSender), payload), /forbidden/);
  assert.deepEqual(h.events, []);
  // No tab named at all is chrome-only and means the sender window's active tab.
  assert.deepEqual(
    await h.handlers.get('download-media')(eventFrom(h.chromeSender), {
      url: 'https://example/active',
      suggestedName: 'f'
    }),
    { ok: true }
  );
  assert.deepEqual(h.events, [['download', 'https://example/active']]);
});

test('download channels refuse a page sender, a null frame, and an unknown sender — no last-focused fallback', async () => {
  const h = makeHarness();
  const page = { sender: { id: 'page' }, senderFrame: { origin: 'https://evil.test' } };
  const nullFrame = { sender: h.chromeSender, senderFrame: null };
  for (const [channel, args] of [
    ['download-media', [{ webContentsId: 9, url: 'https://x/y' }]],
    ['choose-download-dir', []],
    ['show-item-in-folder', ['/approved']],
    ['open-downloaded-file', [1]],
    ['reveal-downloaded-file', [1]]
  ]) {
    await assert.rejects(async () => h.handlers.get(channel)(page, ...args), /forbidden/, `${channel} page`);
    await assert.rejects(async () => h.handlers.get(channel)(nullFrame, ...args), /forbidden/, `${channel} null frame`);
  }
  assert.deepEqual(h.events, [], 'no refused call reached a handler body');
});

test('download-media uses a real tab webContentsId directly, with no active-tab fallback needed', async () => {
  const h = makeHarness();
  // activeTabWcId stays null — if the code used the fallback instead of the
  // resolved tab contents, downloader would be null and this would fail loudly.
  const payload = { webContentsId: 9, url: 'https://example/tab-id', suggestedName: 'file' };
  assert.deepEqual(await h.handlers.get('download-media')(eventFrom(h.chromeSender), payload), { ok: true });
  assert.deepEqual(h.events, [['download', 'https://example/tab-id']]);
});

test('downloads-snapshot is chrome-authorized and omits paths and URLs', async () => {
  const h = makeHarness();
  assert.deepEqual(await h.handlers.get('downloads-snapshot')(eventFrom({})), []);
  assert.deepEqual(await h.handlers.get('downloads-snapshot')(eventFrom(h.chromeSender)), [
    {
      id: 2,
      filename: 'partial',
      state: 'progressing',
      received: undefined,
      total: undefined,
      paused: undefined,
      endTime: null,
      active: true
    },
    {
      id: 1,
      filename: 'file',
      state: 'completed',
      received: 10,
      total: 10,
      paused: undefined,
      endTime: 9,
      active: false
    }
  ]);
});

test('downloads-snapshot minimizes history to active rows plus the 25 newest completions', async () => {
  const h = makeHarness();
  h.manager.listAll = () => [
    { id: 100, filename: 'active', state: 'progressing', savePath: '/private/active' },
    ...Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      filename: `done-${i + 1}`,
      state: 'completed',
      endTime: i + 1,
      savePath: `/private/done-${i + 1}`,
      url: `https://private/${i + 1}`
    })),
    { id: 200, filename: 'cancelled', state: 'cancelled', endTime: 31 }
  ];
  const rows = await h.handlers.get('downloads-snapshot')(eventFrom(h.chromeSender));
  assert.equal(rows.length, 26);
  assert.equal(rows[0].id, 100);
  assert.deepEqual(
    rows.slice(1).map((row) => row.id),
    Array.from({ length: 25 }, (_, i) => 30 - i)
  );
  assert.equal(
    rows.some((row) => 'savePath' in row || 'url' in row),
    false
  );
});

test('downloads-page action allowlist resolves open/show paths only from the manager', async () => {
  const h = makeHarness();
  assert.deepEqual(
    await h.internal.get('internal-downloads-action')(
      {},
      {
        id: 1,
        action: 'delete-everything',
        savePath: '/attacker/path'
      }
    ),
    { ok: false }
  );
  assert.deepEqual(h.events, []);

  assert.deepEqual(
    await h.internal.get('internal-downloads-action')(
      {},
      {
        id: 1,
        action: 'open',
        savePath: '/attacker/path'
      }
    ),
    { ok: true, error: undefined }
  );
  assert.deepEqual(h.events, [['open', '/trusted/file']]);
  h.events.length = 0;
  assert.deepEqual(
    await h.internal.get('internal-downloads-action')(
      {},
      {
        id: 1,
        action: 'show',
        savePath: '/attacker/path'
      }
    ),
    { ok: true }
  );
  assert.deepEqual(h.events, [['show', '/trusted/file']]);
});

test('show-item-in-folder shows an approved download directory (mirrors media-controller.js:494) — F10c', async () => {
  const h = makeHarness();
  const chosen = await h.handlers.get('choose-download-dir')(eventFrom(h.chromeSender));
  assert.equal(chosen, '/approved');
  assert.deepEqual(await h.handlers.get('show-item-in-folder')(eventFrom(h.chromeSender), '/approved'), undefined);
  assert.deepEqual(h.events, [['show', '/approved']]);
});

test('show-item-in-folder shows a known download record savePath (mirrors media-controller.js:715) — F10c', async () => {
  const h = makeHarness();
  assert.deepEqual(await h.handlers.get('show-item-in-folder')(eventFrom(h.chromeSender), '/trusted/file'), undefined);
  assert.deepEqual(h.events, [['show', '/trusted/file']]);
});

test('show-item-in-folder no-ops for an arbitrary/unknown renderer-supplied path — F10c', async () => {
  const h = makeHarness();
  // Path-traversal-y: resolves to a directory outside both the approved-dirs
  // set and any known record savePath. The cancelled fixture record's
  // savePath is null, exercising that a null savePath in the manager's list
  // does not crash or falsely match.
  assert.deepEqual(
    await h.handlers.get('show-item-in-folder')(eventFrom(h.chromeSender), '/trusted/../attacker/evil'),
    undefined
  );
  // Neuter: removing the validation would call shell.showItemInFolder with
  // the raw path here → this assertion would go red.
  assert.deepEqual(h.events, []);
});

test('show-item-in-folder is a no-op for an empty or non-string savePath', async () => {
  const h = makeHarness();
  assert.deepEqual(await h.handlers.get('show-item-in-folder')(eventFrom(h.chromeSender), ''), undefined);
  assert.deepEqual(await h.handlers.get('show-item-in-folder')(eventFrom(h.chromeSender), null), undefined);
  assert.deepEqual(h.events, []);
});

test('open-downloaded-file resolves savePath by id from the manager, never a path arg', async () => {
  const h = makeHarness();
  // A bogus path passed as a second/third arg must be ignored — the handler
  // signature is (_event, id); savePath comes only from the resolved record.
  assert.deepEqual(await h.handlers.get('open-downloaded-file')(eventFrom(h.chromeSender), 1, '/attacker/path'), {
    ok: true,
    error: undefined
  });
  assert.deepEqual(h.events, [['open', '/trusted/file']]);
});

test('open-downloaded-file returns { ok: false } and does not open for an unknown id', async () => {
  const h = makeHarness();
  assert.deepEqual(await h.handlers.get('open-downloaded-file')(eventFrom(h.chromeSender), 999), { ok: false });
  assert.deepEqual(h.events, []);
});

test('open-downloaded-file gates on completion — an in-progress record is not opened', async () => {
  const h = makeHarness();
  assert.deepEqual(await h.handlers.get('open-downloaded-file')(eventFrom(h.chromeSender), 2), { ok: false });
  assert.deepEqual(h.events, []);
});

test('reveal-downloaded-file resolves savePath by id and shows it', async () => {
  const h = makeHarness();
  assert.deepEqual(await h.handlers.get('reveal-downloaded-file')(eventFrom(h.chromeSender), 1, '/attacker/path'), {
    ok: true
  });
  assert.deepEqual(h.events, [['show', '/trusted/file']]);
});

test('reveal-downloaded-file returns { ok: false } and does not show for an unknown id', async () => {
  const h = makeHarness();
  assert.deepEqual(await h.handlers.get('reveal-downloaded-file')(eventFrom(h.chromeSender), 999), { ok: false });
  assert.deepEqual(h.events, []);
});

// Mission 23 Flight 1 (leg `jar-isolation`): the media-download scheme allowlist and the per-tab pending key.

test('download-media accepts http, https, blob: and raster data: images - and refuses everything else, recording nothing', async () => {
  const h = makeHarness();
  const call = (url) => h.handlers.get('download-media')(eventFrom(h.chromeSender), { webContentsId: 9, url });
  for (const url of [
    'http://example.com/a.png',
    'https://example.com/a.png',
    'blob:https://example.com/9f1c',
    'data:image/png;base64,AAAA'
  ]) {
    assert.deepEqual(await call(url), { ok: true }, url);
  }
  assert.equal(h.events.length, 4);
  h.events.length = 0;
  for (const url of [
    'file:///etc/hostname',
    'ftp://example.com/x.mp3',
    'javascript:alert(1)',
    'goldfinch-media://proxy/tok/http%3A%2F%2Fexample.com%2Fx.png',
    'goldfinch://settings',
    'data:image/svg+xml;base64,AAAA',
    'data:text/html,hi',
    'about:blank',
    '',
    undefined,
    null,
    42,
    {}
  ]) {
    const res = await call(url);
    assert.equal(res.ok, false, String(url));
  }
  assert.deepEqual(h.events, [], 'a refused call starts no download');
});

test('download-media refuses a bad url before resolving anything: even with an unapproved saveDir the error is the url', async () => {
  const h = makeHarness();
  const res = await h.handlers.get('download-media')(eventFrom(h.chromeSender), {
    webContentsId: 9,
    url: 'file:///etc/hostname',
    saveDir: '/never-approved'
  });
  assert.deepEqual(res, { ok: false, error: 'Unsupported download URL.' });
});

function startDownload(h, sess, url, contents, chain) {
  const calls = [];
  const item = {
    getURL: () => url,
    ...(chain ? { getURLChain: typeof chain === 'function' ? chain : () => chain } : {}),
    getFilename: () => 'chromium-name',
    setSavePath: (p) => calls.push(['savePath', p]),
    on() {},
    once() {}
  };
  sess.listeners.get('will-download')({}, item, contents);
  return calls;
}

function fakeSession() {
  const listeners = new Map();
  return { listeners, on: (name, fn) => listeners.set(name, fn) };
}

test("the pending record is keyed by tab and url: another tab downloading the same url gets Chromium's name and the default folder", async () => {
  const h = makeHarness();
  const sess = fakeSession();
  h.wireDownloadHandler(sess);
  h.setActiveTab(9);
  const ok = await h.handlers.get('choose-download-dir')(eventFrom(h.chromeSender));
  const url = 'https://example.com/pic.png';
  await h.handlers.get('download-media')(eventFrom(h.chromeSender), {
    webContentsId: 9,
    url,
    suggestedName: 'suggested.png',
    saveDir: ok
  });
  // A page-started download of the SAME url in a different tab (id 77) inherits nothing.
  const other = startDownload(h, sess, url, { id: 77 });
  assert.deepEqual(other, [['savePath', path.join('/downloads', 'chromium-name')]]);
  // ...and it did not consume the real record: the media panel's own download still gets its name and folder.
  const own = startDownload(h, sess, url, { id: 9 });
  assert.deepEqual(own, [['savePath', path.join('/approved', 'suggested.png')]]);
});

test('a redirected download (URL chain [requested, final]) keeps its suggested name and chosen folder; a chainless item matches by getURL', async () => {
  const h = makeHarness();
  const sess = fakeSession();
  h.wireDownloadHandler(sess);
  h.setActiveTab(9);
  const ok = await h.handlers.get('choose-download-dir')(eventFrom(h.chromeSender));
  const requested = 'https://example.com/pic.png';
  const final = 'https://cdn.example.com/abc123.png';
  await h.handlers.get('download-media')(eventFrom(h.chromeSender), {
    webContentsId: 9,
    url: requested,
    suggestedName: 'suggested.png',
    saveDir: ok
  });
  // Another tab downloading the FINAL url inherits nothing, nor does a chain that starts elsewhere.
  assert.deepEqual(startDownload(h, sess, final, { id: 77 }, [requested, final]), [
    ['savePath', path.join('/downloads', 'chromium-name')]
  ]);
  assert.deepEqual(startDownload(h, sess, final, { id: 9 }, [final]), [
    ['savePath', path.join('/downloads', 'chromium-name')]
  ]);
  // A throwing or empty chain falls back to getURL (the final url: no match, no throw).
  assert.deepEqual(
    startDownload(h, sess, final, { id: 9 }, () => {
      throw new Error('x');
    }),
    [['savePath', path.join('/downloads', 'chromium-name')]]
  );
  assert.deepEqual(startDownload(h, sess, final, { id: 9 }, []), [
    ['savePath', path.join('/downloads', 'chromium-name')]
  ]);
  // The tab's own redirected download gets the name and folder.
  assert.deepEqual(startDownload(h, sess, final, { id: 9 }, [requested, final]), [
    ['savePath', path.join('/approved', 'suggested.png')]
  ]);
  // Consumed: a second one gets nothing.
  assert.deepEqual(startDownload(h, sess, final, { id: 9 }, [requested, final]), [
    ['savePath', path.join('/downloads', 'chromium-name')]
  ]);
  // A chainless item still matches by getURL.
  await h.handlers.get('download-media')(eventFrom(h.chromeSender), {
    webContentsId: 9,
    url: requested,
    suggestedName: 'plain.png'
  });
  assert.deepEqual(startDownload(h, sess, requested, { id: 9 }), [['savePath', path.join('/downloads', 'plain.png')]]);
});

test('a download that reports no webContents never matches a pending record', async () => {
  const h = makeHarness();
  const sess = fakeSession();
  h.wireDownloadHandler(sess);
  const url = 'https://example.com/pic.png';
  await h.handlers.get('download-media')(eventFrom(h.chromeSender), {
    webContentsId: 9,
    url,
    suggestedName: 'suggested.png'
  });
  assert.deepEqual(startDownload(h, sess, url, undefined), [['savePath', path.join('/downloads', 'chromium-name')]]);
  assert.deepEqual(startDownload(h, sess, url, null), [['savePath', path.join('/downloads', 'chromium-name')]]);
});

test('the pending record is consumed when the download starts: a later page-started download of the same url inherits nothing', async () => {
  const h = makeHarness();
  const sess = fakeSession();
  h.wireDownloadHandler(sess);
  const url = 'https://example.com/pic.png';
  await h.handlers.get('download-media')(eventFrom(h.chromeSender), {
    webContentsId: 9,
    url,
    suggestedName: 'suggested.png'
  });
  assert.deepEqual(startDownload(h, sess, url, { id: 9 }), [['savePath', path.join('/downloads', 'suggested.png')]]);
  assert.deepEqual(startDownload(h, sess, url, { id: 9 }), [['savePath', path.join('/downloads', 'chromium-name')]]);
});

test('a pending record older than 60 s is dropped when another is added (a request that never produced a download)', async () => {
  let clock = 1000;
  const h = makeHarness({ now: () => clock });
  const sess = fakeSession();
  h.wireDownloadHandler(sess);
  const stale = 'https://example.com/never-started.png';
  const fresh = 'https://example.com/fresh.png';
  await h.handlers.get('download-media')(eventFrom(h.chromeSender), {
    webContentsId: 9,
    url: stale,
    suggestedName: 'stale.png'
  });
  clock += 59_000; // inside the window: the record is still there
  await h.handlers.get('download-media')(eventFrom(h.chromeSender), {
    webContentsId: 9,
    url: fresh,
    suggestedName: 'a.png'
  });
  clock += 2_000; // the first is now 61 s old, the second 2 s
  await h.handlers.get('download-media')(eventFrom(h.chromeSender), {
    webContentsId: 9,
    url: 'https://example.com/third.png',
    suggestedName: 'c.png'
  });
  assert.deepEqual(startDownload(h, sess, stale, { id: 9 }), [['savePath', path.join('/downloads', 'chromium-name')]]);
  assert.deepEqual(startDownload(h, sess, fresh, { id: 9 }), [['savePath', path.join('/downloads', 'a.png')]]);
});

// ---------------------------------------------------------------------------
// Mission 23 Flight 1 (leg `downloads`): records carry their jar, Retry uses the owning jar, one open path
// ---------------------------------------------------------------------------

function sessionWithStorage(storagePath) {
  const listeners = new Map();
  return { storagePath, listeners, on: (name, fn) => listeners.set(name, fn) };
}

test('a record carries the partition of the session its download runs in', () => {
  const h = makeHarness();
  const cases = [
    // A container jar: derived from the percent-encoded storage directory.
    ['container jar', sessionWithStorage('/data/Partitions/container%3Awork'), 'persist:container:work'],
    // The legacy default-flagged jar lives at persist:goldfinch.
    ['default-flagged jar', sessionWithStorage('/data/Partitions/goldfinch'), 'persist:goldfinch'],
    // The browser's own session has no Partitions segment: no partition recorded.
    ['browser session', sessionWithStorage('/data'), undefined],
    ['in-memory session', sessionWithStorage(undefined), undefined]
  ];
  for (const [label, sess, expected] of cases) {
    h.registerArgs.length = 0;
    h.wireDownloadHandler(sess);
    startDownload(h, sess, 'https://example.com/a.bin', { id: 9 });
    assert.equal(h.registerArgs.length, 1, label);
    assert.equal(h.registerArgs[0].partition, expected, label);
  }
});

test('a burner session (no storage path) records the partition tab creation noted for it', () => {
  const h = makeHarness();
  const burner = sessionWithStorage(undefined);
  h.noteSessionPartition(burner, 'burner:3');
  h.wireDownloadHandler(burner);
  startDownload(h, burner, 'https://example.com/a.bin', { id: 9 });
  assert.equal(h.registerArgs[0].partition, 'burner:3');
});

test('a popup shares its opener session, so its downloads record the opener partition', () => {
  const h = makeHarness();
  const shared = sessionWithStorage(undefined);
  h.noteSessionPartition(shared, 'burner:7'); // written at the opener tab's creation
  h.wireDownloadHandler(shared);
  // The popup's contents report the same session object; the download event names the popup's own id.
  startDownload(h, shared, 'https://example.com/a.bin', { id: 501 });
  assert.equal(h.registerArgs[0].partition, 'burner:7');
});

test('noteSessionPartition ignores a non-string or empty partition and a missing session', () => {
  const h = makeHarness();
  const sess = sessionWithStorage(undefined);
  h.noteSessionPartition(sess, '');
  h.noteSessionPartition(sess, 42);
  h.noteSessionPartition(null, 'burner:1');
  h.wireDownloadHandler(sess);
  startDownload(h, sess, 'https://example.com/a.bin', { id: 9 });
  assert.equal(h.registerArgs[0].partition, undefined);
});

const retryRecord = (over) => ({
  id: 50,
  url: 'https://retry.example/flaky.bin',
  filename: 'flaky.bin',
  savePath: '/downloads/flaky.bin',
  state: 'interrupted',
  partition: 'persist:container:work',
  ...over
});
const retry = (h, id = 50) => h.internal.get('internal-downloads-action')({}, { id, action: 'retry' });

test('Retry re-requests through session.fromPartition(record.partition) and nothing else', async () => {
  const h = makeHarness({ records: [retryRecord()] });
  assert.deepEqual(await retry(h), { ok: true });
  assert.deepEqual(h.sessionRequests, [
    { partition: 'persist:container:work', url: 'https://retry.example/flaky.bin' }
  ]);
  // Nothing went through the tab's contents (the chrome-view style call).
  assert.equal(h.events.filter((e) => e[0] === 'download').length, 0);
});

test('Retry notes the partition on the session before requesting, so the retried download records it', async () => {
  const sess = sessionWithStorage(undefined);
  const requests = [];
  const h = makeHarness({
    records: [retryRecord({ partition: 'burner:4' })],
    liveBurners: ['burner:4'],
    sessionFor: (partition) => {
      Object.assign(sess, { downloadURL: (url) => requests.push([partition, url]) });
      return sess;
    }
  });
  h.wireDownloadHandler(sess);
  assert.deepEqual(await retry(h), { ok: true });
  assert.deepEqual(requests, [['burner:4', 'https://retry.example/flaky.bin']]);
  startDownload(h, sess, 'https://retry.example/flaky.bin', undefined);
  assert.equal(h.registerArgs.at(-1).partition, 'burner:4');
});

test('Retry is refused, doing nothing and answering a reason, in each impossible case', async () => {
  const cases = [
    ['no partition', retryRecord({ partition: undefined }), 'no-partition', {}],
    ['empty partition', retryRecord({ partition: '' }), 'no-partition', {}],
    ['jar deleted', retryRecord({ partition: 'persist:container:gone' }), 'jar-gone', {}],
    ['unknown partition shape', retryRecord({ partition: 'goldfinch-internal' }), 'jar-gone', {}],
    ['burner with nothing open', retryRecord({ partition: 'burner:9' }), 'burner-gone', {}],
    ['blob url', retryRecord({ url: 'blob:https://example.com/abc' }), 'unsupported-url', {}],
    ['data url', retryRecord({ url: 'data:image/png;base64,AAAA' }), 'unsupported-url', {}],
    ['file url', retryRecord({ url: 'file:///etc/hostname' }), 'unsupported-url', {}],
    ['empty url', retryRecord({ url: '' }), 'unsupported-url', {}]
  ];
  for (const [label, rec, reason] of cases) {
    const h = makeHarness({ records: [rec] });
    const res = await retry(h);
    assert.equal(res.ok, false, label);
    assert.equal(res.reason, reason, label);
    assert.equal(typeof res.message, 'string', label);
    assert.deepEqual(h.sessionRequests, [], `${label}: nothing requested`);
    assert.deepEqual(h.events, [], `${label}: nothing happened`);
  }
  // An unknown id is refused too.
  const h = makeHarness();
  assert.equal((await retry(h, 4242)).ok, false);
  assert.deepEqual(h.sessionRequests, []);
});

test('a burner Retry works while its partition is live', async () => {
  const h = makeHarness({ records: [retryRecord({ partition: 'burner:9' })], liveBurners: ['burner:9'] });
  assert.deepEqual(await retry(h), { ok: true });
  assert.deepEqual(h.sessionRequests, [{ partition: 'burner:9', url: 'https://retry.example/flaky.bin' }]);
});

test('a Retry whose session request throws answers request-failed rather than throwing', async () => {
  const h = makeHarness({
    records: [retryRecord()],
    sessionFor: () => ({
      downloadURL() {
        throw new Error('boom');
      }
    })
  });
  const res = await retry(h);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'request-failed');
});

test('the downloads list rows carry the main-derived retry verdict', async () => {
  const h = makeHarness({
    records: [
      retryRecord({ id: 50 }),
      retryRecord({ id: 51, partition: undefined }),
      retryRecord({ id: 52, partition: 'persist:container:gone' }),
      retryRecord({ id: 53, partition: 'burner:1' })
    ]
  });
  const rows = await h.internal.get('internal-downloads-list')({});
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(byId[50].retryable, true);
  assert.equal(byId[50].retryReason, null);
  assert.equal(byId[50].retryNote, null);
  assert.deepEqual([byId[51].retryable, byId[51].retryReason], [false, 'no-partition']);
  assert.deepEqual([byId[52].retryable, byId[52].retryReason], [false, 'jar-gone']);
  assert.deepEqual([byId[53].retryable, byId[53].retryReason], [false, 'burner-gone']);
  assert.match(byId[51].retryNote, /^Cannot retry/);
  // The record's own fields are untouched.
  assert.equal(byId[50].url, 'https://retry.example/flaky.bin');
  assert.equal(byId[50].partition, 'persist:container:work');
});

test('the page action `open` opens a finished record only: in-progress and interrupted records open nothing', async () => {
  const h = makeHarness({ records: [retryRecord({ id: 60, state: 'interrupted', savePath: '/downloads/x' })] });
  const open = (id) => h.internal.get('internal-downloads-action')({}, { id, action: 'open' });
  assert.deepEqual(await open(2), { ok: false }, 'in-progress');
  assert.deepEqual(await open(60), { ok: false }, 'interrupted');
  assert.deepEqual(await open(3), { ok: false }, 'cancelled, no path');
  assert.deepEqual(await open(999), { ok: false }, 'unknown');
  assert.deepEqual(h.events, []);
  assert.deepEqual(await open(1), { ok: true, error: undefined }, 'completed');
  assert.deepEqual(h.events, [['open', '/trusted/file']]);
});

test('the module no longer takes a chrome accessor and never downloads through a chrome view', () => {
  const src = fsReal.readFileSync(require.resolve('../../src/main/register-download-ipc'), 'utf8');
  assert.ok(!/getChromeContents/.test(src), 'getChromeContents dependency removed');
  assert.ok(!/chromeView|\bchrome\.downloadURL/.test(src));
  // The only downloadURL callers are the media download's tab contents and Retry's owning-jar session.
  const calls = src.match(/\b\w+\.downloadURL\(/g) || [];
  assert.deepEqual(calls.sort(), ['downloader.downloadURL(', 'ses.downloadURL('].sort());
});

test('shell.openPath is called from exactly one function in src/main (source-scan pin)', () => {
  const dir = path.join(__dirname, '..', '..', 'src', 'main');
  const hits = [];
  const walk = (d) => {
    for (const entry of fsReal.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) {
        const code = fsReal
          .readFileSync(full, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\s*\/\/.*$/gm, '');
        const count = (code.match(/\bopenPath\s*\(/g) || []).length;
        for (let n = 0; n < count; n++) hits.push(path.relative(dir, full));
      }
    }
  };
  walk(dir);
  assert.deepEqual(hits, ['register-download-ipc.js']);
  // ...and inside that file it sits in the single `openDownload` function.
  const src = fsReal.readFileSync(path.join(dir, 'register-download-ipc.js'), 'utf8');
  const fn = /function openDownload\([\s\S]*?\n {2}\}\n/.exec(src);
  assert.ok(fn && /shell\.openPath\(/.test(fn[0]), 'openPath lives in openDownload');
  // Wrap-insensitive: each call site passes its own event, the id and ITS OWN channel literal.
  const callRe = (ch) => new RegExp(`return\\s+openDownload\\(\\s*event\\s*,\\s*id\\s*,\\s*'${ch}'\\s*\\)`, 'g');
  assert.equal((src.match(callRe('open-downloaded-file')) || []).length, 1, 'the chrome channel calls it');
  assert.equal((src.match(callRe('internal-downloads-action')) || []).length, 1, 'the page action calls it');
  assert.equal((src.match(/\bopenDownload\(/g) || []).length, 3, 'definition + exactly the two callers');
  // neuter: a caller naming the wrong channel flips the pin
  const mut = src.replace(callRe('internal-downloads-action'), "return openDownload(event, id, 'x')");
  assert.notEqual(mut, src);
  assert.equal((mut.match(callRe('internal-downloads-action')) || []).length, 0);
});

test('registerDownloadIpc throws at registration without a revealGate', () => {
  for (const bad of [undefined, {}, { confirm: 1 }]) {
    assert.throws(() => {
      const h = makeHarness();
      // re-register with the bad dependency through the same harness plumbing
      registerDownloadIpc({
        ipcMain: { handle() {}, on() {} },
        gate: makeTestGate({ ipcMain: { handle() {}, on() {} }, registry: h }),
        revealGate: bad
      });
    }, /registerDownloadIpc: revealGate is required/);
  }
});

// ---- Mission 24 F2 leg `open-download-ruling`: the REAL handlers, a REAL gate -----------------------------

const ADMIN_PAGE = { id: 31 };
function gatedHarness(extra = {}) {
  // sender 31 is the internal downloads page's guest tab (in front); the chrome sender is h.chromeSender.
  const rg = makeTestRevealGate({ admin: true, ...extra });
  const h = makeHarness({ rg });
  h.setActiveTab(null);
  return { h, rg };
}
const chromeEvent = (h) => ({
  sender: Object.assign(h.chromeSender, { id: 42, mainFrame: { frameTreeNodeId: 1 } }),
  senderFrame: { frameTreeNodeId: 1, origin: 'file://' }
});

test('open-downloaded-file from the chrome: one dialog; Cancel never opens, Open opens once', async () => {
  const { h, rg } = gatedHarness();
  const p = h.handlers.get('open-downloaded-file')(chromeEvent(h), 1);
  await new Promise((r) => setImmediate(r));
  assert.equal(rg.dialogs.length, 1);
  assert.match(rg.dialogs[0].options.message, /Open the downloaded file "file"\?/);
  rg.dialogs[0].answer(0);
  assert.deepEqual(await p, { ok: false, refused: 'not-confirmed' });
  assert.deepEqual(h.events, []);
  const p2 = h.handlers.get('open-downloaded-file')(chromeEvent(h), 1);
  await new Promise((r) => setImmediate(r));
  rg.dialogs[1].answer(1);
  assert.deepEqual(await p2, { ok: true, error: undefined });
  assert.deepEqual(h.events, [['open', '/trusted/file']]);
});

test('internal-downloads-action open: one dialog; Cancel never opens, Open opens once', async () => {
  const { h, rg } = gatedHarness();
  const ev = rg.event(ADMIN_PAGE.id);
  const run = () => h.internal.get('internal-downloads-action')(ev, { id: 1, action: 'open' });
  const p = run();
  await new Promise((r) => setImmediate(r));
  assert.equal(rg.dialogs.length, 1);
  rg.dialogs[0].answer(0);
  assert.deepEqual(await p, { ok: false, refused: 'not-confirmed' });
  assert.deepEqual(h.events, []);
  const p2 = run();
  await new Promise((r) => setImmediate(r));
  rg.dialogs[1].answer(1);
  assert.deepEqual(await p2, { ok: true, error: undefined });
  assert.deepEqual(h.events, [['open', '/trusted/file']]);
});

test("with the gate not applying both channels raise no dialog and return today's reply", async () => {
  const rg = makeTestRevealGate();
  const h = makeHarness({ rg });
  assert.deepEqual(await h.handlers.get('open-downloaded-file')(chromeEvent(h), 1), { ok: true, error: undefined });
  assert.deepEqual(await h.internal.get('internal-downloads-action')(rg.event(31), { id: 1, action: 'open' }), {
    ok: true,
    error: undefined
  });
  assert.equal(rg.dialogs.length, 0);
  assert.equal(h.events.filter((e) => e[0] === 'open').length, 2);
});

test("no dialog and today's { ok: false } for an unknown, incomplete or path-less record, even with the gate applying", async () => {
  const { h, rg } = gatedHarness();
  for (const id of [999, 2, 3]) {
    assert.deepEqual(await h.handlers.get('open-downloaded-file')(chromeEvent(h), id), { ok: false });
  }
  assert.equal(rg.dialogs.length, 0);
  assert.deepEqual(h.events, []);
});

test('a record removed while the dialog is up is not opened after Open', async () => {
  const { h, rg } = gatedHarness();
  const p = h.handlers.get('open-downloaded-file')(chromeEvent(h), 1);
  await new Promise((r) => setImmediate(r));
  const i = h.manager.listAll().findIndex((r) => r.id === 1);
  assert.ok(i >= 0);
  h.manager.listAll = () => [];
  rg.dialogs[0].answer(1);
  assert.deepEqual(await p, { ok: false });
  assert.deepEqual(h.events, []);
});

test('a busy gate answers refused with busy: true and opens nothing; the request carries no grant', async () => {
  const { h, rg } = gatedHarness({ sameWindow: true });
  const first = h.handlers.get('open-downloaded-file')(chromeEvent(h), 1);
  await new Promise((r) => setImmediate(r));
  const second = await h.handlers.get('open-downloaded-file')(chromeEvent(h), 1);
  assert.deepEqual(second, { ok: false, refused: 'not-confirmed', busy: true });
  rg.dialogs[0].answer(1);
  await first;
  // confirmed once, asks again: no grant was stored
  const third = h.handlers.get('open-downloaded-file')(chromeEvent(h), 1);
  await new Promise((r) => setImmediate(r));
  assert.equal(rg.dialogs.length, 2);
  rg.dialogs[1].answer(0);
  await third;
});

test('main.js wires the owning-jar facts into the downloads registrar and the partition write into tab creation', () => {
  const src = fsReal.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.js'), 'utf8');
  const downloads = /registerDownloadIpc\(\{[\s\S]*?\n\}\);/.exec(src);
  assert.ok(downloads, 'registerDownloadIpc call found');
  for (const dep of ['sessionFromPartition', 'getJars', 'partitionFromStoragePath', 'isPartitionLive']) {
    assert.match(downloads[0], new RegExp(`\\b${dep}\\b`), dep);
  }
  assert.ok(!/getChromeContents/.test(downloads[0]), 'no chrome accessor is handed to the downloads registrar');
  const tabs = /registerTabIpc\(\{[\s\S]*?\n\}\);/.exec(src);
  assert.ok(tabs && /\bnoteSessionPartition\b/.test(tabs[0]), 'registerTabIpc receives noteSessionPartition');
});

test('uniquePath de-duplicates through dedupedName: a 180-byte name that already exists stays within 180 bytes and keeps its extension', () => {
  const { sanitizeFilename } = require('../../src/main/download-path');
  const name = `${'a'.repeat(176)}.mp4`;
  assert.equal(Buffer.byteLength(name), 180);
  const taken = new Set([path.join('/downloads', name)]);
  const h = makeHarness({
    sanitizeFilename,
    fs: { existsSync: (p) => taken.has(p) }
  });
  const sess = fakeSession();
  h.wireDownloadHandler(sess);
  const calls = [];
  const item = {
    getURL: () => 'https://example.com/x',
    getFilename: () => name,
    setSavePath: (p) => calls.push(p),
    on() {},
    once() {}
  };
  sess.listeners.get('will-download')({}, item, { id: 77 });
  assert.equal(calls.length, 1);
  const base = path.basename(calls[0]);
  assert.notEqual(base, name, 'a different name was chosen');
  assert.ok(Buffer.byteLength(base) <= 180, `basename is ${Buffer.byteLength(base)} bytes`);
  assert.ok(base.endsWith(' (1).mp4'), base);
});

// ---- Mission 26 Flight 1 (leg `pdf-links-open`): the download policy at `will-download` ------------------------

const { createDownloadMarkers } = require('../../src/main/download-markers');
const { isSafeTabUrl: realIsSafeTabUrl } = require('../../src/shared/url-safety');

const POLICY_ORIGIN = 'http://127.0.0.1:48311';
const POLICY_PAGE = `${POLICY_ORIGIN}/pdf-links.html`;

/** A registrar wired with the policy deps and a REAL marker store; records every observable side effect. */
function policyHarness(over = {}) {
  const effects = [];
  const traces = [];
  const markers = over.downloadMarkers === null ? undefined : createDownloadMarkers({ now: () => 1000 });
  const ipcMain = { handle() {}, on() {} };
  const registry = { getWindowForChrome: () => null, getWindowForGuest: () => null, getLastFocused: () => null };
  const manager = {
    listAll: () => [],
    register: (record) => {
      effects.push(['register', record]);
      return 1;
    },
    update() {},
    finalize() {}
  };
  const { wireDownloadHandler } = registerDownloadIpc({
    ipcMain,
    gate: makeTestGate({ ipcMain, registry }),
    registry,
    getTabContents: () => null,
    path,
    fs: { existsSync: () => false },
    sanitizeFilename: (n) => n,
    isWithinDir: () => true,
    dialog: {},
    shell: {},
    getDownloadsPath: () => '/downloads',
    getDownloadsManager: () => manager,
    buildRegisterRecord: () => ({}),
    buildProgressPayload: () => ({}),
    buildDonePayload: () => ({}),
    broadcast: (channel) => effects.push(['broadcast', channel]),
    registerInternalHandler() {},
    sessionFromPartition: () => ({}),
    getJars: () => [],
    partitionFromStoragePath,
    isPartitionLive: () => false,
    revealGate: makeTestRevealGate().gate,
    ...(over.noWebPredicate ? {} : { isWebGuestWcId: over.isWebGuestWcId || ((id) => id === 5) }),
    ...(markers ? { downloadMarkers: markers } : {}),
    ...('isSafeTabUrl' in over
      ? over.isSafeTabUrl
        ? { isSafeTabUrl: over.isSafeTabUrl }
        : {}
      : { isSafeTabUrl: realIsSafeTabUrl }),
    pageOpenStampOf: over.pageOpenStampOf || (() => null),
    trace: (line) => traces.push(line),
    now: () => 1000,
    logger: { warn: (...args) => effects.push(['warn', ...args]) }
  });
  const sess = fakeSession();
  wireDownloadHandler(sess);
  return { sess, effects, traces, markers };
}

function policyContents(over = {}) {
  const loads = [];
  const contents = {
    id: 5,
    getURL: () => POLICY_PAGE,
    isDestroyed: () => false,
    loadURL: (url, options) => {
      loads.push([url, options]);
      return Promise.resolve();
    },
    ...over
  };
  return { contents, loads };
}

function policyItem(over = {}) {
  const url = over.url || `${POLICY_ORIGIN}/doc-cookie.pdf`;
  const effects = over.effects || [];
  return {
    getURL: () => url,
    getURLChain: () => over.chain || [url],
    getFilename: () => over.filename || 'doc-cookie.pdf',
    getMimeType: () => over.mime || 'application/pdf',
    getContentDisposition: () => 'attachment; filename="doc-cookie.pdf"',
    hasUserGesture: () => (over.gesture === undefined ? true : over.gesture),
    getInitiatorOrigin: () => (over.initiator === undefined ? POLICY_ORIGIN : over.initiator),
    setSavePath: (p) => effects.push(['setSavePath', p]),
    on() {},
    once() {},
    ...(over.methods || {})
  };
}

function policyEvent() {
  const calls = [];
  return { calls, preventDefault: () => calls.push('preventDefault') };
}

const drainImmediate = () => new Promise((resolve) => setImmediate(resolve));

test('policy: block -> preventDefault, no setSavePath, no register, no broadcast', () => {
  const h = policyHarness();
  const { contents } = policyContents();
  const event = policyEvent();
  h.sess.listeners.get('will-download')(event, policyItem({ effects: h.effects, gesture: false }), contents);
  assert.deepEqual(event.calls, ['preventDefault']);
  assert.deepEqual(h.effects, []);
  assert.deepEqual(h.traces, ['[download] decision=block reason=no-click-page']);
});

test('policy: divert -> preventDefault, no register, loadURL on the SAME contents with chain[0] and the page as referrer, deferred', async () => {
  const h = policyHarness();
  const { contents, loads } = policyContents();
  const event = policyEvent();
  h.sess.listeners.get('will-download')(event, policyItem({ effects: h.effects }), contents);
  assert.deepEqual(event.calls, ['preventDefault']);
  assert.deepEqual(h.effects, []);
  assert.deepEqual(loads, [], 'not called synchronously inside the will-download handler');
  await drainImmediate();
  assert.deepEqual(loads, [[`${POLICY_ORIGIN}/doc-cookie.pdf`, { httpReferrer: POLICY_PAGE }]]);
  assert.equal(h.markers.wasDiverted(5, `${POLICY_ORIGIN}/doc-cookie.pdf`), true, 'loop guard recorded');
  assert.deepEqual(h.traces, ['[download] decision=divert reason=pdf-link']);
});

test('policy: a diverted download that arrives again within 30 s saves (loop guard)', async () => {
  const h = policyHarness();
  const { contents, loads } = policyContents();
  h.sess.listeners.get('will-download')(policyEvent(), policyItem({ effects: h.effects }), contents);
  await drainImmediate();
  const event = policyEvent();
  h.sess.listeners.get('will-download')(event, policyItem({ effects: h.effects }), contents);
  await drainImmediate();
  assert.equal(loads.length, 1);
  assert.deepEqual(event.calls, []);
  assert.ok(
    h.effects.some((e) => e[0] === 'setSavePath'),
    'saved'
  );
  assert.deepEqual(h.traces.at(-1), '[download] decision=save reason=loop-guard');
});

test('policy: divert is refused (the download SAVES) when isSafeTabUrl rejects or is absent', async () => {
  for (const isSafeTabUrl of [() => false, null]) {
    const h = policyHarness({ isSafeTabUrl });
    const { contents, loads } = policyContents();
    const event = policyEvent();
    h.sess.listeners.get('will-download')(event, policyItem({ effects: h.effects }), contents);
    await drainImmediate();
    assert.deepEqual(event.calls, [], 'not cancelled');
    assert.deepEqual(loads, []);
    assert.ok(h.effects.some((e) => e[0] === 'setSavePath'));
    assert.deepEqual(h.traces, ['[download] decision=save reason=not-http']);
  }
});

test('policy: the deferred loadURL re-checks isSafeTabUrl and a destroyed contents', async () => {
  let safe = true;
  const h = policyHarness({ isSafeTabUrl: () => safe });
  const { contents, loads } = policyContents();
  h.sess.listeners.get('will-download')(policyEvent(), policyItem({ effects: h.effects }), contents);
  safe = false;
  await drainImmediate();
  assert.deepEqual(loads, [], 'the address went unsafe before the deferred load');
  const h2 = policyHarness();
  let destroyed = false;
  const second = policyContents({ isDestroyed: () => destroyed });
  h2.sess.listeners.get('will-download')(policyEvent(), policyItem({ effects: h2.effects }), second.contents);
  destroyed = true;
  await drainImmediate();
  assert.deepEqual(second.loads, []);
});

test('policy: a diverted load that rejects is logged, never thrown', async () => {
  const h = policyHarness();
  const { contents } = policyContents({ loadURL: () => Promise.reject(new Error('ERR_ABORTED')) });
  h.sess.listeners.get('will-download')(policyEvent(), policyItem({ effects: h.effects }), contents);
  await drainImmediate();
  await drainImmediate();
  assert.ok(h.effects.some((e) => e[0] === 'warn'));
});

test("policy: save -> today's path unchanged (setSavePath, register), no preventDefault", () => {
  const h = policyHarness();
  const { contents } = policyContents();
  const event = policyEvent();
  const item = policyItem({
    effects: h.effects,
    url: `${POLICY_ORIGIN}/file.txt`,
    filename: 'file.txt',
    mime: 'text/plain'
  });
  h.sess.listeners.get('will-download')(event, item, contents);
  assert.deepEqual(event.calls, []);
  assert.deepEqual(
    h.effects.map((e) => e[0]),
    ['setSavePath', 'register']
  );
  assert.deepEqual(h.traces, ['[download] decision=save reason=not-pdf']);
});

test('policy: null contents (Retry, installer) and a non-web-guest contents save with no policy facts read', () => {
  const h = policyHarness();
  const reads = [];
  const spy = (name, value) => () => {
    reads.push(name);
    return value;
  };
  const item = policyItem({
    effects: h.effects,
    methods: {
      hasUserGesture: spy('gesture', false),
      getInitiatorOrigin: spy('initiator', ORIGIN_EMPTY()),
      getMimeType: spy('mime', 'application/pdf')
    }
  });
  h.sess.listeners.get('will-download')(policyEvent(), item, null);
  h.sess.listeners.get('will-download')(policyEvent(), item, { id: 77, getURL: () => POLICY_PAGE });
  assert.deepEqual(reads, [], 'rules 1-2 decide before any other fact is read');
  assert.deepEqual(h.traces, [
    '[download] decision=save reason=not-web-guest',
    '[download] decision=save reason=not-web-guest'
  ]);
  assert.equal(h.effects.filter((e) => e[0] === 'register').length, 2);
});
function ORIGIN_EMPTY() {
  return '';
}

test('policy: a pending media-panel record wins over a block (rule 1)', async () => {
  const h = policyHarness();
  // reach the media path through the real handlers is covered above; here the pending map is fed by the real registrar
  const fresh = (() => {
    const handlers = new Map();
    const ipcMain = { handle: (c, f) => handlers.set(c, f), on() {} };
    const chromeSender = {};
    const downloader = { id: 5, downloadURL() {} };
    const windowRecord = { activeTabWcId: 5, win: { id: 1 }, chromeView: { webContents: downloader } };
    const registry = {
      getWindowForChrome: (s) => (s === chromeSender ? windowRecord : null),
      getWindowForGuest: (id) => (id === 5 ? windowRecord : null),
      getLastFocused: () => null
    };
    const effects = [];
    const traces = [];
    const { wireDownloadHandler } = registerDownloadIpc({
      ipcMain,
      gate: makeTestGate({ ipcMain, registry }),
      registry,
      getTabContents: (id) => (id === 5 ? downloader : null),
      path,
      fs: { existsSync: () => false },
      sanitizeFilename: (n) => n,
      isWithinDir: () => true,
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['/approved'] }) },
      shell: {},
      getDownloadsPath: () => '/downloads',
      getDownloadsManager: () => ({ register: () => 1, update() {}, finalize() {}, listAll: () => [] }),
      buildRegisterRecord: () => ({}),
      buildProgressPayload: () => ({}),
      buildDonePayload: () => ({}),
      broadcast() {},
      registerInternalHandler() {},
      sessionFromPartition: () => ({}),
      getJars: () => [],
      partitionFromStoragePath,
      isPartitionLive: () => false,
      revealGate: makeTestRevealGate().gate,
      isWebGuestWcId: (id) => id === 5,
      downloadMarkers: createDownloadMarkers({ now: () => 1000 }),
      isSafeTabUrl: realIsSafeTabUrl,
      trace: (line) => traces.push(line),
      now: () => 1000,
      logger: console
    });
    return { handlers, chromeSender, wireDownloadHandler, effects, traces };
  })();
  void h;
  const sess = fakeSession();
  fresh.wireDownloadHandler(sess);
  const url = `${POLICY_ORIGIN}/doc-attachment.pdf`;
  const res = await fresh.handlers.get('download-media')(eventFrom(fresh.chromeSender), { webContentsId: 5, url });
  assert.deepEqual(res, { ok: true });
  const event = policyEvent();
  sess.listeners.get('will-download')(
    event,
    policyItem({ effects: fresh.effects, url, gesture: false, initiator: POLICY_ORIGIN }),
    policyContents().contents
  );
  assert.deepEqual(event.calls, []);
  assert.ok(
    fresh.effects.some((e) => e[0] === 'setSavePath') ||
      fresh.traces[0] === '[download] decision=save reason=pending-media'
  );
  assert.deepEqual(fresh.traces, ['[download] decision=save reason=pending-media']);
});

test('policy: a left-as-download mark (keyed on the FINAL hop) saves a clicked framed/POST attachment and is spent', () => {
  const h = policyHarness();
  const { contents } = policyContents();
  const finalUrl = `${POLICY_ORIGIN}/doc-attachment.pdf`;
  h.markers.markLeftAsDownload(5, finalUrl);
  const item = policyItem({
    effects: h.effects,
    url: finalUrl,
    chain: [`${POLICY_ORIGIN}/redirect-302?to=/doc-attachment.pdf`, finalUrl]
  });
  h.sess.listeners.get('will-download')(policyEvent(), item, contents);
  assert.deepEqual(h.traces, ['[download] decision=save reason=left-as-download']);
  assert.equal(h.markers.hasLeftAsDownload(5, finalUrl), false, 'consumed');
  // a block does not spend it
  h.markers.markLeftAsDownload(5, finalUrl);
  h.sess.listeners.get('will-download')(
    policyEvent(),
    policyItem({ effects: h.effects, url: finalUrl, gesture: false }),
    contents
  );
  assert.equal(h.markers.hasLeftAsDownload(5, finalUrl), true);
});

test('policy: an operator-navigation mark lets an empty-initiator load save and is spent; none blocks it (DD16)', () => {
  const h = policyHarness();
  const { contents } = policyContents();
  const txt = {
    effects: h.effects,
    url: `${POLICY_ORIGIN}/file.txt`,
    filename: 'file.txt',
    mime: 'text/plain',
    gesture: false,
    initiator: ''
  };
  const blocked = policyEvent();
  h.sess.listeners.get('will-download')(blocked, policyItem(txt), contents);
  assert.deepEqual(blocked.calls, ['preventDefault']);
  h.markers.markOperatorNavigation(5);
  const saved = policyEvent();
  h.sess.listeners.get('will-download')(saved, policyItem(txt), contents);
  assert.deepEqual(saved.calls, []);
  assert.equal(h.markers.hasOperatorNavigation(5), false, 'spent');
  assert.deepEqual(h.traces, [
    '[download] decision=block reason=no-click-unmarked-load',
    '[download] decision=save reason=not-pdf'
  ]);
});

test('policy: a tab or popup a page opened without a click (stamp unclicked) blocks; a clicked stamp saves (DD14)', () => {
  const txt = {
    url: `${POLICY_ORIGIN}/file.txt`,
    filename: 'file.txt',
    mime: 'text/plain',
    gesture: false,
    initiator: ''
  };
  for (const [stamp, verdict] of [
    [{ clicked: false }, 'block'],
    [{ clicked: true }, 'save'],
    [null, 'save']
  ]) {
    const h = policyHarness({ pageOpenStampOf: (id) => (id === 5 ? stamp : null) });
    const { contents } = policyContents({ getURL: () => '' });
    const event = policyEvent();
    h.sess.listeners.get('will-download')(event, policyItem({ ...txt, effects: h.effects }), contents);
    assert.equal(event.calls.length === 1 ? 'block' : 'save', verdict, JSON.stringify(stamp));
  }
});

test('policy: accessors that throw or are missing read "unknown" - the download saves, never blocks or diverts', () => {
  for (const methods of [
    {
      hasUserGesture: () => {
        throw new Error('x');
      }
    },
    { hasUserGesture: undefined },
    {
      getInitiatorOrigin: () => {
        throw new Error('x');
      },
      hasUserGesture: () => false
    },
    {
      getMimeType: () => {
        throw new Error('x');
      }
    }
  ]) {
    const h = policyHarness();
    const { contents, loads } = policyContents();
    const event = policyEvent();
    h.sess.listeners.get('will-download')(event, policyItem({ effects: h.effects, methods }), contents);
    assert.deepEqual(event.calls, [], JSON.stringify(Object.keys(methods)));
    assert.deepEqual(loads, []);
    assert.ok(h.effects.some((e) => e[0] === 'setSavePath'));
  }
});

test('policy: an event with no preventDefault function (the existing tests pass {}) never throws on a block', () => {
  const h = policyHarness();
  const { contents } = policyContents();
  assert.doesNotThrow(() =>
    h.sess.listeners.get('will-download')({}, policyItem({ effects: h.effects, gesture: false }), contents)
  );
  assert.deepEqual(h.effects, []);
});

test('policy: without isWebGuestWcId OR the marker store every download saves (fail closed to today)', () => {
  for (const over of [{ noWebPredicate: true }, { downloadMarkers: null }]) {
    const h = policyHarness(over);
    const { contents } = policyContents();
    const event = policyEvent();
    h.sess.listeners.get('will-download')(event, policyItem({ effects: h.effects, gesture: false }), contents);
    assert.deepEqual(event.calls, []);
    assert.ok(h.effects.some((e) => e[0] === 'setSavePath'));
    assert.deepEqual(h.traces, ['[download] decision=save reason=not-web-guest']);
  }
});

test('policy: a throwing predicate or a throwing trace sink never changes what a download does', () => {
  const h = policyHarness({
    isWebGuestWcId: () => {
      throw new Error('boom');
    }
  });
  const event = policyEvent();
  h.sess.listeners.get('will-download')(
    event,
    policyItem({ effects: h.effects, gesture: false }),
    policyContents().contents
  );
  assert.deepEqual(event.calls, []);
  assert.deepEqual(h.traces, ['[download] decision=save reason=decision-fault']);
});

test('trace: exactly one line per will-download, only the decision and a reason code - never the address, name, type or origin', () => {
  const h = policyHarness();
  const { contents } = policyContents();
  for (const gesture of [true, false]) {
    h.sess.listeners.get('will-download')(policyEvent(), policyItem({ effects: h.effects, gesture }), contents);
  }
  assert.equal(h.traces.length, 2);
  for (const line of h.traces) {
    assert.match(line, /^\[download\] decision=(save|block|divert) reason=[a-z0-9-]+$/);
    for (const secret of ['127.0.0.1', 'doc-cookie', 'application/pdf', 'http'])
      assert.equal(line.includes(secret), false);
  }
});

test('trace: the default trace is silent (no output when GOLDFINCH_DOWNLOAD_TRACE is off)', () => {
  const src = fsReal.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.js'), 'utf8');
  assert.match(
    src,
    /process\.env\.GOLDFINCH_DOWNLOAD_TRACE === '1' \? \(line\) => console\.log\(line\) : \(\) => \{\}/
  );
});

test('source pin: the diverted loadURL( is reached only after an isSafeTabUrl( check', () => {
  const src = fsReal.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'register-download-ipc.js'), 'utf8');
  const fn = /function divertToTab\([\s\S]*?\n {2}}\n/.exec(src);
  assert.ok(fn, 'divertToTab found');
  const body = fn[0];
  const load = body.search(/contents\.loadURL\(/);
  const check = body.search(/isSafeTabUrl\(chain0\)/);
  assert.ok(check >= 0 && load >= 0 && check < load, 'isSafeTabUrl check precedes the loadURL');
  // a wrap-insensitive neuter: delete the check and the pin must fail
  const mutated = src.replace(/\|\|\s*typeof isSafeTabUrl !== 'function'\s*\|\|\s*isSafeTabUrl\(chain0\) !== true/, '');
  assert.notEqual(mutated, src, 'the neuter applied');
  const mutatedFn = /function divertToTab\([\s\S]*?\n {2}}\n/.exec(mutated)[0];
  assert.equal(/isSafeTabUrl\(chain0\)/.test(mutatedFn), false);
  // exactly one loadURL in the registrar, and it is that one
  assert.equal((src.match(/\.loadURL\(/g) || []).length, 1);
});

test('a download of a goldfinch-file address records and broadcasts the fixed string, never the token', async () => {
  const h = makeHarness({ realBuilders: true });
  const sess = fakeSession();
  h.wireDownloadHandler(sess);
  const token = 'ab'.repeat(24);
  const addr = `goldfinch-file://${token}/doc.pdf`;
  const handlers = {};
  const item = {
    getURL: () => addr,
    getURLChain: () => [addr],
    getFilename: () => 'doc.pdf',
    setSavePath() {},
    getSavePath: () => '/downloads/doc.pdf',
    getMimeType: () => 'application/pdf',
    getState: () => 'progressing',
    isPaused: () => false,
    getReceivedBytes: () => 1,
    getTotalBytes: () => 2,
    on: (name, fn) => (handlers[name] = fn),
    once: (name, fn) => (handlers[name] = fn)
  };
  sess.listeners.get('will-download')({}, item, { id: 9 });
  handlers.updated({}, 'progressing');
  handlers.done({}, 'completed');
  const rows = await h.internal.get('internal-downloads-list')({});
  const all = JSON.stringify([h.registerArgs, h.events, rows]);
  assert.doesNotMatch(all, new RegExp(token));
  assert.doesNotMatch(all, /ab{4}/);
  assert.equal(h.registerArgs[0].url, 'goldfinch-file:');
  const broadcasts = h.events.filter((e) => e[0] === 'broadcast');
  assert.equal(broadcasts.length, 2);
  for (const b of broadcasts) {
    assert.equal(b[2].url, 'goldfinch-file:');
    assert.equal(b[2].filename, 'doc.pdf');
  }
  const row = rows.find((r) => r.id >= 100);
  assert.equal(row.url, 'goldfinch-file:');
  assert.equal(row.filename, 'doc.pdf');
  // Retry for such a record is refused as an unsupported address.
  const plan = planRetry({ ...row, partition: 'burner:1' }, { isJarPartition: () => true, isBurnerLive: () => true });
  assert.equal(plan.ok, false);
  assert.equal(plan.reason, 'unsupported-url');
});
