# Leg: local-pdf-tab-extraction

**Status**: completed
**Flight**: [Navigation and Local-PDF Hardening](../flight.md)

## Objective

The local-PDF create branch and the re-arm move out of `register-tab-ipc.js` into a new `src/main/local-pdf-tab.js`, with no behaviour change and every pin intact. The `rearm(` pin's file set moves with them.

## Context

**Finding #30.** `register-tab-ipc.js` is a 1,750-line registrar that also owns the local-PDF tab logic: the create-branch check and token install, and the re-arm. Legs 01 and 02 just edited that code:
- the partition predicate in the create check and in `rearmLocalPdfFor`;
- `makeLocalPdfHandler(partition, view.webContents.id)`;
- `runNavigateVerb` calling `rearmLocalPdfFor`.

The flight ordered this extraction after #1, so the merged predicate moves once.

**FD sign-off: the `rearm(` pin's file set** (flight spec: "needs the Flight Director's sign-off and a neuter-check").
- `local-pdf-wiring-invariant.test.js`'s "rearm( is called only from tab-navigate" pin moves from `['register-tab-ipc.js']` to `['local-pdf-tab.js']`. `local-pdf-store.js`, which defines `rearm`, stays exempt as today.
- A NEW companion pin asserts that the module's re-arm entry point (`rearmFor`, or the name chosen) is called in `src/main/**` ONLY from `register-tab-ipc.js` `runNavigateVerb`'s `reload` / `reloadIgnoringCache` / `goBack` / `goForward` branches.
- `automation/**` has neither `rearm(` nor the entry point.

Together the two pins keep the mission constraint "Nothing a page does re-arms a local-PDF token": the one chrome-verb site stays the only caller.

**Risk tier: LOW.** It is a behaviour-neutral move within the existing Electron-free injected-deps pattern. There is no design review; the flight-end Reviewer covers it, with this sign-off and the neuter checks as its anchors.

## Inputs

Legs 01–03 have landed, uncommitted. In `register-tab-ipc.js` (current tree):
- `tab-create`'s local-PDF branch: the precheck at ~321-332 (`if (localPdf) { … isPartitionInUse(partition) … takeHandle … }`) and the install at ~349-370 (`mintToken` / `bind` / `isProtocolHandled` / `protocol.handle(… makeLocalPdfHandler(partition, view.webContents.id))` / revoke + destroy on failure / `localPdfEntry`);
- `rearmLocalPdfFor` (~1327-1360);
- its four callers in `runNavigateVerb` (~1422-1445).

The entry-flag lines (`localPdf: localPdfEntry, localPdfSeen: new Map(...)`, ~432) and the `loadURL(localPdfEntry ? localPdfEntry.address : url)` load site (~468) STAY in `register-tab-ipc.js`. That keeps `load-site-inventory.test.js` keys and the tab-entry shape where they are.

## Outputs

- **New:** `src/main/local-pdf-tab.js`, Electron-free CJS `// @ts-check`, exporting `createLocalPdfTab({ localPdfStore, makeLocalPdfHandler, isPartitionInUse, ownLocalPdfDocumentFor, logger })`. It returns:
  - `takeForCreate({ localPdf, partition, winId })` → the taken file record or `null`. This is the in-use check (no `exceptWcId`), then `takeHandle`, in the same order with the same refusals as today.
  - `installForView(view, file, partition)` → the `localPdfEntry` object or `null`. This is mint, bind, the `isProtocolHandled` check, `protocol.handle(… makeLocalPdfHandler(partition, view.webContents.id))`, and on ANY failure, revoke plus destroy the view. Same log text as today.
  - `rearmFor(wc, wcId, owner, direction)`: the body of `rearmLocalPdfFor`, unchanged, including the leg-02 predicate check after the `localPdfSeen` early return.

  Use the existing names wherever they fit.
