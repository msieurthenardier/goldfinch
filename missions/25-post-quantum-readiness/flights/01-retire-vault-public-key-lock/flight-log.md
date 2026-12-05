# Flight Log: Retire the Vault's Public-Key Lock

**Flight**: [Retire the Vault's Public-Key Lock](flight.md)

## Summary

Planning complete; two Architect design reviews incorporated (2026-12-05). Both autonomous legs landed the same day:
`admin-secret` (the symmetric `GFADMIN-` admin key; no X25519 writer; exports carry no admin lock; a grant fails
closed when its lock is replaced) and `retired-lock-warning` (the indicator dot, note and menu entry, the vault page
status, Remove through the step-up sheet, broadcasts, docs). The behavior test `vault-admin-key-transition` passed
9/9. The flight Reviewer confirmed the flight with no blocking issues. The HAT leg remains.

---

## Planning Notes (2026-12-05)

### Code interrogation: admin lock readers and writers

**Writers**
- `setup` (`vault-store.js:1597`, `:1611`, `:1617-1618`) mints and seals, and returns `adminPrivateKeyB64`.
  The caller discards it (`register-overlay-ipc.js:290`, `:307-313`).
- `rotateAdminKey` (`:2052-2079`): master-password step-up (`:2061`), new keypair (`:2067`), seal (`:2073`),
  public key (`:2074`). It is also the from-scratch provision.

**Readers**
- `unlockWithAdmin` (`:1698-1714`) has no production caller.
- `openAllWithAdminKey` (`:4517-4558`) is the automation path.
- `adminPublicKey()` (`:4496-4498`).
- `_exportVault` (`:2486`, `:2496-2501`) and `_exportProfile` (`:2561`, `:2665-2670`) copy the pair.
- `validateBundleEnvelope` (`:756-770`) and `normalizeRestoreBundle` (`:856`, `:898`) validate it and pass it
  through.
- `register-vault-ipc.js:321-325` (`adminProvisioned`).
- `vault-context.js:259`, `:335` (the rotation re-check).

**Droppers**
- `compromiseRotate` writes no admin slot (`:2354-2376`) and reports `revoked.admin` (`:2419`).
- `_adoptManagerCore` writes no admin fields (`:2711-2720`).

**Versions**
- `MANAGER_VERSION = 1` (`:107`), `MANAGER_VERSION_V2 = 2` (`:111`), readable `{1,2}` (`:112`). v1 and v2 have the
  same shape; the version is bound in every manager envelope's AAD (`vault-crypto.js:186-188`).
- `BUNDLE_VERSION = 1` (`:120`, single vault) and `BUNDLE_VERSION_V2 = 2` (`:136`, profile).

**Unknown `mrk.*` keys** are kept by `_readManager` (`:1228`, returns the document unchanged) and by
`validateBundleEnvelope`.
- `normalizeRestoreBundle` passes `mrk` whole (`:855`, `:897`), but copies top-level fields by name.
- In-place writers keep an unknown slot; rebuilding writers drop it (see the flight's Platform check).

**Old key format**
- Private key: base64 PKCS8 DER, 64 characters, prefix `MC4CAQAwBQYDK2VuBCIE`.
- Public key: SPKI, 60 characters, prefix `MCowBQYDK2VuAyEA`.
- Measured with Node.

**Recovery key, for comparison**
- 20 bytes, base32 grouped by 5 (`vault-crypto.js:646-664`).
- HKDF info constants (`:79-81`): `gfvault/recovery/v1`, `gfvault/access/v1`, `gfvault/admin-seal/v1`.
- Envelope ids and types (`:84-92`).

**UI**
- Vault page Master-key section (`pages/vault.js:1060-1110`, label at `:1090`).
- `internal-vault-request-rotate-admin` (`internal-preload.js:918`; `register-browser-ipc.js:615-618`) → chrome
  `vault-request-rotate-admin` (`chrome-preload.js:436`) → `vault-stepup` mode `rotate-admin`
  (`vault-controller.js:642`) → `menu-overlay:vault-rotate-admin` (`register-overlay-ipc.js:497-530`) →
  `vault-adminkey-show` (`:515`; `menu-overlay.js:1613-1665`; `src/shared/vault-adminkey-template.js`).
- Copy goes through `menu-overlay:copy-text` → `secretClipboard.write(…, {secret:true})`.
- The vault admin key is NOT the automation bearer admin key (`automationKeyState.adminKeyEnabled`,
  `mcp-server.js` `mintAdminKey`). Do not conflate them.
- Reveal gate: `menu-overlay:vault-rotate-admin` is not gated (`reveal-gate-wiring-invariant.test.js:147-156`).

**Indicator**
- `src/shared/vault-indicator-model.js` takes `{setUp, unlocked, automationHeld}`.
- `vault-controller.js:421-436` renders it.
- The automation-held badge is `#vault-indicator.vault-automation-held::after` (`styles.css:2134-2144`).
- Menu: `page-context-model.js:69-88`; dispatch `overlay-dispatch.js:269-271`.
- `vault-lock-state` consumers: `chrome-preload.js:442-443` → `vault-controller.js`; `vault-lock-state-get` is a
  `chrome`-class channel (`ipc-channel-table.js:78`).

**Tests touching the admin lock**
- Store and crypto: `vault-admin-key-provision` (7), `vault-manager-v2` (17; hand-built seal at :110-111),
  `vault-crypto` (:140, :287, :302), `vault-binding` (:82-91), `vault-store` (:56, :109, :233, :817),
  `vault-context` (:320, :348, :820), `vault-key-rotation` (:334), `vault-compromise-rotate` (:201, :315),
  `vault-bundle-v2` (:81, :179, :468), `vault-export-import` (:179, :239, :341), `vault-format-v2` (:189),
  `vault-upgrade`, `vault-store-onunlock`.
- IPC and UI: `vault-admin-key-handlers` (5), `register-vault-ipc` (:258, :276), `vault-adminkey-template` (5).
- Helpers: `vault-crypto-v1.js:28-29` and `vault-profile-fixture.js:97`/`:117`.
- The oracle (`vault-oracle.js`) writes no manager and no seal. The v1 vector has no admin envelope.

**Docs to update**
- `docs/vault.md`: :24; On-disk format :52 (:65-69, :74-90); :131, :162-163, :172, :178, :183; Key hierarchy :291
  (:300, :305-307, :317); Unlock lifecycle :324; Fill trust boundary :424-437, :465-477; MCP surface :678
  (:692-694); Portability :1288 (:1302-1304, :1343, :1353-1367); restore :1426; Rotation & recovery :1599 (:1611,
  :1614-1626, :1634, :1644, :1656-1662); Lifecycle :1666; Threat model :1679 (:1682-1692, :1704-1729, :1753, :1763,
  :1787-1791).
- `docs/mcp-automation.md`: :921 (:946-949, :1000), possibly :403 and :680.
- Code strings: `mcp-tools.js:698`, `:709`; `mcp-server.js:197`; `vault-context.js:319`.
- **Unbacked doc claim found:** `docs/vault.md` ~1789 says the Automation page "recommends against embedding [the
  admin key] in config"; no such text exists in `pages/automation.js`. Fix the doc in leg 2.

### Operator rulings at planning

- Mission ruling 8 superseded: no backup carries an admin lock.
- Mission ruling 9: an older build ignores the new slot; no manager version change.
- HAT leg included.

### Release-note text (for release-prep; finalise in leg 2)

> **Before you upgrade.** If you use an admin key for vault automation, an earlier Goldfinch build cannot use a
> key you create with this version; your existing admin key keeps working here until you replace it. Vault backups
> exported by earlier versions carry an encryption lock that a future quantum computer could open; after
> upgrading, use **Rotate Everything…** on the vault page (Master-key management), export a fresh backup, and delete the older ones.

---

## Flight Director Notes

- 2026-12-05: phase file `.flightops/agent-crews/leg-execution.md` loaded (valid: Crew, Interaction Protocol,
  Prompts). Developer and Reviewer run on Sonnet. Mission set to `active`, flight to `in-flight`, and branch
  `flight/01-retire-vault-public-key-lock` cut from `main` @ `97427a1`. There are 3 legs: 2 autonomous, then
  the HAT.
- 2026-12-05: leg `admin-secret` designed and **tiered HIGH-risk**: vault crypto and the on-disk format
  (security-sensitive), shared-interface changes with existing consumers (`openAllWithAdminKey` callers,
  the field rename, vault-context grants), and lifecycle change to the admin state. A Developer design
  review will be spawned.
- 2026-12-05: Developer design review of `admin-secret` returned **approve with changes**, and all items were
  incorporated:
  - one high: `internal-vault-state`'s `adminProvisioned` would read false in state `current`, so the
    change moves into this leg as AC20;
  - medium items: AC14 driven through the vault context, AC13's restore entry points, the oracle spec,
    the named pinning tests, and the scoped marker regex.

  **No second review.** The changes clarify existing ACs or add one small, contained AC, so a second
  pass would not change the design. Leg set to `ready`.
- 2026-12-05: `admin-secret` signalled `[LAND:leg]`. The Flight Director's independent gate run agreed:
  `npm test` 7,543 tests (7,538 pass, 0 fail, 1 skipped, 4 todo), and typecheck, lint and format:check
  clean; `renderer.js` untouched; `adminPrivateKeyB64` absent. 1 of 2 autonomous legs implemented.
  The Developer's anomaly (stale X25519 prose in `vault-store.js` comments) is folded into leg 2's AC14
  rather than squawked, because this flight made those comments stale.
- 2026-12-05: leg `retired-lock-warning` was drafted during leg 1's implementation and re-audited
  against the landed tree (Citation Audit in the leg). **Tiered HIGH-risk**: new IPC channels and a sheet
  mode on a security-sensitive surface (the step-up sheet, which today falls back to mint), a
  shared-interface change (the `vault-lock-state` payload, the `adminPrivateKey` payload rename) and
  cache freshness (the lock-state projection and its broadcasts). A Developer design review will be
  spawned.
- 2026-12-05: `retired-lock-warning` design review, two cycles (the maximum). Both approved with changes,
  and every issue was incorporated (the leg's Context quotes both).
  - **Flight Director's call on the review's open question.** "Review admin key…" on a locked indicator
    still opens the vault page, as DD7 says. The locked page now shows the retired notice ("Unlock to
    replace or remove it."), so the entry never lands on a page that is silent about it.
  - **Wording change from DD3's sketch.** The `rotate-admin` step-up mode serves both Create and Replace,
    and its request carries no arguments, so its copy is neutral ("Make new admin key").
  - Leg set to `ready`. `[HANDOFF:review-needed]`. Developer spawned to implement.

---

## Leg Progress

### Leg 01: admin-secret

**Status**: landed (not committed; Flight Director to review)
**Started**: 2026-12-05
**Completed**: 2026-12-05

#### AC0: older-build premise (gate) - PASSED, measured before any source change

Setup: `git worktree add <session-scratch>/pre 97427a1`; a scratch script outside the worktree
(`<session-scratch>/ac0.cjs`) loads `pre/src/main/vault/vault-store.js` as `vault-manager-v2.test.js` does
(`vs.load(dir, { scryptParams: FAST, getAutoLockMinutes: () => 10, listJars: () => [] })`), runs `setup`,
`lockNow`, then edits `manager.json`: deletes `mrk.admin` and `adminPublicKeyB64`, adds
`mrk.adminSecret = { keyId: 'admin-0123456789abcdef', type: 'hkdf-admin', salt/iv/ct/tag: 'AAAA' }`.

```
$ node <session-scratch>/ac0.cjs <session-scratch>/pre
(a) unlock ok
(b) VaultStateError | no admin key provisioned
(c) adminSecret unchanged        # deepStrictEqual of the mrk.adminSecret JSON after changeMasterPassword
```

(a) `unlock(masterPassword)` succeeds; (b) `openAllWithAdminKey('anything')` throws `VaultStateError` with
`no admin key provisioned`; (c) `changeMasterPassword` leaves `mrk.adminSecret` deep-equal. Ruling 9 holds, no
divert. The worktree was removed after AC4 material was made.

#### AC4: pre-change cross-check - PASSED

In the same `97427a1` worktree: `<session-scratch>/ac4-make.cjs` ran `setup({masterPassword:'pw1'})`,
`rotateAdminKey` (returns the old 64-char X25519 key string), and saved an item in `global` and in jar `work`
(`listJars: () => [{ id: 'work' }]`). Then the NEW tree's store opened that profile
(`<session-scratch>/ac4-open.cjs <repo> <profile>`):

```
$ node ac4-make.cjs <session-scratch>/pre <session-scratch>/ac4dir
minted key length 64 state files [ 'global.gfvault', 'manager.json', 'work.gfvault' ]
$ node ac4-open.cjs <session-scratch>/pre <session-scratch>/ac4dir        # pre-change sanity
master unlock ok
openAll vaults: [ 'global', 'work' ]
adminLockState: undefined
$ node ac4-open.cjs /home/.../goldfinch <session-scratch>/ac4dir          # NEW tree
master unlock ok
openAll vaults: [ 'global', 'work' ]
adminLockState: retired
```

Not a committed test; nothing from it is committed.

#### AC2 neuter checks (the scan is `test/unit/no-x25519-writer-invariant.test.js`)

1. Added `crypto.generateKeyPairSync('x25519');` as the first line of `setup()` in `vault-store.js`: test 1 RED
   (`vault-store.js:1596 generateKeyPairSync(` and `... 'x25519'`); restored, green.
2. Added the same call in `generateAdminSecret()` (a non-allowed function) in `vault-crypto.js`: test 1 RED
   (`vault-crypto.js:705 ...`, two hits); restored, green.
The same two mutations also run inside the test as in-memory neuter tests, plus a vacuity guard (the two read-path
bodies and the `TYPE_ADMIN` declaration are found, and the exemption is shown to be doing work).
The restore-workflow marker scan (AC16) was neuter-verified too: an `{ ok: true, adminKey: 1 }` line near the top
of `main.js` turns `vault-restore-workflow-invariants.test.js` red; restored. The fail-closed branch of
`revalidate` was neuter-verified (`: false` -> `: true` turns `vault-admin-grant-revalidate.test.js` red).

#### AC17: behavior fixture run

```
$ node tests/behavior/fixtures/vault-login/build-fixtures.mjs <session-scratch>/ac17 > out.json
exit 0 ; keys: jarIds, jarTransportKeys, adminTransportKey, jarAccessSecrets, jarAccessKeyIds,
              adminVaultKey, recoveryKeyDisplay, fixtureOrigin, masterPassword
adminVaultKey GFADMIN-5BUV... (70 chars)
state current ["master","recovery","adminSecret"]
opens [ 'global', 'jar-a', 'jar-b' ] sym:admin-42bd962b5dc64c2b      # openAllWithAdminKeyGrant(adminVaultKey)
```
The output field was renamed `adminVaultPrivateKeyB64` -> `adminVaultKey` (README and `vault-mcp-surface.md:46` follow;
no other reader, grep-checked). It mints with `rotateAdminKey` on the store still unlocked from `setup()`.

#### Test counts and gates

`npm test`: 7485 tests (baseline at `97427a1`, run in a clean worktree) -> 7543 (+58), 0 fail, 1 skipped as before.
`npm run typecheck`, `npm run lint`, `npm run format:check`: clean (`npm run format` run). `renderer.js` not touched;
seam count 41 and the 1448 budget unchanged. `grep -rn adminPrivateKeyB64 src test tests docs scripts` is empty
(no absence test was added: it would put the token back in `test/`).

#### Changes Made

- `vault-crypto.js`: new `wrapAdminSecret`/`unwrapAdminSecret` (HKDF info `gfvault/admin-secret/v1`, AAD
  `envelopeAad(keyId,'hkdf-admin',version)`, version required), `generateAdminSecret`, `parseAdminSecret`,
  `isAdminSecretString`, constants; `sealToAdmin`, `generateAdminKeypair`, `importAdminPublicKey` deleted;
  `openAdminSeal`/`importAdminPrivateKey` kept; `TYPE_ADMIN`/`KEYID_ADMIN` now exported (the read path never used them,
  so lint flagged them; they also serve the oracle's drift guard).
- `vault-store.js`: `_readManager` validates `mrk.adminSecret`; `_openAdminMrk` (never installs the MRK);
  `adminLockState()`, `adminLockIdentities()`, `openAllWithAdminKeyGrant()`; `openAllWithAdminKey`/`unlockWithAdmin`
  re-pointed; `rotateAdminKey` mints the symmetric key, drops the pair in one write, returns `{ adminKey }`;
  `removeAdminKey`; `setup` mints nothing; `hadAdmin` = `adminLockState() !== 'none'`; both exports omit every admin
  field; `adminPublicKey()` deleted.
- `vault-context.js`: grant `{ mode: 'admin', identity }` from `openAllWithAdminKeyGrant` (one manager read);
  `revalidate` checks membership in `adminLockIdentities()` and fails closed (missing method or throw drops the keys).
- `main.js`, `register-overlay-ipc.js`: source field `adminKey` (`vaultRotateAdminKey` -> `{ ok, adminKey }`; the sheet
  payload field `adminPrivateKey` is unchanged for leg 2). `register-vault-ipc.js`: `adminProvisioned` from
  `adminLockState() !== 'none'` (AC20). Tool descriptions (`mcp-tools.js` x2, `mcp-server.js` typedef + comment,
  `vault-context.js`) name both formats. `vault-recovery-template.js` comment.
- Tests/helpers: new `test/helpers/vault-admin-legacy-oracle.js` (raw node:crypto/fs, imports only `vault-oracle.js`),
  `test/helpers/vault-admin-states.js` (profiles in each of the four states, v1/v2); `vault-crypto-v1.js`'s
  `sealToAdmin`/`generateAdminKeypair`/`importAdminPublicKey` are now backed by the oracle (so `vault-crypto.test.js`
  needed no edit). New test files: `vault-admin-secret.test.js` (AC1, 5, 6, 7, 8, 11, 12, 13),
  `vault-admin-legacy-oracle.test.js` (AC3: independence, drift guard, the current store opens every manager v1/v2 x
  global v1/v2 combination), `vault-admin-grant-revalidate.test.js` (AC14 through the real context and store),
  `no-x25519-writer-invariant.test.js` (AC2). Rewritten: `vault-admin-key-provision.test.js` (Replace x 4 states x
  v1/v2, Remove, step-up refusals byte-identical, locked, seal-to-future). Migrated: `vault-binding`, `vault-store`,
  `vault-manager-v2`, `vault-export-import`, `vault-bundle-v2` (the two pinned-today tests renamed/inverted),
  `vault-compromise-rotate`, `vault-compromise-report-surface`, `vault-key-rotation`, `vault-context`,
  `vault-totp-code-handler`, `vault-store-onunlock`, `vault-setup-handler`, `sheet-menu-type-guard`,
  `vault-admin-key-handlers`, `register-vault-ipc`, `vault-restore-workflow-invariants` (scoped marker regex
  `res\.adminKey|\{ ok: true, adminKey\b|\{ adminKey \} = await`), `vault-profile-fixture.js` (mints with
  `rotateAdminKey` after setup).
- Behavior fixtures: `build-fixtures.mjs`, its README, `vault-mcp-surface.md` (:46 and the step-8 manager description).
- Docs: `docs/vault.md` (on-disk format, key hierarchy, rotation and recovery incl. a Remove row, MCP surface,
  portability, break-glass paragraph) and `docs/mcp-automation.md` (Vault tools admin-key bullet, redaction line).

#### Notes

- AC11's "~35 `openAllWithAdminKey` callers unchanged" held: only callers that took the key from `setup()` changed
  (they now mint with `rotateAdminKey`), and `vault-profile-fixture.js` does it centrally so the `vault-upgrade`,
  `vault-format-v2` and `vault-admin-*` suites were untouched.
- Mission-ruling interaction found while writing AC13: an old-shaped bundle is grafted by hand (pair added to today's
  export) because no code can export one any more. All four restore entry points (`importVault` fresh and merge,
  `restoreProfile` fresh and merge) accept it and leave no admin field in `manager.json`.
- Edge cases covered: array/object/number/null/undefined admin key through the real store (`VaultFormatError`, never
  coerced) and through `vault-context` (`{ unlocked: [] }`); lower-case and spaced `GFADMIN-` keys; 31/33-byte keys;
  state `both` (each kind through its own slot, external edit of one slot drops only its session); Replace and Remove on
  a v2 manager keep version 2 and leave master/recovery envelopes deep-equal; an access-key session is unaffected.

### Leg 02: retired-lock-warning

**Status**: landed (not committed; Flight Director to review)
**Started**: 2026-12-05
**Completed**: 2026-12-05

#### Built names (leg 1 names held; one difference)

All leg 1 names were as built (`adminLockState()`, `removeAdminKey({ masterPassword })`, `rotateAdminKey` -> `{ adminKey }`,
`GFADMIN-`, `vaultRotateAdminKey` -> `{ ok, adminKey }`, the oracle). New: `computeVaultLockState()` -> `{ setUp, unlocked, retiredAdminLock }`;
`internal-vault-state.adminLock`; `adminKeyStatus(adminLock, unlocked)` in `vault-page-model.js`; channels `internal-vault-request-remove-admin`
(internal) and `menu-overlay:vault-remove-admin` (sheet, row `['vault-stepup']`), `EXPECTED_CHANNELS` 211 -> 213; `main.js` `vaultRemoveAdminKey` +
`VAULT_REMOVE_ADMIN_KEY_CONFIG`; chrome `onVaultRequestRemoveAdmin`, internal `requestRemoveAdmin`, sheet `removeAdminKey`; `els.vaultIndicatorNote`;
step-up mode `remove-admin` plus the explicit `refused`, applied by one `applyStepupMode()` called from `renderStepup` and `onOpen`.

#### AC6: dot colour and contrast

`#f28b82` (the `--lf-danger` hue; that variable is scoped to another rule, so the literal is used with a comment) against `--bg` `#1e1f25`:
**6.88:1** (WCAG relative luminance, computed by hand and again in `toolbar-focus-ring-pin.test.js`, which asserts >= 3). The page status text uses
the same colour (`.vault-admin-status.warn`) on the page background. Bottom-right 7x7, `pointer-events: none`, no outline rule, no box change; the
automation-held badge stays top-right so both show.

#### AC12: fixture dry run (scratch `XDG_CONFIG_HOME`, no app)

```
$ node fixture.mjs inspect                  # unset XDG_CONFIG_HOME            -> exit 2 (refused)
$ XDG_CONFIG_HOME=<missing> node fixture.mjs inspect                            -> exit 2 (refused)
$ XDG_CONFIG_HOME=$HOME/.config node fixture.mjs legacy-setup                   -> exit 2 (refused: real config dir)
1 legacy-setup -> {"userData":".../goldfinch-dev","masterPassword":"fixture master password 1","oldKey":"MC4CAQAwBQYDK2VuBCIE...(64 chars)"}
  inspect      -> {"source":"manager","mrkKeys":["admin","master","recovery"],"hasAdminPublicKeyB64":true}
5 replace      -> {"newKey":"GFADMIN-EAM2O…(70 chars, scratch profile, redacted)","adminLock":"current"}
  add-jar "Fixture Jar" -> {"jarId":"fixture-jar","name":"Fixture Jar"}
  inspect      -> {"source":"manager","mrkKeys":["adminSecret","master","recovery"],"hasAdminPublicKeyB64":false}
  export <p>   -> {"path":"<p>","vaults":2}
  inspect <p>  -> {"source":"bundle","mrkKeys":["master","recovery"],"hasAdminPublicKeyB64":false}
9 remove       -> {"adminLock":"none"}
  inspect      -> {"source":"manager","mrkKeys":["master","recovery"],"hasAdminPublicKeyB64":false}
```
A second dry run opened the profile with a one-off store check (not committed): the old key opens `["global"]` before `replace`; after `replace`
+ `add-jar "Late Jar"` the old key is refused (`VaultStateError`) and the new key opens `["global","late-jar"]`; after `remove` the new key is
refused. Spec `vault-admin-key-transition` set to `active`, with the real invocation, and step 4 gained the locked page's `.vault-admin-status.warn`.

#### AC13

Not run (Flight Director's). The spec is ready.

#### AC16: accessibility audit (scratch profile, dev launch on port 49907, app and :8000 fixture stopped afterwards)

Recipe used: `XDG_CONFIG_HOME=$SCRATCH` fixture `legacy-setup`; `python3 -m http.server 8000` over `tests/behavior/fixtures/a11y-media`;
`GOLDFINCH_MCP_PORT=49907 GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1 npm run dev:automation`; `GOLDFINCH_MCP_ADMIN_KEY` from the
mint line; `npm run a11y`. Never the operator's profile or the registered `goldfinch-dev` server.
- **Live check first** (admin `evaluate` on the chrome, locked, retired profile): class `icon-btn vault-locked vault-retired-lock`,
  `aria-describedby="vault-indicator-note"`, `aria-label="Vault locked"`, title `Vault — admin key uses retired encryption`, note text
  `Admin key uses retired encryption`.
- **Conformance view** (`--tags=wcag2a,wcag2aa,wcag21a,wcag21aa`): **no new violations.**
- **Default (full) tag set: 9 NEW nodes, all `region` (moderate, advisory)** on `#vault-indicator-note`, one per chrome state. This is the same
  documented app-shell exception already accepted for `#tabs` and `#brand` (the chrome has no landmarks); it appears because the note now holds
  text in a retired-lock profile. The leg says the script has no vault-specific `ACCEPTED` entries, so I did NOT add one. **Flight Director
  decision**: either add `{ id: 'region', selector: '#vault-indicator-note' }` to `ACCEPTED` with the same reason, or make the note `hidden`
  (`aria-describedby` still reads a hidden element) instead of `.sr-only`.
- **Locked vault page audit: deferred to the Flight Director.** The page is only reachable by opening `goldfinch://vault` as a trusted tab; the
  admin `openTab` refuses it, `openVaultPage` is not in the evaluate seam, and the indicator/kebab routes go through the unobservable sheet.
  Recipe: with the same launch, open the vault page once by hand (right-click the indicator -> Review admin key..., or kebab -> Passwords), leave the
  vault locked, then `npm run a11y -- --target=goldfinch://vault`. Expected page content: `.vault-admin-status.warn` reading `Your admin key uses
  encryption that is being retired. Unlock to replace or remove it.` The unlocked page's status line, kebab items and the sheet's modes are `[by-eye]`.

#### Tests, counts, neuter runs

`npm test`: 7543 -> **7580** (+37), 0 fail, 1 skipped as before. `typecheck`, `lint`, `format:check` clean (`npm run format` run). `renderer.js`
untouched (`git diff --stat` empty; 1448 budget and the 41 seam unchanged). `grep -rn adminPrivateKey src test tests docs scripts` is empty.
- New: `test/unit/vault-stepup-modes.test.js` (7: the REAL vault-stepup block of `menu-overlay.js` loaded into a function with fakes; each mode routes to
  its channel, copy per mode, unknown mode / non-object model / array refused and nothing invoked, Enter cannot mint, refused-then-valid replace,
  onOpen keeps the message).
- Extended: `vault-wiring.test.js` (projection x4 states x 2 lock states, not set up, unreadable; guests still `{ unlocked }`; `onUnlock` and a restore
  commit re-broadcast with the current flag; setup delegate source pin), `vault-admin-key-handlers.test.js` (Replace broadcast once, after write,
  before close, not on refusal or busy; Remove handler suite incl. string/array/object secret through the real gate and a wrong menu type),
  `register-vault-ipc.test.js` (`adminLock`), `vault-indicator-model.test.js` (truth table), `page-context-model.test.js`, `overlay-dispatch.test.js`
  (through the real `action:` switch), `vault-controller-capture.test.js` (real push callback: dot, note, describedby, title, held + retired,
  no-note harness, review-admin in both lock states, remove-admin trigger, `els`/`index.html` wiring), `vault-page-model.test.js` (`adminLock`,
  `adminKeyStatus` x states x lock, page wiring pin), `toolbar-focus-ring-pin.test.js` (dot rule + contrast), `vault-adminkey-template.test.js`,
  `vault-sheet-error-copy.test.js`, `sheet-menu-type-guard.test.js`, `ipc-gate-invariant.test.js`, `register-browser-ipc.test.js`.
- Neuter runs (each went red, restored): removed the `'refused'` early return in `submitVaultStepup` (2 red); unknown mode -> `'mint'` (4 red); removed the
  Remove handler's broadcast (1 red); projection `retired || both` -> `retired` only (3 red).

#### Files changed (src)

`vault-wiring.js`, `register-vault-ipc.js`, `register-overlay-ipc.js`, `register-browser-ipc.js`, `main.js`, `vault-sheet-errors.js`,
`ipc-channel-table.js`, the three preloads, `renderer-globals.d.ts`, `menu-overlay-globals.d.ts`, `vault-indicator-model.js`, `page-context-model.js`,
`vault-page-model.js`, `vault-adminkey-template.js`, `vault-crypto.js` (`openAdminSeal` parameter renamed `x25519PrivateKey`), `vault-store.js` (comments only),
`vault-controller.js`, `overlay-dispatch.js`, `context.js`, `menu-overlay.js`, `menu-overlay.css` (key display wraps), `index.html`, `styles.css`, `pages/vault.js`,
`pages/vault.css`. Docs: `docs/vault.md` (threat model, at-rest correction, quantum assumption, backups made before this version, indicator/page
description, the unbacked Automation-page claim replaced by direct advice), `CLAUDE.md` (one vault bullet; 211 -> 213 rows). `docs/mcp-automation.md`: unaffected.

#### Release-note text (final, against the built copy)

> **Before you upgrade.** If you use an admin key for vault automation, an earlier Goldfinch build cannot use a key you create with this version
> (it begins with `GFADMIN-`); your existing admin key keeps working here until you replace or remove it. While an old admin key remains, the vault
> icon shows a warning dot, and the vault page says so; Replace or Remove it from Settings -> Master-key management. Vault backups exported by earlier
> versions carry an encryption lock that a future quantum computer could open: after upgrading, use **Rotate Everything...** on the vault page, export a
> fresh backup, and delete the older ones. Backups exported from this version contain no admin key lock.

#### Notes and suggested squawks

- Decision for the Flight Director: the `region` advisory on `#vault-indicator-note` (above).
- The step-up `refused` mode text is `Unavailable` on the submit button with an empty lede; wording is mine, not from the leg.
- Suggested squawk: `renderer-globals.d.ts` typedefs for `onVaultLockState` appear twice (chrome and internal bridge) and can drift; consider one shared type.
- `vault-stepup` card still has no automated by-eye coverage of the disabled/refused look (focus on Cancel); `[by-eye]` at the HAT.

---

---

## Decisions

- **Locked page shows the retired notice** (leg 2 design review): "Review admin key…" opens the vault page in both
  lock states (DD7); the locked page carries the notice ending "Unlock to replace or remove it." so the entry never
  lands on a silent page.
- **Neutral `rotate-admin` copy** ("Make new admin key"): the one step-up mode serves Create and Replace, and its
  request carries no arguments.
- **Unknown step-up mode is refused**; an object model with no mode stays mint (the two existing openers).
- **The `region` advisory on `#vault-indicator-note` is accepted** as an app-shell exception, keeping the shipped
  `.sr-only` sibling pattern shared with `#kebab-update-note`.
- **The stale `vault-store.js` X25519 comments were fixed in leg 2**, not squawked, because this flight made them
  stale.

---

## Deviations

### `adminProvisioned` fix moved from leg 2 to leg 1
**Planned**: DD7's `internal-vault-state` changes (the four-state `adminLock` and the new derivation of
`adminProvisioned`) were all leg 2's.
**Actual**: `adminProvisioned`'s derivation moves to leg 1 (AC20). `adminLock` stays in leg 2.
**Reason**: leg 1 removes the only data the old derivation read, the public key, in state `current`. Leaving
it would ship a wrong "no admin key" page state between the legs.

---

## Anomalies

- **Stale `x25519`/"admin pair" prose remains in `vault-store.js` header comments (~:85-130, the manager/bundle format
  notes) and in `docs/vault.md` threat-model/dismiss-locked-display text** (admin "private key" wording at the
  "Dismiss-locked one-time displays", "Rotation & recovery" threat lines). The doc threat model is leg 2's by the leg
  spec; the code comments are format history and still describe what old documents contain. Suggested squawk:
  "vault-store.js format comments: describe the retired X25519 pair as read-only".
- **`vault-crypto-v1.js` keeps three oracle-backed legacy wrappers** (`sealToAdmin`, `generateAdminKeypair`,
  `importAdminPublicKey`) so `vault-crypto.test.js` needed no edit; they have users, so were not removed. Not a defect.

---

## Session Notes

### Flight Director Notes: after leg 2

- 2026-12-05: `retired-lock-warning` signalled `[LAND:leg]`. The Flight Director's independent gate run agreed:
  `npm test` 7,580 tests (7,575 pass, 0 fail, 1 skipped), and typecheck, lint and format:check clean;
  `renderer.js` untouched; `adminPrivateKey` absent. 2 of 2 autonomous legs implemented.
- **AC16 `region` finding: Flight Director's call, accept it.** `#vault-indicator-note` raises the advisory
  `region` rule because it has text and sits outside a landmark. It is the same accepted app-shell class as
  `#tabs`, `#brand`, `#address-wrap` and `#bookmarks-bar`. `#kebab-update-note` raises nothing only because
  it is empty while no update is known. The note keeps the shipped `.sr-only` sibling pattern rather than
  becoming `hidden`, so the two notes behave alike. Directive for the flight-end fix pass: add
  `{ id: 'region', selector: '#vault-indicator-note', reason: 'app-shell sr-only description beside the vault indicator; accepted chrome exception' }`
  to `scripts/a11y-audit.mjs` `ACCEPTED`. The WCAG conformance tag set already finds nothing new.
- **Correction to the leg 2 report.** "The page cannot be opened from automation" was wrong.
  `docs/dev-testing.md` ~144-149 documents `createTab('goldfinch://vault', null, { trusted: true })` through
  chrome `evaluate`. The locked vault page's a11y audit therefore runs during the behavior-test session
  (AC13), with the vault page open.
- AC13: running `/mission-control:behavior-test vault-admin-key-transition`.
- 2026-12-05: **AC13 met.** `vault-admin-key-transition` passed 9/9 checkpoints (live mode, cold cache, three launches
  on a scratch profile). Run log: `tests/behavior/vault-admin-key-transition/runs/2026-12-05-21-07-33.md`.
  - **AC16 completed in the same session.** `a11y-audit.mjs --target=goldfinch://vault` on the locked page reported
    "No NEW violations".
  - **Spec edits after the run** (Validator's closing suggestions, no change to what is tested except one added
    assertion): the AX `description` field is named on the `[a11y]` rows; "present with empty text" replaces "empty";
    the `createTab` route is named in step 4; the red dot is cited as the rendered signal; and step 9 also re-tests
    the old key after Remove (added, so not yet run).
  - The test-profile secrets in the evidence were deleted or redacted at cleanup; the Flight Director checked the
    redaction.
  - Next: flight-end Reviewer over both legs, then the HAT leg.
- 2026-12-05: **Flight review: `[HANDOFF:confirmed]`**, no blocking issues. Fix pass (Developer):
  - the `region` / `#vault-indicator-note` entry is in `scripts/a11y-audit.mjs` `ACCEPTED`;
  - three `docs/vault.md` lines (~451, ~485, ~1670) that still said "admin private key" now say "admin key";
  - `docs/mcp-automation.md` needed no change.

  The Flight Director updated the flight log's summary and decisions, and redacted a scratch-profile key string from
  the leg-1 dry-run output. Gates re-run by the Flight Director: `npm test` 7,580 (7,575 pass, 0 fail), typecheck,
  lint and format:check clean, `renderer.js` untouched. Both legs set `completed` and checked off in the flight.
  Committing both legs as one flight commit; the HAT leg follows on the same branch.
- 2026-12-05: committed `e1b1082` and pushed; draft PR #317. **HAT leg `hat-and-alignment` started.** Leg artifact
  written; status `in-flight`.
  - Setup: a scratch profile from the fixture's `legacy-setup` (X25519 admin lock, one global login) under the
    session scratchpad.
  - The app was launched with `dev:automation` (admin and dev mint) on port 49707. The Flight Director attaches with a
    one-shot script client, not the registered server.
- 2026-12-05: **HAT `hat-and-alignment`: all eight steps passed**, no fixes.
  - **H1-H3:** the dot, both badges together, the locked menu, and Review → the locked page notice.
  - **H4:** the unlocked page with two windows open.
  - **H5, Replace:** neutral sheet copy and a `GFADMIN-` display that wraps cleanly. The dot cleared in both windows
    with no restart. The Flight Director confirmed that the old-key automation session lost access right after
    Replace (its `vaultList` went from the login to `[]` and the held badge cleared), and that `manager.json` held
    only `adminSecret`, `master` and `recovery`.
  - **H6, Remove:** the wrong-password error, then "No admin key."; `manager.json` holds `master` and `recovery`
    only.
  - **H7:** Create from none.
  - **H8: the operator asked** whether an unpinned vault icon would leave the warning unseen, and suggested a kebab
    notice. The vault icon is not pinnable: `toolbarPins` covers media, shields and devtools only
    (`settings-store.js:87`), and the icon hides only when no vault is set up (`vault-controller.js:425`), when no
    retired lock can exist. The operator ruled no change needed. **Carry forward to the debrief:** if the vault icon
    ever becomes pinnable, the retired-lock warning needs a second home in the kebab.
  - Cleanup: the app quit; the scratch profile and every key file deleted.
- 2026-12-05: **Flight landed.** All three legs completed. The mission's Flight 1 success criteria are checked off,
  except the docs criterion: its release-note half stays open until the shipping version's notes carry the
  instruction. `[COMPLETE:flight]`.
