'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { createLocalPdfStore } = require('../../src/main/local-pdf-store');
const { createLocalPdfHandler, parseRange, contentDisposition } = require('../../src/main/local-pdf-handler');

// Leg 1's fixture generator, run into a temp dir OUTSIDE the repo.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-local-pdf-'));
const gen = spawnSync(
  process.execPath,
  [path.join(__dirname, '..', '..', 'tests', 'behavior', 'fixtures', 'local-pdf', 'make-fixtures.mjs'), dir],
  { encoding: 'utf8' }
);
assert.equal(gen.status, 0, gen.stderr);
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const PART = 'burner:1';
const real = path.join(dir, 'real.pdf');
const realBytes = fs.readFileSync(real);

/** A recording wrapper around the real fs: every open descriptor must be closed. */
function recordingFs() {
  const open = new Set();
  const w = {
    constants: fs.constants,
    openSync: (p, f) => {
      const fd = fs.openSync(p, f);
      open.add(fd);
      return fd;
    },
    fstatSync: (fd) => fs.fstatSync(fd),
    readSync: (...a) => fs.readSync(...a),
    read: (...a) => fs.read(...a),
    closeSync: (fd) => {
      fs.closeSync(fd);
      open.delete(fd);
    }
  };
  return { fs: w, open };
}

function setup(file, name) {
  const store = createLocalPdfStore();
  const token = store.mintToken(file, name);
  store.bind(token, 1, PART);
  const rec = recordingFs();
  const handler = createLocalPdfHandler({ fs: rec.fs, store, partition: PART });
  const url = (n = name, t = token) => `goldfinch-file://${t}/${encodeURIComponent(n)}`;
  const get = (u, headers = {}) => handler(new Request(u, { headers }));
  return { store, token, handler, url, get, open: rec.open };
}

/** A cancel that lands while a read is in flight closes when that read settles: wait for it. */
async function settled(open) {
  for (let i = 0; i < 200 && open.size > 0; i++) await new Promise((r) => setTimeout(r, 5));
}

async function drain(res) {
  return Buffer.from(await res.arrayBuffer());
}

test('200: the whole file with the PDF headers, then no descriptor is left open', async () => {
  const h = setup(real, 'real.pdf');
  const res = await h.get(h.url());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.equal(res.headers.get('content-disposition'), 'inline; filename="real.pdf"');
  assert.equal(res.headers.get('content-length'), String(realBytes.length));
  assert.equal(res.headers.get('accept-ranges'), 'bytes');
  const body = await drain(res);
  assert.ok(body.equals(realBytes));
  assert.equal(h.open.size, 0, 'closed at the end');
});

test('a file larger than one chunk streams whole', async () => {
  const big = path.join(dir, 'big.pdf');
  const data = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300 * 1024, 0x61)]);
  fs.writeFileSync(big, data);
  const h = setup(big, 'big.pdf');
  const res = await h.get(h.url());
  assert.ok((await drain(res)).equals(data));
  assert.equal(h.open.size, 0);
});

test('Range: 206 with Content-Range; open-ended, suffix and clamped ranges; 416 when unsatisfiable', async () => {
  const h = setup(real, 'real.pdf');
  const size = realBytes.length;
  let res = await h.get(h.url(), { Range: 'bytes=0-9' });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), `bytes 0-9/${size}`);
  assert.equal(res.headers.get('content-length'), '10');
  assert.ok((await drain(res)).equals(realBytes.subarray(0, 10)));

  res = await h.get(h.url(), { Range: 'bytes=100-' });
  assert.equal(res.status, 206);
  assert.ok((await drain(res)).equals(realBytes.subarray(100)));

  res = await h.get(h.url(), { Range: 'bytes=-20' });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), `bytes ${size - 20}-${size - 1}/${size}`);
  assert.ok((await drain(res)).equals(realBytes.subarray(size - 20)));

  res = await h.get(h.url(), { Range: `bytes=5-${size + 1000}` });
  assert.equal(res.headers.get('content-range'), `bytes 5-${size - 1}/${size}`);
  await drain(res);

  for (const bad of [`bytes=${size}-`, `bytes=${size + 5}-${size + 9}`, 'bytes=9-3', 'bytes=-0']) {
    res = await h.get(h.url(), { Range: bad });
    assert.equal(res.status, 416, bad);
    assert.equal(res.headers.get('content-range'), `bytes */${size}`);
    assert.equal((await drain(res)).length, 0);
  }
  // a multi-range or another unit is served whole
  res = await h.get(h.url(), { Range: 'bytes=0-1,5-6' });
  assert.equal(res.status, 200);
  await drain(res);
  assert.equal(h.open.size, 0);
});

