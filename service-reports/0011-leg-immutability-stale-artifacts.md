# Service Report 0011: Leg immutability leaves corrected legs and flight specs reading wrong

**Status**: withheld
**Reported**: 2026-12-15
**Occurrences**: 7 distinct occurrences across 7 missions
**Span**: 2026-06 to 2026-12
**Plugin versions**: not recorded before 1.2.0; 1.2.0–1.2.4
**Upstream**: —

**Withheld 2026-12-15 — deferred, not declined.** The operator scoped this sweep to the six trends with the most evidence; this trend passed the threshold and the gate but was not drafted. No text was drafted or sent. The next sweep should re-propose it as **New**, noting that it was deferred (not refused) here.

## Trend
agentic-workflow makes legs immutable once in-flight, with abort-and-recreate as the only change path. Nobody aborts for a correction, so corrections go into the flight log or a side note while the leg (and the flight spec's DD text) keeps reading wrong; one flight amended in place with a dated block as an off-protocol deviation. Cost: misleading artifacts, a stale flight spec caught only at the HAT, a cleanup squawk.

## Evidence
*(local references; never submitted)*
- mission 04 flight 04 — The HAT moved things (the spellcheck toggle; the focus target is `#address`, not `#url`), but the text of the leg-2 and leg-6 specs stayed stale.
- mission 12 flight 04 — Two stale `flight.md` citations (DD5 `:885`→`:1191`, and checkpoint (e)'s nonexistent "manager row") were flagged in the log but left unrewritten under the spec-immutab
- mission 15 flight 02, leg 4 — After HAT FIX 1, leg 4's "expect the duplicate-url toast" became wrong. The correction went into the flight log only, because legs are immutable once in-flight, so the le
- mission 16 flight 03 — DD2 said controller logic "is not touched"; DD8 supplied the review-gated escape hatch. Because leg artifacts are immutable in flight, the FD had to add a live-ruling not
- mission 21 flight 03 — Leg 1's test-pin enumeration proved incomplete in-flight. Leg 1 was amended with a dated Amendment block rather than aborted and recreated, and this kept a better audit t
- sortie 02 — Leg 02's spec was rewritten in place after review round 2, but one pre-R2 sentence stayed in Outputs ("then `app.quit()`").
- mission 25 flight 01 — Leg 2's design review changed a DD's consequence (added a locked-page notice), but `flight.md`'s HAT note ("appears only after unlocking") was never updated. The skill sa

## Gate
1 yes · 2 yes (wrong artifacts) · 3 not in installed 1.2.6 · 4 plugin agentic-workflow · 5 yes. Root-cause test: one change (a sanctioned dated amendment for in-flight legs, back-propagated to the flight spec) removes every observation.

## Prior Art
Upstream listed without search terms on 2026-12-15: #12 (unrelated) and this sweep's #27–#31. No open PRs. Classification at sweep time: **new**.

## Redaction
**Reviewer verdict**: — (not drafted)
**Approved by operator**: — (withheld)

## Submitted
Nothing was sent.
