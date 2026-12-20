# Flight Debrief: CLAUDE.md Slimming

**Date**: 2026-12-20
**Flight**: [CLAUDE.md Slimming](flight.md)
**Status**: landed
**Duration**: 2026-12-20 - 2026-12-20
**Legs Completed**: 4 of 4. The planned `keep-rule-and-budget` leg was folded into leg 01, and `reference-sections-to-docs` was split in two by position.
**Plugin version**: mission-control 1.2.6

## Outcome Assessment

### Objectives Achieved
- **Size.** CLAUDE.md went from 139,274 to 60,567 bytes, and its longest line from 11,451 to 1,160 bytes. `test/unit/claude-md-budget.test.js` pins the budget at 70,000 bytes and 1,500 bytes per line; the test was neuter-verified at every leg.
- **New docs:** `docs/local-pdf.md`, `docs/download-policy.md`, `docs/architecture.md`, `docs/reveal-gate.md` and `docs/electron-bump-checklist.md`. Seven existing docs were extended.
- **Fixes and closures.**
  - Squawk 0248 is closed.
  - The four sortie 11/12 rules are added.
  - Finding #57 (the stale table-row number) is fixed.
  - Finding #5 (the drop hazard) is now stated as defence in depth, citing the probe comment.
  - Finding #71 is confirmed.
- **No fact lost.** The flight review checked 826 sentences of the old file. 811 matched verbatim, and the 15 misses were all re-wraps or deliberate corrections.
- **Tests.** `npm test`: 8068 pass, 0 fail, 1 skipped (the pre-existing conditional skip in `stable-tag-check.test.js`), 4 todo. The suite took 13.5 s wall clock.

### Mission Criteria Advanced
Mission 27's CLAUDE.md criterion (target ≤ 70 KB) is met, and so is the "what stays in CLAUDE.md" open question (KR1/KR2).

## What Went Well
- **Setting the budget test to the current size and lowering it each leg** kept the tree green throughout. Leg 01 set 126,000 / 8,300, then 92,000 / 3,300, 62,000 / 1,400, and finally 70,000 / 1,500.
- **Copying the moved text verbatim by script before restructuring** made the no-loss audit mechanical. The Reviewer's sentence matcher found zero real losses.
- **Splitting the reference leg by CLAUDE.md position** (above and below `### App database`) kept each Developer context manageable. Each half shrank by 50–56%.
- **The bump checklist's premises table** brings together 17 measured Chromium/Electron premises that were scattered across five files. Each row says where it is relied on and how to re-measure it.

## What Could Be Improved

### Process
- **Size legs by bytes moved.** Leg 02 had to be split before it went in flight, because 55 KB of moves would not fit one Developer context. About 30 KB per leg is a workable figure for this project.
- **The split specs are near-identical.** Legs 02 and 03 are 92-line copies. A single spec with a "half" parameter would avoid that.

### Technical
- **Moved text is not de-duplicated against what the receiving doc already said.**
  - `docs/updates.md` gained an *Implementation reference* that overlaps its earlier sections.
  - The reveal gate is described in `docs/reveal-gate.md` and partly in `docs/vault.md` and `docs/mcp-automation.md`.
  - `docs/architecture.md` (59 KB, 24 sections) is an archive of what left CLAUDE.md, not a structured reference.
  - Two sources of the same fact will drift. Logged as squawk 0278. A later split of `architecture.md` by subsystem is a recommendation, not urgent.
- **The budget has 9.4 KB of headroom, about 15%.** A ceiling far above the actual size gives little pressure. Both crew members suggested ratcheting it to about 62 KB. That is an operator call on headroom policy, carried to the mission debrief.
- **There is no link-existence check.** A renamed doc or heading silently breaks a CLAUDE.md pointer. Logged as squawk 0277.
- **Some sections are still heavy.** *Architecture* is about 7.6 KB, *Password vault* about 5.8 KB and *Flight Operations* about 4.3 KB. They are rule-dense rather than reference, so they stay, but they are the first candidates if the budget tightens.

### Documentation
- **Provenance tags remain in *Flight Operations*.** This is deliberate (an FD ruling): the tags are the operator's rule citations.
- **Suite wall-clock time.** 13.5 s for 8,073 tests, against 8.9 s for 7,382 in the latest prior debrief. Host load was not measured; this flight added two tests. Re-measure on a quiet host, a watch item that continues from earlier debriefs.

## Deviations and Lessons Learned

| Deviation | Reason | Standardize? |
|-----------|--------|--------------|
| `keep-rule-and-budget` folded into leg 01 | A budget test set at the current size is green from the start, so it needs no leg of its own | Yes |
| Leg 02 split in two by file position before in-flight | Too much to move for one context | Yes: size documentation legs by bytes |
| The FD made the keep-rule, budget and doc-home rulings (KR1–KR4) | The operator asked for autonomous completion | n/a |

## Key Learnings
- **A doc-slimming flight is safe when it moves text verbatim and audits mechanically.** Rewriting while moving is where facts get lost.
- **A keep rule needs an example.** The reveal-gate line ("call the gate; list it in `GATED`") was the model the Developers followed for every section.

## Methodology Observations
1. **Leg sizing for documentation moves** (`agentic-workflow` 2a "Size for decisions and risk, not effort", plugin 1.2.6).
   - **What happened:** the guidance sizes legs by decisions. A pure move leg has none, so the leg was sized as one, and 55 KB of moves exceeded a Developer's working context.
   - **Response:** the FD split it before it went in flight.
   - **Cost:** one leg split and a duplicated spec.
   - **Expected:** a note that context volume is a sizing constraint for move/refactor legs.
2. **Risk-tiering documentation legs.** All four legs were tiered LOW (no source change), so none had a design review. The flight review's no-loss audit was the only guard, and it worked. Recorded as an observation only.

## Recommendations
1. De-duplicate the moved text against the existing docs (squawk 0278), before the docs drift.
2. Add a link-existence check to the budget test (squawk 0277).
3. Operator decision: ratchet the byte budget closer to the actual size (about 62–64 KB) so that new material must land in `docs/`.
4. Add a project planning rule: a new CLAUDE.md paragraph lands with its `docs/` home, written as a one-line rule plus a pin and a link.

## Action Items
- [ ] Squawk 0277: link-existence check in `claude-md-budget.test.js`.
- [ ] Squawk 0278: de-duplicate the update-check and reveal-gate text across `docs/`.
- [ ] Operator: decide whether to ratchet the CLAUDE.md byte budget.
- [ ] Later: split `docs/architecture.md` by subsystem when it next grows.
