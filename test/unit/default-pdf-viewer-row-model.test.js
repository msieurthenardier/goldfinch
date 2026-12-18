'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { defaultPdfViewerRowModel: model, COPY } = require('../../src/shared/default-pdf-viewer-row-model');
const { defaultBrowserRowModel } = require('../../src/shared/default-browser-row-model');

const sup = (platform, isDefault = null) => ({ supported: true, reason: null, isDefault, platform });

test('unsupported reasons', () => {
  for (const [reason, text] of [
    ['dev', 'Available in installed builds only.'],
    [
      'appimage',
      'The AppImage installs no desktop entry, so it cannot be set as the PDF viewer. Use the .deb package.'
    ],
    ['platform', 'Not supported on this platform.']
  ]) {
    const m = model({ status: { supported: false, reason, isDefault: null, platform: 'linux' } });
    assert.equal(m.text, text);
    assert.equal(m.buttonDisabled, true);
    assert.equal(m.failureText, '');
  }
});

test('linux: default hides the button; not default offers it; unknown says so', () => {
  const d = model({ status: sup('linux', true) });
  assert.equal(d.text, 'PDFs open in Goldfinch.');
  assert.equal(d.buttonHidden, true);
  const n = model({ status: sup('linux', false) });
  assert.equal(n.text, 'PDFs open in another app.');
  assert.equal(n.buttonHidden, false);
  assert.equal(n.buttonDisabled, false);
  const u = model({ status: sup('linux', null) });
  assert.equal(u.text, "Couldn't read the PDF viewer setting.");
  assert.equal(u.buttonHidden, false);
});

test('win32 and darwin', () => {
  const w = model({ status: sup('win32') });
  assert.equal(w.text, 'Choose Goldfinch for .pdf under Windows Default apps.');
  assert.equal(w.buttonLabel, 'Open Default apps');
  assert.equal(w.buttonHidden, false);
  const d = model({ status: sup('darwin') });
  assert.equal(d.text, 'In Finder, choose a PDF, then File › Get Info › Open with › Goldfinch › Change All.');
  assert.equal(d.buttonHidden, true);
});

test('failure line shows after a failed result, clears on success or default; busy disables', () => {
  assert.equal(model({ status: sup('linux', false), lastResult: { ok: false } }).failureText, COPY.failure);
  assert.equal(COPY.failure, "Couldn't make Goldfinch the PDF viewer.");
  assert.equal(model({ status: sup('linux', false), lastResult: { ok: true } }).failureText, '');
  assert.equal(model({ status: sup('linux', true), lastResult: { ok: false } }).failureText, COPY.failure);
  assert.equal(model({ status: sup('linux', false), inFlight: true }).buttonDisabled, true);
  assert.equal(model({ status: sup('win32'), lastResult: { ok: false } }).failureText, COPY.failure);
});

test('never throws on junk', () => {
  for (const input of [undefined, null, 5, 'x', {}, { status: null }, { status: 3 }, { status: { supported: true } }]) {
    const m = model(input);
    assert.equal(typeof m.text, 'string');
    assert.equal(m.buttonDisabled === true || m.buttonDisabled === false, true);
  }
  assert.equal(model({ status: { supported: true, platform: 'linux' } }).text, COPY.unknown);
  const evil = new Proxy(
    {},
    {
      get() {
        throw new Error('x');
      }
    }
  );
  assert.equal(model({ status: evil }).text, COPY.unknown);
});

test("drift guard: the win32 button label equals the browser row's", () => {
  const b = defaultBrowserRowModel({ status: sup('win32') });
  assert.equal(model({ status: sup('win32') }).buttonLabel, b.buttonLabel);
});
