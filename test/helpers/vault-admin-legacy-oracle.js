'use strict';

// An INDEPENDENT oracle for a profile that holds the RETIRED X25519 admin lock (Mission 25 Flight 1,
// leg `admin-secret`, AC3). Production no longer contains any code that writes an X25519 lock, so the
// "an old admin key keeps working" tests need a builder that is not production code. Raw `node:crypto`
// and `node:fs` only: it NEVER requires vault-crypto, vault-store or anything that does, so a bug the
// reader and a writer share cannot hide in a fixture this file built. It reuses `vault-oracle.js`
// (itself raw) for the `.gfvault` document and the seal / open pieces.
//
// The strings below ARE the format. They are written out literally and checked against vault-crypto's
// constants by `vault-admin-legacy-oracle.test.js` (a drift guard).
//
//   master envelope    { keyId 'master', type 'scrypt', salt, iv, ct, tag }
//                      key = scrypt(password, salt, 32, { N, r, p, maxmem }); AAD `gfvault/env/<v>/scrypt/master`
//   recovery envelope  { keyId 'recovery', type 'hkdf-recovery', salt, iv, ct, tag }
//                      key = HKDF-SHA256(material, salt, info `gfvault/recovery/v1`); AAD `gfvault/env/<v>/hkdf-recovery/recovery`
//   admin seal         { keyId 'admin-pub', type 'x25519', salt, epk (SPKI DER base64), iv, ct, tag }
//                      key = HKDF-SHA256(ECDH(ephemeral private, admin public), salt, info `gfvault/admin-seal/v1`)
//                      AAD `gfvault/env/<v>/x25519/admin-pub`
//   manager document   { format 'gfmanager', version, kdf, adminPublicKeyB64, mrk }

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const oracle = require('./vault-oracle');

const LITERALS = Object.freeze({
  HKDF_RECOVERY_INFO: 'gfvault/recovery/v1',
  HKDF_ADMIN_INFO: 'gfvault/admin-seal/v1',
  KEYID_MASTER: 'master',
  KEYID_RECOVERY: 'recovery',
  KEYID_ADMIN: 'admin-pub',
  TYPE_MASTER: 'scrypt',
  TYPE_RECOVERY: 'hkdf-recovery',
  TYPE_ADMIN: 'x25519'
});

const FAST = { algo: 'scrypt', N: 2 ** 12, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const envAad = (version, type, keyId) => Buffer.from(`gfvault/env/${version}/${type}/${keyId}`);
const hkdf = (secret, salt, info) => Buffer.from(crypto.hkdfSync('sha256', secret, salt, Buffer.from(info), 32));

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
const group5 = (s) => s.match(/.{1,5}/g).join('-');

/** An X25519 sealing of `mrk` to `publicKey` (a KeyObject), bound to manager `version`. */
function sealToAdminRaw(mrk, publicKey, version) {
  const eph = crypto.generateKeyPairSync('x25519');
  const shared = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey });
  const salt = crypto.randomBytes(16);
  const wrapKey = hkdf(shared, salt, LITERALS.HKDF_ADMIN_INFO);
  return {
    keyId: LITERALS.KEYID_ADMIN,
    type: LITERALS.TYPE_ADMIN,
    salt: salt.toString('base64'),
    epk: eph.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    ...oracle.seal(mrk, wrapKey, envAad(version, LITERALS.TYPE_ADMIN, LITERALS.KEYID_ADMIN))
  };
}

/** A fresh admin keypair in the retired string formats (`privateKeyB64` is the old operator-held key). */
function newAdminKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  return {
    publicKey,
    privateKey,
    publicKeyB64: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privateKeyB64: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')
  };
}

