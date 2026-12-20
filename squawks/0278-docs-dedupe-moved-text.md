# Squawk 0278: de-duplicate the text Flight 2 moved into existing docs

**Status**: completed
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: 2026-12-20

## Report
Mission 27 Flight 2 moved CLAUDE.md reference text into existing docs verbatim, without merging it with what those docs already said. Two places now carry duplicate facts that will drift:
- `docs/updates.md`: the new *Implementation reference* section overlaps the doc's earlier sections.
- The reveal gate: `docs/reveal-gate.md` is the full reference, but `docs/vault.md` and `docs/mcp-automation.md` still restate parts of it.

For each fact, keep one canonical home and replace the other copies with a link. No fact may be lost. Use the same no-loss sentence audit the flight review used.

## Evidence
Flight 2 debrief: Developer and Architect findings.

## Corrective Action
- `docs/updates.md`: deleted the *Implementation reference (moved from CLAUDE.md)* section. Each fact now sits in the section it belongs to (code shape and request details under *What is asked* / *What the request carries*; state routing under *State and bridge*; Check now internals; the About controller, frozen ids, Check now row, kebab state and dot under *Where it shows*; installer selection, address building and "in progress" under *Download now*; the dev-override note under *Developer variables*).
- Reveal gate: `docs/reveal-gate.md` is the one home. A new *Further detail* section there absorbed the facts that `docs/vault.md` and `docs/mcp-automation.md` carried only in their own copies (dialog nature, admin-activity stamp rules, refusal shapes, stranding rules from the automation side, not-gated list, trace). `docs/vault.md` and `docs/mcp-automation.md` now keep only vault-specific text (page behaviour, locked/epoch rules, `busy`, write table) and tier-specific text (bridge method names, update download / Check now, fill read-back) and link to the reference.
- CLAUDE.md not edited.

## Verification
A sentence audit shows no fact lost. Each fact appears in one doc. `npm test` is green.

Audit (script and old copies kept in the session scratchpad, not committed): the old *Implementation reference* section, the old vault.md reveal-gate section and the old mcp-automation.md reveal-gate section were split on sentence ends, normalized to lowercase alphanumerics, and searched across all `docs/*.md` plus CLAUDE.md. Checked 97, matched 50, misses 47 (all reworded when merged; hand-judged against the new text), real losses 1 (the "window is sound because every admin action is itself a request" and "no dialog in everyday use" sentences), fixed in `docs/reveal-gate.md`; final real losses 0.

## Sign-Off
Independent Reviewer (squawk turnaround 2026-12-20): `[HANDOFF:confirmed]` on the batch diff, after one fix cycle for three text nits (0277 status, the 0274 placeholder, and one sentence in `docs/reveal-gate.md`). Committed as `squawk: turnaround 2026-12-20` on branch `squawk/turnaround-2026-12-20`.
