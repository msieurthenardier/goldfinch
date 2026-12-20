# Squawk 0244: web-compat-pdf spec wording and evidence amendments from its first run

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-17
**Completed**: 2026-12-20

## Report
The rewritten `web-compat-pdf` spec passed 18/18 on its first run (Mission 26 Flight 1). The Validator recommended ten amendments; they change wording and evidence only, no behavior. Without them, the next Executor has to reinvent the same evidence choices. Apply them to `tests/behavior/web-compat-pdf.md`:

1. Step 1: time T0, `openTab`, capture and T1 in a single script call.
2. Step 3: name the observable (page indicator or scrollbar).
3. Step 4: say whether the address comes from `#address` or the census.
4. Step 7: say how to go back (`goBack`).
5. Step 9: require attribution per sub-action, from listing files.
6. Steps 8a, 10b and 11: count files rather than match names (`file (n).txt`).
7. Step 10b: `navigate` is expected to return `ERR_FAILED (-2)`.
8. Steps 10b and 13: `document.hasFocus()` may read false; that is not a focus-row failure there.
9. Step 14: drop the console half of the evidence (the apparatus has no console reader).
10. Ordering note: tabs accumulate, so re-activate tab 3 before steps 12 and 13.

## Evidence
- `tests/behavior/web-compat-pdf/runs/2026-12-17-14-32-10.md` — "Validator closing" (the ten items) and the checkpoint notes for 1, 4, 9, 10b, 13, 14.
- `missions/26-pdf-viewer/flights/01-pdf-links-open/flight-debrief.md` — Action Items.

## Corrective Action
1. Step 1: T0, `openTab`, capture and T1 now required in a single script call (run log checkpoint 1: the split-process attempt measured about 5 s, the single script 942 ms).
2. Step 3: already named the page indicator and the 1/3 to 2/3 move (Mission 27 rewrite); no change.
3. Step 4: address source stated (census or `#address`, say which); checkpoint 4 used the census.
4. Step 7: back is MCP `goBack` (checkpoint 7).
5. Step 9: per-sub-action before/after listings required, judged from listing files, not a driver counter (checkpoint 9 counter bug).
6. Steps 8a, 10b, 11: judged by file count, names are `file (n).txt` (checkpoints 8a, 10b, 11).
7. Step 10b: `ERR_FAILED (-2)` was already stated; no change.
8. Steps 10b and 13: note that `document.hasFocus()` may read false and is not a focus-row failure (checkpoints 10b, 13).
9. Step 14: the spec already had no console half; added an explicit note that the apparatus has no console reader and the run log says so (checkpoint 14).
10. Ordering note: tabs accumulate; re-activate the PDF tab before steps 12 and 13. Gap: the run log names tab 3 (the step 5 tab, `/doc-octet.pdf`, checkpoint 12) but not the activation call; wording says "the step 5 tab".
No gaps otherwise; items 2 and 7 were already applied by earlier runs.

## Verification
The spec keeps Intent, Preconditions, Observables Required, the Steps table (numbering and columns intact) and Out of Scope; no step's test changed. Each new note matches a run-log observation (checkpoints 1, 4, 7, 8a, 9, 10b, 11, 13, 14). Gates on the staged tree: `npm test` 8084 pass, 0 fail, 1 skipped, 4 todo; `npm run lint` clean; `npm run format:check` clean. A re-run is optional.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff plus one fix-cycle re-review, 2026-12-20
**Verdict**: confirmed: each amendment matches an observation in the 2026-12-17 run log (spot-checked checkpoints 1, 4, 8a, 9, 10b, 13, 14 and the ordering note); only notes were appended to Actions and Expected Results cells, so no step tests anything different; the spec keeps every required section and its column count. Items 2 and 7 were already in the spec; the step 12/13 re-activation call is not in the log and is recorded as a gap, not invented. Gates: `npm test` 8084 pass, 0 fail, 1 skipped; lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-e`
