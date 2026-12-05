# Leg: retired-lock-warning

**Status**: completed
**Flight**: [Retire the Vault's Public-Key Lock](../flight.md)

## Objective

Make the transition visible and operable:

- a main-computed retired-lock flag on the vault lock-state push;
- the warning dot, its accessible note and a menu entry on the vault indicator;
- the vault page's admin-key status, plus Replace and Remove reachable through the step-up sheet, each
  broadcasting the new state;
- the new key's one-time display;
- the threat-model and backup documentation, CLAUDE.md, and the final release-note text;
- a finalized and passing `vault-admin-key-transition` behavior spec.

## Context

**Flight DDs this leg implements:**
- DD3 UI half: Remove wiring, the step-up mode, Replace's labels and sheet copy, the broadcasts, and the
  `adminPrivateKey` payload rename;
- DD7 entire, except `adminProvisioned`'s derivation (moved to leg 1, AC20);
- DD9's threat-model, backup and CLAUDE.md parts, plus the final release-note text;
- DD10 contracts.

**Depends on leg 1** for these store methods and names:
- `adminLockState()` (`'none' | 'retired' | 'current' | 'both'`, never throws);
- `removeAdminKey({ masterPassword })`;
- `rotateAdminKey` → `{ adminKey }`;
- the `GFADMIN-` key format;
- `main.js` `vaultRotateAdminKey` → `{ ok, adminKey }`;
- the test oracle in `test/helpers/` for a retired-lock profile.

Re-read the flight log's leg 1 entry for the names as built before starting. If any differ, use the
built names and record the difference.

> **Developer design review: approve with changes (2026-12-05). Incorporated:**
> - `#vault-indicator-note` reaches the controller through the `els` map (`chrome/context.js`), not
>   `renderer.js` (AC5).
> - The locked vault page shows the retired notice too, so "Review admin key…" never lands on a page
>   without it (AC11). This decides the design question the review raised, within DD7: the entry
>   still opens the page in both states.
> - Scenario tests go through the real push callback, dispatch switch and handlers (AC2, AC5, AC7).
> - The refused step-up mode is explicit, and Enter cannot mint (AC8).
> - The `adminPrivateKey` occurrence list is complete (AC10).
> - The page strings come from a pure model function (AC11).
> - The fixture names its jar and the jar store mints the id, and the profile path is fixed (AC12).
> - `adminProvisioned` is kept, derived in the model.
>
> **Second pass: approve with changes (same day). Incorporated:**
> - The step-up mode is applied by one function called from both `renderStepup` and `onOpen`, because
>   `onOpen` clears the error (AC8).
> - Every mode explicitly re-enables the sheet, so a refused sheet does not stay dead after a valid replace
>   (AC8).
> - `rotate-admin`'s copy is neutral, because the same mode both creates and replaces (AC8).
> - `adminLock` is added to all three view literals in `selectVaultView`, and the `adminProvisioned`
>   fallback is stated (AC3, AC11).
> - The locked status line's position is exact (AC11).
> - The fixture's store order is spelled out (AC12).
> - The a11y run recipe is concrete (AC16).
> - The `openAdminSeal` rename covers ~585, and the grep is widened (AC10).

**Shared-mechanism effect to keep (not a bug).** The vault page re-renders on every `vault-lock-state` push
and, on every push, runs `closeActivePageModal()` (`pages/vault.js` ~2028-2035). New broadcasts after
Replace and Remove therefore close any page modal open in any window. That is the same thing every existing
broadcast does, and it is accepted.

## Inputs

- Leg 1 landed (uncommitted) on `flight/01-retire-vault-public-key-lock`.

**Lock state**
- `vault-wiring.js` `computeVaultLockState()` (~158-161) → `{ setUp, unlocked }`.
- `broadcastVaultLockState()` (~162) sends `vault-lock-state`, and guests separately get
  `vault-lock-changed { unlocked }`.
- `main.js` ~1847 `vault-lock-state-get`.

**Chrome indicator**
- `src/shared/vault-indicator-model.js` `buildVaultIndicatorModel({ setUp, unlocked, automationHeld })`.
- `vault-controller.js` `renderVaultIndicator` (~421-436), `vaultMenuOpts` (~447),
  `indicatorAction` (~478-481), rotate wiring (~636-650).
- `overlay-dispatch.js` (~262-272).
- `page-context-model.js` vault branch (~69-88).
- `styles.css` `#vault-indicator` (~2105-2144). The `::after` is the automation-held badge.
- `index.html` ~254.

**Step-up sheet**
- `menu-overlay.js` (~1405-1560): `vaultStepupMode`, `vaultStepupErrorCopy`, `submitVaultStepup`,
  `renderStepup`. Today an unknown or absent mode becomes `'mint'`.
- The admin key display: `src/shared/vault-adminkey-template.js` and `menu-overlay.js` ~1613-1665.

**Main-side IPC**
- `register-overlay-ipc.js` `menu-overlay:vault-rotate-admin` (~497-530).
- `register-browser-ipc.js` `internal-vault-request-rotate-admin` (~615-618).
- `register-vault-ipc.js` `internal-vault-state` (~315-340).
- `ipc-channel-table.js` rows (~78, ~123-124, ~164-165, ~277, ~294-295).

**Vault page**: `pages/vault.js` `buildMasterKeySection` (~1060-1110), `vault-page-model.js` `buildVaultView`
(~23, ~62, ~81, ~102-105).

## Outputs

- **Main.**
  - The lock-state projection carries `retiredAdminLock`.
  - Replace and Remove broadcast after success.
  - New channels `internal-vault-request-remove-admin` (internal) and `menu-overlay:vault-remove-admin`
    (sheet).
  - The main→chrome send `vault-request-remove-admin`.
  - A `main.js` `vaultRemoveAdminKey` delegate.
  - `internal-vault-state.adminLock`.
- **Chrome.**
  - The model gains `retiredLock`.
  - `#vault-indicator` gets the class `vault-retired-lock`, a `::before` dot, a sibling
    `#vault-indicator-note`, and an updated title.
  - The menu shows a note plus **Review admin key…**.
  - `indicatorAction('review-admin')` opens the vault page.
  - A `vault-request-remove-admin` subscription is added in `vault-controller.js`.
- **Sheet.**
  - A step-up mode `remove-admin`.
  - Unknown modes are refused.
  - New preload method `removeAdminKey`.
  - The admin key display gets new-format copy, and its payload field is `adminKey`.
- **Page.**
  - The Master-key section gets an admin-key status line and the retired notice.
  - The kebab gets **Replace / Create admin key** and **Remove admin key**.
  - The bridge gets `requestRemoveAdmin`.
- **Behavior test.**
  - A fixture script for `tests/behavior/vault-admin-key-transition.md`.
  - The spec is finalized and run.
- **Docs.**
  - `docs/vault.md`: threat model and backup sections; the unbacked "Automation page recommends…" claim
    fixed.
  - `CLAUDE.md` vault bullets.
  - Final release-note text in the flight log.

## Acceptance Criteria

**State and push**

- [x] **AC1: the lock-state push carries the retired-lock flag in every lock state.**
  - `computeVaultLockState()` returns `{ setUp, unlocked, retiredAdminLock }`.
    `retiredAdminLock = setUp && ['retired', 'both'].includes(store.adminLockState())`.
  - The flag rides `vault-lock-state` and `vault-lock-state-get`.
  - `vault-lock-changed` to guests still carries only `{ unlocked }` (source-scan or unit assert).
  - Unit tests cover: not set up → false; each of the four states, locked and unlocked; an unreadable
    manager → false and no throw.
  - Typedefs are updated: `renderer-globals.d.ts` ~604 and ~1043, and the JSDoc at `vault-controller.js` ~696
    (push) and ~727 (the `getVaultLockState()` fetch).
  - A push without the field (an older fake) reads as false. The controller stores the payload verbatim
    (`vault-controller.js` ~696-698, ~727-729) and spreads it into the model.
- [x] **AC2: every write that changes the admin state is followed by a lock-state broadcast.**
  - Replace (`menu-overlay:vault-rotate-admin` success branch) and Remove (new handler) call
    `broadcastVaultLockState?.()` after the write and before the sheet closes, as the squawk-0059 idiom
    does at `register-overlay-ipc.js` ~357.
  - A handler test per path, using the real gate fixture (`test/helpers/ipc-gate-fixture.js`), asserts
    the broadcast fires exactly once on success and not on a wrong password.
  - Each of these has a test asserting a broadcast follows, **driven through its real entry point**: the
    sheet or IPC handler, or the store's `onUnlock` hook, never a direct call to
    `broadcastVaultLockState`. Add any that are missing:
    - setup (`main.js` ~1632-1633);
    - compromise rotation (via `onUnlock`);
    - fresh adopt;
    - restore (`vault-wiring.js` ~554).
- [x] **AC3: the vault page gets the four-state admin lock.**
  - `internal-vault-state` gains `adminLock` (the four-state value; `'none'` if not set up or on a read
    failure).
  - `buildVaultView` carries it through `vault-page-model.js` (typedefs ~23, ~62). `selectVaultView`
    (~100-105) builds a separate literal per mode, so `adminLock` is added to **all three** returns:
    not set up, locked and unlocked.
  - A value outside the four is read as `'none'` (whitelist in the model).
  - `adminProvisioned` stays in the view. When the state carries a valid `adminLock`, it is
    `adminLock !== 'none'`. When `adminLock` is absent (older test fakes), it falls back to the state's
    own `adminProvisioned`, so the existing tests keep their meaning.
  - Its `deepEqual` tests and the `register-vault-ipc.test.js` cases are updated.

**Indicator**

- [x] **AC4: the indicator model reports the retired lock whenever the vault is set up.**
  - `buildVaultIndicatorModel` accepts `retiredAdminLock` and returns `retiredLock: setUp && !!retiredAdminLock`,
    including `retiredLock: false` in the not-set-up early return.
  - True in both lock states, and alongside `automationHeld`.
  - `vault-indicator-model.test.js`'s `deepEqual` expectations are updated. A truth table covers
    set up × locked × held × retired.
- [x] **AC5: the indicator shows the dot and the note exactly while the lock is retired.** `renderVaultIndicator`:
  - toggles the class `vault-retired-lock` on `#vault-indicator`;
  - always sets `aria-describedby="vault-indicator-note"`;
  - sets `#vault-indicator-note`'s text to `Admin key uses retired encryption` when on and `''` when off.
    The note is a new `.sr-only` **sibling** span in `index.html` beside the button, never a child, so the
    button's accessible name is unchanged.
  - leaves `aria-label` exactly as today (`Vault locked` / `Vault unlocked` /
    `Vault locked — automation has vault access`);
  - sets `title` to `Vault — admin key uses retired encryption` when on, unless the automation-held title
    applies (it wins), and `Vault` otherwise.
  - **DOM access goes through `els`.**
    - Add `vaultIndicatorNote: 'vault-indicator-note'` to the id map in `src/renderer/chrome/context.js`,
      beside `vaultIndicator` (~61).
    - `renderVaultIndicator` uses `els.vaultIndicatorNote`, null-guarded, because offline harnesses build
      with `els: { vaultIndicator: null }` (`vault-controller.js` ~489-490).
    - No test pins the `els` map's shape (`vault-controller-capture.test.js` ~104 builds
      `els: { vaultIndicator }` only, which is why the null guard is required). The existing indicator
      tests (~697-762) use a fake element; give it `setAttribute` and `classList` stubs if it lacks them.
  - `applyKebabDot` (`overlay-menus.js` ~32) is a pattern for the attributes only. It reads the
    document directly, which the vault controller does not.
  - Place the span right after the vault indicator's `</button>` in `index.html`, and add a line to the
    comment block above it (~245-253). `.sr-only` is absolutely positioned (`styles.css` ~1841), so it
    takes no flex space.
  - **Tests drive the real push.** A fake `goldfinch` captures the controller's `onVaultLockState`
    callback, pushes `{ setUp, unlocked, retiredAdminLock }`, and asserts on fake-DOM `els`. Do not call
    `renderVaultIndicator` directly.
