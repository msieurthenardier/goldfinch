# Squawk 0263: Add `// @ts-check` to nine new modules

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
`@ts-check` coverage slipped from 68.0% to 67.5% since 2026-11-18. The newest policy code is untyped, as are several small pure modules where adding the directive is cheap:
- Mission 26 policy core: `src/main/pdf-open-policy.js`, `src/main/download-markers.js`, `src/main/default-pdf-viewer.js`.
- Cheap pure modules: `src/preload/chrome-file-drop.js`, `src/shared/default-pdf-viewer-row-model.js`, `src/main/vault/gesture-verifier.js`, `src/main/vault/picker-context.js`, `src/main/vault/gesture-witness.js`, `src/main/automation/injected-input.js`.

Add the directive and fix only what it surfaces. If a file needs more than local JSDoc or casts, take it out of the batch and leave it for later (scope gate). Source: maintenance report 2026-12-19, finding #34.

## Evidence
- None of the nine files starts with `// @ts-check` (MAIN-6, VAULT-6, REND-6).
- `jsconfig.json` includes `src/**`.

## Corrective Action
*(written at completion)*

## Verification
`npm run typecheck` is clean with the directive in each file kept. `npm test` stays green. No runtime change.

## Sign-Off
*(written at completion)*
