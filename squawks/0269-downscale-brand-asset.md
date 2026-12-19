# Squawk 0269: The chrome loads the 1.42 MB app icon as its brand mark

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
`src/renderer/assets/goldfinch_color.png` is byte-identical to `build/icon.png` (1.42 MB, the full-resolution app icon). The chrome loads it at brand-mark size in three places, on every window boot and every welcome or load-failure panel. Replace the renderer copy with a downscaled asset sized for its largest display (≤ 2× its CSS size). `build/icon.png` stays as it is. Source: maintenance report 2026-12-19, finding #63.

## Evidence
- `cmp src/renderer/assets/goldfinch_color.png build/icon.png` → identical.
- Uses: `src/renderer/index.html:91` (`#brand`), `src/renderer/chrome/welcome-controller.js:51`, `src/renderer/chrome/load-failure-controller.js:145`.

## Corrective Action
*(written at completion)*

## Verification
The new asset is under about 50 KB. The three sites render it crisply in a live `dev:automation` `captureWindow` (brand, welcome and load-failure panel). `npm test` is green.

## Sign-Off
*(written at completion)*
