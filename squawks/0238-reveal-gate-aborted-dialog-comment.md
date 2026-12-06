# Squawk 0238: The reveal gate's comment on an aborted dialog is out of date from Electron 45.5.0

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-06
**Completed**: 2026-12-06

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

- `src/main/reveal-gate.js`: the result handler's comment now covers both shapes (Electron before 45.5.0 omits
  `response`; 45.5.0 and later include it) and says the result is ignored because `finish` already settled the decision.
  No behaviour change.
- `test/unit/reveal-gate.test.js`: the AC4 test is renamed (assertions unchanged) to say the no-`response` shape is what
  older Electron returns. One new test: after a main-frame commit settled the first request as `gone`, a second request
  holds the window's slot; a late `response: 1` from the first dialog does not confirm, does not release the second
  request's slot, does not abort its signal, and stores no grant.

## Verification

- Neuter check: with the settle-once guard in `finish` (`if (finished) return;`) replaced by `if (false) return;`, the new
  test fails (44 tests, 1 fail); with the guard restored it passes (44 pass, 0 fail).
- Gates on the staged tree: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` (see the hand-off).

## Sign-Off

**Reviewer**: Reviewer agent (independent, diff-scoped review)
**Verdict**: confirmed, no issues. `reveal-gate.js` changes one comment and no code; the comment matches `finish()` (settle-once, every `controller.abort()` raised inside it after `finished = true`) and the result handler. The AC4 test keeps its assertions under an accurate name. The new test uses the file's existing helpers, adds no production seam, and fails with the settle-once guard neutered (43 pass, 1 fail), independently re-run by the Reviewer. Gates on the staged tree: `npm test` 7,583 pass, 0 fail; typecheck, lint and format:check clean.
**Commit**: the `squawk/0238: …` commit on `squawk/0238-reveal-gate-aborted-dialog-comment`

## Disposition

**Completed**: Electron 45.6.0 reached `main` in #316/#323, which was the revisit trigger.
