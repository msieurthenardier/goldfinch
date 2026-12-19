'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

async function load() {
  return import('../../src/renderer/chrome/external-urls-controller.js');
}

async function tick() {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
}

async function setup({ refuse = false } = {}) {
  const { createExternalUrlsController } = await load();
  let listener = null;
  let pdfListener = null;
  const calls = [];
  const warns = [];
  const controller = createExternalUrlsController({
    bridge: {
      onOpenExternalUrls: (cb) => {
        listener = cb;
      },
      onOpenLocalPdfs: (cb) => {
        pdfListener = cb;
      }
    },
    createTab: (...args) => {
      calls.push(args);
      return refuse ? null : {};
    },
    logger: { warn: (...a) => warns.push(a.join(' ')) }
  });
  return { controller, calls, warns, emit: (urls) => listener(urls), emitPdfs: (files) => pdfListener(files) };
}

test('subscribes at construction; arrivals before releaseBoot are held', async () => {
  const { calls, emit } = await setup();
  emit(['https://a.test/']);
  await tick();
  assert.equal(calls.length, 0);
});

test('held arrivals drain in arrival order after releaseBoot; later arrivals are immediate', async () => {
  const { controller, calls, emit } = await setup();
  emit(['https://a.test/']);
  emit(['https://b.test/']);
  controller.releaseBoot();
  await tick();
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['https://a.test/', 'https://b.test/'],
    'two separate arrivals both open (no collapse), in order'
  );
  emit(['https://c.test/']);
  await tick();
  assert.equal(calls.length, 3);
});

test('releaseBoot is idempotent', async () => {
  const { controller, calls, emit } = await setup();
  controller.releaseBoot();
  controller.releaseBoot();
  emit(['https://a.test/']);
  await tick();
  assert.equal(calls.length, 1);
});

test('N=1: createTab(url, null) with no opts; N=3: first two background, last activates', async () => {
  const one = await setup();
  one.controller.releaseBoot();
  one.emit(['https://a.test/']);
  await tick();
  assert.deepEqual(one.calls, [['https://a.test/', null]]);

  const three = await setup();
  three.controller.releaseBoot();
  three.emit(['https://a.test/', 'https://b.test/', 'https://c.test/']);
  await tick();
  assert.deepEqual(three.calls, [
    ['https://a.test/', null, { background: true }],
    ['https://b.test/', null, { background: true }],
    ['https://c.test/', null]
  ]);
});

test('never passes trusted or a container', async () => {
  const { controller, calls, emit } = await setup();
  controller.releaseBoot();
  emit(['https://a.test/', 'https://b.test/']);
  await tick();
  for (const [, container, opts] of calls) {
    assert.equal(container, null);
    assert.equal(opts !== undefined && 'trusted' in opts, false);
  }
});

test('ignores non-array / empty payloads and non-string entries', async () => {
  const { controller, calls, emit } = await setup();
  controller.releaseBoot();
  emit(undefined);
  emit(null);
  emit('https://a.test/');
  emit([]);
  emit({ urls: ['https://a.test/'] });
  emit([5, null]);
  await tick();
  assert.equal(calls.length, 0);
});

test('a throwing createTab does not stop the remaining URLs', async () => {
  const { createExternalUrlsController } = await load();
  let listener;
  const opened = [];
  const controller = createExternalUrlsController({
    bridge: {
      onOpenExternalUrls: (cb) => {
        listener = cb;
      }
    },
    createTab: (url) => {
      if (url.includes('bad')) throw new Error('boom');
      opened.push(url);
    },
    logger: { warn: () => {} }
  });
  controller.releaseBoot();
  listener(['https://bad.test/', 'https://ok.test/']);
  await tick();
  assert.deepEqual(opened, ['https://ok.test/']);
});

// ---- leg `local-pdf-chrome`: local PDFs ----

const pdf = (n) => ({ handle: `h${n}`, displayPath: `/docs/${n}.pdf`, fileName: `${n}.pdf` });

test('local PDFs are held behind the same barrier and open as createTab(null, null, { localPdf, background })', async () => {
  const { controller, calls, emitPdfs } = await setup();
  emitPdfs([pdf('a'), pdf('b'), pdf('c')]);
  await tick();
  assert.equal(calls.length, 0, 'held before releaseBoot');
  controller.releaseBoot();
  await tick();
  assert.deepEqual(calls, [
    [null, null, { localPdf: pdf('a'), background: true }],
    [null, null, { localPdf: pdf('b'), background: true }],
    [null, null, { localPdf: pdf('c'), background: false }]
  ]);
  for (const [url, container, opts] of calls) {
    assert.equal(url, null);
    assert.equal(container, null);
    assert.equal('trusted' in opts, false);
  }
});

test('background flags are per push; URLs and files mixed keep per-push order and never share a flag', async () => {
  const { controller, calls, emit, emitPdfs } = await setup();
  emit(['https://a.test/', 'https://b.test/']);
  emitPdfs([pdf('x'), pdf('y')]);
  emit(['https://c.test/']);
  controller.releaseBoot();
  await tick();
  assert.deepEqual(
    calls.map((c) => [c[0], c[2] && c[2].background]),
    [
      ['https://a.test/', true],
      ['https://b.test/', undefined],
      [null, true],
      [null, false],
      ['https://c.test/', undefined]
    ]
  );
});

test('malformed local PDF entries and payloads are dropped', async () => {
  const { controller, calls, emitPdfs } = await setup();
  controller.releaseBoot();
  emitPdfs(undefined);
  emitPdfs(null);
  emitPdfs('x');
  emitPdfs({ files: [pdf('a')] });
  emitPdfs([]);
  emitPdfs([
    null,
    5,
    'x',
    [],
    {},
    { handle: 1, displayPath: 'p', fileName: 'f' },
    { handle: 'h', displayPath: ['p'], fileName: 'f' },
    { handle: 'h', displayPath: 'p', fileName: {} },
    { handle: 'h', displayPath: 'p' }
  ]);
  await tick();
  assert.equal(calls.length, 0);
  emitPdfs([null, pdf('ok'), 5]);
  await tick();
  assert.deepEqual(
    calls,
    [[null, null, { localPdf: pdf('ok'), background: false }]],
    'only the valid one, and it is the last'
  );
});

test('a null (refused) createTab is logged as a count with no path, and the rest still open', async () => {
  const { controller, calls, warns, emitPdfs } = await setup({ refuse: true });
  controller.releaseBoot();
  emitPdfs([pdf('a'), pdf('b')]);
  await tick();
  assert.equal(calls.length, 2);
  assert.deepEqual(warns, ['[external-urls] 2 local PDF(s) refused']);
  assert.equal(warns.join('').includes('/docs'), false);
});

test('a bridge without onOpenLocalPdfs still works for URLs', async () => {
  const { createExternalUrlsController } = await load();
  let listener;
  const opened = [];
  const controller = createExternalUrlsController({
    bridge: { onOpenExternalUrls: (cb) => (listener = cb) },
    createTab: (u) => opened.push(u)
  });
  controller.releaseBoot();
  listener(['https://a.test/']);
  await tick();
  assert.deepEqual(opened, ['https://a.test/']);
});
