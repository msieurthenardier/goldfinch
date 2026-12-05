# Behavior Test: An old admin key keeps working, a retired lock is flagged, and a new key opens every vault

**Slug**: `vault-admin-key-transition`
**Status**: active
**Created**: 2026-12-05
**Last Run**: 2026-12-05: **pass, 9/9 checkpoints**, on the Mission 25 Flight 1 working tree (legs `admin-secret` and `retired-lock-warning`, uncommitted, on `97427a1`). [run log](vault-admin-key-transition/runs/2026-12-05-21-07-33.md)

> Drafted at Mission 25 Flight 1 planning; finalised in leg `retired-lock-warning`. Contracts it depends on are
> the flight's DD10: `#vault-indicator.vault-retired-lock`, `#vault-indicator-note` text, the `GFADMIN-` key
> prefix, `vaultUnlock`'s `{ unlocked: [...] }`, `internal-vault-state`'s `adminLock` values, and the fixture
> script's subcommands.

## Intent

Verify on the running browser that the vault admin key transition behaves for real. A profile
carrying an old X25519 admin lock:
- keeps opening every vault through admin automation with the old key;
- shows the warning dot and its accessible note in both lock states.

After the lock is replaced (with the app closed, by the fixture script):
- the dot is gone;
- the old key opens nothing;
- the new `GFADMIN-` key opens every vault, including a jar vault created after it was minted.

After Remove, nothing is flagged and no admin key opens anything.

This needs the real app because the indicator is chrome DOM fed by a main-side push, and admin
`vaultUnlock` runs through the MCP server, the vault context and the store together. Replace and
Remove through the step-up sheet are unscriptable (the sheet is unobservable at every tier), so the
spec drives those transitions offline and leaves the live, restart-free clear to the HAT.

## Preconditions

- **Scratch profile only.** `XDG_CONFIG_HOME` points at a fresh temp directory, so the dev profile is
  `$XDG_CONFIG_HOME/goldfinch-dev`. Never the operator's real profile.
- **Fixture script**: `tests/behavior/fixtures/vault-admin-key/fixture.mjs` (README beside it). Run it as
  `XDG_CONFIG_HOME=$SCRATCH node tests/behavior/fixtures/vault-admin-key/fixture.mjs <subcommand>` from the repo
  root, **with the app closed**; it prints JSON. `$SCRATCH` must be an existing scratch directory (never
  `~/.config`; the script refuses). Subcommands:
  - `legacy-setup`: write a whole retired-lock profile through the independent raw-`node:crypto` oracle
    (master password `M`, a recovery envelope, an X25519 admin seal with its public key, and a global vault
    holding one login). Prints `{ userData, masterPassword, oldKey }`.
  - `replace`: `rotateAdminKey` with `M`. Prints `{ newKey }`.
  - `add-jar <name>`: create the jar through the app's jar store (`appDb.open`, `jars.load`, `jars.add`, re-read to
    confirm), then its vault with one login. Prints `{ jarId, name }`. **Use the printed `jarId`**: the jar store
    mints it from the name (a slug collision adds `-1`). The admin unlock opens only registered jars.
  - `export <path>`: unlock with `M` and write a profile backup to `<path>`.
  - `remove`: `removeAdminKey` with `M`.
  - `inspect [<bundle path>]`: print `{ mrkKeys, hasAdminPublicKeyB64 }` for `manager.json` or, if given, a backup file.
- Launch command: `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 npm run dev:automation`.
  Capture the bearer admin key from the `AUTOMATION_DEV_MINT` line on each launch, and attach with
  `connectAutomation()` (`scripts/lib/mcp-client.mjs`). **Never** use a registered MCP server.
- The admin bearer key (automation) and the vault admin key (`oldKey`/`newKey`) are different secrets.
  The bearer key attaches the session; the vault key is `vaultUnlock`'s `accessKey`.
- No reveal-gate dialog is expected: no step reads a secret or mints a key in the app.

## Observables Required

