# Squawk 0243: Pin the chrome's `.text-btn:disabled` look with a source-scan test

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-16
**Completed**: 2026-12-20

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
Added `test/unit/text-btn-disabled-css-pin.test.js`, a wrap-insensitive source-scan of `src/renderer/styles.css` (comments stripped). It pins `.text-btn:disabled` (opacity below 1 and `cursor: default`) and that the hover background lives only on `.text-btn:hover:not(:disabled)`, with no bare `.text-btn:hover` rule. A third test mutates the CSS in memory (guarded by `assertMutated`) and asserts the checks throw. `src/renderer/styles.css` is unchanged.

## Verification
The new pin passes (3 tests). Neuter-verified on the real file: deleting the `.text-btn:disabled` rule failed 2 of 3 tests; changing `:hover:not(:disabled)` to `:hover` failed 2 of 3. `git diff -- src/renderer/styles.css` is empty after restore. Gates on the staged tree: `npm test` 8085 tests, 8080 pass, 0 fail; typecheck, lint and format:check clean.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: the pin covers `.text-btn:disabled` and `:hover:not(:disabled)`; all three built-in mutations fail the pins; `styles.css` is unchanged. Gates: `npm test` 8080 pass, 0 fail; typecheck, lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-c`
