# Squawk 0260: One scan test tying the gate and sheet wiring lists together

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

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
*(written at completion)*

## Verification
The new test passes today. It fails when a `confirm(` site is added without a `GATED` entry, and when a menu type is added to an allowlist without a TEMPLATES entry (neuter-verified both ways).

## Sign-Off
*(written at completion)*
