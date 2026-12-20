# Squawk 0247: the `local-pdf` behavior test has no step for Back skipping an entry made without a click

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-18
**Completed**: 2026-12-20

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
- `tests/behavior/local-pdf.md` step 8b: new sub-step (f). From the PDF, `navigate` to the `http:` page, one `history.pushState` with no click, one chrome `#back` click; expects the PDF (`application/pdf`, path in the bar, `history.length` 3 as the evidence of the extra entry). Checkpoints (a)-(e) and step numbers are unchanged.
- `docs/electron-bump-checklist.md` (where the re-run list now lives; CLAUDE.md was slimmed in Mission 27 and is untouched): the `local-pdf` row of the every-bump specs table names the premise, and the measured-premises table has a new row (code site `src/main/local-pdf-tab.js` `rearmFor`, called from `register-tab-ipc.js` `runNavigateVerb` `goBack`/`goForward`; verifying step 8b (f); measured 45.8.2). The squawk's cited `register-tab-ipc.js` `rearmLocalPdfFor` is now `local-pdf-tab.js` `rearmFor`.

## Verification
- Live check of step 8b (f) only, in Goldfinch dev mode (`dev:automation` + `DEV_MINT`, admin key, `connectAutomation()` env-key script), isolated profile under `<session-scratch>/live0247` (scratch `HOME`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`), `real.pdf` from `make-fixtures.mjs` handed over by a second `dev-launch.mjs`. No registered MCP server was used.
  - The tab showed `application/pdf`. After `navigate` to the local `http:` page, `history.length` was 2; after one `history.pushState({}, '', '#pushed')` with no click it was 3 (the extra entry exists).
  - One chrome `#back` click landed on the PDF: `goldfinch-file://31c15268…/real.pdf` (token shown to 8 hex characters), `document.contentType` `application/pdf`, the address bar and the census `url` showing the file path, never the token. A second Back did nothing (index 0). So Chromium skipped the no-click entry and `rearmFor` re-armed the PDF, as designed.
  - The real dev profile's `app.db` mtime was unchanged before and after; every process started for the check was stopped by PID and `pgrep -f live0247` returned nothing (re-confirmed by the Flight Director).
- A full `/mission-control:behavior-test local-pdf` run is the next natural run.
- Gates on the staged tree: `npm test` 8084 pass, 0 fail, 1 skipped; `npm run lint` and `npm run format:check` clean.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff plus one fix-cycle re-review, 2026-12-20
**Verdict**: confirmed: sub-step 8b (f) follows the (a)–(e) style and matches `local-pdf-tab.js` `rearmFor` and its `goBack`/`goForward` callers in `register-tab-ipc.js`; the expected result never shows the token; the checklist rows keep their tables' column shape and the 45.8.2 version matches `package.json`. Fix cycle 1: the live-check result was added to Verification and re-reviewed (no full token, no user paths). Gates: `npm test` 8084 pass, 0 fail, 1 skipped; lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-e`
