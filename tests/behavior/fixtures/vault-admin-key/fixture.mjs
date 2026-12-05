#!/usr/bin/env node
// Fixture script for the vault-admin-key-transition behavior test (Mission 25 Flight 1).
//
// Drives the Electron-free VaultStore (and the retired-lock oracle) against the DEV profile's
// `vaults/` directory, with the app CLOSED, and prints JSON. The dev profile is
// `<XDG_CONFIG_HOME>/goldfinch-dev` (docs/dev-testing.md); XDG_CONFIG_HOME must be an EXISTING
// directory that is not the operator's real config directory.
//
// USAGE (XDG_CONFIG_HOME=<scratch dir> in the environment):
//   node fixture.mjs legacy-setup          profile with a retired X25519 admin lock; prints { oldKey }
//   node fixture.mjs replace               Replace the admin key (step-up with M); prints { newKey }
//   node fixture.mjs add-jar <name>        create a jar and its vault; prints { jarId, name }
//   node fixture.mjs remove                Remove the admin key
//   node fixture.mjs export <path>         write a profile backup bundle (JSON) to <path>
//   node fixture.mjs inspect [<bundle>]    key names under mrk and whether adminPublicKeyB64 exists
//
// The master password is fixed (`M`, below): this is a throwaway scratch profile.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../..');
const appDb = require(path.join(ROOT, 'src/main/app-db.js'));
const jars = require(path.join(ROOT, 'src/main/jars.js'));
const vaultStore = require(path.join(ROOT, 'src/main/vault/vault-store.js'));
const legacy = require(path.join(ROOT, 'test/helpers/vault-admin-legacy-oracle.js'));

export const M = 'fixture master password 1';

function fail(msg, code = 2) {
  console.error(msg);
  process.exit(code);
}

/** The dev profile directory, after refusing anything but an existing scratch XDG_CONFIG_HOME. */
function userDataDir() {
  const xdg = process.env.XDG_CONFIG_HOME;
  if (!xdg) fail('XDG_CONFIG_HOME is not set: point it at an existing scratch directory.');
  let real;
  try {
    real = fs.realpathSync(xdg);
  } catch {
    fail(`XDG_CONFIG_HOME "${xdg}" does not exist.`);
  }
  if (!fs.statSync(real).isDirectory()) fail(`XDG_CONFIG_HOME "${xdg}" is not a directory.`);
  const realConfig = path.join(os.homedir(), '.config');
  let realConfigResolved = realConfig;
  try {
    realConfigResolved = fs.realpathSync(realConfig);
  } catch {
    // no real config dir: nothing to collide with
  }
  if (real === realConfigResolved || real === path.resolve(realConfig)) {
    fail(`Refusing to run against ${real}: that is the real config directory. Use a scratch directory.`);
  }
  return path.join(real, 'goldfinch-dev');
}

const login = (id, title) => ({ type: 'login', id, title, username: 'fixture-user', password: 'fixture-password' });

function openStore(dir) {
  return vaultStore.load(dir, { listJars: () => jars.list(), getAutoLockMinutes: () => 10 });
}

async function unlockedStore(dir) {
  appDb.open(dir);
  jars.load(dir);
  const store = openStore(dir);
  if (!store.isSetUp()) fail('no vault manager here: run legacy-setup first.', 1);
  await store.unlock(M);
  return store;
}

function summarize(manager) {
  return {
    mrkKeys: Object.keys(manager.mrk || {}).sort(),
    hasAdminPublicKeyB64: manager.adminPublicKeyB64 !== undefined
  };
}

const commands = {
  async 'legacy-setup'() {
    const dir = userDataDir();
    const managerFile = path.join(dir, 'vaults', 'manager.json');
    if (fs.existsSync(managerFile)) fail(`${managerFile} already exists: use a fresh scratch directory.`, 1);
    const fx = await legacy.buildLegacyProfile({
      dir,
      masterPassword: M,
      managerVersion: 1,
      admin: true,
      items: [login('g1', 'Fixture Global Login')]
    });
    console.log(JSON.stringify({ userData: dir, masterPassword: M, oldKey: fx.adminKey }));
  },

  async replace() {
    const dir = userDataDir();
    const store = await unlockedStore(dir);
    try {
      const { adminKey } = await store.rotateAdminKey({ masterPassword: M });
      console.log(JSON.stringify({ newKey: adminKey, adminLock: store.adminLockState() }));
    } finally {
      store.lockNow();
      appDb.close();
    }
  },

  async 'add-jar'(name) {
    if (!name) fail('usage: add-jar <name>');
    const dir = userDataDir();
    // Order: open the app database (jars.load throws without it), load (seeds the default jars on a fresh
    // database), add (the jar store mints the id from the name and saves), re-read to confirm (save() swallows
    // errors), then create the jar's vault.
    appDb.open(dir);
    try {
      jars.load(dir);
      const added = jars.add(name);
      const entry = jars.list().find((j) => j.id === (added && added.id !== undefined ? added.id : added));
      if (!entry) fail(`jar "${name}" was not saved.`, 1);
      const store = openStore(dir);
      if (!store.isSetUp()) fail('no vault manager here: run legacy-setup first.', 1);
      await store.unlock(M);
      store.saveItem(entry.id, login('j1', `Fixture Jar Login (${entry.name})`));
      store.lockNow();
      console.log(JSON.stringify({ jarId: entry.id, name: entry.name }));
    } finally {
      appDb.close();
    }
  },

  async remove() {
    const dir = userDataDir();
    const store = await unlockedStore(dir);
    try {
      await store.removeAdminKey({ masterPassword: M });
      console.log(JSON.stringify({ adminLock: store.adminLockState() }));
    } finally {
      store.lockNow();
      appDb.close();
    }
  },

  async export(target) {
    if (!target) fail('usage: export <path>');
    const dir = userDataDir();
    const store = await unlockedStore(dir);
    try {
      const { bundle } = store.exportProfile();
      fs.writeFileSync(target, JSON.stringify(bundle), { mode: 0o600 });
      console.log(JSON.stringify({ path: target, vaults: bundle.vaults.length }));
    } finally {
      store.lockNow();
      appDb.close();
    }
  },

  async inspect(bundlePath) {
    if (bundlePath) {
      console.log(JSON.stringify({ source: 'bundle', ...summarize(JSON.parse(fs.readFileSync(bundlePath, 'utf8'))) }));
      return;
    }
    const dir = userDataDir();
    const file = path.join(dir, 'vaults', 'manager.json');
    if (!fs.existsSync(file)) fail(`no manager.json under ${dir}/vaults.`, 1);
    console.log(JSON.stringify({ source: 'manager', ...summarize(JSON.parse(fs.readFileSync(file, 'utf8'))) }));
  }
};

const [sub, ...rest] = process.argv.slice(2);
if (!sub || !Object.prototype.hasOwnProperty.call(commands, sub)) {
  fail(`usage: node fixture.mjs <${Object.keys(commands).join('|')}> [args]`);
}
Promise.resolve(commands[sub](...rest)).catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
