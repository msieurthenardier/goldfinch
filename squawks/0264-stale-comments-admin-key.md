# Squawk 0264: Stale comments: the admin key as a "private key", and old Electron notes

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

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
*(written at completion)*

## Verification
A grep for `private key` in `src/main/vault/`, `src/renderer/menu-overlay.js`, `register-overlay-ipc.js` and `mcp-server.js` finds only references to the retired X25519 path. The `vault-crypto.js` header table lists both admin kinds. `npm test`, `lint` and `format:check` are green.

## Sign-Off
*(written at completion)*
