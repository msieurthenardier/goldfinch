'use strict';

// Mission 25 F1 leg 2 (AC8): the vault-stepup sheet's modes, executed for real. The sheet script
// (src/renderer/menu-overlay.js) is a browser module, so this loads the REAL vault-stepup block of
// that file (from `const vaultStepup = buildVaultStepupCard(document);` to the next template banner)
// into a function with fakes for its few free names, then drives renderStepup / onOpen / the submit
// path through the card's own listeners. Nothing here re-implements the mode logic.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDocument } = require('./helpers/jars-page-dom');
const { buildVaultStepupCard } = require('../../src/shared/vault-stepup-template.js');

const SRC = fs.readFileSync(path.join(__dirname, '../../src/renderer/menu-overlay.js'), 'utf8');
const START = 'const vaultStepup = buildVaultStepupCard(document);';
const END = '/* -------------------------------------------- template: vault-accesskey-show */';

function load() {
  const i = SRC.indexOf(START);
  const j = SRC.indexOf(END);
  assert.ok(i > 0 && j > i, 'the vault-stepup block is found in menu-overlay.js');
  const body = SRC.slice(i, j);
  const document = createDocument();
  const root = document.createElement('div');
  const calls = [];
  const resolvers = {};
  const mk = (name) => (payload) => {
    calls.push([name, payload && { token: payload.token, secret: Array.from(payload.secret || []) }]);
    return Promise.resolve(resolvers[name] || { ok: true });
  };
  const window = {
    menuOverlay: {
      stepupMint: mk('stepupMint'),
      rotateRecovery: mk('rotateRecovery'),
      rotateAdminKey: mk('rotateAdminKey'),
      removeAdminKey: mk('removeAdminKey')
    }
  };
  const report = { sent: false, token: 7, lastStimulus: 'blur' };
  let entryCfg = null;
  let cycleCfg = null;
  const closed = [];
  const menuController = { close: (e) => closed.push(e) };
  const sheet = (cfg) => {
    entryCfg = cfg;
    return { cfg };
  };
  const attachModalCard = (cfg) => {
    cycleCfg = cfg;
  };
  const fn = new Function(
    'document',
    'root',
    'sheet',
    'report',
    'menuController',
    'attachModalCard',
    'window',
    'buildVaultStepupCard',
    'TextEncoder',
    `${body}\nreturn { vaultStepup, renderStepup, submitVaultStepup, getMode: () => vaultStepupMode };`
  );
  const api = fn(
    document,
    root,
    sheet,
    report,
    menuController,
    attachModalCard,
    window,
    buildVaultStepupCard,
    TextEncoder
  );
  return {
    ...api,
    calls,
    closed,
    resolvers,
    report,
    onOpen: () => entryCfg.onOpen(),
    getCycle: () => cycleCfg.getCycle()
  };
}

const type = (h, value) => {
  h.vaultStepup.input.value = value;
};
const enter = (h) => h.vaultStepup.input.dispatch('keydown', { key: 'Enter', preventDefault() {} });
const settle = () => new Promise((r) => setTimeout(r, 0));

test('each mode routes to its own channel with the typed secret', async () => {
  const cases = [
    [{ target: 'global' }, 'stepupMint'],
    [{ mode: 'rotate-recovery' }, 'rotateRecovery'],
    [{ mode: 'rotate-admin' }, 'rotateAdminKey'],
    [{ mode: 'remove-admin' }, 'removeAdminKey'],
    [{ mode: null, target: 'global' }, 'stepupMint']
  ];
  for (const [model, channel] of cases) {
    const h = load();
    h.renderStepup(model);
    h.onOpen();
    type(h, 'pw');
    h.vaultStepup.submit.dispatch('click');
    await settle();
    assert.deepEqual(
      h.calls.map((c) => c[0]),
      [channel],
      JSON.stringify(model)
    );
    assert.deepEqual(h.calls[0][1].secret, Array.from(Buffer.from('pw')));
  }
});

test('copy per mode: lede, submit label, wrong-password error', async () => {
  const expect = {
    'remove-admin': [
      'Removing your admin key needs a fresh master-password confirmation. Admin automation will stop working until you create a new one.',
      'Remove admin key',
      'Wrong master password. The admin key was not removed.'
    ],
    'rotate-admin': [
      'Making a new admin key needs a fresh master-password confirmation, even while the vault is unlocked. Any admin key you have now stops working.',
      'Make new admin key',
      'Wrong master password. No admin key was made.'
    ]
  };
  for (const [mode, [lede, label, err]] of Object.entries(expect)) {
    const h = load();
    h.renderStepup({ mode });
    h.onOpen();
    assert.equal(h.vaultStepup.lede.textContent, lede);
    assert.equal(h.vaultStepup.submit.textContent, label);
    h.resolvers[mode === 'remove-admin' ? 'removeAdminKey' : 'rotateAdminKey'] = { ok: false };
    type(h, 'wrong');
    h.vaultStepup.submit.dispatch('click');
    await settle();
    assert.equal(h.vaultStepup.error.textContent, err);
    assert.equal(h.closed.length, 0, 'a refusal keeps the sheet open');
  }
});