- [x] **AC6: the dot's style rules.** `#vault-indicator.vault-retired-lock::before`:
  - absolutely positioned bottom-right, 7×7 px, round, `pointer-events: none`;
  - a colour that is not the accent, chosen from or added beside the existing palette (e.g. the
    `--lf-danger` hue), with non-text contrast of at least 3:1 against `--bg`, computed and recorded
    in the flight log;
  - the button box is unchanged;
  - both badges can show at once;
  - no outline rule, so `toolbar-focus-ring-pin.test.js` stays green.

  The look is `[by-eye]` at the HAT.

**Menu**

- [x] **AC7: the indicator's menu offers the review entry while the lock is retired.**
  - `vaultMenuOpts()` adds `retiredLock`.
  - `page-context-model.js`'s vault branch, when `opts.retiredLock`, prepends
    `{ type: 'note', text: 'Admin key uses retired encryption' }`,
    `{ type: 'item', id: 'action:vault-admin-review', label: 'Review admin key…' }` and a separator,
    before today's items, in both lock states.
  - Without the flag the model is byte-identical to today's, and existing tests prove it.
  - `overlay-dispatch.js` routes `action:vault-admin-review` to `vaultIndicatorAction('review-admin')`
    (typedef ~46).
  - `indicatorAction('review-admin')` calls `openVaultPage()` in both lock states.
  - Unknown action strings still do nothing.
  - Unit tests cover the model, and the dispatch **through `overlay-dispatch.js`'s real `action:` switch**
    (~262-272), not by calling `indicatorAction` alone. Update the stale end-of-chain comment there.
  - The rendered menu is `[by-eye]`.

