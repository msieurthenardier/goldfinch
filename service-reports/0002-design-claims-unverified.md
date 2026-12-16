# Service Report 0002: Design claims about existing code go unverified until review

**Status**: withheld
**Reported**: 2026-12-15
**Occurrences**: 18 distinct occurrences across 13 missions
**Span**: 2026-06 to 2026-12
**Plugin versions**: not recorded before 1.2.0; 1.2.0–1.2.6
**Upstream**: —

**Withheld 2026-12-15 by the operator.** Reason: design review is the intended check for design
claims, and most occurrences (≈11 of 18) were caught there; the project has already fixed this
locally with its CLAUDE.md rule that every claim about existing code cites its call site. A
reframe around the ≈7 review escapes was offered and declined. A later sweep should not re-propose
this silently — raise it only if review escapes keep accumulating, and say it was withheld here.

## Trend
Design decisions state how existing code behaves from memory or analogy; the flight skill's
empirical-premise verification applies only to premises the Flight Director flags as empirical, so
"known" facts go unchecked and design review becomes the verification. Cost: review rounds spent on
self-checkable facts; ≈7 claims escaped review entirely (a security premise survived two design
reviews and the flight-end review and forced an operator re-decision; HAT fixes where a design
ignored an in-code warning; a coverage gap needing a follow-up squawk).

## Evidence
*(local references; never submitted)*
- M01 F01 (data: poster scheme stated as fact; flight.md wrong until debrief — escaped) · M01 F03 (false "deprecated" claim from a prior debrief carried as planned work — escaped)
- M02 F05 (allowlist claim from memory; late fix at leg 7 — escaped) · M03 F02 (wrong precedent cited) · M03 F06 (partition-collision premise unchecked)
- M06 F01 (test "untouched" claim) · M06 F03 (three untraced mechanism claims) · M06 F04 (three untraced precedent claims)
- M09 F02–F04 (designs pattern-matched instead of tracing the call graph) · M12 F04 (three flight-spec mechanism claims wrong)
- M17 F02 (security premise "admin is dev-only" false; survived recon, two design reviews and flight-end review — escaped) · M17 F04 (reuse targets need an unavailable step-up)
- M21 F02 (every HIGH an unverified claim) · M23 F02 (two premises about existing behaviour false)
- M25 F02 (DD4 coverage claim wrong, not caught by review — escaped; squawk 0236)
- Sortie 08 (review accepted a trade-off by reasoning on a stale number — escaped to HAT) · Sortie 10 (six "known facts" wrong) · Sortie 11 (in-code warning ignored; HAT fix — escaped)
Sources: the flight debriefs of the flights above and the M01, M03, M06, M09, M23 mission debriefs.

## Gate
1. Reproduces from the methodology alone — yes. 2. Observed cost — yes. 3. Not fixed upstream — the
flight skill's empirical-premise rule exists (1.2.6) and recurrences continue on 1.2.3–1.2.6; no
issue/PR. 4. Not project-owned — flight skill. 5. Statable without project information — yes.
Root-cause test: one change (evidence required for every claim about existing behaviour) removes all
observations; kept separate from the site-enumeration trend (completeness needs a search, not a citation).
Gate passed; withheld by operator judgment, not gate failure.

## Prior Art
Upstream listed without search terms: one issue (#12, agent-interface tiers), no open PRs; commit
"flight skill: premise-audit the apparatus on both act AND observe axes" is adjacent, not a match.
Classification: new.

## Redaction
**Reviewer verdict**: clear (after two rewrite rounds)
**Approved by operator**: — (withheld)

## Submitted
Nothing was sent. The withheld draft, for the record:
```
Title: [methodology] Design claims about existing code go unverified until review

### What happens
Design decisions state how existing code behaves ("already handled", "nothing else calls this", "only reachable when…") from memory or by analogy, and design review becomes the place those claims get checked.

### What was expected
Every claim about existing behavior carries evidence, a cited location or a probe result, before the decision goes to review.

### Cost
In affected flights most high-severity design-review findings were false claims a short probe would have falsified. Decisions were rewritten at review and review cycles added. The operator once decided between options on a false premise and had to be asked again. HAT fixes were needed where a design ignored a warning comment already in the code.

### Repro
1. Flight design writes a decision resting on "X already does Y".
2. The flight skill asks for empirical premises to be verified before a decision is locked; the Flight Director treats this one as known, so it is not checked.
3. Design review or implementation finds X does not do Y.

### Plugin
not recorded before 1.2.0; 1.2.0–1.2.6

### Skill
flight

### Phase
flight design

### Occurrences
18 occurrences across 13 missions

### Span
2026-06 to 2026-12
```
