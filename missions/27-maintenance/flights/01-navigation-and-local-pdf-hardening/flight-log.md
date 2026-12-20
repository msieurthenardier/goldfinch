# Flight Log: Navigation and Local-PDF Hardening

**Flight**: [Navigation and Local-PDF Hardening](flight.md)

## Summary

**Landed 2026-12-20.** Branch `flight/01-navigation-and-local-pdf-hardening`, based on `main` at `50480a7` (Electron 45.8.2, squawk 0252 landed). Four legs landed and are completed. One flight review passed with one non-blocking note, fixed and re-reviewed.

Three behavior specs ran at flight end:
- `beforeunload-navigation` (new): 5/5 judged pass, step 8 HAT;
- `local-pdf`: 12/12 judged pass including the new step 8c, steps 7 and 12 HAT;
- `web-compat-pdf`: 18/18 pass.

`npm test`: 8066 pass, 0 fail (baseline 8007).

**Operator HAT items (by eye, not automatable):**
1. **Leave/Stay dialog.** On a page with a `beforeunload` guard armed by a real click, press Back. One native "Leave page?" dialog appears, with Stay as the default. **Leave** goes back; **Stay** keeps the page; left alone, it closes as Stay after 60 s. (`beforeunload-navigation` step 8.)
2. **`local-pdf` step 7.** The tab menu, and the viewer's own Save, which is now recorded as `goldfinch-file:` with no token.
3. **`local-pdf` step 12.** A real OS drag of a PDF onto the chrome (Windows HAT).

---

## Leg Progress

### Leg 01 — will-prevent-unload

**Status**: landed (not committed).

**AC1 probe** (`<session-scratch>/unload-probe/main.js`, bare Electron 45.8.2, own `--user-data-dir` in scratch, `WebContentsView` guest, local http page with a `beforeunload` guard armed by one `sendInputEvent` click; the Divert condition did NOT occur):
- **No listener**: `loadURL` rejects ERR_ABORTED (events: `will-prevent-unload`, `did-fail-load`, `did-stop-loading`); `goBack` and `reload` resolve silently and the page stays (events: `will-prevent-unload`, `did-stop-loading`). No prompt appears.
- **`preventDefault` listener**: `loadURL`, `goBack` and `reload` all proceed (`will-prevent-unload`, `did-start-navigation`, `did-navigate`, `did-stop-loading`).
- **Replay**: after a cancelled attempt, a one-shot `preventDefault` on the replay proceeds for `loadURL`, `goBack` and `reload`.
- **Event order**: `will-prevent-unload` always fires before `did-fail-load` / `did-stop-loading` / `did-navigate` of the same attempt, so a settle-event clear cannot precede the listener.
- **A10**: with a guarded subframe as well, `will-prevent-unload` fires ONCE per attempt. `did-stop-loading` for the cancelled attempt fires after the listener returns (and while a dialog would be up, so `settled` never touches a dialog).

**Neuter checks** (each red, then reverted; also pinned inside the test as mutations): removing `noteAutomationVerb` at the `app-lifecycle.js` createEngine site (`unload-guard-wiring-invariant.test.js` 0 pass / 2 fail); adding a second `will-prevent-unload` listener in `guest-wiring.js` (red); the test's own mutation set also covers the `main.js` engine site, the registerAppLifecycle hand-off, the `engine.js` spread, each of the four `nav.js` ops, the `did-stop-loading` settle, `destroyed` forget, the internal-skip, the `goBack` note and the `stop` clear.

