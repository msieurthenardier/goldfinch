# Goldfinch Password Vault

A reference for Goldfinch's built-in password vault (Mission 12) — an encrypted,
per-jar-and-global credential store with an explicit-gesture human fill path and a
deliberately **fill-only** automation surface. The vault is the browser's own manager: it
is not an autofill engine, and no stored secret is ever readable from web content except
the one credential a fill effect injects.

> **Zero runtime dependencies.** The entire cryptographic core (`src/main/vault/vault-crypto.js`)
> imports only `node:crypto` plus Node built-ins. Nothing in the vault adds to Goldfinch's
> dependency surface — the one sanctioned runtime dep (`@modelcontextprotocol/sdk`) is the
> MCP transport, not the vault.

## Overview & goals

- **Encrypted at rest, authenticated.** Every item is sealed with AES-256-GCM under a
  random 256-bit vault key. A wrong key or any tampered byte fails GCM authentication and
  throws a typed error — never a corrupt buffer, never a silent partial read.
- **Structural compartmentalization.** There is a **global** vault plus one lazily-created
  vault per persistent cookie jar. Unlocking one jar's vault does not open another's; burner
  and internal partitions have no vaults at all. The boundary is enforced by key derivation,
  not policy.
- **Master-equivalent secrets never touch the vault page DOM.** Master password, recovery
  key, per-jar access secret, and admin key are entered and displayed only through
  the chrome-owned menu-overlay **sheet**, over a dedicated dual-zeroized Buffer channel.
- **Fill-only automation.** The five MCP vault tools can unlock, browse metadata, read a
  live TOTP code, fill a matching credential into a page, or answer a pending HTTP
  basic-auth prompt — but a password is **never** returned across the automation boundary.
- **Unrecoverable by design.** Lose the master password *and* the recovery key and the data
  is permanently gone. There is no backdoor and no vendor recovery path (see *Threat model*).

Module layout:

| Concern | Module |
|---|---|
| Pure crypto core (KDFs, AES-256-GCM, four envelope ops, `.gfvault` serialize/parse, TOTP) | `src/main/vault/vault-crypto.js` |
| Stateful store (`manager.json` + `.gfvault` persistence, MRK model, unlock lifecycle, rotations, export/import, delete) | `src/main/vault/vault-store.js` |
| Per-session automation vault context (fill-only) | `src/main/vault/vault-context.js` |
| Human fill orchestration (picker model, gesture fill, capture hold/settle) | `src/main/vault/vault-human.js` |
| Broadened capture-gesture classification + entry-ordinal resolution (main world) | `src/preload/vault-gesture-policy.js` |
| Password-field role classification (sign-in / sign-up / rotation) + login-scope widening | `src/preload/password-field-roles.js` |
| Generate-in-picker policy: `passwordrules` parser, `resolvePolicy`, `generateCandidates` | `src/shared/password-policy.js` |
| Isolated-world Generate-in-picker fill (`fillGeneratedForm`) | `src/preload/vault-fill-fields.js` |
| Isolated-world entry observer (detection, value-bound provenance, DD3h snapshot) | `src/preload/vault-entry-observer.js` |
| Main-world entry-tracker policy (install lifecycle, gesture-time snapshot read, fill routing) | `src/preload/vault-entry-tracker.js` |
| Item schema SSOT (per-type secret/non-secret maps) | `src/shared/vault-item-schema.js` |
| Origin matcher (exact vs. registrable-domain opt-in) | `src/shared/origin-match.js` |
| Vendored Public Suffix List resolver (shared with `trackers.js`, squawk 0035) | `src/main/psl.js` (+ `public_suffix_list.dat`) |
| Chrome-owned entry/display sheets | `src/renderer/menu-overlay.js` + `src/shared/vault-*-template.js` |
| MCP vault tools + audit | `src/main/automation/mcp-tools.js`, `mcp-server.js` |

## On-disk format

Everything lives under `userData/vaults/`:

- **`manager.json`** — one per profile, owned by `vault-store.js` (format id `gfmanager`,
  version 1 or 2 — see the v2 note below). It holds no item data — only the wrapped
  Manager Root Key and the KDF params (v1 shown):

  ```json
  {
    "format": "gfmanager",
    "version": 1,
    "kdf": { "algo": "scrypt", "N": 131072, "r": 8, "p": 2, "maxmem": 201326592 },
    "mrk": {
      "master":      { "keyId": "master",    "type": "scrypt",        "salt": "<b64>", "iv": "<b64>", "ct": "<base64-ciphertext>", "tag": "<b64>" },
      "recovery":    { "keyId": "recovery",  "type": "hkdf-recovery", "salt": "<b64>", "iv": "<b64>", "ct": "<base64-ciphertext>", "tag": "<b64>" },
      "adminSecret": { "keyId": "admin-<16 hex>", "type": "hkdf-admin", "salt": "<b64>", "iv": "<b64>", "ct": "<base64-ciphertext>", "tag": "<b64>" }
    }
  }
  ```

  Every field of consequence is ciphertext; the manager holds no plaintext secret or public key
  of the current format. `mrk.adminSecret` is **optional** (it exists only while the operator
  has created an admin key), and a profile `setup()` writes has just `master` and `recovery`.

  **The retired X25519 admin lock (read-only, permanent).** Builds before Mission 25 wrote
  the admin lock as an X25519 seal: `mrk.admin` (`"keyId": "admin-pub"`, `"type": "x25519"`,
  with an `epk`) plus a plaintext `adminPublicKeyB64` beside `mrk`. Those documents still
  load and the old admin key still opens them (`openAdminSeal`, `importAdminPrivateKey` stay
  as a permanent read path, like `READABLE_VAULT_VERSIONS`), but **no code writes the pair
  any more**: Replace deletes it, Remove deletes it, setup never writes it, no backup carries
  it, and a source scan (`no-x25519-writer-invariant.test.js`) keeps every X25519 writer out of
  `src/main/**`. A manager may even hold both locks (`both`: an older build provisioned over
  a new profile); the admin state is derived from the fields — `none`, `retired` (the pair
  only), `current` (`mrk.adminSecret` only), `both` — and never stored. An older build
  ignores `mrk.adminSecret` (it opens, its `openAllWithAdminKey` says `no admin key
  provisioned`, and its in-place writers keep the slot), so the manager version did not change.

  **The admin fields are optional at BOTH versions (M18 F2 Leg 1 for v2; relaxed to v1
  M18 F3 Leg 2).** A manager document may omit every admin field — an unprovisioned (or
  compromise-revoked, or never-minted) admin slot is a deliberate state, not corruption.
  The retired pair is validated identically at both versions and is present *together* or
  absent *together* (a lone seal or lone public key is malformed → `VaultFormatError`);
  `mrk.adminSecret` must be envelope-shaped with a `keyId` matching `^admin-[0-9a-f]{16}$` and
  `type: "hkdf-admin"`, or the store refuses to load (the same load-loudly rule). The
  trade-off, accepted: a slot-deletion tamper now degrades to the no-admin *state* instead of
  a loud format error; envelope
  integrity itself stays GCM/AAD-protected regardless. Manager envelopes bind the
  *document's* stated version in their AAD, and a document's envelopes are always
  homogeneous: v2 is written only by operations that rewrite the full envelope set
  (compromise-mode rotation, and a bundle-driven fresh adopt whose bundle happens to be
  v2-effective); single-slot rotations preserve the document's existing version.

- **`<vaultId>.gfvault`** — one per vault (`global.gfvault`, then `<jarId>.gfvault` created
  lazily on the first credential save into that jar). Format id `gfvault`, **version 2 for every
  file the app writes anew** (version 1 is still read, permanently), owned by `vault-crypto.js`.
  It is a self-contained JSON document:

  ```json
  {
    "format": "gfvault",
    "version": 2,
    "vaultId": "<hex-or-jar-id>",
    "kdf": { "...": "scrypt params" },
    "envelopes": [
      { "keyId": "mrk",       "type": "mrk",        "iv": "...", "ct": "<base64-ciphertext>", "tag": "..." },
      { "keyId": "<mint-id>", "type": "hkdf-access", "salt": "...", "iv": "...", "ct": "<base64-ciphertext>", "tag": "..." }
    ],
    "items": { "iv": "...", "ct": "<base64-ciphertext>", "tag": "..." }
  }
  ```

  `items` is the AES-256-GCM-sealed JSON array of items. Each `.gfvault` carries exactly one
  `mrk` envelope (its vault key wrapped under the MRK) plus zero or more `access` envelopes
  (that same vault key wrapped under a per-jar automation secret).

Writes go through `atomic-write` (`writeFileAtomic`). Every envelope's `keyId` + `type` and
the document `version` are bound as GCM AAD, so relabelling an envelope or downgrading a
version fails authentication rather than silently succeeding — the load path (`parseVault`,
`_readManager`) trusts the parsed plaintext header only because tampering it breaks the tag.

**Version and vault id are explicit at every call (Mission 23 Flight 2 leg `vault-binding`).**
`vault-crypto` has no default version and no default vault id. `READABLE_VAULT_VERSIONS`
(`{1, 2}`, permanently) and `WRITE_VAULT_VERSION` (2) replace the old single `VERSION`; `serializeVault`
takes the document's own `version` (required, refused outside the readable set) and
`parseVault` accepts any readable version. `itemsAad(version, vaultId)` and
`mrkEnvelopeAad(version, vaultId)` (the vault-key envelope's AAD, now exported from
`vault-crypto`) give exactly today's strings at version 1 (`gfvault/items/1`,
`gfvault/mrk-env/v1`) and bind the vault id from version 2 on; the id is **required for every
version**, version 1 merely ignores its value, so a call site that forgets it fails now rather
than only when a later version is switched on. The six manager-envelope functions
(`wrapMaster` ... `openAdminSeal`) require a `version` too. The **access-envelope AAD is pinned
at version 1** (`ACCESS_ENVELOPE_AAD_VERSION`): only an access key's holder can re-wrap its
envelope, so it must not follow a document's version. Every store call site passes the
document's own version and the id of the slot it read (`_readVault(vaultId)`), never the
file's own `vaultId` field; a writer that rewrites an existing document passes that document's
version, a writer that builds a new file passes `WRITE_VAULT_VERSION`. A document embedded in
a bundle uses `bundleBindId(entry.bindId, doc)` (below).

### File version 2 (leg `vault-format-v2`)

**Every file the app writes anew is version 2, bound to its vault.** Version 2 changes two
AAD strings and nothing else in the document:

| What | Version 1 | Version 2 |
|---|---|---|
| Items blob | `gfvault/items/1` | `gfvault/items/2/<vaultId>` |
| Vault-key envelope (`mrk`, wrapped by the master key) | `gfvault/mrk-env/v1` | `gfvault/mrk-env/v2/<vaultId>` |
| Access envelope | `gfvault/env/1/hkdf-access/<keyId>` | **the same, pinned at 1** (`ACCESS_ENVELOPE_AAD_VERSION`) |

**`<vaultId>` is the slot's, not the file's field.** For a slot read it is the id the store
was asked for (`global`, or the jar id); the file's own `vaultId` field is only compared to it
as an early diagnostic (and, being unauthenticated, is never used to choose a decrypt id —
source-scan pinned). New vaults (setup, a jar's lazy first write, import, restore, adopt) and
compromise rotation write version 2. **A writer that rewrites an existing document keeps that
document's version** (save, delete, import of logins, `confirmedOrigins`, the restore merge,
minting and revoking an access key): a version-1 file stays version 1 and stays readable, a
version-2 file stays version 2. The version is authenticated (it is in the AAD), so a file
cannot be relabelled either way: version 2 edited to 1 and version 1 edited to 2 both fail to
open (`VaultAuthError`).

