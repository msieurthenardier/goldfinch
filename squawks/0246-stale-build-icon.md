# Squawk 0246: packaged builds ship the old app logo

**Status**: completed
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-18
**Completed**: 2026-12-18

## Report
Every packaged build shows the old logo (the flying goldfinch) as the Windows .exe/installer/taskbar icon, the Linux desktop icon and the macOS icon, and as the window icon. The operator's icon refresh replaced only the in-app asset, so the build icon was never updated.

## Evidence
`build/icon.png` (761x761, last changed de8551e 2026-06-20) is electron-builder's source icon (no `build.icon` override in `package.json`) and `src/main/main.js:1259` sets it as the window icon. Commit 0c357fc (2026-07-02, "assets: operator icon refresh") changed only `src/renderer/assets/goldfinch_color.png` (1024x1024). Tests naming `build/icon.png` (`test/unit/window-factory.test.js`, `test/unit/helpers/window-factory-harness.js`) only pass it as an opaque path string.

## Corrective Action
`build/icon.png` is now a byte-identical copy of `src/renderer/assets/goldfinch_color.png` (`cp`), 1024x1024, which meets electron-builder's 256x256 (Windows) and 512x512 (macOS) minimums. No code changed. Operator ruling 2026-12-18: fix on branch `flight/02-local-pdf-viewer` so the HAT rebuild carries it.

## Verification
On the staged tree: `cmp build/icon.png src/renderer/assets/goldfinch_color.png` no difference; `npm test` 8015 tests, 8010 pass, 0 fail (rest skipped); `npm run typecheck`, `npm run lint`, `npm run format:check` clean; `npm run pack` (linux-unpacked) completed with the new icon. The packaged build was not launched.

## Sign-Off
Independent Reviewer (Sonnet), 2026-12-18: `[HANDOFF:confirmed]` — byte-identical copy, 1024x1024 RGBA PNG, no `icon` override in `package.json`, nothing pins the old image, the diff confined to the icon, this file and one flight-log bullet; `npm test` 8010 pass, 0 fail. Fixed on `flight/02-local-pdf-viewer` by operator ruling (so the Mission 26 Flight 2 HAT rebuild carries it), in the commit that adds this file.
