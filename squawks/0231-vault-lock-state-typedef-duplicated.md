# Squawk 0231: The vault lock-state payload type is declared twice

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: —

## Report

The `vault-lock-state` payload (`{ setUp, unlocked, retiredAdminLock? }`) is typed by hand in three places in
`src/renderer/renderer-globals.d.ts`:

- the chrome bridge, twice (`onVaultLockState` and `getVaultLockState`);
- the internal-page bridge, once (`onVaultLockState`).

Mission 25 Flight 1 had to add `retiredAdminLock` to all three. The next field added to the push can drift between
them. Declare the payload once, as a named type, and reference it from all three signatures. Source: the Mission 25
Flight 1 debrief, Action Items.

## Evidence

- `src/renderer/renderer-globals.d.ts:607` — `onVaultLockState(cb: (d: { setUp: boolean; unlocked: boolean; retiredAdminLock?: boolean }) => void): void;`
- `src/renderer/renderer-globals.d.ts:608` — `getVaultLockState(): Promise<{ setUp: boolean; unlocked: boolean; retiredAdminLock?: boolean }>;`
- `src/renderer/renderer-globals.d.ts:1049` — `onVaultLockState(cb: (d: { setUp: boolean; unlocked: boolean; retiredAdminLock?: boolean }) => void): number;`
- Producer: `src/main/vault/vault-wiring.js` `computeVaultLockState`.

Verification is `npm run typecheck`. Types only; no runtime change.

## Corrective Action

## Verification

## Sign-Off

## Disposition
