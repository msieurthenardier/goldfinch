# Leg: budget-and-local-pdf-docs

**Status**: completed
**Flight**: [CLAUDE.md Slimming](../flight.md)

## Objective

Add a CLAUDE.md byte-budget test. Move the Local PDFs and the PDF/download policy reference text out of CLAUDE.md into `docs/local-pdf.md` and `docs/download-policy.md`, keeping only their invariants in CLAUDE.md. This completes squawk 0248.

## Context

**FD rulings for the whole flight** (the operator delegated design calls: "complete the mission autonomously"). They are recorded in the flight log and bind all three legs.

- **KR1, the keep rule.**
  - **What stays in CLAUDE.md:** a rule an agent must not break while editing code, stated in the present tense; the name of the test or scan that pins it; and a link to the doc that explains it.
  - **What moves to `docs/`:**
    - mechanism detail;
    - measurements and the Electron version they were taken on;
    - rationale;
    - accepted residuals;
    - per-feature reference;
    - provenance (mission, flight, leg, sortie, HAT and squawk tags).

    A provenance tag may stay only where it is the NAME of something an agent must find, such as a test file or a ruling cited by a test.
  - **Nothing is lost.** Every rule and fact that leaves CLAUDE.md lands, substantially verbatim, in a `docs/` file that CLAUDE.md links to. "Verbatim in substance" means you may re-wrap and re-order, and you must keep every fact. The `docs/` files are not budgeted.
- **KR2, the budget.**
  - CLAUDE.md ≤ **70,000 bytes** (UTF-8, `fs.readFileSync(...).length`).
  - Every line ≤ **1,500 bytes**.
  - No section-count bound.
  - The test is `test/unit/claude-md-budget.test.js`, with constants `CLAUDE_MD_BYTE_BUDGET` and `CLAUDE_MD_LINE_BYTES_MAX`. It reports the actual numbers in its failure message, and it is neuter-verified.
  - **Lowered per leg.** This leg sets the byte budget to the size it leaves, rounded UP to the next 1,000, and the line cap to the longest line it leaves rounded up to the next 100. Leg 02 lowers both. Leg 03 sets the final 70,000 and 1,500. The test is green at every leg.
- **KR3, the docs homes.**
  - `docs/local-pdf.md` (new, this leg) and `docs/download-policy.md` (new, this leg).
  - `docs/reveal-gate.md` (new, leg 02).
  - `docs/electron-bump-checklist.md` (new, leg 03).
  - The existing docs gain sections: `docs/vault.md`, `docs/updates.md`, `docs/mcp-automation.md`, `docs/dev-testing.md`, `docs/RELEASING.md`, `docs/renderer-menu.md`.
- **KR4, no test reads CLAUDE.md** (grep of `test/` and `scripts/`, 2026-12-20). Some test comments cite CLAUDE.md section names, for example `a11y-audit-sheet-skip.test.js:13` "CLAUDE.md § MCP". When a cited heading is renamed or removed, update the comment to name the new home. Never weaken a test.

**Squawk 0248** (`squawks/0248-*.md`) is absorbed here. Its keep list: never widen `isSafeTabUrl`/`guardNav`; the token is 192-bit lowercase hex and never displayed; the one re-arm site; the scheme registered with exactly `{ standard, secure }`; the intake split; the drop scope.
- Mark it `completed` with Corrective Action and Verification filled in.
- Add a Sign-Off line reading "flight-end Reviewer (Mission 27 Flight 2)". The FD fills in the verdict after the flight review.

Flight 1, merged into this branch's base, already edited these paragraphs:
- the `beforeunload` sentence;
- the one partition predicate;
- `local-pdf-tab.js` as the re-arm site;
- `recordUrlFor`;
- the new *Navigation and `beforeunload`* section.

Carry them over as they stand.

## Inputs

- CLAUDE.md as it stands on branch `flight/02-claude-md-slimming`: 139,274 bytes, 322 lines, 17 lines over 1,500 bytes.
- In *Two-point hostile-URL security boundary*: the **Local PDFs — the `goldfinch-file` scheme** paragraph and the **PDF-viewer carve-out** paragraph.
- In *Downloads*: the **PDF / download policy** bullet. Also the *Default PDF viewer* section.

