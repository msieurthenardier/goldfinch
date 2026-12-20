# Squawk 0274: apply the Validator's notes to the `local-pdf` spec

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: 2026-12-20

## Report
The Validator of run `2026-12-20-00-08-36` (Mission 27 Flight 1) left three notes for `tests/behavior/local-pdf.md`:
- step 8 should state that the 404 document's census title is expected to be empty;
- step 8 should confirm the privacy panel is open before reading the Connection row;
- step 11's "no process remains" check has no stated command.

Apply all three. No behaviour change.

## Evidence
`tests/behavior/local-pdf/runs/2026-12-20-00-08-36.md`, the Validator closing section.

## Corrective Action
Edited `tests/behavior/local-pdf.md` only. Step 8 now states the 404 document's census title is expected empty (no `<title>`; any non-empty title must not hold the token, per `titleForEntry` in `src/main/tab-entry-url.js`, wired at `guest-wiring.js` `page-title-updated`) and confirms the privacy panel is open before the Connection read. Step 11 names `pgrep -f` on the run's scratch path as the no-process check.

## Verification
Spec diff: steps 8 and 11 of `tests/behavior/local-pdf.md`. `npm test` green on the staged tree (8068 pass, 0 fail); `npm run format:check` clean. Live run deferred to the spec's next scheduled run.

## Sign-Off
Independent Reviewer (squawk turnaround 2026-12-20): `[HANDOFF:confirmed]` on the batch diff, after one fix cycle for three text nits (0277 status, the 0274 placeholder, and one sentence in `docs/reveal-gate.md`). Committed as `squawk: turnaround 2026-12-20` on branch `squawk/turnaround-2026-12-20`.
