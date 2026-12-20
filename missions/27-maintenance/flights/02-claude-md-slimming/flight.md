# Flight: CLAUDE.md Slimming

**Status**: completed
**Mission**: [Maintenance](../../mission.md)

## Contributing to Criteria

- [x] CLAUDE.md is at or under its new byte budget (target ≤ 70 KB), with no line over 1.5 KB and a unit test pinning the budget. Local PDFs, the PDF/download policy and the Electron-bump checklist live in `docs/`. The four sortie 11/12 rules are present, and the known-wrong sentences are corrected. (Findings #55–#58, #5, #71.)

---

## Pre-Flight

### Objective

This flight takes CLAUDE.md from 136,480 bytes and 318 lines to ≤ 70 KB. Today one line is 11,451 characters (the Local PDFs paragraph) and the top three lines hold 19% of the file. CLAUDE.md is loaded into every agent session and grows about 15% per feature mission, and the longer each clause, the harder a contradiction is to see. The 2026-12-19 inspection found:
- 92 of 94 claims checked were correct;
- one stale pin and one wrong sentence;
- about 80 provenance tags ("leg `x`", "Mission 23 Flight 2", "from HAT step 8");
- an estimated 60–70 KB that restates or belongs in `docs/`.

The rules stay. What moves out is reference detail, rationale and history, each into a `docs/` file that CLAUDE.md links to. A byte-budget test stops the file regrowing. The flight absorbs squawk 0248.

### Open Questions

This maintenance flight skips the Pre-Flight design phase. The design calls below are settled at leg design review:

- [x] **The keep rule.** What stays in CLAUDE.md: a rule an agent must not break, plus the test that pins it. What moves: mechanism detail, measurements, rationale, provenance and per-feature reference.
- [x] **The budget.** The byte number, the line cap (1.5 KB proposed), and whether the test also bounds section count. Precedent: `RENDERER_LINE_BUDGET` (`test/helpers/renderer-line-budget.js`), counted the way `seam-contract.test.js` counts.
- [x] **Docs homes.**
  - New: `docs/local-pdf.md` (0248), a download-policy doc (or a section of it), `docs/electron-bump-checklist.md`, and optionally `docs/reveal-gate.md`.
  - Existing: `docs/vault.md`, `docs/updates.md`, `docs/mcp-automation.md`, `docs/RELEASING.md`, `docs/dev-testing.md`, `docs/renderer-menu.md`.

### Design Decisions

N/A — decided at leg design review, recorded in the flight log.

### Prerequisites

- [x] None blocking. Coordinate with Flight 1: its CLAUDE.md edits (the `beforeunload` sentence, the partition predicate, the extraction's file names) land in this flight's new `docs/local-pdf.md` if Flight 2 lands first, or are carried over if Flight 1 lands first.

### Pre-Flight Checklist

N/A — maintenance flight (status `ready`); the open questions above are leg-design calls.

---

## In-Flight

### Technical Approach

- **Finding #55: size and structure (Action Required).**
  - **Evidence:**
    - `wc -c CLAUDE.md` = 136,480; 318 lines.
    - Longest lines: L66 (Local PDFs, 11,451 chars), L109 and L96 (reveal gate).
    - Section sizes: Password vault 18.0 KB, hostile-URL boundary incl. Local PDFs 15.6 KB, Architecture 14.0 KB, Internal bridge 8.8 KB, Update check 8.4 KB (restates `docs/updates.md`), MCP automation 7.5 KB.
    - Provenance counts: "Mission N" 26, "Flight N" 15, "leg `" 21, "sortie N" 7, "HAT" 7, "squawk N" 4.
  - **Starting plan (DOC inspector):**
    - Move Local PDFs (11.4 KB) and the PDF/download policy bullet to `docs/local-pdf.md` plus a download-policy doc, leaving about 2 KB of invariants. This absorbs squawk 0248.
    - Reduce Update check to about 5 lines that point at `docs/updates.md`.
    - Move the reveal gate's mechanism to `docs/reveal-gate.md` (or `docs/mcp-automation.md`), keeping "call the gate and list it in `GATED`".
    - Cut the vault section to about 4 KB of invariants that defer to `docs/vault.md`.
    - Strip leg and flight provenance, keeping only the name of the test that pins each rule.
  - **Byte-budget test:** a new unit test, neuter-verified.
- **Finding #56: the four sortie 11/12 rules, as present-tense bullets.**
  - Add "OS keyboard focus after a native view hide/show, under real input" to the unobservable-surfaces list and its spec-authoring rule.
  - Add the main-side corollary of focus-then-send.
  - Add "a destructive IPC echoes the displayed scope, and main re-derives and compares it".
  - Add "one pure predicate for the read and write paths".
- **Finding #57:** drop "table row 214" for `chrome-drop-files`. The channel is key #174 of 216 in `src/main/ipc-channel-table.js`, at line 224.
- **Finding #58: `docs/electron-bump-checklist.md`.**
  - Consolidate the inline re-run list in CLAUDE.md's *App database* bullet with the material already in `docs/RELEASING.md`: one checklist, not a third copy.
  - It names each measured premise a bump re-checks: `enable-features`, the PDF viewer and `will-download` premises, TLS, `node:sqlite`, `forcefullyCrashRenderer`, and Flight 1's `will-prevent-unload`.
  - It also covers the "measured on Electron 44/45.3.x" notes (DOC-4): each says what to re-measure, not a stale version.
- **Finding #5: the `file://` drop-hazard wording.**
  - The current text says "an un-cancelled `Files` drop could navigate the chrome to `file://`". It was never measured, and `navigateOnDragDrop` defaults to false (`guest-bookmark-drop.js:26`).
  - Re-word it as defence in depth, not a measured hazard.
  - Note that the chrome and overlay views have no `will-navigate` lock of their own (`app-lifecycle.js` ~204-217).
- **Finding #71: correct "(a `beforeunload` prompt holds that open)".** No prompt appears. The residual was measured and closed by the existing `did-stop-loading` sweep (`guest-wiring.js` ~1129-1134). Skip this if Flight 1 already corrected it.
- **Tests that pin CLAUDE.md text.** Before moving anything, grep `test/` for every test that reads CLAUDE.md (for example drift guards that cite it, `path-hygiene`, and the renderer budget helper's doc reference). Each is retargeted to the new home, never weakened.

### Checkpoints

- [x] Keep rule and budget decided; the target `docs/` homes listed.
- [x] Local PDFs and the download policy moved (0248 completed).
- [x] Update check, reveal gate and vault sections reduced to invariants with links.
- [x] Electron-bump checklist consolidated.
- [x] Provenance stripped; the four sortie rules added; #57, #5 and #71 corrected.
- [x] Byte-budget test green and neuter-verified; CLAUDE.md ≤ budget.

### Adaptation Criteria

**Divert if**:
- A rule cannot be moved without losing an invariant an agent needs in every session. Keep it, and raise the budget by a ruling rather than compressing the prose.
- A test pins CLAUDE.md text in a way that would have to be weakened to move it.

**Acceptable variations**:
- The budget lands between 60 and 80 KB, by ruling.
- The reveal-gate detail moves into `docs/mcp-automation.md` instead of a new file.
- The work is split into two legs by section, or into more if the review budget calls for it.

### Legs

> **Note:** These are tentative suggestions, not commitments. Legs are planned and created one at a time as the flight progresses. This list will evolve based on discoveries during implementation.

- [x] `keep-rule-and-budget`: folded into leg 01 (`budget-and-local-pdf-docs`). The budget test was set at the current size and lowered per leg. The keep rule and budget are recorded as KR1–KR4 in leg 01.
- [x] `local-pdf-and-download-docs`: `docs/local-pdf.md` and the download-policy doc (0248); CLAUDE.md keeps the invariants.
- [x] `reference-sections-to-docs`: Update check, reveal gate, vault, MCP; provenance stripped; the four sortie rules; #57, #5 and #71. Executed as two legs split by position: 02 (above `### App database`) and 03 (`reference-sections-to-docs-part-2`, the rest).
- [x] `electron-bump-checklist`: one consolidated checklist; RELEASING.md and CLAUDE.md link to it.

---

## Post-Flight

### Completion Checklist
- [x] All legs completed
- [ ] Code merged (doc and test only)
- [x] Tests passing
- [x] Documentation updated

### Verification
- `wc -c CLAUDE.md` ≤ the budget. The budget test fails when one line or about 1 KB is added past the budget (neuter-verified).
- Every rule removed from CLAUDE.md has a home: a reviewer samples 20 removed rules and finds each one in a linked `docs/` file.
- `npm test` (including every test that reads CLAUDE.md or `docs/`), `lint` and `format:check` are green.
- Squawk 0248 is completed and references this flight.
