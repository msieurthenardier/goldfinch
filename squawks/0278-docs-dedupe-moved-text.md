# Squawk 0278: de-duplicate the text Flight 2 moved into existing docs

**Status**: open
**Type**: servicing
**Severity**: routine
**Reported**: 2026-12-20
**Completed**: —

## Report
Mission 27 Flight 2 moved CLAUDE.md reference text into existing docs verbatim, without merging it with what those docs already said. Two places now carry duplicate facts that will drift:
- `docs/updates.md`: the new *Implementation reference* section overlaps the doc's earlier sections.
- The reveal gate: `docs/reveal-gate.md` is the full reference, but `docs/vault.md` and `docs/mcp-automation.md` still restate parts of it.

For each fact, keep one canonical home and replace the other copies with a link. No fact may be lost. Use the same no-loss sentence audit the flight review used.

## Evidence
Flight 2 debrief: Developer and Architect findings.

## Corrective Action
*(written at completion)*

## Verification
A sentence audit shows no fact lost. Each fact appears in one doc. `npm test` is green.

## Sign-Off
*(written at completion)*
