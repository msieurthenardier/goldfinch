'use strict';

// Mission 25 Flight 1, leg `admin-secret`: the symmetric admin secret (crypto, AC1), manager
// validation (AC5), the lock-state and identity reads (AC6, AC7), setup (AC8), both-kind unlock
// (AC11), compromise rotation's report (AC12) and backups (AC13).
//
// Evidence that must not share code with what it tests: the envelope is opened here with raw
// node:crypto (HKDF-SHA256, info `gfvault/admin-secret/v1`, AAD `gfvault/env/<v>/hkdf-admin/<keyId>`
// written out literally), and every retired X25519 lock comes from the independent oracle.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const vs = require('../../src/main/vault/vault-store');
const vc = require('../../src/main/vault/vault-crypto');
const legacy = require('../helpers/vault-admin-legacy-oracle');
const oracle = require('../helpers/vault-oracle');
const {
  MASTER,
  STATES,
  rm,
  tmpDir,
  makeStore,
  managerPath,
  readManager,
  profileIn,
  FAST_SCRYPT
} = require('../helpers/vault-admin-states');

const KEYID = 'admin-0123456789abcdef';

// ---------------------------------------------------------------------------
// AC1 — crypto
// ---------------------------------------------------------------------------

test('generateAdminSecret: 32 random bytes and a GFADMIN- display of 52 base32 chars in groups of 5', () => {
  const a = vc.generateAdminSecret();
  const b = vc.generateAdminSecret();
  assert.equal(a.secret.length, 32);
  assert.notDeepEqual(a.secret, b.secret);
  assert.match(a.display, /^GFADMIN-([A-Z2-7]{5}-){10}[A-Z2-7]{2}$/);
  assert.deepEqual(vc.parseAdminSecret(a.display), a.secret);
  // The display is the unpadded RFC 4648 base32 of the bytes (independent encoder in the oracle).
  assert.equal(a.display, `GFADMIN-${legacy.group5(legacy.base32(a.secret))}`);
});

test('parseAdminSecret: any case, spaces or hyphens anywhere after the prefix; always a fresh Buffer', () => {
  const { secret, display } = vc.generateAdminSecret();
  const body = display.slice('GFADMIN-'.length).replace(/-/g, '');
  for (const variant of [
    display.toLowerCase(),
    `gfadmin-${body.toLowerCase()}`,
    `GFADMIN-${body.slice(0, 7)} ${body.slice(7, 30)}-- ${body.slice(30)}`,
    `GFAdmin-  ${body.split('').join('-')}`
  ]) {
    assert.deepEqual(vc.parseAdminSecret(variant), secret, variant);
  }
  const p1 = vc.parseAdminSecret(display);
  const p2 = vc.parseAdminSecret(display);
  assert.notEqual(p1.buffer === p2.buffer && p1.byteOffset === p2.byteOffset, true, 'not a shared view');
  p1.fill(0);
  assert.deepEqual(p2, secret, 'zeroizing one parse never touches another');
});

test('parseAdminSecret refuses a missing prefix, a wrong length and a non-base32 character with VaultFormatError', () => {
  const { display, secret } = vc.generateAdminSecret();
  const body = display.slice('GFADMIN-'.length).replace(/-/g, '');
  const shorter = legacy.base32(secret.subarray(0, 31));
  const longer = legacy.base32(Buffer.concat([secret, Buffer.from([1])]));
  for (const bad of [
    body, // no prefix
    `GFADMIN${body}`, // prefix without the hyphen
    'GFADMIN-',
    `GFADMIN-${shorter}`,
    `GFADMIN-${longer}`,
    `GFADMIN-${body.slice(0, 20)}1${body.slice(21)}`, // '1' is not base32
    `GFADMIN-${body.slice(0, 20)}!${body.slice(21)}`,
    'GFRECOV-AAAAA',
    ''
  ]) {
    assert.throws(
      () => vc.parseAdminSecret(bad),
      (e) => e instanceof vc.VaultFormatError,
      JSON.stringify(bad)
    );
  }
  for (const nonString of [null, undefined, 5, [], {}]) {
    assert.throws(
      () => vc.parseAdminSecret(/** @type {any} */ (nonString)),
      (e) => e instanceof vc.VaultFormatError
    );
  }
});

