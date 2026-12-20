# Squawk 0273: tighten the `beforeunload-navigation` spec's observables

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: 2026-12-20

## Report
The Validator of run `2026-12-20-00-04-45` (Mission 27 Flight 1) left three spec-quality notes for `tests/behavior/beforeunload-navigation.md`:
- "no dialog" is proven only by the `[unload-guard]` trace;
- the rows should assert the page's `__loadId` change, not only the address;
- each step should take its own trace baseline, so a line from an earlier step cannot satisfy a later one.

Apply all three to the spec rows. No behaviour change.

## Evidence
`tests/behavior/beforeunload-navigation/runs/2026-12-20-00-04-45.md`, the Validator closing section.

## Corrective Action
Spec-only edit to `tests/behavior/beforeunload-navigation.md` (no source change):
- "No dialog" now has two required observables: the `[unload-guard]` trace and timing (the tab URL and `__loadId` change within 5 s; `asked` is traced only when a dialog settles and an unanswered dialog holds the tab up to 60 s).
- Steps 3, 4 and 7 assert the page's `__loadId` change (or no change, step 7); the fixture sets `__loadId` per response.
- Every judged step takes a per-step `[unload-guard]` line-count baseline and judges only the lines after it; step 5's N is the step 6 baseline.

## Verification
Spec diff read: the rows name the new observables. `npm test` green on the staged tree (8068 pass, 0 fail), `npm run format:check` clean. Live run deferred to the spec's next scheduled run.

## Sign-Off
Independent Reviewer (squawk turnaround 2026-12-20): `[HANDOFF:confirmed]` on the batch diff, after one fix cycle for three text nits (0277 status, the 0274 placeholder, and one sentence in `docs/reveal-gate.md`). Committed as `squawk: turnaround 2026-12-20` on branch `squawk/turnaround-2026-12-20`.
