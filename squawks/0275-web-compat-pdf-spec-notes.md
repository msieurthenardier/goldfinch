# Squawk 0275: apply the Validator's notes to the `web-compat-pdf` spec

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: —

## Report
The Validators of runs `2026-12-19-17-47-04` and `2026-12-20-00-17-41` repeated these notes for `tests/behavior/web-compat-pdf.md`:
- Step 10b should state that MCP `navigate` to an address that becomes a download answers `ERR_FAILED (-2)` while the file saves. Step 4's "no ERR_FAILED" wording invites confusion.
- Steps 3 and 9 should name a concrete observable, such as the viewer's page number, instead of a capture difference.
- Step 14 should use a positive refusal observable where one exists.
- Each step should give its expected cumulative download count.

## Evidence
`tests/behavior/web-compat-pdf/runs/2026-12-20-00-17-41.md`, the Validator closing section.

## Corrective Action
*(written at completion)*

## Verification
The spec rows are updated. `npm test` stays green.

## Sign-Off
*(written at completion)*
