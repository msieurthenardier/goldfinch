'use strict';

// Mission 25 Flight 1, leg `admin-secret`, AC3: the legacy-lock oracle (`vault-admin-legacy-oracle.js`)
// is raw node:crypto and imports nothing from production; its literal format strings are checked
// against vault-crypto.js here (a source-scan drift guard that THROWS rather than passing vacuously),
// and the CURRENT store is proven to open an oracle-built retired-lock profile at every manager
// version x global-vault version the store reads.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const vs = require('../../src/main/vault/vault-store');
const vc = require('../../src/main/vault/vault-crypto');
const legacy = require('../helpers/vault-admin-legacy-oracle');
const oracle = require('../helpers/vault-oracle');
const { maskComments } = require('../helpers/source-scan');

const MASTER = 'oracle master password';
const FAST = legacy.FAST;
const ITEMS = [{ id: 'g1', type: 'login', title: 'Kept', username: 'u', password: 'p', createdAt: 1, updatedAt: 1 }];

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gf-legacy-oracle-'));
const rm = (d) => fs.rmSync(d, { recursive: true, force: true });
const makeStore = (dir, jars = []) =>
  vs.load(dir, { scryptParams: FAST, getAutoLockMinutes: () => 10, listJars: () => jars });

test('the oracle imports nothing from production code (raw node:crypto / node:fs plus the raw vault oracle only)', () => {
  for (const f of ['vault-admin-legacy-oracle.js', 'vault-oracle.js']) {
    const text = maskComments(fs.readFileSync(path.join(__dirname, '..', 'helpers', f), 'utf8'));
    const requires = [...text.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
    assert.ok(requires.length > 0, 'sanity: the scan found requires');
    for (const r of requires) {
      assert.ok(
        /^node:/.test(r) || r === './vault-oracle',
        `${f} requires only node: builtins or the raw oracle (got ${r})`
      );
    }
    assert.doesNotMatch(text, /vault-crypto|vault-store|src\/main/);
  }
});

test('drift guard: the oracle literals equal the constants in vault-crypto.js', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'vault', 'vault-crypto.js'), 'utf8');
  const constant = (name) => {
    const m = new RegExp(`const ${name} = (?:Buffer\\.from\\()?'([^']+)'`).exec(src);
    if (!m) throw new Error(`drift guard: ${name} not found in vault-crypto.js (the pin would pass vacuously)`);
    return m[1];
  };
  const L = legacy.LITERALS;
  assert.equal(L.HKDF_RECOVERY_INFO, constant('HKDF_RECOVERY_INFO'));
  assert.equal(L.HKDF_ADMIN_INFO, constant('HKDF_ADMIN_INFO'));
  assert.equal(L.KEYID_MASTER, constant('KEYID_MASTER'));
  assert.equal(L.KEYID_RECOVERY, constant('KEYID_RECOVERY'));
  assert.equal(L.KEYID_ADMIN, constant('KEYID_ADMIN'));
  assert.equal(L.TYPE_MASTER, constant('TYPE_MASTER'));
  assert.equal(L.TYPE_RECOVERY, constant('TYPE_RECOVERY'));
  assert.equal(L.TYPE_ADMIN, constant('TYPE_ADMIN'));
  // The AAD shape the oracle writes is the one production derives.
  for (const v of [1, 2]) {
    assert.equal(
      vc.envelopeAad(L.KEYID_ADMIN, L.TYPE_ADMIN, v).toString(),
      `gfvault/env/${v}/${L.TYPE_ADMIN}/${L.KEYID_ADMIN}`
    );
  }
});

for (const managerVersion of [1, 2]) {
  for (const globalVersion of [1, 2]) {
    test(`the current store opens an oracle-built retired-lock profile: manager v${managerVersion}, global vault v${globalVersion}`, async () => {
      const dir = tmpDir();
      try {
        const fx = await legacy.buildLegacyProfile({
          dir,
          masterPassword: MASTER,
          managerVersion,
          globalVersion,
          items: ITEMS
        });
        const jarKey = legacy.addJarVault({
          dir,
          id: 'work',
          mrk: fx.mrk,
          items: [{ ...ITEMS[0], id: 'w1', title: 'Jar' }],
          version: globalVersion
        });
        assert.ok(Buffer.isBuffer(jarKey));
        const store = makeStore(dir, [{ id: 'work' }]);
        // Master unlock opens it, and the retired state is reported from the fields alone.
        assert.equal(store.adminLockState(), 'retired', 'readable while locked');
        await store.unlock(MASTER);
        assert.deepEqual(
          store.listItems('global').map((i) => i.title),
          ['Kept']
        );
        store.lockNow();
        // The old admin key opens EVERY vault, and reports the retired identity.
        const grant = store.openAllWithAdminKeyGrant(fx.adminKey);
        assert.deepEqual([...grant.keys.keys()].sort(), ['global', 'work']);
        assert.equal(grant.identity, `x25519:${fx.adminPublicKeyB64}`);
        assert.deepEqual(
          store.readVaultItems('work', grant.keys.get('work')).map((i) => i.title),
          ['Jar']
        );
        for (const k of grant.keys.values()) k.fill(0);
        // The oracle's own recovery display unlocks too (its envelope is production-readable).
        store.unlockWithRecovery(fx.recoveryDisplay);
        assert.equal(store.isUnlocked(), true);
        store.lockNow();
        // unlockWithAdmin accepts the old key as well.
        store.unlockWithAdmin(fx.adminKey);
        assert.equal(store.isUnlocked(), true);
        // The independent oracle can read what the store wrote back (the unlock upgraded a v1 file).
        const globalDoc = JSON.parse(fs.readFileSync(path.join(dir, 'vaults', 'global.gfvault'), 'utf8'));
        assert.equal(
          oracle.openWithMaster(globalDoc, fx.mrk, 'global').items[0].title,
          'Kept',
          'the oracle reads the store-written global vault'
        );
      } finally {
        rm(dir);
      }
    });
  }
}

test('a wrong retired-format key fails authentication; a malformed one is a format error; a profile with no admin pair says so', async () => {
  const dir = tmpDir();
  try {
    const fx = await legacy.buildLegacyProfile({ dir, masterPassword: MASTER, items: ITEMS });
    const store = makeStore(dir);
    assert.throws(
      () => store.openAllWithAdminKey(legacy.newAdminKeypair().privateKeyB64),
      (e) => e instanceof vc.VaultAuthError
    );
    assert.throws(
      () => store.openAllWithAdminKey('not-a-key'),
      (e) => e instanceof vc.VaultFormatError
    );
    for (const bad of [[], {}, 42, null, undefined]) {
      assert.throws(
        () => store.openAllWithAdminKey(/** @type {any} */ (bad)),
        (e) => e instanceof vc.VaultFormatError,
        `non-string ${JSON.stringify(bad)} is refused through the real store`
      );
    }
    assert.ok(fx.adminKey);
    const dir2 = tmpDir();
    try {
      await legacy.buildLegacyProfile({ dir: dir2, masterPassword: MASTER, items: ITEMS, admin: false });
      assert.throws(
        () => makeStore(dir2).openAllWithAdminKey(legacy.newAdminKeypair().privateKeyB64),
        (e) => e instanceof vs.VaultStateError && e.message === 'no admin key provisioned'
      );
    } finally {
      rm(dir2);
    }
  } finally {
    rm(dir);
  }
});
