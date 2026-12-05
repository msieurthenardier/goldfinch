# Leg: admin-secret

**Status**: completed
**Flight**: [Retire the Vault's Public-Key Lock](../flight.md)

## Objective

Give the vault store a quantum-safe symmetric admin secret, alongside a permanent read path for the
old X25519 lock. This covers:

- unlocking with either kind;
- the Replace and Remove store methods;
- setup and both export paths writing no admin lock;
- a source scan that keeps X25519 writers out;
- the automation grant switching to a lock identity read once;
- the format and automation documentation.

The leg covers no chrome or page UI; that is leg 2.

## Context

> **Developer design review: approve with changes (2026-12-05). Incorporated:**
> - `internal-vault-state`'s `adminProvisioned` moves to `adminLockState()` in this leg (it would read
>   `false` in state `current` otherwise), and `adminPublicKey()` is deleted (AC20).
> - AC14 is driven through the vault context's own unlock and a later operation.
> - AC13 names the restore entry points and checks the manager afterwards.
> - AC3 specifies the oracle's envelopes and versions, and states that it rebuilds rather than moves
>   anything.
> - The tests that pin today's behaviour are named.
> - AC16's marker regex is scoped.
> - AC0 gives the store-loading recipe.
> - The helper installs the MRK only for `unlockWithAdmin`.

- **Flight DDs this leg implements:** DD1, DD2, DD3 (store half: `rotateAdminKey`, `removeAdminKey`,
  `compromiseRotate`'s `hadAdmin`, and the `adminPrivateKeyB64` → `adminKey` rename of the store, `main.js`
  and handler *source* field), DD4, DD5, DD6, DD8, and DD9's format and automation docs.
- **Leg 2 owns:** the lock-state flag and broadcasts (DD7), the Replace/Remove broadcasts, the Remove IPC and
  sheet mode, the `vault-adminkey-show` *payload* field rename (`adminPrivateKey`) and copy, the vault page,
  and the threat-model docs.
- **Mission rulings this leg rests on:**
  - ruling 1: old keys keep working;
  - ruling 7: Remove, and setup stops minting;
  - ruling 8 as superseded: no backup carries an admin lock;
  - ruling 9: older builds ignore the new slot; no manager version change.
- **Divert gate (flight Adaptation Criteria).** The older-build premise is measured FIRST, before any code
  changes. If it fails, signal `[BLOCKED:older-build-premise]` with the evidence and change nothing else.
- **Lessons carried from Mission 23 F2:**
  - evidence must not share code with what it tests (an independent raw-`node:crypto` oracle);
  - a test fake that answers differently from the real thing hid a defect for a whole feature;
  - every source-scan pin is neuter-verified (mutate the source, see red, restore).

## Inputs

- Branch `flight/01-retire-vault-public-key-lock` from `main` @ `97427a1`, with the planning artifacts
  uncommitted.
- Today's admin lock is X25519, in these places:
  - `src/main/vault/vault-crypto.js` `sealToAdmin` (~531), `openAdminSeal` (~551),
    `generateAdminKeypair` (~689), `importAdminPublicKey` (~704), `importAdminPrivateKey` (~713),
    `TYPE_ADMIN = 'x25519'` (:92), `HKDF_ADMIN_INFO` (:79-81);
  - the exports at :1000-1045.
- `src/main/vault/vault-store.js`:
  - `setup` (~1590-1634) mints and seals.
  - `_readManager` (~1172-1229) validates the pair, then returns the document unchanged.
  - `unlockWithAdmin` (~1698-1714) is called only from tests.
  - `rotateAdminKey` (~2052-2079).
  - `compromiseRotate`'s `hadAdmin` (~2286).
  - `_exportVault` (~2486-2501) and `_exportProfile` (~2561, ~2665-2670) copy the pair.
  - `adminPublicKey()` (~4496).
  - `openAllWithAdminKey` (~4517-4558) enumerates `GLOBAL_ID` + `listJars()`.
