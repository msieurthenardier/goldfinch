# Squawk 0262: Remove 14 new zero-reference exports

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
Squawk 0214 cleared the last batch of dead exports. Since then, these exports have gained no reference anywhere in `src/` or `test/` (or none outside their own module):
- `DESKTOP_FILE`, `PDF_MIME` (`default-pdf-viewer.js`)
- `DISPLAY_PATH_MAX_CHARS`, `DISPLAY_NAME_MAX_CHARS` (`launch-files.js`)
- `HANDLE_BYTES` (`local-pdf-store.js`)
- `isNotSecure` (`src/shared/site-security.js:110`)
- `MAX_TAG_LENGTH`
- `DOWNLOAD_STARTED_HINT`, `DOWNLOAD_FAILED_HINT`
- `MAX_LAUNCH_URLS`
- `WEB_CHROME_ACTIONS`, `INTERNAL_CHROME_ACTIONS`
- `splitSequence` (`src/shared/tab-cycle.js:88`)

Un-export them, or delete them where the value is unused. Keep any that a pinned test reads. Source: maintenance report 2026-12-19, finding #33.

## Evidence
- A grep of each name across `src/` and `test/` (MAIN-5, REND-7) finds no reference, or none outside the defining module.

## Corrective Action
All 13 names re-grepped (word-boundary) across `src/`, `test/`, `scripts/`, `docs/`, root config and `.d.ts`: no reference outside the defining module (only historical mission text mentions `isNotSecure`). The list names 14 items but 13 distinct names are enumerated here; all handled.
- `src/main/default-pdf-viewer.js:DESKTOP_FILE`: un-exported (used at line 52).
- `src/main/default-pdf-viewer.js:PDF_MIME`: deleted (unused even in-module; the xdg-mime argument arrays keep their literal `application/pdf`, pinned by `default-pdf-viewer.test.js`).
- `src/main/launch-files.js:DISPLAY_PATH_MAX_CHARS`, `DISPLAY_NAME_MAX_CHARS`: un-exported (both used in-module).
- `src/main/local-pdf-store.js:HANDLE_BYTES`: un-exported (used in `randomBytes`).
- `src/shared/site-security.js:isNotSecure`: deleted with its JSDoc (unused anywhere).
- `src/shared/update-version.js:MAX_TAG_LENGTH`: un-exported (used in-module).
- `src/shared/update-notice-model.js:DOWNLOAD_STARTED_HINT`, `DOWNLOAD_FAILED_HINT`: un-exported (used in-module).
- `src/shared/launch-urls.js:MAX_LAUNCH_URLS`: un-exported (used in `filterLaunchUrls`).
- `src/shared/guest-forward-allowlist.js:WEB_CHROME_ACTIONS`, `INTERNAL_CHROME_ACTIONS`: removed from `module.exports` (used by `isChromeActionForwardable`).
- `src/shared/tab-cycle.js:splitSequence`: removed from the `export` list (used by `planTab`, `boundaryTarget`).
None kept.

## Verification
Re-grepped each name before removal. After `git add -A && npm run format`: `npm test` 8085 tests, 8080 pass, 0 fail, 1 skipped; `npm run typecheck` clean; `npm run lint` clean (after deleting the unused `PDF_MIME` the first run flagged); `npm run format:check` clean.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: all 13 names re-grepped (src, test, scripts, docs, root configs, .github) with no reference outside their own module; 11 un-exported and still used in-module, `PDF_MIME` and `isNotSecure` deleted as wholly unused; xdg-mime argument arrays unchanged; `guest-forward-allowlist.js` stays CJS; no behaviour change. Gates: `npm test` 8084 pass, 0 fail, 1 skipped; typecheck, lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-d`