**Sheet**

- [x] **AC8: the step-up sheet has a `remove-admin` mode, and an unknown mode can no longer mint.**
  - `renderStepup` sets the mode as follows:
    - an object model whose `mode` is `undefined` or `null` → `'mint'`. This is today's behaviour, used
      by the mint opener (`vault-controller.js` ~605, `{ target }`) and the audit hook (~1113,
      `{ target: 'global' }`). Every existing opener passes an object.
    - `'rotate-recovery'`, `'rotate-admin'` or `'remove-admin'` → that mode;
    - **anything else is refused**: any other `mode` value, or a non-object model. The mode becomes an
      explicit `'refused'` (added to the typedefs ~1414/~1444).
      - The input and submit are disabled, and the error reads `This action isn't available.`.
      - `submitVaultStepup` returns at its top when the mode is `'refused'`, so Enter cannot fall
        through to `stepupMint` (today the dispatch at ~1475-1483 sends every non-rotate mode there).
        Enter reaches it through the one `keydown` listener on the input (~1517).
      - No channel is invoked.
      - `vaultStepupErrorCopy`'s parameter type includes `'refused'`.
  - **One function applies the mode.** The sheet calls `renderStepup(model)` and then
    `menuController.open(...)` (~3094), and `onOpen` (~1424-1429) clears the error and focuses the input.
    A state set only in `renderStepup` would therefore be lost.
    - Add `applyStepupMode()`. It sets the lede, the submit label, the input's and submit's `disabled`,
      and the error text.
    - Call it at the end of `renderStepup` **and** at the end of `onOpen`.
    - Every non-refused mode explicitly sets `disabled = false` and clears the error, so a same-type
      replace that skips `onOpen` cannot leave a refused sheet dead.
    - When refused, focus goes to Cancel, and the Tab cycle (`getCycle`, ~1535) skips disabled
      elements.
  - `remove-admin` copy:
    - lede: `Removing your admin key needs a fresh master-password confirmation. Admin automation will stop working until you create a new one.`
    - submit: `Remove admin key`
    - wrong-password error: `Wrong master password. The admin key was not removed.`
  - `rotate-admin` copy is updated. The same mode serves **Create** (state `none`) and **Replace**, and the
    internal request carries no arguments, so the wording is neutral:
    - lede: `Making a new admin key needs a fresh master-password confirmation, even while the vault is unlocked. Any admin key you have now stops working.`
    - submit: `Make new admin key`
    - error: `Wrong master password. No admin key was made.`
  - `submitVaultStepup` routes `remove-admin` to `window.menuOverlay.removeAdminKey({ token, secret })`.
  - Every mode site is updated: typedefs ~1414 and ~1444, `menu-overlay-globals.d.ts` ~90-95, the copy
    function, the submit dispatch, `menu-overlay-preload.js`, and the prose at `ipc-channel-table.js` ~277
    and `vault-controller.js` ~828/~867.
  - Unit tests: each mode routes to its own channel. An unknown mode, a non-object model, and Enter while
    refused all invoke nothing. The Enter test fires the input's `keydown` handler directly, because a
    disabled input never receives real key events. A refused open followed by a valid same-type replace
    leaves the sheet usable.