test('isAdminSecretString is true exactly for a string starting GFADMIN- (any case); a recovery key and an old X25519 key are false', async () => {
  assert.equal(vc.isAdminSecretString('GFADMIN-AAAAA'), true);
  assert.equal(vc.isAdminSecretString('gfadmin-aaaaa'), true);
  assert.equal(vc.isAdminSecretString(vc.generateAdminSecret().display), true);
  assert.equal(vc.isAdminSecretString(vc.generateRecoveryKey().display), false);
  assert.equal(vc.isAdminSecretString(legacy.newAdminKeypair().privateKeyB64), false);
  assert.equal(vc.isAdminSecretString(' GFADMIN-AAAAA'), false);
  for (const nonString of [
    null,
    undefined,
    5,
    [],
    ['GFADMIN-AAAAA'],
    { toString: () => 'GFADMIN-' },
    Buffer.from('GFADMIN-')
  ]) {
    assert.equal(vc.isAdminSecretString(nonString), false);
  }
});

test('wrapAdminSecret / unwrapAdminSecret round-trip, and an independent raw-node:crypto opener agrees with the envelope', () => {
  const mrk = vc.newVaultKey();
  const { secret } = vc.generateAdminSecret();
  for (const version of [1, 2]) {
    const env = vc.wrapAdminSecret(mrk, secret, KEYID, { version });
    assert.deepEqual(Object.keys(env).sort(), ['ct', 'iv', 'keyId', 'salt', 'tag', 'type']);
    assert.equal(env.keyId, KEYID);
    assert.equal(env.type, 'hkdf-admin');
    assert.equal(Buffer.from(env.salt, 'base64').length, 16);
    assert.deepEqual(vc.unwrapAdminSecret(env, secret, { version }), mrk);
    // Independent opener: HKDF-SHA256(secret, salt, info) and the literal AAD.
    const key = Buffer.from(
      crypto.hkdfSync('sha256', secret, Buffer.from(env.salt, 'base64'), Buffer.from('gfvault/admin-secret/v1'), 32)
    );
    const opened = oracle.open(env, key, Buffer.from(`gfvault/env/${version}/hkdf-admin/${KEYID}`));
    assert.deepEqual(opened, mrk);
  }
  const a = vc.wrapAdminSecret(mrk, secret, KEYID, { version: 1 });
  const b = vc.wrapAdminSecret(mrk, secret, KEYID, { version: 1 });
  assert.notEqual(a.salt, b.salt, 'a fresh salt per wrap');
});

test('unwrapAdminSecret: a wrong secret, a relabelled keyId or type, or a different version throws VaultAuthError', () => {
  const mrk = vc.newVaultKey();
  const { secret } = vc.generateAdminSecret();
  const env = vc.wrapAdminSecret(mrk, secret, KEYID, { version: 1 });
  const authErr = (e) => e instanceof vc.VaultAuthError;
  assert.throws(() => vc.unwrapAdminSecret(env, vc.generateAdminSecret().secret, { version: 1 }), authErr);
  assert.throws(
    () => vc.unwrapAdminSecret({ ...env, keyId: 'admin-fedcba9876543210' }, secret, { version: 1 }),
    authErr
  );
  assert.throws(() => vc.unwrapAdminSecret({ ...env, type: 'hkdf-recovery' }, secret, { version: 1 }), authErr);
  assert.throws(() => vc.unwrapAdminSecret(env, secret, { version: 2 }), authErr);
  assert.throws(() => vc.unwrapAdminSecret({ ...env, salt: undefined }, secret, { version: 1 }), vc.VaultFormatError);
});

// ---------------------------------------------------------------------------
// AC5 — manager validation
// ---------------------------------------------------------------------------

async function validManagerDir(managerVersion = 1) {
  const { dir, store } = await profileIn('current', { managerVersion });
  store.lockNow();
  return dir;
}

