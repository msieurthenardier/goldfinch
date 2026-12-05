# Flight: Retire the Vault's Public-Key Lock

**Status**: in-flight
**Mission**: [Post-Quantum Readiness](../../mission.md)

> Architect design review: **approve with changes** (2026-12-05). Incorporated:
> - Replace and Remove must broadcast the lock state themselves; today's Replace does not
>   (DD7 per-path table).
> - Admin identity is captured from the same manager read that opened the key, and
>   revalidation fails closed (DD8).
> - The step-up sheet's unknown-mode fallback routes to the mint channel, so every mode site is
>   listed (DD3).
> - The legacy oracle must not wrap `vault-crypto.js`, and the X25519-writer scan is
>   function-granular (DD6).
> - "Review admin key…" opens the vault page directly in both lock states (DD7).
> - The page's Master-key controls are kebab items, and the page model carries the new state
>   (DD3, DD7).
> - `compromiseRotate`'s `hadAdmin` covers the new slot (DD3).
> - The lazy-with-peek prose is corrected (DD7).
> - The spec fixture registers its jar and builds the legacy manager entirely in the oracle.
>
> Second pass: **approve with changes** (2026-12-05). Incorporated:
> - The grant-returning unlock is a new method, so about 35 test call sites keep the `Map` (DD8).
> - The rename covers both field names, with the full blast radius, and the `vault-login`
>   behavior fixture is migrated (DD3, DD4).
> - The scan allows the `TYPE_ADMIN` constant, `importAdminPublicKey` is deleted, and the
>   extractor is built from `test/helpers/source-scan.js` (DD6).
> - The lock-state typedefs are listed (DD7).
> - The extra step-up mode sites are added (DD3).
> - The HAT notes that the page notice appears only after unlock.

## Contributing to Criteria

- [ ] **No newly written vault data depends on public-key cryptography.** Covers a profile set up
  after the change, an admin key minted after it, and every backup exported by the new build.
  _(DD1, DD4, DD5)_
- [ ] **An admin key minted before the change keeps unlocking every vault through admin
  automation** until the operator replaces it, and stops working once replaced. _(DD2, DD8;
  behavior-test-backed)_
- [ ] **A replacement admin key unlocks every vault through admin automation**, including a jar
  vault created after it was minted. _(DD1, DD8; behavior-test-backed)_
- [ ] **While a retired public-key lock remains, the vault indicator shows a warning dot** with
  an accessible description, and its menu tells the operator what to do. The dot clears without
  a restart once the lock is gone, whichever path removes it. _(DD7; dot behavior-test-backed,
  menu text and look `[by-eye]`)_
- [ ] **The operator can clear the warning without being forced to hold an admin key.** _(DD3)_
- [ ] **Backups keep restoring**, both those exported before the change and those exported
  after it. _(DD5, DD6)_
- [ ] **The vault documentation tells the truth under a quantum assumption**, and the
  instruction for pre-change backups is ready for the shipping release notes. _(DD9)_

Flight 2 owns the TLS criterion. There is no source artifact to reconcile, so no
reconnaissance applies: the mission's citations were checked by the mission Architect and again
in this flight's code interrogation (flight log, *Planning notes*).

---

## Pre-Flight

### Objective

Replace the vault's X25519 admin lock with a symmetric admin secret: 256 random bits, HKDF over
the root key (the MRK), the same construction the recovery key already uses. Keep admin keys
the operator already holds working until they choose to replace them, and give them a way to
remove the lock entirely. New profiles get no admin lock, and no backup carries one. The vault
indicator shows a warning dot while a retired lock remains. The documentation says plainly what
would fall to a future quantum attacker and what an operator holding older backups should do.

### Open Questions

- [x] Should backups carry the admin lock? → **No** (mission ruling 8 as superseded): no restore
  path opens it. See DD5.
- [x] How does an older build react to the new slot? → **It ignores it** (mission ruling 9);
  manager version unchanged. See DD2, with the measurement in leg `admin-secret`.
- [x] How does a profile whose setup lock nobody holds clear the warning? → **Remove admin key**,
  behind the master password (mission ruling 7). See DD3.
- [x] Can the app tell a setup-made lock from an operator-minted one? → **No**: both write the
  same pair (`setup` `vault-store.js:1611-1618`, `rotateAdminKey` :2073-2074). The warning and
  Remove work on any retired lock.
- [x] Is the admin state readable while the vault is locked? → **Yes**: `adminPublicKey()`
  reads `manager.json` with no key (`vault-store.js:4496-4498`). `internal-vault-state` already
  does this (`register-vault-ipc.js:321-325`).