- [x] **AC9: Remove is wired end to end, mirroring Replace.**
  - The page's `bridge.requestRemoveAdmin()` goes to `internal-vault-request-remove-admin`
    (`registerInternalHandler`, beside rotate at `register-browser-ipc.js` ~615), which sends
    `vault-request-remove-admin` to the owning chrome.
  - `vault-controller.js` subscribes beside `onVaultRequestRotateAdmin` and opens
    `openOverlayMenu('vault-stepup', { mode: 'remove-admin' }, null, 0)`.
  - The sheet submits `menu-overlay:vault-remove-admin`. The handler is `gate.sheet` with
    `SHEET_MENU_TYPES['menu-overlay:vault-remove-admin'] = ['vault-stepup']` and carries all four
    guards in order:
    - sender (the gate);
    - token freshness;
    - menu type (the gate);
    - business: `instanceof Uint8Array` secret, delegate present.

    It dual-zeroizes, then calls `main.js` `vaultRemoveAdminKey(buf)` (→ `store.removeAdminKey`,
    returning `{ ok }` / `{ ok: false, reason }` like rotate's delegate at `main.js` ~1738-1748). The
    delegate maps errors through `mapVaultSheetError` with its own config, beside
    `VAULT_ROTATE_ADMIN_KEY_CONFIG` in `src/main/vault/vault-sheet-errors.js`, so a wrong password is
    `{ ok: false }` and the re-key gate is `{ ok: false, reason: 'busy' }`. On success it broadcasts
    (AC2), closes the sheet with `'activated'` and returns `{ ok: true }`. It sends no key display.
  - Channel table: two rows added, and `EXPECTED_CHANNELS` 211 → 213 (`ipc-gate-invariant.test.js`
    ~45, ~120).
  - Pins updated: `sheet-menu-type-guard.test.js` (~125, ~171-185), `register-browser-ipc.test.js`
    (~358-360), `chrome-preload.js` and `renderer-globals.d.ts` (`onVaultRequestRemoveAdmin`),
    `internal-preload.js` and the internal globals (`requestRemoveAdmin`).
  - The handler test sends an **array** and an **object** as the secret through the real gate. Both are
    refused, with nothing written (CLAUDE.md planning rule).
  - `renderer.js` is untouched.
- [x] **AC10: the one-time key display shows the new key format.**
  - The `vault-adminkey-show` payload field `adminPrivateKey` is renamed `adminKey` end to end. The full
    list after leg 1:
    - `register-overlay-ipc.js` ~516;
    - `vault-controller.js` ~644, ~647-648 and ~1138;
    - `menu-overlay.js` ~1615 and ~1664;
    - `chrome-preload.js` ~434 (comment);
    - `renderer-globals.d.ts` ~602 and `menu-overlay-globals.d.ts`;
    - `vault-admin-key-handlers.test.js` ~95;
    - `vault-setup-handler.test.js` ~97, a negative assertion (`!('adminPrivateKey' in …)`). It must move
      to the new name (`!('adminKey' in …)`) so it stays meaningful.
  - `vault-crypto.js`'s legacy `openAdminSeal` parameter (~567, ~572, and its use in
    `diffieHellman({ privateKey: … })` ~585) is renamed `x25519PrivateKey`.
    Its keyword is legacy, and the rename keeps the grep below exact.
  - `vault-adminkey-template.js`'s lede keeps the sentence `any previous admin key no longer works.` and
    says the key begins with `GFADMIN-`.
  - The 70-character grouped key wraps without overflow in `.vault-adminkey-secret` (checked by eye at
    the HAT; give the element `overflow-wrap: anywhere` if needed).
  - `vault-adminkey-template.test.js` is updated.
  - `grep -rn "adminPrivateKey" src test tests docs scripts` is empty (`missions/` history is out of scope).

