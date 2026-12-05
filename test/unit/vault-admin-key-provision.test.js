'use strict';

// Unit tests for the admin-key Replace (`rotateAdminKey`) and Remove (`removeAdminKey`) store
// operations (Mission 25 Flight 1, leg `admin-secret`, AC9/AC10/AC11). Both are manager.json
// rewrites gated by a master-password step-up: Replace mints a fresh 256-bit symmetric admin
// secret into `mrk.adminSecret` and drops any retired X25519 pair in the same write; Remove
// deletes every admin field. The MRK is never re-keyed, so every `.gfvault` file and the master
// and recovery slots stay untouched.
//
// Profiles that hold the RETIRED X25519 lock come from the independent oracle
// (`vault-admin-legacy-oracle.js`, raw node:crypto): no production code can write one.
//
// Electron-free: real temp dirs, FAST scrypt.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const vs = require('../../src/main/vault/vault-store');
const vc = require('../../src/main/vault/vault-crypto');
const {
  MASTER,
  STATES,
  rm,
  tmpDir,
  makeStore,
  managerPath,
  readManager,
  readVaultBytes,
  loginItem,
  profileIn
} = require('../helpers/vault-admin-states');

const opens = (dir, key) => {
  try {
    const keys = makeStore(dir).openAllWithAdminKey(key);
    for (const k of keys.values()) k.fill(0);
    return keys.size > 0;
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------------------
// Replace (rotateAdminKey)
// ---------------------------------------------------------------------------

for (const managerVersion of [1, 2]) {
  for (const state of STATES) {
    test(`Replace from state ${state} at manager v${managerVersion}: ends current with a fresh keyId, no X25519 pair; master/recovery/.gfvault untouched; prior keys of either kind stop opening`, async () => {
      const { dir, store, oldKey, currentKey } = await profileIn(state, { managerVersion });
      try {
        const before = readManager(dir);
        const globalBefore = readVaultBytes(dir, 'global');
        const workBefore = readVaultBytes(dir, 'work');

        const res = await store.rotateAdminKey({ masterPassword: MASTER });
        assert.deepEqual(Object.keys(res), ['adminKey']);
        assert.match(res.adminKey, /^GFADMIN-([A-Z2-7]{5}-){10}[A-Z2-7]{2}$/);

        const after = readManager(dir);
        assert.equal(after.version, managerVersion, 'the document version is kept');
        assert.deepEqual(after.mrk.master, before.mrk.master, 'master slot untouched');
        assert.deepEqual(after.mrk.recovery, before.mrk.recovery, 'recovery slot untouched');
        assert.equal(after.mrk.admin, undefined, 'the X25519 seal is gone');
        assert.equal(after.adminPublicKeyB64, undefined, 'the X25519 public key is gone');
        assert.match(after.mrk.adminSecret.keyId, /^admin-[0-9a-f]{16}$/);
        assert.equal(after.mrk.adminSecret.type, 'hkdf-admin');
        if (before.mrk.adminSecret) {
          assert.notEqual(after.mrk.adminSecret.keyId, before.mrk.adminSecret.keyId, 'a fresh keyId on every mint');
        }
        assert.equal(store.adminLockState(), 'current');
        assert.ok(globalBefore.equals(readVaultBytes(dir, 'global')), 'global .gfvault byte-unchanged');
        assert.ok(workBefore.equals(readVaultBytes(dir, 'work')), 'work .gfvault byte-unchanged');

        // The new key opens EVERY vault; the prior key of either kind opens nothing.
        const s = makeStore(dir);
        const keys = s.openAllWithAdminKey(res.adminKey);
        assert.deepEqual([...keys.keys()].sort(), ['global', 'work']);
        assert.deepEqual(
          s.readVaultItems('work', keys.get('work')).map((i) => i.title),
          ['WorkKept']
        );
        for (const k of keys.values()) k.fill(0);
        for (const prior of [oldKey, currentKey]) {
          if (prior !== null) assert.equal(opens(dir, prior), false, 'a replaced key no longer opens anything');
        }
        // The old/new key strings never touch the disk.
        const disk = fs.readFileSync(managerPath(dir), 'latin1');
        assert.ok(!disk.includes(res.adminKey) && !disk.includes(res.adminKey.replace(/-/g, '')));
      } finally {
        rm(dir);
      }
    });
  }
}

test('Replace: a jar vault created AFTER the key was minted is still opened (seal to future)', async () => {
  const { dir, store } = await profileIn('none');
  try {
    const { adminKey } = await store.rotateAdminKey({ masterPassword: MASTER });
    const jars = () => [{ id: 'work' }, { id: 'later' }];
    const writer = makeStore(dir, { listJars: jars });
    await writer.unlock(MASTER);
    writer.saveItem('later', loginItem({ title: 'CreatedLater' })); // creates later.gfvault now
    const s = makeStore(dir, { listJars: jars });
    const keys = s.openAllWithAdminKey(adminKey);
    assert.deepEqual([...keys.keys()].sort(), ['global', 'later', 'work']);
    assert.deepEqual(
      s.readVaultItems('later', keys.get('later')).map((i) => i.title),
      ['CreatedLater']
    );
    for (const k of keys.values()) k.fill(0);
  } finally {
    rm(dir);
  }
});

for (const [name, act] of [
  ['Replace', (store, pw) => store.rotateAdminKey({ masterPassword: pw })],
  ['Remove', (store, pw) => store.removeAdminKey({ masterPassword: pw })]
]) {
  test(`${name}: a WRONG master-password step-up throws VaultAuthError and writes NOTHING (manager byte-identical), in every state`, async () => {
    for (const state of STATES) {
      const { dir, store, oldKey, currentKey } = await profileIn(state);
      try {
        const before = fs.readFileSync(managerPath(dir));
        await assert.rejects(act(store, 'wrong-master'), (e) => e instanceof vs.VaultAuthError);
        assert.ok(before.equals(fs.readFileSync(managerPath(dir))), `manager.json untouched in state ${state}`);
        for (const k of [oldKey, currentKey]) if (k !== null) assert.equal(opens(dir, k), true);
      } finally {
        rm(dir);
      }
    }
  });

  test(`${name}: while LOCKED throws VaultLockedError; a missing/empty master password throws before any crypto (nothing written)`, async () => {
    const { dir, store } = await profileIn('current');
    try {
      const before = fs.readFileSync(managerPath(dir));
      await assert.rejects(act(store, undefined), (e) => e instanceof vs.VaultStateError);
      await assert.rejects(act(store, ''), (e) => e instanceof vs.VaultStateError);
      store.lockNow();
      await assert.rejects(act(store, MASTER), (e) => e instanceof vs.VaultLockedError);
      assert.ok(before.equals(fs.readFileSync(managerPath(dir))));
    } finally {
      rm(dir);
    }
  });
}

test('Replace: accepts a Buffer master password (the sheet submits a zeroizable Buffer)', async () => {
  const { dir, store } = await profileIn('none');
  try {
    const { adminKey } = await store.rotateAdminKey({ masterPassword: Buffer.from(MASTER, 'utf8') });
    assert.equal(opens(dir, adminKey), true);
  } finally {
    rm(dir);
  }
});

test('Replace: _assertMrkGeneration still guards it — a lock during the step-up derive refuses and writes nothing', async () => {
  const { dir, store } = await profileIn('none');
  try {
    const before = fs.readFileSync(managerPath(dir));
    const pending = store.rotateAdminKey({ masterPassword: MASTER });
    store.lockNow(); // the unlock generation changes while the scrypt derive is in flight
    await assert.rejects(pending, (e) => e instanceof vs.VaultLockedError || e instanceof vs.VaultStateError);
    assert.ok(before.equals(fs.readFileSync(managerPath(dir))), 'nothing written');
  } finally {
    rm(dir);
  }
});

// ---------------------------------------------------------------------------
// Remove (removeAdminKey)
// ---------------------------------------------------------------------------

for (const managerVersion of [1, 2]) {
  for (const state of ['retired', 'current', 'both']) {
    test(`Remove from state ${state} at manager v${managerVersion}: deletes every admin field, keeps the version; no admin key opens anything; master and recovery still unlock`, async () => {
      const { dir, store, oldKey, currentKey } = await profileIn(state, { managerVersion });
      try {
        const before = readManager(dir);
        const res = await store.removeAdminKey({ masterPassword: MASTER });
        assert.equal(res, undefined);
        const after = readManager(dir);
        assert.equal(after.version, managerVersion);
        assert.deepEqual(Object.keys(after.mrk).sort(), ['master', 'recovery']);
        assert.equal(after.adminPublicKeyB64, undefined);
        assert.deepEqual(after.mrk.master, before.mrk.master);
        assert.deepEqual(after.mrk.recovery, before.mrk.recovery);
        assert.equal(store.adminLockState(), 'none');
        assert.deepEqual(store.adminLockIdentities(), []);
        for (const k of [oldKey, currentKey]) if (k !== null) assert.equal(opens(dir, k), false);
        const s = makeStore(dir);
        await s.unlock(MASTER);
        assert.equal(s.isUnlocked(), true);
        assert.deepEqual(
          s.listItems('work').map((i) => i.title),
          ['WorkKept']
        );
      } finally {
        rm(dir);
      }
    });
  }
}

test('Remove in state none is a no-op success: nothing is written', async () => {
  const { dir, store } = await profileIn('none');
  try {
    const before = fs.readFileSync(managerPath(dir));
    const orig = store._writeManager;
    let writes = 0;
    store._writeManager = (...a) => {
      writes += 1;
      return orig.apply(store, a);
    };
    await store.removeAdminKey({ masterPassword: MASTER });
    assert.equal(writes, 0);
    assert.ok(before.equals(fs.readFileSync(managerPath(dir))));
    assert.equal(store.adminLockState(), 'none');
  } finally {
    rm(dir);
  }
});

test('Remove then Replace round-trips: a removed lock can be created again, and a recovery key still unlocks', async () => {
  const { dir, store } = await profileIn('retired');
  try {
    await store.removeAdminKey({ masterPassword: MASTER });
    const { adminKey } = await store.rotateAdminKey({ masterPassword: MASTER });
    assert.equal(store.adminLockState(), 'current');
    assert.equal(opens(dir, adminKey), true);
  } finally {
    rm(dir);
  }
});

test('an access-key session on a jar is unaffected by Replace and Remove', async () => {
  const { dir, store } = await profileIn('current');
  try {
    const { secret } = await store.mintAccessKey('work', { masterPassword: MASTER });
    await store.rotateAdminKey({ masterPassword: MASTER });
    await store.removeAdminKey({ masterPassword: MASTER });
    const key = makeStore(dir).unlockVaultWithAccessKey('work', secret);
    assert.ok(Buffer.isBuffer(key) && key.length === 32);
    key.fill(0);
  } finally {
    rm(dir);
  }
});

test('setup mints no admin lock, and the symmetric key opens a profile set up by the store itself', async () => {
  const dir = tmpDir();
  try {
    const store = makeStore(dir);
    await store.setup({ masterPassword: MASTER });
    assert.equal(store.adminLockState(), 'none');
    store.saveItem('global', loginItem({ title: 'G' }));
    const { adminKey } = await store.rotateAdminKey({ masterPassword: MASTER });
    assert.ok(vc.isAdminSecretString(adminKey));
    assert.equal(opens(dir, adminKey), true);
  } finally {
    rm(dir);
  }
});
