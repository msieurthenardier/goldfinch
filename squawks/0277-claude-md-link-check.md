# Squawk 0277: check that CLAUDE.md's `docs/` links resolve

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: 2026-12-20

## Report
After Mission 27 Flight 2, CLAUDE.md is a rule sheet with 26 links into `docs/`. Nothing checks them, so renaming a doc or a heading silently breaks a pointer.

The fix: add one test to `test/unit/claude-md-budget.test.js` (or a sibling) that parses the relative links in CLAUDE.md and checks two things:
- each linked file exists;
- each `#anchor` matches a heading slug in its target (GitHub rules: lowercase, punctuation stripped except `-` and `_`, spaces to `-`).

## Evidence
The Flight 2 debrief, from both crew members. The flight-review Reviewer had to check the links by hand.

## Corrective Action
Added `test/unit/claude-md-links.test.js`. CLAUDE.md has no relative Markdown links (its only `[..](..)` is https), so the test checks both real Markdown links and the sheet's actual convention: a backticked `docs/*.md` path, optionally followed by a section name in italics. The file must exist (repo root); an `#anchor` must equal a heading slug (GitHub rules); an italic section name may be the lead words of a longer heading (`*a11y audit*` vs `a11y audit (npm run a11y)`). The `docs/releases/vX.Y.Z.md` pattern is skipped. No real link is broken today.

## Verification
The test is green. Neuter check: a second test in the file renames `*The upgrade*` in a copy of the text and asserts the checker reports the vault.md heading as missing; it passes, so the check goes red on a broken anchor.

## Sign-Off
Independent Reviewer (squawk turnaround 2026-12-20): `[HANDOFF:confirmed]` on the batch diff, after one fix cycle for three text nits (0277 status, the 0274 placeholder, and one sentence in `docs/reveal-gate.md`). Committed as `squawk: turnaround 2026-12-20` on branch `squawk/turnaround-2026-12-20`.
