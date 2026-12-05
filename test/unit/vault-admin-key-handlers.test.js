'use strict';

// Integration tests for the M12 Flight 4 Leg 3 admin-key ROTATION sheet Buffer channel
// (register-overlay-ipc.js), driven with a fake ipcMain event + fake delegate. Mirrors the
// vault-rotate-recovery handler suite: verifies the Buffer hand-off + DUAL-zeroization (both
// the copied Buffer AND the incoming Uint8Array), the { ok } result, the sheet-close on
// success, the sender / token discipline, and the Leg-3 specifics:
//   - menu-overlay:vault-rotate-admin — single master-pw secret; on success drives
//     vault-adminkey-show with the NEW one-time admin private key ONLY (never in the invoke reply).
// A WRONG step-up → { ok:false } (VaultAuthError mapped in main) → nothing shown/closed.

const { withOverlaySenderLookup } = require('../helpers/fake-overlay-registry');
const { test } = require('node:test');
const { makeTestGate } = require('../helpers/ipc-gate-fixture');
const assert = require('node:assert/strict');

const { registerOverlayIpc } = require('../../src/main/register-overlay-ipc');

function makeIpc() {
  const handlers = new Map();
  const listeners = new Map();
  return {
    handlers,
    listeners,
    on(channel, fn) {
      listeners.set(channel, fn);
    },
    handle(channel, fn) {
      handlers.set(channel, fn);
    }
  };
}

function baseHarness(extraInjections, menuType) {
  const ipcMain = makeIpc();
  const closeCalls = [];
  const chromeSends = [];
  const sheetSender = { isDestroyed: () => false };
  const win = { id: 1 };
  const sheet = {
    getView: () => ({ webContents: sheetSender }),
    getCurrentMenu: () => ({ token: 7, menuType }),
    closeMenuOverlay: (reason, token) => closeCalls.push([reason, token])
  };
  const rec = { sheet, win };
  const registry = withOverlaySenderLookup({ records: () => [rec], getWindowForChrome: () => null });
  const chrome = { send: (channel, payload) => chromeSends.push([channel, payload]) };

  registerOverlayIpc({
    gate: makeTestGate({ ipcMain, registry, autoFrame: true }),
    registry,
    chromeForAttachment: (w) => (w === win ? chrome : null),
    chromeForTab: () => null,
    sanitizeActivatedValue: (v) => (typeof v === 'string' && v.length <= 24 ? v : undefined),
    ...extraInjections
  });
  return { ipcMain, sheetSender, closeCalls, chromeSends };
}

// ---------------------------------------------------------------------------
// menu-overlay:vault-rotate-admin — single master-password secret
// ---------------------------------------------------------------------------

test('rotate-admin is GATED on the vaultRotateAdminKey injection', () => {
  const { ipcMain } = baseHarness({}, 'vault-stepup');
  assert.equal(ipcMain.handlers.has('menu-overlay:vault-rotate-admin'), false);
});

test('rotate-admin: valid step-up → { ok:true }; Buffer hand-off; array zeroed; sheet closed; adminkey-show opened with the NEW key ONLY', async () => {
  const captured = { bytes: null, buffer: null, isBuffer: null };
  const vaultRotateAdminKey = async (buf) => {
    captured.buffer = buf;
    captured.isBuffer = Buffer.isBuffer(buf);
    captured.bytes = Buffer.from(buf).toString('utf8');
    return { ok: true, adminKey: 'GFADMIN-NEW-ADMIN-KEY' };
  };
  const { ipcMain, sheetSender, closeCalls, chromeSends } = baseHarness({ vaultRotateAdminKey }, 'vault-stepup');
  const handler = ipcMain.handlers.get('menu-overlay:vault-rotate-admin');
  const secret = new TextEncoder().encode('correct-master');

  const res = await handler({ sender: sheetSender }, { token: 7, secret });

  assert.deepEqual(res, { ok: true }, 'the invoke reply carries { ok } only — never the new key');
  assert.equal(captured.isBuffer, true);
  assert.equal(captured.bytes, 'correct-master');
  assert.ok(
    captured.buffer.every((b) => b === 0),
    'copied Buffer zeroized in finally'
  );
  assert.ok(
    secret.every((b) => b === 0),
    'incoming Uint8Array zeroized in finally'
  );
  assert.deepEqual(closeCalls, [['activated', 7]]);
  assert.deepEqual(chromeSends, [['vault-adminkey-show', { adminKey: 'GFADMIN-NEW-ADMIN-KEY' }]]);
});