- mcp (`vaultUnlock`, `vaultList`, `getChromeTarget`, `readDom`, `evaluate`, `openTab`, `enumerateTabs`)
- shell (fixture script JSON output; app launch and quit; `jq` over `manager.json`)
- filesystem (`<profile>/vaults/manager.json`)

## Steps

| # | Actions | Expected Results |
|---|---------|------------------|
| 1 | With the app closed, run the fixture `legacy-setup` then `inspect`. | `inspect` shows `mrk` keys `master`, `recovery`, `admin`, and `adminPublicKeyB64` present; no `adminSecret`. `oldKey` is 64 characters and does not start with `GFADMIN-`. |
| 2 | Launch the app and attach with the admin bearer key. `getChromeTarget`; `evaluate` on the chrome: the class list, `aria-describedby` and `aria-label` of `#vault-indicator`, and whether `#vault-indicator-note` exists and its text. `captureWindow`; chrome `readAxTree`, reading the indicator node's computed `name` and `description` fields. | The indicator is visible and locked, and its class list contains `vault-retired-lock`. Its `aria-describedby` names `vault-indicator-note`, whose text is `Admin key uses retired encryption`, and the AX node's computed description is that text. `aria-label` is `Vault locked`. The screenshot shows a small red dot on the lock. [a11y] |
| 3 | `vaultUnlock` with `accessKey = oldKey`; then `vaultList`. | `unlocked` names the global vault; `vaultList` lists the fixture login (metadata only, no password). |
| 4 | Open `goldfinch://vault` through the chrome's trusted tab creation (chrome `evaluate` `createTab('goldfinch://vault', null, { trusted: true })`, then `enumerateTabs` and `activateTab`); `evaluate` on it: `await window.goldfinchInternal.vaultState()`. | `adminLock` is `retired` and `adminProvisioned` is `true`. `readDom` of the (locked) page contains a `.vault-admin-status.warn` element whose text ends `Unlock to replace or remove it.` |
| 5 | Quit the app. Run fixture `replace`, then `add-jar "Late Jar"` (note the printed `jarId`), then `inspect`. Then `export <scratch>/backup.json` and `inspect <scratch>/backup.json`. | `inspect` shows `mrk` keys `master`, `recovery`, `adminSecret`; **no** `admin` key and **no** `adminPublicKeyB64`. `newKey` starts with `GFADMIN-`. The backup's `mrk` has `master` and `recovery` only, and no `adminPublicKeyB64`. |
| 6 | Relaunch, attach (new bearer key from this launch's mint line), `evaluate` on the chrome as in step 2. | The class list does **not** contain `vault-retired-lock`; `#vault-indicator-note` is present with empty text, and the AX node has no computed description. The screenshot shows the lock with no dot. The indicator still shows locked. [a11y] |
| 7 | `vaultUnlock` with `accessKey = oldKey`. | `unlocked` is empty (`[]`). |
| 8 | `vaultUnlock` with `accessKey = newKey`; `vaultList`. | `unlocked` names the global vault **and** `<jar id>`, the jar vault created after the key was minted; the listing shows both fixture logins. |
| 9 | Quit. Run fixture `remove`, then `inspect`. Relaunch, attach, `evaluate` on the indicator as in step 2, then `vaultUnlock` with `newKey`, then with `oldKey`. | `inspect` shows `mrk` keys `master`, `recovery` only. No `vault-retired-lock` class, and the note is present with empty text. Both `vaultUnlock` calls return `unlocked: []`. |
| 10 | Quit the app; delete the scratch profile directory. | (cleanup) |

## Out of Scope

- **Replace and Remove through the UI, and the dot clearing without a restart**: these are `[by-eye]` in
  the flight's HAT leg, because the step-up sheet is unscriptable.
- **The dot's look and colour, the menu's note and Review item, the vault page notice and the one-time key
  display**: `[by-eye]`.
- **Backups exported while a retired lock is still on disk**: a unit test on both export paths.
- **An older build ignoring the new slot**: measured once in leg `admin-secret` against a `main` worktree.
