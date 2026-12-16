# Service Report 0009: The single end-of-flight commit has no slot for legs needing committed code or a live/external run

**Status**: withheld
**Reported**: 2026-12-15
**Occurrences**: 7 distinct occurrences across 5 missions
**Span**: 2026-07 to 2026-11
**Plugin versions**: not recorded before 1.2.3; 1.2.3–1.2.4
**Upstream**: —

**Withheld 2026-12-15 — deferred, not declined.** The operator scoped this sweep to the six trends with the most evidence; this trend passed the threshold and the gate but was not drafted. No text was drafted or sent. The next sweep should re-propose it as **New**, noting that it was deferred (not refused) here.

## Trend
agentic-workflow defers review and commit to the end of the flight and has only [LAND:leg]. Legs whose verification needs committed or pushed code, a CI dispatch, or a live behavior run were left in-flight across commits, ended with an ad-hoc signal, or forced improvised mid-flight review passes; uncommitted work sat unprotected for a day; whole-flight staging made git commit -a unsafe. Cost: three improvised review passes, custom spawn-prompt instructions, a Developer report misstating a leg's state, work at risk, a near-miss incomplete commit. (M23 F03's two observations are one occurrence.)

## Evidence
*(local references; never submitted)*
- mission 06 flight 03 — The flight deviated from the single flight-level review-and-commit model. Legs 1–4 were committed, and leg 5 (the verify leg) ran against the committed baseline with it
- mission 23 flight 01 — Four legs of source stayed uncommitted for a day so that one reviewed commit could be made. During the fix pass, a snapshot outside the tree was the only protection.
- mission 23 flight 03 — Leg 07 needed a push mid-flight for a GitHub workflow run, but the skill defers review and commit to the end of the flight. The FD improvised three review passes, for leg
- mission 23 flight 03 — Legs 06, 07 and 12 ended with `[HANDOFF:review-needed]` and stayed in-flight until a behavior spec ran or a workflow run was authorised. The skill has only `[LAND:leg]`.
- mission 24 flight 01 leg 1 — The leg's live verification was an outward-facing `workflow_dispatch` with real runner cost. The skill gives it no slot, so the FD improvised: commit, open the PR, ask th
- mission 24 flight 02 leg 5 — One leg held spec edits (autonomous) plus a live run with the operator. Part A rode the flight's review and commit, and the leg stayed `in-flight` across that commit unti
- sortie 09 — Leg 02 ended with `[HANDOFF:review-needed]` and stayed `in-flight` until the FD's behavior-spec run. The same happened in Mission 23 Flight 3, so it recurs.
- mission 09 flight 07 — The single end-of-flight commit makes `git commit -a` or `git add -u` actively dangerous. Here it would have silently dropped four new product source files, and nothing i

## Gate
1 yes · 2 yes · 3 not in installed 1.2.6 · 4 plugin agentic-workflow · 5 yes. Root-cause test: one change to the leg lifecycle (a sanctioned mid-flight review/commit checkpoint plus a leg state for 'implemented, awaiting live or external verification') removes every observation.

## Prior Art
Upstream listed without search terms on 2026-12-15: #12 (unrelated) and this sweep's #27–#31. No open PRs. Classification at sweep time: **new**.

## Redaction
**Reviewer verdict**: — (not drafted)
**Approved by operator**: — (withheld)

## Submitted
Nothing was sent.