test('parseRange table', () => {
  assert.deepEqual(parseRange(null, 10), { kind: 'none' });
  assert.deepEqual(parseRange('bytes=2-4', 10), { kind: 'ok', start: 2, end: 4 });
  assert.deepEqual(parseRange('bytes=-3', 10), { kind: 'ok', start: 7, end: 9 });
  assert.deepEqual(parseRange('bytes=-30', 10), { kind: 'ok', start: 0, end: 9 });
  assert.deepEqual(parseRange('items=1-2', 10), { kind: 'none' });
});

test('cancelling the body closes the descriptor (mid-stream and before any read)', async () => {
  const big = path.join(dir, 'big2.pdf');
  fs.writeFileSync(big, Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2 * 1024 * 1024, 0x61)]));
  const h = setup(big, 'big2.pdf');
  const res = await h.get(h.url());
  assert.equal(h.open.size, 1, 'open while the body is unread');
  const reader = res.body.getReader();
  const first = await reader.read();
  assert.equal(first.done, false);
  await reader.cancel();
  await settled(h.open);
  assert.equal(h.open.size, 0, 'closed on cancel');

  const h2 = setup(big, 'big2.pdf');
  const res2 = await h2.get(h2.url());
  assert.equal(h2.open.size, 1);
  await res2.body.cancel();
  await settled(h2.open);
  assert.equal(h2.open.size, 0, 'closed on cancel before a read');
});

