# Leg: electron-bump-checklist

**Status**: completed
**Flight**: [CLAUDE.md Slimming](../flight.md)

## Objective

Consolidate the Electron-bump re-run list into one checklist, `docs/electron-bump-checklist.md`, that CLAUDE.md and `docs/RELEASING.md` link to, and set the final CLAUDE.md budget: 70,000 bytes, 1,500 bytes per line.

## Context

**Finding #58.** The bump re-run list lives inline in CLAUDE.md *App database* (store suite; `third-party-cookie-isolation`; `tls-posture` + `tls-pq-posture` + the `docs/post-quantum.md` stamp; `local-pdf`; `web-compat-pdf`; and, after Flight 1, the `will-prevent-unload` semantics). `docs/RELEASING.md` may hold more.

Measured premises scattered through CLAUDE.md ("measured on Electron 44/45.3.x") each need a "what to re-measure" line instead of a stale version:
- `forcefullyCrashRenderer` reporting `crashed`;
- the sandboxed-guest SIGSEGV/SIGABRT behaviour;
- the guest preload IPC probe;
- `clipboard` promises;
- the update-check `net.fetch` options;
- `sendInputEvent` listener timing;
- the `enable-features` name;
- the PDF viewer id and the `will-download` premises;
- `node:sqlite`;
- `will-prevent-unload`.

The rulings are KR1–KR4 in leg 01's Context. Squawk 0252 (2026-12-19) is a worked example of a full bump run: its Verification section lists exactly what ran.

## Inputs

CLAUDE.md after leg 03; `docs/RELEASING.md`; `docs/post-quantum.md`; `squawks/0252-electron-45-8-2.md`.

## Outputs

- `docs/electron-bump-checklist.md` (new), with:
  - (1) the gates every bump runs: `npm test` incl. the store suite, typecheck, lint, format, audit, pack + `check-fuses`;
  - (2) the live specs every bump runs, and why each one;
  - (3) a table of measured premises: premise | where it is relied on (file/symbol) | how to re-measure | last measured on (version, date);
  - (4) the docs to re-stamp (`docs/post-quantum.md`);
  - (5) a pointer to squawk 0252 as the worked example.
- CLAUDE.md: the inline list replaced by one sentence and a link. Each "measured on Electron X" note becomes either a pointer to the checklist row or is moved there whole (KR1).
- `docs/RELEASING.md`: links the checklist and removes any duplicate list.
- `test/unit/claude-md-budget.test.js`: final constants `70000` and `1500`.

## Acceptance Criteria

- [ ] **AC1.** The checklist covers every item of the old inline list and every measured premise CLAUDE.md or `docs/RELEASING.md` named. A fact checklist in the flight log maps old text to the new row.
- [ ] **AC2.** CLAUDE.md is ≤ 70,000 bytes and every line is ≤ 1,500 bytes. The budget test's constants are exactly `70000` and `1500`, and the test is green. If 70,000 cannot be reached without dropping an invariant, STOP. Record the size reached, the candidate cuts and why each is an invariant, and signal `[BLOCKED:budget]`. The FD rules on the number. That is a flight Divert criterion: a budget raised by ruling, never by compressed prose.
- [ ] **AC3.** No duplicate bump list remains in `docs/RELEASING.md` or CLAUDE.md.
- [ ] **AC4.** `npm test`, `typecheck`, `lint` and `format:check` are green on the staged tree. The links resolve.

## Verification Steps

`wc -c CLAUDE.md`; the budget test; a grep for "measured on Electron" in CLAUDE.md (each hit justified); the gates.

## Implementation Guidance

Build the checklist from CLAUDE.md *App database*'s list, `docs/RELEASING.md`, every "measured on"/"re-measured on" note in CLAUDE.md and `docs/`, and squawk 0252's Verification section. Then trim CLAUDE.md. If it is still over 70,000 bytes, apply KR1 to whatever reference detail remains (largest sections first), never to invariants.

## Files Affected

`docs/electron-bump-checklist.md` (new), `CLAUDE.md`, `docs/RELEASING.md`, `test/unit/claude-md-budget.test.js`.

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
