# Squawk 0275: apply the Validator's notes to the `web-compat-pdf` spec

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: 2026-12-20

## Report
The Validators of runs `2026-12-19-17-47-04` and `2026-12-20-00-17-41` repeated these notes for `tests/behavior/web-compat-pdf.md`:
- Step 10b should state that MCP `navigate` to an address that becomes a download answers `ERR_FAILED (-2)` while the file saves. Step 4's "no ERR_FAILED" wording invites confusion.
- Steps 3 and 9 should name a concrete observable, such as the viewer's page number, instead of a capture difference.
- Step 14 should use a positive refusal observable where one exists.
- Each step should give its expected cumulative download count.

## Evidence
`tests/behavior/web-compat-pdf/runs/2026-12-20-00-17-41.md`, the Validator closing section.

## Corrective Action
Spec-only edits to `tests/behavior/web-compat-pdf.md`: step 10b states the expected `ERR_FAILED (-2)` and step 4 now says why it differs; step 3 uses the viewer page indicator (1 / 3 to 2 / 3); step 9 uses the unchanged count and five trace lines; step 14 states no positive refusal observable exists (`guardNav` only prevents default, no trace) so absence is the observable; steps 3-14 state the cumulative download count (1, 2, 5, 5, 5, 5, 5, 7, 8, ending at 8, derived from the 2026-12-20-00-17-41 run).

## Verification
The spec diff (`git diff --cached tests/behavior/web-compat-pdf.md`). `npm test` green on the staged tree (8068 pass, 0 fail, 1 skipped, 4 todo); `format:check` clean. Live run deferred to the spec's next scheduled run.

## Sign-Off
Independent Reviewer (squawk turnaround 2026-12-20): `[HANDOFF:confirmed]` on the batch diff, after one fix cycle for three text nits (0277 status, the 0274 placeholder, and one sentence in `docs/reveal-gate.md`). Committed as `squawk: turnaround 2026-12-20` on branch `squawk/turnaround-2026-12-20`.
