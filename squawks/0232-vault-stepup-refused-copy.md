# Squawk 0232: The refused step-up sheet has placeholder copy

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-05
**Completed**: 2026-12-05

## Report

Mission 25 Flight 1 made the `vault-stepup` sheet refuse an unknown mode instead of falling back to minting a key.
In that state the input and submit are disabled, and the error line reads `This action isn't available.`. The rest
of the card's copy was chosen during implementation and never specified:

- the lede is empty;
- the disabled submit button reads `Unavailable`.

No current opener produces the refused state, so no operator sees it today. It should still read deliberately: a
lede saying the request could not be recognised and nothing was changed, and a submit label consistent with the
card's other modes (or the submit hidden). Cancel stays the way out. Source: the Mission 25 Flight 1 debrief, Action
Items.

## Evidence

- `src/renderer/menu-overlay.js:1583-1585`, in `applyStepupMode`:
  `} else if (mode === 'refused') { vaultStepup.lede.textContent = ''; vaultStepup.submit.textContent = 'Unavailable';`
- The error copy is at `src/renderer/menu-overlay.js:1451` (`vaultStepupErrorCopy`).
- Tests: `test/unit/vault-stepup-modes.test.js` covers the refused routing. A copy assertion can be added there.

Copy only. The refused routing, the disabled controls, and the top-of-submit guard (`:1472`) must not change.

## Corrective Action

`applyStepupMode` (`src/renderer/menu-overlay.js`) refused branch now sets the lede to "This request wasn't recognised, so nothing was changed. Close this and try again from the vault page." and the submit is hidden via the `hidden` class (`classList.toggle('hidden', refused)`, run on every mode so a same-type replace restores it). Routing, disabled controls, the submit guard and other modes' copy are unchanged. Test added in `test/unit/vault-stepup-modes.test.js`.

## Verification

On the staged tree: `npm run format`, `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` all pass; `git diff --cached --stat src/renderer/renderer.js` empty. New test asserts the refused lede, hidden/disabled submit, and that a following `rotate-admin` replace restores the submit with its own label.

## Sign-Off

**Reviewer**: Reviewer agent (independent, diff-scoped batch review of the 2026-12-05 turnaround)
**Verdict**: confirmed, no issues. Only the refused branch's copy changed, and the submit is hidden with `.hidden` (`display: none !important`, `menu-overlay.css:40`, loaded by `menu-overlay.html:7`). The toggle runs on every mode, so a same-type replace restores the submit (tested). The refused routing, the disabled controls and Cancel focus are unchanged, and the focus cycle already skips disabled elements. **By-eye check optional**: no opener produces this state. Gates at review as for 0231.
**Commit**: the `squawk: turnaround 2026-12-05` commit on `squawk/turnaround-2026-12-05`

## Disposition
