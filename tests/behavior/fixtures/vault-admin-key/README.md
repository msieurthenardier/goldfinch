# vault-admin-key fixture

Fixture script for the [`vault-admin-key-transition`](../../vault-admin-key-transition.md) behavior test
(Mission 25, Flight 1). It builds and edits a scratch dev profile's vault files **with the app closed** and
prints JSON, so the spec can drive the admin-key transition (retired X25519 lock, Replace, Remove, backups)
without the step-up sheet, which is unobservable.

## Invocation

```
XDG_CONFIG_HOME=<scratch dir> node tests/behavior/fixtures/vault-admin-key/fixture.mjs <subcommand> [args]
```

`XDG_CONFIG_HOME` must be an **existing directory** and **not the real config directory** (`~/.config`); the
script exits 2 otherwise. The profile it edits is `<XDG_CONFIG_HOME>/goldfinch-dev`, the same one
`npm run dev:automation` uses when launched with the same `XDG_CONFIG_HOME`. The master password is fixed
(`fixture master password 1`, printed by `legacy-setup`).

| Subcommand | Does | Prints |
|---|---|---|
| `legacy-setup` | Writes a whole retired-lock profile through the independent raw-`node:crypto` oracle (`test/helpers/vault-admin-legacy-oracle.js`): master + recovery envelopes, an X25519 admin lock, a global vault with one login. Refuses if `manager.json` exists. | `{ userData, masterPassword, oldKey }` (`oldKey` is the 64-character legacy key) |
| `replace` | Unlocks with the master password and runs `rotateAdminKey`. | `{ newKey, adminLock }` (`newKey` starts with `GFADMIN-`) |
| `add-jar <name>` | `appDb.open` → `jars.load` → `jars.add(name)` → re-read `jars.list()` to confirm → create the jar's vault with one login → `appDb.close`. | `{ jarId, name }`; use the printed id (a slug collision adds `-1`) |
| `remove` | Unlocks and runs `removeAdminKey`. | `{ adminLock: 'none' }` |
| `export <path>` | Unlocks and writes a profile backup bundle (JSON) to `<path>`. | `{ path, vaults }` |
| `inspect [<bundle>]` | Reads `manager.json` (or the bundle) without unlocking. | `{ source, mrkKeys, hasAdminPublicKeyB64 }` |

Node prints an `ExperimentalWarning` for SQLite on stderr; ignore it.

## Dependencies

It requires `src/main/app-db.js`, `src/main/jars.js`, `src/main/vault/vault-store.js` and the test oracle
`test/helpers/vault-admin-legacy-oracle.js` (an old-shaped profile cannot be produced by the store any more).
