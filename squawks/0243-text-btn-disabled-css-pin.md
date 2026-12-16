# Squawk 0243: Pin the chrome's `.text-btn:disabled` look with a source-scan test

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-16
**Completed**: —

## Report
Sortie 12's HAT found that a disabled `.text-btn` in the chrome looked enabled. Its fix gave the class a `:disabled` look and limited the hover background to enabled buttons. Three buttons depend on it:
- the privacy panel's **Clear this site's cookies** at 0 cookies
- **New identity** on internal tabs
- the media panel's `#media-download-selected` with nothing selected

No test pins either rule, and the original gap was visible only by eye, so a later restyle could remove them silently. Add a source-scan pin beside the existing CSS pins, and neuter-verify it. Source: sortie 12 debrief, recommendation 1.

## Evidence
- `src/renderer/styles.css`, added in commit `d0e69b2`:
  - `.text-btn:hover:not(:disabled) {` (~456)
  - `.text-btn:disabled {` / `opacity: 0.55;` / `cursor: default;` (~459)
- Precedents for CSS source-scan pins: `test/unit/toolbar-focus-ring-pin.test.js`, `test/unit/bookmarks-bar-css-pin.test.js`, `test/unit/picker-list-focus-css-pin.test.js`.
- No test under `test/unit/` mentions `text-btn:disabled`.

## Corrective Action
*(written at completion)*

## Verification
*(written at completion)* The new pin passes, and it fails when either rule is removed or the hover selector loses `:not(:disabled)`.

## Sign-Off
*(written at completion)*