- [x] Where is the admin key minted today? → On the vault page's Master-key section
  (`pages/vault.js:1060-1110`). The page calls `internal-vault-request-rotate-admin`, the chrome
  opens the `vault-stepup` sheet in `rotate-admin` mode, the sheet submits
  `menu-overlay:vault-rotate-admin` (`register-overlay-ipc.js:497-530`), and the key is shown
  once on `vault-adminkey-show`.
- [x] Is ML-KEM needed? → No. The admin lock never uses the asymmetric property (both writers
  already hold the MRK), so a symmetric secret is enough (mission constraint).

### Platform check (verified at planning, 2026-12-05)

| Premise | Evidence |
|---|---|
| Today's manager reader keeps unknown `mrk.*` keys and returns the document unchanged | `_readManager` validates master/recovery/admin pairing then `return doc` (`vault-store.js:1172-1229`) |
| In-place writers keep an unknown slot; rebuilding writers drop it | keep: `changeMasterPassword` :1992, `rotateRecovery` :2028, `rotateAdminKey` :2073-2075, `recoverMasterPassword` :2122; drop: `setup` :1613, `compromiseRotate` :2371-2376, `_adoptManagerCore` :2711-2720 |
| No restore or import path opens a bundle's admin lock | `_adoptManagerCore` writes `mrk: { master, recovery }` only (:2714-2719, comment "NO admin fields"); grep for `.admin`/`adminPublicKeyB64` in :2700-3400 finds no reader |
| Bundle validators keep accepting the admin pair, optional and paired | `validateBundleEnvelope` :756-770 |
| An old admin key string is recognisable | base64 PKCS8 DER, always 64 characters starting `MC4CAQAwBQYDK2VuBCIE` (`generateAdminKeypair` `vault-crypto.js:689-697`, measured with Node) |
| Admin automation detects a rotation only by comparing the public key | `vault-context.js:245-269` (`revalidate`, `adminPublicKey() === grant.adminPub`) |
| `setup()`'s admin private key is discarded | `register-overlay-ipc.js:307-313` forwards only `recoveryKeyDisplay` |
| `unlockWithAdmin` has no production caller | only tests call it; automation uses `openAllWithAdminKey` (`vault-context.js:332`) |
| No other public-key crypto in `src/` | mission Architect grep (mission Context) |

**Still to measure, in leg `admin-secret`:** how the pre-change store (`main`, run from a git
worktree) behaves on a manager carrying only the new slot. Expected: it opens with the master
password, its `openAllWithAdminKey` throws `no admin key provisioned`, and its
`changeMasterPassword` keeps the slot. If any of these is not so, divert (Adaptation Criteria).

### Design Decisions

**DD1 — The new admin key is a 256-bit random secret that wraps the MRK through HKDF, in a new
manager slot.**
- **Slot.** `mrk.adminSecret`: an envelope of a new type `hkdf-admin`. Its `keyId` is
  `admin-<16 random hex>`, minted fresh on every mint, and it doubles as the rotation marker
  (DD8). Wrapping key: `deriveHkdfKey(secret, salt, HKDF_ADMIN_SECRET_INFO)` with a fresh
  16-byte salt and a new info constant `gfvault/admin-secret/v1`. AAD:
  `envelopeAad(keyId, 'hkdf-admin', manager.version)`, the document's own version, as for every
  other manager envelope. The new wrap/unwrap pair follows `wrapRecovery`/`unwrapRecovery`'s
  shape, with the version argument required and no default (`vault-binding.test.js` pins).
- **Key string.** `GFADMIN-` followed by RFC 4648 base32 of the 32 bytes, unpadded, upper
  case, in hyphen-separated groups of 5. That is 52 base32 characters, the same display
  idiom as the recovery key (`groupBase32`). The parser accepts any case and ignores
  spaces and hyphens after the prefix. It requires exactly 32 bytes.
- **Telling old from new.** A string starting `GFADMIN-` (any case) is new. Anything else goes
  down the legacy X25519 path, unchanged. No guessing between the two.
- **Validation.** `_readManager` checks `mrk.adminSecret`'s shape when present:
  `isEnvelopeShaped`, plus `keyId` matching `^admin-[0-9a-f]{16}$` and
  `type === 'hkdf-admin'`. A malformed slot is a `VaultFormatError`, so the store loads loudly.
  This is the same rule as today's admin pair (`vault-store.js:1211-1227`) and is accepted as
  such: a hand-damaged optional slot refuses the store, and the operator's remedy is the
  documented one for any damaged manager.
- **Bundles are not validated for the slot.** No bundle carries it (DD5). A bundle that does
  is ignored on restore like today's admin pair, never opened and never re-exported.
- Rationale: the recovery key's construction is already proven and reviewed, and is quantum-safe.
  It adds no dependency and does not rely on lattice KEMs.
- Trade-off: a symmetric secret cannot be "sealed to" by a party without the MRK. No path needs
  that, because both writers already hold the MRK.