- `src/main/vault/vault-context.js`:
  - `unlock` (~327-358) reads `adminPublicKey()` in a second read after `openAllWithAdminKey`.
  - `revalidate` (~245-269) falls back to `true` when the probe method is missing.
- `main.js`'s `vaultRotateAdminKey` (~1738-1749) returns `{ ok, adminPrivateKeyB64 }`.
  `register-overlay-ipc.js` (~497-530) reads it at ~510-516 and sends the payload field
  `adminPrivateKey`.

## Outputs

**`vault-crypto.js`**
- New: the `hkdf-admin` envelope (`wrapAdminSecret` / `unwrapAdminSecret`), `generateAdminSecret`,
  `parseAdminSecret`, `isAdminSecretString`, `HKDF_ADMIN_SECRET_INFO`, `TYPE_ADMIN_SECRET`.
- `sealToAdmin`, `generateAdminKeypair` and `importAdminPublicKey` are deleted.
- `openAdminSeal` and `importAdminPrivateKey` stay as the permanent read path.

**`vault-store.js`**
- New methods: `adminLockState()`, `adminLockIdentities()`, `openAllWithAdminKeyGrant(key)` and
  `removeAdminKey({ masterPassword })`.
- `rotateAdminKey` mints the new kind and drops the X25519 pair.
- `setup` writes and returns no admin key.
- Both exports omit every admin field.
- `_readManager` validates `mrk.adminSecret`.
- `compromiseRotate` reports any admin lock as revoked.
- `openAllWithAdminKey` and `unlockWithAdmin` accept both kinds through one private helper.

**`vault-context.js`**: the grant records the identity from the same read; `revalidate` checks membership
and fails closed.

**`main.js` and `register-overlay-ipc.js`**: the source field is `adminKey`. The sheet payload field
`adminPrivateKey` is unchanged in this leg.

**Tests and fixtures**
- A new independent oracle, `test/helpers/vault-admin-legacy-oracle.js`. The name is a suggestion.
- `vault-crypto-v1.js`'s admin wrappers move onto that oracle.
- Every test using the deleted functions or the renamed field is migrated.
- New unit tests per the ACs.
- `tests/behavior/fixtures/vault-login/build-fixtures.mjs` and its README are migrated, along with
  `tests/behavior/vault-mcp-surface.md:46`.

**Docs**
- `docs/vault.md`: On-disk format, Key hierarchy, Rotation & recovery, MCP surface, Portability.
- `docs/mcp-automation.md`: Vault tools.
- The tool description strings: `mcp-tools.js:698`, `:709`, `mcp-server.js:197`, `vault-context.js:319`.

**Flight log**: the older-build measurement and the pre-change cross-check result.

## Acceptance Criteria

**Gate (do first)**

- [x] **AC0: the older-build premise is measured and recorded.**
  - Setup: a `git worktree` of `main` @ `97427a1` in `<session-scratch>`; a manager made by that tree's
    store; `mrk.admin` and `adminPublicKeyB64` deleted from it; an `mrk.adminSecret` envelope added, of
    any valid shape.
  - Expected with that tree's code:
    - (a) `unlock(masterPassword)` succeeds;
    - (b) `openAllWithAdminKey(<any string>)` throws `VaultStateError` with message
      `no admin key provisioned`;
    - (c) `changeMasterPassword` leaves `mrk.adminSecret` unchanged. Compare that slot's JSON
      (`deepStrictEqual`), not the whole file, since `mrk.master` and `kdf` change.
  - Record the commands and results in the flight log. If any expectation fails:
    `[BLOCKED:older-build-premise]`.
  - Remove the worktree afterwards.

**Crypto and format**