test('_readManager: an absent adminSecret is fine; a well-formed one loads; every malformed shape refuses the store', async () => {
  const dir = await validManagerDir();
  try {
    const good = readManager(dir);
    assert.doesNotThrow(() => makeStore(dir));
    const slot = good.mrk.adminSecret;
    const refused = [
      ['not an object', 'x'],
      ['null', null],
      ['array', []],
      ['missing iv', { ...slot, iv: undefined }],
      ['missing ct', { ...slot, ct: 5 }],
      ['missing tag', { ...slot, tag: undefined }],
      ['keyId wrong prefix', { ...slot, keyId: 'recovery' }],
      ['keyId wrong length', { ...slot, keyId: 'admin-0123' }],
      ['keyId upper-case hex', { ...slot, keyId: 'admin-0123456789ABCDEF' }],
      ['keyId non-string', { ...slot, keyId: 7 }],
      ['type x25519', { ...slot, type: 'x25519' }],
      ['type missing', { ...slot, type: undefined }]
    ];
    for (const [name, bad] of refused) {
      const doc = JSON.parse(JSON.stringify(good));
      doc.mrk.adminSecret = bad;
      fs.writeFileSync(managerPath(dir), JSON.stringify(doc));
      assert.throws(
        () => makeStore(dir),
        (e) => e instanceof vc.VaultFormatError && /adminSecret/.test(e.message),
        name
      );
      // load-loudly: the file is never repaired or quarantined.
      assert.equal(fs.readFileSync(managerPath(dir), 'utf8'), JSON.stringify(doc));
    }
    // Absent is fine again.
    const absent = JSON.parse(JSON.stringify(good));
    delete absent.mrk.adminSecret;
    fs.writeFileSync(managerPath(dir), JSON.stringify(absent));
    assert.doesNotThrow(() => makeStore(dir));
  } finally {
    rm(dir);
  }
});

test('_readManager: the X25519 pair rule is unchanged (together or absent together), alongside a valid adminSecret', async () => {
  const dir = await validManagerDir();
  try {
    const good = readManager(dir);
    const kp = legacy.newAdminKeypair();
    const sealOnly = JSON.parse(JSON.stringify(good));
    sealOnly.mrk.admin = legacy.sealToAdminRaw(crypto.randomBytes(32), kp.publicKey, 1);
    fs.writeFileSync(managerPath(dir), JSON.stringify(sealOnly));
    assert.throws(
      () => makeStore(dir),
      (e) => e instanceof vc.VaultFormatError && /together/.test(e.message)
    );
    sealOnly.adminPublicKeyB64 = kp.publicKeyB64;
    fs.writeFileSync(managerPath(dir), JSON.stringify(sealOnly));
    assert.equal(makeStore(dir).adminLockState(), 'both');
  } finally {
    rm(dir);
  }
});

test('the bundle validator does not check mrk.adminSecret: a bundle carrying it is accepted and the slot is ignored', async () => {
  const srcDir = tmpDir();
  const destDir = tmpDir();
  try {
    const src = makeStore(srcDir);
    await src.setup({ masterPassword: MASTER });
    src.saveItem('global', { type: 'login', title: 'X', username: 'u', password: 'hunter2' });
    const bundle = JSON.parse(JSON.stringify(src.exportVault('global')));
    bundle.mrk.adminSecret = { keyId: 'whatever', type: 'whatever', garbage: true }; // not even envelope-shaped
    const dest = vs.load(destDir, { scryptParams: FAST_SCRYPT, listJars: () => [] });
    const res = await dest.importVault(bundle, {
      destinationTarget: 'global',
      secret: Buffer.from(MASTER, 'utf8'),
      secretKind: 'master'
    });
    assert.equal(res.fresh, true);
    assert.equal(dest.adminLockState(), 'none', 'the slot never reaches the adopted manager');
    assert.equal(readManager(destDir).mrk.adminSecret, undefined);
  } finally {
    rm(srcDir);
    rm(destDir);
  }
});

// ---------------------------------------------------------------------------
// AC6 / AC7 — adminLockState() and adminLockIdentities()
// ---------------------------------------------------------------------------

for (const managerVersion of [1, 2]) {
  test(`adminLockState and adminLockIdentities: all four states at manager v${managerVersion}, readable while LOCKED`, async () => {
    for (const state of STATES) {
      const { dir, store, oldKey } = await profileIn(state, { managerVersion });
      try {
        store.lockNow();
        assert.equal(store.isUnlocked(), false);
        assert.equal(store.adminLockState(), state);
        const m = readManager(dir);
        const ids = store.adminLockIdentities();
        const expected = [];
        if (m.mrk.admin) expected.push(`x25519:${m.adminPublicKeyB64}`);
        if (m.mrk.adminSecret) expected.push(`sym:${m.mrk.adminSecret.keyId}`);
        assert.deepEqual(ids, expected);
        assert.equal(ids.length, { none: 0, retired: 1, current: 1, both: 2 }[state]);
        if (state === 'retired') assert.ok(oldKey);
      } finally {
        rm(dir);
      }
    }
  });
}

