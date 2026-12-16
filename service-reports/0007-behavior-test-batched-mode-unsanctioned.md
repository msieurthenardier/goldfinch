# Service Report 0007: Behavior-test runs use an unsanctioned batched or overlapped mode

**Status**: withheld
**Reported**: 2026-12-15
**Occurrences**: 9 distinct occurrences across 6 missions
**Span**: 2026-06 to 2026-12
**Plugin versions**: not recorded before 1.2.0; 1.2.0–1.2.4
**Upstream**: —

**Withheld 2026-12-15 — deferred, not declined.** The operator scoped this sweep to the six trends with the most evidence; this trend passed the threshold and the gate but was not drafted. No text was drafted or sent. The next sweep should re-propose it as **New**, noting that it was deferred (not refused) here.

## Trend
The behavior-test skill defines only live and re-spawn-per-checkpoint modes, judging each checkpoint before advancing. Orchestrators repeatedly ran an off-protocol batched mode (one Executor pass, then a cold Validator judging from evidence files) or overlapped Validator turns with the next Executor turn, each time logged as a deviation and re-approved. Cost: fresh approval and prompt engineering each run, Validator unable to re-observe live state (inconclusive verdicts), one unusable Executor output. Still absent from 1.2.6.

## Evidence
*(local references; never submitted)*
- mission 01 flights 02, 03, 05 — Multi-turn `SendMessage` continuation was not available, so every behavior run was one consolidated pass (Executor, then an independent Validator) instead of judging step
- sortie 02 — The skill defines only two modes: live, and re-spawn per checkpoint. The regression sweep (six specs, about 43 checkpoints) ran in an operator-approved ad-hoc batched mod
- sortie 03 — The skill requires one Executor turn per checkpoint, which meant about 28 round-trips for 14 checkpoints. The Orchestrator improvised batches (4–8 and 9–13) with per-
- sortie 09 — The spec relaunches the app, so it ran as one Executor pass followed by a cold Validator: batched mode again, as in Flight 3. It passed 14/14 with nothing inconclusive.
- mission 23 flight 01 — After the first run, which took about 16 agent turns for 8 checkpoints, runs were batched: one Executor pass and a separately spawned Validator working from files. The sk
- mission 23 flight 02 — All twenty-odd runs were batched (Executor pass, then a cold Validator). The Validator returned "inconclusive" where a live one would have re-observed, and one Executor d
- mission 23 flight 03 — Both spec runs used one Executor pass and one cold Validator, because the specs relaunch the app and re-mint keys mid-run. It worked (25/25 judged), but the mode is not d
- mission 25 flight 01 (behavior test) — The skill says "judge before advancing". The FD overlapped each Validator turn with the next Executor turn wherever the next actions could not change the judged state, an
- mission 25 flight 02 (behavior test) — For the second consecutive flight, Validator turns overlapped the next Executor turn only where the judged evidence could not change, with each checkpoint's evidence save

## Gate
1 yes · 2 yes (inconclusive judgements, per-run re-approval) · 3 not in installed 1.2.6 behavior-test skill · 4 plugin behavior-test skill · 5 yes. Root-cause test: one change (sanctioned batched/overlapped modes with their safety conditions) removes every observation. The one-agent / FD-driven collapse (M02, M13) is a separate, smaller cluster.

## Prior Art
Upstream listed without search terms on 2026-12-15: #12 (unrelated) and this sweep's #27–#31. No open PRs. Classification at sweep time: **new**.

## Redaction
**Reviewer verdict**: — (not drafted)
**Approved by operator**: — (withheld)

## Submitted
Nothing was sent.
