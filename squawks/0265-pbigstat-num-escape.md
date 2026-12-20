# Squawk 0265: `pBigStat` interpolates `num` unescaped into `innerHTML`

**Status**: completed
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
The privacy panel's stat-card builder escapes its title and label but interpolates `num` raw into `innerHTML`. Today's callers appear to pass counts, but not every call site was verified. A future caller passing page-derived text would become an injection sink in the chrome. Coerce `num` (`Number(num)`, or `textContent` for that node). Source: maintenance report 2026-12-19, finding #49.

## Evidence
- `src/renderer/chrome/privacy-controller.js:645-647`: `` `<div class="ps-big ${num ? 'hot' : ''}">${num}</div>` ``.

## Corrective Action
`pBigStat` in `src/renderer/chrome/privacy-controller.js` now passes `num` through `escapeHtml`, the same escaper it uses for title and label. The three callers (Trackers `trk.count`, Third-party domains `tpCount`, Fingerprinting `fpTotal`) all pass numbers, and `escapeHtml(7)` is `'7'`, so their output is unchanged. The `hot` class test is untouched.

## Verification
Added `pBigStat: a markup-bearing num renders as escaped text...` to `test/unit/privacy-controller.test.js`: it drives the real panel render with a markup string as the third-party count and asserts the escaped text and no `<img`. It also asserts `7` and `0` render unchanged. Reverting the fix makes it fail (40 pass, 1 fail); with the fix, all 41 pass. Original plan: a unit test (fake DOM) that passes a string containing markup as `num` renders it inertly. The existing privacy-controller tests stay green.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: `escapeHtml(num)` is the only change in `pBigStat`; the `hot` class still keys off the raw value; output for 0 and 7 is unchanged; markup renders as text. Gates: `npm test` 8080 pass, 0 fail; typecheck, lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-c`
