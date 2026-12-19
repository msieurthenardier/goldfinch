# Squawk 0266: Favicon `src` sinks: add the local `data:image` guard

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
CLAUDE.md's chrome-fetch invariant says favicons reach the chrome only as `data:` URLs fetched main-side. `bookmarks-bar.js` checks the `data:image` prefix before assigning one. The tab strip and the address-bar favicon assign the pushed value unchecked, so they rely entirely on main. Add the same local guard (defence in depth). `renderer.js` has zero line headroom (`RENDERER_LINE_BUDGET` 1448), so the renderer.js site must use a shared helper or move into a controller, and must not grow the file. Source: maintenance report 2026-12-19, finding #50.

## Evidence
- `src/renderer/chrome/tab-controller.js:1272`: `img.src = payload.favicon;`
- `src/renderer/renderer.js:1205`: `img.src = fav;`
- `src/renderer/chrome/bookmarks-bar.js:460`: the existing `data:image` check.

## Corrective Action
*(written at completion)*

## Verification
A unit test shows that a non-`data:image` favicon is not assigned at the tab-controller site. `seam-contract.test.js` stays green, with `renderer.js` at or under budget. `npm test` is green.

## Sign-Off
*(written at completion)*