test('adminLockState never throws: an unreadable, missing or malformed manager answers none; adminLockIdentities throws', async () => {
  const dir = tmpDir();
  try {
    const fresh = makeStore(dir);
    assert.equal(fresh.adminLockState(), 'none', 'not set up');
    assert.throws(() => fresh.adminLockIdentities());
    await fresh.setup({ masterPassword: MASTER });
    await fresh.rotateAdminKey({ masterPassword: MASTER });
    assert.equal(fresh.adminLockState(), 'current');
    for (const garbage of ['{ not json', '[]', '{"format":"gfmanager","version":9}', '']) {
      fs.writeFileSync(managerPath(dir), garbage);
      assert.equal(fresh.adminLockState(), 'none', JSON.stringify(garbage));
      assert.throws(() => fresh.adminLockIdentities());
    }
    fs.rmSync(managerPath(dir));
    assert.equal(fresh.adminLockState(), 'none');
  } finally {
    rm(dir);
  }
});

// ---------------------------------------------------------------------------
// AC8 — setup creates no admin lock
// ---------------------------------------------------------------------------

test('setup writes mrk with exactly master and recovery, no adminPublicKeyB64, returns { recoveryKeyDisplay }', async () => {
  const dir = tmpDir();
  try {
    const store = makeStore(dir);
    const res = await store.setup({ masterPassword: MASTER });
    assert.deepEqual(Object.keys(res), ['recoveryKeyDisplay']);
    const m = readManager(dir);
    assert.deepEqual(Object.keys(m.mrk).sort(), ['master', 'recovery']);
    assert.equal('adminPublicKeyB64' in m, false);
    assert.equal(store.adminLockState(), 'none');
    assert.throws(
      () => store.openAllWithAdminKey(vc.generateAdminSecret().display),
      (e) => e instanceof vs.VaultStateError && e.message === 'no admin key provisioned'
    );
  } finally {
    rm(dir);
  }
});

// ---------------------------------------------------------------------------
// AC11 — either kind opens every vault and reports the identity it used
// ---------------------------------------------------------------------------

test('openAllWithAdminKeyGrant: a GFADMIN- key reports sym:<keyId>, a retired key x25519:<pub>; in state both each opens through its own slot', async () => {
  const { dir, store, oldKey, currentKey } = await profileIn('both');
  try {
    store.lockNow();
    const m = readManager(dir);
    const sym = store.openAllWithAdminKeyGrant(currentKey);
    assert.equal(sym.identity, `sym:${m.mrk.adminSecret.keyId}`);
    assert.deepEqual([...sym.keys.keys()].sort(), ['global', 'work']);
    const old = store.openAllWithAdminKeyGrant(oldKey);
    assert.equal(old.identity, `x25519:${m.adminPublicKeyB64}`);
    assert.deepEqual([...old.keys.keys()].sort(), ['global', 'work']);
    // Both hand back the same vault keys (same MRK), as FRESH buffers.
    assert.deepEqual(sym.keys.get('global'), old.keys.get('global'));
    assert.notEqual(sym.keys.get('global'), old.keys.get('global'));
    for (const g of [sym, old]) for (const k of g.keys.values()) k.fill(0);
    // Stateless: nothing installed.
    assert.equal(store.isUnlocked(), false);
  } finally {
    rm(dir);
  }
});

test('openAllWithAdminKeyGrant: the needed slot absent is "no admin key provisioned"; a wrong key fails authentication; one manager read', async () => {
  const { dir, store, oldKey, currentKey } = await profileIn('current');
  try {
    // an old-format key against a current-only manager, and a GFADMIN key against retired-only.
    assert.throws(
      () => store.openAllWithAdminKeyGrant(legacy.newAdminKeypair().privateKeyB64),
      (e) => e instanceof vs.VaultStateError && e.message === 'no admin key provisioned'
    );
    assert.throws(
      () => store.openAllWithAdminKeyGrant(vc.generateAdminSecret().display),
      (e) => e instanceof vc.VaultAuthError
    );
    assert.equal(oldKey, null);
    // one manager read per grant (the identity cannot straddle a Replace).
    let reads = 0;
    const orig = store._readManager.bind(store);
    store._readManager = () => {
      reads += 1;
      return orig();
    };
    const g = store.openAllWithAdminKeyGrant(currentKey);
    assert.equal(reads, 1);
    for (const k of g.keys.values()) k.fill(0);
    store.openAllWithAdminKey(currentKey).forEach((k) => k.fill(0));
    assert.equal(reads, 2, 'openAllWithAdminKey is the same single read');
  } finally {
    rm(dir);
  }
  const retired = await profileIn('retired');
  try {
    assert.throws(
      () => retired.store.openAllWithAdminKeyGrant(vc.generateAdminSecret().display),
      (e) => e instanceof vs.VaultStateError && e.message === 'no admin key provisioned'
    );
  } finally {
    rm(retired.dir);
  }
});

