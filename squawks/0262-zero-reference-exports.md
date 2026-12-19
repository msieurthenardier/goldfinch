# Squawk 0262: Remove 14 new zero-reference exports

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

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
*(written at completion)*

## Verification
Re-grep each name before removing it. `npm test`, `typecheck` and `lint` stay green.

## Sign-Off
*(written at completion)*