**DD2 — Transition states and the old key.** The manager's admin state is derived from its
fields, never stored. There are four states:

| State | Fields | Unlock with | Dot |
|---|---|---|---|
| `none` | neither | — (`no admin key provisioned`) | off |
| `retired` | X25519 pair (`mrk.admin` + `adminPublicKeyB64`) | old X25519 key | **on** |
| `current` | `mrk.adminSecret` only | `GFADMIN-` key | off |
| `both` | both, e.g. after an older build provisioned over a new profile | either | **on** |

- A new build never writes `both`. Minting writes the new slot and deletes the X25519 pair
  in one `_writeManager`, and Remove deletes all three fields.
- **The legacy read path is permanent.** `openAdminSeal` and `importAdminPrivateKey` stay,
  like `READABLE_VAULT_VERSIONS`.
- Nothing upgrades an old key automatically. Nothing can, because at master-password unlock
  the app does not hold the admin secret. The old key keeps working until the operator
  replaces or removes it (mission ruling 1).
- The manager document version does not change (mission ruling 9).

**DD3 — Replace and Remove, both behind the master password.**
- **Replace.** `rotateAdminKey({ masterPassword })` keeps its name, entry points, step-up,
  `_assertMrkGeneration` check and one-time display. It now mints a DD1 secret and drops any
  X25519 pair in the same write.
  - The show sheet's copy moves to the new key's format. Its "any previous admin key no
    longer works" line stays true.
  - On the vault page these are items in the Master-key management kebab
    (`pages/vault.js:1067-1100`), not buttons. The rotate item reads **Replace admin key**
    in states `retired`, `current` and `both`, and **Create admin key** in state `none`.
    Today's label is "Provision / rotate".
  - **Both field names become `adminKey`**: the store, `main.js` and handler field
    `adminPrivateKeyB64`, and the `vault-adminkey-show` payload field `adminPrivateKey`.
    The key is no longer a private key. Blast radius, from the second review's grep:
    - `adminPrivateKeyB64` in `src/`: `main.js` (3, including `vaultRotateAdminKey`'s
      `{ ok, adminPrivateKeyB64 }` at :1738-1741), `register-overlay-ipc.js` (4, including
      :510-516), `vault-store.js` (9), and a comment at `vault-recovery-template.js:13`.
    - `adminPrivateKeyB64` in tests: `vault-context` (23), `vault-store` (10),
      `vault-export-import` (5), `vault-admin-key-provision` (4),
      `vault-restore-workflow-invariants` (3, its marker regex at :32-49), 2 each in
      `vault-admin-key-handlers`, `vault-compromise-rotate`, `vault-manager-v2`,
      `vault-setup-handler`, `vault-store-onunlock` and `test/helpers/vault-profile-fixture.js`,
      and 1 in `sheet-menu-type-guard`.
    - `adminPrivateKey`: `register-overlay-ipc.js:516`, `vault-controller.js:647-648` and
      :1138, `menu-overlay.js:1664`, `chrome-preload.js:434`, and the `.d.ts` files.
- **Remove.** `removeAdminKey({ masterPassword })` is new: under `_withManagerLock` it does the
  same step-up re-unwrap as `rotateAdminKey`, then deletes `mrk.admin`, `adminPublicKeyB64`
  and `mrk.adminSecret` in one write. It keeps the document version.
  - Like Replace, it requires the vault unlocked. That is for parity with Replace's UI and
    `_withManagerLock` flow, not a cryptographic need, since the step-up alone proves the
    master password.
  - It is a no-op success in state `none`. The button is hidden there.
  - Wiring mirrors rotate exactly:
    - page button → `internal-vault-request-remove-admin` (class `internal`) → chrome
      `vault-request-remove-admin`;
    - `vault-stepup` sheet in a new mode `remove-admin` → `menu-overlay:vault-remove-admin`
      (class `sheet`, `SHEET_MENU_TYPES` row `['vault-stepup']`, four guards in order);
    - on success, a plain confirmation and no key display.
  - **Every step-up mode site is edited, or the mode lands on MINT.** `menu-overlay.js:1539`
    coerces any unlisted mode to `'mint'`, and `submitVaultStepup` (`:1478-1486`) falls
    through to `stepupMint`. The sites are:
    - the typedefs at `:1414` and `:1444`, and `menu-overlay-globals.d.ts:90-95`;
    - the coercion at `:1539`;
    - the copy at `:1451`, `:1482` and `:1545`;
    - the submit dispatch at `:1478`;
    - a new `removeAdminKey` method in `menu-overlay-preload.js`;
    - prose that counts the modes: `ipc-channel-table.js:277` ("three modes") and
      `vault-controller.js:828`, `:867`.

    A unit test proves an unknown mode is refused rather than minting. That changes today's
    fallback, so it is an explicit AC.
  - New channels are two table rows: `internal-vault-request-remove-admin` and
    `menu-overlay:vault-remove-admin` (`EXPECTED_CHANNELS` 211 → 213). The main→chrome
    `vault-request-remove-admin` is a send, not a table row. Update the pins together:
    - `ipc-gate-invariant.test.js:45`, `:120`;
    - `sheet-menu-type-guard.test.js` (`:125`, `:171-185`);
    - `register-browser-ipc.test.js:358-360`;
    - `renderer-globals.d.ts` (`onVaultRequestRemoveAdmin`, and the lock-state type).

    The chrome subscribes inside `vault-controller.js`, beside `onVaultRequestRotateAdmin`
    (`:641`), so `renderer.js` gains no line.
  - **`compromiseRotate`'s `hadAdmin`** (`vault-store.js:2286`, `manager.mrk.admin` only)
    becomes `adminLockState() !== 'none'`, so the "Everything rotated" card reports the new
    slot as revoked too.