**Page**

- [x] **AC11: the vault page shows the admin key's status and offers the right actions.**
  - The wording comes from a **pure function** in `src/shared/vault-page-model.js`, e.g.
    `adminKeyStatus(adminLock, unlocked)` → `{ text, warn, kebabLabel, showRemove }`, unit-tested over
    every state × lock state. `pages/vault.js` has no fake-DOM tests, so the page wiring gets a
    source-scan pin that `buildMasterKeySection` and the locked branch call it.
  - `buildVaultView` keeps `adminProvisioned`, derived as AC3 states, so the two cannot drift.
  - `buildMasterKeySection` (unlocked) adds a status line (class `vault-admin-status`), worded by
    `view.adminLock`:
    - `none`: `No admin key.`
    - `current`: `Admin key set.`
    - `retired` / `both`: `Your admin key uses encryption that is being retired. Replace it, or remove it if you don't use admin automation.` Element class gets `vault-admin-status warn`.
  - The kebab's admin item reads `Create admin key` (state `none`) or `Replace admin key` (otherwise).
  - A **Remove admin key** item is present in every state but `none`, and calls
    `bridge.requestRemoveAdmin()`.
  - The lede is updated to drop "rotate your … admin key" wording.
  - The section re-renders from the lock-state push (AC2), so after Replace or Remove the line and items
    change with no reload.
  - **Locked page.** In state `retired` or `both`, the locked branch (`pages/vault.js` ~814-830) shows the
    same retired status line directly after `buildAutoLockSection(unlocked)` and before the compromise
    card and entry (`buildCompromiseCard` / `buildCompromiseEntry`, ~826-829), ending `Unlock to replace or remove it.`. No
    actions are offered there, because Replace and Remove need the vault unlocked. In other states the
    locked page shows no status line. This way "Review admin key…" from a locked indicator lands on a
    page that says why. `adminLockState()` is readable locked, and `internal-vault-state` already
    returns `adminLock` in both states (AC3).
  - Unit tests run against the page model and a fake DOM where the page already has them. Otherwise use a
    source-scan pin of the strings plus a model test.

