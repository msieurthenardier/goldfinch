# Squawk 0261: Single-source the privacy panel cookie list caps

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
Main caps the site cookie list at 300, and the privacy panel renders 50 through three separate literals. Nothing ties them together, so a change to one silently desynchronises the "showing the first 50 of N" text. Source: maintenance report 2026-12-19, finding #53; sortie 12 debrief recommendation 5.

## Evidence
- `src/main/register-browser-ipc.js:858` `list.slice(0, 300)`.
- `src/renderer/chrome/privacy-controller.js:578`, `:581`, `:605`: the literal `50`, three times.

## Corrective Action
One constant per side, tied by a drift-guard test. `src/main/site-cookies.js` now owns `SITE_COOKIE_LIST_CAP = 300` (exported); `src/main/register-browser-ipc.js` slices with it. `src/renderer/chrome/privacy-controller.js` declares and exports `COOKIE_LIST_RENDER_CAP = 50`, replacing the three literals (the `> 50` test, the "showing the first N of M" text, the `slice`). Behaviour and text unchanged; no IPC or shared-module change.

## Verification
The caps come from one constant per side plus a drift-guard test (`test/unit/site-cookies.test.js`: render cap <= main cap, and a wrap-insensitive source scan that both sides use the constants with no numeric literal). Neuter-checked: changing either constant to violate the relationship fails the test. `npm test` 8082 tests, 8077 pass, 0 fail; typecheck, lint and format:check clean.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: 300 and 50 are each single-sourced, with unchanged text; the export does not touch the evaluate seam; the drift guard passes. Gates: `npm test` 8080 pass, 0 fail; typecheck, lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-c`
