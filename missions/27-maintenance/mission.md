# Mission: Maintenance

**Status**: completed

## Outcome

Resolve codebase health issues identified in maintenance report 2026-12-19.

## Context

Routine maintenance on 2026-12-19, after Missions 25 and 26 and sorties 11–12, rated the codebase **Maintenance Required**: 0 Critical, 5 Action Required, 53 Advisory, 12 Pass. See [maintenance/2026-12-19.md](../../maintenance/2026-12-19.md).

The code is healthy:
- all 8,012 tests pass with no flakes;
- lint, format, typecheck and `npm audit --audit-level=high` are clean;
- the Mission 26 local-PDF and download work holds against hostile pages.

This mission takes three of the five Action Required findings:

1. **A web page can silently trap navigation (#2).** Measured on Electron 45.6.0: Goldfinch registers no `will-prevent-unload` handler. Once a user has interacted with a page, any `beforeunload` guard on it (the ordinary unsaved-changes prompt of webmail and editors) silently cancels the operator's Back, Forward, Reload and address-bar navigation, and the MCP equivalents. No dialog appears; only closing the tab escapes.
2. **The local-PDF token's partition uniqueness is checked only at create (#1).** The chrome's Back re-arms the token with no check that a popup opened by a later web page now shares the burner partition. `isPartitionLive` and `isPartitionInUse` are duplicate copies. This is not exploitable without the 192-bit token, but it is the premise CLAUDE.md's *session-keyed residual* rests on.
3. **CLAUDE.md is 136 KB (#55).** It grew 15% in Mission 26, has one 11,451-character line, about 80 provenance tags, and an estimated 60–70 KB that restates or belongs in `docs/`. There is no byte budget. It is loaded into every agent session; the operator named it the top structural concern.

The other two Action Required findings are not flights:
- **#21 (Electron 45.6.0 → 45.8.2):** squawk 0252, grounding. It lands before Flight 1.
- **#10 (no required CI check):** operator ruling 2026-12-19. The operator makes "Build check (linux)" a required check on the `main` ruleset, and the prerelease gap is accepted. Squawk 0258 records it.

Operator rulings at report review (2026-12-19):
- severities accepted as rated;
- Flights 1 and 2 in scope;
- squawk-sized findings logged as 0252–0272;
- 0104 completed, and 0187/0196/0197 escalated to a page-initiated-actions sortie candidate.

## Success Criteria

- [x] **A page's `beforeunload` guard can no longer silently trap the operator's navigation**:
  - the operator's Back, Forward, Reload and address-bar navigation either proceed or raise one visible Leave/Stay confirmation;
  - automation navigation has a stated, implemented behaviour;
  - a test pins the guest `will-prevent-unload` handling;
  - the Electron-bump re-measure list includes it.

  *(Finding #2.)*
- [x] **A local-PDF token is never live while another contents shares its partition**:
  - one partition predicate replaces `isPartitionLive` and `isPartitionInUse`;
  - the re-arm path enforces it;
  - a pin sits beside the `rearm(` source scan.

  *(Finding #1.)*
- [x] **No local-PDF token reaches the download record**: the viewer's own Save stores no `goldfinch-file://<token>/…` address, and `pdf-open-policy.test.js` pins the `goldfinch-file:` chain → `save`/`not-http`. *(Finding #3.)*
- [x] **`register-tab-ipc.js` no longer owns the local-PDF create branch and re-arm**: they live in `local-pdf-tab.js`, with no behaviour change and every pin intact. *(Finding #30.)*
- [x] **CLAUDE.md is at or under its new byte budget (target ≤ 70 KB)**:
  - no line over 1.5 KB;
  - a unit test pins the budget;
  - local PDFs, the PDF/download policy and the Electron-bump checklist live in `docs/` (squawk 0248 absorbed);
  - the four sortie 11/12 rules are present;
  - the known-wrong sentences are corrected.

  *(Findings #55–#58, #5, #71.)*

## Stakeholders

- **The operator (the only human user):** hits `beforeunload`-guarded pages in everyday browsing, and depends on the local-PDF token staying private.
- **Every future agent session:** pays CLAUDE.md's context cost in every phase.

## Constraints

- **The two-point hostile-URL boundary stays intact.** `isSafeTabUrl` is never widened and `guardNav` is unchanged (CLAUDE.md *Two-point hostile-URL security boundary*).
- **Nothing a page does re-arms a local-PDF token.** `rearm(` stays in the store and the one chrome-verb site (or its extracted module, with the FD's sign-off on the pin's file set); `automation/nav.js` keeps none.
- **The automation boundary holds.** Every guest navigation the chrome or automation starts keeps its operator-navigation mark (`markOperatorNavigation`); no new path admits the sheet, toast or save prompt to automation.
- **Flight 2 is doc-only.** No `src/` change. Nothing is lost when text moves: every rule that leaves CLAUDE.md lands verbatim in substance in a `docs/` file that CLAUDE.md links to, and every test that pins CLAUDE.md text is updated, never weakened.
- **Squawks 0252–0272 are not in this mission.** They are completed in turnarounds, 0252 first.

## Environment Requirements

- Local toolchain: Node 22, `npm test` / `lint` / `typecheck` / `format:check`.
- Flight 1 live runs:
  - Launch with `npm run dev:automation` and `GOLDFINCH_AUTOMATION_DEV_MINT=1`, then attach with `connectAutomation()` env-key scripts. This is the operator's standing preference; do not use the registered `goldfinch-dev` MCP server.
  - Run the `local-pdf` and `web-compat-pdf` behavior specs.
  - A `beforeunload` fixture page.
- Electron 45.8.2 or later (squawk 0252 landed first).
- Flight 1's Leave/Stay confirmation is a native dialog, so its appearance is `[by-eye]` / HAT.

## Open Questions

- [x] **Automation and `beforeunload` (Flight 1):** when an MCP `navigate`/`goBack`/`reload` meets a guard, should it raise the operator's dialog, proceed, or refuse with a reason? The reveal gate's lesson applies: live runs that raise real native dialogs need a >60 s timeout and must leave none open. *(Decided at Flight 1 design review.)* **Resolved (Flight 1, DR2):** automation proceeds past a guard; no dialog.
- [x] **Re-arm vs popup (Flight 1):** refuse the re-arm while another contents shares the partition (Back shows the 404), or deny the popup allow path for an opener whose tab has a non-empty `localPdfSeen`, or both. **Resolved (Flight 1, PR1):** refuse at re-arm and at serve; the popup stays allowed.
- [x] **What stays in CLAUDE.md (Flight 2):** the boundary between invariant (stays) and reference (moves), and the byte-budget number. **Resolved (Flight 2, KR1/KR2):** invariant + pin + link stay; budget 70,000 bytes / 1,500 per line (`claude-md-budget.test.js`).

## Known Issues

- [x] The CLAUDE.md sentence "(a `beforeunload` prompt holds that open)" is wrong: no prompt appears. The residual it describes was measured and closed by the existing `did-stop-loading` sweep (finding #71). Corrected in Flight 1 or Flight 2, whichever touches the text first. Discovered at maintenance; affects CLAUDE.md *Local PDFs*. **Corrected in Flight 1.**

## Flights

> **Note:** These are tentative suggestions, not commitments. Flights are planned and created one at a time as work progresses. This list will evolve based on discoveries during implementation.

- [x] Flight 1: [Navigation and local-PDF hardening](flights/01-navigation-and-local-pdf-hardening/flight.md): guest `will-prevent-unload` handling; one partition predicate enforced at re-arm; no token in download records; `local-pdf-tab.js` extraction.
- [x] Flight 2: [CLAUDE.md slimming](flights/02-claude-md-slimming/flight.md): move reference text to `docs/` (local PDFs, download policy, Electron-bump checklist), strip provenance, add the sortie 11/12 rules, pin a byte budget.
