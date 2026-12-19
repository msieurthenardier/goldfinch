# Squawk 0272: Leg Developers get no pointer to the project apparatus notes

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
Mission 25 Methodology Feedback 9: implementing Developers are not told where the project's apparatus rules live. These are the internal-page dev loop (stale modules on reload; `openTab` refuses `goldfinch://`) and the behavior-test crew's *Reaching internal pages* notes. They rediscover them mid-leg. Add a short pointer to both in the Implement prompt of `.flightops/agent-crews/leg-execution.md`. The crew file is the project's to customise and is not plugin-synced. Source: maintenance report 2026-12-19, finding #70; Mission 25 debrief action item (operator decision: local fix).

## Evidence
- `.flightops/agent-crews/leg-execution.md:121` *Developer: Implement*: no match for "apparatus", "internal page" or "dev-testing".
- Targets: `docs/dev-testing.md` *Internal-page dev loop* (~160); `.flightops/agent-crews/behavior-tests-execution.md:199` *Reaching internal pages*.

## Corrective Action
*(written at completion)*

## Verification
The Implement prompt names both locations in one or two lines. `npm test` is green (`path-hygiene` scans tracked files).

## Sign-Off
*(written at completion)*
