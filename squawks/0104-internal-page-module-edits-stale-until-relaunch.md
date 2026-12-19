# Squawk 0104: Edited internal-page ES modules stay stale in a running dev session until relaunch

**Status**: completed
**Type**: defect
**Severity**: routine
**Reported**: 2026-09-23
**Completed**: 2026-12-19

## Report

In a long-running `npm run dev:automation` session, editing a `goldfinch://`
internal page's ES module on disk and then reloading the page
(`location.reload()`, including `reload(true)`) keeps executing the OLD module.
A cache-busted `import('/<module>.js?bust=…')` returns the new source, while the
plain specifier returns the old one, so the stale copy is renderer-side (the
module map or HTTP cache for the internal session), not the main-process
resolver. Found during Mission 22 F1's HAT (H3): a controller edit took effect
only after a full app relaunch. Oddly, an earlier edit in the same session (H1)
did appear after a reload, so the trigger isn't fully characterized.

Impact: dev-workflow only (a packaged build never edits `src/` at runtime), but
it silently shows a developer or operator old behavior during a live HAT.
Options: send `Cache-Control: no-store` on internal responses in dev (see
`src/main/main.js` `handleInternal`, where the CSP is stamped), or document "relaunch
after editing internal-page JS" in `docs/dev-testing.md`. Choose one after a
quick repro. If the fix touches the internal-page response headers
(security-reviewed surface), escalate rather than change them inline.

## Evidence

- `missions/22-find-it-in-the-vault/flights/01-vault-filter/flight-log.md`,
  hat-and-alignment H3 entry: the reload-vs-cache-busted-import observation on
  `/vault-filter-controller.js`.
- `src/main/main.js` `handleInternal` reads the file per request via `net.fetch`
  and stamps `INTERNAL_CSP`. No explicit cache headers were observed on that path
  (unverified: confirm at repro).

## Corrective Action
Completed as documented; no code change. The squawk offered two fixes: `Cache-Control: no-store` on internal responses, or a documented workaround. The documented workaround already exists in `docs/dev-testing.md` *Internal-page dev loop* (~160-166), added in `5eaec48` (2026-09-02): "Plain reload serves stale modules … **Close the tab and reopen it** — a fresh renderer process refetches from disk. No app relaunch is needed". The header option was not taken. It changes the internal-page response path, a security-reviewed surface, and this squawk said to escalate rather than change it inline. Nobody reported the stale-module problem again in the 87 days it stayed open.

Note: that documentation predates this squawk (2026-09-23). The H3 observation ("only a full relaunch") may not have tried closing and reopening the tab, and the H1/H3 inconsistency was never characterised. If a closed-and-reopened tab is ever seen serving a stale module, log a new defect against the documented workaround.

## Verification
At 2026-12-19, the maintenance backlog triage checked the code and docs: `docs/dev-testing.md` *Internal-page dev loop* states the workaround, and `handleInternal` still sends no cache headers (unchanged surface).

## Sign-Off
**Reviewer**: routine-maintenance backlog triage agent (2026-12-19), independent of the Flight Director; the operator approved completing it at report review
**Verdict**: confirmed (documented-workaround disposition; no code change)
**Commit**: 5eaec48 (the documentation)