- **Neither action is reveal-gated.** Replace isn't gated today, and its master-password step-up
  is the defence. Remove returns no secret. A design reviewer may argue otherwise; record the
  ruling either way.
- After either succeeds, main broadcasts `vault-lock-state` itself. **Today's Replace does
  not**: `vaultRotateAdminKey` (`main.js:1738-1749`) and its handler (`register-overlay-ipc.js:497-530`)
  return without it. Follow the squawk-0059 idiom (`register-overlay-ipc.js:357`): broadcast
  after the write, before the sheet closes. The vault page re-reads `internal-vault-state` only
  on that broadcast (`pages/vault.js:2035`), so its labels and notice depend on it too.

**DD4 — `setup()` stops minting an admin key.**
- It writes `mrk: { master, recovery }` and returns `{ recoveryKeyDisplay }` only. A no-admin
  manager is already legal (`vault-store.js:86-99`).
- `register-overlay-ipc.js`'s setup handler is unchanged in behaviour, but its comments and
  JSDoc are corrected.
- Test fixtures that took the admin key from `setup()` (`test/helpers/vault-profile-fixture.js`
  :97/:117) mint one with `rotateAdminKey` after setup, or take a retired-lock profile from the
  DD6 oracle.
- **`tests/behavior/fixtures/vault-login/build-fixtures.mjs:98,161`** destructures
  `adminPrivateKeyB64` from `setup()`. Without this change `vault-mcp-surface` would silently lose its
  admin vault key. It mints with `rotateAdminKey` after setup; update the fixture README (:43,
  :59) and `tests/behavior/vault-mcp-surface.md:46` to the new key format.

**DD5 — No backup carries an admin lock.**
- `_exportVault` (~2486-2501) and `_exportProfile` (~2561, ~2665-2670) stop copying
  `mrk.admin`, `adminPublicKeyB64` and `mrk.adminSecret`.
- The bundle readers keep accepting old bundles that hold the X25519 pair, as validated today,
  and still never open it.
- An older build restoring a new bundle sees a legal no-admin bundle.
- No bundle version change.

**DD6 — No production code writes X25519 again; legacy evidence comes from an independent
oracle.**
- `sealToAdmin`, `generateAdminKeypair` and `importAdminPublicKey` leave `vault-crypto.js`.
  `importAdminPublicKey` has only a test caller (`vault-crypto.test.js:305`), which migrates
  to the oracle.
- A source scan in a new or extended invariant test fails on `generateKeyPairSync(`, `sealToAdmin(`,
  `diffieHellman(` or `'x25519'` anywhere in `src/main/**`, except the read path in
  `vault-crypto.js` (`openAdminSeal`, `importAdminPrivateKey`).
- The scan is **function-granular**: it parses `vault-crypto.js` by function and allows the
  X25519 calls only inside `openAdminSeal` and `importAdminPrivateKey`. The one module-scope
  exception is `const TYPE_ADMIN = 'x25519'` (`vault-crypto.js:92`), which the read path still
  needs, and the scan allows it by name.
  - Build the extractor from `test/helpers/source-scan.js`: find `function <name>(`, then
    bracket-match the body on the comment-masked source (`maskComments` :83,
    `findMatchingBracket` :145).
  - Do not reuse `browser-import-boundary.test.js:117`'s `extractFunctionBody`. It is keyed to
    nested, indented functions. The seal
  (`vault-crypto.js:534-535`) and the open (`:564`) share a file, so a file-level exemption
  would let a writer return unnoticed.
