# Squawk 0277: check that CLAUDE.md's `docs/` links resolve

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: —

## Report
After Mission 27 Flight 2, CLAUDE.md is a rule sheet with 26 links into `docs/`. Nothing checks them, so renaming a doc or a heading silently breaks a pointer.

The fix: add one test to `test/unit/claude-md-budget.test.js` (or a sibling) that parses the relative links in CLAUDE.md and checks two things:
- each linked file exists;
- each `#anchor` matches a heading slug in its target (GitHub rules: lowercase, punctuation stripped except `-` and `_`, spaces to `-`).

## Evidence
The Flight 2 debrief, from both crew members. The flight-review Reviewer had to check the links by hand.

## Corrective Action
*(written at completion)*

## Verification
The test is green. A neuter check is red: rename one anchor in a copy of the text.

## Sign-Off
*(written at completion)*
