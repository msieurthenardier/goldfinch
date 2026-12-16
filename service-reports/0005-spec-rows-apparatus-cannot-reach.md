# Service Report 0005: Spec rows the apparatus can't act on or observe found at run time

**Status**: submitted
**Reported**: 2026-12-15
**Occurrences**: 14 distinct occurrences across 11 missions
**Span**: 2026-06 to 2026-12
**Plugin versions**: not recorded before 1.2.0; 1.2.0–1.2.6
**Upstream**: https://github.com/msieurthenardier/mission-control/issues/30

## Trend
Behavior-spec rows and leg ACs are authored as automatable for interactions or states the MCP
apparatus cannot drive or read (cross-site OOPIF input, real pointer hover, OS focus, sheets outside
the automation allowlist, internal wcIds a jar key cannot hold). The flight skill's act/observe
premise audit — added upstream partly from this project's earlier lessons — is performed per
apparatus in general terms, not per row, and pre-existing surfaces a row passes through are not
re-audited. ≈8 of 14 occurrences post-date that rule. Cost: wasted live runs, rows struck mid-run to
HAT, criteria unmeetable as worded, and a 25/25 false pass on 1.2.6 (sortie 11: injected input
bypassed OS focus, the defect under test was present).

## Evidence
*(local references; never submitted)*
- M01 F02–F03 — `tab-scheme-guard` step 6 unreachable; spec never promoted
- M03 F03 — DD10 observation requirement circular (needs the port it excludes)
- M03 F04 — external harness assumed to reach the mint IPC; new affordance added in flight
- M04 F01 — specs assumed an op could be handed an internal wcId
- M04 F02 — cross-jar find step unexecutable (third instance)
- M15 F02 leg 4 — rows bundling automatable and unobservable claims split mid-run; `[a11y]` tag unsatisfiable
- M16 F01 — DD7 audited the new widget on both axes but not the pre-existing page-context sheet; checkpoint 6 unreachable; squawk 0007
- M16 F02 — two more page-context-sheet rows operator-only
- M20 F03 — three spec premises unsatisfiable/unobservable, found live
- M21 F04 — DD11 automation-first diagnosis on a listed unobservable surface; false-positive repro, re-scope
- Sortie 02 — act axis audited in general terms; OOPIF Storage Access rows unrunnable; run wasted
- Sortie 05 — two leg-01 ACs targeted unobservable/unreachable states
- Sortie 08 — hover/leave-dependent rows; MCP click doesn't move the real pointer; checkpoint deferred
- Sortie 11 — load-failure/welcome rows false-passed 25/25: `sendInputEvent` bypasses OS focus
Sources: the flight debriefs of the flights and sorties above; M01, M03, M04, M16 mission debriefs.

## Gate
1. Reproduces from the methodology alone — yes: any behavior test whose apparatus simulates or partially reaches the system.
2. Observed cost — yes (above, including a false pass).
3. Not already fixed upstream — the both-axes audit rule exists (commit "flight skill: premise-audit the apparatus on both act AND observe axes"); occurrences continue after it through 1.2.6. Reported as the audit's granularity, not its absence. No issue/PR.
4. Not project-owned surface — flight skill Phase 4 / behavior-test AUTHORING.
5. Statable with zero project information — yes.
Root-cause test: one change (the act/observe audit applied per row, including pre-existing surfaces the row passes through and real-vs-simulated input) removes every observation.

## Prior Art
Upstream listed without search terms: #12 (unrelated), this sweep's #27–#29 (different root causes); adjacent prior fix noted above. Classification: **new**.

## Redaction
**Reviewer verdict**: clear (first pass); one factual correction afterwards ("known defect" → "a defect it was meant to catch"), deny-list re-run clean
**Approved by operator**: 2026-12-15

## Submitted
```
Title: [methodology] Spec rows the apparatus can't act on or observe found at run time

### What happens
Behavior-spec rows and acceptance criteria are written as automatable for interactions or states the apparatus cannot drive or read. The flight-design apparatus audit passes, and the gap is found during the run.

### What was expected
The act/observe premise audit catches every row that depends on something the apparatus cannot reach.

### Cost
Wasted live runs; rows struck mid-run and moved to the HAT; criteria that could not be met as worded; one run passed every row while a defect it was meant to catch was present, because the apparatus's simulated input bypassed the condition under test.

### Repro
1. Flight design audits the apparatus on both axes, in general terms.
2. A spec row relies on a pre-existing part of the system outside the apparatus's reach, or on real input the apparatus only simulates.
3. The run marks the row inconclusive, or passes it falsely.

### Plugin
not recorded before 1.2.0; 1.2.0–1.2.6

### Skill
flight

### Phase
flight design

### Occurrences
14 occurrences across 11 missions

### Span
2026-06 to 2026-12
```