**Behavior test**

- [x] **AC12: the behavior spec's fixture script exists.**
  - The fixture script lives at `tests/behavior/fixtures/vault-admin-key/fixture.mjs`, with a README.
  - It implements the spec's subcommands: `legacy-setup`, `replace`, `add-jar`, `remove`, `export`,
    `inspect`.
    - `legacy-setup` builds the retired-lock profile through leg 1's oracle.
    - `add-jar <name>` runs in this order, as `tests/behavior/fixtures/vault-card/seed-cards.mjs` ~78-79
      does:
      1. `appDb.open(userDataDir)` (`jars.load` throws without it);
      2. `jars.load(userDataDir)`, which seeds the default jars on a fresh database;
      3. `jars.add('<name>')`, which mints the id from the name (`src/main/jars.js` ~392) and saves it
         itself;
      4. re-read `jars.list()` to confirm the jar is there, because `save()` swallows errors;
      5. load the vault store with `listJars: () => jars.list()` and create the jar's vault;
      6. `appDb.close()`.

      It prints the returned id, which can carry a `-1` suffix after a slug collision. The spec uses the
      printed id.
    - It prints JSON.
    - It takes the scratch `XDG_CONFIG_HOME` explicitly. The dev profile is
      `<XDG_CONFIG_HOME>/goldfinch-dev` (`docs/dev-testing.md` ~92-93; `scripts/dev-launch.mjs` passes the
      environment through). It refuses to run if the value is not an existing directory, or is the
      operator's real config directory (`~/.config`).
  - The spec is updated to the fixture's real invocation and to any built names, and its status moves
    `draft` → `active`.
  - A dry run of the fixture alone (no app) produces the expected `inspect` output at each step. Record
    it in the flight log.
- [x] **AC13: the spec run is the Flight Director's.**
  - `vault-admin-key-transition` passes (run via `/mission-control:behavior-test` after this leg lands).
  - The Developer does **not** run it. The Developer only makes AC12 true.
  - Recorded here so the leg's acceptance includes it.

