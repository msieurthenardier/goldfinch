# Leg: reference-sections-to-docs-part-2

**Status**: completed
**Flight**: [CLAUDE.md Slimming](../flight.md)

## Objective

**Scope split (FD, before this leg went in-flight).** After leg 01, CLAUDE.md is 125,054 bytes. The reduction is too large for one Developer context, so it is split by CLAUDE.md position:
- **Leg 02** covers everything ABOVE `### App database`: Commands, Architecture, *Patterns* down to and including *Chrome indicators*.
- **This leg (03)** covers `### App database` to the end of the file (App database, History store, jars page, suggestions, bookmarks, chrome panel/TLS/crash, tab strip, MCP automation, password vault, auth challenges, gotchas, formatting, Release / CI).

Each leg applies the same rules below to its own half. Sortie rule 1 (the unobservable list, in *MCP automation*) is this leg's; leg 02 did rules 2–4, #57 and #5 (confirm them, do not redo them). AC4's provenance grep is measured over this leg's half only (`### App database` to the end). The *App database* section's Electron-bump list is left in place for leg 04, which consolidates it. **Size target:** this half shrinks by at least 50%. Record the before and after bytes of the half.


Reduce CLAUDE.md's remaining reference sections to their invariants plus links, strip provenance, add the four sortie 11/12 rules, and correct findings #57 and #5. The rulings are KR1–KR4 in leg 01's Context.

## Context

Findings #55–#58, #5 and #71 (maintenance report 2026-12-19), applied with the keep rule KR1. Leg 01 has landed and moved local PDFs and the download policy. #71 (the `beforeunload` sentence) was corrected in Flight 1; confirm it.

The largest remaining sections, measured before leg 01:
- Password vault ~18 KB → `docs/vault.md`;
- Architecture ~14 KB: keep its rules, move mechanism detail to the relevant doc or a new *Architecture* section in `docs/dev-testing.md`, or create `docs/architecture.md`. Developer's choice; record it;
- Internal bridge ~8.8 KB, of which the reveal gate is most → `docs/reveal-gate.md` (new);
- Update check ~8.4 KB, which restates `docs/updates.md`. Reduce it to about 5 lines and merge any fact missing from `docs/updates.md` into that doc;
- MCP automation ~7.5 KB → `docs/mcp-automation.md`;
- Menu-overlay sheet → `docs/renderer-menu.md`.

Smaller sections get the same treatment where they carry mechanism detail.

**The four sortie 11/12 rules (#56)**, added as present-tense bullets:
1. Add "OS keyboard focus after a native view hide/show, under real input" to the *Standing unobservable-surfaces list*, and apply the spec-authoring rule to it: a step that depends on it is `[by-eye]`/HAT.
2. The main-side corollary of focus-then-send: main focuses the chrome view before it hands the keyboard to the chrome (`guest-tab-boundary`, `reclaim-chrome-focus.js`).
3. A destructive IPC echoes the scope the operator saw, and main re-derives the scope itself and compares before acting. Exemplar: `privacy-clear-cookies`'s `{ scope: 'site', site }` against the tab's current site.
4. One pure predicate serves the read and the write path of a destructive operation. Exemplar: `site-cookies.js` `isSiteCookie`, shared by the list and the clear.

**#57.** Drop "table row 214" for `chrome-drop-files` (it went to `docs/local-pdf.md` in leg 01; fix it there too). Name the channel by key instead.

**#5.** Re-word the chrome `file://` drop hazard as defence in depth, not a measured hazard: it was never measured, and `navigateOnDragDrop` defaults to false (`guest-bookmark-drop.js` ~26). Note that the chrome and overlay views have no `will-navigate` lock of their own (`app-lifecycle.js`, the `web-contents-created` catch-all ~204-217). This text is in `docs/local-pdf.md` → *Drop onto the chrome*; CLAUDE.md keeps only the invariant.

**Provenance.** Strip mission, flight, leg, sortie, HAT and squawk tags throughout CLAUDE.md, except where KR1 keeps one as a findable name. Move each tag, with the fact it dated, to the doc that receives the fact.

## Inputs

CLAUDE.md after leg 02; `claude-md-budget.test.js` (leg 01's constants); the existing `docs/*.md`.

## Outputs

- CLAUDE.md reduced.
- `docs/reveal-gate.md` (new); the other docs extended.
- The budget constants lowered to this leg's result, rounded up as in KR2.
- Test comments that cite renamed headings updated.

## Acceptance Criteria

- [ ] **AC1.** The fact checklist in the flight log, as in leg 01 AC1, covers every moved sentence, with its new home.
- [ ] **AC2.** CLAUDE.md keeps every invariant an agent needs while editing. Spot list: the four gates for internal pages; `INTERNAL_PARTITION` single-sourced; the CSP stamped in the response; the `registerInternalHandler` checks; "a secret-returning internal channel calls the reveal gate and is listed in `GATED`"; "`markScripted` at both `createEngine` sites"; the caller classes in `ipc-gate.js`; the close order and "never read `win.*` in `closed`"; the `WebContentsView` render gotcha; the eager close scrub; "close the menu BEFORE resizing the sheet on a tab switch"; the vault fill trust boundary; "automation is fill-only and login-only"; "read at gesture, release at settle"; the four-source rule for item types; `resolveOnce`; `asar:false`; the seam count; the renderer line budget; the release/CI invariants.

  The flight-end Reviewer audits this list against the diff.
- [ ] **AC3.** The four sortie rules are present in present tense. #57 and #5 are corrected in both CLAUDE.md and `docs/local-pdf.md`. #71 is confirmed correct.
- [ ] **AC4.** `grep -cE "Mission [0-9]+|Flight [0-9]+|leg \`|[Ss]ortie [0-9]+|HAT|squawk [0-9]+" CLAUDE.md` drops by at least 80% from the count before this leg (record both numbers). Each survivor is justified in the flight log.
- [ ] **AC5.** The budget test passes with lowered constants. The links resolve. `npm test`, `typecheck`, `lint` and `format:check` are green on the staged tree.

## Verification Steps

- Byte and line numbers before and after; the provenance grep before and after.
- The fact checklist.
- The gates.

## Implementation Guidance

1. Work section by section. For each section:
   1. copy the reference text verbatim into its doc home;
   2. structure it there;
   3. write the CLAUDE.md invariant lines;
   4. tick its checklist lines.
2. Prefer existing doc homes, and create only `docs/reveal-gate.md` (plus `docs/architecture.md` if you choose that).
3. Keep CLAUDE.md's section order so a reader finds things where they were.

## Edge Cases

- **An invariant whose only statement is a long sentence.** Shorten it to its rule and move the rest.
- **A doc that already states a moved fact.** Do not duplicate it: CLAUDE.md links to the existing paragraph.

## Files Affected

`CLAUDE.md`, `docs/*.md` (new and extended), `test/unit/claude-md-budget.test.js`, test comments that cite headings.

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