test('rotate-admin: WRONG master → { ok:false }: no adminkey-show, sheet not closed; array still zeroed', async () => {
  const vaultRotateAdminKey = async () => ({ ok: false });
  const { ipcMain, sheetSender, closeCalls, chromeSends } = baseHarness({ vaultRotateAdminKey }, 'vault-stepup');
  const handler = ipcMain.handlers.get('menu-overlay:vault-rotate-admin');
  const secret = new TextEncoder().encode('wrong-master');

  const res = await handler({ sender: sheetSender }, { token: 7, secret });

  assert.deepEqual(res, { ok: false });
  assert.deepEqual(chromeSends, [], 'no adminkey-show on a refused rotation');
  assert.deepEqual(closeCalls, [], 'sheet stays open to re-prompt');
  assert.ok(
    secret.every((b) => b === 0),
    'incoming Uint8Array zeroized on refusal'
  );
});

// Squawk 0058: the handler forwards the delegate's NON-SECRET failure reason ('busy' —
// the sinks' second wall while a compromise rotation holds the re-key gate) so the sheet
// renders the rotation-in-progress copy instead of the collapsed wrong-password copy.
test('rotate-admin: refusal with reason "busy" → { ok:false, reason:"busy" } forwarded; no adminkey-show; array zeroed', async () => {
  const vaultRotateAdminKey = async () => ({ ok: false, reason: 'busy' });
  const { ipcMain, sheetSender, closeCalls, chromeSends } = baseHarness({ vaultRotateAdminKey }, 'vault-stepup');
  const handler = ipcMain.handlers.get('menu-overlay:vault-rotate-admin');
  const secret = new TextEncoder().encode('correct-master');

  const res = await handler({ sender: sheetSender }, { token: 7, secret });

  assert.deepEqual(res, { ok: false, reason: 'busy' }, 'the NON-SECRET reason rides the invoke reply');
  assert.deepEqual(chromeSends, [], 'no adminkey-show on a busy refusal');
  assert.deepEqual(closeCalls, [], 'sheet stays open to re-prompt');
  assert.ok(
    secret.every((b) => b === 0),
    'incoming Uint8Array zeroized on refusal'
  );
});

test('rotate-admin: wrong sender / stale token / non-Uint8Array → { ok:false }, delegate never called', async () => {
  let called = 0;
  const vaultRotateAdminKey = async () => {
    called += 1;
    return { ok: true, adminKey: 'x' };
  };
  const { ipcMain, sheetSender } = baseHarness({ vaultRotateAdminKey }, 'vault-stepup');
  const handler = ipcMain.handlers.get('menu-overlay:vault-rotate-admin');

  assert.deepEqual(await handler({ sender: { isDestroyed: () => false } }, { token: 7, secret: new Uint8Array([1]) }), {
    ok: false
  });
  assert.deepEqual(await handler({ sender: sheetSender }, { token: 6, secret: new Uint8Array([1]) }), { ok: false });
  assert.deepEqual(await handler({ sender: sheetSender }, { token: 7, secret: 'string' }), { ok: false });
  assert.equal(called, 0);
});

// ---------------------------------------------------------------------------
// Mission 25 F1 leg 2 (AC2/AC9): the lock-state broadcast after every admin write, and the
// REMOVE channel. Driven through the real gate (makeTestGate) and the registered handler.
// ---------------------------------------------------------------------------

function ordered(extra) {
  const events = [];
  const h = baseHarness(
    {
      broadcastVaultLockState: () => events.push('broadcast'),
      ...extra
    },
    'vault-stepup'
  );
  // Observe the close order against the broadcast.
  const origPush = h.closeCalls.push.bind(h.closeCalls);
  h.closeCalls.push = (...a) => {
    events.push('close');
    return origPush(...a);
  };
  return { ...h, events };
}

test('rotate-admin: success broadcasts the lock state exactly once, after the write and before the sheet closes; a wrong password does not', async () => {
  const ok = ordered({ vaultRotateAdminKey: async () => ({ ok: true, adminKey: 'GFADMIN-K' }) });
  const res = await ok.ipcMain.handlers.get('menu-overlay:vault-rotate-admin')(
    { sender: ok.sheetSender },
    { token: 7, secret: new TextEncoder().encode('pw') }
  );
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(ok.events, ['broadcast', 'close']);

  const bad = ordered({ vaultRotateAdminKey: async () => ({ ok: false }) });
  await bad.ipcMain.handlers.get('menu-overlay:vault-rotate-admin')(
    { sender: bad.sheetSender },
    { token: 7, secret: new TextEncoder().encode('pw') }
  );
  assert.deepEqual(bad.events, []);

  const busy = ordered({ vaultRotateAdminKey: async () => ({ ok: false, reason: 'busy' }) });
  await busy.ipcMain.handlers.get('menu-overlay:vault-rotate-admin')(
    { sender: busy.sheetSender },
    { token: 7, secret: new TextEncoder().encode('pw') }
  );
  assert.deepEqual(busy.events, [], 'a refusal (the re-key gate) broadcasts nothing');
});

