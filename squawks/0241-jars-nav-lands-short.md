# Squawk 0241: Cookie Jars side nav stops short of the jar when histories are long

**Status**: completed
**Type**: defect
**Severity**: routine
**Reported**: 2026-12-15
**Completed**: 2026-12-15

## Report

Operator report: on `goldfinch://jars`, clicking a jar in the left nav does not land on that jar's
header when jars have long histories; the page scrolls by what looks like a fixed amount and stops
inside an earlier jar. Clicking the same entry again usually works.

Reproduced live (scratch dev profile, five extra jars with 80 seeded visits each, fresh page,
`#jars-nav a[href="#jar-echo"]` clicked, 3 s settle): Echo's section top was **3100 px** below the
viewport top (expected 24, its `scroll-margin-top`), scroll stopped in Alpha, and the document grew
from 3474 to 6357 px during the scroll. Delta and Burner were off by ~2.9k / ~3.5k px the same way;
Bravo and Alpha landed only because every section above them had already loaded.

## Evidence

- `src/renderer/pages/jars-nav-controller.js:buildNavEntry` — each entry is a plain `a.href = '#jar-' + row.id` anchor; `src/renderer/pages/jars.css` — `html { scroll-behavior: smooth }` under `prefers-reduced-motion: no-preference`.
- `jars-nav-controller.js:observeSectionsIfChanged` — the scroll-spy `IntersectionObserver` calls `getSectionRefs(rowId)?.historyPanel?.onExpanded()` for every section that intersects.
- `src/renderer/pages/jars-history-panel.js:onExpanded` — first call fetches and paints a 50-row page (`PAGE_LIMIT = 50`).
- Mechanism: the browser fixes the anchor's scroll target at click time; every unloaded section the smooth scroll passes intersects, loads 50 rows and grows, pushing the target down after the target was computed.

Fix direction: during a nav-initiated jump (nav click, and any hash jump that scrolls the same way —
check `jars.js:trySelectHash` / `hashchange`), do not start lazy history loads for sections that are
merely scrolled past; when the scroll settles (`scrollend`, with a timeout fallback for a jump that
does not move or a missed event), load whatever is then in view, and if the target's top is still off
its scroll margin, correct it once. Keep the anchor's normal semantics (hash, focus start point,
`aria-current` scroll-spy). Unit test in `test/unit/jars-nav-controller.test.js`; live re-check with
the repro above.

## Corrective Action

`jars-nav-controller.js` now treats a nav entry click (and a `#jar-*` `hashchange`) as a "jump" to that
section. While a jump is unsettled, the scroll-spy observer still updates `aria-current` but defers the
lazy `historyPanel.onExpanded()` for every section other than the target (the target loads at once; it
only grows itself). The jump settles on `scrollend`, or after a 1500 ms fallback timer, whichever comes
first. At settle, deferred sections that are still intersecting load, and if the target's top is more
than 2 px off its `scroll-margin-top` it is corrected once with an instant `scrollIntoView`. The
anchor itself is untouched (default navigation, hash, focus start point). `window` is a new optional
injected dep (passed from `jars.js`), so the controller stays unit-testable. Chosen over disabling smooth
scroll or pre-reserving section height because it keeps the smooth scroll and avoids a speculative
placeholder height. Not changed: `trySelectHash` (panel-hash jumps use `scrollIntoView({block:'nearest'})`
on a section whose own panel was just selected, not a long pass over other sections) and the
initial-hash load (instant browser jump, before the sections exist).

Review fix: a second jump (nav click or `#jar-*` hashchange to a different target) now carries the
first jump's `deferred` set forward instead of starting empty, and loads the new target at once if it
had been deferred. Before this, a section deferred under the first jump that became the second target
(or was still in view at the final settle) got no new IntersectionObserver callback and stayed empty.

## Verification

- `test/unit/jars-nav-controller.test.js`: nine new tests (passed-over sections stay unloaded during a
  jump while the target loads; scrollend loads still-visible deferred sections and later ordinary
  scrolling loads as before; one-time correction; no-jump scrolling unchanged; timeout fallback releases
  suppression; plus review additions: second click to a different target while a jump is in flight
  (confirmed failing with the carry-over removed), `#jar-*` hashchange starts a jump, a non-jar hash
  starts none, `destroy()` mid-jump clears timer and listeners and loads nothing). Gates on the staged
  tree: `npm test` 7650 total / 7645 pass / 0 fail / 1 skipped / 4 todo, `typecheck`, `lint`, `format:check`
  clean.
- Live (scratch profile, 5 jars x 80 visits, fresh page, nav clicks in order echo, bravo, delta, alpha,
  burner, 3 s each). Before: echo sectionTop=3100 (stopped in alpha), delta 2881, burner 3521. After:
  echo 24, bravo 24, delta 24, alpha 24, burner 664 (page bottom: the document cannot scroll further).
- Real MCP `click` on the delta nav entry on a freshly reloaded page: delta top=24, document 6331 px
  (passed-over sections did not load). `enumerateWindows`, `enumerateTabs`, `captureScreenshot` all
  answered. Scrolling back up to charlie loaded its 50 rows.
- Live re-run on the final (post-review) code, fresh page, same order: echo 24, bravo 24, delta 24,
  alpha 24, burner 664 (page bottom).

## Sign-Off
**Reviewer**: Reviewer crew (independent agent, scoped to the diff; two rounds: round 1 raised the
deferred-set loss on a second jump, fixed; round 2 traced every jump edge case and re-ran all four gates
on the staged tree)
**Verdict**: confirmed
**Commit**: the `squawk/0241` commit on branch `squawk/0241-jars-nav-lands-short`
