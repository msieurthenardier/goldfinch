# Service Report 0003: Leg site lists miss registrations, config and source-text tests

**Status**: submitted
**Reported**: 2026-12-15
**Occurrences**: 16 distinct occurrences across 11 missions
**Span**: 2026-06 to 2026-11
**Plugin versions**: not recorded before 1.2.0; 1.2.0–1.2.4
**Upstream**: https://github.com/msieurthenardier/mission-control/issues/28

## Trend
A leg's affected-site list (Files Affected, consumer list, pins to re-target) is drawn from the sites
the Flight Director already knows, or from agentic-workflow's interface-changes risk check (grep
consumers of changed symbols). It misses sites that reference the change by other means:
registration lists, lint/type configuration entries, sibling registrations, and source-scan or
literal-value test pins. ≈7 of 16 were caught at design review; ≈9 surfaced at implementation or a
live run. Cost: extra review rounds, off-spec deviations, a leg added mid-flight, a suite wedged by
a stale count in an unlisted test, follow-up squawks.

## Evidence
*(local references; never submitted)*
- M04 F01 — wcId op registration site (`scope.js` `WCID_FIRST_OPS`) unnamed; caught by live dual-key run; leg 05 added mid-flight
- M04 F03 — citation audit found 3 settings-store deepEqual assertions; suite revealed 6
- M04 F05 — `renderer-globals.d.ts` / `eslint.config.mjs` glue missed in legs 2, 3, 5
- M05 F02 — "no engine change needed" draft missed an engine dereference (review caught)
- M06 F02 — recon grep limited to `src/`; four passes to close the behavior-spec fixture surface
- M06 F03 — eslint-globals / `.d.ts` onboarding missed 4 of 4 times
- M08 F03/F05 — eslint config entry unlisted (F3); tool-count bump missed a second test, suite wedged past the gate (F5)
- M12 F04 — legs 1, 4, 5 under-counted pin and consumer sites
- M15 F01 — star-sync sketch listed 3 of 5 paths
- M21 F02 — recon checked claimed item-type sites, never searched for unclaimed ones
- M21 F03 — five enumeration misses (listed sites verified, not searched)
- M22 F01 — `eslint.config.mjs` module entry omitted; squawk 0106
- M24 F02 leg 3 — source-scan pin `reveal-gate-stranding-wiring.test.js` not named
- M24 F03 leg 2 — pins keyed on a moved literal and a moved code shape not listed; 14 test files changed
- Sortie 05 — `INTERNAL_JAR_NAMES` and a seam-reachable function missed (Architect review high)
- Sortie 10 — closed-set members pinned by tests not named; deviations + squawk 0208
Sources: the flight debriefs of the flights above; M04, M06, M24 mission debriefs.

## Gate
1. Reproduces from the methodology alone — yes: any codebase with registration tables, config lists or text-asserting tests.
2. Observed cost — yes (above).
3. Not already fixed upstream — the installed plugin's interface-changes risk check is symbol-consumer-only; M24 occurrences ran that check and still missed. No upstream issue/PR.
4. Not project-owned surface — agentic-workflow leg design.
5. Statable with zero project information — yes.
Root-cause test: one change (a mechanical search for every reference to the change — symbols, literals, registrations, config — before the site list is fixed) removes every observation. Kept separate from the withheld design-claims trend (0002): completeness needs a search, not a citation.

## Prior Art
Upstream listed without search terms: one issue (#12, unrelated), no open PRs, no matching commit. Classification: **new**.

## Redaction
**Reviewer verdict**: clear (after two rewrite rounds: "pinned"/"re-targeting" project slang replaced)
**Approved by operator**: 2026-12-15

## Submitted
```
Title: [methodology] Leg site lists miss registrations, config and source-text tests

### What happens
A leg's list of places to change is built from the sites the Flight Director already knows, or from a grep for consumers of changed symbols. It misses sites that reference the change another way: registration lists, lint or type configuration entries, and tests that scan source files for patterns or assert hard-coded values.

### What was expected
The leg's affected-site list is complete before implementation starts.

### Cost
Extra design-review rounds to add missed sites; implementers updating tests the leg did not list and logging off-spec edits as deviations; one leg added mid-flight; one test suite failed on a hard-coded count in a test the leg did not list.

### Repro
1. A leg adds another item of an existing kind, or moves code.
2. The interface-changes risk check greps consumers of the changed symbol.
3. Implementation finds a registration list, config entry or source-text test the leg did not name.

### Plugin
not recorded before 1.2.0; 1.2.0–1.2.4

### Skill
agentic-workflow

### Phase
leg design

### Occurrences
16 occurrences across 11 missions

### Span
2026-06 to 2026-11
```
