# Squawk 0242: Cookie Jars "+ New jar" does not scroll to the create panel when histories are long

**Status**: completed
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-15
**Completed**: 2026-12-15

## Report

Operator report while trying the squawk 0241 fix: on `goldfinch://jars` with long jar histories,
pressing **+ New jar** does not bring the create panel (anchored just above the Burner section, at the
bottom of the page) into view; the scroll stops short. Same mechanism as squawk 0241, different
trigger: 0241's jump handling covers nav clicks and `#jar-*` hash jumps only.

Reproduce: scratch dev profile with several jars of 80 visits each, fresh jars page scrolled to the
top, press **+ New jar**.

## Evidence

- `src/renderer/pages/jars-create-controller.js:renderCreatePanel` — on open: `nameInput.focus();` then
  `createPanelEl.scrollIntoView({ block: 'nearest' });` (smooth, via `jars.css` `html { scroll-behavior: smooth }`).
- `jars-create-controller.js:anchorCreatePanel` — the panel sits immediately before the Burner section.
- `src/renderer/pages/jars-nav-controller.js:beginJump` — the 0241 jump (defer passed-over history
  loads, settle on `scrollend`/fallback, correct once) is started only by `onNavClick` / `onHashChange`.

Fix direction: route the create panel's open-scroll through the same jump mechanism (a target that is
the create panel rather than a jar section; it has no history of its own), with the focus not
triggering its own uncorrected scroll; correction at settle keeps the panel's `block: 'nearest'`
placement. Unit test beside the 0241 jump tests; live re-check.

## Corrective Action

- `src/renderer/pages/jars-nav-controller.js`: the 0241 jump now accepts an element target (no history of
  its own). New `jumpToElement(element, { block })` on the nav controller begins a jump (passed-over
  sections deferred; a later jump replaces an earlier one and carries the deferred set). At settle an
  element target loads still-visible deferred sections, then is corrected with `block: 'nearest'` only if
  out of view, and re-checked up to 4 times at 300 ms because the sections loaded at settle grow above the
  panel after the first correction (a single correction was measured to still land short). Jar-section
  jumps are unchanged.
- `src/renderer/pages/jars-create-controller.js`: on open, `nameInput.focus({ preventScroll: true })`, then
  the injected `jumpToElement(createPanelEl, { block: 'nearest' })`, then the existing smooth
  `scrollIntoView({ block: 'nearest' })`.
- `src/renderer/pages/jars.js`: passes `jumpToElement: (el, o) => jarsNav.jumpToElement(el, o)` (lazy
  closure; `jarsNav` is constructed before the create controller).
- Review fix: the re-check loop can run ~1.2 s after settle, so it now stops as soon as the user takes over
  scrolling (`wheel`, `touchstart`, `keydown`, `pointerdown`, passive listeners on the page window, added when
  the loop starts and removed when it ends, is cancelled by a new jump, or on `destroy()`).
- Second review fix: a repeat jump to the same element carries the first jump's deferred set (sections
  still in view otherwise never load); the take-over guard is narrowed: `pointerdown` inside the target and
  `keydown` that is not a scroll key (PageUp/PageDown/Home/End/ArrowUp/ArrowDown/Space) or targets an editable
  field no longer cancel (`wheel`/`touchstart` unchanged).
- Tests: seven re-check loop tests (re-corrects while out of view and stops after 4; does not re-scroll once in
  view; a new jump cancels; `destroy()` cancels; `wheel`/`touchstart`/scroll-key `keydown` cancel and remove the
  listeners; typing in an input and a press inside the panel do not cancel), a same-element repeat-jump carry-over test, plus three create-panel jump tests in `test/unit/jars-nav-controller.test.js`; the create controller
  test asserts `preventScroll`, the jump call and the `nearest` scroll (fails on the previous code);
  `test/unit/helpers/jars-page-dom.js` records `focus` options.

## Verification

Live, on a copy of the scratch profile (`<session-scratch>/cfg2`), second dev instance on port 49708
(`chromePid` confirmed a child of that instance, not the operator's). Fresh page reload, scrolled to top,
`+ New jar` pressed, 3 s wait. Internal-page modules are cached for the process lifetime, so each variant
ran on its own launch.

| | create panel top / bottom (innerHeight 810) | scrollY | docH |
|---|---|---|---|
| BEFORE (eval `.click()`) | 3488 / 3693 (off screen) | 2723 | 6602 |
| BEFORE (MCP `click`) | 3488 / 3693 (off screen) | 2723 | 6602 |
| AFTER (eval `.click()`) | 605 / 810 (in view) | 8437 | 9433 |
| AFTER (MCP `click`) | 605 / 810 (in view) | 8437 | 9433 |

`document.activeElement` is the name INPUT in both. 0241 nav re-check after the fix: every jar
`sectionTop` 24, burner 664, unchanged. `enumerateWindows`, `enumerateTabs`, `captureScreenshot`
exercised. Instance quit; operator instance still running.
Gates (final staged tree): `npm test` 7662 total / 7657 pass / 0 fail / 1 skipped / 4 todo; typecheck, lint
and format:check clean. The live before/after table above was taken before the review fixes (take-over
guard, same-element carry-over); those paths are unit-tested only and were not re-run live.

## Sign-Off
**Reviewer**: Reviewer crew (independent agent, scoped to the diff; three rounds: round 1 confirmed with
a re-check-loop input guard and test gap, both fixed; round 2 confirmed with the guard over-broad and a
same-element deferred-set loss, both fixed; round 3 confirmed, all four gates re-run on the staged tree)
**Verdict**: confirmed
**Commit**: the `squawk/0242` commit on branch `squawk/0241-jars-nav-lands-short` (PR #329)
