'use strict';

// Mission 25 Flight 1, leg `admin-secret`, AC14: the automation admin grant records the identity of
// the lock that opened its keys, from the SAME manager read, and per-operation revalidation fails
// closed. Driven from the entry point automation uses — the context `vault-context.js` builds over the
// REAL VaultStore: `unlock('admin', key)`, then an ordinary vault operation (`list`), whose
// `revalidate` decides. Nothing here asserts on `adminLockIdentities()` or the grant method alone.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { createVaultContext } = require('../../src/main/vault/vault-context');
const vc = require('../../src/main/vault/vault-crypto');
const { MASTER, rm, makeStore, managerPath, readManager, profileIn } = require('../helpers/vault-admin-states');

const noFill = () => ({ ok: true });
/** The automation context over a SEPARATE store instance on the same directory (as main's does). */
const ctxFor = (dir) => ({
  store: makeStore(dir),
  ctx: createVaultContext({ vaultStore: makeStore(dir), fillDelegate: noFill })
});
const listed = (ctx) => ctx.list().map((r) => r.id);

test('an old-key session is dropped on the next operation after Replace; a new-key session likewise after the next Replace', async () => {
  const { dir, store, oldKey } = await profileIn('retired');
  try {
    const { ctx } = ctxFor(dir);
    assert.deepEqual(ctx.unlock('admin', oldKey).unlocked.sort(), ['global', 'work']);
    assert.ok(listed(ctx).includes('g1'), 'the retired key reads every vault');
    const { adminKey } = await store.rotateAdminKey({ masterPassword: MASTER });
    assert.deepEqual(listed(ctx), [], 'Replace drops the old-key grant on the next operation');
    assert.deepEqual(ctx.unlock('admin', oldKey).unlocked, [], 'and the old key opens nothing now');
    assert.deepEqual(ctx.unlock('admin', adminKey).unlocked.sort(), ['global', 'work']);
    assert.ok(listed(ctx).includes('g1'));
    await store.rotateAdminKey({ masterPassword: MASTER });
    assert.deepEqual(listed(ctx), [], 'a second Replace drops the new-key grant too');
  } finally {
    rm(dir);
  }
});

test('Remove drops the grant of either kind on the next operation', async () => {
  for (const state of ['retired', 'current']) {
    const { dir, store, oldKey, currentKey } = await profileIn(state);
    try {
      const { ctx } = ctxFor(dir);
      ctx.unlock('admin', oldKey ?? currentKey);
      assert.ok(listed(ctx).length > 0, state);
      await store.removeAdminKey({ masterPassword: MASTER });
      assert.deepEqual(listed(ctx), [], `${state}: Remove drops the grant`);
    } finally {
      rm(dir);
    }
  }
});

test('compromise rotation drops the grant of either kind on the next operation', async () => {
  for (const state of ['retired', 'current']) {
    const { dir, store, oldKey, currentKey } = await profileIn(state);
    try {
      const { ctx } = ctxFor(dir);
      ctx.unlock('admin', oldKey ?? currentKey);
      assert.ok(listed(ctx).length > 0);
      await store.compromiseRotate({
        oldMasterPassword: Buffer.from(MASTER),
        newMasterPassword: Buffer.from('a brand new master password')
      });
      assert.deepEqual(listed(ctx), [], `${state}: compromise rotation drops the grant`);
    } finally {
      rm(dir);
    }
  }
});

test('a new-key session survives an unrelated changeMasterPassword (and rotateRecovery)', async () => {
  const { dir, store, currentKey } = await profileIn('current');
  try {
    const { ctx } = ctxFor(dir);
    ctx.unlock('admin', currentKey);
    await store.changeMasterPassword({ oldMasterPassword: MASTER, newMasterPassword: 'a changed master password' });
    assert.ok(listed(ctx).includes('g1'), 'still authorized after a master change');
    await store.rotateRecovery({ masterPassword: 'a changed master password' });
    assert.ok(listed(ctx).includes('g1'), 'still authorized after a recovery rotation');
  } finally {
    rm(dir);
  }
});

