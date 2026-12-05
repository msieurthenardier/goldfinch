'use strict';

// vault-crypto with the version-1 call arguments filled in (leg `vault-binding`, AC4).
// vault-crypto no longer defaults a version or a vault id; the many direct crypto tests
// were written when it did. This wrapper supplies version 1 and one fixed test vault id
// to every call that omits them, and passes everything else through untouched, so the
// assertions in those tests stand exactly as written. Tests of the new explicit
// behaviour use the raw module (`.raw`).

const raw = require('../../src/main/vault/vault-crypto');
const legacy = require('./vault-admin-legacy-oracle');

const TEST_VAULT_ID = 'test-vault';

module.exports = {
  ...raw,
  raw,
  TEST_VAULT_ID,
  encryptItems: (payload, key, version = 1, vaultId = TEST_VAULT_ID) =>
    raw.encryptItems(payload, key, version, vaultId),
  decryptItems: (blob, key, version = 1, vaultId = TEST_VAULT_ID) => raw.decryptItems(blob, key, version, vaultId),
  serializeVault: (obj, opts = {}) => raw.serializeVault(obj, { version: 1, ...opts }),
  wrapMaster: (key, pw, opts = {}) => raw.wrapMaster(key, pw, { version: 1, ...opts }),
  unwrapMaster: (env, pw, opts = {}) => raw.unwrapMaster(env, pw, { version: 1, ...opts }),
  wrapRecovery: (key, material, opts = {}) => raw.wrapRecovery(key, material, { version: 1, ...opts }),
  unwrapRecovery: (env, material, opts = {}) => raw.unwrapRecovery(env, material, { version: 1, ...opts }),
  // The retired X25519 lock has no production writer: these three come from the independent oracle
  // (raw node:crypto), and only the READ path (`openAdminSeal`) is production code.
  sealToAdmin: (key, pub, opts = {}) => legacy.sealToAdminRaw(key, pub, opts.version ?? 1),
  generateAdminKeypair: () => legacy.newAdminKeypair(),
  importAdminPublicKey: (b64) => legacy.importPublic(b64),
  openAdminSeal: (env, priv, opts = {}) => raw.openAdminSeal(env, priv, { version: 1, ...opts })
};