**AC6 shared-mechanism checklist** (each checked, existing tests unchanged except the re-keys below):
- Operator-navigation mark / DD16: `download-policy-wiring-invariant.test.js` and `pdf-open-policy.test.js` green; the replay re-marks (asserted in `register-tab-ipc.test.js`, `marks.length === 2`). `noteAutomationVerb` sits BEFORE the DD16 comment in `main.js` so that test's neuter regex is untouched.
- Local-PDF re-arm and sweep order: `local-pdf-wiring-invariant.test.js`, the `rearm(` source scan (file set unchanged: the replay reuses `rearmLocalPdfFor`), `guest-wiring.test.js` sweep-order pins green. The guard's `did-navigate` / `did-stop-loading` / `did-fail-load` registrations sit AFTER the existing handlers (the first-match anchors in `session-snapshot-continuous-wiring.test.js` stay on the real ones).
- Load-failure Retry with credential restore: `display-url.test.js` and the Retry tests green; `restoreRecordedCredentials` still runs inside `runNavigateVerb` (A8 comment).
- Hang notice / kill-and-reload: `kill-reload` untouched and does not note (pinned).
- Reveal gate `tabInactive` / commit aborts: `onTabLeftFront` untouched; `main.js` hands the COMPOSED `composedTabInactive` (reveal gate first) to `registerTabIpc` and `createHtmlFullscreen`; reveal-gate tests green.
- `npm test`, `typecheck`, `lint`, `format:check` green on the staged tree.

**Test counts**: `npm test` 8054 tests, 8049 pass, 0 fail, 1 skipped, 4 todo (baseline 8007 pass; +42 passing tests, counted pass-to-pass — the earlier "+47" subtracted the pass baseline from the 8054 total — across `unload-guard.test.js`, `unload-guard-wiring-invariant.test.js`, `register-tab-ipc.test.js`, `guest-wiring.test.js`, `automation-nav.test.js` and `automation-engine.test.js`).

