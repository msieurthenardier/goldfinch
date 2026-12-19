# Squawk 0271: `docs/vault.md`: filesystem copies of `userData/vaults/` carry a retired lock too

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
Replace and Remove of a retired X25519 admin lock do not re-key the vault root key (accepted by design; Rotate Everything… is the remedy). `docs/vault.md` *Backups made before this version* tells the operator that exported backups made while the lock existed stay a harvest-now path. It does not say the same of filesystem copies of `userData/vaults/manager.json` (OS backups, sync folders, snapshots), which carry the lock identically. Add that sentence. Whether the retired-lock warning should point to Rotate Everything… is a separate operator ruling and is not part of this squawk. Source: maintenance report 2026-12-19, finding #7 (SEC-PQ1, concurred at roundtable).

## Evidence
- `docs/vault.md:1845` *Backups made before this version* (exported bundles only).
- `src/main/vault/vault-store.js` ~2118-2164: Replace/Remove do not re-key.

## Corrective Action
*(written at completion)*

## Verification
The section names filesystem copies and gives the same remedy. Any `docs/vault.md` drift tests stay green.

## Sign-Off
*(written at completion)*
