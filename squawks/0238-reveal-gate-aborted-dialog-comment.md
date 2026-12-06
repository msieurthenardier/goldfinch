# Squawk 0238: The reveal gate's comment on an aborted dialog is out of date from Electron 45.5.0

**Status**: deferred
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-06
**Completed**: —

## Report

Electron 45.5.0 changed `dialog.showMessageBox()`: with an aborted `signal`, the result now includes `response`
(electron/electron#55967, a backport of #55952). The reveal gate's result handler still says "An already-aborted signal
resolves with no `response` key". Behaviour is unaffected, for two reasons:

- `finish()` settles once, and every abort is raised from inside `finish` after the decision is set, so a late
  result is ignored.
- `result.response ?? result.cancelId` still reads Cancel if one were consumed.

Only the comment and the matching test name describe the old Electron.

## Evidence

- `src/main/reveal-gate.js`, the `showConfirm(...).then` handler: "// An already-aborted signal resolves with no
  `response` key."
- `src/main/reveal-gate.js` `finish`: `if (finished) return;`, and `controller.abort()` runs only inside `finish`.
- `test/unit/reveal-gate.test.js`: "AC4: only the affirmative index confirms; the already-aborted shape (no response
  key) is a refusal".
- Electron v45.5.0 release notes: "Fixed `dialog.showMessageBox()` omitting `response` with an aborted `signal`."

Expected fix:
- Reword the comment to cover both shapes: older Electron omits `response`, and 45.5.0 and later include it. Either
  way the abort has already settled the decision.
- Keep the AC4 test, because the no-`response` shape stays a valid defensive case. Optionally add a case where an
  aborted result carries `response: 1` after the slot was already settled, to pin that a late affirmative result
  cannot confirm.

## Corrective Action

## Verification

## Sign-Off

## Disposition

**Deferred**: this was found while picking up Dependabot #316 (Electron 45.4.1 → 45.5.0). Revisit once that bump is on
`main`. Before then the comment is still accurate.
