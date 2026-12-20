# Squawk 0276: drive the partition predicate's popup case through the real popup registry

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: 2026-12-20

## Report
Mission 27 Flight 1 leg 02 amendment B8 asked for the popup case to be tested through a real popup registry. The landed test builds `popupEntries` from a fixture fake, so a change to the real registry's entry shape (`popupWcId`, partition) would not turn the test red. Add one test that builds the predicate from the real registry module (`src/main/popup-registry.js`) with one registered popup.

## Evidence
- `test/unit/partition-in-use.test.js`
- Flight 1 flight log, the leg 02 deviation entry
- `missions/27-maintenance/flights/01-navigation-and-local-pdf-hardening/flight-debrief.md`, Deviations

## Corrective Action
Added one test to `test/unit/partition-in-use.test.js` that registers one popup in the real `createPopupRegistry` and builds the predicate with the `listForRecord` closure shape `main.js` uses. No source change.

## Verification
The new test is red when the real registry's entry field is renamed (neuter check), and green otherwise.

Result: green unmodified (5 pass). Neutered `popup-registry.js` `register` by renaming `popupWcId` in the entry: 1 fail. Renaming `partition` in the entry: 1 fail. Source reverted (`git diff` on `popup-registry.js` empty).

## Sign-Off
Independent Reviewer (squawk turnaround 2026-12-20): `[HANDOFF:confirmed]` on the batch diff, after one fix cycle for three text nits (0277 status, the 0274 placeholder, and one sentence in `docs/reveal-gate.md`). Committed as `squawk: turnaround 2026-12-20` on branch `squawk/turnaround-2026-12-20`.