- [x] **AC1: the new admin secret round-trips, and a wrong secret fails authentication.**
  - `generateAdminSecret()` returns 32 random bytes and a display string of the form `GFADMIN-` + unpadded
    upper-case RFC 4648 base32 of those bytes, in hyphen-separated groups of 5.
  - `parseAdminSecret` accepts that string in any case, with spaces or hyphens anywhere after the prefix,
    and returns the 32 bytes.
  - `parseAdminSecret` refuses, with `VaultFormatError`:
    - a missing prefix;
    - a wrong length;
    - a non-base32 character.
  - `isAdminSecretString(s)` is true exactly when `s` is a string starting with `GFADMIN-`
    (case-insensitive), and false for a non-string. A recovery-key display string and an old X25519 key
    string are false.
  - `parseAdminSecret` returns a fresh Buffer.
  - `wrapAdminSecret(mrk, secretBytes, keyId, { version })`:
    - uses HKDF-SHA256 with a fresh 16-byte salt and info `gfvault/admin-secret/v1`;
    - uses AAD `envelopeAad(keyId, 'hkdf-admin', version)`;
    - returns `{ keyId, type: 'hkdf-admin', salt, iv, ct, tag }`.
  - `unwrapAdminSecret` reverses it. A wrong secret, a relabelled `keyId` or `type`, or a different
    `version` throws `VaultAuthError`.
  - Both functions require `version` with no default. They are added to `vault-binding.test.js`'s
    manager-envelope no-default test (~78-93).
- [x] **AC2: no production code can write an X25519 lock.**
  - `sealToAdmin`, `generateAdminKeypair` and `importAdminPublicKey` no longer exist in `vault-crypto.js`.
  - A new unit test fails if `generateKeyPairSync(`, `diffieHellman(`, `createPublicKey(`, `sealToAdmin` or
    the string `'x25519'` appears in any file under `src/main/**`, with exactly these exceptions:
    - inside the bodies of `openAdminSeal` and `importAdminPrivateKey` in `vault-crypto.js`;
    - the `TYPE_ADMIN` constant declaration.
  - Bodies are found by `function <name>(` plus bracket matching on comment-masked source
    (`test/helpers/source-scan.js` `maskComments`, `findMatchingBracket`). Do not reuse
    `browser-import-boundary.test.js`'s `extractFunctionBody`.
  - Comments do not count (masked).
  - **Neuter-verified:** re-add a `generateKeyPairSync('x25519')` call in `vault-store.js`, then put one in
    a non-allowed function in `vault-crypto.js`. Each turns the test red. Restore, and record both in the
    flight log.
- [x] **AC3: the legacy fixtures come from an independent oracle.**
  - A new helper in `test/helpers/` builds a whole retired-lock profile using only `node:crypto` and
    `node:fs`. It must not `require` `src/main/vault/vault-crypto.js` or anything that does.
    - It may reuse `test/helpers/vault-oracle.js`'s raw pieces: the items and `mrk` AADs, `seal` /
      `open`, `buildDoc` / `writeDoc`. That helper has no master or recovery envelope, no manager
      builder, no scrypt and no X25519, so those are written here.
    - **Master envelope:** `{ keyId: 'master', type: 'scrypt', salt, iv, ct, tag }`. The key is
      `scrypt(password, salt, 32, { N, r, p, maxmem })`, and the AAD is
      `gfvault/env/<managerVersion>/scrypt/master`.
    - **Recovery envelope:** HKDF-SHA256 with info `gfvault/recovery/v1`, keyId `recovery`, type
      `hkdf-recovery`, and AAD `gfvault/env/<v>/hkdf-recovery/recovery`.
    - **Admin seal:** keyId `admin-pub`, type `x25519`, `epk` (SPKI DER base64), `salt`. The wrap key
      is HKDF-SHA256 over the ECDH secret with info `gfvault/admin-seal/v1`, and the AAD is
      `gfvault/env/<v>/x25519/admin-pub`.
    - **Manager document:** `{ format: 'gfmanager', version, kdf, adminPublicKeyB64, mrk }`.
    - **Versions:** manager version 1 **and** 2 (the AAD binds it), with the global `.gfvault` at
      version 1 and at version 2. The tests cover each combination the store reads.
    - All strings are copied literally; the drift guard below checks them.
  - Built with explicit inputs: a fresh MRK; the master envelope (scrypt at the given KDF parameters); a
    recovery envelope; an X25519 seal over the MRK with `adminPublicKeyB64`; and a global `.gfvault`
    holding given items.
  - It returns the old key string and the parts tests need.
  - Its AAD and HKDF strings are written out literally in the helper, not imported. A test checks that
    the oracle's strings equal `vault-crypto.js`'s constants. That is a drift guard in the source-scan
    flavour, and it must throw rather than pass vacuously.
  - `vault-crypto-v1.js`'s `sealToAdmin` and `openAdminSeal` wrappers (:28-29) wrap functions this leg
    deletes, so the oracle **rebuilds** them: the seal in raw `node:crypto`, the open through the
    surviving `openAdminSeal`. Wrappers with no remaining users are removed.
  - A test proves the **current** store opens an oracle-built profile:
    - unlock with the master password;
    - `openAllWithAdminKey(oldKey)` opens every vault;
    - `adminLockState()` is `'retired'`.