**What a swapped file does, at each reader.** A version-2 file copied into another vault's
slot is refused: the human path (`listItems`, `revealItem`, ...) and the admin-key path
(`openAllWithAdminKey`) fail at the key envelope, whose AAD names the slot; the access-key
path opens the key (the access envelope's AAD names no vault) but the items AAD for the
requested slot then fails the read. While the file's plaintext `vaultId` field still names the
other vault the failure is the typed `VaultWrongVaultError`; with the field edited to the slot
it is an authentication failure. Never the other vault's items, never an empty vault, never a
quarantine. A **version-1** file in the wrong slot still opens (it binds no id) and is logged.

**Mixed profiles are normal.** A profile with version-1 and version-2 files side by side
is what a skipped conversion leaves (see *The upgrade* below), and every operation (list, reveal, save, delete,
copy both ways, access-key mint/revoke/open, admin-key open, automation reads, restore,
rotation) works on each file at its own version.

### The upgrade: version 1 becomes version 2 at the first unlock (leg `vault-upgrade`)

**When.** The first time the master key is in hand, `VaultStore._installMrk` — the one point
every master-key unlock passes (`unlock`, `unlockWithRecovery`, `unlockWithAdmin`,
`recoverMasterPassword`, compromise rotation's final install, adopt) — calls
`_upgradeVaultFiles()`, after the new key cache and **before** the idle timer is armed and
`onUnlock` fires. It is **fully synchronous** (no `await`; source-scan pinned): the master key is
already derived, so no key derivation is needed and nothing can interleave. `setup` writes version
2 directly. Automation's access-key and admin-key paths never install a master key, so
automation-only use never upgrades — and does not need to.

**What.** Every registered vault (the global id, then the jar registry's, in registry spelling)
whose file is exactly `<id>.gfvault` and still version 1: the vault key is unwrapped under the
master key (version-1 AAD), the items decrypted, and both re-sealed under the version-2 AADs for
that slot id. Access envelopes are carried **verbatim and in order** (their AAD is pinned at
version 1, and the app holds no secret to re-wrap them); the informational `kdf` is kept. The
pure builder is `vault-upgrade.js` (`buildUpgrade`, `verifyDocument`; no I/O); the store does
the I/O. A file already version 2 is skipped after parsing only (no decrypt); if nothing needs
converting no transaction is begun and nothing is written. A `.gfvault` file whose name matches
no registered id (a **stray**) is left alone — never bound, never deleted — and logged once.

**One transaction, verified three times, from three sources of the id.** All rebuilt files go
through one journalled transaction (`vault-txn.js`, the one compromise rotation uses).
(a) In memory, before anything is staged: each document is parsed and decrypted back, the items
deep-equal the originals, the access envelopes are byte-identical (id: the builder's own).
(b) On the **staged bytes**, after `beginTransaction` and before `commit`: each staged file is
read back and decrypted with explicit `(2, id)` where the id is taken from the journal member's
**final file name**, not from the builder; a failure rolls the (uncommitted) transaction back.
(c) After the commit, through the real reader (`_readVault`, ids from the registry again): a
failure writes **all** the original version-1 files back in a second journalled transaction
(the originals are held in memory, ciphertext only, until this passes). The point of three
sources is a mistake in *choosing* the id: a check that reused the builder's id would pass and
every vault would be unreadable after a restart.

**It never blocks an unlock and never strands a journal.** The whole thing is inside one `try`;
a failure at any point is logged **once per id per process** (a reason code and the id — never
an item, title, path or key) and the unlock proceeds. After any failure no journal remains
(an uncommitted one is rolled back, a committed one rolled forward) so compromise rotation, which
refuses while any journal exists, still works. **Skipped, and why a skipped file is fine:** a
corrupt file, one that does not unwrap under this master key (or fails to decrypt), a missing
file, a read-only directory, a failed stage write, a journal already present (settled, then
skipped this time), and — silently — the re-key gate being up (compromise rotation's own final
install; every file is already version 2 there). A skipped file stays version 1, stays usable
exactly as today, fails with its own error if it is broken, and is retried at the next unlock.

**The limit, in plain words.** The binding protects files written from this version on. After a
profile's first unlock on this version no version-1 file of another vault is left to move, but:
an **old version-1 copy** of one vault (kept from before the upgrade) can still be placed in
another vault's slot, where — being version 1 — it opens and is upgraded and bound **there**. An
older copy of the *same* vault is not detected (the existing rollback limit). A version-1 file
whose own `vaultId` field disagrees with its slot is upgraded like any other and bound to the
slot it is in (it opens as that slot today, so nothing changes). A marker saying "this profile is
version 2" was considered and rejected: the manager is untouched by the upgrade, and any marker
lives in a file that can be rolled back with the rest.

**No backup is kept, deliberately.** A kept copy of a version-1 file retains the old access
envelopes and the old wrapped key: a revoked access key would still open it, compromise rotation
would not enumerate it, and it is exactly the swap material the binding exists to retire. The
safety nets are the three verifications, the in-memory undo, and an operator's own copy of the
`vaults` directory made **before** the first unlock on this version (the release notes say so).
**An older build cannot open the upgraded files** — the only way back is that copy.

**An older build cannot open a version-2 file** ("unsupported version", nothing lost), nor a
bundle that holds one. This build reads version-1 files and bundles forever.

**Bundle ids.** A document embedded in a bundle is bound (version 2) to the id the bundle states
for it, by the bundle's own shape: a **single-vault bundle** (bundle version 1, `exportVault`)
to its `sourceVaultId`, which must equal the embedded document's `vaultId` field (a mismatch
is a `VaultFormatError` raised before any secret is tried, so an edited id never reads as a
wrong password); a **profile bundle** (bundle version 2, `exportProfile`) to the entry's
handle. `normalizeRestoreBundle` carries that as an explicit `bindId` per entry (a
single-vault bundle's synthetic restore handle is NOT the binding id); restore and preview use
it, and version-1 documents ignore it. **No bundle version changed.**

**The id check is a diagnostic, not a boundary.** `_readVault` compares a file's `vaultId`
field with the slot it was read from. A **version-1** file with another id opens exactly as it
always has and the mismatch is logged once per id (`deps.log`, wired in `main.js`); the field is
unauthenticated, so refusing on it would protect nothing, and an operator-moved file keeps
opening. A document of a later version is bound to its id in its AADs and a mismatch throws
`VaultWrongVaultError` (a `VaultFormatError`, message names no id). Jar ids are reusable, so a
re-created jar finds its old vault file under the same id, unchanged.

**Load-loudly, never quarantine.** A truncated, tampered, or unknown-version `manager.json`
or `.gfvault` throws a typed `VaultFormatError` / `VaultAuthError`. The file is never
renamed, quarantined, or recreated — the operator's ciphertext is treated as sacred. (This
is the deliberate opposite of `app-db.js`, which quarantines a corrupt config row and boots
on defaults.)

**KDF params validated on read (fail-closed).** `manager.json`'s KDF params are checked
against sane bounds on *every* read — not just on import — because `_readManager` calls
`validateImportedKdf(doc.kdf)` on the parsed document. Every unlock / rotate / recover /
export path funnels through `_readManager`, so an out-of-bounds parameter (an
attacker-lowered scrypt `N`, say) makes the manager **refuse to open** (fail-closed) rather
than silently deriving the master key under a weakened work factor. `setup()` is the only
writer of these params and only ever writes in-bounds values, so there is no legitimate
manager to repair — recovery from a tampered `manager.json` is by re-importing from a
trusted bundle. This closes the **silent-KDF-downgrade** vector: an attacker who lowered `N`
on the un-step-up-gated recovery path could previously weaken the master-password derivation
undetected; the read-path check now rejects it before any derive or write.

**Re-wrap never goes below the app's own parameters (Mission 23 Flight 2 DD6).** Where a
fresh master password is in hand — `changeMasterPassword`, `recoverMasterPassword`,
`compromiseRotate` — the new master envelope is wrapped with `chooseRewrapKdf(manager.kdf,
this.scryptParams)`: the stored parameters are kept (same object, never rewritten) only when
they are scrypt, each of N, r and p is at least the store's default, and the stored `maxmem`
covers scrypt's real need (`128 * r * (N + p + 2)`); otherwise the default set is written
whole, in the same manager write as the new envelope. Components are never mixed and no
product comparison is used. The earlier step-ups and rotation's reuse probe still use the
STORED parameters. So tampered parameters (reachable only via a recovery-key unlock) and a
profile adopted from a weaker bundle are raised at the next password change, recovery or
rotation; unlock then takes the normal time for this version. Adopt itself keeps the donor's
parameters (the donor's master envelope is carried verbatim), and there is **no floor on
read**: a manager with weak-but-valid parameters still opens. Stronger-than-default
parameters are preserved. This supersedes in part the Mission 18 Flight 2 "preserve
`manager.kdf`" ruling.

## Key hierarchy — the MRK model

`setup()` mints **one random 256-bit Manager Root Key (MRK)**. The MRK is never stored in
plaintext; it is wrapped two independent ways in `manager.json`, plus a third that exists only
once the operator creates an admin key:

| Slot | Wrapping-key derivation | Grantee |
|---|---|---|
| `master`   | `scrypt(password, salt, params)` — async, stretched (only the master password is low-entropy) | the human's master password |
| `recovery` | `hkdf(recoveryMaterial, salt, info)` — high-entropy | the one-time printed recovery key |
| `adminSecret` (optional) | `hkdf(adminSecret, salt, "gfvault/admin-secret/v1")` — 256 random bits, high-entropy; `keyId` `admin-<16 hex>`, fresh on every mint | the operator-held `GFADMIN-…` admin key (52 base32 characters in groups of 5) |
| `admin` (retired, read-only) | X25519 ECDH → `hkdf(sharedSecret)` — asymmetric seal to the admin public key | an admin private key minted before Mission 25; nothing writes this slot any more |

Every **vault key** (the global vault's and each jar vault's) is in turn wrapped under the
MRK — a single `mrk` envelope on each `.gfvault`. So:

- **master OR recovery OR admin** unwraps the MRK, which unwraps **every** vault key —
  including jar vaults created *after* setup, with no new operator secret at jar creation
  (the "seal to future" property). See `wrapMaster`/`wrapRecovery`/`wrapAdminSecret` in
  `vault-crypto.js` and `_writeVaultForKey` in `vault-store.js`.
- **A per-jar automation access key** wraps the individual vault key **directly** (an
  `access` envelope on that jar's `.gfvault`). It holds no envelope for the MRK, so it opens
  only its own vault — never the global vault or a sibling jar. This is the structural
  compartmentalization the mission demands: it is cryptographic, not a policy check.

**Why the indirection.** Because vault keys are wrapped under the MRK (not under the master
password directly), a rotation rewrites only `manager.json` — the (potentially large) set of
`.gfvault` files is never touched. Changing the master password, rotating the recovery key,
or replacing or removing the admin key each re-wraps (or deletes) a single MRK slot and rewrites `manager.json` alone.

The manager-envelope AAD binds the **manager** document version (`gfmanager`), while the
`mrk` envelope on each `.gfvault` binds the **vault** document version (`gfvault`); the two
version spaces are owned separately so a future bump of one never silently relabels the
other's AAD.

## Unlock lifecycle

- **Keys live in the main process only, as Buffers.** `vault-store` holds `this.mrk` and a
  `this.vaultKeys` Map; the automation path (`vault-context`) holds its own per-session
  `keys` Map. Nothing is written to disk in plaintext and nothing crosses to the renderer.
- **Three unlock paths, one choke point.** `unlock` (master password), `unlockWithRecovery`,
  and `unlockWithAdmin` each unwrap the MRK and funnel through `_installMrk`, which resets
  prior key state and fires the `onUnlock` hook. `this.mrk` is assigned only after a
  successful unwrap, so a failed unlock leaves the manager locked.
- **Idle auto-lock.** Every store operation calls `_touch`, which re-arms an idle timer
  (`getAutoLockMinutes`, default 10 minutes, via the one coercion `autoLockMs()`) whose fire
  calls `lockNow`. The timer is `unref`'d so it never keeps the process alive. `_touch` also
  stamps the wall clock, which `idleMs()` reads (null while locked). **A one-time-code display
  does not hold the vault open**: the vault page's code widget polls `internal-vault-totp-code`
  every 30 s, and that handler reads with `{ touch: false }` (both the item projection and
  `revealItem`), so only real activity re-arms the timer; a locked vault still answers
  `{ locked: true }` and the widget stops and the page re-renders locked. Every other
  `revealItem` caller still touches. The other periodic-looking callers are event-driven:
  `internal-vault-state` runs on page load and on each `vault-lock-state` push, and the chrome
  asks `vault-lock-state-get` once at boot (neither polls).
- **What locks the vault** (all through `lockNow`, the single path the toolbar's lock also
  takes, so sheets close in every window, automation's vault keys are zeroized and the
  indicator updates): idle; **suspend** (`powerMonitor` `suspend`); **resume after a long
  sleep** (on `resume` / `unlock-screen`, if the wall-clock idle time is at least the idle
  interval - a Node timer does not count suspended time, so this is the fallback when
  `suspend` was missed); **screen lock** (`lock-screen`, macOS and Windows) and **user switch**
  (`user-did-resign-active`, macOS); **shutdown** (`shutdown`, Linux and macOS); and **quit**
  (`before-quit` locks before the MCP server stops; `app.exit()`, `process.exit` and signals do
  not deliver `before-quit`, but process exit drops the keys regardless). **On Linux, locking
  the screen does not lock the vault**: no screen-lock event exists there, only suspend. The
  listener (`src/main/vault/power-lock.js`) is registered once after `app.ready`; an
  already-locked vault is a no-op and a throwing lock never escapes it. While the fresh-adopt
  key-surfacing window is open (`setAutoLockSuspended`), a power lock is deferred exactly as the
  idle timer is - locking there would close the one screen that shows the recovery key - and is
  remembered: the store locks the moment the suspension ends (`setAutoLockSuspended(false)`), if
  still unlocked. A deferred resume check is not remembered; the idle timer covers it.
  `GOLDFINCH_IPC_TRACE=1` prints `[vault-power-lock]` registration and lock lines.
- **A lock voids the reveal gate's per-item grants** (`documentMarks.clearGrants()` in the
  store's `onLock`), and a confirmation that was already open when the lock arrived stores no
  grant (a grant epoch is read before the dialog opens): a locked-then-unlocked vault asks
  again, and the confirmation, if then given, reveals nothing (`{ locked: true }`).
- **Lock on quit + zeroization.** `lockNow` `.fill(0)`-zeroizes the MRK and every cached
  vault key, clears the maps, and fires `onLock`; `before-quit` calls it (own `try`, ahead of
  the MCP stop). A re-unlock zeroizes any prior state first (`_resetKeys`).
- **What is NOT re-keyed.** Revoking an access key and changing the master password do not
  re-key the vault (accepted, Mission 23 finding 13): someone holding an OLD copy of the vault
  file together with the revoked key, or the old master password, can still open THAT copy.
  Compromise rotation (see *Rotation & recovery*) is the re-key, and the remedy.
- **Step-up re-auth gate.** Durable-grant operations (mint an access key, and every
  rotation) require a fresh re-unwrap of the current master (or recovery) envelope even while
  already unlocked — the step-up precedes any write, so a wrong secret rewrites nothing. This
  hardens against a hijacked already-unlocked session.

### Clipboard clearing (Mission 23 F2 leg `clipboard-and-file-modes`)

Every secret the app puts on the OS clipboard goes through ONE Electron-free helper
(`src/main/secret-clipboard.js`; a source scan fails on any other `clipboard.writeText` / `write` /
`clear` in `src/main/**`): a vault item's secret Copy (`clipboard:write` with `{ secret: true }`), the
sheet's Copy on a recovery-key, access-key or admin-key display card (`menu-overlay:copy-text`, whose
row is pinned to exactly those three cards, so every sheet copy is a secret write), and the automation
page's show-once key (its Copy goes straight to the bridge with `{ secret: true }`, never through
`navigator.clipboard`). The page-context-menu copies (`chrome-clipboard-write`) are plain writes.

- **When it clears.** 20 seconds after the copy, and at quit (`before-quit` runs the flush FIRST, in its
  own `try`). A later write of any kind replaces the pending clear: a later secret re-arms it, a later
  plain write cancels it (the clipboard no longer holds the secret).
- **Only if the clipboard still holds exactly that text.** The timed clear and the quit flush share one
  routine: read the clipboard, and clear it only if it equals what the app wrote. If the read throws, or
  the clipboard holds anything else, nothing is cleared - wiping an unrelated copy is worse than leaving
  a secret the operator copied on purpose.
- **Measured on this build (Electron 45, WSLg/Wayland)**: `clipboard.readText()` is asynchronous (it
  returns a promise; the routine awaits it) and returned the written text while the window was
  focused, blurred, hidden and inside `before-quit`; the quit flush starts the read in `before-quit` and
  it is best effort: if the read does not complete before the process exits, nothing is cleared (an Electron clipboard promise is not a microtask). On WSLg the Windows side of the clipboard is a
  bridge the app does not control: in the measurements the text stayed on the Windows clipboard after
  the app exited, and a `clipboard.clear()` did not reliably reach it.
- **Limits no code here changes.** A clipboard manager, Windows clipboard history and the cloud clipboard
  may keep a copy. `before-quit` is not delivered on a crash, a kill, `app.exit()`, `process.exit` or a
  signal, so a pending secret is not cleared then (on most Linux hosts clipboard content owned by a dead
  process vanishes anyway; on Windows and through the WSLg bridge it does not).

### Files are owner-only (same leg)

Vault files, `manager.json`, the transaction journal and its staged files (all written through
`writeFileAtomic`, which opens its temp file `0600`), the vaults directory (`0700`), export bundles
(`0600` on creation), `app.db` and `history.db` (pre-created `0600` before SQLite opens them, so the
`-wal` / `-shm` sidecars inherit it) and the crash log (`0600`) are created owner-only. Anything that
already exists - the vaults directory and every file in it, the databases and their sidecars, their
`.corrupt-*` quarantines, the legacy `*.migrated` renames in the profile directory, the crash log - is
tightened ONCE when the store opens, never on a timer, so a profile made by an older build is fixed at
its next launch. A bundle the operator overwrites at a path they chose is `chmod`ed to `0600` after the
write. Every mode call is best-effort: a failure (read-only profile, FAT, a network filesystem, Windows,
which ignores mode bits) is logged once and the app carries on; nothing depends on the resulting mode.
Chromium's own profile files (cookies, cache, crash dumps) are out of scope. A legacy file renamed
`.migrated` during a launch is tightened at the NEXT launch.

## The fill trust boundary (F2 DD5 / F3)

The vault management page (`goldfinch://vault`) is an internal page, but **no
master-equivalent secret ever enters that page's DOM**. Master password entry, recovery-key
and admin-key display, access-key minting, import, and every rotation are hosted on the
chrome-owned **menu-overlay sheet** (`src/renderer/menu-overlay.js` +
`src/shared/vault-*-template.js` — `vault-unlock`, `vault-set`, `vault-recovery`,
`vault-stepup`, `vault-accesskey`, `vault-adminkey`, `vault-import`, `vault-change-master`,
`vault-recover`, plus the `vault-picker` fill sheet; the save/update offer is NOT a sheet — see *The save prompt*). The sheet holds no
business logic and no privileged APIs; it renders a model and runs the APG keyboard contract.

- **Dual-zeroized Buffer channel.** A secret submitted from a sheet is encoded to a
  `Uint8Array` — **never a JS string on the wire** (a string is immutable and un-zeroizable).
  Main receives it, does its crypto, then zeroizes both its own Buffer copy and the
  transferred array (dual-zeroize); the sheet-side copy is `.fill(0)`'d after the round-trip.
  These ride dedicated channels (e.g. `menu-overlay:vault-setup`, `…:vault-change-master`),
  never the generic activation channel.
- **Dismiss-locked one-time displays.** The recovery key and the admin key are shown
  exactly once. Their sheets are registered `dismissible: false`: Escape, backdrop click, and
  window-blur do not close them — only an explicit "acknowledge" does (the value is
  unrecoverable, so an accidental dismiss must not lose it). On close the reference is dropped
  and the DOM text is scrubbed; a model-replace never re-emits a stale key.
- **Credential sheets survive window blur (M18 F3 L1, operator ruling).** Every sheet that
  takes a TYPED secret — `vault-unlock`, `vault-set`, `vault-stepup`, `vault-import` (opened
  as `vault-import-unlock`), `vault-change-master`, `vault-recover`, `vault-compromise`, and
  `vault-compromise-recover` — keeps its half-entered field state through a window
  blur/refocus (app switch), so a value copy-pasted from another secrets manager isn't lost
  mid-paste. **Accepted trade-off: half-typed secret material persists in a blurred window
  until the operator submits, explicitly dismisses (Escape/Cancel/backdrop, where permitted),
  locks the vault, or closes the window** — those four still close every credential sheet
  exactly as before; only the incidental window-blur close is suppressed. Membership is a
  single shared allowlist (`src/shared/vault-blur-survival.js`), applied once at the chrome-side
  open funnel (`src/renderer/chrome/overlay-menus.js`) — never decided per call site. The
  dismiss-locked one-time-key displays above and the no-typed-secret `vault-picker` sheet
  are **not** part of this axis (the show sheets are already blur-immune via
  `dismissible: false`; the metadata-only sheet has nothing to protect). The corner save prompt
  (below) is not a sheet at all: a window blur only PAUSES its timer.
- **Close on vault lock.** Locking the vault (manual, or the idle autolock timer) closes any
  open allowlisted credential sheet — the conservative answer once half-typed secrets can
  outlive an app switch: the operator walked away, so wiping in-progress new-master material
  is safer than leaving it live in a backgrounded window. **`vault-unlock` is exempt** —
  locking is its own precondition, not its invalidation, so a lock broadcast never closes the
  prompt the operator needs in order to unlock. `vault-recover` and `vault-compromise-recover`
  (both reachable from a locked vault) close like every other allowlisted sheet; the flow
  simply reopens from the locked state.
- **Sequential dismiss-locked one-time sheets (M17 F4 L3).** Opening a second sheet
  immediately after a dismiss-locked one-time sheet is NOT safe: `menu-overlay-manager.js`'s
  `openMenu` treats any open-while-open as a model-replace and fires `'superseded'` on the
  still-open sheet (its `if (currentMenu) { … }` branch), clobbering the first secret before
  it is acknowledged — a lockout-class trap for an unrecoverable value. Fresh-profile adopt
  (the first flow to surface two one-time secrets in one operation — a rotated recovery key
  and a rotated admin key) establishes the idiom instead: stash the second secret,
  show only the first sheet, and chain the second on the first's explicit acknowledgment. See
  `src/main/register-overlay-ipc.js`'s `menu-overlay:vault-import` handler (`stashAdoptAdminKey`
  + the `vault-recovery-show` send) and its `menu-overlay:activated` handler (the
  `vault-recovery-show` branch that calls `takeAdoptAdminKey` and sends `vault-adminkey-show`
  only on that ack). Reuse this stash-then-chain shape for the next multi-one-time-sheet flow
  rather than opening both sheets in succession.
- **Human fill dispatch.** For a gesture fill, `vault-human.js` resolves the credential by
  `(vaultId, itemId)` under the MRK **in main** and hands `{ wcId, credential }` to the fill
  effect. The picker model and the activated selection are metadata / an index only — the
  password is read and dispatched solely in main, never in the model, the selection, or a
  return value.
- **Who may raise the picker: main witnesses the click (Mission 23 Flight 1, leg
  `vault-fill-trust`).** Web guests run `contextIsolation:false`, so nothing the page-side
  icon code reads about an event can be believed, and a page that obtains the preload's IPC
  object (a page-patched `Array.prototype.push` receives Electron's emit event, whose
  `.sender` is that object) can send the gesture message itself with no click at all. The
  icon's page-world `isTrusted` check is therefore **gone**; the page-side message is only
  a hint and **main decides**. Each tab web guest (never a popup or an internal tab) has one
  `input-event` listener (`guest-wiring.js`; `before-mouse-event` is preventable and is
  deliberately not used) feeding `src/main/vault/gesture-witness.js`, which keeps per tab
  only the last real left-button press, left-button release and right-button press
  (view-local coordinates, monotonic time). `guest-vault-gesture` and
  `guest-vault-icon-menu` are registered `activeOnly` (a background tab is refused by the IPC
  gate) and are then admitted by the pure `gesture-verifier.js`, checked in this order:
  (1) the tab's **committed origin** is an http(s) tuple origin (`committed-origin.js`: a
  derived read of `webContents.getURL()`, which keeps answering with the previous committed
  URL for the whole of a pending navigation, so there is no new tab-entry field; error pages
  and every other scheme yield nothing); (2) a real left-button **release** was witnessed in
  this tab within **2 s** with its press on record at or before it (**automation input is
  not a witnessed click**: an MCP `click` is injected with `sendInputEvent` and does reach the
  tab's `input-event`, but main counts what automation is injecting into each tab
  (`automation/injected-input.js`) and the witness listener ignores input while that count is
  up, at every tier, plus a 50 ms trailing allowance - so an automation click on the icon ends
  in `[vault-gesture] refused reason=no-real-input` and no sheet; an earlier real click stays on
  record, and a real release that lands during an injection is dropped, which the verifier
  refuses; the accept path is therefore walked by a physical click, `[by-eye]`; a
  script-synthesised click never reaches `input-event`) - for the icon
  menu, a real right-button **press** (press only: the platform decides whether `contextmenu`
  fires on press or release); (3) the message carries a box of four finite numbers no larger
  than **four times** the icon's real 30x16 in either dimension; (4) scaled by the tab's LIVE
  zoom factor (view coordinates are `clientX x zoomFactor`), with **2 view pixels** of
  tolerance, the box contains both the press and the release point; (5) no gesture of that
  kind was accepted for this tab within **1 s**. An accepted gesture **consumes** the
  witnessed click (one real click raises at most one sheet); a refusal consumes nothing, so a
  page cannot burn the operator's real click with a bogus message sent first. With
  `GOLDFINCH_IPC_TRACE=1` each decision writes one line - `[vault-gesture] accepted`,
  `[vault-gesture] refused reason=<origin|no-real-input|bad-box|outside-box|rate>`, and
  `[vault-icon-menu] ...` likewise - never a URL, title, coordinate or item data. Constants:
  `WITNESS_WINDOW_MS` 2000, `RATE_INTERVAL_MS` 1000, `BOX_MAX_FACTOR` 4, `BOX_TOLERANCE_PX` 2.
- **Stated residual - the box is page-supplied.** A page that sends the message itself can
  claim a box around any real click the operator made on that page. It **cannot** raise the
  sheet with no click, from a background tab, or more than once per click. With the
  page-world trust check gone a page can also choose which of **its own** fields is the fill
  target; the credential still reaches only that page. The picker's own controls (below,
  *The picker's controls*) are the defence against a misdirected click. Known and not fixed here: a touch tap produces no mouse press for the witness (so it
  raises nothing), and Ctrl+click as a context-menu trigger arrives as a left press.