test('non-string and malformed admin keys through the real store: an array and an object are refused (not coerced), a 31/33-byte GFADMIN key is a VaultFormatError', async () => {
  const { dir, store } = await profileIn('both');
  try {
    for (const bad of [[], ['GFADMIN-AAAAA'], {}, { toString: () => 'GFADMIN-AAAAA' }, 7, null, undefined]) {
      assert.throws(
        () => store.openAllWithAdminKeyGrant(/** @type {any} */ (bad)),
        (e) => e instanceof vc.VaultFormatError,
        JSON.stringify(bad)
      );
    }
    const secret = crypto.randomBytes(32);
    for (const n of [31, 33]) {
      const bytes = n === 31 ? secret.subarray(0, 31) : Buffer.concat([secret, Buffer.from([9])]);
      assert.throws(
        () => store.openAllWithAdminKeyGrant(`GFADMIN-${legacy.group5(legacy.base32(bytes))}`),
        (e) => e instanceof vc.VaultFormatError
      );
    }
    // Lower case and spaces still parse and open.
    const { adminKey } = await store.rotateAdminKey({ masterPassword: MASTER });
    const typed = adminKey.toLowerCase().replace(/-/g, ' ').replace('gfadmin ', 'gfadmin-');
    store.openAllWithAdminKeyGrant(typed).keys.forEach((k) => k.fill(0));
  } finally {
    rm(dir);
  }
});

test('unlockWithAdmin accepts both kinds (the shared helper) and installs the MRK; openAll does not', async () => {
  const { dir, store, oldKey, currentKey } = await profileIn('both');
  try {
    store.lockNow();
    store.openAllWithAdminKey(currentKey).forEach((k) => k.fill(0));
    assert.equal(store.isUnlocked(), false, 'the grant path is stateless');
    store.unlockWithAdmin(currentKey);
    assert.equal(store.isUnlocked(), true);
    store.lockNow();
    store.unlockWithAdmin(oldKey);
    assert.equal(store.isUnlocked(), true);
    store.lockNow();
    assert.throws(
      () => store.unlockWithAdmin(vc.generateAdminSecret().display),
      (e) => e instanceof vc.VaultAuthError
    );
    assert.equal(store.isUnlocked(), false);
  } finally {
    rm(dir);
  }
});

// ---------------------------------------------------------------------------
// AC12 — compromise rotation
// ---------------------------------------------------------------------------

test('compromiseRotate reports ANY admin lock as revoked (current and both, not only retired), and the rotated manager has no admin fields', async () => {
  const expected = { none: false, retired: true, current: true, both: true };
  for (const state of STATES) {
    const { dir, store } = await profileIn(state);
    try {
      const out = await store.compromiseRotate({
        oldMasterPassword: Buffer.from(MASTER),
        newMasterPassword: Buffer.from('a brand new master password')
      });
      assert.equal(out.revoked.admin, expected[state], `state ${state}`);
      const m = readManager(dir);
      assert.deepEqual(Object.keys(m.mrk).sort(), ['master', 'recovery']);
      assert.equal('adminPublicKeyB64' in m, false);
      assert.equal(store.adminLockState(), 'none');
    } finally {
      rm(dir);
    }
  }
});

// ---------------------------------------------------------------------------
// AC13 — no backup carries an admin lock; old backups still restore
// ---------------------------------------------------------------------------

const ADMIN_FIELDS = (b) => [b.mrk.admin, b.adminPublicKeyB64, b.mrk.adminSecret];

test('exportVault and exportProfile carry no admin field, from a profile in each of the four states', async () => {
  for (const state of STATES) {
    const { dir, store } = await profileIn(state);
    try {
      const single = store.exportVault('global');
      const profile = store.exportProfile().bundle;
      for (const b of [single, profile]) {
        assert.deepEqual(ADMIN_FIELDS(b), [undefined, undefined, undefined], `${state}: no admin field`);
        assert.deepEqual(Object.keys(b.mrk).sort(), ['master', 'recovery']);
        const text = JSON.stringify(b);
        assert.ok(
          !/adminSecret|adminPublicKeyB64|admin-pub|x25519|hkdf-admin/.test(text),
          `${state}: no admin marker anywhere`
        );
      }
    } finally {
      rm(dir);
    }
  }
});

