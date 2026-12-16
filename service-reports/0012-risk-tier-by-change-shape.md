# Service Report 0012: Leg risk tier assigned by change shape under-tiers legs

**Status**: withheld
**Reported**: 2026-12-15
**Occurrences**: 3 distinct occurrences across 3 missions
**Span**: 2026-07 to 2026-11
**Plugin versions**: not recorded before 1.2.3; 1.2.3
**Upstream**: —

**Withheld 2026-12-15 — deferred, not declined.** The operator scoped this sweep to the six trends with the most evidence; this trend passed the threshold and the gate but was not drafted. No text was drafted or sent. The next sweep should re-propose it as **New**, noting that it was deferred (not refused) here.

## Trend
Risk tiering follows the change's shape ('additive, single-surface', 'behavior-neutral extraction', 'little product code'), not what the leg's output controls. Under-tiered legs skipped design review: one authored the flight's verification assertions (three defective gates, one would have shipped a false tick), one moved a security flow unverified, one changed what the chrome holds and produced a blocking defect in the fix pass.

## Evidence
*(local references; never submitted)*
- mission 09 flight 07, leg 4 — Leg 4 was tiered MEDIUM and skipped design review because it touched little product code, but it authored the flight's verification assertions. Three instrument defects o
- mission 15 flight 02, leg 1 — Leg 1 was tiered LOW on change shape (behavior-neutral extraction), but it moved 534 lines of the human vault flow. The four vault behavior specs covering it were never r
- mission 23 flight 01 — Leg `prompts-and-bounds` matched the low-tier description ("additive, single-surface") line by line and skipped design review. Its change to what the chrome holds for a t

## Gate
1 yes · 2 yes · 3 installed 1.2.6 low-risk definition is still shape-based · 4 plugin agentic-workflow · 5 yes. Root-cause test: one change (tier by what the leg's output controls / blast radius) removes every observation. Just at threshold.

## Prior Art
Upstream listed without search terms on 2026-12-15: #12 (unrelated) and this sweep's #27–#31. No open PRs. Classification at sweep time: **new**.

## Redaction
**Reviewer verdict**: — (not drafted)
**Approved by operator**: — (withheld)

## Submitted
Nothing was sent.
