# Squawk 0261: Single-source the privacy panel cookie list caps

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
Main caps the site cookie list at 300, and the privacy panel renders 50 through three separate literals. Nothing ties them together, so a change to one silently desynchronises the "showing the first 50 of N" text. Source: maintenance report 2026-12-19, finding #53; sortie 12 debrief recommendation 5.

## Evidence
- `src/main/register-browser-ipc.js:858` `list.slice(0, 300)`.
- `src/renderer/chrome/privacy-controller.js:578`, `:581`, `:605`: the literal `50`, three times.

## Corrective Action
*(written at completion)*

## Verification
The caps come from one shared constant (or one constant per side, plus a drift-guard test). The privacy-controller unit tests and `npm test` stay green.

## Sign-Off
*(written at completion)*
