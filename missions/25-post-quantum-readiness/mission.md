# Mission: Post-Quantum Readiness

**Status**: completed

## Outcome

Nothing the vault writes from now on depends on cryptography that a future quantum
computer, or a classical advance against elliptic curves, could break. The old public-key lock
on existing profiles stays only as long as the operator keeps it. Admin keys they already hold
keep working until they replace or remove them, and the vault indicator shows them while any
such lock remains. The browser's own post-quantum posture (TLS key exchange, certificate trust) is
measured on the shipping Electron version and re-checked on every Electron upgrade, rather
than assumed.

## Context

**What happened (as researched 2026-12-05; nothing public shows RSA or ECC broken):**

- **2026-11-30**: Anthropic published four papers giving a *quantum*, asymptotic attack on
  module lattices, the maths behind ML-KEM and ML-DSA. Trail of Bits: it does "not affect
  RSA, elliptic curves, symmetric encryption, hashing", is not practical at standardized
  parameter sizes, and calls for "no immediate action" for ML-KEM/ML-DSA deployments, while
  long-term confidence in structured lattices is lower.
- **2026-12-02**: the NSA, CISA and the Office of the National Cyber Director said AI
  companies privately disclosed discoveries that "impact the security of some cryptographic
  systems currently in use". The agencies said these are not an immediate, widespread threat,
  and did not name the algorithms. The accompanying guidance (read secondhand, not from the
  primary PDF) tells operators to find and retire methods not approved for government use,
  reportedly including elliptic curves other than P-384/P-521 (which covers X25519) and EdDSA.
  It suggests RSA-3072 as a stopgap and points to NIST's post-quantum standards. Commentators
  disagree on whether 256-bit curves are weakened. The agencies quote harvest-now-decrypt-later
  collection as the reason to move.
- **2026-12-03**: Chrome announced it will stop trusting ECDSA P-256 *certificate-authority*
  keys from 2027-03-15 (Chrome 164+). Reported by many secondary sources; the primary Chrome
  post was not read.

**Goldfinch's exposure (audited 2026-12-05):**

- **The vault's admin lock is the one real exposure.** The Manager Root Key (MRK), which
  unwraps every vault key, is wrapped three ways in `manager.json`: master password (scrypt),
  recovery key (HKDF) and admin key (**X25519** ECDH then HKDF; `sealToAdmin`,
  `src/main/vault/vault-crypto.js:531`).
  - `setup()` mints and seals an admin keypair on EVERY new profile
    (`src/main/vault/vault-store.js:1597`, `:1611`) and the app discards the private key
    (`src/main/register-overlay-ipc.js:307-313`: the setup handler sends only
    `recoveryKeyDisplay` to the chrome; `docs/vault.md` ~1612-1617).
    So most profiles carry an X25519 lock nobody can use, and its public key is stored next to
    it in plain text.
  - `rotateAdminKey` (`vault-store.js:2067`, `:2073`) mints a real one. The operator has
    minted admin keys and uses them for admin automation (`vaultUnlock` → `openAllWithAdminKey`).
  - The lock and `adminPublicKeyB64` also travel in **every exported profile backup**
    (bundle layout `vault-store.js:116`; copied verbatim by `exportBundle` ~2486-2501 and
    ~2668-2670; carried through restore by `normalizeRestoreBundle` ~856 and adopt ~898).
  - **Nothing records whether a lock came from `setup()` or from the operator.** Both write
    the same `mrk.admin` and `adminPublicKeyB64` pair (validated ~1211-1225), so the app cannot
    tell an orphaned lock from a live one. A no-admin manager is already a valid state
    (`vault-store.js:89`; `unlockWithAdmin` throws `no admin key provisioned` ~1700).
  - X25519's weakness is that the private key can be derived from the public key. Anyone who
    holds a `manager.json` or a backup can, if X25519 falls, open the MRK and every vault
    without the master password. Rotating the admin key re-seals the SAME MRK, so it does not
    protect earlier backups; only a compromise rotation (new MRK) does.
  - `docs/vault.md`'s threat model ("only the admin public key is plaintext… a stolen profile
    yields nothing") is false under that assumption.