**Deviations**:
- A1/A5/A7 followed. The existing pins `load-site-inventory.test.js` (re-keyed `tab-navigate` -> `runNavigateVerb`) and `reveal-gate-stranding-wiring.test.js` (regexes now expect `composedTabInactive`, plus a pin that it calls the reveal gate first) were updated for the leg's own refactor, as the amendments anticipated.
- `onWillPreventUnload` takes an extra `sender` (the contents) in its info object, for the guard's `watch`; `clearPending(wcId)` is the `stop` verb's method. Both are names the leg called indicative.
- The dialog message for a page with no host reads `Leave this page?` (the leg's `this page` placeholder).
- The behavior spec `tests/behavior/beforeunload-navigation.md` (status `draft`) and fixture `tests/behavior/fixtures/beforeunload/server.mjs` are written, NOT run.
- Docs: CLAUDE.md gets one short section (*Navigation and `beforeunload`*), the corrected local-PDF residual and the Electron-bump re-measure; `docs/mcp-automation.md` (after the tool table) and `docs/dev-testing.md` (`GOLDFINCH_UNLOAD_TRACE`).
- Flight review fix: `unload-guard.js` gains `committed(wcId)`, called from a second `did-navigate` listener in `guest-wiring.js`, which drops an unused Leave bypass at the main-frame commit. The replay's own `will-prevent-unload` fires before its `did-navigate`, so a used bypass is already consumed; `settled` deliberately does not clear it. Unit cases (j)-(l) and a wiring pin were added.

---

## Flight Director Notes

- **2026-12-19, start.**
  - The operator asked to "complete the mission autonomously". The FD makes the design calls that the flight spec left to leg-design review, and records each one here and in the leg. The operator merges PRs.
  - Mission 27 moved `planning` → `active`, and this flight moved `ready` → `in-flight`.
  - Phase file `.flightops/agent-crews/leg-execution.md` was loaded (Developer Sonnet, Reviewer Sonnet).
- **Leg 01 `will-prevent-unload` is tiered HIGH.** It touches a security-sensitive surface and a shared mechanism: how the operator's navigation verbs complete, the automation boundary and a native dialog. It gets a design review.
  - **Rulings DR1–DR7 are in the leg.** In short: operator verbs get an async Leave/Stay dialog and are replayed on Leave; automation proceeds; a page-initiated navigation keeps today's behaviour.
  - **Why async, not `showMessageBoxSync`.** A sync dialog blocks the main process, the MCP server and timers, and it has no timeout if it loses modality. That is the reveal gate's stranding lesson.
  - **Why automation proceeds.** Tab close is already `webContents.destroy()`, which runs no `beforeunload`, so proceeding adds no capability. Automation must never raise a native dialog on the operator's screen.
- **Leg 01 design review (Developer, Sonnet): approve with changes.** The FD adopted all of it as amendments A1–A11 in the leg:
  - three high issues: the `load-site-inventory` re-key, abort sources through the reveal gate's `watch` pattern, and the three-part `engine.js` threading;
  - medium: grep-pin clones; a composed `tabInactive` instead of six call-site edits; single-use pending records with a 3 s TTL against misattribution; scenario tests through the real listener and engine.

  No second review cycle. Each amendment applies the reviewer's own recommendation and introduces no new design. Leg 01 is now `ready`.
- **Leg 01 landed (Developer).** Tiered by the FD: leg 02 HIGH (security premise of the session-keyed residual) and leg 03 LOW (one pure helper and three call sites, single surface; no design review, flight-end Reviewer covers it).
- **Leg 02 design review (Developer, Sonnet): approve with changes.** The FD adopted amendments B1–B9:
  - entry shapes (`popupWcId`; iterate `tabViews` entries);
  - optional handler dependencies with a pinned production wiring;
  - serve check after `resolve`, before any `fs` call;
  - Retry keeps the `isPartitionLive` dependency name;
  - the create site passes no `exceptWcId`.

  **Accepted**: Retry's fail-safe flips to "in use" on a hypothetical throwing read (B5). No second cycle: no new design. Leg 02 is now `ready`.

### Leg 02 — partition-predicate

- **AC6 TOCTOU.** `register-tab-ipc.js` tab-create: the check `if (isPartitionInUse(partition)) return null;` (~329) and the `session.protocol.handle('goldfinch-file', makeLocalPdfHandler(partition, view.webContents.id))` install (~356) sit in one synchronous stretch (`takeHandle`, `new WebContentsView`, `setWebRTCIPHandlingPolicy`, `noteSessionPartition`, `mintToken`, `bind`, `isProtocolHandled`); no `await` between them, so no repeat check is needed. The create passes no `exceptWcId` (B6).
- **B4 leftover.** `register-tab-ipc.test.js` ~3201 `isPartitionLive: () => false` is passed to `registerDownloadIpc` (not the tab registrar) and is used; kept. `registerDownloadIpc` keeps its `isPartitionLive` name; `main.js` passes `(partition) => isPartitionInUse(partition)`; its tests are untouched.
- **B5 accepted.** Retry's fail-safe flips: a throwing registry read now answers "in use", so Retry proceeds where it previously threw (hypothetical; the scan reads only Maps).
- **Neuter checks** (in `local-pdf-wiring-invariant.test.js`, each mutation guarded by `assertMutated`): the `rearmLocalPdfFor` call removed, the create check removed, the handler install without the view id, a re-declared `function isPartitionInUse`, `main.js` handler without `wcId`/`isPartitionInUse`, Retry unwired, and a second file defining the scan: each turns the matching pin red.
- **Mime-handler contents.** Electron's PDF viewer guest is not in `tabViews` (only tab views the chrome creates) and never registered in the popup registry (only `did-create-window` popups register), so it is not counted. By reading `guest-wiring.js` / `popup-registry.js`; not measured live.
- **TDZ.** `popupRegistry` is declared (~1243) after `makeLocalPdfHandler` (~791), so the one predicate is constructed in `main.js` before the handler, reading `popupRegistry` through a closure that only runs after boot.
- **Tests.** Full suite 8060 tests, 8055 pass, 0 fail, 1 skipped, 4 todo; new: `partition-in-use.test.js` (4), a handler serve-refusal test, an AC3 popup-then-Back test, the new wiring pins. typecheck, lint, format:check green on the staged tree.
- **Deviations.** (1) AC3 uses the `register-tab-ipc.test.js` fixture's popup fake (`popupEntries`, same entry shape) fed to the REAL predicate, not a `createPopupRegistry`, since the `tab-navigate` fixture already builds that fake (B8 asked for the real one; the predicate reads only `listForRecord`, shape identical). (2) The predicate's returned function is anonymous so the declaration scan has no exemption.


### Leg 03 — download-record-token

- **Change**: `recordUrlFor(url)` (`downloads-payload.js`) maps a `goldfinch-file:` scheme (case-insensitive, exact scheme) to `goldfinch-file:`; other strings and non-strings are unchanged. `will-download` computes `recordUrl` once after the `save` verdict and passes it to `buildRegisterRecord`, `buildProgressPayload` and `buildDonePayload`. The policy decision, pending key and `divertToTab` keep the real address. The pause/resume progress broadcast in `internal-downloads-action` (which also built a payload from `item.getURL()`) goes through `recordUrlFor` too.
- **TR5 outcome**: the seam EXISTS. `downloads-store.js` `load()` reads the row and calls `parseAndApply` -> `applyStored`, which runs `validateRecord` on every record. `validateRecord` now rewrites `url` through `recordUrlFor`; `applyStored` flags any rewrite and `load()` calls `save()` once when it did (only for the row path). Test: a stored token record loads as `goldfinch-file:` and the row no longer contains the token.
- **Neuter check**: passing `url` instead of `recordUrl` at `buildRegisterRecord` makes the AC3 test in `register-download-ipc.test.js` red (1 fail); restored.
- **Downloads page**: `src/renderer/pages/downloads.js` does not read or parse the record URL (no `new URL`, no `.url`), so no change was needed.
- **AC2**: policy test added for the viewer's own Save (chain/contents/url all the `goldfinch-file:` address) asserting `save`/`not-http`. **AC4**: `planRetry` on such a record answers `unsupported-url` (asserted).
- **Tests**: full `npm test` 8064 tests, 8059 pass, 0 fail (rest skipped); typecheck, lint, format:check green on the staged tree. CLAUDE.md *Local PDFs* gained the clause.
- **Deviations**: `recordUrlFor` is required directly by `register-download-ipc.js` (Electron-free module) rather than injected like the builders; the store also requires it. The TR5 rewrite is added (the seam existed), so no residual to record.
- **Leg 03 landed.** Leg 04 `local-pdf-tab-extraction` is tiered LOW: a behaviour-neutral move within the injected-deps pattern, with no design review. The FD signs off the `rearm(` pin's file-set move from `register-tab-ipc.js` to `local-pdf-tab.js`, plus a companion pin that `rearmFor` is called only from `runNavigateVerb`'s four verbs. Both are neuter-verified (leg 04 AC3).

### Leg 04 — local-pdf-tab-extraction

**Status**: landed (uncommitted, staged).

- **Extraction.** New `src/main/local-pdf-tab.js` (112 lines, Electron-free CJS `// @ts-check`): `createLocalPdfTab({ localPdfStore, makeLocalPdfHandler, isPartitionInUse, ownLocalPdfDocumentFor, logger })` returns `takeForCreate`, `installForView`, `rearmFor`, all cut verbatim (same refusal order, same log text, per-entry `try`s kept). `register-tab-ipc.js` constructs it right after `deps` is destructured (TDZ: every dep is a plain value already in hand, no late binding) and calls it at `tab-create`'s precheck, `tab-create`'s install, and the four `runNavigateVerb` branches. `register-tab-ipc.js` has no `mintToken`, `protocol.handle(`, `rearm(` or `rearmLocalPdfFor`. Entry flags and the `loadURL(localPdfEntry ? …)` site stayed.
- **Line counts.** `register-tab-ipc.js`: 1750 -> 1689 (-61). `local-pdf-tab.js`: 0 -> 112.
- **Pins changed (file target moved, intent kept).** `local-pdf-wiring-invariant.test.js`: `protocol.handle('goldfinch-file'` installer file, `isProtocolHandled`-first, try-wrapped, `takeHandle(localPdf.handle, winId)`, the leg-02 create check, the `makeLocalPdfHandler(partition, view.webContents.id)` pin and the `rearmFor` predicate pin now read `local-pdf-tab.js`; the handle-peek pin stayed on `register-tab-ipc.js`. Two new registrar pins: `takeForCreate({ localPdf, partition, winId: rec.win.id })` and `installForView(view, localPdfFile, partition)`. The `rearm(` file set is now `['local-pdf-tab.js']` (FD sign-off). New companion pin: `.rearmFor(` appears only in `register-tab-ipc.js`, exactly four calls, one in each of the `reload` / `reloadIgnoringCache` / `goBack` / `goForward` branches (direction 0/0/-1/1). `unload-guard-wiring-invariant.test.js`: one mutation regex renamed `rearmLocalPdfFor` -> `localPdfTab.rearmFor`. No other existing test was changed; the `register-tab-ipc.test.js` local-PDF create, re-arm, popup-then-Back and unload-guard replay tests pass unmodified.
- **AC3 neuter checks (all in the test file, each guarded by `assertMutated`; all RED as required).** `rearm(` pin: `store.rearm(` appended to `register-tab-ipc.js` -> red; added to `automation/nav.js` -> red (also trips "automation never re-arms"); real `rearm(` removed from `local-pdf-tab.js` -> red. Companion: a `.rearmFor(` appended to `guest-wiring.js` -> red; the `goBack` call removed from `runNavigateVerb` -> red. Moved leg-02 pins: create-check removed -> red; `rearmFor` predicate call replaced -> red; `view.webContents.id` dropped from the handler call -> red.
- **New tests.** `test/unit/local-pdf-tab.test.js` (4 tests, module with fakes: refusal order, install success/failure cleanup, rearm scan/skip rules); none restates an integration test.
- **CLAUDE.md.** Three edits: install site, "the ONE re-arm site", the `rearm(` pin sentence (plus the `rearmLocalPdfFor` mention in the session-keyed residual).
- **Gates (staged tree).** `npm test`: 8068 tests, 8063 pass, 0 fail (rest skipped); typecheck, lint, format:check green. AC4: ipc-gate-invariant, load-site-inventory and channel-table scans green with no re-keying.
- **Deviations.** None. The app was not launched.
- **Flight end (2026-12-20).**
  - **Flight review (Reviewer, Sonnet): `[HANDOFF:confirmed]`.** One non-blocking note: a Leave bypass could linger 5 s if the replay fires no event. The FD chose to fix it. `committed(wcId)` now drops the bypass at the main-frame commit, and a scoped re-review returned `[HANDOFF:confirmed]`.
  - **Behavior runs, all by the FD.** The `hat-and-alignment` leg was not created; its runs were done this way.
    - **Batch mode.** The Executor performed all steps in one turn and wrote a report file per checkpoint. An independent Validator then judged from the files and the viewed captures, plus fresh observations of the still-running app. This trades per-checkpoint pipelining for lower orchestration cost; the Witnessed separation is kept.
    - **Isolation.** Every launch went through a mandatory `HOME`/`XDG_CONFIG_HOME` guard, and the operator's real dev-profile `app.db` mtime was unchanged throughout.
    - **Run logs:**
      - `tests/behavior/beforeunload-navigation/runs/2026-12-20-00-04-45.md` (new spec);
      - `tests/behavior/local-pdf/runs/2026-12-20-00-08-36.md`. The FD added step 8c, the live popup-then-Back case, because the flight's Verification asked for "unit and live";
      - `tests/behavior/web-compat-pdf/runs/2026-12-20-00-17-41.md`.
  - **Finding during 8c (not a defect).** `window.open('', name)` from the local-PDF 404 document opens a new blank TAB (a fresh burner), not the named popup. The token is not involved. The spec row now closes the popup from its own contents.
  - **Ports.** 49745, 49746 and 49750 refuse to bind with no listener visible in WSL (as 49733 did on 2026-12-19), probably the Windows host. Pick another port when that happens.
