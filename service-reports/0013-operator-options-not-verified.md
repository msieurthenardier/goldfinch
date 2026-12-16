# Service Report 0013: Options put to the operator for a ruling are not verified or priced first

**Status**: withheld
**Reported**: 2026-12-15
**Occurrences**: 4 distinct occurrences across 3 missions
**Span**: 2026-07 to 2026-11
**Plugin versions**: not recorded before 1.2.4; 1.2.4
**Upstream**: —

**Withheld 2026-12-15 — deferred, not declined.** The operator scoped this sweep to the six trends with the most evidence; this trend passed the threshold and the gate but was not drafted. No text was drafted or sent. The next sweep should re-propose it as **New**, noting that it was deferred (not refused) here.

## Trend
When the Flight Director (or a maintenance sweep) puts options to the operator for a ruling, the options are not verified or costed to the same depth: an alternative priced without the recommended option's checklist, an option offered without a trial that a 20-minute spike disproved, a ruling made on an external fact not re-queried, an option whose wording could not do what it claimed. Cost: rulings re-asked, post-ruling design work, a leg held across a flight boundary, a ruling implemented on an unconfirmed reinterpretation.

## Evidence
*(local references; never submitted)*
- mission 14 flight 02 — The popup proposal priced the recommended Option A with a full parity checklist but the alternative, Option B, without one. The human chose B, so DD1a–f had to be deriv
- mission 17 flight 05 (from maintenance 2026-08-27 / squawk 0039) — The sweep and the squawk escalation both offered "tune .prettierrc toward house style" as an equal option without a trial. A 20-minute spike disproved it.
- mission 24 flight 01 (premise from maintenance 2026-11-18) — The inspection checked the advisory's `first_patched_version` but not `withdrawn_at`. The operator ruled "wait for upstream" on that, and the next flight held a leg. Noth
- mission 24 flight 02 — The FD paraphrased the Architect's fix shapes as options. Ruling (A), "title as of grant time", could not stop the rename chain as worded. The FD reinterpreted it before 

## Gate
1 yes · 2 yes · 3 not in installed 1.2.6 · 4 plugin flight / routine-maintenance decision protocol · 5 yes. Root-cause test: one change (verify each option's premise and work every option to equal depth before asking) removes every observation.

## Prior Art
Upstream listed without search terms on 2026-12-15: #12 (unrelated) and this sweep's #27–#31. No open PRs. Classification at sweep time: **new**.

## Redaction
**Reviewer verdict**: — (not drafted)
**Approved by operator**: — (withheld)

## Submitted
Nothing was sent.