/** An old-shaped bundle: today's export with the retired pair grafted on, as a pre-change build wrote it. */
async function oldShapedBundles() {
  const { dir, store } = await profileIn('none');
  const kp = legacy.newAdminKeypair();
  const seal = legacy.sealToAdminRaw(crypto.randomBytes(32), kp.publicKey, 1); // shape-valid, never opened
  const single = JSON.parse(JSON.stringify(store.exportVault('global')));
  single.mrk.admin = seal;
  single.adminPublicKeyB64 = kp.publicKeyB64;
  const profile = JSON.parse(JSON.stringify(store.exportProfile().bundle));
  profile.mrk.admin = seal;
  profile.adminPublicKeyB64 = kp.publicKeyB64;
  return { dir, single, profile };
}

test('restoring a bundle exported BEFORE the change (carrying the X25519 pair) still succeeds on every real entry point, and the manager on disk holds no admin field', async () => {
  const { dir, single, profile } = await oldShapedBundles();
  const dirs = [dir];
  try {
    const noAdmin = (d) => {
      const m = readManager(d);
      assert.deepEqual(Object.keys(m.mrk).sort(), ['master', 'recovery']);
      assert.equal('adminPublicKeyB64' in m, false);
    };
    // importVault, fresh (adopt)
    {
      const d = tmpDir();
      dirs.push(d);
      const s = vs.load(d, { scryptParams: FAST_SCRYPT, listJars: () => [] });
      const r = await s.importVault(JSON.parse(JSON.stringify(single)), {
        destinationTarget: 'global',
        secret: Buffer.from(MASTER),
        secretKind: 'master'
      });
      assert.equal(r.fresh, true);
      noAdmin(d);
      assert.equal(s.adminLockState(), 'none');
    }
    // importVault, merge into a set-up profile
    {
      const d = tmpDir();
      dirs.push(d);
      const s = vs.load(d, { scryptParams: FAST_SCRYPT, listJars: () => [{ id: 'work' }] });
      await s.setup({ masterPassword: 'destination master' });
      const before = readManager(d);
      const r = await s.importVault(JSON.parse(JSON.stringify(single)), {
        destinationTarget: 'work',
        secret: Buffer.from(MASTER),
        secretKind: 'master'
      });
      assert.equal(r.fresh, false);
      assert.deepEqual(readManager(d), before, 'a merge never touches the destination manager');
      noAdmin(d);
    }
    // restoreProfile, fresh (adopt)
    {
      const d = tmpDir();
      dirs.push(d);
      const s = vs.load(d, { scryptParams: FAST_SCRYPT, listJars: () => [] });
      const preview = await s.previewRestoreBundle(JSON.parse(JSON.stringify(profile)), {
        secret: Buffer.from(MASTER),
        secretKind: 'master'
      });
      const mapping = {};
      for (const l of preview.labels) {
        mapping[l.entryHandle] =
          l.identity.kind === 'global' ? { directive: 'existing', destination: 'global' } : { directive: 'skip' };
      }
      await s.restoreProfile(JSON.parse(JSON.stringify(profile)), {
        secret: Buffer.from(MASTER),
        secretKind: 'master',
        mapping
      });
      noAdmin(d);
      assert.equal(s.adminLockState(), 'none');
    }
    // restoreProfile, merge
    {
      const d = tmpDir();
      dirs.push(d);
      const s = vs.load(d, { scryptParams: FAST_SCRYPT, listJars: () => [{ id: 'work' }] });
      await s.setup({ masterPassword: 'destination master' });
      const preview = await s.previewRestoreBundle(JSON.parse(JSON.stringify(profile)), {
        secret: Buffer.from(MASTER),
        secretKind: 'master'
      });
      const mapping = {};
      for (const l of preview.labels) {
        mapping[l.entryHandle] =
          l.identity.kind === 'global' ? { directive: 'existing', destination: 'work' } : { directive: 'skip' };
      }
      await s.restoreProfile(JSON.parse(JSON.stringify(profile)), {
        secret: Buffer.from(MASTER),
        secretKind: 'master',
        mapping
      });
      noAdmin(d);
    }
  } finally {
    dirs.forEach(rm);
  }
});

// Silence the unused-import lint for helpers kept for readability.
void path;
