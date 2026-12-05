'use strict';

// Profiles in each admin-lock state (`none`, `retired`, `current`, `both`) at a chosen manager
// version, for the admin-secret suites (Mission 25 Flight 1, leg `admin-secret`). A retired X25519
// pair always comes from the independent oracle (`vault-admin-legacy-oracle.js`); the symmetric slot
// from the store's own Replace. The store is returned UNLOCKED.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const vs = require('../../src/main/vault/vault-store');
const legacy = require('./vault-admin-legacy-oracle');

const FAST_SCRYPT = { algo: 'scrypt', N: 2 ** 12, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const MASTER = 'correct horse battery staple';
const JARS = [{ id: 'work', name: 'Work', color: '#2196f3' }];
const STATES = ['none', 'retired', 'current', 'both'];

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gf-vault-admin-'));
}
function rm(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}
function makeStore(dir, overrides = {}) {
  return vs.load(dir, {
    scryptParams: FAST_SCRYPT,
    getAutoLockMinutes: () => 10,
    listJars: () => JARS,
    ...overrides
  });
}
const vaultPath = (dir, id) => path.join(dir, 'vaults', `${id}.gfvault`);
const managerPath = (dir) => path.join(dir, 'vaults', 'manager.json');
const readManager = (dir) => JSON.parse(fs.readFileSync(managerPath(dir), 'utf8'));
const readVaultBytes = (dir, id) => fs.readFileSync(vaultPath(dir, id));
const loginItem = (overrides = {}) => ({
  type: 'login',
  title: 'Example',
  username: 'u',
  password: 'hunter2',
  ...overrides
});

/**
 * A profile in the named admin state, at the named manager version, with an UNLOCKED store.
 * Retired pairs come from the oracle; the symmetric slot from the store's own Replace.
 * @returns {Promise<{ dir: string, store: any, oldKey: string|null, currentKey: string|null }>}
 */
async function profileIn(state, { managerVersion = 1 } = {}) {
  const dir = tmpDir();
  const fx = await legacy.buildLegacyProfile({
    dir,
    masterPassword: MASTER,
    managerVersion,
    admin: state === 'retired',
    items: [loginItem({ id: 'g1', title: 'GlobalKept' })]
  });
  legacy.addJarVault({ dir, id: 'work', mrk: fx.mrk, items: [loginItem({ id: 'w1', title: 'WorkKept' })] });
  const store = makeStore(dir);
  await store.unlock(MASTER);
  let oldKey = state === 'retired' ? fx.adminKey : null;
  let currentKey = null;
  if (state === 'current' || state === 'both') {
    currentKey = (await store.rotateAdminKey({ masterPassword: MASTER })).adminKey;
  }
  if (state === 'both') {
    const m = readManager(dir);
    oldKey = legacy.addLegacyAdminPair(m, fx.mrk);
    fs.writeFileSync(managerPath(dir), JSON.stringify(m));
  }
  assert.equal(store.adminLockState(), state, 'the fixture reached the requested state');
  return { dir, store, oldKey, currentKey };
}

module.exports = {
  FAST_SCRYPT,
  MASTER,
  JARS,
  STATES,
  tmpDir,
  rm,
  makeStore,
  vaultPath,
  managerPath,
  readManager,
  readVaultBytes,
  loginItem,
  profileIn
};
