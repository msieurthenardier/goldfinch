'use strict';

// Mission 27 F1 (leg `local-pdf-tab-extraction`): focused tests of the extracted module with fakes. The
// end-to-end tab-create / tab-navigate paths stay in register-tab-ipc.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLocalPdfTab } = require('../../src/main/local-pdf-tab');

const logger = { warn() {} };
const noOwn = () => null;

test('takeForCreate: refusals in order - missing deps, partition in use, no handle', () => {
  const calls = [];
  const store = { takeHandle: (h, w) => (calls.push(['take', h, w]), null) };
  const mk = (over) =>
    createLocalPdfTab({
      localPdfStore: store,
      makeLocalPdfHandler: () => {},
      isPartitionInUse: () => false,
      ownLocalPdfDocumentFor: noOwn,
      logger,
      ...over
    });
  assert.equal(
    mk({ localPdfStore: undefined }).takeForCreate({ localPdf: { handle: 'h' }, partition: 'p', winId: 1 }),
    null
  );
  assert.equal(
    mk({ makeLocalPdfHandler: undefined }).takeForCreate({ localPdf: { handle: 'h' }, partition: 'p', winId: 1 }),
    null
  );
  assert.equal(
    mk({ isPartitionInUse: undefined }).takeForCreate({ localPdf: { handle: 'h' }, partition: 'p', winId: 1 }),
    null
  );
  assert.equal(calls.length, 0);
  assert.equal(
    mk({ isPartitionInUse: () => true }).takeForCreate({ localPdf: { handle: 'h' }, partition: 'p', winId: 1 }),
    null
  );
  assert.equal(calls.length, 0, 'an in-use partition never reaches takeHandle');
  assert.equal(mk({}).takeForCreate({ localPdf: { handle: 'h' }, partition: 'p', winId: 7 }), null);
  assert.deepEqual(calls, [['take', 'h', 7]]);
});

function installFixture({ handled = false, bind = true, throwHandle = false } = {}) {
  const log = [];
  const store = {
    mintToken: () => 'tok',
    bind: () => bind,
    revoke: (t) => log.push(['revoke', t])
  };
  const wc = {
    id: 9,
    destroyed: false,
    isDestroyed() {
      return this.destroyed;
    },
    destroy() {
      this.destroyed = true;
    },
    session: {
      protocol: {
        isProtocolHandled: () => handled,
        handle: (scheme, h) => {
          if (throwHandle) throw new Error('boom');
          log.push(['handle', scheme, h]);
        }
      }
    }
  };
  const warns = [];
  const mod = createLocalPdfTab({
    localPdfStore: store,
    makeLocalPdfHandler: (p, id) => ({ p, id }),
    isPartitionInUse: () => false,
    ownLocalPdfDocumentFor: noOwn,
    logger: { warn: (...a) => warns.push(a) }
  });
  return { mod, wc, log, warns };
}
const FILE = { path: '/x/a b.pdf', fileName: 'a b.pdf', displayPath: '~/a b.pdf' };

test('installForView: installs the handler for this view and returns the entry', () => {
  const f = installFixture();
  const entry = f.mod.installForView({ webContents: f.wc }, FILE, 'burner:1');
  assert.deepEqual(entry, {
    displayPath: '~/a b.pdf',
    fileName: 'a b.pdf',
    token: 'tok',
    address: 'goldfinch-file://tok/a%20b.pdf'
  });
  assert.deepEqual(f.log, [['handle', 'goldfinch-file', { p: 'burner:1', id: 9 }]]);
});

test('installForView: every failure revokes the token, destroys the view and answers null', () => {
  for (const opts of [{ handled: true }, { bind: false }, { throwHandle: true }]) {
    const f = installFixture(opts);
    assert.equal(f.mod.installForView({ webContents: f.wc }, FILE, 'burner:1'), null);
    assert.ok(f.log.some((l) => l[0] === 'revoke'));
    assert.equal(f.wc.destroyed, true);
    assert.equal(f.warns.length, 1);
  }
});

test('rearmFor: no store, no seen set, or a shared partition re-arms nothing; a throwing entry is skipped', () => {
  const rearmed = [];
  const store = { rearm: (t, w) => rearmed.push([t, w]) };
  const entry = { partition: 'burner:1', localPdfSeen: new Map([['t', 'p']]) };
  const owner = { tabViews: new Map([[5, entry]]) };
  const mkWc = (urls) => ({
    navigationHistory: {
      getActiveIndex: () => 1,
      length: () => urls.length,
      getEntryAtIndex: (i) => {
        if (urls[i] === 'throw') throw new Error('x');
        return { url: urls[i] };
      }
    }
  });
  const mk = (over = {}) =>
    createLocalPdfTab({
      localPdfStore: store,
      makeLocalPdfHandler: () => {},
      isPartitionInUse: () => false,
      ownLocalPdfDocumentFor: (e, url) => (url && url.startsWith('goldfinch-file:') ? { token: url } : null),
      logger,
      ...over
    });
  createLocalPdfTab({ ownLocalPdfDocumentFor: noOwn, logger }).rearmFor(mkWc(['a']), 5, owner, 0);
  mk({ isPartitionInUse: () => true }).rearmFor(mkWc(['goldfinch-file:a', 'b']), 5, owner, 0);
  mk({ isPartitionInUse: undefined }).rearmFor(mkWc(['goldfinch-file:a', 'b']), 5, owner, 0);
  mk().rearmFor(mkWc(['x']), 6, owner, 0);
  assert.deepEqual(rearmed, []);
  // Back scans every entry below the active index; the throwing one is skipped, the rest still re-arm.
  mk().rearmFor(mkWc(['goldfinch-file:a', 'throw', 'c']), 5, { tabViews: new Map([[5, entry]]) }, -1);
  assert.deepEqual(rearmed, [['goldfinch-file:a', 5]]);
  // Forward scans every entry above; reload reads the current one only.
  rearmed.length = 0;
  mk().rearmFor(mkWc(['a', 'b', 'goldfinch-file:c', 'goldfinch-file:d']), 5, owner, 1);
  assert.deepEqual(rearmed, [
    ['goldfinch-file:c', 5],
    ['goldfinch-file:d', 5]
  ]);
  rearmed.length = 0;
  mk().rearmFor(mkWc(['goldfinch-file:a', 'goldfinch-file:b']), 5, owner, 0);
  assert.deepEqual(rearmed, [['goldfinch-file:b', 5]]);
});