test('remove-admin is GATED on the vaultRemoveAdminKey injection', () => {
  const { ipcMain } = baseHarness({}, 'vault-stepup');
  assert.equal(ipcMain.handlers.has('menu-overlay:vault-remove-admin'), false);
});

test('remove-admin: valid step-up → { ok:true }, Buffer hand-off, dual zeroize, one broadcast then close, NO key display', async () => {
  const captured = {};
  const h = ordered({
    vaultRemoveAdminKey: async (buf) => {
      captured.isBuffer = Buffer.isBuffer(buf);
      captured.bytes = Buffer.from(buf).toString('utf8');
      captured.buffer = buf;
      return { ok: true };
    }
  });
  const secret = new TextEncoder().encode('correct-master');
  const res = await h.ipcMain.handlers.get('menu-overlay:vault-remove-admin')(
    { sender: h.sheetSender },
    { token: 7, secret }
  );
  assert.deepEqual(res, { ok: true });
  assert.equal(captured.isBuffer, true);
  assert.equal(captured.bytes, 'correct-master');
  assert.ok(captured.buffer.every((b) => b === 0));
  assert.ok(secret.every((b) => b === 0));
  assert.deepEqual(h.events, ['broadcast', 'close']);
  assert.deepEqual([...h.closeCalls], [['activated', 7]]);
  assert.deepEqual(h.chromeSends, [], 'removing shows no key');
});

test('remove-admin: wrong password / busy → refusal with no broadcast, no close; the reason rides; secret zeroed', async () => {
  for (const [delegateRes, expected] of [
    [{ ok: false }, { ok: false }],
    [
      { ok: false, reason: 'busy' },
      { ok: false, reason: 'busy' }
    ]
  ]) {
    const h = ordered({ vaultRemoveAdminKey: async () => delegateRes });
    const secret = new TextEncoder().encode('wrong');
    const res = await h.ipcMain.handlers.get('menu-overlay:vault-remove-admin')(
      { sender: h.sheetSender },
      { token: 7, secret }
    );
    assert.deepEqual(res, expected);
    assert.deepEqual(h.events, []);
    assert.ok(secret.every((b) => b === 0));
  }
});

test('remove-admin: wrong sender, stale token, and a string / ARRAY / OBJECT secret all refuse with nothing written', async () => {
  let called = 0;
  const h = ordered({
    vaultRemoveAdminKey: async () => {
      called += 1;
      return { ok: true };
    }
  });
  const handler = h.ipcMain.handlers.get('menu-overlay:vault-remove-admin');
  const good = () => new Uint8Array([1, 2]);
  assert.deepEqual(await handler({ sender: { isDestroyed: () => false } }, { token: 7, secret: good() }), {
    ok: false
  });
  assert.deepEqual(await handler({ sender: h.sheetSender }, { token: 6, secret: good() }), { ok: false });
  for (const secret of ['string', [1, 2, 3], { 0: 1, length: 1 }, null, undefined]) {
    assert.deepEqual(await handler({ sender: h.sheetSender }, { token: 7, secret }), { ok: false });
  }
  assert.equal(called, 0);
  assert.deepEqual(h.events, []);
});

test('remove-admin: refused under any other menu type (the gate row is vault-stepup only)', async () => {
  let called = 0;
  const { ipcMain, sheetSender } = baseHarness(
    {
      vaultRemoveAdminKey: async () => {
        called += 1;
        return { ok: true };
      }
    },
    'vault-unlock'
  );
  const secret = new Uint8Array([1]);
  const res = await ipcMain.handlers.get('menu-overlay:vault-remove-admin')(
    { sender: sheetSender },
    { token: 7, secret }
  );
  assert.deepEqual(res, { ok: false });
  assert.equal(called, 0);
  assert.ok(
    secret.every((b) => b === 0),
    'the gate zeroes a refused invoke secret'
  );
});
