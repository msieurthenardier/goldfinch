# Squawk 0263: Add `// @ts-check` to nine new modules

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
`@ts-check` coverage slipped from 68.0% to 67.5% since 2026-11-18. The newest policy code is untyped, as are several small pure modules where adding the directive is cheap:
- Mission 26 policy core: `src/main/pdf-open-policy.js`, `src/main/download-markers.js`, `src/main/default-pdf-viewer.js`.
- Cheap pure modules: `src/preload/chrome-file-drop.js`, `src/shared/default-pdf-viewer-row-model.js`, `src/main/vault/gesture-verifier.js`, `src/main/vault/picker-context.js`, `src/main/vault/gesture-witness.js`, `src/main/automation/injected-input.js`.

Add the directive and fix only what it surfaces. If a file needs more than local JSDoc or casts, take it out of the batch and leave it for later (scope gate). Source: maintenance report 2026-12-19, finding #34.

## Evidence
- None of the nine files starts with `// @ts-check` (MAIN-6, VAULT-6, REND-6).
- `jsconfig.json` includes `src/**`.

## Corrective Action
Added `// @ts-check` as line 1 (before `'use strict';`, matching existing files) to all nine modules: `pdf-open-policy.js`, `download-markers.js`, `default-pdf-viewer.js`, `chrome-file-drop.js`, `default-pdf-viewer-row-model.js`, `gesture-verifier.js`, `picker-context.js`, `gesture-witness.js`, `injected-input.js`. The directive surfaced no errors in any file, so no JSDoc or cast changes were needed. No file left for later.

## Verification
On the staged tree: `npm run typecheck` clean; `npm test` 8085 tests, 8080 pass, 0 fail, 1 skipped; `npm run lint` clean; `npm run format:check` clean. No runtime change.

Original criteria: `npm run typecheck` is clean with the directive in each file kept. `npm test` stays green. No runtime change.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: `// @ts-check` is line 1 in all nine files, ahead of `'use strict'`; `jsconfig.json` (`checkJs: true`, `src/**/*.js`) covers them; typecheck surfaced nothing, so the directive is the only change. The directive matches the repo convention. Gates: `npm test` 8084 pass, 0 fail, 1 skipped; typecheck, lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-d`