- Legacy fixtures come from a raw `node:crypto` builder in `test/helpers/`, shaped like
  `vault-oracle.js`. **It builds the entire retired-lock manager itself**: a fresh MRK, the
  master envelope (scrypt at the store's parameters), the recovery envelope, the X25519 seal and
  public key, and the global vault file. It returns the old key string, so no fixture reads the
  store's private `mrk`. It imports nothing from `vault-crypto.js`.
  - `vault-crypto-v1.js:28-29` today wraps `vault-crypto`'s own `sealToAdmin`/`openAdminSeal`, so
    it is not independent. Its admin wrappers move onto the raw builder.
  - Tests calling `sealToAdmin`/`generateAdminKeypair` migrate to the builder:
    `vault-binding.test.js:82-90`, `vault-crypto.test.js` (:140, :287, :302), `vault-store.test.js`,
    `vault-manager-v2.test.js`, `vault-export-import.test.js` and `vault-bundle-v2.test.js`.
  - The new wrap/unwrap pair joins `vault-binding.test.js`'s manager-envelope test (:78-93), which
    pins that the version argument has no default.
- Leg `admin-secret` additionally cross-checks once: a manager and key made by the
  **pre-change** store (a `main` worktree) unlock on the new build. The result is recorded in the
  flight log.
- No committed known-answer vector. The user-global rule stands; the M23 vector was an explicit
  operator exception and none is asked for here.

**DD7 — The warning is a main-computed flag on the existing lock-state push.**
- **Source of truth.** `manager.json` on disk, read by a new store method
  `adminLockState()` that returns `'none' | 'retired' | 'current' | 'both'` and never throws
  (an unreadable manager answers `'none'`, matching `adminProvisioned`). It needs no key.
  Unit matrix: all four states, an unreadable manager, and a v1 and a v2 manager.
- **Push.** `vault-wiring.js`'s lock-state projection, `{ setUp, unlocked }` today
  (~155-165), gains `retiredAdminLock: boolean`, true for `retired` or `both`. It rides both
  `vault-lock-state` (broadcast) and `vault-lock-state-get` (the chrome's boot read).
  - The hard-coded payload types gain the field: `renderer-globals.d.ts:604`, `:1043` and the
    JSDoc at `vault-controller.js:696`.
  - No new channel, and no line in `renderer.js`.
  - `vault-lock-changed`, the guest-side `{ unlocked }` send at ~174, is untouched.
  - **Lazy-with-peek, stated correctly.** `computeVaultLockState()` already calls
    `getVaultStore()`, which constructs the store (`vault-wiring.js:158-161`), and the chrome's
    boot read (`main.js:1847`) constructs it today. The quit and power paths are safe only
    because they never call it. The flight adds no call there, and their `peekVaultStore()`
    pins stay green.
  - The new manager read also runs inside the quit lock's `onLock` broadcast, so it must not
    throw (it doesn't, see above), and it adds one small synchronous file read.
- **Freshness.** The flag is recomputed on every broadcast and on the boot read. Every manager
  write that can change the admin state must be followed by a broadcast, with a unit test per path:

  | Write | Broadcast today | Action |
  |---|---|---|
  | `setup` | yes, `main.js:1632-1633` | test only |
  | `rotateAdminKey` (Replace) | **no** (`main.js:1738-1749`) | **add** (DD3) |
  | `removeAdminKey` (Remove) | new | **add** (DD3) |
  | `compromiseRotate` | yes, via `_installMrk` → `onUnlock` (`vault-wiring.js:149`) | test only |
  | fresh adopt / `importVault` fresh | yes, `_installMrk` and `ackVaultReveal` (`vault-wiring.js:333-335`) | test only |
  | `restoreProfile` | yes, `vault-wiring.js:554` | test only |
  | `changeMasterPassword`, `recoverMasterPassword` | yes (`main.js:1763-1765`, `:1796`) | none (no admin change) |
  | `rotateRecovery` | no (`main.js:1719-1728`) | none (no admin change) |

  - Maximum staleness: none for writes made by this process. A manager edited by another process
    (an older build, or a hand edit) is not noticed until the next broadcast. That is accepted,
    and it is the same freshness as `adminProvisioned`.
- **Chrome.**
  - `buildVaultIndicatorModel` gains `retiredLock`, shown while `setUp`, in both lock states.
  - The controller toggles a class `vault-retired-lock` on `#vault-indicator`.
  - It sets `aria-describedby` to a new `.sr-only` sibling `#vault-indicator-note`, whose text
    is `Admin key uses retired encryption`, or empty when off. This is the kebab dot's pattern
    (`overlay-menus.js` `applyKebabDot`).
  - `aria-label` is unchanged.
  - `title`: `Vault — admin key uses retired encryption` while on, unless the automation-held
    title applies.
- **CSS.**
  - The automation-held badge already uses `#vault-indicator::after` (top-right accent,
    `styles.css:2134-2144`), so the warning dot is `#vault-indicator.vault-retired-lock::before`.
  - It sits bottom-right, in a colour distinct from the accent, with non-text contrast of at
    least 3:1 against the toolbar in both themes, and `pointer-events: none`.
  - The button box doesn't change. Both badges can show at once.
- **Menu** (`page-context-model.js` vault branch, both lock states).
  - While `retiredLock`, the menu leads with the note `Admin key uses retired encryption` and
    the item **Review admin key…** (`action:vault-admin-review`), then a separator, then
    today's items.
  - Dispatch: **open `goldfinch://vault` in both lock states**, through `openVaultPage()`.
    There is no reusable unlock-then-open path. Left-click's `unlockNow` deliberately keeps
    no pending state (`vault-controller.js:470-473,503-507`), and `onVaultLockState` continues
    only a fill flow (`:696-707`). A new stash would need abandon handling.
    - The page has its own locked affordance. Once the operator unlocks there, the lock-state
      broadcast re-renders it and the Master-key section (with the notice) appears.
    - `indicatorAction` accepts only `lock`/`unlock` (`:477-481`). It gains `review-admin`,
      and the `overlay-dispatch.js` typedef and branches (`:46`, `:270-272`) gain
      `action:vault-admin-review`.
  - The vault page's Master-key section shows a new notice row in state `retired`/`both`, using
    the copy in DD9. The row has no controls of its own: it names the kebab's Replace and Remove
    items. The kebab gains **Remove admin key** in every state but `none`.
  - `internal-vault-state` (`register-vault-ipc.js:320-332`) gains `adminLock` (the four-state
    value) and derives `adminProvisioned` from it, true for every state but `none`. Today it is
    `adminPublicKey() !== null`, which would be false in state `current`.
    - `buildVaultView`/`VaultView` (`vault-page-model.js:23,81,102-105`; typedefs :23, :62)
      carries `adminLock`.
    - Its `deepEqual` tests, the `register-vault-ipc.test.js` fakes (`:55-60`, `:258-279`) and
      `vault-indicator-model.test.js` all update.

**DD8 — Admin automation accepts both key kinds; rotation detection uses a lock identity.**
- A new store method `openAllWithAdminKeyGrant(key)` returns `{ keys, identity }`, both from
  **one** manager read. `vault-context.js:332` switches to it. `openAllWithAdminKey(key)` stays a
  thin wrapper returning the `Map`, because about 35 test call sites use it that way (second
  review's list). The new method's behaviour:
  - a `GFADMIN-` key needs `mrk.adminSecret` (absent → `no admin key provisioned`), and its
    identity is `sym:<keyId>`;
  - any other string takes today's X25519 path (absent → the same message), and its identity is
    `x25519:<adminPublicKeyB64>`.
  - A wrong key of either kind fails GCM and is reported as today (`vault-context.js` swallows
    it into `{ unlocked: [] }`).
  - Today the grant reads `adminPublicKey()` in a second, separate read (`vault-context.js:333-337`).
    A Replace between the two reads would record the new identity against an old-key grant, so
    the grant would never be revalidated away. One read closes that.
- The store gains `adminLockIdentities()` → the array of identities currently on disk:
  - state `none`: `[]`;
  - state `retired` or `current`: one identity;
  - state `both`: two identities.
- `revalidate` (`vault-context.js:245-269`) keeps a grant only while its recorded identity is in
  that array. Replace, Remove, compromise rotation and an older build's re-provision each drop
  the session's keys on its next vault operation, as today.
- **Fail closed.** If the store lacks the method, or it throws, the keys are dropped. Today's
  fallback is `typeof … === 'function' ? … : true` (`:261-262`), which keeps them.
- The `vault-context.test.js` fakes (`:320`, `:348`, `:820`), the typedefs (`vault-context.js:64`,
  `:67`, `:159`, `:164`, `:295`, `mcp-server.js:438`, `:441`) and the fake in
  `vault-totp-code-handler.test.js:268` follow the new method.
- `unlockWithAdmin` (no production caller) shares a private `_openAdminMrk(key, manager)` helper
  with `openAllWithAdminKey`, so both accept both kinds. Its test callers keep working.
- `adminPublicKey()` stays for its other callers until leg 2 confirms none remain.
- The tool descriptions (`mcp-tools.js:698`, `:709`, `mcp-server.js:197`) and the
  `vault-context.js:319` comment name both formats.
- Audit lines are unchanged and never carry key material.

**DD9 — Documentation and operator copy.**
- **`docs/vault.md`**, at the sections the code interrogation listed (flight log): on-disk
  format (the JSON example gains `adminSecret` and loses `adminPublicKeyB64`), key hierarchy
  slot table, rotation & recovery (Replace, Remove), MCP surface, portability (backups carry no
  admin lock), lifecycle and threat model.
  - The threat model gains a **"Under a quantum assumption"** paragraph:
    - what falls: an X25519 lock in a `manager.json` or in a backup exported before this
      version, and through it the MRK and every vault;
    - what doesn't: everything symmetric, plus the master password's strength as scrypt
      allows.
  - A **"Backups made before vX.Y.Z"** subsection tells the operator to run a compromise rotation
    (new MRK), confirm, and then delete the old backups. Rotation of the admin key alone does
    not help, because it re-seals the same MRK.
- **`docs/mcp-automation.md`**: the vault tools' admin-key bullet (~946-949), plus the two key
  formats and that an older build ignores the new kind.
- **`CLAUDE.md`**: the password-vault bullets gain one line on the admin key's two kinds, the
  no-X25519-writer pin and the retired-lock flag on `vault-lock-state`.
- **Release notes**: the flight log holds the exact *Before you upgrade* text (an older build
  cannot use a new admin key; backups made before this version should be retired after a
  compromise rotation). Release-prep copies it into `docs/releases/vX.Y.Z.md`. The flight does not
  create that file, because its version is set at release-prep.
- Copy on screen (the dot note, menu note and page notice) is fixed here and checked by eye at
  the HAT. Page notice: `Your admin key uses encryption that is being retired. Replace it, or
  remove it if you don't use admin automation.`

**DD10 — Contracts the behavior spec depends on.** Changing any of these is a spec re-author, not
an inline HAT fix:
- `#vault-indicator`'s class `vault-retired-lock`;
- `#vault-indicator-note` and its text;
- the `GFADMIN-` prefix;
- `vaultUnlock`'s result shape `{ unlocked: [...] }`;
- the `adminLock` values on `internal-vault-state`;
- the `adminKey` field on Replace's result and the `vault-adminkey-show` payload;
- the store method names the fixture script calls (`rotateAdminKey`, `removeAdminKey`,
  `adminLockState`, `exportProfile`), and the fixture's subcommands (`legacy-setup`, `replace`,
  `add-jar`, `remove`, `export`, `inspect`).

### Shared Mechanisms Touched

| Mechanism | Change | Existing users that must be unaffected |
|---|---|---|
| `vault-lock-state` push / `vault-lock-state-get` | one added boolean | indicator locked/unlocked/automation-held rendering; the unlock continuations in `vault-controller.js` (picker spring, generate row, pending flows); internal pages that receive the broadcast |
| `vault-stepup` sheet | a fourth mode `remove-admin` | `mint`, `rotate-recovery`, `rotate-admin` modes and their channels' menu-type rows |
| Vault indicator `::after` / button box | new `::before` badge | automation-held badge; 32×32 box; focus ring (`toolbar-focus-ring-pin.test.js`) |
| Vault toolbar context menu | note + item prepended when flagged | Lock now / Unlock now / End automation access, and their dispatch |
| Bundle export | admin fields omitted | restore, merge restore, adopt, single-vault import, `exportProfile` v2 rebuild |
| `internal-vault-state` | `adminLock` added | `adminProvisioned` consumers, the "Everything rotated" card, sever offer |

### Apparatus (premise-audited on both axes)

- **Act.** The sheet is unscriptable at every tier (CLAUDE.md, standing unobservable list), so no
  agent types a master password. Profile states are prepared **with the app closed** by a Node
  fixture script that drives the Electron-free `VaultStore` directly against the dev profile's
  `userData/vaults/`: replace, remove, add a jar, export. The retired-lock profile itself comes
  whole from the DD6 oracle.
  - Adding a jar also registers it with the jar store (`jars.load(userDataDir)`, as
    `tests/behavior/fixtures/vault-card/seed-cards.mjs:32,79` does).
    `openAllWithAdminKey` opens only `GLOBAL_ID` plus `listJars()` (`vault-store.js:4539-4543`),
    so an unregistered jar file would never be opened.
  - Precedent for running the store under plain Node: `seed-cards.mjs` and `build-fixtures.mjs`.
  - In the app, admin automation calls `vaultUnlock` with an admin bearer key from
    `GOLDFINCH_AUTOMATION_DEV_MINT=1` and a vault admin key from the fixture script.
  - Replace and Remove through the UI are `[by-eye]` (HAT). Their "clears without a restart" is
    shown by eye. A spec step covers the restart-free clear only if Remove can be reached without
    the sheet. It can't, so the spec checks it across a relaunch and the HAT covers live.
- **Observe.**
  - `vaultUnlock`'s return value (`mcp-tools.js:693-715`).
  - The chrome DOM through `getChromeTarget` + `evaluate` (admin): the class list and the
    `#vault-indicator-note` text. `evaluate` returns class lists reliably.
  - `manager.json` and exported bundles read from disk (`jq` over the slot keys).
  - `internal-vault-state` through `evaluate` on a `goldfinch://vault` tab
    (`window.goldfinchInternal`).
  - The menu, the dot's look, the page notice and the step-up sheet are `[by-eye]`.

### Prerequisites

- [ ] `npm run dev:automation` with `GOLDFINCH_AUTOMATION_ADMIN=1 GOLDFINCH_AUTOMATION_DEV_MINT=1`
  launches on this host, and a `connectAutomation()` script attaches (standing apparatus;
  re-probe at leg 1 start).
- [ ] The dev profile's `userData` path is known for the fixture script (`docs/dev-testing.md`), and
  a scratch `XDG_CONFIG_HOME` is used for every spec run, never the operator's real profile.
- [ ] A `main` worktree for the pre-change cross-check (DD6), created at leg 1 and removed after.

### Pre-Flight Checklist

- [x] All open questions resolved
- [x] Design decisions documented
- [ ] Prerequisites verified
- [x] Validation approach defined
- [x] Legs defined

---

## In-Flight

### Technical Approach

Leg `admin-secret` lands the whole store, crypto and automation change behind unit tests:
DD1 crypto and parser, DD2 state derivation, DD3 store methods, DD4 setup, DD5 exports, DD6
oracle and pin, DD8 automation, plus the format and MCP sections of the docs. The leg measures
the older-build premise first.

Leg `retired-lock-warning` adds what the operator sees: the DD7 flag, dot, menu and page notice,
DD3's Remove wiring, Replace's new labels and sheet copy, and the threat-model and backup
sections of the docs and CLAUDE.md. It also finalises the behavior spec and runs it.

The HAT leg walks the by-eye parts, using a scratch profile with a retired lock first and the
operator's own dev profile last, if they choose.

The irreversible step on a real profile is the operator pressing Replace or Remove, and it comes
last (M23 F2 lesson: "order irreversible steps last and alone"). Nothing in this flight rewrites
an existing profile without the operator asking.

### Checkpoints

- [ ] Older-build premise measured on the pre-change tree and recorded (leg 1, before any code)
- [ ] New and old admin keys both open every vault through `openAllWithAdminKey`; Replace drops the
  X25519 pair; Remove clears every admin field; setup and exports write no admin lock (leg 1)
- [ ] Source scan: no X25519 writer in `src/main/**` (leg 1)
- [ ] Dot, note and menu present exactly while `retired`/`both`, in both lock states (leg 2)
- [ ] `vault-admin-key-transition` passes (leg 2)
- [ ] HAT walked (leg 3)

### Adaptation Criteria

**Divert if**:
- The pre-change store does not ignore `mrk.adminSecret` as expected (it refuses the manager,
  strips the slot on an in-place write, or reports the vault unreadable). Mission ruling 9 then
  needs the operator again before anything is built on it.
- A path is found that opens a bundle's admin lock (DD5 rests on there being none).
- The warning cannot be computed without constructing the store on a quit or power path.

**Acceptable variations**:
- Method, constant or channel names differ from those written here, if the DD10 contract names
  are kept or the spec is updated in the same leg.
- The dot's exact position or colour, within DD7's rules.
- Remove allowed from the locked state, if the step-up makes that natural; record it.

### Legs

> **Note:** These are tentative suggestions, not commitments. Legs are planned and created one at a time as the flight progresses. This list will evolve based on discoveries during implementation.

- [x] `admin-secret` - The symmetric admin secret, both-kind unlock, Replace/Remove store methods,
  setup and export without admin locks, the no-X25519-writer pin, automation and format docs.
- [x] `retired-lock-warning` - The retired-lock flag on the lock-state push, the indicator dot,
  note and menu, the vault page notice and Remove/Replace wiring, threat-model docs and CLAUDE.md,
  and a run of `vault-admin-key-transition`.
- [ ] `hat-and-alignment` *(optional)* - Guided HAT: the dot and menu in both lock states and
  alongside the automation-held badge, Replace and Remove through the sheet, a live clear without
  restart, admin automation with old and new keys, iterative fixes. Walk-through note: "Review
  admin key…" on a locked vault opens the page's locked banner. The notice appears only after
  unlocking there (`pages/vault.js:802-823`), as designed.

---

## Post-Flight

### Completion Checklist

- [ ] All legs completed
- [ ] Code merged
- [ ] Tests passing (`npm test`, `typecheck`, `lint`, `format:check`)
- [ ] Documentation updated (`docs/vault.md`, `docs/mcp-automation.md`, `CLAUDE.md`)
- [ ] Release-note text recorded in the flight log for release-prep

### Verification

- `npm test` green, including the new admin-secret, transition-state, export and no-X25519-writer
  tests, and the pre-change cross-check recorded in the flight log.
- Behavior spec [`vault-admin-key-transition`](../../../../tests/behavior/vault-admin-key-transition.md)
  passes on a scratch profile.
- HAT walked by the operator, with any fixes logged.