- [x] **AC4: the pre-change cross-check is recorded.**
  - In the AC0 worktree, the **pre-change** store sets up a profile and mints an admin key with
    `rotateAdminKey`.
  - The new tree's store opens it: master unlock; `openAllWithAdminKey(oldKey)` opens every vault;
    `adminLockState()` is `'retired'`.
  - Recorded in the flight log once. It is not a committed test, and nothing from it is committed.

**Store behaviour**

- [x] **AC5: `_readManager` validates the new slot.**
  - Absent is fine.
  - Present, it must be `isEnvelopeShaped`, with `keyId` matching `^admin-[0-9a-f]{16}$` and
    `type === 'hkdf-admin'`. Anything else throws `VaultFormatError` and the store refuses to load. This
    is the existing load-loudly rule.
  - The X25519 pair rule is unchanged: present together or absent together.
  - The bundle validator does **not** check `mrk.adminSecret`, and a bundle carrying it is accepted and
    ignored.
  - Unit tests cover each shape.
- [x] **AC6: `adminLockState()` is right in every state and never throws.**
  - Returns `'none'`, `'retired'`, `'current'` or `'both'` from the fields alone. It needs no key and
    works while locked.
  - A missing or unreadable `manager.json` answers `'none'`.
  - Unit matrix: the four states at manager v1 and at v2, plus unreadable, plus not set up.
- [x] **AC7: `adminLockIdentities()` lists the identities on disk.**
  - `[]` for `none`.
  - `['x25519:<adminPublicKeyB64>']` for `retired`.
  - `['sym:<keyId>']` for `current`.
  - Both, for `both`.
  - It throws on an unreadable manager. Callers treat a throw as "no identities".
- [x] **AC8: setup creates no admin lock.**
  - After `setup()`, `manager.json`'s `mrk` has exactly `master` and `recovery`, and there is no
    `adminPublicKeyB64`.
  - The result is `{ recoveryKeyDisplay }`, with no admin field.
  - `adminLockState()` is `'none'`.
- [x] **AC9: Replace mints the new kind and leaves no X25519 lock.**
  - `rotateAdminKey({ masterPassword })` keeps its step-up and `_assertMrkGeneration` check.
  - It returns `{ adminKey }` (renamed from `adminPrivateKeyB64`; the value is a `GFADMIN-` string).
  - It writes `mrk.adminSecret` with a fresh `keyId`, and in the same `_writeManager` deletes `mrk.admin`
    and `adminPublicKeyB64`.
  - It keeps `manager.version`.
  - Tests cover every starting state (`none`, `retired`, `current`, `both`). The end state is always
    `current`, with a new `keyId`, and the prior key of either kind no longer opens anything.
  - A wrong master password throws `VaultAuthError` and writes nothing (byte-identical manager).
