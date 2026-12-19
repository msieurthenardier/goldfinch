# Squawk 0265: `pBigStat` interpolates `num` unescaped into `innerHTML`

**Status**: open
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
The privacy panel's stat-card builder escapes its title and label but interpolates `num` raw into `innerHTML`. Today's callers appear to pass counts, but not every call site was verified. A future caller passing page-derived text would become an injection sink in the chrome. Coerce `num` (`Number(num)`, or `textContent` for that node). Source: maintenance report 2026-12-19, finding #49.

## Evidence
- `src/renderer/chrome/privacy-controller.js:645-647`: `` `<div class="ps-big ${num ? 'hot' : ''}">${num}</div>` ``.

## Corrective Action
*(written at completion)*

## Verification
A unit test (fake DOM) that passes a string containing markup as `num` renders it inertly. The existing privacy-controller tests stay green.

## Sign-Off
*(written at completion)*