- **No other public-key cryptography exists in `src/`**: `generateKeyPair`, `createSign`,
  `createVerify`, `createECDH`, `diffieHellman`, `createPublicKey`/`createPrivateKey`, X25519,
  Ed25519 and ECDSA appear only in `vault-crypto.js` (Architect grep, 2026-12-05).
- **Everything else in the vault is quantum-safe**: AES-256-GCM, scrypt, HKDF-SHA256, the TOTP
  HMAC and the per-jar access-key envelopes (HKDF). Automation keys are random bearer secrets
  stored as SHA-256 hashes, and the automation server is loopback-only.
- **Browsing is Chromium's.** TLS key exchange and certificate verification are BoringSSL and
  Chromium's verifier inside Electron 45.4.1. Chrome negotiates hybrid X25519MLKEM768 by
  default, but whether this Electron build does has not been measured. Whether Chrome
  Root Store constraints such as the P-256 CA distrust ever reach Electron is unknown.
- **Release trust** depends on others: the installers are not code-signed (`package.json`
  has no Windows signing certificate, and the macOS identity is `null`), so authenticity rests
  on the GitHub attestation (Sigstore, ECDSA P-256) and GitHub's TLS. This is recorded under
  Known Issues; no flight.

**Operator rulings (interview, 2026-12-05):**

1. **An admin key already minted keeps working until the operator replaces it.** No forced
   breakage on upgrade.
2. **A warning dot on the vault indicator** stays lit while any retired public-key lock
   remains, until it has been rotated.
3. The dot covers **the admin lock only**. Backups exported before the change are covered by
   documentation and release notes, not by the dot.
4. **TLS is in scope as measurement plus a standing check**: no code change is expected
   unless the measurement finds one.
5. **Release trust is a known issue/watch item**, not a flight.
6. No alignment flight.
7. **"Remove admin key" is a new action behind the master password.** It removes any admin
   lock, old or new, whether setup made it or the operator minted it, and is the path for a
   lost key. **`setup()` stops minting an admin key**, so a new profile has none until the
   operator mints one.
8. ~~Backups stay faithful copies.~~ **Superseded 2026-12-05 at Flight 1 planning:** ruling 8
   rested on the claim that restoring a backup gives back its admin key, and that claim was
   wrong. No restore or import path opens a backup's admin lock. A fresh restore rebuilds
   the manager with no admin fields (`_adoptManagerCore`, `vault-store.js` ~2707-2720), and a
   merge never reads them. **New ruling: backups exported from the new build carry no admin
   lock at all**, whether or not the operator has replaced the local one. Restore behaves
   exactly as before.
9. **An older build ignores the new admin slot** (Flight 1 planning, 2026-12-05). Today's
   validators keep unknown `mrk.*` keys without reading them (`_readManager` returns the
   document unchanged, `vault-store.js` ~1228). So on a downgrade the vault still opens
   with the master password or recovery key, and only admin automation fails with
   `no admin key provisioned`. An older build's compromise rotation or adopt drops the slot,
   which is the safe direction. The manager document version does not change. A loud
   refusal would need per-envelope versions, because the recovery envelope cannot be
   re-wrapped without the operator's recovery key; that was judged not worth the risk to
   every unlock path.

## Success Criteria

- [x] **No newly written vault data depends on public-key cryptography.** A profile set up
  after the change, an admin key minted after it, and every backup exported by the new build
  carry no elliptic-curve or other public-key lock on the root key. *(Unit-test and
  file-inspection verifiable.)*
- [x] **An admin key minted before the change keeps unlocking every vault through admin
  automation** until the operator replaces it, and stops working once replaced. *(Behavior-test
  backed: real dev launch, admin key session.)*
- [x] **A replacement admin key unlocks every vault through admin automation**, including a jar
  vault created after it was minted. *(Behavior-test backed.)*
