# Squawk 0249: retire the local Concourse CI; ci.yml runs on PRs and pushes to main again

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-18
**Completed**: 2026-12-18

## Report
The operator is removing Concourse from the pipeline. Operator decisions (2026-12-18):
1. `.github/workflows/ci.yml` becomes the automatic check again: `pull_request` and `push` to `main`, with `workflow_dispatch` kept. The header comment that says CI moved to Concourse is replaced.
2. `ci/` is deleted entirely (`README.md`, `pipeline.yml`, `set-pipeline.sh`, `tasks/*.yml`).

Tests and docs that name `ci/` follow. Historical records (missions, squawks, maintenance reports, behavior-test runs) stay untouched.

## Evidence
- `.github/workflows/ci.yml` header: "CI MOVED TO LOCAL CONCOURSE …"; `on:` holds only `workflow_dispatch:`.
- `test/unit/ci-image-pins.test.js`: scans `ci/tasks/*.yml` for image digests (delete it).
- `test/unit/ci-format-gate.test.js`: test `'ci/tasks/lint.yml: runs npm run lint before npm run format:check'` and the `LINT_YML` constant (drop them; keep the package.json, ci.yml and .prettierignore pins, and update the header comment).
- `CLAUDE.md`: the `npm run format:check` command line ("`ci/tasks/lint.yml`, run on local Concourse …"), the *Packaged builds have three runtime fuses off* bullet ("runs after packing in `ci/tasks/package-linux.yml` and `ci.yml`"), and the Release / CI bullet "**PR-equivalent checks run on the local Concourse instance, not GitHub Actions**".
- `docs/RELEASING.md:63`: "`ci.yml` and `ci/tasks/audit.yml` remain the PR-time gates"; `docs/RELEASING.md:249`: "`ci/tasks/package-linux.yml`, and the *Check Electron fuses* step".
- Squawk 0227 installed `jq` in `ci/tasks/test.yml` so the release-state `jq` test runs routinely. GitHub's `ubuntu-latest` image ships `jq`, so ci.yml covers it with no install step. Confirm, and do not add one unless it is missing.

## Corrective Action
- Deleted `ci/` and `test/unit/ci-image-pins.test.js`.
- `ci.yml`: `on:` is now `pull_request`, `push` to `main`, and `workflow_dispatch` (never `pull_request_target`); the Concourse header comment was replaced. Steps, SHA pins, permissions and concurrency are unchanged.
- `ci-format-gate.test.js`: dropped the `ci/tasks/lint.yml` test and `LINT_YML`; header updated. Three tests remain.
- `CLAUDE.md` (format:check line, fuses bullet, Release / CI bullet) and `docs/RELEASING.md` (two references) now point at `ci.yml` / the release `build` job.
- Squawk 0227 (`jq` for the release-state test): ci.yml runs on `ubuntu-latest`, whose image ships `jq`, so no install step was added. Per the operator's brief; not independently run on a runner.

## Verification
Run on the staged tree: `npm test` 8007 pass, 0 fail (1 skipped, 4 todo, pre-existing); `npm run typecheck`, `npm run lint`, `npm run format:check` clean.
Final `git grep -n -i 'concourse\|ci/tasks\|ci/pipeline\|ci/README\|fly -t\|set-pipeline'` remaining hits: `missions/`, `maintenance/`, other `squawks/` (historical); `tests/behavior/tab-keyboard-operability.md:44` and its `runs/` log (an unrelated Concourse instance that squatted on port 8080, not this CI; exempt); `.flightops/` (plugin-synced generic list, exempt).


## Sign-Off
**Reviewer**: independent Reviewer (Sonnet), 2026-12-18
**Verdict**: confirmed — `on:` is `pull_request` / `push` to `main` / `workflow_dispatch` with no `pull_request_target`; least privilege and SHA pins intact; steps untouched; the CLAUDE.md and RELEASING.md rewrites checked against `ci.yml` (Format check, audit, fuse check) and `build.yml` (audit, check-fuses); no live `ci/` or Concourse reference left; `npm test` 8007 pass, 0 fail; lint, typecheck and format:check clean. Noted, not blocking: a squash-merged PR runs the suite twice (PR, then `main`), which is what the operator chose.
**Commit**: the commit that adds this file on `squawk/0249-retire-local-concourse-ci`