**Docs and gates**

- [x] **AC14: the documentation tells the truth under a quantum assumption.**
  - `docs/vault.md` threat model gains **Under a quantum assumption**:
    - an X25519 admin lock (in a `manager.json` or a backup exported before this version) would let an
      attacker derive the private key from the stored public key, and through it the MRK and every vault;
    - everything else is symmetric (AES-256-GCM, scrypt, HKDF-SHA256) and is not.
  - "At-rest disk theft" (~1686) is corrected: the public key is no longer described as harmless.
  - A **Backups made before this version** subsection says, in order:
    1. use **Rotate Everything…** (Master-key management) to make a new root key;
    2. export a fresh backup;
    3. delete the older backups.

    It says why replacing the admin key alone does not help: old backups hold a lock on the same root
    key, which only Rotate Everything replaces.
  - The page's admin-key status and the indicator warning are described.
  - The claim at ~1817 that the Automation page "recommends against embedding it in config" is fixed
    (no such text exists in `pages/automation.js`): either remove it or state the advice here
    directly.
  - `CLAUDE.md`'s password-vault section gains one bullet:
    - the admin key's two kinds (`GFADMIN-` HKDF secret, legacy X25519 read-only);
    - no X25519 writer (source-scan pinned);
    - `retiredAdminLock` on `vault-lock-state`;
    - Replace and Remove broadcast.
  - The flight log's release-note text is finalized against the built copy.
  - Leg 1's anomaly is fixed here, because this flight made the comments stale: the format-history
    comments in `src/main/vault/vault-store.js` that still describe the X25519 pair as a live writer now
    describe it as read-only legacy. That includes the comments near the manager format notes (~86-136)
    and anything else `grep -n "x25519\|X25519\|sealToAdmin\|generateAdminKeypair" src/main/vault/vault-store.js`
    finds.
- [x] **AC15: all gates pass.**
  - `npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check` all pass.
  - `renderer.js` is byte-identical, and its budget (1448) and the seam (41) are unchanged.
  - `EXPECTED_CHANNELS` is 213.

- [x] **AC16: the accessibility audit finds nothing new.** It is run once and recorded in the flight log.
  - **Recipe:**
    1. With the app closed, run the fixture's `legacy-setup` against a scratch `XDG_CONFIG_HOME`.
    2. Start the media fixture on :8000 as `docs/dev-testing.md` *a11y audit* describes.
    3. Launch with the same `XDG_CONFIG_HOME` and the admin env (`GOLDFINCH_AUTOMATION_ADMIN=1`,
       `GOLDFINCH_AUTOMATION_DEV_MINT=1`).
    4. Pass the printed admin key as `GOLDFINCH_MCP_ADMIN_KEY`.
  - **Audited states:**
    - the default chrome sweep, which covers the dot and the note because the vault is set up;
    - `--target=goldfinch://vault` with a **locked** vault page already open, which covers the locked
      status line. The script does not open the tab itself. An agent cannot type the master password, so
      the unlocked page's status line is by eye at the HAT.
  - **Result:** no new finding. The script has no vault-specific `ACCEPTED` entries, so any finding fails,
    including axe's text-contrast check on the `warn` status text.
  - The dot's non-text contrast is AC6's hand calculation; axe checks text only.

## Verification Steps

- **AC1-AC11:** `node --test --test-timeout=60000 test/unit/<files>`. Name each new or changed file in the
  flight log.
- **AC6:** record the computed contrast ratio and the colour chosen.
- **AC10:** `grep -rn "adminPrivateKey" src test tests docs scripts` is empty.
- **AC12:** run the fixture dry run and paste the outputs.
- **AC13:** the Flight Director runs `/mission-control:behavior-test vault-admin-key-transition`, and the
  run log is linked in the flight log.
- **AC15:** run all four gates, plus `git diff --stat src/renderer/renderer.js` (empty).

## Implementation Guidance

1. Re-read the flight log's leg 1 entry and confirm the built names.
2. **Main state:** AC1 (projection), then AC3 (`internal-vault-state`), then AC2 (broadcast in the Replace
   handler) and AC9 (Remove handler, delegate, channels, table rows and pins).