- **Stated and accepted - the fill payload passes through the page's world.** Main cannot hand a value to the
  isolated world through Electron's own calls without page code in the path (measured, Mission 23 Flight 1), so a
  page that has patched its own built-ins can see a credential in transit; the guarantee is that the page receives
  only the item the operator chose, after seeing where it was going, and that the value then sits in the page's
  own field either way. Operator ruling 2026-11-13; the dispositions table is in the Mission 23 file, *Dispositions*
  (`missions/23-security-review-remediation/mission.md`, finding 2c).
- **The per-open picker context.** An accepted gesture (or an accepted "Fill login..." from
  the native icon menu) makes main mint a context (`picker-context.js`, held on the
  vault-human object beside its per-tab capture drops): an unguessable id, the tab, the
  committed origin, and whether the tab's security state is "certificate overridden". One
  live context per tab; a new one replaces the old. The `vault-gesture` push to the chrome
  carries the id, the **destination display string** (`vault-destination.js`: the host as
  the URL parser serialises it - punycode for a non-ASCII host - plus a non-default port;
  an `http:` origin keeps its scheme) and the certificate flag, and the chrome keeps all
  three in `pendingVaultFlow` through every hop (the unlocked picker, the locked sheet and the
  picker that follows an unlock, the locked generate / unlock two-row picker, the unlock row,
  and the `locked` re-raise after a pick). `vault-reachable-items`, `vault-fill-human` and
  `vault-fill-generated` each take the id and **refuse without a live context for that tab and
  id**; at fill, for **every** item type and for a generated password, the tab's committed
  origin must equal the context's (a card or identity is not origin-MATCHED to the site, but
  it still goes only to the page the operator was looking at when the picker rose). "Fill
  login..." mints only if, when the native menu item is clicked, the tab is still alive, still
  its window's active tab and still at the origin captured at the right-press. Every refused
  context writes `[vault-gesture] context-refused reason=<missing|stale|origin|certificate>` under the
  trace.