test('state both: an old-key session survives while its X25519 slot exists, and is dropped when only that slot is removed; the new-key session is the mirror', async () => {
  const { dir, store, oldKey, currentKey } = await profileIn('both');
  try {
    store.lockNow();
    const a = ctxFor(dir).ctx;
    const b = ctxFor(dir).ctx;
    a.unlock('admin', oldKey);
    b.unlock('admin', currentKey);
    assert.ok(listed(a).includes('g1') && listed(b).includes('g1'));
    // An external edit (an older build re-provisioning, a hand edit) removes only the symmetric slot.
    const m = readManager(dir);
    const savedSlot = m.mrk.adminSecret;
    delete m.mrk.adminSecret;
    fs.writeFileSync(managerPath(dir), JSON.stringify(m));
    assert.ok(listed(a).includes('g1'), 'the old-key session survives while its slot exists');
    assert.deepEqual(listed(b), [], 'the new-key session is dropped: its slot is gone');
    // Then the pair goes.
    m.mrk.adminSecret = savedSlot;
    delete m.mrk.admin;
    delete m.adminPublicKeyB64;
    fs.writeFileSync(managerPath(dir), JSON.stringify(m));
    assert.deepEqual(listed(a), [], 'the old-key session is dropped once its slot is gone');
  } finally {
    rm(dir);
  }
});

test('unlock reads the manager ONCE: the identity comes from the same read that opened the keys', async () => {
  const { dir, currentKey } = await profileIn('current');
  try {
    const store = makeStore(dir);
    let reads = 0;
    const orig = store._readManager.bind(store);
    store._readManager = () => {
      reads += 1;
      return orig();
    };
    const ctx = createVaultContext({ vaultStore: store, fillDelegate: noFill });
    const res = ctx.unlock('admin', currentKey);
    assert.deepEqual(res.unlocked.sort(), ['global', 'work']);
    assert.equal(reads, 1, 'no second read of the manager at unlock');
  } finally {
    rm(dir);
  }
});

test('a non-string admin key (array, object) opens nothing and is never coerced: { unlocked: [] }', async () => {
  const { dir } = await profileIn('both');
  try {
    const { ctx } = ctxFor(dir);
    for (const bad of [['GFADMIN-AAAAA'], {}, 5, null, undefined]) {
      assert.deepEqual(ctx.unlock('admin', /** @type {any} */ (bad)).unlocked, []);
    }
    assert.deepEqual(
      ctx.unlock('admin', 'GFADMIN-AAAAA-BBBBB').unlocked,
      [],
      'a short GFADMIN key (VaultFormatError) is swallowed'
    );
    assert.deepEqual(ctx.unlock('admin', vc.generateAdminSecret().display).unlocked, [], 'a wrong key opens nothing');
  } finally {
    rm(dir);
  }
});

test('revalidation FAILS CLOSED: a store with no adminLockIdentities, or one that throws, drops the admin keys', () => {
  const key = Buffer.alloc(32, 7);
  const base = {
    openAllWithAdminKeyGrant: () => ({
      keys: new Map([['global', Buffer.from(key)]]),
      identity: 'sym:admin-0123456789abcdef'
    }),
    readVaultItems: () => [
      { id: 'i1', type: 'login', title: 'T', origin: 'https://a.example', username: 'u', password: 'p' }
    ],
    unlockVaultWithAccessKey: () => {
      throw new Error('unused');
    }
  };
  for (const [name, extra] of [
    ['missing method', {}],
    [
      'throws',
      {
        adminLockIdentities: () => {
          throw new Error('manager gone');
        }
      }
    ]
  ]) {
    const ctx = createVaultContext({ vaultStore: { ...base, ...extra }, fillDelegate: noFill });
    assert.deepEqual(ctx.unlock('admin', 'GFADMIN-X').unlocked, ['global']);
    assert.deepEqual(ctx.list(), [], `${name}: the keys are dropped on the next operation`);
  }
  // A store that answers membership keeps the grant (control).
  const ok = createVaultContext({
    vaultStore: { ...base, adminLockIdentities: () => ['sym:admin-0123456789abcdef'] },
    fillDelegate: noFill
  });
  ok.unlock('admin', 'GFADMIN-X');
  assert.equal(ok.list().length, 1);
  const other = createVaultContext({
    vaultStore: { ...base, adminLockIdentities: () => ['sym:admin-ffffffffffffffff'] },
    fillDelegate: noFill
  });
  other.unlock('admin', 'GFADMIN-X');
  assert.deepEqual(other.list(), [], 'a different identity on disk drops the grant');
});