## Outputs

- `docs/local-pdf.md` (new): the full local-PDF reference, in sections:
  - scheme and registration;
  - token store and handler;
  - suspend / re-arm / delete;
  - the session-keyed residual and the partition predicate;
  - intake;
  - display;
  - the chrome half;
  - drop onto the chrome;
  - the DD8 load-site invariant;
  - downloads of a `goldfinch-file:` address.
- `docs/download-policy.md` (new): the PDF/download policy in full (header rewrite, `decideDownload` rules, marker store, page-open stamp, operator-navigation mark, fail-closed wiring, trace).
- CLAUDE.md:
  - each moved block replaced by a short **invariants** paragraph (aim ≤ 2 KB for local PDFs, ≤ 1 KB for the download policy) and a link;
  - the *Default PDF viewer* section trimmed to its invariants, with its reference detail going to `docs/local-pdf.md` → *Default PDF viewer*.
- `test/unit/claude-md-budget.test.js` (new).
- `squawks/0248-*.md` completed (verdict pending the flight review).

## Acceptance Criteria

- [ ] **AC1.** `docs/local-pdf.md` and `docs/download-policy.md` hold every fact of the moved text.
  - The leg's flight-log entry has a fact checklist: one line per sentence or clause group of the moved text, each naming its new section.
  - The Developer lists anything deliberately dropped as obsolete, with a reason. Expected: none.
- [ ] **AC2.** CLAUDE.md's remaining local-PDF paragraph states 0248's keep list. It also states:
  - "`rearm(` only in the store and `local-pdf-tab.js`; `rearmFor` only from `runNavigateVerb`'s four verbs";
  - the partition predicate's three enforcement points;
  - "a token is never displayed or recorded";
  - the scheme's registration flags.

  It names the pins: `local-pdf-wiring-invariant.test.js`, `load-site-inventory.test.js`.
- [ ] **AC3.** CLAUDE.md's remaining download-policy text states:
  - a page cannot start a download on its own;
  - exemptions sit before the gesture rule;
  - a block is silent;
  - the fail-closed wiring (`isWebGuestWcId` AND `downloadMarkers`, else everything saves);
  - the pin `download-policy-wiring-invariant.test.js`.

  It links `docs/download-policy.md`.
- [ ] **AC4.** `claude-md-budget.test.js` passes with this leg's lowered constants. Neuter-verified: setting the byte budget 1 below the actual size goes red, and so does a line cap 1 below the longest line. Record both in the flight log.
- [ ] **AC5.** Every link from CLAUDE.md to a new doc resolves: the file exists, and any anchor matches a heading. `path-hygiene` and `npm test`, `typecheck`, `lint` and `format:check` are green on the staged tree. Run `npm run format` first, because Prettier formats Markdown.
- [ ] **AC6.** Squawk 0248 is marked `completed` (date, Corrective Action, Verification), with the Sign-Off verdict left as "pending the Mission 27 Flight 2 review".

## Verification Steps

- `wc -c CLAUDE.md`, and the longest line (`awk '{print length($0)}' | sort -n | tail -1`, bytes via the test).
- Read the diff: every removed CLAUDE.md sentence appears in a docs file.
- Run the gates on the staged tree.

## Implementation Guidance

1. Write the budget test first, set to the current size (green).
2. Create the two docs. Copy the moved text in verbatim first, then structure it under headings. Keep the code-symbol and file citations exactly.
3. Replace each block in CLAUDE.md with its invariants paragraph and a link, then lower the constants.
4. Do not touch other sections; leg 02 does them.

## Edge Cases

- **A sentence that is both invariant and reference.** It stays in CLAUDE.md in short form and moves to the doc in full.
- **Prettier re-wraps the docs.** That is fine.

## Files Affected

- `CLAUDE.md`
- `docs/local-pdf.md` (new), `docs/download-policy.md` (new)
- `test/unit/claude-md-budget.test.js` (new)
- `squawks/0248-*.md`
- test comments that cite renamed CLAUDE.md headings, if any

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