- [x] **AC10: Remove deletes every admin field.**
  - `removeAdminKey({ masterPassword })` runs under `_withManagerLock`.
  - It requires the vault unlocked (`_requireMrk`).
  - It re-unwraps the master envelope as step-up, then deletes `mrk.admin`, `adminPublicKeyB64` and
    `mrk.adminSecret` in one write, keeping `manager.version`.
  - It is a no-op success in state `none`, with nothing written.
  - A wrong password throws `VaultAuthError` with nothing written.
  - Afterwards `adminLockState()` is `'none'`, and no admin key of either kind opens anything.
  - Master and recovery still unlock.
- [x] **AC11: either admin key kind opens every vault, and reports the identity it used.**
  - `openAllWithAdminKeyGrant(key)` returns `{ keys: Map, identity }` from a single `_readManager`.
  - For a `GFADMIN-` key it needs `mrk.adminSecret`, and the identity is `sym:<keyId>`.
  - For any other string it takes the X25519 path, and the identity is `x25519:<adminPublicKeyB64>`.
  - If the needed slot is absent it throws `VaultStateError('no admin key provisioned')`.
  - A wrong key fails authentication.
  - In state `both`, each kind opens through its own slot and reports its own identity.
  - `openAllWithAdminKey(key)` returns the grant's `.keys`, the same `Map` as today. Its ~35 test
    callers are unchanged except where they relied on `setup()`'s admin key.
  - `unlockWithAdmin` shares the same private helper and accepts both kinds.
  - A jar vault created **after** the key was minted is opened (the "seal to future" property).
- [x] **AC12: compromise rotation reports any admin lock as revoked.**
  - `compromiseRotate`'s `hadAdmin` is `adminLockState() !== 'none'`, read before the rewrite.
  - `revoked.admin` is true for a profile in `current` or `both`, not only `retired`.
  - The rotated manager has no admin fields (unchanged behaviour).
  - `vault-bundle-v2.test.js` ~188 asserts `revoked.admin === true` after a plain `setup()`. That
    profile now has no admin lock, so the test mints one first, or asserts `false` under a renamed
    title.
- [x] **AC13: no backup carries an admin lock.**
  - `exportVault` and `exportProfile` bundles contain no `mrk.admin`, `adminPublicKeyB64` or
    `mrk.adminSecret`, from a profile in each of the four states.
  - Restoring a backup exported **before** the change, carrying the X25519 pair, still succeeds through
    the real entry points:
    - `restoreProfile` fresh (adopt) and merge;
    - `importVault` fresh and merge.
  - Afterwards the on-disk `manager.json` holds no admin fields. The normalizers (~856, ~898) pass the
    pair through, and nothing may write it.
  - An oracle- or old-shaped bundle is the input.
  - Tests pinning today's export are inverted or renamed:
    - `vault-export-import.test.js` ~200 (`bundle.adminPublicKeyB64` is a string);
    - `vault-bundle-v2.test.js` ~91 ("admin pair rides — setup() provisions it").

**Automation**

