# Squawk 0258: Record the required-check ruling and the accepted prerelease gap

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: 2026-12-20

## Report
Operator ruling 2026-12-19 (maintenance finding #10): "Build check (linux)" becomes a required status check on the `main` ruleset. The operator applies that repository setting. Prerelease tags keep skipping the on-main check, so a pushed rc tag on an unmerged commit can still publish a prerelease with no tests behind it. That gap is accepted: a prerelease is never "latest", the update check believes stable tags only, and releases are immutable. This settles Mission 24's pending ruling (tests in the release build, or a check that the tagged commit passed CI). Record the rule and the accepted gap where release process is documented.

## Evidence
- `gh api repos/:owner/:repo/rulesets` main ruleset has no `required_status_checks` (as of 2026-12-19).
- `.github/workflows/build.yml:89-90`: the reachability check runs for stable tags only. `docs/RELEASING.md:73,224-225`: an rc "need not be on main".

## Corrective Action
Read-only re-check 2026-12-20: `gh api repos/:owner/:repo/rulesets/19626957` (ruleset `main`) returns `required_status_checks: [{"context":"Build check (linux)","integration_id":15368}]`; no setting was changed. Added the subsection *Required check and the accepted prerelease gap* to `docs/RELEASING.md` (rule, the accepted rc gap and its three reasons, Mission 24 ruling settled) and one clause to CLAUDE.md *Release / CI* "PR-time checks". Mission 24's pending item is in `missions/24-maintenance/flights/01-release-integrity/flight-debrief.md` (next-gap recommendation 2); annotated there with one dated line.

## Verification
After the operator applies the setting, `gh api` shows the required check. `docs/RELEASING.md` and CLAUDE.md *Release / CI* state the rule and the accepted prerelease gap, and close the Mission 24 ruling. `npm test` stays green (release-workflow and docs tests).

Result: see gate counts reported with the hand-off.

## Sign-Off
**Reviewer**: an independent Reviewer crew agent (Sonnet), batch review of the staged diff, 2026-12-20
**Verdict**: confirmed: the ruleset read-back confirms the required check; the prerelease-gap rationale matches `parseStableTag`; the CLAUDE.md edit is within budget. Gates: `npm test` 8071 pass, 0 fail; typecheck, lint and `format:check` clean; `npm audit --audit-level=high` exit 0
**Commit**: the batch turnaround commit that adds this file on `squawk/turnaround-2026-12-20-b`
