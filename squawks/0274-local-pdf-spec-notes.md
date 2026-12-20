# Squawk 0274: apply the Validator's notes to the `local-pdf` spec

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: —

## Report
The Validator of run `2026-12-20-00-08-36` (Mission 27 Flight 1) left three notes for `tests/behavior/local-pdf.md`:
- step 8 should state that the 404 document's census title is expected to be empty;
- step 8 should confirm the privacy panel is open before reading the Connection row;
- step 11's "no process remains" check has no stated command.

Apply all three. No behaviour change.

## Evidence
`tests/behavior/local-pdf/runs/2026-12-20-00-08-36.md`, the Validator closing section.

## Corrective Action
*(written at completion)*

## Verification
The spec rows are updated. `npm test` stays green.

## Sign-Off
*(written at completion)*