- **Modified:**
  - `src/main/register-tab-ipc.js`: constructs it once from its existing deps and calls it at the three sites. Delete the moved code. `runNavigateVerb`'s four callers call `localPdfTab.rearmFor(...)`.
  - `test/unit/local-pdf-wiring-invariant.test.js`: the pin file set plus the companion pin, both neuter-verified.
  - Other source-scan pins that name the moved code's file. Leg 02's pins on the create check, `rearmLocalPdfFor` and `makeLocalPdfHandler(partition, view.webContents.id)` follow the code to `local-pdf-tab.js`, keeping their intent.
  - `test/unit/local-pdf-tab.test.js`: new, focused unit tests of the module with fakes. Do NOT duplicate the end-to-end `tab-navigate` / `tab-create` tests already in `register-tab-ipc.test.js`; those stay as the integration proof. A test that becomes redundant is removed, not kept.
  - `CLAUDE.md`: every mention of where `rearm(` lives and of "the ONE re-arm site" names `local-pdf-tab.js` as called from `register-tab-ipc.js` `tab-navigate`'s verbs. Make the minimum edit; Flight 2 moves this text later.

## Acceptance Criteria

- [ ] **AC1.** `register-tab-ipc.js` contains no `mintToken`, `protocol.handle(`, `rearm(` or `rearmLocalPdfFor`. `local-pdf-tab.js` contains them. `register-tab-ipc.js` is smaller (record the before and after line counts).
- [ ] **AC2.** Every existing test passes UNCHANGED except source-scan pins whose file target moved. In particular, the `register-tab-ipc.test.js` local-PDF create, re-arm, popup-then-Back (leg 02) and unload-guard replay (leg 01) tests pass unmodified. If one must change, the flight log says why.
- [ ] **AC3.** The pins are neuter-verified, and each result goes in the flight log:
  - the moved `rearm(` pin: add a `store.rearm(` to `register-tab-ipc.js` → red; add one to `automation/nav.js` → red;
  - the companion pin: a `rearmFor(` call added in `guest-wiring.js` → red; one removed from a `runNavigateVerb` branch → red;
  - each moved leg-02 pin: remove the call → red.
- [ ] **AC4.** `ipc-gate-invariant`, `load-site-inventory` and `channel-table` scans are green with no re-keying. No IPC registration moves.
- [ ] **AC5.** The TDZ checklist (CLAUDE.md) holds: the module is constructed inside `registerTabIpc` after its deps are destructured, and every late-bound dependency stays a getter.
- [ ] **AC6.** `npm test`, `typecheck`, `lint` and `format:check` are green on the staged tree, and `test/unit/local-pdf-tab.test.js` adds no test that only restates an integration test.

## Verification Steps

- `node --test test/unit/local-pdf-*.test.js test/unit/register-tab-ipc.test.js test/unit/load-site-inventory.test.js test/unit/ipc-gate-invariant.test.js`
- The neuter checks per AC3, then revert.
- Full gates on the staged tree; do not commit.

## Implementation Guidance

1. Cut the code verbatim. Only rename the closure variables the module now receives as deps.
2. Keep the refusal order exactly as it is:
   - `!localPdfStore || typeof makeLocalPdfHandler !== 'function' || typeof isPartitionInUse !== 'function'` → `null`;
   - in use → `null`;
   - no handle → `null`.
3. `rearmFor` keeps each `getEntryAtIndex` read in its own `try` and the outer `try` around the entry and history reads.
4. Update the pins, then CLAUDE.md.

## Edge Cases

- **`localPdfStore` absent (offline harness).** The module's methods return `null` or do nothing, as the inline code did.
- **A `view.webContents.id` read on a destroyed view inside `installForView`.** The inline code read it before load. Keep the same order.

## Files Affected

- `src/main/local-pdf-tab.js` (new)
- `src/main/register-tab-ipc.js`
- `test/unit/local-pdf-tab.test.js` (new)
- `test/unit/local-pdf-wiring-invariant.test.js` and any other moved-target pins
- `CLAUDE.md`

## Citation Audit

Checked against the working tree after leg 02 on 2026-12-19:
- `register-tab-ipc.js:321-332` (create precheck), `:349-370` (install), `:432` (entry flags), `:468` (load site);
- `:1327-1360` (`rearmLocalPdfFor`), `:1366` (`runNavigateVerb`), `:1422/1430/1440/1445` (the callers);
- `local-pdf-wiring-invariant.test.js:174-183` (the `rearm(` pin).

---

## Post-Completion Checklist
Completion steps — status transitions, flight-log update, checking off in the parent flight, and commit — are Flight Control protocol, driven by the execution workflow. Not repeated here.