/**
 * Build a whole retired-lock profile under `<dir>/vaults/`: `manager.json` and `global.gfvault`.
 * `managerVersion` and `globalVersion` are independent (the manager's AAD binds the former).
 * `admin: false` builds the same profile with no admin pair at all.
 * @returns {Promise<{ dir: string, mrk: Buffer, adminKey: string, adminPublicKeyB64: string,
 *   recoveryDisplay: string, recoveryMaterial: Buffer, vaultKey: Buffer, manager: object }>}
 */
async function buildLegacyProfile({
  dir,
  masterPassword,
  items = [],
  managerVersion = 1,
  globalVersion = 1,
  kdf = FAST,
  admin = true,
  mrk = crypto.randomBytes(32)
}) {
  const salt = crypto.randomBytes(16);
  const masterKey = await new Promise((resolve, reject) =>
    crypto.scrypt(masterPassword, salt, 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: kdf.maxmem }, (e, k) =>
      e ? reject(e) : resolve(k)
    )
  );
  const master = {
    keyId: LITERALS.KEYID_MASTER,
    type: LITERALS.TYPE_MASTER,
    salt: salt.toString('base64'),
    ...oracle.seal(mrk, masterKey, envAad(managerVersion, LITERALS.TYPE_MASTER, LITERALS.KEYID_MASTER))
  };
  const recoveryMaterial = crypto.randomBytes(20);
  const rsalt = crypto.randomBytes(16);
  const recovery = {
    keyId: LITERALS.KEYID_RECOVERY,
    type: LITERALS.TYPE_RECOVERY,
    salt: rsalt.toString('base64'),
    ...oracle.seal(
      mrk,
      hkdf(recoveryMaterial, rsalt, LITERALS.HKDF_RECOVERY_INFO),
      envAad(managerVersion, LITERALS.TYPE_RECOVERY, LITERALS.KEYID_RECOVERY)
    )
  };
  const manager = { format: 'gfmanager', version: managerVersion, kdf, mrk: { master, recovery } };
  let adminKey = null;
  let adminPublicKeyB64 = null;
  if (admin) {
    const kp = newAdminKeypair();
    manager.adminPublicKeyB64 = kp.publicKeyB64;
    manager.mrk.admin = sealToAdminRaw(mrk, kp.publicKey, managerVersion);
    adminKey = kp.privateKeyB64;
    adminPublicKeyB64 = kp.publicKeyB64;
  }
  fs.mkdirSync(path.join(dir, 'vaults'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'vaults', 'manager.json'), JSON.stringify(manager));
  const built = oracle.buildDoc({ version: globalVersion, vaultId: 'global', mrk, items, kdf });
  oracle.writeDoc(dir, 'global', built.doc);
  return {
    dir,
    mrk,
    adminKey,
    adminPublicKeyB64,
    recoveryDisplay: group5(base32(recoveryMaterial)),
    recoveryMaterial,
    vaultKey: built.vaultKey,
    manager
  };
}

/** Write a jar vault (any version) under the oracle's `mrk`, so a retired-lock key can open it. */
function addJarVault({ dir, id, mrk, items, version = 1 }) {
  const built = oracle.buildDoc({ version, vaultId: id, mrk, items });
  oracle.writeDoc(dir, id, built.doc);
  return built.vaultKey;
}

/**
 * Add the retired X25519 pair to an existing manager object (as an older build would have), returning
 * the old key string. For the `both` state tests and old-shaped bundles.
 */
function addLegacyAdminPair(manager, mrk) {
  const kp = newAdminKeypair();
  manager.adminPublicKeyB64 = kp.publicKeyB64;
  manager.mrk.admin = sealToAdminRaw(mrk, kp.publicKey, manager.version);
  return kp.privateKeyB64;
}

/** Seal with an arbitrary public key string (SPKI DER base64), for the crypto round-trip tests. */
const importPublic = (b64) => crypto.createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' });

module.exports = {
  LITERALS,
  FAST,
  base32,
  group5,
  newAdminKeypair,
  sealToAdminRaw,
  importPublic,
  buildLegacyProfile,
  addJarVault,
  addLegacyAdminPair
};