test('an unknown mode and every non-object model are REFUSED: disabled, explained, and nothing is invoked (Enter included)', async () => {
  const bad = [
    { mode: 'bogus' },
    { mode: '' },
    { mode: 5 },
    { mode: [] },
    { mode: {} },
    null,
    undefined,
    'mint',
    7,
    [],
    ['rotate-admin']
  ];
  for (const model of bad) {
    const h = load();
    h.renderStepup(model);
    assert.equal(h.getMode(), 'refused', JSON.stringify(model));
    h.onOpen();
    assert.equal(h.vaultStepup.input.disabled, true);
    assert.equal(h.vaultStepup.submit.disabled, true);
    assert.equal(h.vaultStepup.error.textContent, "This action isn't available.");
    assert.ok(h.vaultStepup.cancel.focused, 'focus goes to Cancel');
    type(h, 'pw');
    enter(h); // a disabled input never fires real key events; the handler is driven directly
    h.vaultStepup.submit.dispatch('click');
    await settle();
    assert.deepEqual(h.calls, [], `no channel for ${JSON.stringify(model)}`);
    assert.ok(!h.getCycle().includes(h.vaultStepup.input), 'Tab cycle skips the disabled input');
    assert.ok(!h.getCycle().includes(h.vaultStepup.submit));
    assert.ok(h.getCycle().includes(h.vaultStepup.cancel));
  }
});

test('Enter cannot mint: a refused sheet never reaches stepupMint, and a valid sheet Enter does submit', async () => {
  const h = load();
  h.renderStepup({ mode: 'mint-ish' });
  h.onOpen();
  type(h, 'pw');
  enter(h);
  await settle();
  assert.deepEqual(h.calls, []);
  const ok = load();
  ok.renderStepup({ mode: 'remove-admin' });
  ok.onOpen();
  type(ok, 'pw');
  enter(ok);
  await settle();
  assert.deepEqual(
    ok.calls.map((c) => c[0]),
    ['removeAdminKey']
  );
});

test('a refused open followed by a valid same-type replace leaves the sheet usable', async () => {
  const h = load();
  h.renderStepup({ mode: 'nope' });
  h.onOpen();
  assert.equal(h.vaultStepup.input.disabled, true);
  // same-type replace: renderStepup only (onOpen is skipped)
  h.renderStepup({ mode: 'rotate-admin' });
  assert.equal(h.vaultStepup.input.disabled, false);
  assert.equal(h.vaultStepup.submit.disabled, false);
  assert.equal(h.vaultStepup.error.textContent, '');
  assert.ok(h.getCycle().includes(h.vaultStepup.input));
  type(h, 'pw');
  h.vaultStepup.submit.dispatch('click');
  await settle();
  assert.deepEqual(
    h.calls.map((c) => c[0]),
    ['rotateAdminKey']
  );
});

test('a refused sheet has deliberate copy, hides the submit, and a valid replace restores it', () => {
  const h = load();
  h.renderStepup({ mode: 'nope' });
  assert.equal(
    h.vaultStepup.lede.textContent,
    "This request wasn't recognised, so nothing was changed. Close this and try again from the vault page."
  );
  assert.equal(h.vaultStepup.submit.classList.contains('hidden'), true);
  assert.equal(h.vaultStepup.submit.disabled, true);
  assert.notEqual(h.vaultStepup.submit.textContent, 'Unavailable');
  assert.notEqual(h.vaultStepup.lede.textContent, h.vaultStepup.error.textContent);
  h.renderStepup({ mode: 'rotate-admin' });
  assert.equal(h.vaultStepup.submit.classList.contains('hidden'), false);
  assert.equal(h.vaultStepup.submit.disabled, false);
  assert.equal(h.vaultStepup.submit.textContent, 'Make new admin key');
});

test('a refused sheet keeps its message through onOpen (which clears the error)', () => {
  const h = load();
  h.renderStepup({ mode: 'x' });
  h.vaultStepup.error.textContent = '';
  h.onOpen();
  assert.equal(h.vaultStepup.error.textContent, "This action isn't available.");
});

test("the step-up copy function and the typedefs name 'remove-admin' and 'refused'", () => {
  assert.match(SRC, /'mint' \| 'rotate-recovery' \| 'rotate-admin' \| 'remove-admin' \| 'refused'/);
  assert.match(SRC, /if \(mode === 'refused'\) return "This action isn't available\."/);
});
