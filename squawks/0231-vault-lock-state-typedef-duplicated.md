# Squawk 0231: The vault lock-state payload type is declared twice

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: 2026-12-05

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

Declared `interface VaultLockState { setUp; unlocked; retiredAdminLock? }` once in `src/renderer/renderer-globals.d.ts` (the `retiredAdminLock` comment moved onto it) and referenced it from the chrome `onVaultLockState` / `getVaultLockState` and the internal-bridge `onVaultLockState`. The three identical JSDoc `@type`s in `src/renderer/chrome/vault-controller.js` (lines 129, 714, 747) now name `VaultLockState` too (global ambient type). Types only; no runtime change.

## Verification

`npm run typecheck`, `npm run lint`, `npm run format` then `format:check`, and `npm test` (staged tree: 7580 tests, 7575 pass, 0 fail, rest skipped) all clean.

## Sign-Off

**Reviewer**: Reviewer agent (independent, diff-scoped batch review of the 2026-12-05 turnaround)
**Verdict**: confirmed, no issues. `VaultLockState` has the same shape as the three copies it replaces (`setUp`, `unlocked` required; `retiredAdminLock?` optional). The three JSDoc `@type`s in `vault-controller.js` resolve to the ambient type (typecheck would fail otherwise). Types only, no runtime change. Gates at review: `npm test` 7,581 tests (7,576 pass, 0 fail, 1 skipped, 4 todo); typecheck, lint and format:check clean; `renderer.js` untouched.
**Commit**: the `squawk: turnaround 2026-12-05` commit on `squawk/turnaround-2026-12-05`

## Disposition