test('HEAD answers the headers with no body and closes the descriptor', async () => {
  const h = setup(real, 'real.pdf');
  const res = await h.handler(new Request(h.url(), { method: 'HEAD' }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-length'), String(realBytes.length));
  assert.equal((await drain(res)).length, 0);
  assert.equal(h.open.size, 0);
  const post = await h.handler(new Request(h.url(), { method: 'POST', body: 'x' }));
  assert.equal(post.status, 405);
});

async function assert404(res, why) {
  assert.equal(res.status, 404, why);
  assert.equal((await drain(res)).length, 0, `${why}: no body`);
}

test('404 with no body: wrong-case token, unknown token, wrong name, wrong scheme', async () => {
  const h = setup(real, 'real.pdf');
  await assert404(await h.get(h.url('real.pdf', h.token.toUpperCase())), 'wrong-case token');
  await assert404(await h.get(h.url('real.pdf', '0'.repeat(48))), 'unknown token');
  await assert404(await h.get(h.url('other.pdf')), 'a name that is not the token’s own');
  await assert404(await h.get(`goldfinch-file://${h.token}/`), 'no name');
  await assert404(await h.get(`https://${h.token}/real.pdf`), 'another scheme');
  await assert404(await h.get(`goldfinch-file://${h.token.slice(1)}/real.pdf`), 'a short token');
  assert.equal(h.open.size, 0);
});

test('404: a revoked token, a suspended one (until re-armed), and another partition’s handler', async () => {
  const h = setup(real, 'real.pdf');
  h.store.revoke(h.token);
  await assert404(await h.get(h.url()), 'revoked');

  const s = setup(real, 'real.pdf');
  s.store.suspend(s.token);
  await assert404(await s.get(s.url()), 'suspended');
  assert.equal(s.store.rearm(s.token, 1), true);
  assert.equal((await s.get(s.url())).status, 200, 're-armed serves again');

  const h2 = setup(real, 'real.pdf');
  const other = createLocalPdfHandler({ fs, store: h2.store, partition: 'burner:2' });
  await assert404(await other(new Request(h2.url())), 'another partition’s token');
});

test('404 with no file bytes: a directory, a FIFO, a missing file, fake.pdf, report.txt, a dangling link', async () => {
  const fifo = path.join(dir, 'pipe.pdf');
  execFileSync('mkfifo', [fifo]);
  for (const name of ['folder.pdf', 'pipe.pdf', 'nope.pdf', 'fake.pdf', 'report.txt', 'dangling.pdf']) {
    const h = setup(path.join(dir, name), name);
    await assert404(await h.get(h.url()), name);
    assert.equal(h.open.size, 0, `${name}: descriptor closed on the refusal`);
  }
});

test('a symlink to a regular PDF is served from its target', async () => {
  const h = setup(fs.realpathSync(path.join(dir, 'link.pdf')), 'link.pdf');
  const res = await h.get(h.url());
  assert.equal(res.status, 200);
  assert.ok((await drain(res)).equals(realBytes));
});

test('a file replaced after intake by a non-PDF is refused at serve time', async () => {
  const p = path.join(dir, 'swap.pdf');
  fs.writeFileSync(p, realBytes);
  const h = setup(p, 'swap.pdf');
  fs.writeFileSync(p, 'now text');
  await assert404(await h.get(h.url()), 'swapped');
  fs.writeFileSync(p, '%PDF'); // shorter than the magic
  await assert404(await h.get(h.url()), 'too short');
});

test('names: a space, non-ASCII and a quote travel as a header-safe value', async () => {
  const h = setup(path.join(dir, 'with space.pdf'), 'with space.pdf');
  assert.equal((await h.get(h.url())).status, 200);
  const n = setup(path.join(dir, 'naïve-ü.pdf'), 'naïve-ü.pdf');
  const res = await n.get(n.url());
  assert.equal(res.status, 200);
  assert.match(
    res.headers.get('content-disposition'),
    /^inline; filename="na_ve-_\.pdf"; filename\*=UTF-8''na%C3%AFve-%C3%BC\.pdf$/
  );
  assert.equal(contentDisposition('a"b\\c.pdf'), `inline; filename="a_b_c.pdf"; filename*=UTF-8''a%22b%5Cc.pdf`);
  await drain(res);
});

test('an fs that throws anywhere answers 404 and closes the descriptor', async () => {
  const store = createLocalPdfStore();
  const token = store.mintToken(real, 'real.pdf');
  store.bind(token, 1, PART);
  let closed = 0;
  const bad = {
    constants: fs.constants,
    openSync: () => 99,
    fstatSync: () => {
      throw new Error('boom');
    },
    readSync: () => 0,
    read: () => {},
    closeSync: () => {
      closed++;
    }
  };
  const handler = createLocalPdfHandler({ fs: bad, store, partition: PART });
  const res = await handler(new Request(`goldfinch-file://${token}/real.pdf`));
  assert.equal(res.status, 404);
  assert.equal(closed, 1);
});

test('serve-time refusal: another contents in the partition answers 404 with no body and opens nothing', async () => {
  const store = createLocalPdfStore();
  const token = store.mintToken(real, 'real.pdf');
  store.bind(token, 7, PART);
  const rec = recordingFs();
  let opens = 0;
  const countingFs = { ...rec.fs, openSync: (...a) => (opens++, rec.fs.openSync(...a)) };
  let crowded = true;
  const calls = [];
  const handler = createLocalPdfHandler({
    fs: countingFs,
    store,
    partition: PART,
    wcId: 7,
    isPartitionInUse: (p, o) => (calls.push([p, o]), crowded)
  });
  const url = `goldfinch-file://${token}/real.pdf`;
  const refused = await handler(new Request(url));
  assert.equal(refused.status, 404);
  assert.equal(await refused.text(), '');
  assert.equal(opens, 0, 'no fs call');
  assert.deepEqual(calls[0], [PART, { exceptWcId: 7 }]);
  crowded = false;
  const ok = await handler(new Request(url));
  assert.equal(ok.status, 200);
  await ok.arrayBuffer();
  // a wrong-shape or unknown token never asks the predicate
  calls.length = 0;
  await handler(new Request('goldfinch-file://abc/real.pdf'));
  await handler(new Request(`goldfinch-file://${'0'.repeat(48)}/real.pdf`));
  assert.deepEqual(calls, []);
  // a throwing predicate is a 404
  const thrower = createLocalPdfHandler({
    fs: countingFs,
    store,
    partition: PART,
    wcId: 7,
    isPartitionInUse: () => {
      throw new Error('x');
    }
  });
  assert.equal((await thrower(new Request(url))).status, 404);
});