- [x] **While a retired public-key lock remains, the vault indicator shows a warning dot** with
  an accessible description, and its menu tells the operator what to do. The dot clears without
  a restart once the lock is gone, whichever path removes it: replace, remove, compromise
  rotation or restore. *(Dot: behavior-test backed through the chrome DOM. Menu text:
  `[by-eye]`, because the sheet is unobservable.)*
- [x] **The operator can clear the warning without being forced to hold an admin key** they
  don't want. The app cannot tell a setup-made lock from an operator-minted one, so the path
  must work for any old lock and sit behind the master password. *(Behavior-test backed.)*
- [x] **Backups keep restoring.** A backup exported before the change still restores on the new
  build, and a backup exported after it restores and carries no public-key lock. *(Unit-test
  verifiable, with a known-answer fixture of the pre-change format.)*
- [x] **The vault documentation tells the truth under a quantum assumption.** _(Docs done in Flight 1; the release-note half shipped in `docs/releases/v0.20.0.md`, ticked at the mission debrief, 2026-12-19.)_ The threat model
  names which secrets would fall and which would not, and says what an operator holding
  pre-change backups must do (compromise rotation, then delete the old backups). The release
  notes for the shipping version carry the same instruction.
- [ ] **The browser's post-quantum posture is measured and recorded** _(Flight 2: key exchange measured and recorded, hybrid `X25519MLKEM768` everywhere including a burner tab and a packaged build. Root-store inheritance is **partial**: static evidence only, with no live differential below Chromium 164. The P-256 step of `tls-pq-posture` becomes the answer at Chromium 164 or later. The re-runnable check and the Electron-upgrade rule exist. Left open until the root-store half is measured. Mission closed with this criterion open by operator ruling at the mission debrief (2026-12-19); the re-test is tracked as squawk 0250, deferred to Chromium 164 on or after 2027-03-15.)_ on the shipping Electron
  version: whether TLS key exchange is post-quantum hybrid, and whether Chrome's root-store
  constraints (the P-256 CA distrust) are inherited. A re-runnable check exists, and the
  Electron-upgrade rule says to re-run it. *(Behavior-test backed; needs network.)*

## Stakeholders

- **The operator (the only human user)** holds admin keys in automation config, keeps vault
  backups, and wants no surprise breakage.
- **Admin automation clients** (MCP configs holding a standing admin key) must keep working
  through the transition.
- **Future flights and Electron bumps** inherit the standing TLS check.

## Constraints

- **Vault crypto stays `node:crypto`-only, with no new runtime dependency.** The replacement
  must not need ML-KEM or any other public-key primitive. ML-KEM availability under Electron's
  BoringSSL-backed `node:crypto` is unverified, and the 2026-11-30 results lower confidence in
  lattice KEMs.
- **Readable formats are permanent.** Every manager, vault and bundle version the current build
  reads stays readable (`READABLE_VAULT_VERSIONS` precedent). Vault stores load loudly and are
  never quarantined. An older build refuses a newer *version* loudly. The one stated exception
  is ruling 9: the new admin slot is additive, an older build ignores it, and the manager
  version does not change.
- **No forced breakage**: an existing admin key works until the operator replaces it (ruling 1).
- **Existing vault invariants hold**: version and vault id explicit on every crypto call
  (`vault-binding.test.js`); the upgrade path is synchronous, journalled and never throws
  (`_installMrk` → `_upgradeVaultFiles` precedent); minting stays behind master-password
  step-up and the reveal gate (`automation:admin-key-mint`); one-time key display stays on the
  dismiss-locked sheet; secret clipboard writes go through `secret-clipboard.js`.
- **Chrome budget**: `renderer.js` is at its line budget with zero headroom (1448). The dot
  lives with the vault indicator (`vault-indicator-model.js` / `vault-controller.js`), following
  the kebab update dot's pattern (`aria-describedby` sibling, class-qualified `::after`).
  Today `buildVaultIndicatorModel` takes `{setUp, unlocked, automationHeld}` and
  `vault-lock-state` carries `{setUp, unlocked}`. The new state rides that push (main-computed,
  re-broadcast after every manager write) and is not a new channel wired through `renderer.js`.
