'use strict';

// Unit tests for src/renderer/pages/settings-default-pdf-controller.js against a fake DOM.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const controllerUrl = pathToFileURL(
  path.join(__dirname, '../../src/renderer/pages/settings-default-pdf-controller.js')
).href;
const { defaultPdfViewerRowModel } = require('../../src/shared/default-pdf-viewer-row-model');

class El {
  constructor(id) {
    this.id = id;
    this.textContent = '';
    this.hidden = false;
    this.disabled = false;
    this.listeners = new Map();
    this.writes = 0;
  }
  addEventListener(t, fn) {
    this.listeners.set(t, fn);
  }
  fire(t) {
    this.listeners.get(t)?.({ type: t });
  }
}
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
};
const flush = () => new Promise((r) => setImmediate(r));
const IDS = ['default-pdf-status', 'default-pdf-failure', 'default-pdf-make-default'];
const status = (isDefault, platform = 'linux') => ({ supported: true, reason: null, isDefault, platform });

async function setup({ ids = IDS, bridge } = {}) {
  const { createDefaultPdfController } = await import(controllerUrl);
  const els = new Map(ids.map((i) => [i, new El(i)]));
  const docListeners = new Map();
  const document = {
    visibilityState: 'visible',
    getElementById: (i) => els.get(i) || null,
    addEventListener: (t, fn) => docListeners.set(t, fn)
  };
  createDefaultPdfController({ document, bridge, rowModel: defaultPdfViewerRowModel });
  return { els, document, docListeners };
}

function fakeBridge() {
  const gets = [];
  const makes = [];
  return {
    gets,
    makes,
    defaultPdfViewerGetStatus: () => {
      const d = deferred();
      gets.push(d);
      return d.promise;
    },
    defaultPdfViewerMakeDefault: () => {
      const d = deferred();
      makes.push(d);
      return d.promise;
    }
  };
}

test('a missing bridge, bridge method or element is a no-op', async () => {
  const a = await setup({ bridge: undefined });
  assert.equal(a.els.get('default-pdf-status').textContent, '');
  assert.equal(a.docListeners.size, 0);
  const b = await setup({ bridge: { defaultPdfViewerGetStatus: () => Promise.resolve() } });
  assert.equal(b.docListeners.size, 0);
  const br = fakeBridge();
  const c = await setup({ ids: IDS.slice(0, 2), bridge: br });
  assert.equal(br.gets.length, 0);
  assert.equal(c.docListeners.size, 0);
});

test('renders from the returned status; a dev status disables the button', async () => {
  const br = fakeBridge();
  const t = await setup({ bridge: br });
  const btn = t.els.get('default-pdf-make-default');
  assert.equal(t.els.get('default-pdf-status').textContent, "Couldn't read the PDF viewer setting.");
  assert.equal(btn.disabled, true);
  br.gets[0].resolve({ supported: false, reason: 'dev', isDefault: null, platform: 'linux' });
  await flush();
  assert.equal(t.els.get('default-pdf-status').textContent, 'Available in installed builds only.');
  assert.equal(btn.disabled, true);
});

test('click runs make-default once (no double call), shows busy, then renders the fresh status', async () => {
  const br = fakeBridge();
  const t = await setup({ bridge: br });
  br.gets[0].resolve(status(false));
  await flush();
  const btn = t.els.get('default-pdf-make-default');
  assert.equal(btn.hidden, false);
  btn.fire('click');
  btn.fire('click');
  assert.equal(br.makes.length, 1);
  assert.equal(btn.disabled, true);
  br.makes[0].resolve({ ok: true, status: status(true) });
  await flush();
  assert.equal(t.els.get('default-pdf-status').textContent, 'PDFs open in Goldfinch.');
  assert.equal(btn.hidden, true);
  assert.equal(t.els.get('default-pdf-failure').hidden, true);
});

test('a failed or rejected make-default shows the failure line', async () => {
  for (const settle of [(d) => d.resolve({ ok: false, status: status(false) }), (d) => d.reject(new Error('x'))]) {
    const br = fakeBridge();
    const t = await setup({ bridge: br });
    br.gets[0].resolve(status(false));
    await flush();
    t.els.get('default-pdf-make-default').fire('click');
    settle(br.makes[0]);
    await flush();
    assert.equal(t.els.get('default-pdf-failure').textContent, "Couldn't make Goldfinch the PDF viewer.");
    assert.equal(t.els.get('default-pdf-failure').hidden, false);
    assert.equal(t.els.get('default-pdf-make-default').disabled, false);
  }
});

test('refreshes coalesce while one is in flight, and refresh on visibilitychange to visible only', async () => {
  const br = fakeBridge();
  const t = await setup({ bridge: br });
  t.docListeners.get('visibilitychange')();
  assert.equal(br.gets.length, 1, 'coalesced');
  br.gets[0].resolve(status(false));
  await flush();
  t.document.visibilityState = 'hidden';
  t.docListeners.get('visibilitychange')();
  assert.equal(br.gets.length, 1);
  t.document.visibilityState = 'visible';
  t.docListeners.get('visibilitychange')();
  assert.equal(br.gets.length, 2);
  br.gets[1].resolve(status(true));
  await flush();
  assert.equal(t.els.get('default-pdf-status').textContent, 'PDFs open in Goldfinch.');
});

test('a get-status that resolves after a make-default started is dropped (issued counter)', async () => {
  const br = fakeBridge();
  const t = await setup({ bridge: br });
  t.els.get('default-pdf-make-default').fire('click');
  br.gets[0].resolve(status(true)); // stale: issued before the click
  await flush();
  assert.notEqual(t.els.get('default-pdf-status').textContent, 'PDFs open in Goldfinch.');
  br.makes[0].resolve({ ok: true, status: status(false) });
  await flush();
  assert.equal(t.els.get('default-pdf-status').textContent, 'PDFs open in another app.');
});

test('patch in place: an unchanged render writes no text', async () => {
  const br = fakeBridge();
  const t = await setup({ bridge: br });
  br.gets[0].resolve(status(false));
  await flush();
  const el = t.els.get('default-pdf-status');
  let sets = 0;
  let v = el.textContent;
  Object.defineProperty(el, 'textContent', {
    get: () => v,
    set: (x) => {
      v = x;
      sets++;
    }
  });
  t.docListeners.get('visibilitychange')();
  br.gets[1].resolve(status(false));
  await flush();
  assert.equal(sets, 0);
});
