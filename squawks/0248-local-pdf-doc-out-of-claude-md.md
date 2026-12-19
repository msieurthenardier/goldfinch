# Squawk 0248: move CLAUDE.md's "Local PDFs" paragraph to `docs/local-pdf.md`

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-18
**Completed**: —

## Report
The "Local PDFs — the `goldfinch-file` scheme" paragraph in CLAUDE.md is one paragraph of about 1,540 words. It is accurate but hard to maintain, and it is loaded into every session.

The fix:
- Move the full text to a new `docs/local-pdf.md`, beside `docs/vault.md` and `docs/mcp-automation.md`.
- In CLAUDE.md, keep a short paragraph with the invariants that must not be broken: never widen `isSafeTabUrl` / `guardNav`; the token is 192-bit lowercase hex and never displayed; the one re-arm site; the scheme registered with exactly `{ standard, secure }`; the intake split; the drop scope. Add a pointer to the doc.

No behaviour changes.

## Evidence
`CLAUDE.md:66`, "**Local PDFs — the `goldfinch-file` scheme (Mission 26 Flight 2, …)**" (a `grep … | wc -w` count gives 1,540 words). Flight 2 debrief, Recommendation 4; raised by both debrief crew members.

## Corrective Action
*(written at completion)*

## Verification
`timeout 600 npm test` stays green: `path-hygiene` and any CLAUDE.md-citing pins. `npm run format:check` is clean. Every fact in the old paragraph is in the new doc (a diff read by the Reviewer).

## Sign-Off
*(written at completion)*
