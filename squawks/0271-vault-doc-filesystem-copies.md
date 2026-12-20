# Squawk 0271: `docs/vault.md`: filesystem copies of `userData/vaults/` carry a retired lock too

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
Replace and Remove of a retired X25519 admin lock do not re-key the vault root key (accepted by design; Rotate Everything… is the remedy). `docs/vault.md` *Backups made before this version* tells the operator that exported backups made while the lock existed stay a harvest-now path. It does not say the same of filesystem copies of `userData/vaults/manager.json` (OS backups, sync folders, snapshots), which carry the lock identically. Add that sentence. Whether the retired-lock warning should point to Rotate Everything… is a separate operator ruling and is not part of this squawk. Source: maintenance report 2026-12-19, finding #7 (SEC-PQ1, concurred at roundtable).

## Evidence
- `docs/vault.md:1845` *Backups made before this version* (exported bundles only).
- `src/main/vault/vault-store.js` ~2118-2164: Replace/Remove do not re-key.

## Corrective Action
Added one paragraph to `docs/vault.md` *Backups made before this version*, after the numbered remedy: filesystem copies of `userData/vaults/manager.json` (OS backup, sync folder, snapshot) carry the retired lock on the same root key; Replace/Remove in the live profile does not change them; remedy is Rotate Everything…, then delete or expire older copies. No code, UI or warning text changed. Claims and call sites:
- Lock lives in `manager.json`: `vault-store.js` line 1040 (`managerPath`), 1222-1236 (reads `doc.mrk.admin` / `adminPublicKeyB64` from the manager document), 2151-2152 (`rotateAdminKey` deletes them from `manager`).
- Replace/Remove do not re-key: `rotateAdminKey` doc comment (~2125, "The MRK is never re-keyed") and the write at 2146-2153 touching only admin fields; `removeAdminKey` deletes at 2190-2191.
- Rotate Everything… writes a new manager with no admin fields: `vault-store.js` ~2470-2500 (`newManager`, "NO admin fields").

## Verification
Staged tree: `npm test` 8089 tests, 8084 pass, 0 fail, 1 skipped; `npm run lint` clean; `npm run format:check` clean. No test pins this section (`claude-md-links.test.js` checks only heading references, which are unchanged).

The section names filesystem copies and gives the same remedy. Any `docs/vault.md` drift tests stay green.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff plus one fix-cycle re-review, 2026-12-20
**Verdict**: confirmed: the retired lock lives in `manager.json`; Replace and Remove do not re-key the root key; Rotate Everything… writes a manager with no admin fields (all checked in `vault-store.js`). No warning text or UI changed. Gates: `npm test` 8084 pass, 0 fail, 1 skipped; lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-e`