- [x] **AC14: the automation grant records the identity from the opening read, and revalidation fails
  closed.**
  - `vault-context.js` `unlock` for identity `admin` calls `openAllWithAdminKeyGrant` and records
    `{ mode: 'admin', identity }`. There is no second read of the manager.
  - `revalidate` keeps an admin grant only while `adminLockIdentities()` includes its identity. If the
    method is missing or it throws, the key is dropped (today's fallback at ~259 keeps it).
  - Tests, against the **real** `VaultStore` and not only fakes, **driven from the entry point
    automation uses**. That means the context built by `vault-context.js`'s factory: `unlock('admin', key)`,
    then an ordinary vault operation such as the list, whose `revalidate` decides. The tests must not
    assert on `adminLockIdentities()` or the grant method alone:
    - Replace after an old-key unlock drops the keys on the next operation;
    - Remove drops them;
    - compromise rotation drops them;
    - a new-key session survives an unrelated `changeMasterPassword`;
    - an old-key session in state `both` survives while its X25519 slot exists.
  - The fakes at `vault-context.test.js` ~320/~348/~820 and `vault-totp-code-handler.test.js:268` are
    updated, as are the typedefs (`vault-context.js` ~64/~67/~159/~164/~295; `mcp-server.js` ~438/~441).
- [x] **AC15: the tool descriptions name both key formats.**
  - `vaultUnlock`'s descriptions (`mcp-tools.js` ~698, ~709), `mcp-server.js` ~197 and the
    `vault-context.js` ~319 comment describe the admin key as a `GFADMIN-…` key, or an older X25519 key
    while one is still provisioned.
  - No key material in audit lines (unchanged).

**Rename, fixtures, docs and gates**

- [x] **AC20: the vault page still knows an admin key exists, and `adminPublicKey()` is gone.**
  - `internal-vault-state` (`register-vault-ipc.js` ~321-325) derives `adminProvisioned` from
    `adminLockState() !== 'none'`, still inside its existing non-throwing `try`. Without this, a page
    in state `current` (no public key) would say no admin key exists. The four-state `adminLock`
    field is leg 2's.
  - The store's `adminPublicKey()` has no callers left after AC14 and this change, so it is deleted.
  - `register-vault-ipc.test.js`'s fakes (~55-60, ~258-276) move to `adminLockState`, and a case
    proves `current` reads `adminProvisioned: true`.
- [x] **AC16: the field is renamed with nothing left behind.**
  - `adminPrivateKeyB64` no longer occurs in `src/` (code or comments) or `test/`, except a test that
    asserts its absence.
  - Every site from the flight's DD3 blast-radius list is migrated:
    - `vault-restore-workflow-invariants.test.js`'s marker scan (~32-49) moves to the new name with a
      **scoped** pattern. `adminKey` is a common token (`main.js` ~513-514 and `app-lifecycle.js` ~513
      use it for automation keys), so a bare `includes('adminKey')` would flag unrelated lines. Match
      the rotate result specifically (e.g. `res\.adminKey` or `\{ ok: true, adminKey`), keep
      `hitIndices.length > 0` meaningful, and neuter-verify it;
    - `main.js` `vaultRotateAdminKey` returns `{ ok, adminKey }`;
    - `register-overlay-ipc.js` reads `res.adminKey` and still sends the payload field `adminPrivateKey`
      (leg 2 renames that). `vault-admin-key-handlers.test.js` ~75/~95/~139 changes its fake's field,
      and ~95's payload assertion stays `adminPrivateKey`.
  - `grep -rn adminPrivateKeyB64 src test tests` is empty apart from that one absence test.
- [x] **AC17: the behavior fixtures still give their specs an admin key.**
  - `tests/behavior/fixtures/vault-login/build-fixtures.mjs` (~98, ~161) mints with `rotateAdminKey` after
    `setup()`, on the same store (still unlocked from setup), passing the master password it set up
    with. It writes the new-format key where it wrote the old one.
  - The fixture README (~43, ~59) and `tests/behavior/vault-mcp-surface.md` ~46 describe the new format.
  - Running the build script in a scratch directory produces a profile whose printed admin key opens
    every vault through `openAllWithAdminKey`. Record the output in the flight log.
- [x] **AC18: the documentation matches the new key model.**
  - `docs/vault.md`:
    - On-disk format: the JSON example shows `mrk.adminSecret` and no `adminPublicKeyB64`, and explains
      the legacy pair as read-only.
    - Key hierarchy: the slot table's `admin` row describes the HKDF secret and the legacy X25519 row
      as read-only.
    - Rotation & recovery: the `rotateAdminKey` row describes Replace; a `removeAdminKey` row is added.
    - MCP surface (~692-694): names both key formats.
    - Portability: backups carry no admin lock; restore never restored one.
  - `docs/mcp-automation.md` Vault tools (~946-949) is updated the same way.
  - The threat model and the backup advice are **not** this leg's (leg 2).
- [x] **AC19: all gates pass.**
  - `npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check` all pass.
  - The AC2 scan's literal stays the quoted `'x25519'`. The store's identity string is the template
    `x25519:${…}`, which correctly does not match. Do not widen the scan to a bare `x25519`.
  - The test count rises.
  - The seam count (41) and the `renderer.js` budget (1448) are unchanged, and `renderer.js` is not
    touched.

## Verification Steps

- **AC0, AC4:** run the worktree commands in the flight log, including `node -e` scripts against
  `<session-scratch>/pre/src/main/vault/vault-store.js`. Paste the outputs in the log.
- **AC1-AC3, AC5-AC14:** `node --test test/unit/<files>`. Name each new or changed test file in the
  flight log.
- **AC2 neuter checks:** mutate, run, see red, restore. Log the two runs.
- **AC16:** `grep -rn adminPrivateKeyB64 src test tests` returns only the absence test.
- **AC17:** run the build script in a scratch directory, plus a `node -e` that opens the profile with the
  printed key.
- **AC19:** run all four gates. Record the test count before and after.

## Implementation Guidance

1. **Measure AC0 before touching code.**
   - `git worktree add <session-scratch>/pre 97427a1`.
   - Write a scratch `node` script, kept **outside** the worktree, that requires
     `<session-scratch>/pre/src/main/vault/vault-store.js`. Load the store as
     `test/unit/vault-manager-v2.test.js` ~33-39 does:
     `vs.load(dir, { scryptParams: FAST_SCRYPT, getAutoLockMinutes: () => 10, listJars: () => JARS })`.
   - Call `unlock` before `changeMasterPassword`, which needs an unlocked store.
   - The script edits `manager.json` and checks (a)-(c).
   - Stop with `[BLOCKED:older-build-premise]` if anything differs.
2. **Crypto** (`vault-crypto.js`).
   - Add the constants: `HKDF_ADMIN_SECRET_INFO = 'gfvault/admin-secret/v1'`,
     `TYPE_ADMIN_SECRET = 'hkdf-admin'`, and the prefix `GFADMIN-`.
   - Add the generate, parse and is functions. Reuse `base32Encode`, `groupBase32` and `base32Decode`.
   - Add the wrap/unwrap pair, modelled on `wrapRecovery`/`unwrapRecovery`.
   - Delete the three writer-side functions and update the exports.
3. **Oracle** (AC3), before migrating any test: build it, then add the drift-guard test.
4. **Store.**
   - Add the validation (AC5) and the private helper `_openAdminMrk(key, manager)`, which returns
     `{ mrk, identity }` and branches on `isAdminSecretString`. It never installs the MRK. Only
     `unlockWithAdmin` passes the result to `_installMrk` (which triggers the vault upgrade). The
     grant and `openAll` paths stay stateless, as `openAllWithAdminKey` is today.
   - Then add `adminLockState`, `adminLockIdentities`, `openAllWithAdminKeyGrant`, and re-point
     `openAllWithAdminKey`/`unlockWithAdmin` at the helper.
   - Then change `rotateAdminKey`, add `removeAdminKey` (copy rotate's step-up block), fix `setup`,
     change `hadAdmin`, and strip admin fields in both export builders.
   - Zeroize every transient secret buffer as the surrounding code does.
5. **vault-context** (AC14), with the real-store tests.
6. **Rename** (AC16) across `src/` and `test/`.
7. **Migrate the tests** that call deleted functions onto the oracle:
   - `vault-binding` (~82-90), `vault-crypto` (~140, ~287, ~302, ~305), `vault-store`, `vault-manager-v2`,
     `vault-export-import`, `vault-bundle-v2`, `vault-admin-key-provision`;
   - fixtures that took the admin key from `setup()` (`vault-profile-fixture.js` ~97/~117).
   - Prefer adapting assertions to the new behaviour over deleting tests. Where a test pinned "setup
     mints an admin key", **rename** it to state the new intent.
8. **Behavior fixtures** (AC17), the **tool strings** (AC15) and the **docs** (AC18).
9. **Gates** (AC19), then `npm run format`.

## Edge Cases

- **A non-string `accessKey`** (array, object, number) passed to admin `vaultUnlock`.
  `isAdminSecretString` returns false, the X25519 import throws, and `vault-context` reports
  `{ unlocked: [] }`. Test an array and an object through the real store (CLAUDE.md planning rule on
  IPC-supplied values).
- **Lower case and spacing.** A `GFADMIN-` key typed in lower case, or with spaces, still parses. A key
  with the prefix but 31 or 33 bytes is a `VaultFormatError`. `vault-context` swallows it into
  `{ unlocked: [] }`.
- **State `both`:**
  - Replace deletes both slots and writes a fresh one.
  - Remove deletes all three fields.
  - An old key and a new key each open through their own slot.
- **v1 and v2 managers.** Every new envelope uses `manager.version` (the AAD binds it). Test in-place
  writers on a v2 manager: Replace and Remove keep version 2, and the master and recovery envelopes are
  untouched.
- **Concurrent mint.** `_assertMrkGeneration` still guards Replace against a lock or compromise
  rotation in flight.
- **An access key and the admin key in one session.** An access-key session in the same process (a jar
  tier) is unaffected by Replace and Remove.

## Files Affected

- `src/main/vault/vault-crypto.js`: new admin secret primitives; X25519 writers deleted.
- `src/main/vault/vault-store.js`: validation, state and identity reads, grant unlock, Replace, Remove,
  setup, `hadAdmin`, exports.
- `src/main/vault/vault-context.js`: grant identity, fail-closed `revalidate`, typedefs.
- `src/main/automation/mcp-tools.js`, `src/main/automation/mcp-server.js`: description strings and the
  typedef.
- `src/main/main.js`, `src/main/register-overlay-ipc.js`: the field rename (source side only).
- `src/shared/vault-recovery-template.js`: a comment.
- `test/helpers/vault-admin-legacy-oracle.js` (new), `test/helpers/vault-crypto-v1.js`,
  `test/helpers/vault-profile-fixture.js`.
- `test/unit/` existing files: `vault-crypto`, `vault-binding`, `vault-store`, `vault-manager-v2`,
  `vault-export-import`, `vault-bundle-v2`, `vault-admin-key-provision`, `vault-context`,
  `vault-totp-code-handler`, `vault-compromise-rotate`, `vault-restore-workflow-invariants`,
  `vault-admin-key-handlers`, `vault-setup-handler`, `vault-store-onunlock`, `sheet-menu-type-guard`,
  `register-vault-ipc`.
- `src/main/register-vault-ipc.js`: `adminProvisioned` from `adminLockState()` (AC20).
- `test/unit/` new files: the admin-secret tests and the no-X25519-writer scan.
- `tests/behavior/fixtures/vault-login/build-fixtures.mjs` and its README,
  `tests/behavior/vault-mcp-surface.md`.
- `docs/vault.md`, `docs/mcp-automation.md`.
- The flight log.

## Citation Audit

The citations here are taken from the flight spec. They were checked against `main` @ `97427a1` by two
Architect design reviews and a code survey on 2026-12-05, and the code is unchanged since (the branch was
cut from it with no source edits). Line numbers are given as `~` because this leg's own edits will move
them. Symbols are the durable reference.

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
