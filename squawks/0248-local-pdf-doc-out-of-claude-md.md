# Squawk 0248: move CLAUDE.md's "Local PDFs" paragraph to `docs/local-pdf.md`

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-18
**Completed**: 2026-12-20

## Report
The "Local PDFs — the `goldfinch-file` scheme" paragraph in CLAUDE.md is one paragraph of about 1,540 words. It is accurate but hard to maintain, and it is loaded into every session.

The fix:
- Move the full text to a new `docs/local-pdf.md`, beside `docs/vault.md` and `docs/mcp-automation.md`.
- In CLAUDE.md, keep a short paragraph with the invariants that must not be broken: never widen `isSafeTabUrl` / `guardNav`; the token is 192-bit lowercase hex and never displayed; the one re-arm site; the scheme registered with exactly `{ standard, secure }`; the intake split; the drop scope. Add a pointer to the doc.

No behaviour changes.

## Evidence
`CLAUDE.md:66`, "**Local PDFs — the `goldfinch-file` scheme (Mission 26 Flight 2, …)**" (a `grep … | wc -w` count gives 1,540 words). Flight 2 debrief, Recommendation 4; raised by both debrief crew members.

## Corrective Action
The full paragraph moved, word for word, to `docs/local-pdf.md` (sections: scheme and registration, token store and handler, downloads of a `goldfinch-file:` address, suspend/re-arm/delete, the session-keyed residual and partition predicate, intake, display, the chrome half, drop onto the chrome, the DD8 invariant, the PDF-viewer carve-out, the Default PDF viewer reference). CLAUDE.md keeps one invariants block naming the pins and linking the doc. Done in Mission 27 Flight 2 leg 01, with `docs/download-policy.md` and the `claude-md-budget.test.js` size pin.

## Verification
`timeout 600 npm test` stays green: `path-hygiene` and any CLAUDE.md-citing pins. `npm run format:check` is clean. Every fact in the old paragraph is in the new doc (a diff read by the Reviewer). Run on the staged tree: `npm test`, `typecheck`, `lint`, `format:check` green; a word-level diff finds every word of the old text in the new docs.

## Sign-Off
flight-end Reviewer (Mission 27 Flight 2): `[HANDOFF:confirmed]` after one fix cycle (2026-12-20). Its no-loss audit checked 826 sentences of the old CLAUDE.md and found no real loss.