- **Context lifetime.** The context is dropped by: a fill that used it; `did-navigate` on that
  tab (a cross-document main-frame commit, including a reload; deliberately **not**
  `did-navigate-in-page`, which stays on the same origin and is covered by the fill-time
  check); the sites that already close the save prompt and drop captures
  (`onTabLeftFront`: tab switch, hide, close, move, and fullscreen entry); window
  close; the sheet's `onClosed` reporting a dismissal of `vault-picker` or `vault-unlock`
  (explicit allowlists in `picker-dismissal.js`: escape, outside click, blur, teardown and the
  tab reasons - never `activated`, `superseded` or `vault-lock`; every context of that
  window's tabs, since `onClosed` names no tab); and a time limit. **A vault lock keeps it**
  (a fill against a locked vault answers `locked` and the chrome re-raises the unlock sheet,
  continuing the same open). The time limit and the guest's fill-target lifetime are one shared
  constant, **120 s** (`src/shared/vault-picker-limits.js`; the guest's was 60 s), so an unlock
  that takes a minute does not end in a silent no-fill. Chrome recovery leaves no usable
  context: the reloaded chrome has lost the id and the context ages out.
- **The picker's controls (Mission 23 Flight 1, leg `vault-picker-controls`).** Everything
  here is inside the menu-overlay sheet, which automation cannot read or script under the
  `vault-*` menu types, so it is covered by unit tests and a by-eye pass, never a live run.
  - **Destination.** The picker card has a line of its own, "Fill on `<destination>`", between
    the header and the list (`vault-picker-destination`; `textContent`, capped at 80
    characters - an over-long destination keeps a short head, an ellipsis and its END, so the
    registrable domain (the right end of a host) is always visible; the tail is never dropped -
    and the list's `aria-describedby`, so a screen reader announces it when focus
    lands on the list). The string rides as one extra top-level field of the open payload
    (`destination`); it appears in every picker view (the unlocked picker, the locked
    generate / unlock two-row picker, the picker after an unlock, the certificate warning and
    the confirmation). The chrome opens every picker through one function and **does not open
    one without a destination**.
  - **Nothing selected.** The picker's own open handler ignores the start index and focuses the
    list container, in every view (no sentinel index: a negative one wraps in `focusItem`).
    From there ArrowDown goes to the first row and ArrowUp to the **last** (`menu-controller.js`
    treats "nothing focused" as its own case; every other menu always has an item focused, so it
    is unchanged); Enter and Space on the container do nothing.
  - **Arming (the sheet's DD7 axis).** `src/shared/sheet-arming.js` maps an opted-in menu type
    to a delay (this leg: `vault-picker` at **500 ms**, nothing else). The sheet derives the delay
    from its own menu type - no chrome flag, no main re-derivation - and passes it to
    `createSheetReport.begin(token, delayMs)` on **every** init, so a model replace re-arms. It
    is a **timestamp gate, not a timer**: an activation before "armed until" (an injected clock)
    returns false without setting the one-shot latch, so nothing closes and a later activation
    still works. Pointer, Enter and Space all reach the row's `click` listener, which calls that
    gated sender and nothing else. Dismissals (Escape, the header close, the backdrop, the
    confirmation view's Cancel) do not pass through the sender and are never delayed. A cosmetic
    class (`vault-picker-arming`, dimmed rows) is cleared by a timer; nothing depends on it.
    Other consumers (cert picker, cert override, auth card) opt in during a later leg of the
    flight by adding a row to the table.
  - **Certificate warning.** When the gesture's certificate flag is set, the chrome opens a
    **warning view first on every branch** (unlocked, locked, locked with Generate): a notice
    naming the condition and one action, Continue - no items, no Generate row, no footer.
    Continue calls `vault-certificate-acknowledge` (owning chrome, `{ wcId, contextId }`), which
    sets an acknowledged bit on the main-held context; only then does the chrome run the branch
    the gesture would have run. **Main enforces it in `requireContext`**, the one place the
    three operations share: a context with the flag set and not acknowledged is refused with
    trace reason `certificate` (and `{ filled: false, reason: 'certificate' }`), so a page
    that skips the warning gains nothing. The acknowledge handler is the one caller that looks
    the context up without that clause. A new gesture mints a new, unacknowledged context.
  - **Card / identity on a new site.** A login is untouched. For a card or an identity whose
    `confirmedOrigins` (below) does not list the context's origin, `vault-fill-human` fills
    nothing, records `{ vaultId, itemId }` as **pending** on the context and answers
    `confirm-needed` (the context is not consumed). The chrome restores its flow in a
    `confirming` phase holding the picked row (the way it does for `locked`) and reopens the
    picker as the **confirmation view**: what is about to be filled (title and the row's
    non-secret secondary line), the destination, and two actions - Fill and Cancel - neither
    focused, no footer. **The confirm is an explicit, distinct call**: `vault-fill-human` takes
    `confirm: true`, sent only by that view's Fill; main fills on an unconfirmed origin only when
    `confirm` is `true` **and** the pending record matches the item - any other call on an
    unconfirmed origin overwrites pending and answers `confirm-needed` again. So confirmation
    view up -> vault locks -> unlock -> the plain picker reopens -> the same card picked asks
    again, never fills (a plain pick sends no `confirm`). **Cancel is a dismissal**: it closes
    the sheet the way the header close control does, so the existing dismissal consumer drops
    the context; there is no cancel channel. After a confirmed fill main records the origin.
    A confirm for a different item, a missing context or a changed origin fills nothing and
    records nothing; an item deleted between pick and confirm fills nothing.
  - **Template choke points.** The picker template routes any unknown action id to "Manage
    passwords" (a navigation), so the new views depend on four places: `activationIdFor` reports
    each new action under its own id; the action-entry predicate recognises the new entries; the
    "nothing to fill here" note is not rendered in the warning or confirmation view; the
    "Manage passwords" footer is omitted from both. Each is pinned in
    `vault-picker-controls-template.test.js`.
- **`confirmedOrigins`.** A top-level array of origin strings on **card and identity** items,
  the sites where the operator has confirmed a fill. It is outside the schema's field lists (so
  `metadataOf` and the vault page's list payload never carry it, and the four-source drift
  guards are untouched), is never rewritten on load, and needs no vault format change. An
  older item simply has none. `confirmed-origins.js` holds the tolerant reader (not an array ->
  empty; non-strings filtered), the cap (**50**, oldest dropped, so that site asks again) and
  the pure append (an origin already listed is a no-op: no duplicate, no reordering, no write).
  - **Recording** is `recordConfirmedOrigin` on the store: decrypt, change the one item in place,
    encrypt, write - **not** through the normaliser, so `updatedAt` is untouched; it is a
    gated operation (the re-key gate's count is now **14**). The store has no change broadcast,
    so an open vault page is not re-rendered. If it throws (busy during a rotation, a disk
    error) the failure is traced without item data and the fill, already sent, is not failed.
  - **Write paths.** The editor save carries the stored value over **regardless of what the page
    sent** (a reveal returns the stored item, so the page can see the field, but it can never
    set it) and deletes a page-supplied value on a new item. **Cross-vault copy strips it** on
    every branch (new, replace, keep-both): a copied card asks again. **Bundle merge ignores it
    in its equality** (both branches), so import-merge and restore-merge do not duplicate an
    item that differs only there; the destination keeps its own list. **Capture update carries
    it, except that a card update that changes the card number clears it** (a different card
    asks again). Rotation, re-key, export and restore move whole items and carry it; a restored
    bundle from elsewhere can therefore carry confirmed sites - the trust is the same as for the
    items themselves. Global-vault items used from several jars keep one list on the item.
    There is no "forget confirmed sites" control on the vault page yet (a possible follow-up).
- **Human fills have no first-form fallback.** Main marks every HUMAN fill message
  (`vault-fill`, `vault-fill-card`, `vault-fill-identity`) `{ human: true }` (main to guest,
  so a page cannot forge it). The guest then consumes its pending fill target and passes
  `strict` to the isolated-world fill, so a human fill with no live, in-range target fills
  **nothing** instead of the page's first detected form (`requireOrdinal` on the three field
  modules, off by default). That also covers the one remaining gap: a fill that passes the
  origin check while a cross-document navigation is pending reaches the new document, whose
  preload holds no target, so nothing is filled. An automation fill is unmarked: its
  first-detected-entry behaviour is byte-identical and it never consumes a human's target. The
  icon's right-click binds the target exactly as its click does, so "Fill login..." still fills.
  What a page can do with the preload's IPC object (measured reachable on Electron 44.10.0; the known probe does not reach it on 45.3.2, not proven closed, so the main-side caller class stays the boundary): register its own `vault-fill*` listener on
  its own tab (it sees the credential main just sent to that tab, the page the operator chose to
  fill) and send any guest-class message; nothing relies on "a page cannot listen".

**Accepted limitation — internal-page a11y gap.** The a11y audit drives the app over the MCP
surface, and the eval/observe tools exclude the internal session even for admin. So the
menu-overlay sheet states (including the vault sheets) *are* axe-audited, but the
`goldfinch://vault` page itself cannot be audited via `--target` — the settings-class a11y
gap the mission explicitly accepted. The page's item filter (Mission 22, Flight 1 — a
non-secret display-only narrowing field in the "Vaults" section, matching only the
non-secret metadata fields listed in `vault-item-schema.js`'s `SCHEMA[type].nonSecret`) is
page-side chrome, not a sheet, so it inherits this same gap; its accessible-name/role/status
contract and hidden-row-absent-from-AX-tree behavior are covered instead by the
`vault-filter` behavior test and an operator screen-reader spot-check.

## The MCP automation surface

Five tools expose the vault over MCP as a deliberately **fill-only** surface —
`vaultUnlock` / `vaultList` / `vaultTotp` / `vaultFill` / `vaultAnswerAuth`
(`src/main/automation/mcp-tools.js`).
They are **non-engine-op**: they dispatch to a per-session vault context
(`vault-context.js`), never the automation engine, and hold no cross-session state. Full
consumer reference: `docs/mcp-automation.md` (*Vault tools*).

- **Two access-key tiers, cryptographically scoped by session identity** (not a tool
  argument):
  - A **jar key** session interprets `vaultUnlock`'s `accessKey` as that jar's per-jar vault
    access secret and unlocks only that jar's vault (`unlockVaultWithAccessKey`) — it
    structurally cannot reach the global vault or a sibling.
  - An **admin key** session interprets `accessKey` as the admin key, opens the MRK, and
    unlocks every vault (`openAllWithAdminKeyGrant`), including jar vaults created after the
    key was minted. A key starting `GFADMIN-` (any case; spaces and hyphens ignored) is the
    symmetric admin secret and needs `mrk.adminSecret`; anything else is treated as an older
    X25519 private key (base64) and needs the retired pair. The grant records the identity of
    the lock that opened it (`sym:<keyId>` or `x25519:<public key>`), read in the same manager
    read as the keys, and every vault operation revalidates it against
    `adminLockIdentities()`: Replace, Remove and a compromise rotation drop the session's keys
    on its next operation, and a store that cannot answer drops them too (fail closed).
- **`vaultFill` gates twice** before handing `{ wcId, credential }` to the internal fill
  effect: jar membership (a jar session naming a foreign tab → `automation: out-of-jar`, the
  same session-object-identity check the drive/observe tools use; admin may target any tab),
  then a top-frame origin match against the item. The credential is never returned —
  `{ filled, id, origin }` on success, or a normal `{ filled: false, reason }` otherwise.
- **`vaultAnswerAuth` mirrors `vaultFill`'s gates** (M14 F1) against the browser-owned HTTP
  basic-auth prompt: the same jar-membership check, then an origin match against the pending
  **challenge URL's** origin. On success the challenge's native callback resolves inside
  Goldfinch and a visible credential sheet closes; the credential is never returned —
  `{ answered, id, origin }` or a normal `{ answered: false, reason }` (`locked` /
  `no-challenge` / `no-match` / `origin-mismatch` / `ambiguous`). Client-certificate
  choosers are human-only — never visible to or answerable by this tool.
- **Metadata only.** `vaultList` returns `{ vaultId, id, title, origin, username, hasTotp }`;
  `vaultTotp` returns the current code only. No password, TOTP secret, or card data crosses
  the wire.
- **Session-scoped teardown.** A session's vault keys are Buffers, `.fill(0)`-zeroized on
  transport teardown (a graceful `DELETE` or a dropped SSE stream), with a per-session idle
  timer as a belt-and-suspenders backstop. The coupling with the human lock is one-way:
  automation never changes the human lock state, but the operator's lock (manual, idle,
  quit) zeroizes every session's keys via the store's `onLock` teardown
  (`zeroizeAllVaultSessions`); the sessions stay open and may `vaultUnlock` again.
- **Audit surface = origin + unlock count, never a secret.** `deriveAuditDetail`
  (`mcp-server.js`) records the resolved fill **origin** for `vaultFill`, the item id +
  resolved **origin** for `vaultAnswerAuth`, the **count** of
  vaults opened for `vaultUnlock` (never the ids-as-secrets), and the item id for
  `vaultTotp` — and reads the `accessKey` / password / TOTP secret / vault key from neither
  the args nor the result.

### Reading a secret from the vault page while automation is active (the reveal gate)

The vault page's bridge returns secrets to the page: `vaultReveal` returns the **whole item**
(every secret field at once; the page calls it per field — each eye button and each Copy) and
`vaultTotpCode` returns the current one-time code (the editor's code widget calls it as soon as an
item's editor opens). The internal-origin check keeps web pages out of those channels, but it does
nothing about script an **admin automation key** evaluated inside the vault page. Since Mission 23
Flight 2 (leg `admin-reach`) these channels — and vault export (`internal-vault-export`,
`-export-profile`: the caller picks where an encrypted bundle is written) — take a **native
confirmation** whenever (a) an admin automation session made a request in the last ten minutes or (b) automation has evaluated
script in that document since it loaded (a script can outlive its session). The dialog is parented
on the vault page's window, Cancel is the first and default button, it names the action and the item
(the title from the non-secret metadata projection, cleaned and capped — never a secret), and it
says an automation connection has been active recently and will be able to read what is shown. When neither
condition holds there is no dialog and nothing changes.

- **Per item, per document.** One confirmation covers that item's later reveals and code reads from
  the same document (the page asks per field; the code widget polls) and nothing else; it ends at
  the document's next main-frame navigation or when its contents is destroyed. With an admin
  attached, opening the editor of an item that has a one-time code raises the dialog.
- **A confirmation is cancelled, not left up, when the operator moves on** (leg `hat-and-alignment` fix 1): only
  the window's active tab is ever asked; switching away from, hiding, closing or moving the tab cancels its
  pending dialog; and a real click or key press in the window cancels it after 400 ms (injected automation input
  does not). The read then answers `{ refused: 'not-confirmed', busy: true }` and the editor's code widget
  retries instead of latching "not shown" (the line reads "Not confirmed - try again.").
- **A confirmed value is readable by the attached automation** — the dialog says so; it is the
  operator's informed choice. The vault's own lock still wins: a confirmation given after the vault
  locked reveals nothing (`{ locked: true }`), and a locked vault answers before any dialog. A
  vault that was locked **and unlocked again** while the dialog was up also reveals nothing
  (`refused: 'not-confirmed'`): the operator confirmed for a session that no longer exists (the
  grant epoch read before the dialog is compared after it; same for export). A metadata lookup
  that cannot be completed is a refusal whenever the gate applies, never an ungated read.
- **Refusals are normal answers**: `{ refused: 'not-confirmed' }` (reveal), `{ code: null, refused:
  'not-confirmed' }` (code), `{ ok: false, canceled: true, refused: 'not-confirmed' }` (export).
  The page stays hidden, writes nothing to the clipboard (never an empty string) and stops asking
  (`vault-secret-reads-controller.js`). One exception on the two per-item reads (reveal, code):
  when the refusal is only because **another dialog was open** (`busy`), main adds `busy: true`
  beside the usual `refused: 'not-confirmed'`; the page shows "try again" and does NOT latch
  (the code widget re-asks after 5 s or on the next focus). Mint, export and cookie-value
  refusals are unchanged (no `busy` flag).
- **Item writes drop grants and note the title** (Mission 24 Flight 2). Save, copy and delete are not
  confirmed, but after each succeeds `registerVaultIpc` tells the gate (`itemWritten`, `itemCopied`,
  `itemDeleted`), and a profile restore drops every grant (`dropAllGrants`). Each write drops the item's
  grants in EVERY document, then updates a per-item note `{ title }` (the title that belongs to the item's
  current secrets; process lifetime, survives lock):

  | Write | Gate applies? | Note afterwards |
  | --- | --- | --- |
  | Save of an existing item that kept at least one secret field | yes | the existing note, else the title before this save |
  | Save that kept no secret, or created an item | yes | `{ title: null }` (live title shown, "created or replaced" line) |
  | Copy that writes an item (replace / copy / keep-both) | yes | the source's note if any, else the destination's live title after the copy |
  | Copy that writes an item | no | the source's note if any, else unchanged |
  | Save | no | unchanged |
  | Delete | either | removed |

  A later reveal or code dialog names the note's title and adds "This item was changed while automation
  was active; ..." (string note) or "This item was created or replaced while automation was active."
  (`null` note). Residuals: an operator write never clears a note, so the warning persists for the
  process; the notes map is unbounded (each entry is tiny and a script can only grow it by writing items);
  a reloaded vault page still shows the note; an operator's own copy (gate not applying) over an item
  that already carries a note leaves that note, so a later dialog may name the destination's earlier
  title for the copied secrets (a mislabel no script can cause); a profile restore drops every grant but
  keeps notes, so a restored item may keep a stale note (not reachable by script: native picker and
  chrome-owned secret entry). Writers not routed through these channels (browser CSV
  import, capture saves, jar delete) are accepted: not script-reachable, or they only strand grants for
  deleted ids.
- **Not gated**: the vault list, item save and copy (they drop grants and note the title, above), the access-key list (none returns a secret),
  and the fill channels (refused by the picker context). A key holder that fills a login form can
  still read that page's own password field back (`readDom` / `evaluate` on the page it filled) —
  fill is the feature (finding 17c). `internal-settings-get` still returns the automation key
  hashes to internal pages.

Full tier reference: `docs/mcp-automation.md` *What each tier can reach in an internal page*; the
trace flag and live-run recipe: `docs/dev-testing.md` *`GOLDFINCH_REVEAL_GATE_TRACE`*.

## Origin matching

Fill matching is **exact-origin by default**. A per-item opt-in
(`matchMode: 'registrable-domain'`) widens a match to the registrable domain (eTLD+1) behind
a **fail-closed** matcher (`src/shared/origin-match.js`):

- Widening requires the same scheme *and* a non-null, equal registrable domain on both hosts,
  computed by a **vendored Public Suffix List** resolver (`src/main/psl.js`, parsing
  `public_suffix_list.dat`). Any uncertainty — a non-opt-in item, an unparseable/opaque
  origin, a scheme mismatch, or a PSL miss on *either* host — degrades to the exact
  byte-for-byte compare.
- The PSL resolver **deviates from the standard algorithm to fail closed**: where the
  reference applies an implicit `*` default for an unknown TLD, this returns `null`, so an
  unlisted suffix can never widen a fill. It honors both the ICANN and PRIVATE sections, so
  distinct multi-tenant tenants (`*.github.io`, `s3.amazonaws.com`, …) resolve to distinct
  registrable domains and never share a credential. IP literals resolve to `null`.
- **Staleness is *mostly* — but not purely — fail-closed** (corrected, PR#112 finding 10). A
  not-yet-listed suffix resolves to `null` → exact fill (safe). But a **new private
  (multi-tenant) suffix introduced beneath an already-known TLD**, while the vendored `.dat`
  predates it, over-collapses two tenants (`alice.newplatform.example`,
  `bob.newplatform.example`) to the same registrable domain and **widens a credential across
  them** — an *open* failure a stale list can cause. This is bounded by an **expiry gate**:
  once the snapshot (its `// VERSION:` header date) is older than `PSL_MAX_AGE_MS` (365 days),
  `registrableDomainSafe` returns `null` unconditionally, disabling *all* registrable-domain
  widening (every fill degrades to exact origin) until the `.dat` is refreshed. Keep the list
  current; staleness within the window is a small bounded residual, staleness beyond it is
  fail-closed by force. The custom PSL is still used because a curated tracker-classification
  suffix subset would over-collapse *unlisted* suffixes far more readily and leak across siblings.
- **Only the picker and fill paths widen** (`widen: true`); **credential capture stays
  exact** — a subdomain submit must never disposition as an update to an eTLD+1 item.

### Payment cards are NOT origin-matched (issue #152)

Everything above governs **logins**. A `card` item is deliberately **not gated on origin at
all** — neither exactly nor by registrable domain — and `reachableCardItems(jarId)` takes no
origin argument.

The reasoning is that the two families have different owners. A login belongs to the site that
issued it, so an origin match is the natural authorization and a mismatch is genuinely
suspicious. A payment card belongs to the **operator** and is legitimately presented at any
merchant; gating it on a stored origin would make a card unfillable at every shop the operator
has not already recorded — that is, all of them. This matches how dedicated password managers
treat cards, and it is the behavior the feature is for.

What still authorizes a card fill is every *other* gate the login path relies on, unchanged:

| Gate | Applies to cards? |
|---|---|
| Vault UNLOCKED | yes |
| Tab resolves a **persistent jar** (never a burner) | yes |
| Scope is the tab's own jar vault + the global vault | yes |
| **Top-frame only** (`webContents.send` + the guest-side `window.top` guard) | yes |
| Explicit per-fill operator selection in the chrome-owned picker | yes |
| Stored-origin match | **no — by design** |

Two structural properties keep this from widening anything else:

- **The branch is chosen by the STORED ITEM's own `type`**, inside `fillHuman`, after the item
  has been resolved from the vault under the MRK. Nothing the guest, the page, or the chrome
  sends selects it, so a hostile page cannot steer a login request onto the un-origin-gated
  path.
- **Cards ride their own main→preload channel** (`vault-fill-card`, distinct from `vault-fill`)
  because they land on different DOM anchors, and the guest-side gesture binding is
  **kind-tagged** — a login fill can never consume a card binding, or vice versa.

**Card capture** (a submitted payment form) adds one gate with no login equivalent: the
submitted number must be **plausibly a card** — 12–19 digits passing Luhn
(`src/main/vault/card-identity.js`). A password field is self-identifying and a password has no
checkable structure, but a card field is detected heuristically, so this is what stops a
false-positive detection from writing an arbitrary submitted form value into the vault as a
"card". Capture **identity is the full PAN** (digits-compared), never the last four — two cards
can share a last4, and dispositioning on it would silently overwrite a different card.

The card's PAN, CVV and expiry are **secret** per `vault-item-schema.js` and never leave main:
the picker row, the capture offer and the sheet carry only `title` / `cardholder` / `brand` /
`last4`. The **MCP automation surface stays login-only** — `vaultList` and `vaultFill` still
refuse non-login items, and the documented "never card data" guarantee in
`docs/mcp-automation.md` is unchanged by this work.

### Identity items (Mission 21, Flights 2-3)

A fourth item type, `identity` — one name/email/phone/address profile, at most one per vault.
**Flight 2 shipped the detector and the item type; Flight 3 wired fill, capture, and the
capture offer (then a sheet; since Sortie 06 the corner save prompt) into the live page** — `classifyCapture`/`identityProfileOf` (below) are called
live from `disposeIdentityCapture` (`src/main/vault/vault-human.js`). The Flight 2/3 split
mirrors Flight 1's own lesson: a single leg that tried to design detection, fill, capture *and*
the sheets at once would have repeated a mistake that cost Flight 1 six review rounds. Flight
3's own fill/capture mechanics (the two-icon placement, `isClaimedByCard`, the value-layer
admission gate, the `identitySecrets` buffer, the multi-hold presentation queue shared with
login/card) are documented in CLAUDE.md's Password vault pattern rather than duplicated here.

**Schema** (`src/shared/vault-item-schema.js`'s `SCHEMA.identity`) is conservative: only `title`
and `fullName` are non-secret (metadata a picker row can show without unmasking); everything
else — `firstName` / `lastName` / `email` / `phone` / `street` / `street2` / `city` / `region` /
`country` / `postalCode` — is secret, same as a login's password. Field names are the detector's
own role names verbatim (below), with no translation layer, so the schema and the detector cannot
drift on naming.

**Admissibility has neither of the other two families' anchors.** Login has a structural one
(`input[type=password]`); card has a narrow, well-known vocabulary plus a plausibility gate
(Luhn). Identity has neither — "name", "email", "phone", "address" are among the most common
words on the web — so admissibility is the entire security story
(`src/preload/vault-identity-fields.js`):

- **A SCOPE ANCHOR gates the form; token rules then gate the field.** A scope (a `<form>`, or the
  whole document for a form-less field) is an identity context only if it contains BOTH (1) an
  admissible **postal** role — `street`, `street2`, `postalCode`, or a PREFIX-qualified `city` /
  `region` / `country` (prefixes: `billing`, `shipping`, `delivery`, `mailing`, `contact`, `home`,
  `work` — one list, reused for `street`'s compound alternatives too, which settles
  `billingAddress`) — AND (2) a **non-postal** role: `fullName`, `firstName`, `lastName`, `email`,
  or `phone`. Absent either, the scope contributes NOTHING — not even fields that would otherwise
  resolve a role. Both conditions exist for a reason found only at design review, not at first
  draft: a postal anchor alone is not a person (a shipping-cost estimator — `zip` + `country`, no
  name — would otherwise qualify as an identity form), and a non-postal role alone over-admits a
  bare `email` field, which is one of the most overloaded widgets on the web (newsletter signup,
  contact form, password reset, "email a friend" — none of them identity contexts).
- **`address` is NEVER admissible bare** — neither at the anchor nor as a field, always prefixed
  or compound (`address1`, `addr1`, `streetAddress`, `address-line1`, `billingAddress`, …). A bare
  `{address}` alternative would create a reachable TIE: `emailAddress` tokenizes to
  `["email","address"]`, which would match `email`'s `{email}` and a bare street `{address}` at
  EQUAL length, decided by whichever the code happens to check first — exactly the ambiguity the
  next point exists to remove. (Found in two passes: round 1 of design review made bare
  `address` non-anchor-eligible, which stops it from anchoring a scope on its own; round 2 found
  that protects only the ANCHOR phase and leaves the identical tie reachable at FIELD-role
  resolution once some other field has already anchored the scope — closed by dropping bare
  `address` from the vocabulary entirely, not just from anchor-eligibility.)
- **Matching is ALTERNATIVES, not a flat token set.** A role is a list of alternatives, each an
  all-tokens-required set; matching is conjunctive WITHIN an alternative, disjunctive ACROSS
  alternatives (and across roles), and the alternative matching the MOST tokens wins
  (`fallbackResolution`). A flat token set cannot reach the motivating page's own street field —
  `billingAddress1` tokenizes to `["billing","address1"]`, which contains no bare `"address"`
  token at all — and cannot tell `firstName`/`lastName`/`fullName` apart, since `billingFirstName`
  and `billingLastName` both carry a `"name"` token; only alternative length (`{first,name}` at 2
  tokens beating `{name}` at 1) disambiguates them.
- **The vocabulary is written TWICE, in two structurally different tables — this is a trap, not
  an oversight, and a future edit must not "consolidate" them.** Autocomplete VALUES are resolved
  by `resolveAutocompleteToken`, which splits only on whitespace — a hyphen survives, so
  `AUTOCOMPLETE_ROLES` is written as literal (possibly hyphenated) WHATWG token strings like
  `'postal-code'`. Name/id FALLBACK haystacks go through `normalizeFieldHaystack`, which turns
  BOTH `-` and `_` into spaces before matching — so `ROLE_ALTERNATIVES` must be written as
  already-split, hyphen-free token arrays (`['postal', 'code']`). A literal `"postal-code"`
  pasted into `ROLE_ALTERNATIVES` would be a DEAD ENTRY that can never fire, silently — the
  fallback token set never contains a hyphenated string. The shared tokenizing primitives
  themselves (`normalizeFieldHaystack`, `resolveAutocompleteToken`, `fieldHaystack` — the
  name/id/placeholder/aria-label haystack builder) live in the family-agnostic
  `src/preload/field-tokenizer.js`, extracted from and now also consumed by
  `vault-card-fields.js`, so card and identity read the identical four attributes and cannot
  silently drift on which ones feed detection.
- **Login wins a contested field.** `resolveLoginEntry` (`vault-fill-fields.js`, untouched by this
  work) picks the login username as the LAST text/email/tel input preceding a password field, by
  DOCUMENT POSITION ONLY — it never reads name, id or autocomplete. So any identity-admissible
  field sitting before a password is claimed by login regardless of spelling; the contest is
  structural, not a naming coincidence. `isClaimedByLogin` (built on the already-exported
  `findAllLoginFields`) filters every login-claimed field out of identity's candidate list BEFORE
  role resolution — including as the scope's own anchor candidate, so a scope whose ONLY
  street-shaped field sits immediately before a password loses its anchor entirely, not just that
  field's role.
- **Named accepted false positive.** A form carrying a third party's address plus the reporter's
  own name and email clears every gate above. The detector's founding principle — nothing is
  inferred from shape, position or value — structurally forbids the one signal (label proximity)
  that could tell whose address it is, so this shape is irreducible to a vocabulary-only detector.
  Accepted rather than pretended away; the backstop is the conflict rule below, which guarantees a
  differing captured value never silently overwrites a stored one.

**One profile per vault, enforced at every write path, not only the interactive one.**
`_saveItem` refuses outright (no write at all) when saving an `identity` item that has a
different id from an already-stored profile — a straightforward caller error there, since a human
editor can ask "which one did you mean." The two BULK write paths cannot ask that, so they use a
weaker, non-interactive rule instead: `mergeVaultItems` KEEPS the destination's existing profile
and reports the incoming one as skipped (never as a conflict copy, which is exactly how every
OTHER item type diverges — landing a second identity item as a copy would recreate the very
one-profile invariant this rule exists to protect), and `capSingleIdentity` caps a bundle's own
item array to at most one identity item before it is ever compared to a destination (used at
`_importVault`'s writes and at `restoreProfile`'s COMMIT and PREVIEW). All three read the same
canonical accessor, `identityProfileOf(items)` (`src/main/vault/identity-profile.js`) — never
`items.find(it => it.type === 'identity')`, which would silently pick whichever item sorts first
and hide a duplicate instead of surfacing one via the accessor's `extra` return.

The cross-vault **copy** op is a fourth reader of the same accessor: an identity copy matches the
destination's first profile and offers only Replace (see *Copying an item to another vault*).

**Bundle import is now tolerant of unknown item types, and REPORTS them.** A new sibling to the
existing (unchanged, still strict) `validateImportedItems`, `partitionImportedItems` drops any
item whose `type` isn't recognized and records its type name in a deduplicated `skippedTypes`
list instead of throwing — at all three call sites that decrypt and validate a bundle's items:
`_importVault`, `restoreProfile`'s COMMIT (which additionally now catches per-entry, so one
malformed or unrecognized entry no longer aborts an entire multi-vault restore including vaults
that already landed), and `restoreProfile`'s PREVIEW (so the Secret step's `itemCount` never
silently under-counts before any destination is even chosen — filtering silently at preview would
itself be the swallow this rule forbids). **This deliberately softens Mission 18's "load loudly"
stance, but ONLY for these three bundle-import call sites** — `validateImportedItems` itself is
unchanged, and the `.gfvault` PARSE path (which never called it in the first place) keeps loading
loudly on any malformed vault. A merge collision on an identity profile (previous bullet) folds
into this SAME `skippedTypes` array rather than a second reporting mechanism.

**`classifyCapture(stored, captured)`** (`src/main/vault/identity-profile.js`, pure; its live
caller is `disposeIdentityCapture`, Mission 21 Flight 3 Leg 4) is the conflict rule made real and
unit-tested rather than left as a paper decision: `{ kind: 'match' | 'gap-fill' | 'conflict', gapFilled: [{field, to}],
conflicting: [{field, from, to}] }`. Only fields PRESENT in the capture are judged. Equality is
BYTE-EXACT — no trimming, no case-folding, no normalisation — so `"555-1234"` vs `"5551234"` IS a
conflict; softening that would be a judgement call this module has no business making silently.
`kind` is `'conflict'` if any field conflicts (an operator-facing "here's what would change, never
overwritten silently" prompt), else `'gap-fill'` if at least one gap was filled (an offer to
merge), else `'match'` (no offer). **Named residual, stated rather than hidden**: on a FRESH
profile every captured field is a gap, so the rule's own motivating scenario — a gift-shipping
checkout carrying a stranger's name and address — classifies as an ordinary gap-fill merge if it
happens to be the very first identity capture the vault ever sees. Still an offer, never a silent
write, so the rule's hard invariant holds; it just doesn't catch its own headline case in that one
situation.

**Four type sources must be edited in parallel to add (or change) an item type — not one
cascading into the other, and the fourth is easy to miss.** `vault-item-schema.js`'s `SCHEMA`;
`vault-store.js`'s own independent `ITEM_TYPES` `Set` literal, checked at three separate call
sites; `vault-editor-model.js`'s `EDITOR_LAYOUT` / `EDITOR_TYPES`, pinned to the schema by an
`assert.deepEqual` drift-guard test that goes red the moment a type is added to the schema until
the editor layout gains a UI label for every one of its fields; and `vault.js`'s
`ITEM_SUBSECTIONS`, a separately hardcoded list that renders only the types it names. That fourth
one is the trap: `partitionItemsByType` learning a new type buckets an item of that type
correctly — but if `ITEM_SUBSECTIONS` doesn't also name it, the bucket is simply never rendered,
and the item is not `unknown` either, so it also misses `renderUnknownItems`'s "nothing
unbucketable is silently lost" guarantee. It would ship as a correctly-stored, invisible item.
This was found at design review, not by any test.

**The MCP automation surface stays login-only for identity too, structurally, with no code
change required.** `vault-context.js` filters every vault-tool resolution (`listItems`, the
`vaultFill`/`vaultTotp` item lookup) to `item.type === 'login'` — the same mechanism that already
excludes `card` items. `vaultList` and `vaultFill` therefore never see or expose an identity
profile.

### The save moment: broadened capture, value-bound provenance, and the null-username collapse

Mission 21, Flight 1 replaced the original single-`submit`-listener capture trigger
(`webview-preload.js`) with a broader one: a trusted `click` on any button-like element (no
`type` requirement — the motivating shape is a plain `<button>` OUTSIDE every `<form>`, wired to
a JS click handler and posting via fetch/XHR), or a trusted `Enter` keystroke while focus is in a
field. Broadening the trigger past a structurally-unambiguous `submit` event meant the *value*
axis needed its own defense, since a page can dispatch a same-origin script-authored click far
more easily than it can forge a real `submit`.

**Value-bound provenance is that defense.** A field's value is admitted into a capture snapshot
**only if** the field carries operator provenance, and that provenance is bound to the **exact
string** it certifies:

- Provenance is **granted** at the instant of a trusted `input`/`keydown` on the field, or a
  Goldfinch-originated fill (`src/preload/vault-entry-observer.js`, running in a dedicated
  **isolated world** immune to main-world prototype/accessor spoofing — `vault-fill-fields.js`'s
  own `setFieldValue` proves a page can write `.value` and dispatch untrusted events with no
  trusted event at all, which is exactly what value-binding closes).
- At snapshot time, the field is admitted **only while its live value still equals the value
  recorded at the granting instant**. A mismatch — the operator typed something, then a script
  silently overwrote it — is treated as **unprovenanced, never as "trust the newer value."** A
  field that was never granted at all is likewise absent, never an empty-or-untrusted value used
  anyway.
- Provenance is also **bounded in time** (15 minutes, `PROVENANCE_TTL_MS`) — an active timer
  evicts a grant on expiry, alongside the existing eviction on field detachment, value change
  (implicit in the equality check), and document unload. This is a genuinely **worse** exposure
  profile than the pre-flight design (a plaintext password previously existed only transiently
  inside one synchronous `submit` handler; the isolated world's provenance map now holds a
  plaintext string for a bounded window, with more un-zeroable hops before the `Uint8Array`
  encode) — stated as a deliberate, bounded trade-off rather than claimed as parity.

**The wire shape is three-state, not binary**, per detected field: `{ detected: true, value }`
(provenanced and matching), `{ detected: true, value: null }` (detected but unprovenanced or
mismatched), or the key **absent entirely** (never detected at all). The third state matters
because `normUsername` (`vault-human.js`) deliberately collapses `''`/`null`/`undefined` into a
single `null` bucket, so that a genuine password-only submit compares equal to a stored
null-username item — correct behavior for that case. Left unaddressed, an
absent-because-unprovenanced username would land in the SAME bucket, letting a page suppress
provenance on a real username field and steer disposition into matching (and overwriting) an
unrelated stored item that happens to have no username. **The fix**: the capture payload carries
an explicit `usernameDetected: boolean`, separate from the (possibly-null) `username` value —
"a username field was detected on the page" is not the same claim as "that field's value is
trustworthy." When `usernameDetected` is true and `username` is null, disposition may only offer
`save`, never `update` — applied as a downgrade immediately AFTER the ordinary disposition
computation (`disposeCapture` itself is unmodified). When NO username field was detected at all,
existing null-username matching is unchanged. Never overwrite; a duplicate save is the
recoverable failure mode.

**Read at gesture, release at settle.** The isolated-world snapshot is read via a same-process
`webFrame.executeJavaScriptInIsolatedWorld` call issued synchronously in response to the trigger
gesture — never at settle, since a navigation's `did-navigate` fires AFTER the new document
commits, by which point the old page's isolated world (and its provenance map) no longer exists.
The read result is held **main-side**, in a new `mode: 'pending-settle'` capture record
(`vault-human.js`), distinct from `mode: 'locked'` — until "settled": a per-tab navigation
commit, or a preload-reported field detachment (the SPA case, where a submit handler
`preventDefault()`s and posts via fetch with no navigation). A gesture that never settles — a
decoy Cancel button, a flow that neither navigates nor removes its fields — is dropped, silently,
never offered; the existing `CAPTURE_DROP_MS` safety-timeout continues to cover this new held
state via the same drop choke point Leg 1 hardened (vault lock, window close, tab close, TTL).
Origin is derived and **frozen at gesture time** — never re-derived at settle, since the tab may
already show a different origin by the time a navigation-commit settle fires.

**Stated and accepted - the capture is planned and sent from the page's world.** The values are read in the isolated world, but the step that plans the capture and sends it to main (`onCaptureGesture`, `planCaptures` and the send loop in `webview-preload.js`) runs in the page's own world. A page that controls its own built-ins can therefore make main hold a capture of the page's choosing for that page's own tab, so the save prompt may offer a username and password the page picked. It cannot read anything from the vault, affect another site, or save without the operator's click on the prompt. Operator ruling 2026-11-17 (Mission 23 finding 14b). The remedy, if it is ever scheduled, is to plan and send the capture from the isolated world.

### The save prompt (Sortie 06): a non-blocking corner prompt, not a sheet

The offer to save / update a captured login, card or identity is presented in a small **corner
prompt** over the guest — its own per-window, content-sized, transparent `WebContentsView`
(`rec.savePrompt`), hanging from the vault toolbar indicator. It replaced the centered, modal
`vault-capture` sheet, which covered the whole guest and swallowed every click. The page stays fully
usable (click, type, scroll) while the prompt shows, and the prompt **never takes OS focus on
appearance**. Components: `src/main/save-prompt-manager.js` (Electron-free lifecycle + 10 s timer),
`save-prompt-geometry.js` (pure), `register-save-prompt-ipc.js` (channels), `save-prompt-drop-router.js`,
`src/shared/save-prompt-close-effects.js` (the one per-reason table, shared by main and chrome),
`src/renderer/save-prompt.{html,js,css}` + `save-prompt-preload.js`, and the chrome-side
`src/renderer/chrome/save-prompt-client.js` (constructed inside `vault-controller.js`).

- **Security model (unchanged secret rules).** The prompt carries **metadata only** — origin,
  username, card brand/last4, identity field LABELS, vault ids + display labels; never a password,
  PAN, CVC or identity value. `save-prompt:open`'s model is shape-checked against an explicit
  allowlist (unknown keys stripped; any key that is a secret field name refuses the open). The view
  is `contextIsolation`, `sandbox`, `nodeIntegration:false`, with a CSP mirroring the sheet's, a
  `textContent`-only page, and an **eager clear** (`save-prompt:clear` empties its DOM before the
  view is removed). It is **refused to every automation op and excluded from `captureWindow`**
  (see `docs/mcp-automation.md`).
- **Save is a four-guarded channel.** `save-prompt:save { token, captureId, vaultId }`: (1) sender
  identity (this window's prompt view), (2) token freshness, (3) kind — the prompt is in its OFFER
  state (not a result / saving state) and the model is not `locked`, (4) business gate — the
  captureId is the SHOWN capture, its tab is still the window's active tab, and main's own
  `captureTabOf` agrees. A double-click is refused by guard 3 (the manager flips to `saving`
  synchronously). The retired `menu-overlay:vault-capture-save` handler had no menuType guard.
- **Tab-bound (DD5).** `vault-capture-offer` carries the tab's `wcId`, and main sends it only
  while that tab is its window's ACTIVE tab (otherwise the held capture is dropped). A tab switch
  away, tab hide, HTML-fullscreen enter, tab close, tab moved to another window, or window close
  **drops** the shown capture, that tab's queued captures, and closes the prompt. Navigation inside
  the tab does not. *Known consequence:* a login whose submit opens a foreground NEW tab loses its
  offer, because the original tab is no longer active when it releases.
- **Timer (DD4).** Main owns a 10 s timer (started when the prompt is shown). It pauses while ANY
  of four inputs is true — pointer over the prompt, focus inside it, window blurred/minimized
  (event-fed only), or a menu sheet visible — and resumes with the remaining time. A timeout
  **drops** the held credential. The 2-minute main-side hold (`CAPTURE_DROP_MS`) still bounds
  everything: if it drops the shown capture, the prompt shows "This save request expired".
- **Close table (DD6).** `save-prompt-closed { token, captureId, reason }` — reasons `saved`,
  `dismissed` (✕ / Not now), `timeout`, `expired`, `unlock-requested` (the locked prompt's consent) / `unlock-abandoned` (applied chrome-side when the unlock sheet closes still locked),
  `tab-switch` / `tab-hide` / `tab-close` / `tab-moved`, `teardown`, `vault-lock`; an unknown reason
  is treated as `dismissed`. `savePromptCloseEffects(reason)` is the single source of what each
  does (dismiss the shown capture, advance the queue, drop that tab's queue, clear the queue).
  Every vault lock closes every window's prompt `vault-lock` BEFORE `dropAllCaptures`, so no
  prompt flashes "expired". Main also pushes `vault-capture-dropped { captureId }` (owner-routed,
  offered records only) so the chrome queue is corrected when main drops something the chrome did
  not initiate.
- **Queue.** Serial, owned by the chrome (`advance()` is the single opener). Main refuses an open
  with `sheet-open` / `fullscreen` / `not-active` rather than queueing: a `sheet-open` head stays at
  the front and retries when ANY menu sheet closes; the others drop the offer.
- **Locked vault: consent, then unlock, then complete or re-ask (Sortie 06 Leg 2; flight DD7).**
  A submit into a LOCKED vault shows the same non-blocking corner prompt, with the held capture's
  locked offer model (`mode: 'locked'`; login/card also carry the non-secret `choices:
  [jarId, 'global']` + `defaultVaultId`; identity carries neither). The card shows the vault
  choice ("Save to"), the note "Your vault is locked. You will enter your master password to
  save.", and the primary **Unlock & save** (identity: **Unlock & review**, because identity always
  re-asks after unlock). The chrome no longer raises the unlock sheet by itself.
  - **Consent.** The primary invokes `save-prompt:consent { token, captureId, vaultId }`, with four
    guards in order: (1) sender = THIS window's prompt view, (2) token, (3) kind = OFFER state with
    a `locked` model and a dedicated `consenting` in-flight flag (set synchronously so a
    double-click sends one consent; rolled back by every refusal that leaves the prompt up),
    (4) business gate = the shown capture, whose tab is the window's active tab and that
    `captureTabOf` agrees with, then `vaultHuman.captureConsent`, which requires the record still
    `locked`, the vault still locked, and `vaultId ∈ {rec.jarId, 'global'}` (identity: none). It
    stashes `rec.consent = { vaultId, origin, username, kind }` FROM THE RECORD, never the payload.
    Consent lives on the record, so every drop path (TTL, dismiss, tab/window close, lock,
    supersession) evicts it. On success the prompt closes `unlock-requested`; the chrome queues
    `{ captureId, wcId, consented: true }` on `pendingCaptureUnlock` and, in the NEXT task (after
    the prompt is hidden), opens `vault-unlock` (`keepFocus`) — or, if the vault is already
    unlocked by then, skips the sheet and drains.
  - **Complete or re-ask.** After the unlock the chrome calls the ONE `vault-capture-finalize`
    (now sender-gated to the capture's owning window and active-tab-gated: `refused` /
    `tab-changed`, no write). `captureFinalize` is idempotent (the first disposition is cached on
    the record). With `rec.consent`, ONLY a plain `save` for login/card whose consented vault is
    still in `rec.choices` AND whose disposed origin/username/kind equal the consented offer (and
    that `applyUsernameDowngrade` did not rewrite) is written, through `captureSave`; the chrome
    then shows "Password saved to {vault}" (`saved` result, 2500 ms). An `update`, any identity
    disposition, a downgraded disposition or a vault outside the choices clears the consent, writes
    nothing, and re-asks non-blockingly in the unlocked prompt (a fresh 10 s). The write boundary:
    `captureSave` is reached only via `save-prompt:save` or this consented finalize (a source-scan
    allowlist, `test/unit/capture-save-allowlist.test.js`).
  - **Convert in place.** An unlock by ANY route (including another window; the lock-state
    broadcast reaches every chrome) finalizes a visible locked prompt once, without consent, and
    model-replaces it with the result (offer or result-only) at the head of the queue. If the
    unlock came from a sheet, the lock-state push beats the sheet's close, so main answers
    `sheet-open`; the head is kept and retried on the sheet's close (the old locked prompt stays
    visible and paused meanwhile). Queued locked models convert when `advance()` reaches them — a
    locked model is never presented while the vault is unlocked.
  - **Unlock abandoned.** The unlock sheet closing while still locked drops EVERY
    `pendingCaptureUnlock` entry (consent included); main drops the records.
  - **A7: "expired after unlock".** If main drops a consented record while the unlock is pending
    (the 2-minute TTL, a tab switch, a vault re-lock), `vault-capture-dropped` marks the chrome's
    entry `expired` instead of removing it; after the unlock the corner says "This save request
    expired" without calling finalize (a silent miss after typing a master password was live
    anomaly A7). The result is shown only if the entry's tab is still the active tab; otherwise it
    is silently discarded.
  - `GOLDFINCH_VAULT_TRACE=1` traces `save-prompt:open` `{ captureId, presented, reason }` and
    consent `{ captureId, outcome }` — opaque ids and reason strings only.

  - **Keyboard and announcement (Sortie 06 Leg 3).** The prompt is never focused on appearance.
    **F6** from the page tab the prompt is showing moves focus to its primary button (Save /
    Update / Unlock & save / Unlock & review), via `handleCrossView` in `guest-wiring.js` — only
    while an interactive offer is up for that tab; in a result state, for another tab, or with no
    prompt, F6 is the unchanged address-bar hop. Inside the prompt (keys read main-side from its
    trusted `before-input-event`, `save-prompt-keys.js`; no page key channel): **F6** → address bar,
    **Shift+F6** → the page (a taken-over tab falls back to the chrome's `focus-content`),
    **Esc** = Not now (a no-op while a result shows or a save/consent is in flight; once the prompt
    closes Esc reaches the page again). Tab / Shift+Tab / Enter are native. A `saved` or `dismissed`
    close hands focus back to the page ONLY if the prompt held focus when the close began (tracked
    from its webContents `focus`/`blur`; a window blur clears it); the refocus runs after the hide
    (for a result close, after the result hold), through the shared `focus-active-guest.js` (also
    behind `tab-focus-guest`). The announcement: the chrome's `#save-prompt-status` polite region
    says "Save password for example.com? Press F6 to respond." (host only; re-announced via a 30 ms
    timer, never rAF), and the prompt has its own `role="status"` node with the same text minus
    "Press F6". **P3 is UNVERIFIED**: that a polite region in a non-focused chrome is spoken while
    the guest holds focus has not been confirmed with a screen reader (possible double speech is
    also a HAT item); the HAT checks F6 discoverability by eye.

### Password-field roles: sign-up, sign-in, and rotation

Mission 21, Flight 4 fixed a live defect: on a change-password form (current + new + confirm),
the capture pipeline read the FIRST password field in the form — the CURRENT password — so a
rotation would have saved the OLD one. `src/preload/password-field-roles.js` classifies every
password field in a login **scope** (a `<form>`, or the whole document for form-less fields) as
`current`, `new`, or `confirm`, using three layers in order:

1. `autocomplete` — `new-password` → new, `current-password` → current; a SECOND
   `new-password` field in the same scope resolves `confirm` (the WHATWG-recommended way real
   sign-up forms mark both the password and confirm-password fields).
2. Name/id/placeholder/aria-label tokens, for whatever layer 1 left unresolved (confirm > current
   > new precedence within one field — `confirmNewPassword` resolves confirm, not new).
3. Structure, for whatever layers 1-2 left unresolved: three fields → current + new + confirm in
   document order; two fields → current + new if either already resolved current, otherwise new +
   confirm; one field → no structural signal.

A scope with nothing resolved at all (or exactly one field resolved null/current) is `sign-in` —
capture is byte-identical to before this flight, including for a single field whose
`autocomplete` LIES about being `new-password` (it still captures as a sign-in, and — because a
one-field scope never carries a `current` role — it can never reach the rotation-disposition
match below). A scope that resolves to exactly one `new`, at most one `current`, at most one
`confirm`, and no unresolved field is `classified`; anything else is `ambiguous` — a MISSED
capture, never a wrong value (a fully unmarked two-field current+new form is the one named,
accepted gap: indistinguishable from new+confirm, so it captures nothing).

**On a classified scope**, the planner captures the `new` field's provenanced value, admitted
only when a present `confirm` field is ALSO provenanced and byte-equal to it (a mismatch, or an
unprovenanced confirm, means no login is captured at all — the site will reject the submit
anyway). When a `current` field exists and is provenanced, its value rides the capture too, as a
second secret alongside the new password.

**Rotation disposition.** A capture carrying a current-password value is matched against the
operator's stored logins BEFORE the ordinary origin+username rule: main reads every reachable
login's full stored item and looks for one whose password equals the captured current value
byte-for-byte (and whose username agrees, when the capture's own username was provenanced).
Exactly one match → the existing item is UPDATED with the new password — this is what makes a
change-password form with no username field at all resolve correctly, instead of filing the
rotation as a brand-new username-less login. Zero or several matches fall back to the ordinary
rule unchanged (never guess among several current-password matches). The matched row's own
username is preserved on the update even when the change-password page itself showed no
provenanced username — a rotation never silently blanks a stored username.

### Generate in picker

Clicking the in-field badge on a field whose scope classifies as a sign-up or rotation `new`
field (see above) offers **"Generate strong password"** as the first row of the same picker —
even while the vault is **locked**. Choosing it:

1. Main generates a CSPRNG password honouring the field's `minlength`/`maxlength` attributes and
   its `passwordrules` attribute (a strict subset of the WebKit proposal: `required:`/`allowed:`
   classes and `[...]` custom sets, `minlength:`/`maxlength:`/`max-consecutive:`; any syntax error
   voids the whole attribute rather than partially applying it). Availability (the "Generate" row
   shows at all) and generation are decided by the SAME function, `resolvePolicy`, run twice — once
   at the gesture (to decide whether to offer the row) and again when the row is chosen (never
   trusting what the chrome was told earlier).
2. Main sends TWO candidates to the guest in one message — a full-policy password and an
   alphanumeric-only fallback — so a page's `pattern` attribute (evaluated ONLY in the guest, never
   main-side, to avoid running a page-supplied regex in the browser process) can pick whichever one
   it accepts without a second main round-trip.
3. The guest fills the generated value into the scope's `new` and (when present) `confirm` fields,
   in the isolated world, granting provenance in the same call — never `current`, never a username.
4. The ordinary broadened-capture gesture (a submit-button click, same as a typed password) then
   captures the generated value through the exact same save path described above — including the
   rotation-disposition match when the form also has a provenanced current password.

**The chrome never receives or holds the generated password at any point** — the picker's
"Generate strong password" row is a fixed, non-secret action id, never a credential row; the
`vaultFillGenerated` bridge call carries only the (re-validated) field constraints out, and only
`{ filled: boolean }` back. Generation is fill-only-on-decorator: it is NOT exposed on the MCP
automation surface (the automation vault-human dependency block never receives the generate fill
delegate).

A stale gesture (the picker sat open past the fill-target's 120 s lifetime (shared with the picker context), or the page mutated the form
between the gesture and the fill) fills nothing — deliberately, with **no first-field fallback**
unlike the ordinary login fill: a generated password landing in the wrong form is worse than no
fill at all.

## Portability

Two generations of the export/import surface coexist. `exportVault(target)` /
`importVault(bundle, opts)` are the original **single-vault** ops (bundle format
`gfvault-bundle`, version 1 — the mission's "Option A"); `exportProfile()` /
`restoreProfile(bundle, opts)` (M18 F3, Multi-Vault Portability) are the **whole-profile,
multi-vault** ops (bundle version 2) layered on the same format id and the same adopt
core. `restoreProfile` also accepts a v1 bundle, normalizing it internally to a one-row
v2 shape — the "one-row case" of the same flow.

**`exportVault`/`exportProfile`** both require the manager unlocked as a policy choice
(every input is already on disk) and take **no password**. Everything carried is
ciphertext:

- the manager's MRK envelopes — `master` and `recovery`, and **nothing else**. No backup
  carries an admin lock of either kind (no `mrk.admin`, no `adminPublicKeyB64`, no
  `mrk.adminSecret`), whatever state the profile is in: no restore path ever opened a
  bundle's admin lock (adopt writes `master` + a fresh `recovery` only, and a merge re-keys
  under the destination's own MRK), so carrying one only left a quantum-breakable key in the
  file. A bundle made before Mission 25 that still carries the X25519 pair restores as before
  and the pair is ignored; never written to the adopted manager,
- the KDF params,
- the source manager's stated version (`managerVersion`; absent ⇒ 1 in old bundles) — the
  envelopes are AAD-bound to it, so import unwraps at the bundle's stated version,
- `exportVault`: the target `.gfvault` document (its `mrk` envelope + item ciphertext) —
  keyed by the target's plaintext `sourceVaultId` (legacy, single-vault, unchanged; see the
  bundle-identity-opacity note below).
  `exportProfile`: an array of `{ entryHandle, identity, vault }` entries — the global vault
  plus every jar vault that **exists on disk** (a lazily-never-saved jar vault is simply
  absent; the array itself names what was carried). **Bundle identity opacity (M18 F3 Leg
  5):** each entry is keyed by an opaque `entryHandle` (a random token, minted at export,
  carrying no identity) instead of a readable id, and EVERY entry — including the global
  vault — carries its identity (`{kind:'global'}` or `{kind:'jar',name,color}`; everything
  else on the jar record is destination-local) as an **encrypted** `identity` envelope, keyed
  off the bundle MRK via the same generic wrap primitives the MRK envelopes use
  (`deriveHkdfKey` + `wrapVaultKey`, AAD-bound to the bundle context + the entry's OWN
  entryHandle) — nothing human-readable, including which entry is global, appears before the
  bundle secret is entered. (The embedded `.gfvault` document's own `vaultId` field is also
  set to the entryHandle: since leg `vault-format-v2` the embedded document is REBUILT, not
  copied — decrypted at the source file's own version and slot id, then written as a fresh
  **version-2** document under a new vault key, its key envelope and items bound to the
  handle, whatever version the source file is. It carries the `mrk` envelope only: **profile
  bundles no longer carry access envelopes** (restore never read them).) `decryptIdentity` is the paired reader
  (a tampered envelope fails GCM authentication loudly, never a silent unnamed jar, and
  independently refuses a plaintext-tagged envelope — see the v1 note below);
  `restoreProfile` itself never reads `identity` — the caller's explicit mapping step
  supplies `newJar.{name,color}` instead. `exportProfile()` returns `{ bundle, carried }`:
  `bundle` is the file-shaped object; `carried` is a parallel, MAIN-PROCESS-ONLY list of the
  real jar/Global names actually carried (never serialized into the bundle file) that the
  export-completion notice uses. A v1 bundle carries no such opacity: its single
  `sourceVaultId` is plaintext, an unchangeable property of the legacy single-vault format —
  `restoreProfile`'s v1 normalization synthesizes a fresh `entryHandle` plus a PLAINTEXT
  `identity` tagged `identityPlaintext: true` (an internal marker `normalizeRestoreBundle`
  writes only on that path and never reads from an incoming bundle, so a v2 JSON entry cannot
  smuggle the tag to bypass authenticated decrypt); the uniform identity-resolution step uses
  that plaintext value as-is instead of decrypting.

No plaintext secret ever enters the bundle. Carrying the MRK envelope set preserves
recovery-key portability on the far side (the admin key never travels: an admin key is
created again on the new profile when it is wanted).

Both import paths bind the embedded document to the id its bundle states (see *File version 2* above) and write **version-2** files bound to the **destination** id, which may differ from the source's.

Both import paths do all crypto **before any write** (a wrong secret throws and
writes/installs nothing). The source **master password** (a Buffer) or the source
**recovery key** (a base32 display string) opens the bundle:

- **Fresh profile** (`!isSetUp()`): **adopt** the bundle's manager, but not verbatim — a
  fresh adopt **forces a recovery rotation** before the profile is usable, and **mints no
  admin key at all** (the adopt-no-admin change; both `importVault`'s fresh branch and
  `restoreProfile`'s fresh branch route through the same shared adopt core, so they stop
  minting admin at the same commit). Every carried vault is written first (`restoreProfile`:
  in per-vault directive order; `importVault`: to `global`, the only target resolvable on a
  jar-less fresh profile) — so a failure never flips `isSetUp()` true without at least the
  vaults that landed; then, still under the bundle's live MRK, mint a fresh recovery key and
  write **that** envelope (`mrk.recovery`) into the adopted `manager.json` instead of the
  donor's, with **no** `mrk.admin` and **no** `adminPublicKeyB64` at all — so the donor
  retains neither the recovery key nor any admin access into the adopted vault, and the
  adopted profile simply has no admin key to retain or discard, ever. The donor's
  `mrk.master` envelope is carried over unchanged (see the master-residual note under
  Rotation & recovery and the threat model), so the source **master password** still
  unlocks the adopted profile on restart — but the source **recovery key is rotated away**
  and no longer opens it. This is legal at **either** manager version the bundle carries
  (v1's admin-optional relaxation above is what makes a no-admin v1-effective adopt valid —
  the mission's default, never-rotated-profile scenario). Finally install the MRK (leaving
  the profile unlocked). The new one-time recovery key is the only secret the adopt result
  surfaces; the profile stays unlocked until it is acknowledged.
- **Existing profile** (set up + unlocked): **re-key** the source vault key under the
  destination profile's own MRK at the resolved destination target; a collision is refused
  unless `overwrite` (`importVault`) or an explicit `mode: 'replace'`/`'merge'` directive
  (`restoreProfile`). The transient bundle MRK and vault key are zeroized — `restoreProfile`
  holds at most ONE bundle vault key live at a time across its per-vault loop (stricter than
  `changeMasterPassword`'s collect-then-zeroize-in-one-`finally` shape, which needs to hold
  every rotated key at once for its batch-then-one-write shape; this loop writes each vault
  immediately, so there is nothing to batch).

`restoreProfile` additionally: takes an explicit per-`entryHandle` directive
(`'existing' | 'new' | 'skip'`, with `mode: 'replace' | 'merge'` on a collision) — every
bundle vault demands one, loudly, before any write; commits **per-vault atomically** (DD3),
so a mid-list failure (today: a `'new'` directive whose jar registration doesn't durably
verify) leaves earlier vaults landed and later ones untouched, with the manager left absent
on a fresh profile so a rerun re-adopts over the residue; **merges non-interactively** on
id identity (same id + identical content skips; same id + differing content lands the
incoming item as a marked copy under a fresh id; different ids always coexist — zero data
loss, no picker); is guarded by an **instance-level single-flight lock** in addition to the
usual gate, since two concurrent restores are not otherwise mutually exclusive; and returns
an ordered per-vault result plus a **generation** field (`{ completedAt, nonce }`) that
distinguishes one restore's evidence from another's.

### The restore workflow (multi-vault, M18 F3 Leg 3)

The vault page exposes **one** workflow behind both its entry points (the not-set-up page's
"Import a vault bundle" and the Settings section's "Import…") — five steps, each holding no
more state than it needs:

1. **Pick.** The page runs the open dialog (main-side), reads + parses the bundle, and HOLDS
   `{ bundle, handle }` main-side, keyed by the owning window's chrome id. No destination is
   picked here — that decision moves entirely to step 3.
2. **Secret.** Continue opens the chrome-owned `vault-import-unlock` sheet, which runs a store
   **preview** — the master password or recovery key, verified by unwrapping the bundle MRK,
   with per-vault item counts and jar names/colors decrypted (decrypt-then-discard: nothing is
   written, no destination is resolved). A malformed *plaintext* bundle (GCM-authentic
   ciphertext whose decrypted content fails validation) is refused **here**, before any
   destination exists to write to. On success the sheet closes and the page is notified
   (`vault-import-labels-ready`, no payload); the page then fetches its own window's labels —
   `{ entryHandle, identity, itemCount }` per bundle vault, never a secret or the ciphertext,
   and never the entryHandle shown to the operator (the page renders the decrypted name).
3. **Mapping.** The page renders one row per bundle vault: skip / create a new jar (name+color
   prefilled from the label) / use an existing vault, with an explicit Replace-or-Merge choice
   once a real destination collision is confirmed. Every row demands an explicit directive
   before Commit enables. The verified secret is held (Buffer, main-side) for up to **five
   minutes** past the secret step — a bounded safety-drop timer (the `vault-human.js`
   captured-credential precedent) — so the operator can read labels and decide without being
   rushed, but a bundle secret never lingers indefinitely; if it expires, Commit gets a loud
   "start over" refusal and the whole flow re-enters from Pick (no partial write, ever).
4. **Commit.** The page sends `{ handle, mapping }`; main consumes the held record (the
   verified secret + the operator's directives), runs `restoreProfile`, zeroizes the secret,
   and returns the per-vault outcomes + the generation field. A fresh adopt's one-time
   recovery key is shown on the dismiss-locked `vault-recovery-show` sheet — stashed
   main-side *before* that sheet is opened, so the reveal survives even if the window dies
   mid-send (the same window-death-safe stash/ack/resurface machinery compromise-mode
   rotation uses; adopt's recovery reveal now rides that SAME store, distinguished only by an
   internal reason tag — there is no separate admin-key reveal chain any more, because a
   fresh adopt no longer mints an admin key at all, see Portability above).
5. **Sever offer.** Every fresh adopt additionally surfaces a dismissible session card on the
   vault page: "The previous owner's master password still opens this profile — set your own?"
   (see the threat-model bullet below). Its action reuses the existing change-master or
   recover flow (whichever the adopt's `secretKind` and the current lock state make
   reachable) — no new sheet, no new store operation.

**Held-bundle lifetime.** The held record (and any verified secret it carries) is dropped on:
vault lock (manual or idle — autolock is never suppressed for a held bundle), the owning
window's close, the vault page's own `pagehide` (best-effort — the safety-drop timer above is
the authoritative bound, not this), the safety-drop timer's expiry, an explicit cancel/dismiss
at either the pick or the mapping step, and a successful commit. Re-entering the secret always
fully resumes the flow from Pick — unlike a one-time reveal, nothing about a held bundle is
ever unrecoverable.

**A lock-state broadcast closes the mapping modal in every window it reaches** (the shipped
autolock-mid-modal invariant — every vault-page modal closes on every `vault-lock-state` push,
without exception, so no stale modal can ever survive a security event). A *forced* close this
way does **not** drop the held record (only the lifetime matrix's own paths, above, do) — the
page instead offers a cheap "Resume restore" affordance that re-enters the mapping step from
the still-held record, with no secret re-entry. An explicit Cancel, by contrast, drops the
record and the affordance disappears with it.

**Export** (the vault page's Export modal) offers a source choice: **whole profile**
(`exportProfile`, the DEFAULT — one bundle, one secret) or a **single vault** (`exportVault`,
global or any jar). Leg 3 (DD1 ruling 7) had made the modal whole-profile-only; the operator
vetoed that at the HAT (M18 F3 L4, HAT fix 1) and asked for both choices back, restoring the
modal's pre-leg-3 per-vault source picker alongside the whole-profile default. The jars page's
delete-time "Export this vault first" offer remains a separate, always-single-vault caller of
`exportVault`, untouched by either leg.

### Browser import (Chromium browsers)

Mission 19's Browser Credential Import (Flight 1, generalized to the Chromium family in
Flight 2) adds a **second, unrelated** import surface alongside the portable-bundle
restore above: importing a Chromium-family password-manager CSV export (Chrome, Edge, or
another Chromium browser's password manager → Settings → Export passwords) directly into
a vault. It shares no code, no held-record store, and no page modal with restore — the
two are deliberately kept apart (a plaintext CSV has no secret to unwrap, so there is no
chrome-owned secret sheet in this flow at all — "chrome-owned" there is goldfinch's own
window-chrome, unrelated to the browser).

**Mechanism.** The vault page's "Import from a browser…" button (Settings → Import /
Export, unlocked only) opens a pick modal that runs a main-side `dialog.showOpenDialog`
(`src/main/vault/browser-import-flow.js`, `createBrowserImportFlow`). The picked file is
read as a **Buffer** (never a `utf8` string — the read Buffer IS the plaintext credentials
from the moment it exists) and size-capped before parsing (`MAX_PAYLOAD_BYTES`, 16 MiB,
`src/main/vault/browser-import.js`); a hand-rolled RFC-4180 parser
(`src/main/vault/csv-parse.js`) and a header-based export detector reject an unrecognized
or oversized file loudly, never mis-parsing it. The detector (internally still named
`detectChromeExport`/`CHROME_HEADER` — an acceptable, non-user-facing naming choice, M19
F2 DD2) keys on the exact header `name,url,username,password,note`, which is the header
the whole Chromium family shares — a real Edge export was verified byte-identical to
Chrome's (M19 F2 DD1), so it passes the same detector unchanged. Accepted rows adapt into
`login` candidates via the DD3 content-identity dedupe (origin + username), with
degenerate rows (a federated/no-password entry, a non-web `android://` origin, a
malformed row, an over-length field) accounted for as a skip reason — never silently
dropped, never fatal to the whole import. The operator then picks a destination (Global
or any persistent jar; the picker starts on a disabled `Choose a vault…` placeholder with
Import disabled — there is no default destination, squawk 0146) and, for a non-empty destination, Replace or Merge — the same
choice restore's mapping modal offers, reusing `restoreDestinationOptions`
(`src/shared/vault-page-model.js`) for the jar-row half.

**Held-payload lifetime.** The read Buffer is held main-side in its own store
(`src/main/vault/pending-browser-imports.js`, `createPendingBrowserImportStore` — a
SIBLING of the restore held-import store, not a shared instance: the restore store's
record shape and untimed hold are pinned to their own contract, and a browser import has
no secret step to arm a timer at, so this store arms its safety-drop timer (5 minutes)
**at hold**, not later) — never sent to the page. It is dropped, and the payload
zeroized, on: vault lock (manual or idle), the owning window's close, an explicit
cancel/dismiss at either the pick or the destination step, the safety-drop timer's
expiry, and (via the commit's own `finally`) a successful or refused commit. The page's
own `pagehide` also best-effort drops it (no delivery guarantee — the safety-drop timer
is the authoritative bound, same idiom as restore).

**The native-confirm commit gate.** Because this flow has no chrome-owned secret sheet,
it has no equivalent of restore's sheet-as-commit-gate either — so the commit is instead
gated by an **awaited, main-side native `dialog.showMessageBox`** confirm, stating the
destination and, for Replace, the exact count of existing items it will delete (a FRESH
`listItems(target).length` read, taken immediately before the confirm renders — never the
page's display-only presence snapshot, which can be stale by the time the operator acts
on it). The confirm is awaited **before** the held record is consumed (`pending.take()`):
`showMessageBox` does not block the event loop, so a lock or window-close firing while the
dialog is open must still be able to drop the payload through the normal fan-out — taking
the record first would strand it, un-timed, in the handler's local scope until the
operator dismissed. A declined confirm leaves the record held (the operator can pick a
different destination and retry, bounded by the same 5-minute timer); an accepted one
re-checks the record is still held (a concurrent lock could have dropped it during the
await) before proceeding.

**Why the confirm is load-bearing, not cosmetic (mirrors the DD13 automation finding
below).** Removing the chrome sheet from this flow also removes the sheet's automation
refusal as an incidental commit gate. Two facts hold instead, at *every* tier including
admin: (a) the native open-file dialog has no automation surface, so no tier can
*initiate* an import; (b) a native `dialog.showMessageBox` likewise has no automation
surface, so no tier can drive the commit's operator-affirmative click — an admin-driven
`evaluate` in the vault-page realm can read the held handle and call the commit IPC
directly, but the write still will not proceed without a real click on the native dialog.
Credentials never leaving main (the plaintext payload is held main-side and never crosses
to the page) is the read-side half of this guarantee; the native confirm is the write-side
half.

**The plaintext-file bounded exception.** Unlike every other vault surface, this feature's
whole *point* is to read an operator-supplied plaintext-credential file from disk — the
vault's "goldfinch writes no plaintext" guarantee is about what goldfinch **produces**, not
about the export file the browser already wrote. The completion modal's final line states this
plainly: "Delete the exported CSV file now — it contains your passwords in plain text."
Goldfinch itself never writes a plaintext copy of it anywhere; the read Buffer lives only
in memory, zeroized on every exit path above.

**Automation refusal.** No MCP tool can name this feature (the tool-name boundary test
asserts no tool matches `/import|csv|chrome|browser/i`, excluding the pre-existing
`getChromeTarget`), and `src/main/automation/**` contains zero references to the flow
module or its four IPC channel names — the same structural, at-every-tier refusal the
DD13 discussion above describes for the confirm gate.

### Copying an item to another vault

`VaultStore.copyItem(sourceTarget, itemId, destTarget, { resolution?, matchId? })` copies one item
(any type) from a vault into another persistent jar's vault or Global (Sortie 04). The page sends
only ids plus the operator's resolution over `internal-vault-item-copy`; the op runs entirely
main-side, so no secret field ever reaches the vault page. It is the **thirteenth gated op**
(`_enterGatedOp`, released in `finally`; `vault-rekey-gate.test.js` pins it), reads source and
destination once each, and writes the **destination at most once** (the source is never written).
A destination jar with no `.gfvault` is created lazily with a fresh vault key (any stale
`vaultKeys` entry is replaced, exactly as `saveItem` does). Same-vault, burner and unknown targets
are refused with no file created.

**Match rule** (`src/main/vault/copy-plan.js`, pure `planCopy`; same item type only): login =
canonical origin + username; card = the digits of the number (non-empty); note = trimmed,
case-sensitive title; identity = the destination's first profile (`identityProfileOf`). Opaque
origins (`chrome://`, `file:`, `data:`) and non-URL origins **never match**, on either side. An
**identical** match (every schema field equal, `matchMode` absent == `exact`) writes nothing and
answers `already-present`.

**Two-call protocol.** A call with no `resolution` either lands a collision-free copy (`copied`) or
answers `needs-resolution` with the first match's non-secret metadata (`{ id, type, title }`, plus
`username` for logins, built from `metadataOf`) and the `allowed` set: one match =
`skip`/`replace`/`keep-both`; several matches = `skip`/`keep-both`; identity = `replace` only. The
commit call carries the `resolution` and the `matchId` the operator was shown, and is **re-planned**
against the CURRENT destination in a fixed order: identical -> `already-present`; `skip` ->
`skipped` (never writes); plan `new` -> `copied`; otherwise a commit is **stale** when `matchId`
is not the current first match or the resolution is not in the current `allowed` set, and answers
a fresh `needs-resolution` with no write. No cell overwrites an item the operator was not shown.
The full outcome table is pinned cell by cell in `test/unit/vault-copy-item.test.js`.

**Resolutions.** *Replace* keeps the destination item's `id` and `createdAt` and takes every other
field wholesale from the source (the full-replace contract); for an identity it targets the first
profile and leaves any extra identities untouched, so the one-identity rule holds. *Keep both*
adds a new item titled `"<title> (copy)"` (`(untitled)` when empty). A plain copy and Keep both
always get a **fresh id and createdAt** — the source id is never reused in another vault.

**Boundaries.** Replies are `{ ok: true, outcome, ... }`, `{ ok: false, reason: 'busy'|'state' }`
(`VAULT_ITEM_COPY_CONFIG`) or `{ locked: true }`. No broadcast is sent: another window showing the
destination is stale until its next refresh, as after save/delete. No MCP tool can start a copy
(`vault-copy-boundary.test.js`: zero references under `src/main/automation/`, tool count 35); an
admin-tier `evaluate` on the vault page can reach `goldfinchInternal.vaultItemCopy`, exactly as it
already reaches `vaultItemSave`/`vaultItemDelete` — accepted.

**Page UI.** Each typed item row on `goldfinch://vault` has Edit, Copy to…, Delete (unknown-type rows
have no Copy to…). The flow lives in `src/renderer/pages/vault-item-actions-controller.js` (injected
deps; it also owns the delete and revoke-access-key confirms): step 1 picks a destination
(`copyDestinationOptions` = the browser-import destination list minus the source vault), and a
`needs-resolution` reply opens step 2, a radio group over exactly the reply's `allowed` set. Only
`match.title`, `match.username`, the kept-both `title` and destination labels are ever rendered, all
via `textContent`. A render epoch (`renderEpoch`, bumped by `render()`) makes a reply that resolves
after a lock/refresh open no modal, though a landed write still shows its page notice. Step 1 starts
on a disabled `Choose a vault…` placeholder with Copy disabled until a real destination is chosen (no
copy can land in a vault the operator didn't pick); the identity collision step names the existing
profile's title; and `render()` scrolls a pending page notice into view, so a copy made from a
scrolled-down row still shows its outcome (Sortie 04 HAT fixes).

## Rotation & recovery

The single-slot operations (the four rotations and Remove) require the manager unlocked and a **step-up re-auth**,
rewrite exactly **one** `manager.json` slot, and never re-key the MRK — item ciphertext,
the other MRK slots, and every `.gfvault` file are untouched. (**Compromise mode**, below,
is the deliberate exception: it re-keys everything.)

| Operation | Step-up | Effect |
|---|---|---|
| `rotateRecovery` | master-password re-unwrap | mints a fresh recovery key, re-wraps `mrk.recovery`, returns the new one-time display |
| `changeMasterPassword` | **old**-password re-unwrap | re-wraps `mrk.master` under the new password |
| `recoverMasterPassword` | the **recovery key IS the step-up** | works **from locked**: the recovery key unwraps and installs the MRK (leaving the user unlocked), then re-wraps `mrk.master` under a new password |
| `rotateAdminKey` (**Replace**) | master-password re-unwrap | mints a **fresh** 256-bit admin secret unconditionally (also the from-scratch create), wraps the MRK into `mrk.adminSecret` under a new `keyId`, deletes any retired X25519 pair (`mrk.admin` + `adminPublicKeyB64`) in the same write, returns `{ adminKey }` (the one-time `GFADMIN-…` string); the prior key of either kind can no longer unwrap the MRK |
| `removeAdminKey` (**Remove**) | master-password re-unwrap | deletes every admin field (`mrk.admin`, `adminPublicKeyB64`, `mrk.adminSecret`) in one write; a no-op success when there is none; master and recovery are untouched, and no admin key of either kind opens anything afterwards |

`recoverMasterPassword` is a single dedicated op — not an `authenticated` flag on
`changeMasterPassword` (which would bypass the old-password step-up). `rotateAdminKey` mints
anew every time (there is no old-key input); `setup()` no longer mints an admin key at all, so
a new profile has no admin lock until the operator creates one. Both operations keep the
manager's document version and write the new envelope at it (the AAD binds it).

**Compromise mode (`compromiseRotate`, M18)** is the one rotation that *does* re-key the
MRK — the answer to "a party already extracted my key material". One operator action
(Settings → "Rotate Everything…" → confirm → the combined credential sheet) mints a fresh
MRK **and** a fresh key for every vault, re-encrypts every vault's items, **drops every
per-jar access envelope**, **removes the admin lock of either kind** (the manager is rewritten at
version 2 with no admin slot — the "Everything rotated" report counts any admin lock as revoked;
create a new one afterward via `rotateAdminKey`), and re-wraps
under a required **new** master password (new ≠ old, enforced on both branches). Two
credential branches, both reachable from either lock state: the current master password,
or the recovery key (the "forgot password" switch on the sheet). The whole rewrite is a
crash-safe multi-file transaction with load-time recovery: any pre-commit failure leaves
disk and live state untouched ("nothing changed; your existing keys remain valid" is
literal truth), and once the op resolves the rotation is durable and the profile ends
**unlocked** (the fresh MRK is installed). The new recovery key is shown **once**, on the
dismiss-locked recovery sheet, only **after** the durable commit; acknowledging it
completes the flow, and the page then shows a persistent completion card naming the
revoked admin key and every vault whose access keys were dropped (held in memory for the
app session — dismissing it or relaunching clears it). While a rotation is in flight,
every other vault write refuses with a transient busy error ("a rotation is already in
progress") — retry after it completes.

- **File version**: every vault file is rewritten at **version 2**, bound to its slot id
  (a version-1 file is converted by the rotation, a version-2 one stays 2); the access
  envelopes are dropped as above, so each file ends with exactly one `mrk` envelope.
- **Scope of the sever**: compromise mode severs the **live profile** — after it, no
  previously issued or extracted key material (old master password, old recovery key,
  admin key, per-jar access keys, even a raw captured MRK or vault key) opens
  anything in this profile. It does **not** reach previously exported bundle files the
  operator holds: a pre-rotation `.gfvaultbundle` still opens with the secrets it was
  exported under (it carries its own envelope set), so treat old bundles as carrying the
  old keys and re-export after a rotation.
- **Accepted residual — quitting during the reveal**: the one-time recovery-key display
  is held only in memory between the commit and its acknowledgment. If the owning window
  dies mid-flow the reveal re-surfaces on the next window; but quitting the app entirely
  while it is still pending loses the display. This is not a lockout — the operator just
  set the new master password and can mint a fresh recovery key from it (Master-key
  management → Rotate recovery key).

**Fresh-profile adopt forces this recovery-key rotation up front and mints no admin key at
all.** Adopting a bundle onto a fresh profile (see Portability) mints a fresh recovery key
**inline under the live bundle MRK** — no master-password step-up, since the live MRK
already authenticates the wrap — so the donor cannot retain recovery access into the
adopted vault; the adopted manager carries no admin provision whatsoever (no admin
keypair is minted on adopt, donor or otherwise — the adopt-no-admin change), so there is
nothing for the donor's admin key to retain either. It does **not** rotate the donor's
master envelope: severing the donor's master password is a `changeMasterPassword` (or a
full compromise-mode rotation) the adopter runs afterward, not part of adopt.

## Lifecycle

- **Jar wipe spares the vault.** Wiping a jar's browsing data clears cookies / history /
  storage but leaves its `.gfvault` intact.
- **Jar delete removes the vault.** `handleRemove` (`src/main/jar-registry-ipc.js`) composes:
  remove → wipe → revoke automation key → `deleteVault` → broadcasts. The vault removal is
  fail-soft (the registry entry is already gone), ENOENT-tolerant (a jar with no `.gfvault` is
  a clean no-op), and guards the global vault internally. The renderer can call `hasVault`
  first to offer an export before the delete. There is no per-vault "manager row" to prune —
  `manager.json` holds only the MRK set + KDF.
- **`deleteVault` refuses `global`.** A jar delete can never remove the manager-wide global
  vault; the global vault is independent of any jar and is removed by no jar operation.

## Threat model

**Unrecoverable by design (the headline property).** The MRK is wrapped only under the master
password, the recovery key, and the admin key. If the operator loses the master password
**and** the recovery key (and holds no admin key), the MRK cannot be reconstructed and the
data is **permanently gone**. There is no backdoor, no escrow, and no vendor recovery path.
This is a deliberate security property, not a gap — it is the direct consequence of storing
no plaintext key and adding no fourth recovery route.

**What the vault protects against:**

- **At-rest disk theft.** All items and all vault keys are ciphertext on disk, and a stolen
  profile yields nothing without the master password, recovery key, or admin key. A wrong key
  fails GCM authentication. The one exception is an old **X25519 admin lock** (a profile or
  backup from before this version): its public key sits in the clear in `manager.json`, and
  that is **not** harmless under a quantum assumption (next section). A profile with a
  `GFADMIN-` admin lock, or none, stores no public key at all.
- **Per-jar isolation.** A per-jar automation access key opens only its own vault (it holds
  no MRK envelope). Burner and internal partitions have no vaults.
- **The automation scope boundary.** The fill-only wire never returns a stored password;
  `vaultFill` / `vaultAnswerAuth` enforce jar membership and an origin match (top-frame
  origin / challenge-URL origin respectively); the audit records origin
  and counts, never secrets.
- **Web content.** No vault secret is readable from a web page except the single credential a
  fill injects — and master-equivalent secrets never enter any page DOM (they route through
  the chrome-owned sheet).
- **Automation reach into the secret sheet (PR#112 finding 1; narrowed by M15 F3 DD1).** The
  chrome-owned menu-overlay **sheet** — where the master password is typed and one-time
  recovery/access/admin keys render as `textContent` — is admitted by the automation resolver
  **only when BOTH allowlists pass**: the sheet's *current* menuType is in
  `AUTOMATABLE_MENU_TYPES` (`src/main/automation/resolve.js`; seeded `bookmarks-overflow` and
  `bookmark-edit` — non-secret bookmark surfaces) **and** the operation is one of exactly three
  reads (`readDom`, `readAxTree`, `captureScreenshot`). Everything else throws
  `automation: secret-sheet` at **every tier, admin included**: every `vault-*` and `auth-*`
  menuType, a `null` current menu (nothing open, or the sheet hidden), every other wcId-first
  op — `evaluate`, `injectScript`, `click`, `typeText`, `pressKey`, `navigate`, `printToPDF`,
  `findInPage`, `dragPointer`, … — and any op or menuType added later, which is refused **by
  default** because it did nothing to be admitted. Its wcId stays *discoverable* via
  `enumerateWindows` (`sheetWcId`).
  - **No vault sheet is ever readable.** `vault-unlock` / `vault-set` / `vault-stepup` /
    `vault-recovery-show` / `vault-accesskey-show` / `vault-adminkey-show` / `vault-import` /
    `vault-change-master` / `vault-recover` / `vault-compromise` / `vault-compromise-recover`
    are all off the allowlist, so a script can neither
    install an input listener on the sheet (no `evaluate`/`injectScript` at any tier, ever) nor
    read the secrets it renders.
  - **The DOM is scrubbed at CLOSE, not at the next open (DD1f).** `closeMenuOverlay` sends the
    sheet a close/reset message that immediately clears the rendered card, so a closed vault
    card's `textContent` is never co-resident with a later allowlisted menu. Without it the
    admission above would rest on a false premise.
  - **Whole-window pixel capture no longer leaks the sheet either (DD1c — a REVERSAL).** This
    paragraph previously *accepted* `captureWindow` compositing the visible sheet as "what a
    human sees, not a covert channel". That was a real read path by a second door: at admin
    tier the composite returned pixels of `vault-unlock` and of the dismiss-locked one-time
    recovery-key and admin-key displays. `captureWindow`'s sheet layer is now gated on the
    **same** menuType allowlist (imported, not re-typed), with a post-await re-check on the
    menuType so a mid-capture model-replace cannot slip vault pixels into the composite. The
    layer is simply dropped under any non-admitted menu. **Closed, not accepted.**

**What it does NOT protect against (out of scope, stated plainly):**

- **A compromised main process.** Once unlocked, the MRK and vault keys are live Buffers in
  the main process; code executing there can read them. Zeroization is best-effort and bounds
  the exposure window, not a defense against in-process compromise.
- **A keylogger at master entry.** Capturing the master password as the human types it into
  the sheet is outside the vault's control.
- **The exported CSV file itself, once the operator leaves it on disk (M19 F1, generalized
  M19 F2).** A Chromium-browser password export is plaintext by construction — goldfinch
  reads it, imports it, and holds
  the read Buffer only in memory (zeroized on every exit path), but it never touches the
  file on disk and cannot delete it for the operator. The completion modal's final line
  ("Delete the exported CSV file now — it contains your passwords in plain text.") is the
  full extent of the mitigation; a forgotten export file remains a genuine plaintext-secret
  exposure on that disk until the operator removes it.
- **A party that already extracted the MRK — answered by compromise mode (M18), with a
  stated scope.** Single-slot rotation re-wraps envelopes and never re-keys the MRK, so it
  cannot revoke an extracted MRK. **Compromise-mode rotation now exists for exactly this
  case** (see Rotation & recovery): it mints a fresh MRK and fresh vault keys, re-encrypts
  every item, drops every access envelope, and removes the admin provision — after it,
  extracted pre-rotation material (old MRK and vault keys included) fails against the live
  profile. Two bounds stay out of scope, stated plainly: it severs the **live profile
  only** — previously exported bundle files the operator (or an attacker) holds still open
  with the secrets they were exported under, so old bundles must be treated as carrying
  the old keys; and an app-quit while the one-time recovery-key reveal is still pending
  loses that display (accepted residual, not a lockout — the operator knows the new
  master password and can re-mint a recovery key from it).
- **The donor's master password after a fresh-profile adopt — alive until sever, dead
  after (M18 F3 Leg 3, DD7).** A fresh adopt rotates the recovery key away from the donor
  (and, per the no-admin-mint change above, never mints an admin key for the adopted profile
  at all), but it does **not** rotate the donor's master envelope — **the donor's master
  password stays LIVE and keeps unwrapping the adopted vault's MRK until the operator
  explicitly severs it.** This is a genuine, real capability the donor retains, not a
  theoretical one: anyone who still holds that master password can unlock the adopted
  profile, indefinitely, with no additional signal to the adopter. Every fresh adopt
  therefore surfaces a dismissible session card on the vault page naming exactly what it
  severs ("The previous owner's master password still opens this profile — set your own?").
  The card's action reuses an EXISTING flow that already carries a real step-up — a
  master-kind adopt (while unlocked) routes to `changeMasterPassword` (the operator
  re-enters the donor password they already know, as its own step-up); a recovery-kind
  adopt, or any kind while locked, routes to `recoverMasterPassword` (the just-rotated
  recovery key IS the step-up) — no new sheet, no new store operation, and no
  cryptographic mutation happens without one of those two real proofs. The moment either
  flow completes, the donor's master password is **dead**: `changeMasterPassword` /
  `recoverMasterPassword` both replace the master envelope outright. Declining the offer
  (Dismiss) leaves the profile fully usable — the risk is accepted, not blocking. The offer
  itself is non-secret, in-memory session state (the same idiom as the compromise-mode
  report card above) — it gates nothing cryptographic and is gone after a relaunch or an
  explicit dismiss, at which point the donor's master password is simply, silently, still
  alive, exactly as before this leg. Full severing is also always reachable directly
  (`changeMasterPassword` from the rotation section) — or, for the suspected-compromise
  case, a full compromise-mode rotation — without ever seeing the offer card.

**The admin key — break-glass / multi-vault.** The admin key (a symmetric `GFADMIN-…` secret;
an older X25519 key keeps working until replaced or removed) is the intended path for
opening every vault at once (multi-vault automation, operator break-glass). Handing the admin
key over an automation tool argument is the supported admin-automation unlock, though
keep it out of any config file that is committed, synced or shared, because the key opens every vault.
It is also the only per-op route
that reaches jar vaults created after setup.

**Under a quantum assumption.** The vault's root key (the MRK) is wrapped in `manager.json` under
the master password, the recovery key and, if one exists, an admin lock. Everything symmetric
(AES-256-GCM, scrypt, HKDF-SHA256) keeps its security against a quantum computer at a
halved key strength that remains out of reach. The one **asymmetric** piece was the old admin
lock: X25519 (a public key stored in `manager.json` and in any backup exported while it
existed) lets an attacker with a quantum computer **derive the private key from the stored public
key**, and through it the MRK and every vault. That is the only lock this applies to. A `GFADMIN-`
admin key is a random 256-bit secret with no public half, so it is not affected, and nothing in
this version writes an X25519 lock (`test/unit/no-x25519-writer-invariant.test.js`). An old lock
still on disk keeps working until replaced or removed.

*What the operator sees.* While a retired lock remains, the toolbar vault indicator shows a
warning dot (bottom-right; both lock states) with the accessible note "Admin key uses retired
encryption" and a tooltip to match; its right-click menu leads with that note and a **Review
admin key…** entry, which opens the vault page in either lock state. On the page, Settings ->
Master-key management shows the admin key's status ("No admin key.", "Admin key set." or the
retired-encryption warning), the kebab offers **Create admin key** or **Replace admin key**, and **Remove admin
key** appears whenever any admin key exists. A locked page shows the warning line too ("Unlock to replace or remove
it."), with no actions, because Replace and Remove need the vault unlocked. Replace and Remove each re-confirm the master
password on the secure prompt and refresh every window's indicator and page immediately.

#### Backups made before this version

A backup exported by an earlier version carries the X25519 lock for as long as the file exists, **on the
same root key**. Replacing the admin key in the live profile does not help those files: they hold a lock
on the *old* root key, which only a root-key rotation replaces. To retire them:

1. Use **Rotate Everything…** (vault page, Master-key management) to make a new root key.
2. Export a fresh backup (this version's exports carry no admin lock of any kind).
3. Delete the older backups.

Backups exported from this version on never contain an admin lock; restoring any backup, old or new,
writes none into the live profile, so you create a new admin key after a restore.

**Burner / internal exclusion.** Burner jars and the internal `goldfinch://` session are
never vault-bearing — there is no vault to unlock, fill, or export for them.

**Per-op whole-vault decrypt (an accepted, documented characteristic).** Each vault operation
decrypts the **whole** vault document (the entire item array), not a single item — `items` is
one AES-256-GCM blob per vault. This is an accepted design property, not a defect: vault sizes
are bounded (a personal credential set), the plaintext exists only transiently in the main
process, and it is not persisted. It is called out here so it is a recorded, deliberate trade
rather than an undocumented owe carried forward from F1/F3.


# CLAUDE.md reference: password vault rules (carried over)

> Carried over verbatim from CLAUDE.md (Mission 27 Flight 2 leg 03). CLAUDE.md keeps the rules and the pin names; this is the full text.

## Password vault

Encrypted per-jar + global vaults: `.gfvault` files + `manager.json` under `userData/vaults/` (not `app.db`), `node:crypto` only. **Full reference: `docs/vault.md`.** Code: `src/main/vault/`, `src/shared/vault-*` (`vault-item-schema.js` is the secret/non-secret SSOT), `vault-controller.js` (chrome), `pages/vault*.js`.

- **Version and id are explicit (Mission 23 F2 leg `vault-binding`)**: no vault-crypto call relies on a default version or vault id (`encryptItems`/`decryptItems`/`serializeVault`/`itemsAad`/`mrkEnvelopeAad` and the six manager envelopes take them; a source scan in `vault-binding.test.js` pins the argument counts); the access-envelope AAD is pinned at 1 (`ACCESS_ENVELOPE_AAD_VERSION`). A file's own `vaultId` is checked in `_readVault` as a diagnostic only (version 1: logged once, still opens; later versions: `VaultWrongVaultError`), and is never what chooses a slot read's decrypt id (source-scan pinned).
- **Vault file version 2 (Mission 23 F2 leg `vault-format-v2`)**: `READABLE_VAULT_VERSIONS = {1, 2}` (permanent), `WRITE_VAULT_VERSION = 2`. New files (setup, a jar's first write, import, restore, adopt, compromise rotation) are version 2: items AAD `gfvault/items/2/<id>`, key envelope AAD `gfvault/mrk-env/v2/<id>`, access-envelope AAD still pinned at the version-1 string. `<id>` is the SLOT's id, never the file's field; a writer that rewrites an existing document KEEPS its version (a mixed v1/v2 profile is normal and tested: what a skipped upgrade leaves). Bundles: a document in a single-vault bundle (bundle v1) is bound to `sourceVaultId` (must equal its field for v2: a `VaultFormatError` before any secret), one in a profile bundle (bundle v2) to its entry handle; `normalizeRestoreBundle` carries `bindId` per entry (the synthetic single-vault handle is NOT the binding id). `exportProfile` REBUILDS every entry as v2 bound to its handle under a fresh key and carries NO access envelopes. No bundle version change; an older build refuses a v2 file or a bundle holding one loudly. Version-1 test inputs come from the independent raw-`node:crypto` oracle `test/helpers/vault-oracle.js`; the one committed fixture is the hand-pinned known-answer vector in `test/unit/vault-v1-vector.test.js`.
- **Vault upgrade (Mission 23 F2 leg `vault-upgrade`)**: `_installMrk` — the one point every master-key unlock, compromise rotation's final install and adopt pass — calls `_upgradeVaultFiles()` AFTER the new key cache and BEFORE `_touch()`/`onUnlock`; it is SYNCHRONOUS (no `await`, source-scan pinned) and never throws (one `try`; logged once per id per process, reason codes and ids only). Pure builder `vault-upgrade.js` (`buildUpgrade`, `verifyDocument`, no I/O); every registered id's version-1 file whose name is EXACTLY `<id>.gfvault` becomes version 2, bound to its slot, access envelopes verbatim and in order, in ONE journalled transaction, verified three times with the id from three sources (builder / the journal member's FINAL FILE NAME on the staged bytes / the registry through `_readVault` after commit) and undone by a second transaction if the third fails — **a stray vault file is never bound or deleted** (logged once). No persistent backup (a kept version-1 copy retains revoked access envelopes). Skipped (corrupt, wrong key, missing, read-only dir, journal present, re-key gate up — silently) stays version 1 and is retried at the next unlock; after any failure no journal remains (it would block compromise rotation). The limit: an old version-1 copy placed in another slot is opened and upgraded THERE. Automation-only paths never upgrade. Reference: `docs/vault.md` → *The upgrade*.
- **What locks it (Mission 23 F2 leg `vault-lifecycle`)**: every trigger calls the store's single `lockNow()`. Idle (`autoLockMs()`, wall-clock stamp, `idleMs()`); `powerMonitor` `suspend` / `lock-screen` / `user-did-resign-active` / `shutdown`, and `resume` / `unlock-screen` when the idle limit passed while asleep (`vault/power-lock.js`, Electron-free, registered once after `app.ready` through `startVaultPowerLock`; **no screen-lock event on Linux** — only suspend); and quit (`lockVaultForQuit` in `before-quit`, own `try`, BEFORE `getMcpServer()?.stop()` — `app.exit()`/signals skip it). **`before-quit` order: secret-clipboard flush FIRST (own `try`), then the session-snapshot/history steps, the quit lock, the MCP stop.** The fresh-adopt key-surfacing window defers a power lock like the idle timer, and the store honours a deferred power LOCK event the moment the suspension ends (`deferPowerLock` → `setAutoLockSuspended(false)`). The code widget's `internal-vault-totp-code` reads with `{ touch: false }` (`revealItem` and the metadata projection) so a code display never holds the vault open. `onLock` also calls `documentMarks.clearGrants()` — a lock voids every reveal-gate per-item grant. Re-keying on access-key revoke / master change is NOT done (accepted; compromise rotation is the remedy).
- **Clipboard and file modes (Mission 23 F2 leg `clipboard-and-file-modes`)**: every secret clipboard write goes through `secret-clipboard.js` (`write(text, {secret})`, `flush()`; clears after 20 s and in `before-quit` — the quit flush is best effort: started at quit, and if the read does not complete before exit nothing is cleared; ONLY if the clipboard still holds exactly that text, skipping — never clearing blind — when the read throws). **Electron 45's `clipboard.readText()`/`writeText()` are PROMISES** (the pre-leg inline clear compared the promise to the string and never fired): await them. The sheet's `menu-overlay:copy-text` is always a secret write (its `SHEET_MENU_TYPES` row is pinned to the three key-display cards); the automation page's show-once key copy goes straight to the bridge with `{ secret: true }`; a source scan fails on any raw `clipboard.writeText(`/`write(`/`clear(` in `src/main/**`. Limits: clipboard managers, Windows clipboard history, the cloud clipboard and the WSLg bridge are outside reach; no flush on a crash/kill. Files: `file-modes.js` (Electron-free, best-effort, logged once) — vault files/manager/journal/staging via `writeFileAtomic` `0600`, the vaults dir `0700`, bundle exports `0600` (an overwritten file is `chmod`ed after), `app.db`/`history.db` pre-created `0600` before `DatabaseSync` opens (sidecars inherit), the crash log `0600`; existing files tightened once at open. Chromium's own profile files are out of scope.

- **The vault admin key has two kinds (Mission 25 F1).** A `GFADMIN-` secret (random 256-bit, symmetric: HKDF-wrapped into `mrk.adminSecret`, no public half; minted only by `rotateAdminKey`, shown once) and the **retired legacy X25519 pair** (`mrk.admin` + the plaintext `adminPublicKeyB64`; **read-only**: it still opens until Replace or Remove deletes it, but **no code writes X25519** — `test/unit/no-x25519-writer-invariant.test.js`, source-scan pinned, neuter-verified). `store.adminLockState()` (`none | retired | current | both`, never throws) is the one reader of which kind is on disk; both exports omit every admin field and every restore ignores them, so a backup never carries an admin lock. **`retiredAdminLock`** (`adminLockState()` is `retired` or `both`, false when not set up or unreadable) rides **`vault-lock-state`** (`computeVaultLockState()` in `vault-wiring.js`; `vault-lock-state-get` too) and is NOT sent to guests (`vault-lock-changed` stays `{ unlocked }`). It drives the indicator's warning dot (`#vault-indicator.vault-retired-lock::before`, sibling `.sr-only` `#vault-indicator-note`, "Review admin key…" in the right-click menu) and `internal-vault-state.adminLock` drives the vault page's admin-key status line. **Replace** (`menu-overlay:vault-rotate-admin`) and **Remove** (`menu-overlay:vault-remove-admin`, `vault-stepup` mode `remove-admin`; page trigger `internal-vault-request-remove-admin`) each **broadcast the lock state after the write and before the sheet closes**; every other write that changes the admin state (setup, compromise rotation, adopt, restore) reaches the same broadcast through `onUnlock` or its own delegate. The step-up sheet's mode set is closed: an unknown mode or a non-object model is `'refused'` (disabled, nothing invoked) and can no longer mint. The one-time display's payload field is `adminKey`. Backups made before this version carry the lock on the same root key (only **Rotate Everything…** replaces it): `docs/vault.md` -> *Under a quantum assumption*.
- **Fill trust boundary.** No master-equivalent secret enters the vault PAGE DOM; entry/display go through the chrome-owned sheet over a **dual-zeroized Buffer channel** (`Uint8Array`, never a JS string); one-time key displays are dismiss-locked.
- **Raising the picker (Mission 23 Flight 1 `vault-fill-trust`): main witnesses the click, the page-side message is a hint.** The icon's page-world `isTrusted` check is gone (`contextIsolation:false` makes it spoofable, and a page holding the preload's IPC object — measured on 44.10.0, not reached by the known probe on 45.3.2, not proven closed — can send the gesture itself). Each TAB web guest (not popups, not internal tabs) has one `input-event` listener in `wireTabViewEvents` feeding `vault/gesture-witness.js` (last real left press / left release / right press per tab; `before-mouse-event` is preventable — never use it) **and ignoring input while automation is injecting into that tab** (`automation/injected-input.js`, Mission 23 Flight 2 `automation-input`: an MCP `click` is `sendInputEvent` and reaches `input-event` exactly like a physical one, so the engine's `input.js` `withInjection` raises a per-tab count around every injection; the listener skips unless `isOperatorInput(injectedInput, wcId)` (true only when the store answers exactly `false`; a throwing or malformed store is not the operator's) at EVERY tier, with a 50 ms trailing allowance — an automation click on the icon is `refused reason=no-real-input`, the accept path is `[by-eye]`; "ignore", not "clear", so an earlier real click stays on record). `guest-vault-gesture` / `guest-vault-icon-menu` are `activeOnly` and admitted by the pure `vault/gesture-verifier.js` in order: committed origin (`vault/committed-origin.js`, a derived read of `getURL()` — http(s) tuple only) → real release within 2 s with its press before it (right PRESS for the menu) → box of four finite numbers ≤ 4× the icon → scaled by the LIVE zoom with 2 px tolerance contains press AND release → 1 s rate; acceptance consumes the click, refusal consumes nothing. **The icon box is page-supplied — a stated, accepted residual** (a page can claim a box around a real click the operator made on it; it cannot raise the sheet with no click, from a background tab, or twice per click); the picker's own controls are the defence. Acceptance mints a **per-open picker context** (`vault/picker-context.js`, hung off the vault-human object beside the capture drops; id + tab + committed origin + cert-override flag); the `vault-gesture` push carries `contextId`, `destination` (`shared/vault-destination.js`) and `certificate`, the chrome carries them through EVERY `pendingVaultFlow` hop, and `vault-reachable-items` / `vault-fill-human` / `vault-fill-generated` refuse without the live id; a fill of EVERY type needs the tab still at the context's origin. A context survives a vault lock; it is dropped by a fill that used it, `did-navigate` (not in-page), `onTabLeftFront`'s sites, window close, a dismissed `vault-picker`/`vault-unlock` sheet (`vault/picker-dismissal.js`, explicit allowlists) and the shared 120 s limit (`shared/vault-picker-limits.js`, also the guest's fill-target lifetime). Human fills are marked `{ human: true }` by main and have NO first-form fallback (`requireOrdinal`); automation's fill is unmarked and unchanged. Full reference: `docs/vault.md` → *The fill trust boundary*; trace lines and the icon-under-automation recipe: `docs/dev-testing.md`.
- **Automation is fill-only and login-only** (`vaultUnlock/List/Totp/Fill/AnswerAuth`): a password is never returned; card/identity are excluded structurally by `item.type !== 'login'` filters in `vault-context.js`; audit logs origin + unlock count, never a secret; the operator's lock zeroizes every MCP session's vault keys (`onLock` → `zeroizeAllVaultSessions`). Browser CSV import has no automation-reachable initiator (native dialog), holds its payload main-side, and awaits a main-side native confirm BEFORE `pending.take()`.
- **Card/identity fill is not origin-MATCHED** (they belong to the operator, not a site — but it still needs the picker context's committed origin to equal the tab's at fill time, and on a site not in the item's `confirmedOrigins` it asks ONCE first: main answers `confirm-needed` and records the pick as pending on the context, the chrome reopens the picker as a confirmation view, and only that view's Fill sends the explicit `confirm: true`, which main honours only for the pending item — a plain re-pick, e.g. after a lock, asks again; the origin is then recorded by a gated store op that leaves `updatedAt` alone, the editor save carries the stored list over whatever the page sends, cross-vault copy strips it, bundle-merge equality ignores it, a card update that changes the number clears it; `docs/vault.md` *The picker's controls*), and the fill branch is chosen by the STORED item's own `type`, never by anything the page/chrome sends. Card capture adds a 12–19 digit Luhn gate; identity admissibility needs a scope anchor (postal role AND non-postal role in one form; bare `address` never admissible); the two vocabulary tables (`AUTOCOMPLETE_ROLES` hyphenated vs `ROLE_ALTERNATIVES` hyphen-free) must NOT be consolidated. Precedence login > card > identity. ONE identity profile per vault at EVERY write path. **Adding an item type means editing four sources in parallel**: `SCHEMA`, `vault-store.js` `ITEM_TYPES`, `vault-editor-model.js`, `vault.js` `ITEM_SUBSECTIONS`.
- **Save moment: read at gesture, release at settle — never read at settle.** A trusted click/Enter (`isCaptureGesture`) snapshots the isolated world's entries same-process and HOLDS them main-side; `did-navigate`/field-detach only RELEASES (the old isolated world is gone by `did-navigate`). Held records are per (tab, family); TTL is always a drop; family dispatch goes through `dispatchByFamily` (unknown kind → `FAMILY_REFUSED`, never a login fallback); the chrome presents offers ONE AT A TIME in the corner **save prompt** (Sortie 06: its own per-window view, never the sheet; the chrome queue owns deferral, main answers `save-prompt:open` with `sheet-open`/`fullscreen`/`not-active` instead of queueing, and the per-reason effects — dismiss the shown capture, advance, drop that tab's queue, clear the queue — live in the ONE pure `src/shared/save-prompt-close-effects.js` table; an unknown reason is `dismissed`, never "keep pending"). Offers are tab-bound (main sends only for the window's ACTIVE tab; a tab switch/hide/close/move, fullscreen enter or lock drops the capture), the 10 s timer is main-owned with four pause inputs, and `save-prompt:save` carries four guards (sender, token, kind, business gate incl. `captureTabOf`). A LOCKED-vault offer shows the same prompt ("Unlock & save"): its only write is **consent-gated** — `save-prompt:consent` (same four guards) stashes `rec.consent` from the record, the chrome then raises the unlock sheet, and the sender- and active-tab-gated `vault-capture-finalize` writes ONLY a plain login/card `save` matching the consented offer (updates, identity and downgrades re-ask); `captureSave(` call sites are source-scan allowlisted. Details: `docs/vault.md` → *The save prompt*.
- **The isolated world is the read substrate and carries no policy.** Web guests run `contextIsolation:false`, so a page can spoof `isTrusted`/`.target`/`.value` accessors; only an isolated world is immune (`vault-entry-observer.js`; `vault-entry-tracker.js` is the main-world policy half). Fills run IN the isolated world with an integer ORDINAL. **Provenance is value-bound, never a sticky flag**, and TTL-bounded. `usernameDetected` rides the capture IPC so an unprovenanced username can't match a null-username item (`applyUsernameDowngrade`). The plan-and-send (`onCaptureGesture`/`planCaptures`) still runs in the main world, so a page can choose what its own save prompt offers (accepted, Mission 23 finding 14b; see `docs/vault.md`).
- **⚠ Observer build**: `scripts/build-preload.mjs` bundles the observer require-free into a generated (gitignored) constant. **A throw inside an isolated-world script RESOLVES `undefined` rather than rejecting** — the build wraps in its own try/catch/return and `ensureInstalled()` asserts `result.installed === true`.
- **Password roles / rotation / generate** (`password-field-roles.js`, `password-policy.js`, `vault-capture-plan.js`): a classified scope captures the `new` value only when a present `confirm` is provenanced and byte-equal; ambiguity is a missed capture, never a wrong value. Rotation matches a provenanced `currentPassword` against stored passwords and must REASSIGN `rec.username` (else an update blanks it). **Generation: the chrome NEVER holds a password** — main re-sanitizes the page-influenced constraints, generates, and delivers over `vault-fill-generated` (human deps only, never MCP); page `pattern`s are tested only in the isolated world; `fillGeneratedForm` has NO first-field fallback on a stale ordinal.
- **Cross-vault copy** (`VaultStore.copyItem`, `internal-vault-item-copy`; `docs/vault.md` "Copying an item to another vault") is a main-side two-call protocol: the page sends ids + resolution only, and `needs-resolution` carries `metadataOf`-whitelisted metadata. A stale commit (`matchId !== matchIds[0]` or resolution ∉ the current `allowed`) never writes — it re-answers `needs-resolution` — and Skip never writes. The vault page's `renderEpoch` guards async modal continuations, because `closeActivePageModal` skips `onCancel`.

