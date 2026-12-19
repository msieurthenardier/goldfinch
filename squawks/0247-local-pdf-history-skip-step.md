# Squawk 0247: the `local-pdf` behavior test has no step for Back skipping an entry made without a click

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-18
**Completed**: —

## Report
Mission 26 Flight 2's leg 7 (`local-pdf-history-rearm`) has the chrome's Back and Forward scan EVERY earlier or later history entry. The scan exists because Chromium skips entries created without user activation. That skip was seen only in the leg 7 live smoke: the unit tests use fake entries, and step 8b of `tests/behavior/local-pdf.md` never builds such an entry. An Electron bump could change the behaviour with nothing failing.

The fix:
- add a sub-step to 8b: from the PDF, open an `http:` page, make one `history.pushState` entry without a click, then click the chrome's `#back` and expect the PDF (`application/pdf`, path in the bar);
- name this premise in CLAUDE.md's Electron-bump re-run sentence, beside the existing `local-pdf` clause.

## Evidence
- `src/main/register-tab-ipc.js:1336`, `rearmLocalPdfFor` (scans from `getActiveIndex()`, :1346).
- `tests/behavior/local-pdf.md`, step `8b` (sub-steps a–e; none creates an entry without a click).
- `CLAUDE.md:159`, "re-runs the `local-pdf` behavior spec (the viewer on an app scheme with `{ standard, secure }`; host lowercasing)".
- The source finding: the Flight 2 flight log, Leg 7 live smoke (skipped-entry row and FD ruling). Flight 2 debrief, Recommendation 2.

## Corrective Action
*(written at completion)*

## Verification
Run `/mission-control:behavior-test local-pdf` (dev launch, per the spec's Preconditions): the new sub-step passes. `npm run format:check` is clean.

## Sign-Off
*(written at completion)*