3. **Sheet:** AC8, then AC10.
4. **Chrome:** AC4, then AC5 (with `index.html`'s sibling span), AC6 (CSS) and AC7.
5. **Page:** AC11.
6. **Fixture:** AC12, and update the spec.
7. **Docs:** AC14.
8. Gates (AC15), then `npm run format`.

## Edge Cases

- **A retired lock while automation holds the vault.** Both badges show. The title is the automation-held
  one, and the `aria-describedby` note still names the retired lock.
- **Not set up.** No dot, no note text and no menu entry (the indicator is hidden anyway).
- **Remove in state `none`.** The kebab item is hidden. If the channel is reached anyway, it is a no-op
  success with no broadcast needed. A broadcast is harmless.
- **Replace racing a lock.** Leg 1's `_assertMrkGeneration` refuses. The handler returns `{ ok: false }`,
  and no broadcast follows.
- **Several windows.** The broadcast reaches every chrome and every internal page. Each window's dot and
  each open vault page update.
- **A wrong password on Remove.** The inline error, nothing written, no broadcast.

## Files Affected

- **Main:** `src/main/vault/vault-wiring.js`, `src/main/main.js` (delegate and dep), `src/main/register-overlay-ipc.js`,
  `src/main/register-browser-ipc.js`, `src/main/register-vault-ipc.js`, `src/main/ipc-channel-table.js`.
- **Preloads:** `src/preload/chrome-preload.js`, `src/preload/internal-preload.js`,
  `src/preload/menu-overlay-preload.js`.
- **Shared:** `src/shared/vault-indicator-model.js`, `src/shared/page-context-model.js`,
  `src/shared/vault-adminkey-template.js`, `src/shared/vault-page-model.js`.
- **Crypto:** `src/main/vault/vault-crypto.js` (parameter rename only).
- `src/preload/internal-preload.bundle.js` is generated and gitignored. It is never hand-edited; the build
  regenerates it.
- **Renderer:** `src/renderer/chrome/vault-controller.js`, `src/renderer/chrome/overlay-dispatch.js`,
  `src/renderer/chrome/context.js`,
  `src/renderer/menu-overlay.js`, `src/renderer/index.html`, `src/renderer/styles.css`,
  `src/renderer/pages/vault.js`.
- **Type declarations:** `src/renderer/renderer-globals.d.ts` (which holds the chrome and internal bridge
  types, e.g. `requestRotateAdmin` ~1030) and `src/renderer/menu-overlay-globals.d.ts`.
- **Tests:** `test/unit/` (indicator model, page-context model, dispatch, step-up, handlers, channel table,
  sheet guard, register-browser-ipc, register-vault-ipc, page model, adminkey template, vault-wiring
  projection).
- **Behavior test:** `tests/behavior/fixtures/vault-admin-key/` (new) and `tests/behavior/vault-admin-key-transition.md`.
- **Docs:** `docs/vault.md`, `CLAUDE.md`, the flight log.

## Citation Audit

The design was drafted 2026-12-05 against `main` @ `97427a1` while leg 1 was being implemented. It was
**re-audited after leg 1 landed** (same day), against the working tree:

| Item | Where it is now |
|---|---|
| `adminLockState()` | `vault-store.js:1760` |
| `adminLockIdentities()` | `:1780` |
| `rotateAdminKey` | `:2121` |
| `removeAdminKey` | `:2160` |
| `main.js` `vaultRotateAdminKey` | `:1738-1748`, returns `{ ok, adminKey }` |
| rotate handler | `register-overlay-ipc.js:497-530` (reads `res.adminKey` at :510, sends payload `adminPrivateKey` at :516) |
| broadcast idiom | `register-overlay-ipc.js:357` |
| `adminProvisioned` | `register-vault-ipc.js:313-332`, already on `adminLockState()` (leg 1 AC20) |
| `internal-vault-request-rotate-admin` | `register-browser-ipc.js:615` |
| `vault-controller.js` | `renderVaultIndicator` :421, `vaultMenuOpts` :447, `indicatorAction` :478, rotate subscription :641, show subscription :647 |

Nothing in the design changed. One addition from the audit: the Remove delegate's error mapping (AC9).

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
