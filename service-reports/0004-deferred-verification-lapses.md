# Service Report 0004: Deferred verification has no owner and quietly lapses

**Status**: submitted
**Reported**: 2026-12-15
**Occurrences**: 15 distinct occurrences across 9 missions
**Span**: 2026-06 to 2026-11
**Plugin versions**: not recorded before 1.2.0; 1.2.0–1.2.3
**Upstream**: https://github.com/msieurthenardier/mission-control/issues/29

## Trend
Verification that cannot run inside its own flight — an authored behavior-test spec, a live check,
a by-eye checklist item — is deferred to "a later flight", a "corpus phase" or the HAT, and then
never runs. The flight lands, criteria are ticked or closed on substitute evidence, and no later
flight claims the deferred check. agentic-workflow blocks landing on a *failing* behavior test, but
nothing tracks an *unrun* or deferred one. Cost: flights landed without their named acceptance net,
security properties shipped unconfirmed, specs stayed draft for whole missions, by-eye items went
unwalked across three releases.

## Evidence
*(local references; never submitted)*
- M01 F01 — `tab-scheme-guard` spec never run; flight landed on unit tests only
- M01 (→ M03) — upgrade tripwire specs still draft at mission close and through M03
- M03 F08 — HAT skipped; mint-gating property covered only by a never-run draft spec
- M04 F04 — `page-context-menu` / `spellcheck` specs left draft; SC3/SC6 unchecked at landing
- M04 F06 — same specs deferred again; placeholder run logs committed
- M05 F05 — named Witnessed net deferred to an unscheduled corpus phase; found at debrief
- M05 F08 — four re-authored regression specs' first runs deferred; two stayed draft
- M09 F01–F02 — native-rig checks carried to HAT repeatedly
- M09 F08–F11 — F9 landed "complete" with 0% runtime verification of its headline behaviour; HAT gauntlet compounded
- M12 — four `[behavior-test]` criteria closed on HAT evidence; specs never run
- M15 F01–F03 — six (then nine) edited specs deferred; justification became false
- M15 F03 — DD1e/DD1c checks hopped leg → operator session → HAT step, never run; ACs ticked
- M18 F03 — CP5 two-agent runs closed by an operator smoke; specs never executed
- M23 F01 — HAT stopped after group 1; groups 2–6 moved to open verification
- M23 F02 — walk covered 2 of 7 groups; rest to an unowned checklist (12 of 14 items unwalked across three releases)
Corroborating (not counted): maintenance 2026-08-27 (17 of 19 sheet lifecycles unverified, 4 specs never executed); M24 mission debrief and maintenance 2026-11-18 (M23 by-eye list still unowned).
Sources: the flight debriefs of the flights above; M01, M04, M05, M09, M12, M15, M23 mission debriefs.

## Gate
1. Reproduces from the methodology alone — yes. 2. Observed cost — yes. 3. Not fixed upstream — the
installed plugin (1.2.6) gates landing only on a failing behavior test; no issue/PR/commit on
deferral. 4. Not project-owned — agentic-workflow landing / Phase 3. 5. Statable without project
information — yes.
Root-cause test: one change (deferred verification carries an owner and blocks landing until run or
waived) removes every observation. Kept separate from 0001 (#27): that fix is a planning-intake
disposition for recommendations, this one a landing gate for acceptance checks.

## Prior Art
Upstream listed without search terms: #12 (unrelated), plus this sweep's #27 and #28 (different
root causes). No open PRs; no matching commit. Classification: **new**.

## Redaction
**Reviewer verdict**: clear (after two rewrite rounds: "by-eye", "walk", "acceptance net" replaced)
**Approved by operator**: 2026-12-15

## Submitted
```
Title: [methodology] Deferred verification has no owner and quietly lapses

### What happens
Verification that cannot run in its own flight, such as an authored behavior-test spec, a live check or a manual visual check, is deferred to "a later flight" or "the HAT" and then never runs, while the flight lands and its criteria are marked met.

### What was expected
Deferred verification has an owner and stays visibly open until it runs or is explicitly waived.

### Cost
Flights landed without their planned acceptance checks; mission criteria were closed on substitute evidence; specs stayed draft for whole missions; manual visual checks were never done across several releases.

### Repro
1. A leg's criterion needs a behavior test the flight does not run.
2. The flight log records it as deferred.
3. The flight lands, no later flight claims it, and the mission debrief finds it still unrun.

### Plugin
not recorded before 1.2.0; 1.2.0–1.2.3

### Skill
agentic-workflow

### Phase
flight landing

### Occurrences
15 occurrences across 9 missions

### Span
2026-06 to 2026-11
```
