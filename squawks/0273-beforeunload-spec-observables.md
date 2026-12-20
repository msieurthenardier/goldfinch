# Squawk 0273: tighten the `beforeunload-navigation` spec's observables

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: —

## Report
The Validator of run `2026-12-20-00-04-45` (Mission 27 Flight 1) left three spec-quality notes for `tests/behavior/beforeunload-navigation.md`:
- "no dialog" is proven only by the `[unload-guard]` trace;
- the rows should assert the page's `__loadId` change, not only the address;
- each step should take its own trace baseline, so a line from an earlier step cannot satisfy a later one.

Apply all three to the spec rows. No behaviour change.

## Evidence
`tests/behavior/beforeunload-navigation/runs/2026-12-20-00-04-45.md`, the Validator closing section.

## Corrective Action
*(written at completion)*

## Verification
The spec's rows name the new observables. `npm test` stays green (`path-hygiene`). Run the spec once.

## Sign-Off
*(written at completion)*
