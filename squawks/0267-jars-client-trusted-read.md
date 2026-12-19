# Squawk 0267: `jars-client.js` decides tab type by reading `.trusted`

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
CLAUDE.md *Recurring module shapes*: "Decide tab type with `isInternalTab()`/`isWebTab()`, never by reading `.trusted`". `jars-client.js` still skips internal tabs via `tab.trusted`. Swap it for the predicate. Source: maintenance report 2026-12-19, finding #52.

## Evidence
- `src/renderer/chrome/jars-client.js:21`: `if (tab.trusted || (tab.container && tab.container.burner)) continue;`

## Corrective Action
*(written at completion)*

## Verification
A jars-client unit test that covers an internal tab and a web tab gives the same results. `npm test` is green.

## Sign-Off
*(written at completion)*
