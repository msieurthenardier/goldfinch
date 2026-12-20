# Squawk 0260: One scan test tying the gate and sheet wiring lists together

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
Several hand lists must agree, and no test ties them:
- `GATED` in `reveal-gate-wiring-invariant.test.js` against the real `revealGate.confirm(` sites;
- the `sheet`-class rows of `CHANNEL_CLASS` against `SHEET_MENU_TYPES`;
- every menu type in `vault-blur-survival.js`, `sheet-arming.js` and `AUTOMATABLE_MENU_TYPES` against the sheet's TEMPLATES.

A menu type missing from TEMPLATES silently falls into the focusing `menu` template. A script check found no drift today, so this is a guard only, with no behaviour change. Source: maintenance report 2026-12-19, finding #42; Mission 24 debrief action item.

## Evidence
- `test/unit/reveal-gate-wiring-invariant.test.js:148` (`GATED`).
- `src/renderer/menu-overlay.js` ~2893 (TEMPLATES fallback).
- `src/main/ipc-channel-table.js` (`CHANNEL_CLASS`, `SHEET_MENU_TYPES`).

## Corrective Action
Added `test/unit/gate-sheet-wiring-cross-scan.test.js` (4 tests, test-only, no source change). It asserts: (1) the reverse of the `GATED` pin: every comment-masked `revealGate.confirm(` site under `src/main/**` is in a file the `GATED` table names, every `GATED` file has a site, and every literal `channel:` a site asks about is listed in `GATED` (the table text is parsed from `reveal-gate-wiring-invariant.test.js`, since it is not exported); (2) every menu type in `VAULT_BLUR_SURVIVAL_MENU_TYPES`, `AUTOMATABLE_MENU_TYPES` and the array rows of `SHEET_MENU_TYPES` is a key of the sheet's `TEMPLATES`. Two companion neuter tests prove each direction bites.

Already covered, so not duplicated: the `sheet`-class rows of `CHANNEL_CLASS` against `SHEET_MENU_TYPES` (`ipc-gate-invariant.test.js`, "a sheet registration takes its menu types from its own row"); `ARMING_DELAY_MS` types against `TEMPLATES` (`sheet-arming.test.js` drift guard); the forward direction of `GATED` (`reveal-gate-wiring-invariant.test.js`). No drift found today.

## Verification
The new test passes today. It fails when a `confirm(` site is added without a `GATED` entry, and when a menu type is added to an allowlist without a TEMPLATES entry (neuter-verified both ways).

Neuters (in-memory text mutation inside the test, each guarded by `assertMutated`, all flip the scan): a fake `revealGate.confirm(` site in an unlisted file; a changed channel literal in `jar-data-ipc.js`; the `register-download-ipc.js` GATED row removed; a ghost GATED row for a file with no site; a fake menu type added to the listed set; the `cert-viewer` TEMPLATES row removed.

Gates (staged tree): `npm test` 8089 tests, 8084 pass, 0 fail, 1 skipped (4 new tests); `typecheck`, `lint`, `format:check` clean.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: one top-level test file, comment-masked and wrap-insensitive, with in-memory neuters under `assertMutated`; the GATED and TEMPLATES parsers cannot pass vacuously; it covers only the directions not already pinned by `reveal-gate-wiring-invariant.test.js`, `ipc-gate-invariant.test.js` and `sheet-arming.test.js`. Gates: `npm test` 8084 pass, 0 fail, 1 skipped; typecheck, lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-d`