- **TLS is measured, not patched**: no `enable-features`/`disable-features` change unless the
  measurement shows one is needed, and then only through the single composed
  `appendSwitch('enable-features'` site (`third-party-cookie-startup-order.test.js`).
- Snapshot baselines are never committed (user-global rule).

## Environment Requirements

- Local toolchain: Node ≥ 22, Electron 45.4.1, `npm test` / `typecheck` / `lint` / `format:check`.
- `npm run dev:automation` with `GOLDFINCH_AUTOMATION_ADMIN=1` and
  `GOLDFINCH_AUTOMATION_DEV_MINT=1` for behavior tests, with env-key scripts and never the
  registered `goldfinch-dev` server. Live runs with an admin session raise real native
  reveal-gate dialogs (see CLAUDE.md).
- Network access for the TLS measurement (a public endpoint that reports the negotiated key
  exchange, and a test site chaining to a P-256 CA).
- A pre-change profile and backup as fixtures, generated by the current build or by the
  raw-`node:crypto` oracle (`test/helpers/vault-oracle.js`).

## Open Questions

- What is the replacement admin secret's format and display (length, base32 grouping like the
  recovery key?), and how does admin `vaultUnlock` tell an old X25519 key from a new one
  during the transition (an unambiguous prefix or length)? `openAllWithAdminKey` (~4517) and
  `vault-context.js:319` assume a PKCS8 key, and the per-op rotation re-check keys on
  `adminPublicKeyB64` (`getAdminPublicKey` ~4497), so it needs a symmetric analogue.
- The new secret cannot live in `mrk.admin` (validated as X25519, paired with
  `adminPublicKeyB64`). Does a new slot need a manager and bundle version bump so an older
  build refuses loudly rather than reporting "no admin key"? First verify what today's manager
  and bundle validators do with an unknown `mrk.*` key.
- When a pre-change backup carrying an X25519 lock is restored, is the lock kept (dot lights)
  or dropped?
- Where exactly does the dot sit relative to the vault indicator's locked, unlocked and
  automation-held states, and what is its accessible description?
- Does Electron 45.4.1 negotiate X25519MLKEM768 by default, and does it apply Chrome Root Store
  constraints at all? _(Flight 2: yes to the first; the second is statically likely but unmeasured until Chromium 164. See `docs/post-quantum.md`.)_
- The NSA guidance's exact algorithm list (primary PDF not read). The app itself uses no
  other public-key crypto (closed above), so this only matters for Flight 2's TLS findings.

## Known Issues

- [ ] **Release trust rests on others' signatures**: installers are not code-signed, and
  provenance is a Sigstore attestation (ECDSA P-256) over GitHub TLS. Watch item: follow
  GitHub/Sigstore's post-quantum plans; record in `docs/RELEASING.md` (recorded by Flight 2: *Release trust under a quantum assumption (watch item)*). — discovered at planning,
  affects release distribution.
- [ ] **Backups exported before the change stay exposed** under a quantum assumption, whatever
  this mission ships. Backups exported by the new build are clean (ruling 8 as superseded). Remedy: compromise rotation, then delete old backups. Covered by docs and
  release notes, not the dot (ruling 3). — discovered at planning, affects every operator with
  existing backups.

## Flights

> **Note:** These are tentative suggestions, not commitments. Flights are planned and created one at a time as work progresses. This list will evolve based on discoveries during implementation.

- [x] Flight 1: **Retire the vault's public-key lock.** Quantum-safe admin secret; old admin
  keys keep working until replaced; `setup()` and export stop producing X25519 locks; restore
  of old backups; warning dot and menu note on the vault indicator; threat model, docs and
  release-note text.
- [x] Flight 2: **Measure the browser's post-quantum posture.** TLS key exchange and
  certificate-trust inheritance on Electron 45.4.1, results recorded, a re-runnable behavior
  spec, and the Electron-upgrade rule extended to re-run it.
