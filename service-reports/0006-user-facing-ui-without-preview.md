# Service Report 0006: User-facing UI fixed without a preview, reworked at HAT

**Status**: submitted
**Reported**: 2026-12-15
**Occurrences**: 12 distinct occurrences across 10 missions
**Span**: 2026-06 to 2026-11
**Plugin versions**: not recorded before 1.2.0; 1.2.0–1.2.3
**Upstream**: https://github.com/msieurthenardier/mission-control/issues/31

## Trend
Design decisions fix the visual form, copy or per-state feedback of an operator-visible surface
(layout position, custom controls, badge form, notice actions, menu copy, per-answer result text)
without the operator seeing it rendered; the operator rejects or reshapes it at the HAT. Cost:
implement→HAT→redesign→reimplement round trips, a presentation discarded and rebuilt a flight later,
HAT fix cycles, a leg and a release candidate added at the walk, fixes after a passing behavior test.
Operator weighed "isn't this what HAT is for?" before sending; filed on the rework cost.

## Evidence
*(local references; never submitted)*
- mission 02 flight 01 — SC1's "adjacent to the open tabs" did not pin a position. DD1 read it as "leading the strip". The operator's real intent surfaced only at HAT, which invalidated DD3 and f
- mission 02 flight 06 — Legs 3–4 specified only functional controls, so they shipped as raw browser defaults on the dark theme. The operator flagged them at the HAT. Flight 7 added styling cri
- mission 03 flight 05 — DD1 put live port rebind out of scope and chose next-launch. The HAT showed next-launch was unintuitive, and the operator pulled live rebind forward.
- mission 03 flight 07 — DD4 invented a custom pager UX ("Newer/Older/Paused…"). The operator replaced it with standard numbered pagination at the HAT.
- mission 08 flight 02 → flight 06 — Flight design assumed default-collapsed panels (DD4); HAT found operators wanted one always-visible primary region, and F6 replaced the whole presentation with tabs. The 
- mission 11 flight 01 — DD5 (indicator idle/acknowledge policy) was marked "HAT-tunable" and shipped as "hide on acknowledge". The operator rejected it at HAT, although the mission's outcome tex
- mission 20 flight 03 — The design never asked what the operator sees during the 5–12 s between clicking Kill-and-reload and the reload.
- mission 21 flight 04 — DD9 pinned a specific visual form for the badge, and Leg 4 built the builder and its tests around it. The operator rejected it at HAT step 1.
- mission 23 flight 03 — DD1 shipped an update notice with no action, even though its own trade-off line conceded the notice is easy to miss. Neither the FD nor the Architect asked what the opera
- sortie 01 — A leg that added a new settings row had no visual-review AC. Both HAT findings were predictable CSS issues on the new surface: separator/legend and button spacing.
- sortie 07 — The operator picked the copy for a new locked+held menu state ("Lock now") from a text-only option list. At the HAT it read as a no-op on an already-locked icon, and the 
- sortie 09 — DD3 listed the copy element by element and never set out what the page shows for each check answer and transition. The Architect and Developer review prompts don't ask ab
Sources: the flight debriefs of the flights and sorties above; M02, M03, M08 mission debriefs.

## Gate
1. Reproduces from the methodology alone — yes: any flight with a user-facing surface and a HAT.
2. Observed cost — yes (rework, above).
3. Not already fixed upstream — nothing in the installed plugin (1.2.6) asks for a preview or a per-state table of user-facing decisions; no issue/PR/commit.
4. Not project-owned surface — flight skill design / design review.
5. Statable with zero project information — yes.
Root-cause test: one change (user-facing decisions shown to the operator, with every state's appearance worked out, before implementation) removes every observation. Not a join with #12 (agent-interface tier has no acceptance gate): different fix.

## Prior Art
Upstream listed without search terms: #12 (adjacent, different root cause), this sweep's #27–#30. Classification: **new**.

## Redaction
**Reviewer verdict**: clear (after two rewrite rounds: "walk" replaced; "operator-facing" → "user-facing", since "operator" is methodology vocabulary)
**Approved by operator**: 2026-12-15

## Submitted
```
Title: [methodology] User-facing UI fixed without a preview, reworked at HAT

### What happens
Design decisions fix the visual form, wording or per-state feedback of a user-facing surface without the operator seeing it rendered, and the operator rejects or reshapes it at the HAT.

### What was expected
The operator sees user-facing choices, with what each state shows worked out, before implementation.

### Cost
Implement, HAT, redesign, reimplement round trips; one design discarded and rebuilt a flight later; HAT fix cycles; a leg added during the HAT; fixes needed after a behavior test had passed.

### Repro
1. A design decision names wording or a visual form, or lists elements without what each state shows.
2. Legs implement and test it.
3. At the HAT the operator sees it rendered and asks for a different form or a missing state.

### Plugin
not recorded before 1.2.0; 1.2.0–1.2.3

### Skill
flight

### Phase
flight design

### Occurrences
12 occurrences across 10 missions

### Span
2026-06 to 2026-11
```
