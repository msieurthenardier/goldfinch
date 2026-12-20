# Squawk 0267: `jars-client.js` decides tab type by reading `.trusted`

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
CLAUDE.md *Recurring module shapes*: "Decide tab type with `isInternalTab()`/`isWebTab()`, never by reading `.trusted`". `jars-client.js` still skips internal tabs via `tab.trusted`. Swap it for the predicate. Source: maintenance report 2026-12-19, finding #52.

## Evidence
- `src/renderer/chrome/jars-client.js:21`: `if (tab.trusted || (tab.container && tab.container.burner)) continue;`

## Corrective Action
`src/renderer/chrome/jars-client.js` `refreshOpenTabJars` now skips internal tabs with the already-injected `isInternalTab(tab)` predicate instead of reading `tab.trusted`; the burner clause is unchanged. No construction or injection change (the dependency was already destructured). The predicate is container-based (`container.id === 'internal'` or the internal partition), set together with `trusted` at the trusted `createTab` branch, so the two agree for every real tab.

## Verification
A jars-client unit test that covers an internal tab and a web tab gives the same results. `npm test` is green.

`test/unit/jars-client.test.js`: the harness predicate is now container-based like the real one, and a new test gives an internal tab (`trusted: false`), a burner tab and a web tab (`trusted: true`) where `.trusted` disagrees with the predicate; internal and burner are skipped, the web tab is refreshed. Neuter-verified: restoring `tab.trusted` fails the new test.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: the one-line switch to the injected `isInternalTab`; the harness predicate is consistent with the real one; the new test separates `.trusted` from the predicate. Gates: `npm test` 8080 pass, 0 fail; typecheck, lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-c`
