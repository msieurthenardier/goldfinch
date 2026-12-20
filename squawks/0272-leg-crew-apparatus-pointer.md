# Squawk 0272: Leg Developers get no pointer to the project apparatus notes

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
Mission 25 Methodology Feedback 9: implementing Developers are not told where the project's apparatus rules live. These are the internal-page dev loop (stale modules on reload; `openTab` refuses `goldfinch://`) and the behavior-test crew's *Reaching internal pages* notes. They rediscover them mid-leg. Add a short pointer to both in the Implement prompt of `.flightops/agent-crews/leg-execution.md`. The crew file is the project's to customise and is not plugin-synced. Source: maintenance report 2026-12-19, finding #70; Mission 25 debrief action item (operator decision: local fix).

## Evidence
- `.flightops/agent-crews/leg-execution.md:121` *Developer: Implement*: no match for "apparatus", "internal page" or "dev-testing".
- Targets: `docs/dev-testing.md` *Internal-page dev loop* (~160); `.flightops/agent-crews/behavior-tests-execution.md:199` *Reaching internal pages*.

## Corrective Action
Added a three-line pointer to the *Developer: Implement* prompt in `.flightops/agent-crews/leg-execution.md`, naming `docs/dev-testing.md` -> *Internal-page dev loop* (line 161) and `.flightops/agent-crews/behavior-tests-execution.md` -> *Reaching internal pages* (line 199), with the two gotchas in brief. No other prompt or section changed.

## Verification
The Implement prompt names both locations in one or two lines. `npm test` is green (`path-hygiene` scans tracked files).
Gates run on the staged tree: `npm test`, `npm run lint`, `npm run format:check`: `npm test` 8084 pass, 0 fail, 1 skipped; `lint` and `format:check` clean. Both targets confirmed: `docs/dev-testing.md` *Internal-page dev loop* (line 161) and `.flightops/agent-crews/behavior-tests-execution.md` *Reaching internal pages* (line 199).

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff plus one fix-cycle re-review, 2026-12-20
**Verdict**: confirmed: both target headings exist; three lines inside the Developer: Implement fenced block, with the crew file's sections and other prompts untouched. Fix cycle 1: gate results recorded in Verification. Gates: `npm test` 8084 pass, 0 fail, 1 skipped; lint and `format:check` clean
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-e`
