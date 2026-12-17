# Squawk 0244: web-compat-pdf spec wording and evidence amendments from its first run

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-17
**Completed**: —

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
*(written at completion)*

## Verification
The spec still validates against ARTIFACTS.md's Behavior Test format, and every new note matches an observation recorded in the run log. A re-run is optional; it is the next natural run.

## Sign-Off
*(written at completion)*
