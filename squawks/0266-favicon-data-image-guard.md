# Squawk 0266: Favicon `src` sinks: add the local `data:image` guard

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
CLAUDE.md's chrome-fetch invariant says favicons reach the chrome only as `data:` URLs fetched main-side. `bookmarks-bar.js` checks the `data:image` prefix before assigning one. The tab strip and the address-bar favicon assign the pushed value unchecked, so they rely entirely on main. Add the same local guard (defence in depth). `renderer.js` has zero line headroom (`RENDERER_LINE_BUDGET` 1448), so the renderer.js site must use a shared helper or move into a controller, and must not grow the file. Source: maintenance report 2026-12-19, finding #50.

## Evidence
- `src/renderer/chrome/tab-controller.js:1272`: `img.src = payload.favicon;`
- `src/renderer/renderer.js:1205`: `img.src = fav;`
- `src/renderer/chrome/bookmarks-bar.js:460`: the existing `data:image` check.

## Corrective Action
Added a pure helper `isDataImageUrl(value)` to `src/shared/url-safety.js` (string and `startsWith('data:image')`, the same case-sensitive prefix rule as `src/renderer/chrome/bookmarks-bar.js`). `src/renderer/chrome/tab-controller.js` (adopt path) now assigns `tab.favicon` and `img.src` only when `isDataImageUrl(payload.favicon)`. `src/renderer/renderer.js` `onTabFavicon` returns early (`if (!isDataImageUrl(fav)) return;`) in place of `if (!fav) return;`, so no favicon is assigned, same as the no-favicon case. The helper rides the existing `url-safety.js` import line, so `renderer.js` stays at 1448 counted lines (zero headroom kept, seam set untouched). `bookmarks-bar.js` was left as is.

## Verification
Tests: `test/unit/tab-controller.test.js` (adopt assigns `data:image/png`, refuses https, javascript:, `data:text/html`), `test/unit/url-safety.test.js` (helper unit test plus a wrap-insensitive source pin on the `renderer.js` guard). Each was neuter-verified (guard reverted, test failed, restored). `npm test` 8075/8080 pass, 0 fail, `seam-contract.test.js` green, typecheck, lint and format:check clean.

Original criteria: A unit test shows that a non-`data:image` favicon is not assigned at the tab-controller site. `seam-contract.test.js` stays green, with `renderer.js` at or under budget. `npm test` is green.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: `isDataImageUrl` matches the bookmarks-bar prefix test; a rejected value takes the old no-favicon path at both sites; `renderer.js` stays at 1448 lines and the 41-entry seam is unchanged. Gates: `npm test` 8080 pass, 0 fail; typecheck, lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-c`
