# Squawk 0245: vestigial `void h` line in the register-download-ipc pending-media test

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-17
**Completed**: —

## Report
Mission 26 Flight 1 left a dead `void h;` statement in `test/unit/register-download-ipc.test.js`. It sits in the pending-media test, after an IIFE that builds a fresh registrar. The test then uses `fresh`, so the line does nothing and reads as an unfinished edit. Remove it, and the binding it silences if that is also unused.

## Evidence
`test/unit/register-download-ipc.test.js:1239` — `void h;` (immediately after the `fresh` registrar IIFE). Recorded by the Leg 2 Developer as harmless (flight log, Leg 2 deviations).

## Corrective Action
*(written at completion)*

## Verification
`timeout 600 npm test` stays green with the same test count; `npm run lint` clean.

## Sign-Off
*(written at completion)*
