# Squawk 0264: Stale comments: the admin key as a "private key", and old Electron notes

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
Since Mission 25, the vault admin key is a symmetric `GFADMIN-` secret held in `mrk.adminSecret`, and X25519 is a retired, read-only path. Comments still describe the old state:
- `vault-crypto.js:20-28`: the header table shows only the retired X25519 row as the admin lock and omits `adminSecret`.
- `vault-adminkey-template.js:5-21`, `:95`: call the key a "private key".
- `menu-overlay.js:1666`, `:1674`, `:1708`, `:3152`: same.
- `register-overlay-ipc.js:498`: same.
- `mcp-server.js:115`: same.
- `window-factory.js:318-324`: stale wording.
- `capture-failure.js:24`: an Electron 44 measurement note. It is self-qualified; only reword it if the turnaround is touching the file anyway.

These are comments only: none reaches the UI. Source: maintenance report 2026-12-19, findings #36 and #45.

## Evidence
- VAULT-8 (comment sites above).
- `docs/vault.md` already matches the Mission 25 change.

## Corrective Action
Comments only. Each claim is backed by `src/main/vault/vault-store.js`: `_openAdminMrk` (two paths, `isAdminSecretString` decides; `mrk.adminSecret` opens via `unwrapAdminSecret`, `mrk.admin` via the retired `openAdminSeal`), `adminLockState()` (`none`/`retired`/`current`), and the rotate path that drops the retired pair in the same write.
- `src/main/vault/vault-crypto.js` header table: added the `admin-<hex>` row (hkdf of the `GFADMIN-` secret) and marked the `admin-pub` X25519 row RETIRED, read-only.
- `src/shared/vault-adminkey-template.js` (the file lives in `src/shared/`, not `src/main/vault/`): "private key" became "admin key (a symmetric `GFADMIN-` secret)"; "the seal is already rotated to its public half" became "only its HKDF-wrapped envelope `mrk.adminSecret` is stored, never the secret".
- `src/renderer/menu-overlay.js` (4 sites) and `src/main/register-overlay-ipc.js` (1): "private key" became "admin key"; line counts unchanged.
- `src/main/automation/mcp-server.js` header: "admin private key" became "admin key".
- `src/main/window-factory.js` (~320): the pointer to a CLAUDE.md "Keep-focus opens" section (no longer exists) now points to `docs/renderer-menu.md` (`keepFocus` opens). The other references in that comment (`chromeNavPending` in `register-tab-ipc.js` and `guest-wiring.js`) still hold.
- `src/main/capture-failure.js:24`: left as is; the note is already self-qualified (Electron 44 measurement, 45.3.2 smoke) and the file was not otherwise touched.
- Out of scope: none found. No user-visible string was changed. Remaining "private key" hits in `vault-crypto.js` (~565, 568, 735) describe the retired X25519 read path.

## Verification
Result: grep for `private key` (case-insensitive) over `src/main/vault/`, `src/renderer/menu-overlay.js`, `src/main/register-overlay-ipc.js`, `src/main/automation/mcp-server.js` and `src/shared/vault-adminkey-template.js` leaves only the three retired-X25519 hits in `vault-crypto.js`. The header table lists both admin kinds. Gates on the staged tree: `npm test` 8085 tests, 8080 pass, 0 fail, 1 skipped; `typecheck`, `lint`, `format:check` clean.

Criteria: A grep for `private key` in `src/main/vault/`, `src/renderer/menu-overlay.js`, `register-overlay-ipc.js` and `mcp-server.js` finds only references to the retired X25519 path. The `vault-crypto.js` header table lists both admin kinds. `npm test`, `lint` and `format:check` are green.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: comments only (no code, literal, identifier or UI text); new claims match `vault-store.js` (`_openAdminMrk`, `adminLockState`) and `vault-crypto.js`; the `window-factory.js` pointer names a real section of `docs/renderer-menu.md`; the grep leaves only the three retired-X25519 hits in `vault-crypto.js`. Gates: `npm test` 8084 pass, 0 fail, 1 skipped; typecheck, lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-d`
