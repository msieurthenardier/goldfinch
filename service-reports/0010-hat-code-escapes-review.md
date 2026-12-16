# Service Report 0010: Code written during HAT gets past review

**Status**: withheld
**Reported**: 2026-12-15
**Occurrences**: 7 distinct occurrences across 6 missions
**Span**: 2026-06 to 2026-12
**Plugin versions**: not recorded before 1.2.0; latest seen 1.2.6
**Upstream**: —

**Withheld 2026-12-15 — deferred, not declined.** The operator scoped this sweep to the six trends with the most evidence; this trend passed the threshold and the gate but was not drafted. No text was drafted or sent. The next sweep should re-propose it as **New**, noting that it was deferred (not refused) here.

## Trend
Code changes made inside the HAT bypass the leg review cycle. Upstream added a fix-vs-feature gate and a multi-surface trigger (from this project's M06 debrief); after it, the trigger still keyed on the FIX label (M10 F03) or surface count (sortie 11), a HAT-spawned feature leg after the flight-end commit had no path (M21 F03), and a HAT flight absorbed five build legs (M09 F10). Cost: unreviewed multi-file changes shipped; a scattered five-hook shape reached the PR.

## Evidence
*(local references; never submitted)*
- mission 06 flight 03 — F7 was a net-new feature specified by the operator mid-HAT (indicator visibility semantics, `main.js` broadcast paths, a widened preload signature). It was implemented th
- mission 06 flight 04 — HAT fix F7 was correctly classified as look-and-feel, but it grew to 138 lines across `settings.{js,css,html}` and `main.js` without review. This is the second data point
- mission 09 flight 10 (and mission 10 flight 03) — The HAT flight, scoped as a walkthrough, absorbed five design-reviewed build legs, a flight-end review and a rebuild, and escalated a sixth to its own flight. M10 F3 note
- mission 10 flight 03 — The multi-surface review trigger followed the FIX/FEATURE label. Two FIX-tagged riders (stateful logic moved across three files plus CSS and docs; DOM ownership restructu
- mission 21 flight 03 — The HAT spawned a feature leg (Leg 6) after the flight-end review and commit. It needed its own design review, code review and commit. The skill assumes the HAT is last a
- sortie 11 — The HAT leg absorbed a new module with five trigger sites and a trace flag. It was fix-reviewed, but the Architect saw it only at the debrief. The multi-surface trigger f
- mission 04 flight 06 — After the first HAT attempt showed the DOM correct but the render wrong (a native-surface cause), two more CSS-mechanism attempts were made live.

## Gate
1 yes · 2 yes · 3 partly fixed upstream (fix-vs-feature gate exists); recurrences post-date it · 4 plugin agentic-workflow HAT legs · 5 yes. Root-cause test: one change (HAT code routed through a review sized by change size and mechanism, not label or surface count, with a post-commit path) removes every observation.

## Prior Art
Upstream listed without search terms on 2026-12-15: #12 (unrelated) and this sweep's #27–#31. No open PRs. Classification at sweep time: **new**.

## Redaction
**Reviewer verdict**: — (not drafted)
**Approved by operator**: — (withheld)

## Submitted
Nothing was sent.
