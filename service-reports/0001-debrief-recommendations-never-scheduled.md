# Service Report 0001: Debrief recommendations are re-raised but never scheduled

**Status**: submitted
**Reported**: 2026-12-15
**Occurrences**: 18 distinct occurrences across 15 missions
**Span**: 2026-06 to 2026-11
**Plugin versions**: not recorded before 1.2.3; 1.2.3–1.2.4
**Upstream**: https://github.com/msieurthenardier/mission-control/issues/27

## Trend
A recommendation made in a flight debrief (a refactor, a working rule, a verification venue) is
re-raised in later debriefs — up to six consecutive flights — without any flight scheduling or
declining it. The flight skill reviews recent debriefs at design time, but requires no disposition
per recommendation. Cost: predicted defects recurred, deferred extractions grew (module size and
test-suite time kept climbing), the same item was re-argued every debrief, and one mitigation sat in
an unmerged branch while its failure recurred.

## Evidence
*(local references; never submitted)*
One occurrence per recommendation saga, attributed to the flight/mission where it played out:
- M01 — CLAUDE.md pattern write-ups recommended every flight, never done (M01 F01/F02/F05 debriefs, mission debrief; persisted into M02 F01)
- M02 — macOS verification deferred to "a mac HAT" in five debriefs (M02 mission debrief, F01–F03 debriefs)
- M04 — macOS apparatus the #1 recommendation in four flight debriefs (M04 mission debrief)
- M05 — shared overlay-view base "before Flight 9" never extracted (M05 F07, F08 debriefs, mission debrief)
- M06 — CLAUDE.md pattern promotions three debriefs running; DD10(b) gap recurred at F5 (M06 F01, F02 debriefs, mission debrief)
- M09/M10 — main.js / renderer.js module-split watch item raised F2–F9, re-flagged in M10 (M09 F02, F04, F05, F06, F08, F09 debriefs, M09 and M10 mission debriefs)
- M10 — jar-ipc.test.js shared-fixture recommendation ignored while the suite grew (M10 F01–F03 debriefs, mission debrief)
- M12 — sheet template-registry refactor re-flagged F2→F5, never scheduled (M12 F02–F05 debriefs)
- M15 — AUTHORING.md asks, fake-DOM harness, unobservable-surface list carried without landing (M15 F02, F03 debriefs, mission debrief)
- M16 F01 — gate timing requested by M15 F3 debrief, not applied (M16 F01 debrief)
- M16 F02–F03 — DOM-harness recommendation re-raised in five consecutive debriefs (M16 F02, F03 debriefs, mission debrief)
- M16 F03 — [CLOSING]-timing mitigation sat in an unmerged squawk PR; transcript loss recurred (M16 F03 debrief, mission debrief)
- M18 F03 → M19 — vault.js extraction named at two debriefs, paid only on the third flight (M19 F01, F02 debriefs, mission debrief)
- M20 — renderer.js extraction recommended by three consecutive debriefs, none done (M20 mission debrief)
- M21 — F2/F3/F4 lessons never reached working rules (M21 mission debrief)
- M23 F02 — F1's non-string guard lesson not carried into the next leg's criteria; defect repeated (M23 F02 debrief, mission debrief)
- M23 — F3's four planning rules and two requested extractions absent at mission debrief (M23 mission debrief)
- M24 F03 — F2's same-load baseline lesson not applied one flight later (M24 F03 debrief)

Corroborating (not counted): maintenance 2026-08-27 (F34, F37 — CLAUDE.md subsections owed by four missions; ~70 unticked action items); maintenance 2026-11-18 (#18).

## Gate
1. Reproduces from the methodology alone — yes: any project whose debriefs produce recommendations.
2. Observed cost — yes: recurred defects, compounding debt, repeated re-argument, a recurrence with the mitigation unmerged.
3. Not already fixed upstream — the installed plugin (1.2.6) has the flight skill's "review recent flight debriefs" step, which is advisory; recurrences continue on 1.2.3–1.2.4. No upstream issue, PR or commit addresses a per-recommendation disposition.
4. Not project-owned surface — the gap is in the flight-debrief / flight skills, not ARTIFACTS.md or crew files.
5. Statable with zero project information — yes.

Root-cause test: one change (every debrief recommendation receives a disposition — scheduled or declined — at the next planning step) would remove every observation. Kept separate from "deferred verification lapses" (a separate trend in this sweep), whose fix is a landing gate, not a planning intake.

## Prior Art
Listed every upstream issue (1: #12, agent-interface tiers), open PR (none) and the last 50 commits without search terms. No root-cause match. Classification: **new**. First sweep for this project; no prior service reports.

## Redaction
**Reviewer verdict**: clear (first pass)
**Approved by operator**: 2026-12-15

## Submitted
```
Title: [methodology] Debrief recommendations are re-raised but never scheduled

### What happens
A recommendation made in a flight debrief is repeated in later debriefs, sometimes across five or more consecutive flights, without any flight taking it on or declining it.

### What was expected
Each recommendation is either scheduled into upcoming work or explicitly declined, so it stops being re-raised.

### Cost
Defects a recommendation predicted recurred; deferred refactors grew with every flight; the same item was re-argued in each debrief; one mitigation sat unmerged while the failure it addressed happened again.

### Repro
1. A flight debrief recommends a refactor or a new working rule "before the next flight".
2. The next flight's design reviews recent debriefs, but nothing requires a disposition for each recommendation.
3. The following debrief re-raises it as overdue; repeat.

### Plugin
not recorded before 1.2.3; 1.2.3–1.2.4

### Skill
flight-debrief

### Phase
debrief → next flight design

### Occurrences
18 occurrences across 15 missions

### Span
2026-06 to 2026-11
```
