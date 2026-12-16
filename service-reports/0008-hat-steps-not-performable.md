# Service Report 0008: HAT and operator steps written so the operator can't perform or follow them

**Status**: withheld
**Reported**: 2026-12-15
**Occurrences**: 9 distinct occurrences across 9 missions
**Span**: 2026-07 to 2026-11
**Plugin versions**: not recorded before 1.2.0; 1.2.0–1.2.4
**Upstream**: —

**Withheld 2026-12-15 — deferred, not declined.** The operator scoped this sweep to the six trends with the most evidence; this trend passed the threshold and the gate but was not drafted. No text was drafted or sent. The next sweep should re-propose it as **New**, noting that it was deferred (not refused) here.

## Trend
HAT steps and operator-facing behavior-test rows are written without checking the operator can perform them as written: actions that don't exist or can't arise, internal shorthand or coordinates instead of on-screen terms, two presses bundled in one row, no warning before an observation only the operator's eyes can make. Cost: wasted HAT runs, a smoke that missed both defects the HAT found, reruns, throwaway secrets released and a follow-up squawk.

## Evidence
*(local references; never submitted)*
- mission 09 flight 10 — A3's deleted-jar HAT test case was not reachable by an end user, and the operator rejected it.
- mission 15 (F3 operator sessions) — The FD passed pixel coordinates (`x≈1243, y≈104`) from `evaluate` straight to the human across four sessions.
- mission 17 flight 01 (HAT) — Under WSLg, each report round trip dropped window focus, so hasFocus() and synthetic pressKey probes were unreliable. HAT steps 4/5/7 were mapped to run-log evidence inst
- mission 18 flight 02 (witnessed HAT) — Mid-run operator cues used internal shorthand (DD-X, component names) and drifted from what was on the operator's screen; the operator had to scroll up to find pending qu
- mission 21 flight 03 — Several HAT steps had to be redone:
- sortie 03 — A `[by-eye]` row bundled two physical presses into one checkpoint and gave no one-at-a-time attribution protocol. The operator's first attempt could not be attributed (4 
- sortie 06 — The FD wrote HAT steps the operator could not perform. "Unpin the vault icon" is impossible (it isn't pinnable), "change chrome zoom" can't be done because zoom targets t
- sortie 08 — The operator read "middle-click the body" as "click the middle of the tab". Separately, the leg-01 smoke ran on a noisy 18-tab dev profile with uniform widths, so it coul
- mission 24 flight 02 leg 5 (admin-reach-refusal live run) — The run protocol has no warning before an action whose evidence is the operator's eyes. The operator missed two dialog reads (steps 6b, 12). On one rerun the operator ans

## Gate
1 yes · 2 yes · 3 nothing in installed 1.2.6 checks operator-step performability · 4 plugin agentic-workflow HAT guidance / behavior-test AUTHORING · 5 yes. Root-cause test: one operator-step authoring check (performable as written, plain on-screen terms, one action, warn before by-eye evidence) removes every observation.

## Prior Art
Upstream listed without search terms on 2026-12-15: #12 (unrelated) and this sweep's #27–#31. No open PRs. Classification at sweep time: **new**.

## Redaction
**Reviewer verdict**: — (not drafted)
**Approved by operator**: — (withheld)

## Submitted
Nothing was sent.
