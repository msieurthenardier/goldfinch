# Flight Log: CLAUDE.md Slimming

**Flight**: [CLAUDE.md Slimming](flight.md)

## Summary

**Landed 2026-12-20.** Branch `flight/02-claude-md-slimming` is STACKED on `flight/01-navigation-and-local-pdf-hardening` (PR #342), because both flights edit CLAUDE.md. Once #342 merges, rebase with `git rebase --onto main flight/01-navigation-and-local-pdf-hardening`.

| | Before | After |
|---|---|---|
| CLAUDE.md size | 139,274 bytes | 60,567 bytes (budget 70,000) |
| Longest line | 11,451 bytes | 1,160 bytes (cap 1,500) |

- **Docs.**
  - New docs: `local-pdf.md`, `download-policy.md`, `architecture.md`, `reveal-gate.md`, `electron-bump-checklist.md`.
  - Existing docs that were extended: `vault.md`, `mcp-automation.md`, `updates.md`, `renderer-menu.md`, `dev-testing.md`, `RELEASING.md`, `post-quantum.md`.
- **Legs.** Four legs, all completed. Squawk 0248 was absorbed.
- **Flight review.** The no-loss audit checked 826 sentences of the old CLAUDE.md, with 0 real losses. Every spot-list invariant is still present as a rule. Two medium items were fixed: the duplicate bump list and the drop wording. A scoped re-review returned `[HANDOFF:confirmed]`.
- **Tests.** `npm test`: 8068 pass, 0 fail.

---

## Leg Progress

### Leg 01 — budget-and-local-pdf-docs

**Outcome (landed, uncommitted).** CLAUDE.md 139,274 -> 125,054 bytes; 322 -> 330 lines (blocks became bullets); longest line 11,451 -> 8,294 bytes (line 116, another section, leg 02's). Constants in `test/unit/claude-md-budget.test.js`: `CLAUDE_MD_BYTE_BUDGET = 126000`, `CLAUDE_MD_LINE_BYTES_MAX = 8300`. Neuter: byte budget set to 125,053 -> red ("CLAUDE.md is 125054 bytes; budget is 125053"); line cap set to 8,293 -> red ("line 116 is 8294 bytes; cap is 8293"); both reverted, green. Gates on the staged tree: `npm test` 8068 pass / 0 fail, typecheck, lint, format:check green. New docs: `docs/local-pdf.md` (16,351 bytes), `docs/download-policy.md` (3,999 bytes). Squawk 0248 completed (verdict pending).

**Method.** The moved text was copied by script (split at the bold markers, no retyping), then a word-level check confirmed every word of old lines 64, 66, 117 and 126 is in the docs (only the leading list dash of the download bullet differs).

**Fact checklist** (old CLAUDE.md line 66 unless stated; all verbatim):
- Scheme purpose, registration `{ standard, secure }`, no `stream`/`supportFetchAPI`/`corsEnabled`, never widen `isSafeTabUrl`, `guardNav` unchanged, address shape, 192-bit lowercase hex token, store -> `docs/local-pdf.md` *Scheme and registration*.
- Handler (`installForView`, `fstat`, `O_NONBLOCK`, `%PDF-`, 200/206/416, 404, descriptor close) -> *Token store and handler*.
- Download of a `goldfinch-file:` address, `recordUrlFor`, store rewrite -> *Downloads of a `goldfinch-file:` address*.
- Suspend / re-arm / delete, sweep sites, `rearmFor` scan rules, `ownLocalPdfDocumentFor`, store method guards, restore payload, why the trigger is the chrome's verb, stated residuals (Back window, admin tier) -> *Suspend, re-arm, delete*.
- Session-keyed residual, `partition-in-use.js`, `exceptWcId`, `inherit-container.js`, popups, workers -> *The session-keyed residual and the partition predicate*.
- Intake split (`filterLaunchFiles`, `admitLaunchFile`, buffer, handles, `open-local-pdfs`, `tab-create` `localPdf` branch) -> *Intake*.
- Display (`chromeAddressFor`, failure/crash/title rules, `tab-security`, `tab-did-navigate`, `tab-history-snapshot`, `session-runtime.js`, nothing persists) -> *Display*.
- Chrome half (`external-urls-controller.js`, `createTab` branch, `tab.localPdf`, navigation/privacy/context surfaces, intake read of five bytes) -> *The chrome half*.
- Drop onto the chrome (preload listeners, types, `chrome-drop-files`, hazard, main closures, scope, residual, WSLg) -> *Drop onto the chrome*.
- DD8 -> *The DD8 load-site invariant*.
- Old line 64 (PDF-viewer carve-out) -> *PDF-viewer carve-out* (also stays in CLAUDE.md in full; it is all invariant).
- Old line 117 (Default PDF viewer) -> *Default PDF viewer* in `docs/local-pdf.md`; CLAUDE.md keeps the child-process pin, the offer-never-take-over pins and the REQUIRED dependency.
- Old line 126 (PDF / download policy) -> `docs/download-policy.md`, one section per bold segment (Overview, Header rewrite, decision rules, Exemptions, Divert, A block is silent, Marker store, Page-open stamp, Operator-navigation mark, Fail-closed wiring).

**Deliberately dropped:** nothing from the moved text. Left as-is for leg 02, in the docs copy: the "table row 214" wording (finding #57), the drop-hazard wording (finding #5) and "a `beforeunload` guard cancels the attempt silently" (F1 already settled); leg 02 should edit them in `docs/local-pdf.md`. Test comments citing CLAUDE.md headings are for sections this leg did not touch; none changed.

### Leg 02 — reference-sections-to-docs

**Outcome (landed, uncommitted).** Scope: CLAUDE.md above `### App database` only (leg 03 takes the rest).
- **Half bytes** (lines 1-167): 67,990 -> 33,983 (-50.0%). Whole file 125,054 -> 91,047 bytes; 329 lines both. `### App database` stays at line 168.
- **Constants** in `test/unit/claude-md-budget.test.js`: `CLAUDE_MD_BYTE_BUDGET = 92000`, `CLAUDE_MD_LINE_BYTES_MAX = 3300` (longest line now 256 = 3,253 bytes, in leg 03's half; was 8,258 at old line 116, the update check). Neuter: budget 91,046 -> red ("is 91047 bytes"); cap 3,252 -> red ("line 256 is 3253 bytes"); reverted, green.
- **Provenance grep** (`Mission [0-9]+|Flight [0-9]+|leg \`|[Ss]ortie [0-9]+|HAT|squawk [0-9]+`, lines): half 13 -> 0; whole file 36 -> 23. The 23 survivors are all below `### App database` (leg 03's half: lines 179, 218, 226, 234, 236 and others). There are no survivors in this leg's half, so none needs a KR1 justification. The whole-file 80% drop is a leg-03 result; AC4 was re-scoped to this half.
- **Gates** on the staged tree (`git add -A`, `npm run format`, `git add -A`): `npm test` 8068 pass / 0 fail, `typecheck`, `lint`, `format:check` green.
- **Architecture-doc choice:** new `docs/architecture.md` (37 KB), chosen over a section in `dev-testing.md`, because dev-testing is a run/launch guide and the moved text is mechanism and rationale. New `docs/reveal-gate.md`. Extended: `docs/updates.md` (*Implementation reference*), `docs/renderer-menu.md` (*Menu-overlay sheet: rules and protocol*), `docs/download-policy.md` (*Downloads reference*), `docs/dev-testing.md` (*Command reference carried over*).
- **Method.** Moved blocks were copied by script (`moves.mjs`, scratchpad) from the pre-leg CLAUDE.md by line number, verbatim, split at bold markers only. Every sentence that left CLAUDE.md is therefore in a doc with its provenance tags intact; CLAUDE.md lines were then re-written shorter by hand.
- **Fixes in `docs/local-pdf.md`:** #57 "table row 214" removed (channel named by key). #5: the drop text now says defence in depth, never measured; `navigateOnDragDrop` defaults false and is set nowhere (`src/preload/guest-bookmark-drop.js:26`); the chrome and overlay views have no lock of their own, because the `web-contents-created` catch-all (`app-lifecycle.js`, `ALLOWED_NONGUEST_SCHEMES` at 207, guard 208-218) allows `file:` for non-guest contents (lines verified). #71: CLAUDE.md's *Navigation and `beforeunload`* paragraph confirmed correct; the stale "cancels the attempt silently" in local-pdf.md's residuals now says the listener asks the operator.
- **Test comments** updated (10 files) where they cited the merged *Grep-AC convention* / *Regex-target mutation pins* / *MockTimers recipe* bullets: they now name `docs/architecture.md`. Headings still present were left alone.

**Fact checklist** (old CLAUDE.md line numbers -> new home; all verbatim unless stated).
- 8, 14, 16, 17, 13 (Commands) -> `docs/dev-testing.md` *Command reference carried over*.
- 24-30 (Main, routing, IPC gate, close order, `win.*`, preloads, renderer), 33-40 (cross-cutting) -> `docs/architecture.md` *Main process…*, *Preloads and renderer*, *Cross-cutting facts*.
- 46-56 (ESM modules, test patterns) -> *`src/shared/` ESM modules and test patterns*.
- 60, 62, 64 (hostile-URL, credentials, PDF-viewer carve-out) -> *Two-point hostile-URL security boundary*. 66-73 (local PDFs) and 124 (Default PDF viewer) were already whole in `docs/local-pdf.md` from leg 01; 133 (policy) in `docs/download-policy.md`.
- 77-82 -> *Recurring module shapes*. 86-94 -> *Internal pages*. 98-102, 104 -> *Internal-bridge*. 108-112 -> *Settings store*. 120 -> *Default browser*. 128 -> *Navigation and `beforeunload`*. 142-143 -> *Toolbar pins and DevTools*. 147 -> *Page context menu*. 164, 166 -> *Chrome indicators*.
- 103 (reveal gate) -> `docs/reveal-gate.md`.
- 116 (update check) -> `docs/updates.md` *Implementation reference* (appended whole, split at bold markers; overlaps the doc's earlier sections, not de-duplicated).
- 151-160 (sheet) -> `docs/renderer-menu.md`. 132, 134-138 (downloads) -> `docs/download-policy.md`.

**Deliberately dropped from CLAUDE.md (kept in the docs):** all mechanism, measurements, residuals and provenance listed above. **Nothing deleted outright.** Four sortie rules added in present tense: rule 2 (main focuses the chrome view before it hands the keyboard over) in *Cross-cutting facts*, rules 3 and 4 in *Recurring module shapes*. Rule 1 (the unobservable-surfaces list) is leg 03's.

**Carried to leg 03:** longest line is now 256 (3,253 bytes) in *MCP automation*; the final 70,000 / 1,500 must come from the second half.

### Leg 03 — reference-sections-to-docs-part-2

**Outcome (landed, uncommitted).** Scope: CLAUDE.md from `### App database` to the end of `### Cutting a release` (the `## Flight Operations` section is untouched).
- **Half bytes** (old lines 168-303, to the line before `## Flight Operations`): 52,776 -> 23,078 (-56.3%). Whole file 91,047 -> 61,349 bytes; 329 -> 319 lines; longest line 3,253 -> 1,376 bytes.
- **Constants** in `test/unit/claude-md-budget.test.js`: `CLAUDE_MD_BYTE_BUDGET = 62000`, `CLAUDE_MD_LINE_BYTES_MAX = 1400` (KR2 rounding; under the 70,000 / 1,500 ceiling, which the test comment states). Neuter: budget 61,348 -> red ("is 61349 bytes"); cap 1,375 -> red ("line 170 is 1376 bytes"); both reverted, green.
- **Provenance grep** (`Mission [0-9]+|Flight [0-9]+|leg \`|[Ss]ortie [0-9]+|HAT|squawk [0-9]+`, lines): this half 18 -> 1; whole file 23 -> 6. Survivors: line 227 (`[by-eye]`/HAT is the name of the human acceptance test in the spec-authoring rule, a term an agent must find); lines 316-320 (*Flight Operations* project planning rules, outside this leg and the keep-rule's scope: they name Sortie 04 / squawk 0146 / Mission 23 as evidence tags on rules kept verbatim; leg 04 or the FD may decide).
- **Method.** `mv.mjs` (scratchpad) appended old lines 168-303 verbatim to their doc homes, headings demoted one level, then CLAUDE.md was rewritten by hand. Nothing was deleted outright; the carried text is therefore complete in the docs, with its provenance tags intact.
- **Doc homes.** `docs/architecture.md` gained *Persistence, history, jars, suggestions, bookmarks, chrome panels, tab strip* (old 168-220) and *Auth challenges, gotchas, formatting* (265-290); `docs/mcp-automation.md` *CLAUDE.md reference: MCP automation rules* (221-242, plus the new OS-keyboard-focus unobservable surface); `docs/vault.md` *CLAUDE.md reference: password vault rules* (244-264); `docs/RELEASING.md` *CLAUDE.md reference: Release / CI invariants* (292-303). Not de-duplicated against the docs' existing text.
- **Sortie rule 1** added to the unobservable-surfaces list in CLAUDE.md and the mcp-automation doc, with the spec-authoring consequence (`[by-eye]`/HAT). Rules 2-4, #57, #5, #71 are leg 02's (confirmed present).
- **Electron-bump list** in *App database*: left whole, verbatim, for leg 04.
- **Test comments:** every cited heading (*MCP*, *Chrome indicators*, *Formatting is Prettier's*, seam-count) still exists; none changed.

**Fact checklist** (old CLAUDE.md line -> new home in the docs; all verbatim, CLAUDE.md keeps the rule + pin + link):
- 168-174 App database / migration / quarantine -> `architecture.md` *Persistence…*; bump list stays in CLAUDE.md.
- 175-181 History store (bounds, gotchas, clear-data) -> same section.
- 183-188 jars page, partitioned cookies, retention sweep -> same.
- 190-194 suggestions (Ch7-before-Ch6); 196-202 bookmarks (cache, sole issuer, bar, CSS pin) -> same.
- 204-209 guest-slot panel, TLS, crash/hang measurements, chrome recovery -> same.
- 211-219 tab strip (viewless, container-query, order, pointer close, DnD, tab cycle, takeover, shortcuts) -> same.
- 221-238 MCP automation (asymmetry, injected input, CDP, sheet gate, unobservable list, runSerialized, apparatus facts) and 240-242 transport -> `mcp-automation.md`.
- 244-263 password vault (version/id, v2, upgrade, locks, clipboard/file modes, admin key, fill trust, picker, fill-only, card/identity, save moment, isolated world, observer build, roles/generate, cross-vault copy) -> `vault.md`.
- 265-271 auth challenges; 273-286 gotchas (asar, origin, findNext, focus-then-send, patch-in-place, real-boot defects, vault load, fuses, launch switches, crash log, single-instance, frameless); 288-290 formatting -> `architecture.md` *Auth challenges, gotchas, formatting*.
- 292-303 Release / CI and Cutting a release (SHA pinning, permissions detail, tag/rollback, attestation observations, release notes) -> `RELEASING.md`.

**Deliberately dropped from CLAUDE.md (kept in the docs):** mechanism, measurements, residuals, provenance, and the "Real-boot defects" bullet (doc only). Nothing deleted outright.

### Leg 04 — electron-bump-checklist

**Outcome (landed, uncommitted).** New `docs/electron-bump-checklist.md` (gates, four live specs with the reason for each, a 17-row measured-premises table, stamps, pointer to squawk 0252). CLAUDE.md 61,349 -> 60,567 bytes; longest line 1,160 bytes. Budget constants now exactly `70000` / `1500`. Gates on the staged tree: `npm test` 8073 tests, 0 fail; typecheck, lint, format:check clean.
- **Neuter:** byte budget 60,566 -> red ("is 60567 bytes; budget is 60566"); line cap 1,159 -> red ("line 103 is 1160 bytes"); both reverted, constants re-read as 70000 / 1500.
- **FD ruling:** the *Flight Operations* planning rules keep their provenance tags (the operator's own rules; each tag is the rule's citation, KR1 findable-name exception). Section untouched.
- **No duplicate list:** CLAUDE.md *App database* now one sentence + link; `docs/RELEASING.md` "Electron major bump" bullet replaced by a one-line pointer (its `node:sqlite` store-suite aside is covered by gate 1). `docs/architecture.md:157` still holds the verbatim old list (moved there in leg 03, provenance copy; not a CLAUDE.md or RELEASING list).

**Fact checklist** (old text -> checklist row):
- full store suite (`node:sqlite`) -> section 1 gate `npm test` + premises row `node:sqlite`.
- `third-party-cookie-isolation` spec, `enable-features` name fails open -> section 2 + premises row 1.
- `npm run tls-posture`, `tls-pq-posture`, stamp in `docs/post-quantum.md` -> sections 1, 2, 4 + premises row 2.
- `local-pdf` spec (app scheme `{ standard, secure }`, host lowercasing) -> section 2 + premises row `goldfinch-file:`.
- `web-compat-pdf` spec -> section 2.
- `will-prevent-unload` semantics -> premises row 3.
- PDF viewer extension id; `will-download` `hasUserGesture`/`getInitiatorOrigin`/`getURLChain`; `Content-Disposition` rewrite -> premises rows 4-5.
- RELEASING "Electron major bump" (cookie spec, store suite) -> section 2 / gate 1.
- squawk 0252 Verification (typecheck, lint, format, audit, pack + check-fuses) -> section 1, pointer at the top.
- Premises found in docs, left in place, each cited by row: `forcefullyCrashRenderer` `crashed` (architecture *Crash/hang*); sandboxed-guest signals (same); preload IPC object (architecture, vault.md, dev-testing); `clipboard` promises (vault.md; CLAUDE.md line 242 now points at the row); `net.fetch` options (updates.md); `sendInputEvent` timing (mcp-automation.md); permissions grant-when-no-handler (architecture); launch-switch removal (RELEASING, architecture); top-level `await app.whenReady()` (dev-testing); `xdg-mime` fallback (local-pdf.md).

**"Measured on" grep of CLAUDE.md** (`grep -niE "measured|re-measure|Electron [0-9]+" CLAUDE.md`): before the leg, two hits. (1) line 170 *App database*: the bump list, replaced by the checklist link, so zero "measured" hits remain there. (2) line 242 *Clipboard and file modes*: "Electron 45's `clipboard…` are PROMISES" kept as the rule, version dropped, pointer to the premises row. After the leg: one hit, line 170, the words "measured-premises table" in the checklist sentence (a name, not a premise); no "measured on" or version-bound premise remains.

---

## Flight Director Notes

- **2026-12-20, start.** The operator asked to "complete the mission autonomously", so the FD makes the leg-design calls. The flight moved `ready` → `in-flight`.
  - **KR1–KR4 rulings.** They are in leg 01's Context and bind all legs:
    - the keep rule: invariant + pin + link stay; mechanism, measurements, rationale, residuals and provenance move;
    - the budget: 70,000 bytes and 1,500 bytes per line, lowered per leg;
    - the doc homes;
    - no test reads CLAUDE.md, so only comments that cite headings need updating.
  - **Three legs, not four.** The flight's `keep-rule-and-budget` leg is folded into leg 01, because a budget test set at the current size is green from the start. That leaves:
    - `budget-and-local-pdf-docs` (absorbs squawk 0248);
    - `reference-sections-to-docs`;
    - `electron-bump-checklist`.
  - **Risk tier: LOW for all three.** They are documentation only: no `src/` change, and no test reads CLAUDE.md. There is no per-leg design review.
  - **The flight-end Reviewer audits that nothing was lost.** The spot list of invariants is in leg 02 AC2, and each leg keeps a fact checklist in this log.
- **2026-12-20, after leg 01 landed.**
  - **Numbers.** CLAUDE.md went from 139,274 to 125,054 bytes, and the budget test reads 126,000 / 8,300.
  - **Leg 02 split.** It was not yet in-flight, so the FD split it by position. The remaining 55 KB of reduction is too much for one Developer context:
    - leg 02 covers everything above `### App database`;
    - new leg 03 (`reference-sections-to-docs-part-2`) covers `### App database` to the end;
    - `electron-bump-checklist` is renumbered to 04.
  - **Local-PDF block.** It is about 3.6 KB against leg 01's "aim ≤ 2 KB". The FD accepts this, because it holds AC2's required statements. Leg 04 may trim it if the final budget needs it.

### Flight review fixes

- Replaced the duplicate Electron-bump list in `docs/architecture.md` *App database* with a pointer to `docs/electron-bump-checklist.md` (every item was already in the checklist); the `docs/post-quantum.md` pointer now names the checklist instead of CLAUDE.md. Reworded the drop-hazard note in `docs/local-pdf.md` to cite the `guest-bookmark-drop.js` probe comment and Blink's navigate-on-drop suppression by our `dragover` `preventDefault`. The `docs/mcp-automation.md` DEV_MINT anchor resolves and predates this flight; left unchanged.
