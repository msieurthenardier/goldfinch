# Squawk 0258: Record the required-check ruling and the accepted prerelease gap

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-19
**Completed**: —

## Report
Operator ruling 2026-12-19 (maintenance finding #10): "Build check (linux)" becomes a required status check on the `main` ruleset. The operator applies that repository setting. Prerelease tags keep skipping the on-main check, so a pushed rc tag on an unmerged commit can still publish a prerelease with no tests behind it. That gap is accepted: a prerelease is never "latest", the update check believes stable tags only, and releases are immutable. This settles Mission 24's pending ruling (tests in the release build, or a check that the tagged commit passed CI). Record the rule and the accepted gap where release process is documented.

## Evidence
- `gh api repos/:owner/:repo/rulesets` main ruleset has no `required_status_checks` (as of 2026-12-19).
- `.github/workflows/build.yml:89-90`: the reachability check runs for stable tags only. `docs/RELEASING.md:73,224-225`: an rc "need not be on main".

## Corrective Action
*(written at completion)*

## Verification
After the operator applies the setting, `gh api` shows the required check. `docs/RELEASING.md` and CLAUDE.md *Release / CI* state the rule and the accepted prerelease gap, and close the Mission 24 ruling. `npm test` stays green (release-workflow and docs tests).

## Sign-Off
*(written at completion)*
